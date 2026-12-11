import {
  FocusLevel,
  PauseReason,
  PomodoroPlan,
  PomodoroStyle,
  ProgressPeriod,
  SessionRating,
  StudyDayType,
  StudySession,
  StudySettings,
  TaskPeriod,
  TimerEngine,
  TimerPhase,
} from "./types";

export const TIMER_MAX_SECONDS = 4 * 60 * 60;

export const DEFAULT_DAY_TYPES: StudyDayType[] = [
  { id: "1C9C0020-0000-4000-8000-000000000001", name: "Home", archived: false },
  { id: "1C9C0020-0000-4000-8000-000000000002", name: "College", archived: false },
  { id: "1C9C0020-0000-4000-8000-000000000003", name: "Exam", archived: false },
];

export const PAUSE_MESSAGES: Record<PauseReason, string> = {
  manual: "Paused. Take your time.",
  lidClosed: "Paused when you closed your laptop.",
  systemSleep: "Paused when your PC went to sleep.",
  screenOff: "Paused when your display went to sleep.",
  screenLocked: "Paused when you locked your PC.",
  sessionInactive: "Paused when your user session became inactive.",
  inactivity: "Paused because the check-in went unanswered.",
  recovered: "Progress recovered. Resume when you’re ready.",
  saveFailed: "Tracking paused. Your progress needs to be saved.",
};

export const FOCUS_CAPTIONS: Record<FocusLevel, string> = {
  "Not much": "Very little of the session felt focused.",
  "A little": "A few moments of focus, with attention often elsewhere.",
  Somewhat: "Some focused stretches, some wandering attention.",
  Mostly: "Focused for most of the session.",
  Fully: "Absorbed in what I was doing.",
};

export const FOCUS_BADGES: Record<FocusLevel, string> = {
  "Not much": "Not much focus",
  "A little": "A little focus",
  Somewhat: "Some focus",
  Mostly: "Mostly focused",
  Fully: "Fully focused",
};

export const RATINGS: SessionRating[] = ["Bad", "Not great", "Okay", "Good", "Great"];
export const FOCUS_LEVELS: FocusLevel[] = [
  "Not much",
  "A little",
  "Somewhat",
  "Mostly",
  "Fully",
];

export function formatClock(seconds: number): string {
  const value = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = value % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatCountdown(seconds: number): string {
  return formatClock(Math.ceil(Math.max(0, Number.isFinite(seconds) ? seconds : 0)));
}

export function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const hours = Math.floor(minutes / 60);
  if (safe > 0 && minutes === 0) return "<1m";
  if (hours > 0 && minutes % 60 === 0) return `${hours}h`;
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export function formatReport(seconds: number, minutesOnly: boolean): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (minutesOnly) {
    return safe > 0 && safe < 60 ? "<1m" : `${Math.floor(safe / 60)}m`;
  }
  return formatDuration(safe);
}

