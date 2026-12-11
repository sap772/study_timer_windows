use crate::core::day_context::StudyDayContext;
use crate::core::models::{
    BreakTiming, FocusActivity, PauseReason, PomodoroPlan, PomodoroRun, SegmentKind, StudyMode,
    StudySegment, StudySession, StudySettings, TimeSample, TimerPhase, TIMER_MAX_SECONDS,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerEngine {
    #[serde(default)]
    pub session: Option<StudySession>,
    #[serde(default)]
    pub phase: TimerPhase,
    #[serde(default)]
    pub pause_reason: Option<PauseReason>,
    #[serde(default)]
    pub break_remaining: f64,
    #[serde(default)]
    pub break_timing: Option<BreakTiming>,
    #[serde(default)]
    pub break_elapsed: Option<f64>,
    #[serde(default = "default_confirmation_remaining")]
    pub confirmation_remaining: f64,
    #[serde(default)]
    pub study_day: Option<StudyDayContext>,
    #[serde(default)]
    pub previous_session_id: Option<Uuid>,
    #[serde(default)]
    pub pomodoro: Option<PomodoroRun>,
    #[serde(default)]
    pub returns_to_study_after_break: Option<bool>,
    #[serde(default)]
    pub focus_activity: Option<FocusActivity>,
    #[serde(default)]
    dismissed_completion_id: Option<Uuid>,
    #[serde(default)]
    last_sample: Option<TimeSample>,
    #[serde(default)]
    run_offset: f64,
    #[serde(default)]
    verified_offset: f64,
    #[serde(default)]
    verified_awake: f64,
    #[serde(default)]
    confirmation_deadline: Option<f64>,
}

fn default_confirmation_remaining() -> f64 {
    60.0
}

impl Default for TimerEngine {
    fn default() -> Self {
        Self {
            session: None,
            phase: TimerPhase::Ready,
            pause_reason: None,
            break_remaining: 0.0,
            break_timing: None,
            break_elapsed: None,
            confirmation_remaining: 60.0,
            study_day: None,
            previous_session_id: None,
            pomodoro: None,
            returns_to_study_after_break: None,
            focus_activity: None,
            dismissed_completion_id: None,
            last_sample: None,
            run_offset: 0.0,
            verified_offset: 0.0,
            verified_awake: 0.0,
            confirmation_deadline: None,
        }
    }
}

impl TimerEngine {
    pub fn is_break_stopwatch(&self) -> bool {
        self.break_timing == Some(BreakTiming::Stopwatch)
    }

    pub fn elapsed(&self) -> f64 {
        self.session
            .as_ref()
            .map(|s| s.studied_seconds())
            .unwrap_or(0.0)
    }

    pub fn completion_visible(&self, now: DateTime<Utc>) -> bool {
        if self.phase != TimerPhase::Completed {
            return false;
        }
        let Some(session) = &self.session else {
            return false;
        };
        let Some(finished) = session.finished_at else {
            return false;
        };
        if self.dismissed_completion_id == Some(session.id) {
            return false;
        }
        now >= finished && now < finished + Duration::seconds(300)
    }

    pub fn dismiss_completion(&mut self) {
        self.dismissed_completion_id = self.session.as_ref().map(|s| s.id);
    }

    pub fn update_study_day(&mut self, sample: TimeSample) -> bool {
        if self.study_day.is_none() {
            let last_activity = self
                .session
                .as_ref()
                .and_then(|s| s.finished_at)
                .or_else(|| self.last_sample.map(|s| s.date))
                .or_else(|| {
                    self.session
                        .as_ref()
                        .and_then(|s| s.segments.last())
                        .map(|seg| seg.ended_at())
                })
                .unwrap_or(sample.date);
            let start_date = self
                .session
                .as_ref()
                .map(|s| s.started_at)
                .unwrap_or(sample.date);
            let mut ctx = StudyDayContext::new(start_date);
            if !matches!(
                self.phase,
                TimerPhase::Running | TimerPhase::AwaitingConfirmation
            ) {
                ctx.begin_rest(TimeSample::new(last_activity, 0.0, None));
                ctx.recover();
            }
            self.study_day = Some(ctx);
        }

        let advanced = self
            .study_day
            .as_mut()
            .map(|ctx| ctx.advance(sample))
            .unwrap_or(false);
        if !advanced {
            return false;
        }
        self.dismiss_completion();
        if self.phase == TimerPhase::Paused {
            self.previous_session_id = self.session.as_ref().map(|s| s.id);
        }
        if matches!(
            self.phase,
            TimerPhase::BreakPaused | TimerPhase::BreakRunning
        ) && !self.is_break_stopwatch()
        {
            self.skip_break();
            if self.phase == TimerPhase::Paused {
                self.previous_session_id = self.session.as_ref().map(|s| s.id);
            }
        }
        true
    }

    pub fn displayed_seconds(&self) -> f64 {
        if matches!(
            self.phase,
            TimerPhase::BreakRunning | TimerPhase::BreakPaused
        ) {
            return if self.is_break_stopwatch() {
                self.break_elapsed.unwrap_or(0.0)
            } else {
                self.break_remaining
            };
        }
        let Some(session) = &self.session else {
            return 0.0;
        };
        if session.mode == StudyMode::Focus {
            let cap = self
                .pomodoro
                .as_ref()
                .map(|p| p.current_boundary())
                .unwrap_or(session.target_seconds)
                .min(session.target_seconds);
            (cap - session.studied_seconds() - session.pending_seconds()).max(0.0)
        } else {
            session.studied_seconds() + session.pending_seconds()
        }
    }

    pub fn estimated_finish(
        &self,
        now: DateTime<Utc>,
        start_delay: f64,
        edited_break: Option<f64>,
    ) -> Option<DateTime<Utc>> {
        let is_break = matches!(
            self.phase,
            TimerPhase::BreakRunning | TimerPhase::BreakPaused
        );
        if !matches!(self.phase, TimerPhase::Running | TimerPhase::Paused) && !is_break {
            return None;
        }
        let start = if self.phase.is_ticking() {
            self.last_sample.map(|s| s.date).unwrap_or(now)
        } else {
            now
        };
        let remaining_break = if is_break {
            edited_break.unwrap_or(self.break_remaining)
        } else {
            0.0
        };
        if is_break {
            if self.is_break_stopwatch() {
                return None;
            }
            let session_is_focus = self
                .session
                .as_ref()
                .map(|s| s.mode == StudyMode::Focus)
                .unwrap_or(false);
            if self.returns_to_study_after_break != Some(true) || !session_is_focus {
                return Some(
                    start + Duration::milliseconds((remaining_break * 1000.0).round() as i64),
                );
            }
        }
        let session = self.session.as_ref()?;
        if session.mode != StudyMode::Focus {
            return None;
        }
        let studied = session.studied_seconds();
        let remaining_study = (session.target_seconds - studied).max(0.0);
        let future_breaks = self
            .pomodoro
            .as_ref()
            .map(|p| {
                if p.boundaries.len() <= 1 {
                    0
                } else {
                    p.boundaries[..p.boundaries.len() - 1]
                        .iter()
                        .filter(|&&b| b > studied)
                        .count()
                }
            })
            .unwrap_or(0);
        let scheduled_break_time = future_breaks as f64
            * self
                .pomodoro
                .as_ref()
                .map(|p| p.plan.break_seconds)
                .unwrap_or(0.0);
        let remaining_starts = future_breaks + if self.phase == TimerPhase::Running { 0 } else { 1 };
        let total = remaining_break
            + remaining_study
            + scheduled_break_time
            + (remaining_starts as f64) * start_delay;
        Some(start + Duration::milliseconds((total * 1000.0).round() as i64))
    }

    pub fn start(
        &mut self,
        mode: StudyMode,
        target_seconds: f64,
        subject: &str,
        sample: TimeSample,
        pomodoro_plan: Option<PomodoroPlan>,
        activity: Option<FocusActivity>,
    ) {
        self.update_study_day(sample);
        if let Some(day) = self.study_day.as_mut() {
            day.begin_studying();
        }
        self.previous_session_id = None;
        self.dismissed_completion_id = None;
        self.session = Some(StudySession::new(
            sample.date,
            subject.trim().to_string(),
            mode,
            target_seconds.max(1.0),
        ));
        self.phase = TimerPhase::Running;
        self.pause_reason = None;
        self.last_sample = Some(sample);
        self.run_offset = 0.0;
        self.verified_offset = 0.0;
        self.verified_awake = sample.awake;
        self.confirmation_deadline = None;
        self.confirmation_remaining = 60.0;
        self.break_remaining = 0.0;
        self.break_timing = None;
        self.break_elapsed = None;
        self.pomodoro = if mode == StudyMode::Focus {
            pomodoro_plan.map(|p| PomodoroRun::new(p, 0.0))
        } else {
            None
        };
        self.returns_to_study_after_break = None;
        self.focus_activity = if mode == StudyMode::Focus {
            activity
        } else {
            None
        };
    }

    pub fn tick(&mut self, sample: TimeSample, idle_seconds: f64, settings: &StudySettings) {
        self.update_study_day(sample);
        if !self.phase.is_ticking() {
            return;
        }
        let Some(previous) = self.last_sample else {
            return;
        };

        let awake_delta = (sample.awake - previous.awake).max(0.0);
        let continuous_delta = (sample.continuous - previous.continuous).max(0.0);

        // Independent continuous clock catches missed sleep events. Never count a wake gap.
        if continuous_delta - awake_delta > 1.5 {
            self.settle_pause(PauseReason::SystemSleep);
            if let Some(day) = self.study_day.as_mut() {
                day.begin_rest(previous);
            }
            self.update_study_day(sample);
            self.last_sample = Some(sample);
            return;
        }

        if self.phase == TimerPhase::BreakRunning {
            let add = if self.is_break_stopwatch() {
                awake_delta
            } else {
                self.break_remaining.min(awake_delta)
            };
            self.break_elapsed = Some(self.break_elapsed.unwrap_or(0.0) + add);
            if !self.is_break_stopwatch() {
                self.break_remaining = (self.break_remaining - awake_delta).max(0.0);
            }
            if !self.is_break_stopwatch() && self.break_remaining == 0.0 {
                self.end_break();
            } else {
                self.last_sample = Some(sample);
            }
            if !matches!(
                self.phase,
                TimerPhase::Running | TimerPhase::AwaitingConfirmation
            ) {
                if let Some(day) = self.study_day.as_mut() {
                    day.begin_rest(sample);
                }
            }
            return;
        }

        let was_awaiting = self.phase == TimerPhase::AwaitingConfirmation;
        self.append(
            awake_delta,
            sample.date,
            if was_awaiting {
                SegmentKind::Pending
            } else {
                SegmentKind::Credited
            },
        );
        self.last_sample = Some(sample);

        if !was_awaiting && settings.idle_checks_enabled {
            let effective_idle = idle_seconds
                .max(0.0)
                .min((sample.awake - self.verified_awake).max(0.0));
            if effective_idle >= settings.idle_threshold() {
                if let Some(recorded) = self.session.as_ref().map(|s| s.recorded_seconds()) {
                    let cutoff = self
                        .run_offset
                        .max(self.verified_offset)
                        .max(recorded - effective_idle);
                    self.reclassify_after(cutoff, SegmentKind::Credited, SegmentKind::Pending);
                    if self
                        .session
                        .as_ref()
                        .map(|s| s.pending_seconds())
                        .unwrap_or(0.0)
                        > 0.0
                    {
                        self.phase = TimerPhase::AwaitingConfirmation;
                        self.confirmation_deadline = Some(sample.continuous + 60.0);
                        self.confirmation_remaining = 60.0;
                    }
                }
            }
        }

        if self.phase == TimerPhase::AwaitingConfirmation {
            if let Some(deadline) = self.confirmation_deadline {
                self.confirmation_remaining = (deadline - sample.continuous).max(0.0);
                if self.confirmation_remaining == 0.0 {
                    self.settle_pause(PauseReason::Inactivity);
                }
            }
        } else {
            self.complete_countdown_if_needed(sample.date);
        }

        if !matches!(
            self.phase,
            TimerPhase::Running | TimerPhase::AwaitingConfirmation
        ) {
            if let Some(day) = self.study_day.as_mut() {
                day.begin_rest(sample);
            }
        }
    }

    pub fn confirm_presence(&mut self, sample: TimeSample, settings: &StudySettings) {
        if self.phase != TimerPhase::AwaitingConfirmation {
            return;
        }
        self.tick(sample, 0.0, settings);
        if self.phase != TimerPhase::AwaitingConfirmation {
            return;
        }
        self.reclassify_all(SegmentKind::Pending, SegmentKind::Credited);
        self.phase = TimerPhase::Running;
        self.pause_reason = None;
        self.confirmation_deadline = None;
        self.confirmation_remaining = 60.0;
        self.verified_offset = self
            .session
            .as_ref()
            .map(|s| s.recorded_seconds())
            .unwrap_or(0.0);
        self.verified_awake = sample.awake;
        self.last_sample = Some(sample);
        self.complete_countdown_if_needed(sample.date);
    }

    pub fn pause(&mut self, reason: PauseReason, sample: TimeSample) {
        self.update_study_day(sample);
        if !self.phase.is_ticking() {
            return;
        }
        let mut no_idle = StudySettings::default();
        no_idle.idle_checks_enabled = false;
        self.tick(sample, 0.0, &no_idle);
        if self.phase.is_ticking() {
            self.settle_pause(reason);
        }
        self.last_sample = Some(sample);
        if let Some(day) = self.study_day.as_mut() {
            day.begin_rest(sample);
        }
    }

    pub fn resume(&mut self, sample: TimeSample) {
        self.update_study_day(sample);
        if self.phase == TimerPhase::BreakPaused {
            self.phase = TimerPhase::BreakRunning;
            self.last_sample = Some(sample);
            self.pause_reason = None;
            return;
        }
        if self.phase != TimerPhase::Paused {
            return;
        }
        self.previous_session_id = None;
        if let Some(day) = self.study_day.as_mut() {
            day.begin_studying();
        }
        self.run_offset = self
            .session
            .as_ref()
            .map(|s| s.recorded_seconds())
            .unwrap_or(0.0);
        self.verified_offset = self.run_offset;
        self.verified_awake = sample.awake;
        self.last_sample = Some(sample);
        self.phase = TimerPhase::Running;
        self.pause_reason = None;
        if let Some(pomo) = self.pomodoro.as_mut() {
            pomo.waiting_for_next_block = false;
        }
        self.complete_countdown_if_needed(sample.date);
    }

    pub fn finish(&mut self, sample: TimeSample) {
        if self.session.is_none() {
            return;
        }
        if self.phase.is_ticking() {
            self.pause(PauseReason::Manual, sample);
        }
        self.reclassify_all(SegmentKind::Pending, SegmentKind::Excluded);
        if let Some(session) = self.session.as_mut() {
            session.finished_at = Some(sample.date);
        }
        self.phase = TimerPhase::Completed;
        self.pause_reason = None;
        self.last_sample = None;
        self.confirmation_deadline = None;
        if let Some(day) = self.study_day.as_mut() {
            day.begin_rest(sample);
        }
        self.previous_session_id = None;
        self.pomodoro = None;
        self.returns_to_study_after_break = None;
    }

    pub fn reset_to_ready(&mut self) {
        if self.phase != TimerPhase::Completed {
            return;
        }
        self.session = None;
        self.phase = TimerPhase::Ready;
        self.pause_reason = None;
        self.break_remaining = 0.0;
        self.break_timing = None;
        self.break_elapsed = None;
        self.confirmation_remaining = 60.0;
        self.last_sample = None;
        self.run_offset = 0.0;
        self.verified_offset = 0.0;
        self.verified_awake = 0.0;
        self.confirmation_deadline = None;
        self.previous_session_id = None;
        self.dismissed_completion_id = None;
        self.pomodoro = None;
        self.returns_to_study_after_break = None;
        self.focus_activity = None;
    }

    pub fn change_focus_activity(
        &mut self,
        activity: Option<FocusActivity>,
        sample: TimeSample,
        idle_seconds: f64,
        settings: &StudySettings,
    ) {
        let valid = self
            .session
            .as_ref()
            .map(|s| s.mode == StudyMode::Focus && s.finished_at.is_none())
            .unwrap_or(false);
        if !valid {
            return;
        }
        if matches!(
            self.phase,
            TimerPhase::Running | TimerPhase::AwaitingConfirmation
        ) {
            self.tick(sample, idle_seconds, settings);
        }
        if self
            .session
            .as_ref()
            .map(|s| s.finished_at.is_none())
            .unwrap_or(false)
        {
            self.focus_activity = activity;
        }
    }

    pub fn set_time_remaining(&mut self, seconds: f64) -> bool {
        if !seconds.is_finite() || !(1.0..=TIMER_MAX_SECONDS).contains(&seconds) {
            return false;
        }
        if matches!(
            self.phase,
            TimerPhase::BreakPaused | TimerPhase::BreakRunning
        ) {
            if self.is_break_stopwatch() {
                return false;
            }
            self.break_remaining = seconds;
            return true;
        }
        if self.phase != TimerPhase::Paused || self.session.is_none() {
            return false;
        }
        let earned = self.elapsed();
        if let Some(session) = self.session.as_mut() {
            session.mode = StudyMode::Focus;
            session.target_seconds = earned + seconds;
        }
        if let Some(style) = self.pomodoro.as_ref().map(|p| p.plan.style) {
            let break_secs = self
                .pomodoro
                .as_ref()
                .map(|p| p.plan.break_seconds)
                .unwrap_or(300.0);
            self.pomodoro = Some(PomodoroRun::new(
                PomodoroPlan::new(seconds, style, break_secs),
                earned,
            ));
        }
        true
    }

    pub fn start_break(&mut self, seconds: f64, sample: TimeSample, timing: BreakTiming) {
        if !matches!(self.phase, TimerPhase::Ready | TimerPhase::Completed) {
            return;
        }
        self.update_study_day(sample);
        if !seconds.is_finite() {
            return;
        }
        self.break_timing = Some(timing);
        self.break_elapsed = Some(0.0);
        self.break_remaining = if timing == BreakTiming::Stopwatch {
            0.0
        } else {
            seconds.max(1.0)
        };
        self.phase = TimerPhase::BreakRunning;
        self.last_sample = Some(sample);
        self.pause_reason = None;
        self.returns_to_study_after_break = None;
    }

    pub fn take_study_break(&mut self, seconds: f64, sample: TimeSample) {
        if !seconds.is_finite() || seconds <= 0.0 {
            return;
        }
        let valid = self
            .session
            .as_ref()
            .map(|s| s.finished_at.is_none())
            .unwrap_or(false);
        if !valid
            || !matches!(
                self.phase,
                TimerPhase::Running | TimerPhase::Paused | TimerPhase::AwaitingConfirmation
            )
        {
            return;
        }
        if self.phase.is_ticking() {
            self.pause(PauseReason::Manual, sample);
        }
        if self
            .session
            .as_ref()
            .map(|s| s.finished_at.is_some())
            .unwrap_or(true)
        {
            return;
        }
        self.reclassify_all(SegmentKind::Pending, SegmentKind::Excluded);
        self.returns_to_study_after_break = Some(true);
        self.break_timing = Some(BreakTiming::Countdown);
        self.break_elapsed = Some(0.0);
        self.break_remaining = seconds.max(1.0);
        self.phase = TimerPhase::BreakRunning;
        self.pause_reason = None;
        self.last_sample = Some(sample);
        self.confirmation_deadline = None;
        if let Some(day) = self.study_day.as_mut() {
            day.begin_rest(sample);
        }
    }

    pub fn skip_break(&mut self) {
        if matches!(
            self.phase,
            TimerPhase::BreakRunning | TimerPhase::BreakPaused
        ) {
            self.end_break();
        }
    }

    fn end_break(&mut self) {
        if self.returns_to_study_after_break == Some(true) {
            let earned = self.elapsed();
            if let Some(run) = self.pomodoro.as_mut() {
                let old = run.index;
                while run.index + 1 < run.boundaries.len() && run.current_boundary() <= earned {
                    run.index += 1;
                }
                run.waiting_for_next_block = run.index != old;
            }
            self.phase = TimerPhase::Paused;
            self.pause_reason = Some(PauseReason::Manual);
        } else {
            self.phase = TimerPhase::Completed;
            self.pause_reason = None;
        }
        self.returns_to_study_after_break = None;
        self.break_remaining = 0.0;
        self.last_sample = None;
    }

    pub fn recover(&mut self) {
        if let Some(sample) = self.last_sample {
            if let Some(day) = self.study_day.as_mut() {
                day.begin_rest(sample);
            }
        }
        if let Some(day) = self.study_day.as_mut() {
            day.recover();
        }
        if matches!(
            self.phase,
            TimerPhase::Running | TimerPhase::AwaitingConfirmation
        ) {
            self.settle_pause(PauseReason::Recovered);
        } else if self.phase == TimerPhase::BreakRunning {
            self.phase = TimerPhase::BreakPaused;
            self.pause_reason = Some(PauseReason::Recovered);
        }
        self.last_sample = None;
        self.confirmation_deadline = None;
    }

    pub fn mark_save_failure(&mut self) {
        if let Some(sample) = self.last_sample {
            if let Some(day) = self.study_day.as_mut() {
                day.begin_rest(sample);
            }
        }
        if self.phase.is_ticking() {
            self.settle_pause(PauseReason::SaveFailed);
        }
        self.pause_reason = Some(PauseReason::SaveFailed);
    }

    pub fn update_session_detail(&mut self, text: &str) {
        if let Some(session) = self.session.as_mut() {
            if session.finished_at.is_none() {
                session.detail = if text.is_empty() {
                    None
                } else {
                    Some(text.to_string())
                };
            }
        }
    }

    pub fn update_session_subject(&mut self, subject: &str) {
        if let Some(session) = self.session.as_mut() {
            if session.finished_at.is_none() {
                session.subject = subject.trim().to_string();
            }
        }
    }

    pub fn update_session(&mut self, updated: &StudySession) {
        if let Some(session) = self.session.as_mut() {
            if session.id != updated.id {
                return;
            }
            session.subject = updated.subject.clone();
            session.detail = updated.display_detail();
            session.revisit_topic = updated.display_revisit_topic();
            session.rating = updated.rating;
            session.focus_level = updated.focus_level;
            session.session_notes = updated.session_notes.clone();
            session.next_session_note = updated.next_session_note.clone();
            session.learning = updated.learning.clone();
            session.improvement = updated.improvement.clone();
            session.revisit = updated.revisit;
            session.reviewed = updated.reviewed;
            session.group_id = updated.group_id;
        }
    }

    pub fn restore_excluded(&mut self, now: DateTime<Utc>) {
        self.reclassify_all(SegmentKind::Excluded, SegmentKind::Credited);
        if self.phase == TimerPhase::Paused {
            self.complete_countdown_if_needed(now);
        }
    }

    fn settle_pause(&mut self, reason: PauseReason) {
        if self.phase == TimerPhase::BreakRunning {
            self.phase = TimerPhase::BreakPaused;
        } else {
            self.reclassify_all(SegmentKind::Pending, SegmentKind::Excluded);
            self.phase = TimerPhase::Paused;
        }
        self.pause_reason = Some(reason);
        self.confirmation_deadline = None;
        self.confirmation_remaining = 60.0;
    }

    fn complete_countdown_if_needed(&mut self, date: DateTime<Utc>) {
        let Some(session) = &self.session else {
            return;
        };
        if session.mode != StudyMode::Focus || session.pending_seconds() != 0.0 {
            return;
        }
        let studied = session.studied_seconds();
        let target = session.target_seconds;

        if let Some(run) = &self.pomodoro {
            if studied >= run.current_boundary()
                && studied < target
                && matches!(self.phase, TimerPhase::Running | TimerPhase::Paused)
            {
                let running = self.phase == TimerPhase::Running;
                self.returns_to_study_after_break = Some(true);
                self.break_timing = Some(BreakTiming::Countdown);
                self.break_elapsed = Some(0.0);
                self.break_remaining = run.plan.break_seconds;
                self.phase = if running {
                    TimerPhase::BreakRunning
                } else {
                    TimerPhase::BreakPaused
                };
                let rest_sample = self
                    .last_sample
                    .unwrap_or_else(|| TimeSample::new(date, 0.0, None));
                if let Some(day) = self.study_day.as_mut() {
                    day.begin_rest(rest_sample);
                }
                self.pause_reason = if running {
                    None
                } else {
                    Some(PauseReason::Manual)
                };
                return;
            }
        }

        if studied < target {
            return;
        }
        let completion_sample = self.last_sample;
        if let Some(s) = self.session.as_mut() {
            s.finished_at = Some(date);
        }
        self.phase = TimerPhase::Completed;
        self.last_sample = None;
        self.pause_reason = None;
        if let Some(day) = self.study_day.as_mut() {
            if day.rest_started_at.is_none() {
                day.begin_rest(
                    completion_sample.unwrap_or_else(|| TimeSample::new(date, 0.0, None)),
                );
                if completion_sample.is_none() {
                    day.recover();
                }
            }
        }
    }

    fn append(&mut self, seconds: f64, ending_at: DateTime<Utc>, kind: SegmentKind) {
        let day_key = self.study_day.as_ref().map(|d| d.key.clone());
        let focus_activity = self.focus_activity;
        let pomo_boundary = self.pomodoro.as_ref().map(|p| p.current_boundary());

        let Some(current) = self.session.as_mut() else {
            return;
        };
        let mut duration = seconds.max(0.0);
        if current.mode == StudyMode::Focus {
            let cap = pomo_boundary
                .unwrap_or(current.target_seconds)
                .min(current.target_seconds);
            let remaining = (cap - current.studied_seconds() - current.pending_seconds()).max(0.0);
            duration = duration.min(remaining);
        }
        if duration <= 0.0 {
            return;
        }
        let started = ending_at - Duration::milliseconds((seconds * 1000.0).round() as i64);
        let activity = if current.mode == StudyMode::Focus {
            focus_activity
        } else {
            None
        };
        if let Some(last) = current.segments.last_mut() {
            let gap = ((last.ended_at() - started).num_milliseconds() as f64 / 1000.0).abs();
            if last.kind == kind
                && last.study_day_key == day_key
                && last.focus_activity == activity
                && gap < 0.25
            {
                last.duration += duration;
                return;
            }
        }
        let mut seg = StudySegment::new(started, duration, kind);
        seg.study_day_key = day_key;
        seg.focus_activity = activity;
        current.segments.push(seg);
    }

    fn reclassify_all(&mut self, from: SegmentKind, to: SegmentKind) {
        if let Some(session) = self.session.as_mut() {
            for seg in &mut session.segments {
                if seg.kind == from {
                    seg.kind = to;
                }
            }
        }
    }

    fn reclassify_after(&mut self, cutoff: f64, from: SegmentKind, to: SegmentKind) {
        let Some(current) = self.session.as_mut() else {
            return;
        };
        let mut result = Vec::with_capacity(current.segments.len() + 1);
        let mut offset = 0.0;
        for mut seg in current.segments.drain(..) {
            let end = offset + seg.duration;
            if seg.kind == from && end > cutoff {
                if offset < cutoff {
                    let before = cutoff - offset;
                    let mut first = seg.clone();
                    first.duration = before;
                    result.push(first);
                    seg.id = Uuid::new_v4();
                    seg.started_at =
                        seg.started_at + Duration::milliseconds((before * 1000.0).round() as i64);
                    seg.duration -= before;
                }
                seg.kind = to;
            }
            result.push(seg);
            offset = end;
        }
        current.segments = result;
    }
}
