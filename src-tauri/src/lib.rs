mod chime;
pub mod core;
mod device;
mod persistence;

use crate::core::{
    next_greeting, BreakTiming, CompletionAlert, FocusActivity, PauseReason, PomodoroPlan,
    StudyChime, StudyMode, StudySession, StudySettings, StudyTask, TimerEngine, TimerPhase,
};
use crate::device::{DeviceMonitor, SystemStudyClock};
use crate::persistence::StudyStore;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub now: DateTime<Utc>,
    pub sessions: Vec<StudySession>,
    pub engine: TimerEngine,
    pub settings: StudySettings,
    pub tasks: Vec<StudyTask>,
    pub notes: HashMap<String, String>,
    pub save_error: Option<String>,
    pub data_recovery_notice: Option<String>,
    pub device_warning: Option<String>,
    pub can_track: bool,
    pub start_delay_remaining: Option<i32>,
    pub opening_greeting: Option<String>,
    pub greeting_style: String,
    pub break_finished: bool,
}

struct PendingStart {
    is_resume: bool,
    mode: StudyMode,
    target_seconds: f64,
    subject: String,
    detail: Option<String>,
    pomodoro_plan: Option<PomodoroPlan>,
    activity: Option<FocusActivity>,
}

struct AppRuntime {
    store: StudyStore,
    clock: SystemStudyClock,
    device: Option<DeviceMonitor>,
    sessions: Vec<StudySession>,
    engine: TimerEngine,
    settings: StudySettings,
    tasks: Vec<StudyTask>,
    notes: HashMap<String, String>,
    save_error: Option<String>,
    data_recovery_notice: Option<String>,
    last_checkpoint_continuous: f64,
    start_delay_remaining: Option<i32>,
    pending_start: Option<PendingStart>,
    opening_greeting: Option<String>,
    greeting_style: String,
    break_finished: bool,
}

impl AppRuntime {
    fn new() -> Result<Self, String> {
        let mut store = StudyStore::open_default()?;
        let loaded = store.load()?;
        let data_recovery_notice = if loaded.recovery_issues.is_empty() {
            None
        } else {
            Some(format!(
                "Some saved data ({}) couldn't be read and was backed up in the recovery folder.",
                loaded.recovery_issues.join(", ")
            ))
        };
        let clock = SystemStudyClock::new();
        let sample = clock.sample();
        let mut engine = loaded.engine;
        engine.update_study_day(sample);

        let mut runtime = Self {
            store,
            clock,
            device: None,
            sessions: loaded.sessions,
            engine,
            settings: loaded.settings,
            tasks: loaded.tasks,
            notes: loaded.notes,
            save_error: None,
            data_recovery_notice,
            last_checkpoint_continuous: sample.continuous,
            start_delay_remaining: None,
            pending_start: None,
            opening_greeting: None,
            greeting_style: "none".to_string(),
            break_finished: false,
        };
        runtime.compute_opening_greeting();
        Ok(runtime)
    }

    fn compute_opening_greeting(&mut self) {
        if self.settings.greetings_enabled == Some(false) {
            self.opening_greeting = None;
            self.greeting_style = "none".to_string();
            return;
        }
        let now = Utc::now();
        let study_day_key = self
            .engine
            .study_day
            .as_ref()
            .map(|d| d.key.clone())
            .unwrap_or_else(|| crate::core::local_date_key(now));
        let first_of_day = self.settings.last_greeting_study_day.as_deref() != Some(&study_day_key);
        let away_secs = self
            .settings
            .last_greeting_seen_at
            .map(|t| (now - t).num_seconds() as f64)
            .unwrap_or(9999.0);
        let timer_running = self.engine.phase.is_ticking();
        let style = if first_of_day {
            if timer_running {
                "corner"
            } else {
                "intro"
            }
        } else if away_secs >= 1800.0 {
            "corner"
        } else {
            "none"
        };
        if style != "none" {
            let text = next_greeting(&mut self.settings, now);
            self.opening_greeting = Some(text);
            self.greeting_style = style.to_string();
            self.settings.last_greeting_study_day = Some(study_day_key);
            self.settings.last_greeting_seen_at = Some(now);
            self.persist(&HashSet::new(), false, false);
        } else {
            self.settings.last_greeting_seen_at = Some(now);
            self.greeting_style = "none".to_string();
        }
    }