export function parseTimerDuration(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":");
  if (parts.length > 3) return null;
  if (!parts.every((p) => /^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  let secs = 0;
  if (nums.length === 1) {
    secs = nums[0] * 60;
  } else if (nums.length === 2) {
    if (nums[1] >= 60) return null;
    secs = nums[0] * 60 + nums[1];
  } else {
    if (nums[1] >= 60 || nums[2] >= 60) return null;
    secs = nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return secs >= 1 && secs <= TIMER_MAX_SECONDS ? secs : null;
}

export function parseGoalDuration(
  text: string,
  unit: "minutes" | "hours",
  maxMinutes: number
): number | null {
  let s = text.trim().toLowerCase();
  let u = unit;
  const suffixes: [string, "minutes" | "hours"][] = [
    ["hours", "hours"],
    ["hour", "hours"],
    ["hrs", "hours"],
    ["hr", "hours"],
    ["h", "hours"],
    ["minutes", "minutes"],
    ["minute", "minutes"],
    ["mins", "minutes"],
    ["min", "minutes"],
    ["m", "minutes"],
  ];
  for (const [suf, su] of suffixes) {
    if (s.endsWith(suf)) {
      s = s.slice(0, -suf.length).trim();
      u = su;
      break;
    }
  }
  if (!s || !/^\d+(\.\d+)?$/.test(s)) return null;
  const val = Number(s);
  if (!Number.isFinite(val)) return null;
  const mins = val * (u === "hours" ? 60 : 1);
  if (mins < 1 || mins > maxMinutes) return null;
  return Math.round(mins);
}

export function formatGoalUnit(minutes: number, unit: "minutes" | "hours"): string {
  if (unit === "minutes") return String(minutes);
  return String(Number((minutes / 60).toFixed(4)));
}

export function buildPomodoroPlan(
  studySeconds: number,
  style: PomodoroStyle = "balanced",
  breakSeconds = 300
): PomodoroPlan {
  const total = Math.max(1, Math.min(TIMER_MAX_SECONDS, Math.round(studySeconds)));
  const brk = Math.max(1, Math.min(1800, breakSeconds));
  let blocks: number[] = [];
  if (style === "balanced") {
    const count = Math.max(1, Math.round(total / 1800));
    const base = Math.floor(total / count);
    const rem = total - base * count;
    blocks = Array.from({ length: count }, (_, i) => base + (i < rem ? 1 : 0));
  } else {
    const size = style === "classic" ? 1500 : 2100;
    const count = Math.ceil(total / size);
    blocks = Array.from({ length: count }, (_, i) => Math.min(size, total - i * size));
  }
  return { blocks, breakSeconds: brk, style };
}

export function pomodoroTotalSeconds(plan: PomodoroPlan): number {
  const study = plan.blocks.reduce((a, b) => a + b, 0);
  return study + Math.max(0, plan.blocks.length - 1) * plan.breakSeconds;
}

export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dateFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function addDays(d: Date, delta: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + delta);
  return r;
}

export function startOfWeekMonday(d: Date): Date {
  const s = startOfDay(d);
  const dow = s.getDay(); // 0=Sun..6=Sat
  const offset = (dow + 6) % 7;
  return addDays(s, -offset);
}

export function periodInterval(period: ProgressPeriod, d: Date): { start: Date; end: Date } {
  if (period === "day") {
    const start = startOfDay(d);
    return { start, end: addDays(start, 1) };
  }
  if (period === "week") {
    const start = startOfWeekMonday(d);
    return { start, end: addDays(start, 7) };
  }
  const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1, 0, 0, 0, 0);
  return { start, end };
}

