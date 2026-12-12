export type StudyAppearance = "system" | "light" | "dark";
export type StudyMode = "stopwatch" | "focus";
export type FocusActivity = "learning" | "practicing";
export type SegmentKind = "credited" | "pending" | "excluded";
export type TimerPhase =
  | "ready"
  | "running"
  | "paused"
  | "awaitingConfirmation"
  | "completed"
  | "breakRunning"
  | "breakPaused";

export type PauseReason =
  | "manual"
  | "lidClosed"
  | "systemSleep"
  | "screenOff"
  | "screenLocked"
  | "sessionInactive"
  | "inactivity"
  | "recovered"
  | "saveFailed";

export type SessionRating = "Bad" | "Not great" | "Okay" | "Good" | "Great";
export type FocusLevel = "Not much" | "A little" | "Somewhat" | "Mostly" | "Fully";
export type BreakTiming = "countdown" | "stopwatch";
export type StudyChime = "off" | "gentle" | "bell" | "marimba" | "rise";
export type PomodoroStyle = "balanced" | "classic" | "longer";
export type ReportChartStyle = "bars" | "line";
export type ProgressPeriod = "day" | "week" | "month";
export type TaskPeriod = "day" | "week" | "month" | "year";
export type Destination = "timer" | "progress" | "sessions" | "todo" | "tips";

export interface PomodoroPlan {
  blocks: number[];
  breakSeconds: number;
  style: PomodoroStyle;
}

export interface PomodoroRun {
  plan: PomodoroPlan;
  boundaries: number[];
  index: number;
  waitingForNextBlock: boolean;
}

export interface StudySegment {
  id: string;
  startedAt: string;
  duration: number;
  kind: SegmentKind;
  studyDayKey?: string | null;
  focusActivity?: FocusActivity | null;
}

export interface StudySession {
  id: string;
  startedAt: string;
  finishedAt?: string | null;
  subject: string;
  detail?: string | null;
  mode: StudyMode;
  targetSeconds: number;
  segments: StudySegment[];
  rating?: SessionRating | null;
  focusLevel?: FocusLevel | null;
  sessionNotes?: string | null;
  nextSessionNote?: string | null;
  revisitTopic?: string | null;
  learning: string;
  improvement: string;
  revisit: boolean;
  reviewed: boolean;
  groupId?: string | null;
}

export interface StudyTip {
  id: string;
  text: string;
}

export interface StudyTask {
  id: string;
  title: string;
  isCompleted: boolean;
  period: TaskPeriod;
  anchorKey: string;
  createdAt: string;
  completedAt?: string | null;
}

export interface StudyDayType {
  id: string;
  name: string;
  archived?: boolean;
}

export interface StudyDayContext {
  key: string;
  restStartedAt?: string | null;
}

export interface TimerEngine {
  session?: StudySession | null;
  phase: TimerPhase;
  pauseReason?: PauseReason | null;
  breakRemaining: number;
  breakTiming?: BreakTiming | null;
  breakElapsed?: number | null;
  confirmationRemaining: number;
  studyDay?: StudyDayContext | null;
  previousSessionId?: string | null;
  pomodoro?: PomodoroRun | null;
  returnsToStudyAfterBreak?: boolean | null;
  focusActivity?: FocusActivity | null;
  dismissedCompletionId?: string | null;
}

export interface StudySettings {
  focusMinutes: number;
  focusSeconds?: number | null;
  pomodoroEnabled?: boolean | null;
  pomodoroStyle?: PomodoroStyle | null;
  goalDisplayMinutes?: boolean | null;
  reportChartStyle?: ReportChartStyle | null;
  reportDisplayMinutes?: boolean | null;
  startDelaySeconds?: number | null;
  appearance?: StudyAppearance | null;
  personalTips?: StudyTip[] | null;
  focusActivity?: FocusActivity | null;
  focusShortcuts?: number[] | null;
  breakShortcuts?: number[] | null;
  breakMinutes: number;
  breakSeconds?: number | null;
  breakSoundEnabled?: boolean | null;
  breakTiming?: BreakTiming | null;
  nextSessionSources?: Record<string, string> | null;
  dismissedNextSessionNotes?: string[] | null;
  idleChecksEnabled: boolean;
  idleMinutes: number;
  soundEnabled: boolean;
  completionChime?: StudyChime | null;
  completionNotificationsEnabled?: boolean | null;
  showYesterdayTotal?: boolean | null;
  dailyGoalMinutes?: number | null;
  dayTypes?: StudyDayType[] | null;
  dayTypeAssignments?: Record<string, string> | null;
  minimumDayMinutes?: number | null;
  dismissedDigestWeek?: string | null;
  digestShownWeek?: string | null;
  digestShownAt?: string | null;
  dailyGoalEnabled?: boolean | null;
  weeklyGoalMinutes?: number | null;
  weeklyGoalEnabled?: boolean | null;
  dailyGoalHistory?: Record<string, number> | null;
  displayName?: string | null;
  greetingsEnabled?: boolean | null;
  greetingQueues?: Record<string, number[]> | null;
  lastGreetingIndex?: number | null;
  lastGreetingStudyDay?: string | null;
  lastGreetingSeenAt?: string | null;
  showWeeklyTotal?: boolean | null;
  showMonthlyTotal?: boolean | null;
}

export interface AppSnapshot {
  now: string;
  sessions: StudySession[];
  engine: TimerEngine;
  settings: StudySettings;
  tasks: StudyTask[];
  notes: Record<string, string>;
  saveError?: string | null;
  dataRecoveryNotice?: string | null;
  deviceWarning?: string | null;
  canTrack: boolean;
  startDelayRemaining?: number | null;
  openingGreeting?: string | null;
  greetingStyle: "intro" | "header" | "corner" | "none";
  breakFinished: boolean;
}
