use chrono::{DateTime, Datelike, Local, NaiveDate, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub const TIMER_MAX_SECONDS: f64 = 4.0 * 60.0 * 60.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StudyAppearance {
    System,
    Light,
    Dark,
}

impl Default for StudyAppearance {
    fn default() -> Self {
        Self::System
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StudyMode {
    Stopwatch,
    Focus,
}

impl Default for StudyMode {
    fn default() -> Self {
        Self::Focus
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FocusActivity {
    Learning,
    Practicing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SegmentKind {
    Credited,
    Pending,
    Excluded,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TimerPhase {
    Ready,
    Running,
    Paused,
    AwaitingConfirmation,
    Completed,
    BreakRunning,
    BreakPaused,
}

impl Default for TimerPhase {
    fn default() -> Self {
        Self::Ready
    }
}

impl TimerPhase {
    pub fn is_ticking(self) -> bool {
        matches!(
            self,
            Self::Running | Self::AwaitingConfirmation | Self::BreakRunning
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PauseReason {
    Manual,
    LidClosed,
    SystemSleep,
    ScreenOff,
    ScreenLocked,
    SessionInactive,
    Inactivity,
    Recovered,
    SaveFailed,
}

impl PauseReason {
    pub fn message(self) -> &'static str {
        match self {
            Self::Manual => "Paused. Take your time.",
            Self::LidClosed => "Paused when you closed your laptop.",
            Self::SystemSleep => "Paused when your PC went to sleep.",
            Self::ScreenOff => "Paused when your display went to sleep.",
            Self::ScreenLocked => "Paused when you locked your PC.",
            Self::SessionInactive => "Paused when your user session became inactive.",
            Self::Inactivity => "Paused because the check-in went unanswered.",
            Self::Recovered => "Progress recovered. Resume when you’re ready.",
            Self::SaveFailed => "Tracking paused. Your progress needs to be saved.",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SessionRating {
    Bad,
    #[serde(rename = "Not great", alias = "Difficult")]
    NotGreat,
    Okay,
    Good,
    Great,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FocusLevel {
    #[serde(rename = "Not much")]
    NotMuch,
    #[serde(rename = "A little")]
    ALittle,
    Somewhat,
    Mostly,
    Fully,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BreakTiming {
    Countdown,
    Stopwatch,
}

impl Default for BreakTiming {
    fn default() -> Self {
        Self::Countdown
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StudyChime {
    Off,
    Gentle,
    Bell,
    Marimba,
    Rise,
}

impl Default for StudyChime {
    fn default() -> Self {
        Self::Gentle
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CompletionAlert {
    StudyEnded,
    BlockEnded,
    BreakEnded,
}

impl CompletionAlert {
    pub fn title(self) -> &'static str {
        match self {
            Self::StudyEnded => "Time’s up",
            Self::BlockEnded => "Focus block complete",
            Self::BreakEnded => "Break’s over",
        }
    }

    pub fn body(self) -> &'static str {
        match self {
            Self::StudyEnded => "Your study session is saved. Take a moment to check in.",
            Self::BlockEnded => "Your Pomodoro break has started. Time to recharge.",
            Self::BreakEnded => {
                "Come back when you’re ready. Studying stays paused until you resume."
            }
        }
    }

    pub fn transition(
        previous: TimerPhase,
        next: TimerPhase,
        was_study_break: bool,
    ) -> Option<Self> {
        if previous == TimerPhase::BreakRunning
            && (next == TimerPhase::Completed || (was_study_break && next == TimerPhase::Paused))
        {
            return Some(Self::BreakEnded);
        }
        if matches!(
            previous,
            TimerPhase::Running | TimerPhase::AwaitingConfirmation
        ) {
            if next == TimerPhase::Completed {
                return Some(Self::StudyEnded);
            }
            if next == TimerPhase::BreakRunning {
                return Some(Self::BlockEnded);
            }
        }
        None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PomodoroStyle {
    Balanced,
    Classic,
    Longer,
}

impl Default for PomodoroStyle {
    fn default() -> Self {
        Self::Balanced
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PomodoroPlan {
    pub blocks: Vec<f64>,
    pub break_seconds: f64,
    pub style: PomodoroStyle,
}

impl PomodoroPlan {
    pub fn new(study_seconds: f64, style: PomodoroStyle, break_seconds: f64) -> Self {
        let total = if study_seconds.is_finite() {
            study_seconds.round().clamp(1.0, TIMER_MAX_SECONDS)
        } else {
            1500.0
        };
        let brk = if break_seconds.is_finite() {
            break_seconds.clamp(1.0, 1800.0)
        } else {
            300.0
        };
        let blocks = if style == PomodoroStyle::Balanced {
            let count = ((total / 1800.0).round() as usize).max(1);
            let base = (total / count as f64).floor();
            let rem = total - base * count as f64;
            (0..count)
                .map(|i| base + if (i as f64) < rem { 1.0 } else { 0.0 })
                .collect()
        } else {
            let size = if style == PomodoroStyle::Classic {
                1500.0
            } else {
                2100.0
            };
            let count = (total / size).ceil() as usize;
            (0..count)
                .map(|i| size.min(total - (i as f64) * size))
                .collect()
        };
        Self {
            blocks,
            break_seconds: brk,
            style,
        }
    }

    pub fn total_seconds(&self) -> f64 {
        let study: f64 = self.blocks.iter().sum();
        let breaks = self.blocks.len().saturating_sub(1) as f64 * self.break_seconds;
        study + breaks
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PomodoroRun {
    pub plan: PomodoroPlan,
    pub boundaries: Vec<f64>,
    pub index: usize,
    pub waiting_for_next_block: bool,
}

impl PomodoroRun {
    pub fn new(plan: PomodoroPlan, credited_offset: f64) -> Self {
        let mut end = credited_offset;
        let boundaries = plan
            .blocks
            .iter()
            .map(|&b| {
                end += b;
                end
            })
            .collect();
        Self {
            plan,
            boundaries,
            index: 0,
            waiting_for_next_block: false,
        }
    }

    pub fn current_boundary(&self) -> f64 {
        if self.boundaries.is_empty() {
            return 0.0;
        }
        self.boundaries[self.index.min(self.boundaries.len() - 1)]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReportChartStyle {
    Bars,
    Line,
}

impl Default for ReportChartStyle {
    fn default() -> Self {
        Self::Bars
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProgressPeriod {
    Day,
    Week,
    Month,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TaskPeriod {
    Day,
    Week,
    Month,
    Year,
}

impl TaskPeriod {
    pub fn as_key_prefix(self) -> &'static str {
        match self {
            Self::Day => "Day",
            Self::Week => "Week",
            Self::Month => "Month",
            Self::Year => "Year",
        }
    }

    pub fn anchor_key(self, date: NaiveDate) -> String {
        let start = match self {
            Self::Day => date,
            Self::Week => {
                let offset = date.weekday().num_days_from_monday() as i64;
                date - chrono::Duration::days(offset)
            }
            Self::Month => NaiveDate::from_ymd_opt(date.year(), date.month(), 1).unwrap_or(date),
            Self::Year => NaiveDate::from_ymd_opt(date.year(), 1, 1).unwrap_or(date),
        };
        start.format("%Y-%m-%d").to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudySegment {
    pub id: Uuid,
    pub started_at: DateTime<Utc>,
    pub duration: f64,
    pub kind: SegmentKind,
    #[serde(default)]
    pub study_day_key: Option<String>,
    #[serde(default)]
    pub focus_activity: Option<FocusActivity>,
}

impl StudySegment {
    pub fn new(started_at: DateTime<Utc>, duration: f64, kind: SegmentKind) -> Self {
        Self {
            id: Uuid::new_v4(),
            started_at,
            duration,
            kind,
            study_day_key: None,
            focus_activity: None,
        }
    }

    pub fn ended_at(&self) -> DateTime<Utc> {
        self.started_at + chrono::Duration::milliseconds((self.duration * 1000.0).round() as i64)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudySession {
    pub id: Uuid,
    pub started_at: DateTime<Utc>,
    #[serde(default)]
    pub finished_at: Option<DateTime<Utc>>,
    pub subject: String,
    #[serde(default)]
    pub detail: Option<String>,
    pub mode: StudyMode,
    pub target_seconds: f64,
    #[serde(default)]
    pub segments: Vec<StudySegment>,
    #[serde(default)]
    pub rating: Option<SessionRating>,
    #[serde(default)]
    pub focus_level: Option<FocusLevel>,
    #[serde(default)]
    pub session_notes: Option<String>,
    #[serde(default)]
    pub next_session_note: Option<String>,
    #[serde(default)]
    pub revisit_topic: Option<String>,
    #[serde(default)]
    pub learning: String,
    #[serde(default)]
    pub improvement: String,
    #[serde(default)]
    pub revisit: bool,
    #[serde(default)]
    pub reviewed: bool,
    #[serde(default)]
    pub group_id: Option<Uuid>,
}

impl StudySession {
    pub fn new(
        started_at: DateTime<Utc>,
        subject: String,
        mode: StudyMode,
        target_seconds: f64,
    ) -> Self {
        Self {
            id: Uuid::new_v4(),
            started_at,
            finished_at: None,
            subject,
            detail: None,
            mode,
            target_seconds,
            segments: Vec::new(),
            rating: None,
            focus_level: None,
            session_notes: None,
            next_session_note: None,
            revisit_topic: None,
            learning: String::new(),
            improvement: String::new(),
            revisit: false,
            reviewed: false,
            group_id: None,
        }
    }

    pub fn display_subject(&self) -> &str {
        let trimmed = self.subject.trim();
        if trimmed.is_empty() {
            "Miscellaneous"
        } else {
            trimmed
        }
    }

    pub fn display_detail(&self) -> Option<String> {
        self.detail
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    }

    pub fn display_revisit_topic(&self) -> Option<String> {
        self.revisit_topic
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    }

    pub fn duration_of(&self, kind: SegmentKind) -> f64 {
        self.segments
            .iter()
            .filter(|s| s.kind == kind)
            .map(|s| s.duration)
            .sum()
    }

    pub fn studied_seconds(&self) -> f64 {
        self.duration_of(SegmentKind::Credited)
    }

    pub fn pending_seconds(&self) -> f64 {
        self.duration_of(SegmentKind::Pending)
    }

    pub fn excluded_seconds(&self) -> f64 {
        self.duration_of(SegmentKind::Excluded)
    }

    pub fn recorded_seconds(&self) -> f64 {
        self.segments.iter().map(|s| s.duration).sum()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyTip {
    pub id: Uuid,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyTask {
    pub id: Uuid,
    pub title: String,
    pub is_completed: bool,
    pub period: TaskPeriod,
    pub anchor_key: String,
    pub created_at: DateTime<Utc>,
    #[serde(default)]
    pub completed_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyDayType {
    pub id: Uuid,
    pub name: String,
    #[serde(default)]
    pub archived: bool,
}

impl StudyDayType {
    pub fn defaults() -> Vec<Self> {
        vec![
            Self {
                id: Uuid::parse_str("1C9C0020-0000-4000-8000-000000000001").unwrap(),
                name: "Home".to_string(),
                archived: false,
            },
            Self {
                id: Uuid::parse_str("1C9C0020-0000-4000-8000-000000000002").unwrap(),
                name: "College".to_string(),
                archived: false,
            },
            Self {
                id: Uuid::parse_str("1C9C0020-0000-4000-8000-000000000003").unwrap(),
                name: "Exam".to_string(),
                archived: false,
            },
        ]
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudySettings {
    #[serde(default = "default_focus_minutes")]
    pub focus_minutes: i32,
    #[serde(default)]
    pub focus_seconds: Option<f64>,
    #[serde(default)]
    pub pomodoro_enabled: Option<bool>,
    #[serde(default)]
    pub pomodoro_style: Option<PomodoroStyle>,
    #[serde(default)]
    pub goal_display_minutes: Option<bool>,
    #[serde(default)]
    pub report_chart_style: Option<ReportChartStyle>,
    #[serde(default)]
    pub report_display_minutes: Option<bool>,
    #[serde(default)]
    pub start_delay_seconds: Option<i32>,
    #[serde(default)]
    pub appearance: Option<StudyAppearance>,
    #[serde(default)]
    pub personal_tips: Option<Vec<StudyTip>>,
    #[serde(default)]
    pub focus_activity: Option<FocusActivity>,
    #[serde(default)]
    pub focus_shortcuts: Option<Vec<f64>>,
    #[serde(default)]
    pub break_shortcuts: Option<Vec<f64>>,
    #[serde(default = "default_break_minutes")]
    pub break_minutes: i32,
    #[serde(default)]
    pub break_seconds: Option<f64>,
    #[serde(default)]
    pub break_sound_enabled: Option<bool>,
    #[serde(default)]
    pub break_timing: Option<BreakTiming>,
    #[serde(default)]
    pub next_session_sources: Option<HashMap<String, Uuid>>,
    #[serde(default)]
    pub dismissed_next_session_notes: Option<Vec<Uuid>>,
    #[serde(default = "default_true")]
    pub idle_checks_enabled: bool,
    #[serde(default = "default_idle_minutes")]
    pub idle_minutes: i32,
    #[serde(default = "default_true")]
    pub sound_enabled: bool,
    #[serde(default)]
    pub completion_chime: Option<StudyChime>,
    #[serde(default)]
    pub completion_notifications_enabled: Option<bool>,
    #[serde(default)]
    pub show_yesterday_total: Option<bool>,
    #[serde(default)]
    pub daily_goal_minutes: Option<i32>,
    #[serde(default)]
    pub day_types: Option<Vec<StudyDayType>>,
    #[serde(default)]
    pub day_type_assignments: Option<HashMap<String, Uuid>>,
    #[serde(default)]
    pub minimum_day_minutes: Option<i32>,
    #[serde(default)]
    pub dismissed_digest_week: Option<String>,
    #[serde(default)]
    pub digest_shown_week: Option<String>,
    #[serde(default)]
    pub digest_shown_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub daily_goal_enabled: Option<bool>,
    #[serde(default)]
    pub weekly_goal_minutes: Option<i32>,
    #[serde(default)]
    pub weekly_goal_enabled: Option<bool>,
    #[serde(default)]
    pub daily_goal_history: Option<HashMap<String, i32>>,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub greetings_enabled: Option<bool>,
    #[serde(default)]
    pub greeting_queues: Option<HashMap<String, Vec<usize>>>,
    #[serde(default)]
    pub last_greeting_index: Option<usize>,
    #[serde(default)]
    pub last_greeting_study_day: Option<String>,
    #[serde(default)]
    pub last_greeting_seen_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub show_weekly_total: Option<bool>,
    #[serde(default)]
    pub show_monthly_total: Option<bool>,
}

fn default_focus_minutes() -> i32 {
    25
}
fn default_break_minutes() -> i32 {
    5
}
fn default_idle_minutes() -> i32 {
    10
}
fn default_true() -> bool {
    true
}

impl Default for StudySettings {
    fn default() -> Self {
        Self {
            focus_minutes: 25,
            focus_seconds: None,
            pomodoro_enabled: None,
            pomodoro_style: None,
            goal_display_minutes: None,
            report_chart_style: None,
            report_display_minutes: None,
            start_delay_seconds: None,
            appearance: Some(StudyAppearance::System),
            personal_tips: None,
            focus_activity: Some(FocusActivity::Learning),
            focus_shortcuts: None,
            break_shortcuts: None,
            break_minutes: 5,
            break_seconds: None,
            break_sound_enabled: Some(true),
            break_timing: Some(BreakTiming::Countdown),
            next_session_sources: None,
            dismissed_next_session_notes: None,
            idle_checks_enabled: true,
            idle_minutes: 10,
            sound_enabled: true,
            completion_chime: Some(StudyChime::Gentle),
            completion_notifications_enabled: Some(false),
            show_yesterday_total: Some(true),
            daily_goal_minutes: Some(60),
            day_types: None,
            day_type_assignments: None,
            minimum_day_minutes: Some(10),
            dismissed_digest_week: None,
            digest_shown_week: None,
            digest_shown_at: None,
            daily_goal_enabled: Some(true),
            weekly_goal_minutes: None,
            weekly_goal_enabled: Some(true),
            daily_goal_history: None,
            display_name: Some(String::new()),
            greetings_enabled: Some(true),
            greeting_queues: None,
            last_greeting_index: None,
            last_greeting_study_day: None,
            last_greeting_seen_at: None,
            show_weekly_total: Some(true),
            show_monthly_total: Some(false),
        }
    }
}

impl StudySettings {
    pub fn focus_duration(&self) -> f64 {
        self.focus_seconds
            .unwrap_or((self.focus_minutes * 60) as f64)
            .clamp(1.0, TIMER_MAX_SECONDS)
    }

    pub fn break_duration(&self) -> f64 {
        self.break_seconds
            .unwrap_or((self.break_minutes * 60) as f64)
            .clamp(1.0, TIMER_MAX_SECONDS)
    }

    pub fn idle_threshold(&self) -> f64 {
        (self.idle_minutes.max(1) as f64) * 60.0
    }

    pub fn start_delay(&self) -> i32 {
        self.start_delay_seconds.unwrap_or(0).clamp(0, 60)
    }

    pub fn minimum_day_duration(&self) -> f64 {
        (self.minimum_day_minutes.unwrap_or(10).clamp(0, 120) as f64) * 60.0
    }

    pub fn selected_chime(&self) -> StudyChime {
        self.completion_chime.unwrap_or(StudyChime::Gentle)
    }

    pub fn greeting_name(&self) -> String {
        Self::normalized_name(self.display_name.as_deref().unwrap_or(""))
    }

    pub fn normalized_name(value: &str) -> String {
        value
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(30)
            .collect()
    }

    pub fn saved_focus_shortcuts(&self) -> Vec<f64> {
        let base = self
            .focus_shortcuts
            .as_deref()
            .unwrap_or(&[900.0, 1500.0, 2700.0, 3600.0]);
        let mut set: HashSet<i64> = HashSet::new();
        for &v in base {
            if v.is_finite() && (1.0..=TIMER_MAX_SECONDS).contains(&v) {
                set.insert(v.round() as i64);
            }
        }
        let mut out: Vec<f64> = set.into_iter().map(|v| v as f64).collect();
        out.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        out
    }

    pub fn saved_break_shortcuts(&self) -> Vec<f64> {
        let base = self
            .break_shortcuts
            .as_deref()
            .unwrap_or(&[300.0, 600.0, 900.0, 1200.0]);
        let mut set: HashSet<i64> = HashSet::new();
        for &v in base {
            if v.is_finite() && (1.0..=TIMER_MAX_SECONDS).contains(&v) {
                set.insert(v.round() as i64);
            }
        }
        let mut out: Vec<f64> = set.into_iter().map(|v| v as f64).collect();
        out.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        out
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeSample {
    pub date: DateTime<Utc>,
    pub awake: f64,
    pub continuous: f64,
}

impl TimeSample {
    pub fn new(date: DateTime<Utc>, awake: f64, continuous: Option<f64>) -> Self {
        Self {
            date,
            awake,
            continuous: continuous.unwrap_or(awake),
        }
    }
}

pub fn local_date_key(dt: DateTime<Utc>) -> String {
    let local = dt.with_timezone(&Local);
    local.format("%Y-%m-%d").to_string()
}

pub fn parse_date_key(key: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(key, "%Y-%m-%d").ok()
}

pub fn local_start_of_day(date: NaiveDate) -> DateTime<Utc> {
    let naive = date.and_hms_opt(0, 0, 0).unwrap();
    Local
        .from_local_datetime(&naive)
        .earliest()
        .map(|d| d.with_timezone(&Utc))
        .unwrap_or_else(|| Utc.from_utc_datetime(&naive))
}

pub struct StudyFormat;

impl StudyFormat {
    pub fn countdown(seconds: f64) -> String {
        Self::clock(seconds.max(0.0).ceil())
    }

    pub fn clock(seconds: f64) -> String {
        let value = seconds.max(0.0).floor() as u64;
        let hours = value / 3600;
        let minutes = (value % 3600) / 60;
        let secs = value % 60;
        if hours > 0 {
            format!("{}:{:02}:{:02}", hours, minutes, secs)
        } else {
            format!("{:02}:{:02}", minutes, secs)
        }
    }

    pub fn duration(seconds: f64) -> String {
        let safe = if seconds.is_finite() {
            seconds.max(0.0)
        } else {
            0.0
        };
        let minutes = (safe / 60.0).floor() as u64;
        let hours = minutes / 60;
        if safe > 0.0 && minutes == 0 {
            return "<1m".to_string();
        }
        if hours > 0 && minutes % 60 == 0 {
            return format!("{}h", hours);
        }
        if hours > 0 {
            format!("{}h {}m", hours, minutes % 60)
        } else {
            format!("{}m", minutes)
        }
    }
}