export function daysInInterval(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  let cursor = startOfDay(start);
  while (cursor < end) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

export function anchorKeyForTask(period: TaskPeriod, d: Date): string {
  if (period === "day") return dateKey(d);
  if (period === "week") return dateKey(startOfWeekMonday(d));
  if (period === "month") return dateKey(new Date(d.getFullYear(), d.getMonth(), 1));
  return dateKey(new Date(d.getFullYear(), 0, 1));
}

export function noteKey(period: TaskPeriod, d: Date): string {
  const prefix = period.charAt(0).toUpperCase() + period.slice(1);
  return `${prefix}:${anchorKeyForTask(period, d)}`;
}

export function sessionStudied(s: StudySession): number {
  return s.segments
    .filter((seg) => seg.kind === "credited")
    .reduce((sum, seg) => sum + seg.duration, 0);
}

export function sessionPending(s: StudySession): number {
  return s.segments
    .filter((seg) => seg.kind === "pending")
    .reduce((sum, seg) => sum + seg.duration, 0);
}

export function sessionExcluded(s: StudySession): number {
  return s.segments
    .filter((seg) => seg.kind === "excluded")
    .reduce((sum, seg) => sum + seg.duration, 0);
}

export function displaySubject(s: StudySession): string {
  const t = s.subject.trim();
  return t.length > 0 ? t : "Miscellaneous";
}

export function subjectKey(value: string): string {
  return value.trim().toLowerCase();
}

export function sessionNeedsReview(s: StudySession): boolean {
  return s.revisit && !s.reviewed;
}

export function sessionHasTakeaways(s: StudySession): boolean {
  return Boolean(
    (s.detail && s.detail.trim()) ||
      (s.revisitTopic && s.revisitTopic.trim()) ||
      (s.nextSessionNote && s.nextSessionNote.trim()) ||
      s.rating ||
      s.focusLevel ||
      (s.sessionNotes && s.sessionNotes.trim()) ||
      s.learning ||
      s.improvement ||
      s.revisit
  );
}

export function qualifiedSessions(sessions: StudySession[], minimumSeconds: number): StudySession[] {
  const finished = sessions.filter((s) => Boolean(s.finishedAt));
  const totals: Record<string, number> = {};
  const mapped = finished.map((s) => {
    const segs = s.segments
      .filter((seg) => seg.kind === "credited" && seg.duration > 0)
      .map((seg) => {
        const key = seg.studyDayKey || dateKey(new Date(seg.startedAt));
        totals[key] = (totals[key] || 0) + seg.duration;
        return { ...seg, studyDayKey: key };
      });
    return { ...s, segments: segs };
  });
  const min = Math.max(0, minimumSeconds);
  return mapped.map((s) => ({
    ...s,
    segments: s.segments.filter((seg) => (totals[seg.studyDayKey || ""] || 0) >= min),
  }));
}

export function totalInInterval(
  sessions: StudySession[],
  start: Date,
  end: Date
): number {
  const firstKey = dateKey(start);
  const lastKey = dateKey(new Date(end.getTime() - 1));
  let total = 0;
  for (const s of sessions) {
    for (const seg of s.segments) {
      if (seg.kind !== "credited") continue;
      if (seg.studyDayKey) {
        if (seg.studyDayKey >= firstKey && seg.studyDayKey <= lastKey) {
          total += seg.duration;
        }
      } else {
        const segStart = new Date(seg.startedAt).getTime();
        const segEnd = segStart + seg.duration * 1000;
        const a = Math.max(segStart, start.getTime());
        const b = Math.min(segEnd, end.getTime());
        if (b > a) total += (b - a) / 1000;
      }
    }
  }
  return total;
}

export function totalOnDay(sessions: StudySession[], day: Date): number {
  const { start, end } = periodInterval("day", day);
  return totalInInterval(sessions, start, end);
}

export function hourlyBuckets(
  sessions: StudySession[],
  day: Date
): { start: Date; end: Date; seconds: number }[] {
  const { start, end } = periodInterval("day", day);
  const key = dateKey(day);
  const buckets = Array.from({ length: 24 }, (_, h) => {
    const bStart = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, 0, 0, 0);
    const bEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h + 1, 0, 0, 0);
    return { start: bStart, end: bEnd, seconds: 0 };
  });

  for (const s of sessions) {
    for (const seg of s.segments) {
      if (seg.kind !== "credited" || seg.duration <= 0) continue;
      if (seg.studyDayKey && seg.studyDayKey !== key) continue;
      const segStart = new Date(seg.startedAt).getTime();
      const segEnd = segStart + seg.duration * 1000;
      if (!seg.studyDayKey && (segEnd <= start.getTime() || segStart >= end.getTime())) continue;
      for (const b of buckets) {
        const a = Math.max(segStart, b.start.getTime());
        const c = Math.min(segEnd, b.end.getTime());
        if (c > a) b.seconds += (c - a) / 1000;
      }
    }
  }
  return buckets;
}

export interface SessionEntry {
  id: string;
  sessions: StudySession[];
  isCombined: boolean;
  latest: StudySession;
  seconds: number;
  subject: string;
}