    fn sync_active_session_into_list(&mut self) {
        if let Some(active) = self.engine.session.clone() {
            if let Some(existing) = self.sessions.iter_mut().find(|s| s.id == active.id) {
                *existing = active;
            } else {
                self.sessions.insert(0, active);
            }
            self.sessions
                .sort_by(|a, b| b.started_at.cmp(&a.started_at));
        }
    }

    fn persist(&mut self, deleting: &HashSet<Uuid>, include_tasks: bool, include_notes: bool) -> bool {
        self.sync_active_session_into_list();
        let tasks_opt = if include_tasks {
            Some(self.tasks.as_slice())
        } else {
            None
        };
        let notes_opt = if include_notes {
            Some(&self.notes)
        } else {
            None
        };
        match self.store.save(
            &self.sessions,
            &self.engine,
            &self.settings,
            tasks_opt,
            deleting,
            notes_opt,
        ) {
            Ok(()) => {
                self.save_error = None;
                self.last_checkpoint_continuous = self.clock.sample().continuous;
                true
            }
            Err(err) => {
                self.save_error = Some(err);
                self.engine.mark_save_failure();
                false
            }
        }
    }

    fn can_track(&self) -> bool {
        if self.save_error.is_some() {
            return false;
        }
        self.device
            .as_ref()
            .map(|d| d.flags.can_start())
            .unwrap_or(true)
    }

    fn device_warning(&self) -> Option<String> {
        self.device
            .as_ref()
            .and_then(|d| d.flags.blocking_message())
            .map(|s| s.to_string())
    }

    fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            now: Utc::now(),
            sessions: self.sessions.clone(),
            engine: self.engine.clone(),
            settings: self.settings.clone(),
            tasks: self.tasks.clone(),
            notes: self.notes.clone(),
            save_error: self.save_error.clone(),
            data_recovery_notice: self.data_recovery_notice.clone(),
            device_warning: self.device_warning(),
            can_track: self.can_track(),
            start_delay_remaining: self.start_delay_remaining,
            opening_greeting: self.opening_greeting.clone(),
            greeting_style: self.greeting_style.clone(),
            break_finished: self.break_finished,
        }
    }

    fn handle_completion_effects(
        &mut self,
        app: &AppHandle,
        previous_phase: TimerPhase,
        was_study_break: bool,
    ) {
        if let Some(alert) =
            CompletionAlert::transition(previous_phase, self.engine.phase, was_study_break)
        {
            if alert == CompletionAlert::BreakEnded {
                self.break_finished = true;
            }
            let saved = self.persist(&HashSet::new(), false, false);
            if !saved {
                return;
            }
            let chime = self.settings.selected_chime();
            let should_chime = match alert {
                CompletionAlert::BreakEnded => {
                    chime != StudyChime::Off && self.settings.break_sound_enabled.unwrap_or(true)
                }
                CompletionAlert::StudyEnded | CompletionAlert::BlockEnded => {
                    chime != StudyChime::Off && self.settings.sound_enabled
                }
            };
            if should_chime {
                chime::play_chime(chime);
            }
            if self.settings.completion_notifications_enabled.unwrap_or(false) {
                let _ = app
                    .notification()
                    .builder()
                    .title(alert.title())
                    .body(alert.body())
                    .show();
            }
        }
    }
}

struct SharedState(Arc<Mutex<AppRuntime>>);

fn emit_snapshot(app: &AppHandle, snap: &AppSnapshot) {
    let _ = app.emit("study-state", snap);
}

