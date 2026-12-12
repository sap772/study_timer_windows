pub mod day_context;
pub mod greetings;
pub mod models;
pub mod timer_engine;

pub use day_context::*;
pub use greetings::*;
pub use models::*;
pub use timer_engine::*;

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, Local, TimeZone, Utc};

    #[test]
    fn pomodoro_balanced_matches_spec() {
        let p70 = PomodoroPlan::new(70.0 * 60.0, PomodoroStyle::Balanced, 300.0);
        assert_eq!(p70.blocks, vec![2100.0, 2100.0]);
        assert_eq!(p70.total_seconds(), 4500.0);

        let p90 = PomodoroPlan::new(90.0 * 60.0, PomodoroStyle::Balanced, 300.0);
        assert_eq!(p90.blocks, vec![1800.0, 1800.0, 1800.0]);
        assert_eq!(p90.total_seconds(), 6000.0);
    }

    #[test]
    fn pomodoro_break_completion_waits_for_user_to_start_next_block() {
        let mut engine = TimerEngine::default();
        let settings = StudySettings::default();
        let plan = PomodoroPlan::new(70.0 * 60.0, PomodoroStyle::Balanced, 300.0);
        let t0 = Utc.with_ymd_and_hms(2026, 12, 12, 10, 0, 0).unwrap();
        engine.start(
            StudyMode::Focus,
            70.0 * 60.0,
            "Algorithms",
            TimeSample::new(t0, 0.0, Some(0.0)),
            Some(plan),
            None,
        );
        // Complete first 35m block -> transitions to BreakRunning + BlockEnded alert
        let prev = engine.phase;
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(2100), 2100.0, Some(2100.0)),
            0.0,
            &settings,
        );
        assert_eq!(engine.phase, TimerPhase::BreakRunning);
        assert_eq!(
            CompletionAlert::transition(prev, engine.phase, false),
            Some(CompletionAlert::BlockEnded)
        );

        // Complete 5m break -> transitions to Paused (waiting for next block) + BreakEnded alert
        let prev_brk = engine.phase;
        let was_study_break = engine.returns_to_study_after_break == Some(true);
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(2400), 2400.0, Some(2400.0)),
            0.0,
            &settings,
        );
        assert_eq!(engine.phase, TimerPhase::Paused);
        assert_eq!(engine.pomodoro.as_ref().unwrap().index, 1);
        assert!(engine.pomodoro.as_ref().unwrap().waiting_for_next_block);
        assert_eq!(
            CompletionAlert::transition(prev_brk, engine.phase, was_study_break),
            Some(CompletionAlert::BreakEnded)
        );
    }

    #[test]
    fn timer_pauses_on_wake_gap_without_counting_sleep() {
        let mut engine = TimerEngine::default();
        let settings = StudySettings::default();
        let t0 = Utc.with_ymd_and_hms(2026, 12, 12, 10, 0, 0).unwrap();
        engine.start(
            StudyMode::Stopwatch,
            1500.0,
            "Math",
            TimeSample::new(t0, 100.0, Some(100.0)),
            None,
            None,
        );
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(120), 220.0, Some(220.0)),
            0.0,
            &settings,
        );
        assert!((engine.elapsed() - 120.0).abs() < 0.01);

        // PC sleeps for 600s: awake advances 0s, continuous advances 600s
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(720), 220.0, Some(820.0)),
            0.0,
            &settings,
        );
        assert_eq!(engine.phase, TimerPhase::Paused);
        assert_eq!(engine.pause_reason, Some(PauseReason::SystemSleep));
        assert!((engine.elapsed() - 120.0).abs() < 0.01);
    }

    #[test]
    fn forced_quit_recovery_leaves_session_paused() {
        let mut engine = TimerEngine::default();
        let settings = StudySettings::default();
        let t0 = Utc.with_ymd_and_hms(2026, 12, 12, 10, 0, 0).unwrap();
        engine.start(
            StudyMode::Focus,
            1500.0,
            "Chemistry",
            TimeSample::new(t0, 0.0, Some(0.0)),
            None,
            None,
        );
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(300), 300.0, Some(300.0)),
            0.0,
            &settings,
        );
        // Simulate crash/forced quit and reopen
        engine.recover();
        assert_eq!(engine.phase, TimerPhase::Paused);
        assert_eq!(engine.pause_reason, Some(PauseReason::Recovered));
        assert!((engine.elapsed() - 300.0).abs() < 0.01);
    }

    #[test]
    fn idle_checkin_and_restore_excluded() {
        let mut engine = TimerEngine::default();
        let mut settings = StudySettings::default();
        settings.idle_minutes = 10;
        let t0 = Utc.with_ymd_and_hms(2026, 12, 12, 10, 0, 0).unwrap();
        engine.start(
            StudyMode::Stopwatch,
            1500.0,
            "Physics",
            TimeSample::new(t0, 0.0, Some(0.0)),
            None,
            None,
        );
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(600), 600.0, Some(600.0)),
            600.0,
            &settings,
        );
        assert_eq!(engine.phase, TimerPhase::AwaitingConfirmation);
        engine.tick(
            TimeSample::new(t0 + Duration::seconds(660), 660.0, Some(660.0)),
            660.0,
            &settings,
        );
        assert_eq!(engine.phase, TimerPhase::Paused);
        assert_eq!(engine.pause_reason, Some(PauseReason::Inactivity));
        assert_eq!(engine.elapsed(), 0.0);
        assert!((engine.session.as_ref().unwrap().excluded_seconds() - 660.0).abs() < 0.01);

        engine.restore_excluded(t0 + Duration::seconds(665));
        assert!((engine.elapsed() - 660.0).abs() < 0.01);
    }

    #[test]
    fn study_day_rolls_over_only_after_two_hours_rest() {
        let local_today = Local::now().date_naive();
        let next_local_midnight = local_start_of_day(local_today + Duration::days(1));
        let t_late = next_local_midnight - Duration::minutes(30);
        let mut ctx = StudyDayContext::new(t_late);
        ctx.begin_rest(TimeSample::new(t_late, 0.0, Some(0.0)));
        // 1 hour of rest (30m past midnight) -> still does NOT roll over
        let t_mid = t_late + Duration::seconds(3600);
        assert!(!ctx.advance(TimeSample::new(t_mid, 3600.0, Some(3600.0))));
        // 2 hours of rest (90m past midnight) -> rolls over to next day
        let t_after = t_late + Duration::seconds(7200);
        assert!(ctx.advance(TimeSample::new(t_after, 7200.0, Some(7200.0))));
    }

    #[test]
    fn countdown_rounding_and_format() {
        assert_eq!(StudyFormat::countdown(59.1), "01:00");
        assert_eq!(StudyFormat::clock(59.9), "00:59");
        assert_eq!(StudyFormat::duration(30.0), "<1m");
        assert_eq!(StudyFormat::duration(3600.0), "1h");
        assert_eq!(StudyFormat::duration(6360.0), "1h 46m");
    }

    #[test]
    fn greetings_rotation_covers_all_25_without_immediate_repeat() {
        let mut settings = StudySettings::default();
        settings.display_name = Some("Alex".to_string());
        let dt = Utc.with_ymd_and_hms(2026, 12, 12, 9, 0, 0).unwrap();
        let mut seen = std::collections::HashSet::new();
        for _ in 0..25 {
            let g = next_greeting(&mut settings, dt);
            assert!(g.contains("Alex"));
            seen.insert(g);
        }
        assert_eq!(seen.len(), 25);
    }
}
