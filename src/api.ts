import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import {
  AppSnapshot,
  BreakTiming,
  FocusActivity,
  PauseReason,
  PomodoroPlan,
  StudyChime,
  StudyMode,
  StudySession,
  StudySettings,
  StudyTask,
} from "./types";

export const api = {
  getState: () => invoke<AppSnapshot>("get_state"),
  startStudy: (args: {
    mode: StudyMode;
    targetSeconds: number;
    subject: string;
    detail?: string | null;
    pomodoroPlan?: PomodoroPlan | null;
    activity?: FocusActivity | null;
  }) => invoke<AppSnapshot>("start_study", { args }),
  cancelStart: () => invoke<AppSnapshot>("cancel_start"),
  pauseStudy: (reason?: PauseReason) => invoke<AppSnapshot>("pause_study", { reason }),
  resumeStudy: () => invoke<AppSnapshot>("resume_study"),
  finishStudy: () => invoke<AppSnapshot>("finish_study"),
  resetTimer: () => invoke<AppSnapshot>("reset_timer"),
  confirmPresence: () => invoke<AppSnapshot>("confirm_presence"),
  startBreak: (seconds: number, timing: BreakTiming) =>
    invoke<AppSnapshot>("start_break", { seconds, timing }),
  takeSessionBreak: (seconds: number) => invoke<AppSnapshot>("take_session_break", { seconds }),
  skipBreak: () => invoke<AppSnapshot>("skip_break"),
  setTimeRemaining: (seconds: number, resumeAfter: boolean) =>
    invoke<AppSnapshot>("set_time_remaining", { seconds, resumeAfter }),
  changeFocusActivity: (activity: FocusActivity | null) =>
    invoke<AppSnapshot>("change_focus_activity", { activity }),
  updateActiveSessionMeta: (subject?: string, detail?: string) =>
    invoke<AppSnapshot>("update_active_session_meta", { subject, detail }),
  restoreExcluded: (sessionId: string) => invoke<AppSnapshot>("restore_excluded", { sessionId }),
  dismissCompletion: () => invoke<AppSnapshot>("dismiss_completion"),
  saveSession: (session: StudySession) => invoke<AppSnapshot>("save_session", { session }),
  deleteSession: (sessionId: string) => invoke<AppSnapshot>("delete_session", { sessionId }),
  combineSessions: (sessionIds: string[]) =>
    invoke<AppSnapshot>("combine_sessions", { sessionIds }),
  separateSessionGroup: (groupId: string) =>
    invoke<AppSnapshot>("separate_session_group", { groupId }),
  saveSettings: (settings: StudySettings) => invoke<AppSnapshot>("save_settings", { settings }),
  saveTasks: (tasks: StudyTask[]) => invoke<AppSnapshot>("save_tasks", { tasks }),
  saveNote: (key: string, text: string) => invoke<AppSnapshot>("save_note", { key, text }),
  previewChime: (chime: StudyChime) => invoke<void>("preview_chime", { chime }),
  dismissGreeting: (toHeader: boolean) => invoke<AppSnapshot>("dismiss_greeting", { toHeader }),
  dismissRecoveryNotice: () => invoke<AppSnapshot>("dismiss_recovery_notice"),
  retrySave: () => invoke<AppSnapshot>("retry_save"),
  openDataFolder: () => invoke<void>("open_data_folder"),
  quitApp: () => invoke<boolean>("quit_app"),
  onState: (cb: (snap: AppSnapshot) => void): Promise<UnlistenFn> =>
    listen<AppSnapshot>("study-state", (e) => cb(e.payload)),
};