export function groupSessionEntries(sessions: StudySession[]): SessionEntry[] {
  const map = new Map<string, StudySession[]>();
  for (const s of sessions) {
    const k = s.groupId || s.id;
    const arr = map.get(k) || [];
    arr.push(s);
    map.set(k, arr);
  }
  const entries: SessionEntry[] = [];
  for (const [id, list] of map.entries()) {
    list.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    const subjects = new Set(list.map((s) => displaySubject(s).toLowerCase()));
    entries.push({
      id,
      sessions: list,
      isCombined: list.length > 1,
      latest: list[0],
      seconds: list.reduce((acc, s) => acc + sessionStudied(s), 0),
      subject: subjects.size === 1 ? displaySubject(list[0]) : "Study sessions",
    });
  }
  entries.sort(
    (a, b) =>
      new Date(b.latest.startedAt).getTime() - new Date(a.latest.startedAt).getTime()
  );
  return entries;
}

export function subjectTotals(
  sessions: StudySession[],
  start: Date,
  end: Date
): { subject: string; seconds: number }[] {
  const totals = new Map<string, number>();
  const labels = new Map<string, { date: number; name: string }>();
  for (const s of sessions) {
    const secs = totalInInterval([s], start, end);
    if (secs <= 0) continue;
    const name = displaySubject(s);
    const key = subjectKey(name);
    totals.set(key, (totals.get(key) || 0) + secs);
    const ts = new Date(s.startedAt).getTime();
    const prev = labels.get(key);
    if (!prev || ts > prev.date) {
      labels.set(key, { date: ts, name });
    }
  }
  return Array.from(totals.entries())
    .map(([k, seconds]) => ({ subject: labels.get(k)?.name || k, seconds }))
    .sort((a, b) => b.seconds - a.seconds || a.subject.localeCompare(b.subject));
}

export function subjectFocusSuggestion(
  subject: string,
  sessions: StudySession[],
  now: Date
): number | null {
  const key = subjectKey(subject);
  if (!key) return null;
  const cutoff = now.getTime() - 30 * 24 * 3600 * 1000;
  const segs: { key: string; start: number; end: number; dur: number }[] = [];
  for (const s of sessions) {
    if (!s.finishedAt) continue;
    const fin = new Date(s.finishedAt).getTime();
    if (fin < cutoff || fin > now.getTime()) continue;
    const sk = subjectKey(s.subject);
    for (const seg of s.segments) {
      if (seg.kind !== "credited" || seg.duration <= 0) continue;
      const st = new Date(seg.startedAt).getTime();
      const en = st + seg.duration * 1000;
      if (en >= cutoff) segs.push({ key: sk, start: st, end: en, dur: seg.duration });
    }
  }
  segs.sort((a, b) => a.start - b.start);
  const blocks: number[] = [];
  let acc = 0;
  let lastEnd: number | null = null;
  for (const item of segs) {
    if (item.key !== key || (lastEnd !== null && item.start - lastEnd > 30 * 60 * 1000)) {
      if (acc >= 300) blocks.push(acc);
      acc = 0;
      lastEnd = null;
    }
    if (item.key !== key) continue;
    acc += item.dur;
    lastEnd = Math.max(lastEnd ?? item.end, item.end);
  }
  if (acc >= 300) blocks.push(acc);
  const recent = blocks.slice(-5).sort((a, b) => a - b);
  if (recent.length === 0) return null;
  const mid = Math.floor(recent.length / 2);
  const median =
    recent.length % 2 === 1 ? recent[mid] : (recent[mid - 1] + recent[mid]) / 2;
  const rounded = Math.round(median / 300) * 300;
  return Math.min(Math.max(300, rounded), TIMER_MAX_SECONDS);
}