#[tauri::command]
fn get_state(state: State<SharedState>) -> Result<AppSnapshot, String> {
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    Ok(guard.snapshot())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartArgs {
    mode: StudyMode,
    target_seconds: f64,
    subject: String,
    detail: Option<String>,
    pomodoro_plan: Option<PomodoroPlan>,
    activity: Option<FocusActivity>,
}

#[tauri::command]
fn start_study(
    app: AppHandle,
    state: State<SharedState>,
    args: StartArgs,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if !guard.can_track() {
        return Ok(guard.snapshot());
    }
    guard.break_finished = false;
    // If a previous paused session exists from an earlier day, finish & save it first
    if guard.engine.phase == TimerPhase::Paused && guard.engine.previous_session_id.is_some() {
        let sample = guard.clock.sample();
        guard.engine.finish(sample);
        guard.persist(&HashSet::new(), false, false);
    }
    let delay = guard.settings.start_delay();
    if delay > 0 {
        guard.start_delay_remaining = Some(delay);
        guard.pending_start = Some(PendingStart {
            is_resume: false,
            mode: args.mode,
            target_seconds: args.target_seconds,
            subject: args.subject,
            detail: args.detail,
            pomodoro_plan: args.pomodoro_plan,
            activity: args.activity,
        });
    } else {
        let sample = guard.clock.sample();
        guard.engine.start(
            args.mode,
            args.target_seconds,
            &args.subject,
            sample,
            args.pomodoro_plan,
            args.activity,
        );
        if let Some(d) = args.detail {
            guard.engine.update_session_detail(&d);
        }
        guard.persist(&HashSet::new(), false, false);
    }
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn cancel_start(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.start_delay_remaining = None;
    guard.pending_start = None;
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn pause_study(
    app: AppHandle,
    state: State<SharedState>,
    reason: Option<PauseReason>,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.start_delay_remaining = None;
    guard.pending_start = None;
    let sample = guard.clock.sample();
    guard
        .engine
        .pause(reason.unwrap_or(PauseReason::Manual), sample);
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn resume_study(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if !guard.can_track() {
        return Ok(guard.snapshot());
    }
    guard.break_finished = false;
    let delay = guard.settings.start_delay();
    if delay > 0 && guard.engine.phase == TimerPhase::Paused {
        guard.start_delay_remaining = Some(delay);
        guard.pending_start = Some(PendingStart {
            is_resume: true,
            mode: StudyMode::Focus,
            target_seconds: 1500.0,
            subject: String::new(),
            detail: None,
            pomodoro_plan: None,
            activity: None,
        });
    } else {
        let sample = guard.clock.sample();
        guard.engine.resume(sample);
        guard.persist(&HashSet::new(), false, false);
    }
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn finish_study(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.start_delay_remaining = None;
    guard.pending_start = None;
    guard.break_finished = false;
    let sample = guard.clock.sample();
    guard.engine.finish(sample);
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn reset_timer(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.start_delay_remaining = None;
    guard.pending_start = None;
    guard.break_finished = false;
    if guard.engine.session.is_some() && guard.engine.phase != TimerPhase::Completed {
        let sample = guard.clock.sample();
        guard.engine.finish(sample);
        if !guard.persist(&HashSet::new(), false, false) {
            return Ok(guard.snapshot());
        }
    }
    guard.engine.reset_to_ready();
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn confirm_presence(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    let prev = guard.engine.phase;
    let was_study_break = guard.engine.returns_to_study_after_break == Some(true);
    let sample = guard.clock.sample();
    let settings = guard.settings.clone();
    guard.engine.confirm_presence(sample, &settings);
    guard.persist(&HashSet::new(), false, false);
    guard.handle_completion_effects(&app, prev, was_study_break);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn start_break(
    app: AppHandle,
    state: State<SharedState>,
    seconds: f64,
    timing: BreakTiming,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if !guard.can_track() {
        return Ok(guard.snapshot());
    }
    guard.break_finished = false;
    let sample = guard.clock.sample();
    guard.engine.start_break(seconds, sample, timing);
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn take_session_break(
    app: AppHandle,
    state: State<SharedState>,
    seconds: f64,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if !guard.can_track() {
        return Ok(guard.snapshot());
    }
    guard.break_finished = false;
    let sample = guard.clock.sample();
    guard.engine.take_study_break(seconds, sample);
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn skip_break(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.break_finished = false;
    guard.engine.skip_break();
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn set_time_remaining(
    app: AppHandle,
    state: State<SharedState>,
    seconds: f64,
    resume_after: bool,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.engine.set_time_remaining(seconds) && resume_after && guard.can_track() {
        let sample = guard.clock.sample();
        guard.engine.resume(sample);
    }
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn change_focus_activity(
    app: AppHandle,
    state: State<SharedState>,
    activity: Option<FocusActivity>,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    let sample = guard.clock.sample();
    let idle = guard.device.as_ref().map(|d| d.idle_seconds()).unwrap_or(0.0);
    let settings = guard.settings.clone();
    guard
        .engine
        .change_focus_activity(activity, sample, idle, &settings);
    guard.settings.focus_activity = activity;
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn update_active_session_meta(
    app: AppHandle,
    state: State<SharedState>,
    subject: Option<String>,
    detail: Option<String>,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(s) = subject {
        guard.engine.update_session_subject(&s);
    }
    if let Some(d) = detail {
        guard.engine.update_session_detail(&d);
    }
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn restore_excluded(
    app: AppHandle,
    state: State<SharedState>,
    session_id: Uuid,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.engine.session.as_ref().map(|s| s.id) == Some(session_id) {
        guard.engine.restore_excluded(Utc::now());
    } else if let Some(s) = guard.sessions.iter_mut().find(|s| s.id == session_id) {
        for seg in &mut s.segments {
            if seg.kind == crate::core::SegmentKind::Excluded {
                seg.kind = crate::core::SegmentKind::Credited;
            }
        }
    }
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn dismiss_completion(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.engine.dismiss_completion();
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn save_session(
    app: AppHandle,
    state: State<SharedState>,
    session: StudySession,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.engine.update_session(&session);
    if let Some(existing) = guard.sessions.iter_mut().find(|s| s.id == session.id) {
        *existing = session;
    } else {
        guard.sessions.insert(0, session);
    }
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn delete_session(
    app: AppHandle,
    state: State<SharedState>,
    session_id: Uuid,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.engine.session.as_ref().map(|s| s.id) == Some(session_id) {
        guard.engine.reset_to_ready();
        // Force clear if not yet completed
        if guard.engine.session.as_ref().map(|s| s.id) == Some(session_id) {
            guard.engine = TimerEngine::default();
            guard.engine.update_study_day(guard.clock.sample());
        }
    }
    guard.sessions.retain(|s| s.id != session_id);
    let mut deleting = HashSet::new();
    deleting.insert(session_id);
    guard.persist(&deleting, false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn combine_sessions(
    app: AppHandle,
    state: State<SharedState>,
    session_ids: Vec<Uuid>,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if session_ids.len() >= 2 {
        let group_id = Uuid::new_v4();
        let set: HashSet<Uuid> = session_ids.into_iter().collect();
        for s in &mut guard.sessions {
            if set.contains(&s.id) {
                s.group_id = Some(group_id);
            }
        }
        guard.persist(&HashSet::new(), false, false);
    }
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn separate_session_group(
    app: AppHandle,
    state: State<SharedState>,
    group_id: Uuid,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    for s in &mut guard.sessions {
        if s.group_id == Some(group_id) {
            s.group_id = None;
        }
    }
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<SharedState>,
    settings: StudySettings,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.settings = settings;
    guard.persist(&HashSet::new(), false, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn save_tasks(
    app: AppHandle,
    state: State<SharedState>,
    tasks: Vec<StudyTask>,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.tasks = tasks;
    guard.persist(&HashSet::new(), true, false);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn save_note(
    app: AppHandle,
    state: State<SharedState>,
    key: String,
    text: String,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if text.trim().is_empty() {
        guard.notes.remove(&key);
    } else {
        guard.notes.insert(key, text);
    }
    guard.persist(&HashSet::new(), false, true);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn preview_chime(chime: StudyChime) {
    chime::play_chime(chime);
}

#[tauri::command]
fn dismiss_greeting(
    app: AppHandle,
    state: State<SharedState>,
    to_header: bool,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if to_header && guard.greeting_style == "intro" {
        guard.greeting_style = "header".to_string();
    } else {
        guard.greeting_style = "none".to_string();
        guard.opening_greeting = None;
    }
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn dismiss_recovery_notice(
    app: AppHandle,
    state: State<SharedState>,
) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.data_recovery_notice = None;
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn retry_save(app: AppHandle, state: State<SharedState>) -> Result<AppSnapshot, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.persist(&HashSet::new(), true, true);
    let snap = guard.snapshot();
    drop(guard);
    emit_snapshot(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn open_data_folder() -> Result<(), String> {
    let dir = StudyStore::default_data_dir();
    let _ = std::fs::create_dir_all(&dir);
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer").arg(&dir).spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(&dir).spawn();
    }
    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<SharedState>) -> Result<bool, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    guard.start_delay_remaining = None;
    guard.pending_start = None;
    if guard.engine.phase.is_ticking() {
        let sample = guard.clock.sample();
        guard.engine.pause(PauseReason::Manual, sample);
    }
    if guard.persist(&HashSet::new(), true, true) {
        drop(guard);
        app.exit(0);
        Ok(true)
    } else {
        let snap = guard.snapshot();
        drop(guard);
        emit_snapshot(&app, &snap);
        Ok(false)
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn run() {
    let runtime = Arc::new(Mutex::new(
        AppRuntime::new().expect("Failed to initialize Study runtime"),
    ));

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(SharedState(runtime.clone()))
        .setup(move |app| {
            let handle = app.handle().clone();

            // Attach Win32 DeviceMonitor (sleep, lid close, display off, screen lock)
            {
                let rt_for_device = runtime.clone();
                let handle_for_device = handle.clone();
                let monitor = DeviceMonitor::start(move |reason| {
                    if let Ok(mut guard) = rt_for_device.lock() {
                        guard.start_delay_remaining = None;
                        guard.pending_start = None;
                        if guard.engine.phase.is_ticking() {
                            let sample = guard.clock.sample();
                            guard.engine.pause(reason, sample);
                            guard.persist(&HashSet::new(), false, false);
                        }
                        let snap = guard.snapshot();
                        drop(guard);
                        emit_snapshot(&handle_for_device, &snap);
                    }
                });
                if let Ok(mut guard) = runtime.lock() {
                    guard.device = Some(monitor);
                }
            }

            // Build Windows System Tray
            let show_i = MenuItem::with_id(app, "show", "Show Study", true, None::<&str>)?;
            let toggle_i =
                MenuItem::with_id(app, "toggle", "Pause / Resume", true, None::<&str>)?;
            let finish_i =
                MenuItem::with_id(app, "finish", "Finish session", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Study", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &toggle_i, &finish_i, &quit_i])?;

            let rt_tray = runtime.clone();
            let _tray = TrayIconBuilder::with_id("study-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Study")
                .menu(&menu)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "toggle" => {
                        if let Ok(mut guard) = rt_tray.lock() {
                            let sample = guard.clock.sample();
                            if guard.engine.phase.is_ticking() {
                                guard.engine.pause(PauseReason::Manual, sample);
                            } else if matches!(
                                guard.engine.phase,
                                TimerPhase::Paused | TimerPhase::BreakPaused
                            ) && guard.can_track()
                            {
                                guard.engine.resume(sample);
                            }
                            guard.persist(&HashSet::new(), false, false);
                            let snap = guard.snapshot();
                            drop(guard);
                            emit_snapshot(app, &snap);
                        }
                    }
                    "finish" => {
                        if let Ok(mut guard) = rt_tray.lock() {
                            if guard.engine.session.is_some()
                                && guard.engine.phase != TimerPhase::Completed
                            {
                                let sample = guard.clock.sample();
                                guard.engine.finish(sample);
                                guard.persist(&HashSet::new(), false, false);
                                let snap = guard.snapshot();
                                drop(guard);
                                emit_snapshot(app, &snap);
                                show_main_window(app);
                            }
                        }
                    }
                    "quit" => {
                        if let Ok(mut guard) = rt_tray.lock() {
                            if guard.engine.phase.is_ticking() {
                                let sample = guard.clock.sample();
                                guard.engine.pause(PauseReason::Manual, sample);
                            }
                            if guard.persist(&HashSet::new(), true, true) {
                                drop(guard);
                                app.exit(0);
                            } else {
                                let snap = guard.snapshot();
                                drop(guard);
                                emit_snapshot(app, &snap);
                                show_main_window(app);
                            }
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            // Background 1-second timer tick & 5-second checkpoint loop
            let rt_tick = runtime.clone();
            let handle_tick = handle.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(1));
                let mut maybe_snap = None;
                let mut tooltip_text: Option<String> = None;

                if let Ok(mut guard) = rt_tick.lock() {
                    let mut changed = false;

                    // Handle start-delay countdown
                    if let Some(rem) = guard.start_delay_remaining {
                        if rem <= 1 {
                            guard.start_delay_remaining = None;
                            if let Some(pending) = guard.pending_start.take() {
                                let sample = guard.clock.sample();
                                if pending.is_resume {
                                    guard.engine.resume(sample);
                                } else {
                                    guard.engine.start(
                                        pending.mode,
                                        pending.target_seconds,
                                        &pending.subject,
                                        sample,
                                        pending.pomodoro_plan,
                                        pending.activity,
                                    );
                                    if let Some(d) = pending.detail {
                                        guard.engine.update_session_detail(&d);
                                    }
                                }
                                guard.persist(&HashSet::new(), false, false);
                            }
                        } else {
                            guard.start_delay_remaining = Some(rem - 1);
                        }
                        changed = true;
                    } else if guard.engine.phase.is_ticking() {
                        let prev = guard.engine.phase;
                        let was_study_break = guard.engine.returns_to_study_after_break == Some(true);
                        let sample = guard.clock.sample();
                        let idle = guard.device.as_ref().map(|d| d.idle_seconds()).unwrap_or(0.0);
                        let settings = guard.settings.clone();
                        guard.engine.tick(sample, idle, &settings);

                        // Chime on entering idle confirmation
                        if prev != TimerPhase::AwaitingConfirmation
                            && guard.engine.phase == TimerPhase::AwaitingConfirmation
                        {
                            if guard.settings.sound_enabled
                                && guard.settings.selected_chime() != StudyChime::Off
                            {
                                chime::play_chime(guard.settings.selected_chime());
                            }
                            show_main_window(&handle_tick);
                        }

                        if prev != guard.engine.phase {
                            guard.handle_completion_effects(&handle_tick, prev, was_study_break);
                            guard.persist(&HashSet::new(), false, false);
                        } else if sample.continuous - guard.last_checkpoint_continuous >= 5.0 {
                            guard.persist(&HashSet::new(), false, false);
                        }
                        changed = true;
                    } else {
                        let sample = guard.clock.sample();
                        if guard.engine.update_study_day(sample) {
                            guard.persist(&HashSet::new(), false, false);
                            changed = true;
                        }
                    }

                    if changed {
                        let phase = guard.engine.phase;
                        let disp = guard.engine.displayed_seconds();
                        tooltip_text = Some(match phase {
                            TimerPhase::Running => {
                                let countdown = guard
                                    .engine
                                    .session
                                    .as_ref()
                                    .map(|s| s.mode == StudyMode::Focus)
                                    .unwrap_or(false);
                                let clock = if countdown {
                                    crate::core::StudyFormat::countdown(disp)
                                } else {
                                    crate::core::StudyFormat::clock(disp)
                                };
                                format!("Study · {clock}")
                            }
                            TimerPhase::BreakRunning => {
                                let clock = if guard.engine.is_break_stopwatch() {
                                    crate::core::StudyFormat::clock(disp)
                                } else {
                                    crate::core::StudyFormat::countdown(disp)
                                };
                                format!("Study · Break {clock}")
                            }
                            TimerPhase::Paused | TimerPhase::BreakPaused => {
                                "Study · Paused".to_string()
                            }
                            TimerPhase::AwaitingConfirmation => {
                                "Study · Still studying?".to_string()
                            }
                            _ => "Study".to_string(),
                        });
                        maybe_snap = Some(guard.snapshot());
                    }
                }

                if let Some(tip) = tooltip_text {
                    if let Some(tray) = handle_tick.tray_by_id("study-tray") {
                        let _ = tray.set_tooltip(Some(&tip));
                    }
                }
                if let Some(snap) = maybe_snap {
                    emit_snapshot(&handle_tick, &snap);
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Keep running in the Windows System Tray when closing the window
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            start_study,
            cancel_start,
            pause_study,
            resume_study,
            finish_study,
            reset_timer,
            confirm_presence,
            start_break,
            take_session_break,
            skip_break,
            set_time_remaining,
            change_focus_activity,
            update_active_session_meta,
            restore_excluded,
            dismiss_completion,
            save_session,
            delete_session,
            combine_sessions,
            separate_session_group,
            save_settings,
            save_tasks,
            save_note,
            preview_chime,
            dismiss_greeting,
            dismiss_recovery_notice,
            retry_save,
            open_data_folder,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Study");
}