export function companionHeader(
  phase: TimerPhase,
  todaySeconds: number,
  hasHistory: boolean,
  now: Date
): { title: string; detail: string } {
  switch (phase) {
    case "running":
      return {
        title: "One thing at a time.",
        detail: "The timer is running. You can leave this window and keep studying.",
      };
    case "paused":
      return { title: "Pick up when you’re ready.", detail: "" };
    case "awaitingConfirmation":
      return {
        title: "Still with it?",
        detail: "Confirm your check-in to keep the unconfirmed time.",
      };
    case "breakRunning":
      return {
        title: "A little breathing room.",
        detail: "Break time stays separate from your study total.",
      };
    case "breakPaused":
      return {
        title: "Break paused.",
        detail: "Break time stays separate from your study total.",
      };
    case "completed":
      return {
        title: "A stopping point.",
        detail: "Your session is saved. Continue, take a break, or leave it here.",
      };
    case "ready":
    default: {
      const h = now.getHours();
      const title =
        h >= 5 && h < 12
          ? "Good morning."
          : h >= 12 && h < 17
          ? "Good afternoon."
          : h >= 17 && h < 22
          ? "Good evening."
          : "Ready when you are.";
      const detail =
        todaySeconds > 0
          ? `${formatDuration(todaySeconds)} recorded today.`
          : hasHistory
          ? "Choose what you’d like to study."
          : "Choose a subject and start when you’re ready.";
      return { title, detail };
    }
  }
}

export function companionCompletion(session: StudySession): { title: string; detail: string } {
  const studied = sessionStudied(session);
  const excluded = sessionExcluded(session);
  const title = studied > 0 ? `${formatDuration(studied)} recorded.` : "Session saved.";
  let detail = "How did that feel? Leave a note while it’s fresh, if useful.";
  if (excluded > 0) {
    detail = "Unconfirmed time is excluded. You can restore it if you were studying.";
  } else if (
    session.rating === "Bad" ||
    session.rating === "Not great" ||
    session.focusLevel === "Not much" ||
    session.focusLevel === "A little"
  ) {
    detail = "Your check-in is saved. Try one small adjustment next time.";
  } else if (sessionHasTakeaways(session)) {
    detail = "Your session details are saved.";
  } else if (studied < 60) {
    detail = "No need for a full reflection. You can leave a note if useful.";
  } else if (studied < 600) {
    detail = "A short session. Anything you’d like to note for next time?";
  } else if (session.mode === "focus" && studied >= session.targetSeconds) {
    detail = "You reached the time you set. Take a break or choose your next step.";
  }
  return { title, detail };
}

export function engineDisplayedSeconds(engine: TimerEngine): number {
  if (engine.phase === "breakRunning" || engine.phase === "breakPaused") {
    return engine.breakTiming === "stopwatch"
      ? engine.breakElapsed || 0
      : engine.breakRemaining;
  }
  const s = engine.session;
  if (!s) return 0;
  if (s.mode === "focus") {
    const boundary =
      engine.pomodoro && engine.pomodoro.boundaries.length > 0
        ? engine.pomodoro.boundaries[
            Math.min(engine.pomodoro.index, engine.pomodoro.boundaries.length - 1)
          ]
        : s.targetSeconds;
    const cap = Math.min(s.targetSeconds, boundary);
    return Math.max(0, cap - sessionStudied(s) - sessionPending(s));
  }
  return sessionStudied(s) + sessionPending(s);
}

export function getFocusDuration(settings: StudySettings): number {
  return Math.max(1, Math.min(TIMER_MAX_SECONDS, settings.focusSeconds ?? settings.focusMinutes * 60));
}

export function getBreakDuration(settings: StudySettings): number {
  return Math.max(1, Math.min(TIMER_MAX_SECONDS, settings.breakSeconds ?? settings.breakMinutes * 60));
}

export function getFocusShortcuts(settings: StudySettings): number[] {
  const base = settings.focusShortcuts ?? [900, 1500, 2700, 3600];
  return Array.from(new Set(base.filter((v) => v >= 1 && v <= TIMER_MAX_SECONDS).map(Math.round))).sort(
    (a, b) => a - b
  );
}

export function getBreakShortcuts(settings: StudySettings): number[] {
  const base = settings.breakShortcuts ?? [300, 600, 900, 1200];
  return Array.from(new Set(base.filter((v) => v >= 1 && v <= TIMER_MAX_SECONDS).map(Math.round))).sort(
    (a, b) => a - b
  );
}

export function getDayTypes(settings: StudySettings): StudyDayType[] {
  return settings.dayTypes && settings.dayTypes.length > 0 ? settings.dayTypes : DEFAULT_DAY_TYPES;
}
