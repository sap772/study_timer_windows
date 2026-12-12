import React, { useEffect, useMemo, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Coffee,
  ArrowUpRight,
  ChevronRight,
  CheckCircle2,
  Bookmark,
  Plus,
  Pencil,
  X,
  AlertCircle,
  Clock,
  Lightbulb,
  MoreHorizontal,
  Sparkles,
  AlignLeft,
} from "lucide-react";
import {
  AppSnapshot,
  BreakTiming,
  PomodoroStyle,
  ProgressPeriod,
  StudyMode,
  StudySession,
  StudySettings,
} from "../types";
import {
  PAUSE_MESSAGES,
  addDays,
  buildPomodoroPlan,
  companionCompletion,
  companionHeader,
  dateFromKey,
  dateKey,
  displaySubject,
  engineDisplayedSeconds,
  formatClock,
  formatCountdown,
  formatDuration,
  formatReport,
  getBreakDuration,
  getBreakShortcuts,
  getFocusDuration,
  getFocusShortcuts,
  groupSessionEntries,
  parseTimerDuration,
  periodInterval,
  pomodoroTotalSeconds,
  qualifiedSessions,
  sessionExcluded,
  sessionNeedsReview,
  sessionStudied,
  startOfWeekMonday,
  subjectFocusSuggestion,
  subjectKey,
  totalInInterval,
  totalOnDay,
} from "../studyLogic";
import { DaySceneControl } from "../components/DaySceneControl";
import { DurationEditorModal, GoalEditorModal } from "../components/Modals";

interface Props {
  snapshot: AppSnapshot;
  selectedMode: StudyMode;
  setSelectedMode: (m: StudyMode) => void;
  breakSelected: boolean;
  setBreakSelected: (v: boolean) => void;
  subject: string;
  setSubject: (v: string) => void;
  detailDraft: string;
  setDetailDraft: (v: string) => void;
  onStart: () => void;
  onCancelStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onReset: () => void;
  onStartBreak: (seconds: number, timing: BreakTiming) => void;
  onTakeSessionBreak: (seconds: number) => void;
  onSkipBreak: () => void;
  onSetTimeRemaining: (seconds: number, resumeAfter: boolean) => void;
  onUpdateActiveMeta: (subject?: string, detail?: string) => void;
  onRestoreExcluded: (sessionId: string) => void;
  onDismissCompletion: () => void;
  onSaveSettings: (next: StudySettings) => void;
  onOpenCheckIn: (session: StudySession) => void;
  onOpenProgress: (period: ProgressPeriod, date?: Date) => void;
  onOpenSessions: (subject?: string, revisitsOnly?: boolean) => void;
  onOpenCombine: () => void;
  onOpenTips: () => void;
  onPrepareRepeat: (session: StudySession) => void;
}

export const TimerPage: React.FC<Props> = ({
  snapshot,
  selectedMode,
  setSelectedMode,
  breakSelected,
  setBreakSelected,
  subject,
  setSubject,
  detailDraft,
  setDetailDraft,
  onStart,
  onCancelStart,
  onPause,
  onResume,
  onFinish,
  onReset,
  onStartBreak,
  onTakeSessionBreak,
  onSkipBreak,
  onSetTimeRemaining,
  onUpdateActiveMeta,
  onRestoreExcluded,
  onDismissCompletion,
  onSaveSettings,
  onOpenCheckIn,
  onOpenProgress,
  onOpenSessions,
  onOpenCombine,
  onOpenTips,
  onPrepareRepeat,
}) => {
  const { engine, settings, sessions } = snapshot;
  const [clientNowMs, setClientNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClientNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  const nowMs = Math.max(new Date(snapshot.now).getTime(), clientNowMs);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const studyDate = engine.studyDay?.key ? dateFromKey(engine.studyDay.key) : now;
  const yesterdayDate = addDays(studyDate, -1);
  const continuingOvernight = dateKey(studyDate) !== dateKey(now);

  const phase = engine.phase;
  const isBreak = phase === "breakRunning" || phase === "breakPaused";
  const hasPreviousDayPaused = phase === "paused" && Boolean(engine.previousSessionId);
  const isSetup = phase === "ready" || phase === "completed" || hasPreviousDayPaused;
  const isPreparing = snapshot.startDelayRemaining != null;
  const sessionInProgress =
    Boolean(engine.session) && engine.session?.finishedAt == null && !isSetup && !isBreak;

  const breakTiming: BreakTiming = isBreak
    ? engine.breakTiming ?? "countdown"
    : settings.breakTiming ?? "countdown";
  const isBreakStopwatch = (breakSelected || isBreak) && breakTiming === "stopwatch";

  const focusDuration = getFocusDuration(settings);
  const breakDuration = getBreakDuration(settings);
  const pomoEnabled = settings.pomodoroEnabled ?? false;
  const pomoStyle: PomodoroStyle = settings.pomodoroStyle ?? "balanced";
  const pomoPlan = useMemo(
    () => buildPomodoroPlan(focusDuration, pomoStyle, breakDuration),
    [focusDuration, pomoStyle, breakDuration]
  );

  // Local UI state
  const [editingDuration, setEditingDuration] = useState(false);
  const [editingGoal, setEditingGoal] = useState<"daily" | "weekly" | null>(null);
  const [editingShortcuts, setEditingShortcuts] = useState(false);
  const [addingShortcut, setAddingShortcut] = useState(false);
  const [newShortcutText, setNewShortcutText] = useState("");
  const [editingActiveSubject, setEditingActiveSubject] = useState(false);
  const [activeSubjectDraft, setActiveSubjectDraft] = useState("");
  const [detailFocused, setDetailFocused] = useState(false);
  const [activeDetailDraft, setActiveDetailDraft] = useState("");
  const [showTotalsMenu, setShowTotalsMenu] = useState(false);
  const [undoDismissedNoteId, setUndoDismissedNoteId] = useState<string | null>(null);

  useEffect(() => {
    if (!detailFocused) {
      setActiveDetailDraft(engine.session?.detail ?? "");
    }
  }, [detailFocused, engine.session?.id, engine.session?.detail]);

  // Qualified finished sessions for Today / Week / Month / Yesterday totals
  const minDaySeconds = (settings.minimumDayMinutes ?? 10) * 60;
  const qualSessions = useMemo(
    () => qualifiedSessions(sessions, minDaySeconds),
    [sessions, minDaySeconds]
  );
  const todayTotal = useMemo(() => totalOnDay(qualSessions, studyDate), [qualSessions, studyDate]);
  const yesterdayTotal = useMemo(
    () => totalOnDay(qualSessions, yesterdayDate),
    [qualSessions, yesterdayDate]
  );
  const weekInterval = periodInterval("week", studyDate);
  const weekTotal = useMemo(
    () => totalInInterval(qualSessions, weekInterval.start, weekInterval.end),
    [qualSessions, weekInterval.start.getTime(), weekInterval.end.getTime()]
  );
  const monthInterval = periodInterval("month", studyDate);
  const monthTotal = useMemo(
    () => totalInInterval(qualSessions, monthInterval.start, monthInterval.end),
    [qualSessions, monthInterval.start.getTime(), monthInterval.end.getTime()]
  );

  // Recent unique subjects
  const recentSubjects = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of sessions) {
      const trimmed = s.subject.trim();
      if (!trimmed) continue;
      const k = trimmed.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(trimmed);
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [sessions]);

  // Next-session note for the currently typed or active subject (Study 2.1.15)
  const activeOrTypedSubject = isSetup ? subject : engine.session?.subject ?? "";
  const activeSubjectKey = subjectKey(activeOrTypedSubject);
  useEffect(() => {
    setUndoDismissedNoteId(null);
  }, [activeSubjectKey]);
  const nextSessionNoteMatch = useMemo(() => {
    const key = activeSubjectKey;
    if (!key) return null;
    const dismissed = new Set(settings.dismissedNextSessionNotes ?? []);
    return (
      sessions.find(
        (s) =>
          s.finishedAt &&
          subjectKey(s.subject) === key &&
          s.nextSessionNote &&
          s.nextSessionNote.trim().length > 0 &&
          !dismissed.has(s.id)
      ) ?? null
    );
  }, [activeSubjectKey, sessions, settings.dismissedNextSessionNotes]);

  const suggestedDuration = useMemo(
    () =>
      isSetup && !breakSelected && selectedMode === "focus"
        ? subjectFocusSuggestion(subject, sessions, now)
        : null,
    [isSetup, breakSelected, selectedMode, subject, sessions, nowMs]
  );

  // Clock text & finish estimate
  const displayTime = isSetup
    ? breakSelected
      ? isBreakStopwatch
        ? 0
        : breakDuration
      : selectedMode === "focus"
      ? focusDuration
      : 0
    : engineDisplayedSeconds(engine);

  const isCountdown = isSetup
    ? (breakSelected && !isBreakStopwatch) || (!breakSelected && selectedMode === "focus")
    : (isBreak && !isBreakStopwatch) || (!isBreak && engine.session?.mode === "focus");

  const clockText = isPreparing
    ? String(snapshot.startDelayRemaining)
    : isCountdown
    ? formatCountdown(displayTime)
    : formatClock(displayTime);

  const estimatedFinishDate = useMemo(() => {
    if (isPreparing || isBreakStopwatch) return null;
    const delay = settings.startDelaySeconds ?? 0;
    if (isSetup) {
      if (breakSelected) return new Date(now.getTime() + breakDuration * 1000);
      if (selectedMode === "focus") {
        const dur = pomoEnabled ? pomodoroTotalSeconds(pomoPlan) : focusDuration;
        const starts = pomoEnabled ? pomoPlan.blocks.length : 1;
        return new Date(now.getTime() + (dur + starts * delay) * 1000);
      }
      return null;
    }
    if (isBreak && engine.returnsToStudyAfterBreak !== true) {
      return new Date(now.getTime() + engine.breakRemaining * 1000);
    }
    if (engine.session?.mode === "focus") {
      const studied = sessionStudied(engine.session);
      const remStudy = Math.max(0, engine.session.targetSeconds - studied);
      const remBreak = isBreak ? engine.breakRemaining : 0;
      const futureBreaks = engine.pomodoro
        ? engine.pomodoro.boundaries.slice(0, -1).filter((b) => b > studied).length
        : 0;
      const schedBreak = futureBreaks * (engine.pomodoro?.plan.breakSeconds ?? 0);
      const remStarts = futureBreaks + (phase === "running" ? 0 : 1);
      return new Date(
        now.getTime() + (remBreak + remStudy + schedBreak + remStarts * delay) * 1000
      );
    }
    return null;
  }, [
    isPreparing,
    isBreakStopwatch,
    isSetup,
    breakSelected,
    selectedMode,
    pomoEnabled,
    pomoPlan,
    focusDuration,
    breakDuration,
    engine,
    phase,
    isBreak,
    settings.startDelaySeconds,
    nowMs,
  ]);

  const header = companionHeader(phase, todayTotal, sessions.length > 0, now);
  const headerGreeting =
    snapshot.greetingStyle === "header" ? snapshot.openingGreeting : null;

  const statusTitle = isPreparing
    ? "Starting in a moment"
    : phase === "ready" || phase === "completed"
    ? snapshot.breakFinished
      ? `Break ended · ${formatClock(engine.breakElapsed ?? 0)} elapsed`
      : "Ready when you are"
    : phase === "running"
    ? engine.pomodoro
      ? "Studying · Pomodoro"
      : "Studying"
    : phase === "paused"
    ? snapshot.breakFinished || engine.pomodoro?.waitingForNextBlock
      ? "Break’s over · continue when you’re ready"
      : "Paused · resume when you’re ready"
    : phase === "awaitingConfirmation"
    ? "Waiting for your check-in"
    : phase === "breakRunning"
    ? isBreakStopwatch
      ? "Take your time · end when you’re back"
      : "Break time"
    : "Break paused";

  const shortcuts = breakSelected || isBreak ? getBreakShortcuts(settings) : getFocusShortcuts(settings);

  const addShortcut = () => {
    const parsed = parseTimerDuration(newShortcutText);
    if (!parsed) return;
    if (breakSelected || isBreak) {
      const next = Array.from(new Set([...shortcuts, Math.round(parsed)])).sort((a, b) => a - b);
      onSaveSettings({ ...settings, breakShortcuts: next });
    } else {
      const next = Array.from(new Set([...shortcuts, Math.round(parsed)])).sort((a, b) => a - b);
      onSaveSettings({ ...settings, focusShortcuts: next });
    }
    setNewShortcutText("");
    setAddingShortcut(false);
  };

  const removeShortcut = (val: number) => {
    const next = shortcuts.filter((s) => s !== val);
    if (breakSelected || isBreak) {
      onSaveSettings({ ...settings, breakShortcuts: next });
    } else {
      onSaveSettings({ ...settings, focusShortcuts: next });
    }
  };

  // Goals & Weekly Rhythm
  const dailyGoalSecs =
    settings.dailyGoalEnabled === false ? null : (settings.dailyGoalMinutes ?? 60) * 60;
  const weeklyGoalSecs =
    settings.weeklyGoalEnabled === false
      ? null
      : (settings.weeklyGoalMinutes ?? (settings.dailyGoalMinutes ?? 60) * 7) * 60;
  const goalInMins = settings.goalDisplayMinutes ?? false;

  const weekDays = useMemo(() => {
    const monday = startOfWeekMonday(studyDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(monday, i);
      const secs = totalOnDay(qualSessions, d);
      const met = dailyGoalSecs ? secs >= dailyGoalSecs : secs > 0;
      return { date: d, secs, met };
    });
  }, [qualSessions, studyDate, dailyGoalSecs]);

  const showsCompletion =
    phase === "completed" &&
    engine.session?.finishedAt &&
    engine.dismissedCompletionId !== engine.session.id &&
    now.getTime() - new Date(engine.session.finishedAt).getTime() < 300_000;

  const recentEntries = useMemo(
    () => groupSessionEntries(sessions.filter((s) => Boolean(s.finishedAt))).slice(0, 3),
    [sessions]
  );

  const firstTip = (settings.personalTips ?? [])[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* Header */}
      <div className="page-header">
        <span className="eyebrow">
          {now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
        </span>
        <div className="page-header-row">
          <h1 className="page-title">{headerGreeting || header.title}</h1>
          <DaySceneControl
            settings={settings}
            date={studyDate}
            disabled={Boolean(snapshot.saveError)}
            onSaveSettings={onSaveSettings}
          />
        </div>
        <p className="page-subtitle">{header.detail}</p>
      </div>

      {continuingOvernight && (
        <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
          Continuing {studyDate.toLocaleDateString(undefined, { weekday: "long" })}’s study day
        </div>
      )}

      {/* Main 2-column row: Timer Card + Today Column */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 19 }}>
        {/* Timer Card */}
        <div className="surface" style={{ flex: 1, display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Mode Picker + Pomodoro / Break Timing */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div className="segmented" style={{ width: 260 }}>
              <button
                type="button"
                className={!breakSelected && !isBreak && selectedMode === "stopwatch" ? "active" : ""}
                disabled={!isSetup || isPreparing}
                onClick={() => {
                  setBreakSelected(false);
                  setSelectedMode("stopwatch");
                }}
              >
                Stopwatch
              </button>
              <button
                type="button"
                className={!breakSelected && !isBreak && selectedMode === "focus" ? "active" : ""}
                disabled={!isSetup || isPreparing}
                onClick={() => {
                  setBreakSelected(false);
                  setSelectedMode("focus");
                }}
              >
                Focus
              </button>
              <button
                type="button"
                className={breakSelected || isBreak ? "active" : ""}
                disabled={!isSetup || isPreparing}
                onClick={() => setBreakSelected(true)}
              >
                Break
              </button>
            </div>

            {breakSelected || isBreak ? (
              <select
                className="input-box"
                style={{ width: 130, fontSize: 11, padding: "5px 8px" }}
                disabled={!isSetup}
                value={breakTiming}
                onChange={(e) =>
                  onSaveSettings({ ...settings, breakTiming: e.target.value as BreakTiming })
                }
              >
                <option value="countdown">Countdown</option>
                <option value="stopwatch">Stopwatch</option>
              </select>
            ) : selectedMode === "focus" ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {pomoEnabled && (
                  <select
                    className="input-box"
                    style={{ width: 135, fontSize: 11, padding: "5px 8px" }}
                    disabled={!isSetup || isPreparing}
                    value={pomoStyle}
                    onChange={(e) =>
                      onSaveSettings({ ...settings, pomodoroStyle: e.target.value as PomodoroStyle })
                    }
                  >
                    <option value="balanced">Auto intervals</option>
                    <option value="classic">25-minute blocks</option>
                    <option value="longer">35-minute blocks</option>
                  </select>
                )}
                <button
                  type="button"
                  className={`pill-btn ${pomoEnabled ? "active" : ""}`}
                  style={{ fontSize: 11, padding: "5px 11px" }}
                  disabled={!isSetup || isPreparing}
                  onClick={() => onSaveSettings({ ...settings, pomodoroEnabled: !pomoEnabled })}
                >
                  Pomodoro {pomoEnabled ? "On" : "Off"}
                </button>
              </div>
            ) : null}
          </div>

          {/* Subject + Inline Session Details (Study 2.1.15) */}
          <div style={{ borderBottom: breakSelected && isSetup ? "none" : "1px solid var(--study-line)", paddingBottom: breakSelected && isSetup ? 0 : 10 }}>
            {isSetup && !breakSelected ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  className="input-clean"
                  placeholder="What are you studying? (optional)"
                  disabled={isPreparing}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
                {suggestedDuration && (
                  <button
                    type="button"
                    className="pill-btn active"
                    style={{ fontSize: 10, padding: "4px 9px", whiteSpace: "nowrap" }}
                    onClick={() =>
                      onSaveSettings({
                        ...settings,
                        focusSeconds: suggestedDuration,
                        focusMinutes: Math.round(suggestedDuration / 60),
                      })
                    }
                  >
                    Suggested {formatDuration(suggestedDuration)}
                  </button>
                )}
                {recentSubjects.length > 0 && (
                  <select
                    className="input-box"
                    style={{ width: 130, fontSize: 11, padding: "4px 6px" }}
                    value=""
                    disabled={isPreparing}
                    onChange={(e) => e.target.value && setSubject(e.target.value)}
                  >
                    <option value="">Recent…</option>
                    {recentSubjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 34 }}>
                {!isBreak && !breakSelected && sessionInProgress ? (
                  editingActiveSubject ? (
                    <input
                      className="input-box"
                      autoFocus
                      style={{ maxWidth: 260, fontSize: 13 }}
                      value={activeSubjectDraft}
                      onChange={(e) => setActiveSubjectDraft(e.target.value)}
                      onBlur={() => {
                        onUpdateActiveMeta(activeSubjectDraft, undefined);
                        setEditingActiveSubject(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          onUpdateActiveMeta(activeSubjectDraft, undefined);
                          setEditingActiveSubject(false);
                        }
                        if (e.key === "Escape") setEditingActiveSubject(false);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="btn-plain"
                      style={{ fontSize: 14, fontWeight: 500, color: "var(--study-text)", paddingLeft: 0 }}
                      title="Click to rename subject without interrupting the timer"
                      onClick={() => {
                        setActiveSubjectDraft(engine.session?.subject ?? "");
                        setEditingActiveSubject(true);
                      }}
                    >
                      <span>{engine.session ? displaySubject(engine.session) : "Study session"}</span>
                      <Pencil size={11} color="var(--study-secondary)" />
                    </button>
                  )
                ) : (
                  <span style={{ fontSize: 14, fontWeight: 500 }}>
                    {isBreak || breakSelected ? "A moment to recharge" : "Study session"}
                  </span>
                )}

                {isBreak || breakSelected ? (
                  <span style={{ fontSize: 10, color: "var(--study-secondary)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Coffee size={12} /> Not counted
                  </span>
                ) : sessionInProgress ? (
                  <button
                    type="button"
                    className="btn-accent"
                    disabled={!snapshot.canTrack}
                    onClick={() => onTakeSessionBreak(breakDuration)}
                  >
                    <Coffee size={13} /> Take a break
                  </button>
                ) : null}
              </div>
            )}

            {/* Editable session detail underneath subject */}
            {!(breakSelected && isSetup) && !isBreak && (
              <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 4 }}>
                <AlignLeft size={12} color="var(--study-secondary)" />
                <input
                  className="input-clean"
                  style={{ fontSize: 12, color: "var(--study-secondary)" }}
                  placeholder="Add a note…"
                  disabled={isPreparing || Boolean(snapshot.saveError)}
                  value={
                    isSetup
                      ? detailDraft
                      : detailFocused
                      ? activeDetailDraft
                      : engine.session?.detail ?? ""
                  }
                  onFocus={() => {
                    if (!isSetup) {
                      setActiveDetailDraft(engine.session?.detail ?? "");
                      setDetailFocused(true);
                    }
                  }}
                  onBlur={() => {
                    if (!isSetup && detailFocused) {
                      setDetailFocused(false);
                      onUpdateActiveMeta(undefined, activeDetailDraft);
                    }
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isSetup) {
                      setDetailDraft(val);
                    } else {
                      setActiveDetailDraft(val);
                      onUpdateActiveMeta(undefined, val);
                    }
                  }}
                />
              </div>
            )}
          </div>

          {/* Center Clock Display */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "10px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: phase === "running" ? "var(--study-accent)" : "var(--study-tertiary)",
                }}
              />
              <span style={{ fontSize: 11, fontWeight: 500, color: "var(--study-secondary)" }}>
                {statusTitle}
              </span>
            </div>

            <button
              type="button"
              className="clock-button"
              disabled={isBreakStopwatch || Boolean(snapshot.saveError) || phase === "awaitingConfirmation" || isPreparing}
              onClick={() => {
                if (phase === "running") onPause();
                setEditingDuration(true);
              }}
            >
              <span className={`clock-digits ${displayTime >= 3600 ? "compact" : ""}`}>
                {clockText}
              </span>
              <span style={{ fontSize: 10, color: "var(--study-secondary)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                {isBreakStopwatch
                  ? "Elapsed break time"
                  : isPreparing
                  ? "Getting ready · not counted as studying"
                  : isSetup
                  ? "Click to set time"
                  : "Click to adjust remaining time"}
              </span>
            </button>

            {/* Focus / Break Time Shortcuts */}
            {((isSetup && (breakSelected || selectedMode === "focus")) ||
              (isBreak && !isBreakStopwatch)) &&
              !isBreakStopwatch && (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 7 }}>
                    {shortcuts.map((sec) => {
                      const active =
                        Math.round(displayTime) === sec && phase !== "breakRunning";
                      return (
                        <div key={sec} style={{ position: "relative" }}>
                          <button
                            type="button"
                            className={`pill-btn tabular ${active ? "active" : ""}`}
                            disabled={isPreparing}
                            onClick={() => {
                              if (isBreak) {
                                onSetTimeRemaining(sec, false);
                              } else if (breakSelected) {
                                onSaveSettings({
                                  ...settings,
                                  breakSeconds: sec,
                                  breakMinutes: Math.max(1, Math.round(sec / 60)),
                                });
                              } else {
                                onSaveSettings({
                                  ...settings,
                                  focusSeconds: sec,
                                  focusMinutes: Math.max(1, Math.round(sec / 60)),
                                });
                              }
                            }}
                          >
                            {formatDuration(sec)}
                          </button>
                          {editingShortcuts && (
                            <button
                              type="button"
                              className="pill-remove"
                              onClick={() => removeShortcut(sec)}
                              title="Remove shortcut"
                            >
                              −
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => setAddingShortcut((v) => !v)}
                      title="Add preset"
                    >
                      <Plus size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn-plain"
                      style={{ fontSize: 11 }}
                      onClick={() => setEditingShortcuts((v) => !v)}
                    >
                      {editingShortcuts ? "Done" : "Edit"}
                    </button>
                  </div>

                  {addingShortcut && (
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        className="input-box tabular"
                        style={{ width: 110, padding: "5px 8px" }}
                        placeholder="e.g. 45 or 1:30:00"
                        value={newShortcutText}
                        onChange={(e) => setNewShortcutText(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addShortcut()}
                      />
                      <button type="button" className="btn-accent" onClick={addShortcut}>
                        Add
                      </button>
                    </div>
                  )}

                  {isSetup && breakSelected && (
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--study-secondary)" }}>
                      <input
                        type="checkbox"
                        checked={settings.breakSoundEnabled ?? true}
                        onChange={(e) =>
                          onSaveSettings({ ...settings, breakSoundEnabled: e.target.checked })
                        }
                      />
                      Chime when done
                    </label>
                  )}
                </div>
              )}

            {/* Progress bar & sub-caption */}
            {!isSetup && engine.session?.mode === "focus" && !isBreak && (
              <>
                <div className="progress-track" style={{ width: 210 }}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(
                        100,
                        (sessionStudied(engine.session) / Math.max(1, engine.session.targetSeconds)) * 100
                      )}%`,
                    }}
                  />
                </div>
                <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>
                  {formatDuration(sessionStudied(engine.session))} studied this session
                  {engine.pomodoro
                    ? ` · Block ${engine.pomodoro.index + 1} of ${engine.pomodoro.boundaries.length}`
                    : ""}
                </div>
              </>
            )}

            {isSetup && pomoEnabled && selectedMode === "focus" && !breakSelected && (
              <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>
                {formatDuration(focusDuration)} study +{" "}
                {formatDuration(pomodoroTotalSeconds(pomoPlan) - focusDuration)} breaks (
                {pomoPlan.blocks.map(formatDuration).join(" · ")})
              </div>
            )}

            {estimatedFinishDate && (
              <div style={{ fontSize: 11, color: "var(--study-secondary)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                <Clock size={11} />
                Est. finish{" "}
                {estimatedFinishDate.toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </div>
            )}
          </div>

          {/* Controls */}
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 10 }}>
            {isPreparing ? (
              <button type="button" className="btn-secondary" onClick={onCancelStart}>
                Cancel start
              </button>
            ) : isSetup ? (
              breakSelected ? (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ minWidth: 150 }}
                  disabled={!snapshot.canTrack}
                  onClick={() => onStartBreak(breakDuration, breakTiming)}
                >
                  <Coffee size={15} /> Start break
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ minWidth: 155 }}
                    disabled={!snapshot.canTrack}
                    onClick={onStart}
                  >
                    <Play size={14} />{" "}
                    {engine.previousSessionId ? "Start fresh" : "Start studying"}
                  </button>
                  {hasPreviousDayPaused && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={!snapshot.canTrack}
                      onClick={onResume}
                      title="Continue your paused session from the earlier study day"
                    >
                      Resume previous
                    </button>
                  )}
                  <select
                    className="input-box"
                    style={{ width: 115, height: 42, fontSize: 12 }}
                    title="Start delay before timer begins"
                    value={settings.startDelaySeconds ?? 0}
                    onChange={(e) =>
                      onSaveSettings({ ...settings, startDelaySeconds: Number(e.target.value) })
                    }
                  >
                    <option value={0}>No delay</option>
                    <option value={2}>2s delay</option>
                    <option value={5}>5s delay</option>
                    <option value={10}>10s delay</option>
                    <option value={15}>15s delay</option>
                    <option value={30}>30s delay</option>
                  </select>
                </>
              )
            ) : isBreak ? (
              <>
                {phase === "breakRunning" ? (
                  <button type="button" className="btn-primary" onClick={onPause}>
                    Pause break
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!snapshot.canTrack}
                    onClick={onResume}
                  >
                    Resume break
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={onSkipBreak}>
                  {engine.returnsToStudyAfterBreak ? "Skip break" : "End break"}
                </button>
                {engine.returnsToStudyAfterBreak && (
                  <button type="button" className="btn-secondary" onClick={onFinish}>
                    Finish
                  </button>
                )}
              </>
            ) : (
              <>
                {phase === "paused" ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!snapshot.canTrack}
                    onClick={onResume}
                  >
                    <Play size={14} />{" "}
                    {engine.pomodoro?.waitingForNextBlock ? "Start next block" : "Resume"}
                  </button>
                ) : (
                  <button type="button" className="btn-primary" onClick={onPause}>
                    <Pause size={14} /> Pause
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={onFinish}>
                  Finish
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={Boolean(snapshot.saveError)}
                  onClick={onReset}
                  title="Save recorded study time and reset"
                >
                  <RotateCcw size={14} /> Reset
                </button>
              </>
            )}
          </div>

          {snapshot.deviceWarning ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--study-orange)" }}>
              <AlertCircle size={13} /> {snapshot.deviceWarning}
            </div>
          ) : hasPreviousDayPaused ? (
            <div style={{ textAlign: "center", fontSize: 11, color: "var(--study-secondary)" }}>
              Your earlier session is still paused. Start fresh to save it, or resume it.
            </div>
          ) : !isSetup && engine.pauseReason && engine.pauseReason !== "manual" ? (
            <div style={{ textAlign: "center", fontSize: 11, color: "var(--study-secondary)" }}>
              {PAUSE_MESSAGES[engine.pauseReason]}
            </div>
          ) : null}
        </div>

        {/* Right Column: Next Session Note (above Today) + Today Card */}
        <div style={{ width: 230, minWidth: 230, display: "flex", flexDirection: "column", gap: 12 }}>
          {!breakSelected &&
            (!isBreak || engine.returnsToStudyAfterBreak) &&
            (nextSessionNoteMatch || undoDismissedNoteId) && (
              <div
                className="surface"
                style={{ padding: 15, display: "flex", flexDirection: "column", gap: 8 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="eyebrow" style={{ color: "var(--study-accent)" }}>
                    Next session
                  </span>
                  {nextSessionNoteMatch ? (
                    <button
                      type="button"
                      className="btn-plain"
                      style={{ fontSize: 10 }}
                      onClick={() => {
                        const prev = settings.dismissedNextSessionNotes ?? [];
                        setUndoDismissedNoteId(nextSessionNoteMatch.id);
                        onSaveSettings({
                          ...settings,
                          dismissedNextSessionNotes: [...prev, nextSessionNoteMatch.id],
                        });
                      }}
                    >
                      Done
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-accent"
                      style={{ fontSize: 10 }}
                      onClick={() => {
                        const next = (settings.dismissedNextSessionNotes ?? []).filter(
                          (id) => id !== undoDismissedNoteId
                        );
                        setUndoDismissedNoteId(null);
                        onSaveSettings({ ...settings, dismissedNextSessionNotes: next });
                      }}
                    >
                      Undo
                    </button>
                  )}
                </div>
                {nextSessionNoteMatch ? (
                  <button
                    type="button"
                    className="btn-plain"
                    style={{
                      textAlign: "left",
                      padding: 0,
                      fontSize: 12,
                      color: "var(--study-text)",
                      lineHeight: 1.4,
                    }}
                    onClick={() => onOpenCheckIn(nextSessionNoteMatch)}
                  >
                    {nextSessionNoteMatch.nextSessionNote}
                  </button>
                ) : (
                  <span style={{ fontSize: 11, color: "var(--study-secondary)" }}>
                    Reminder cleared.
                  </span>
                )}
              </div>
            )}

          {/* Today Card */}
          <div className="surface" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
            <button
              type="button"
              className="btn-plain"
              style={{ flexDirection: "column", alignItems: "flex-start", padding: 0, width: "100%", gap: 10 }}
              onClick={() => onOpenProgress("day", studyDate)}
            >
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%", alignItems: "center" }}>
                <span className="eyebrow">{continuingOvernight ? "Study day" : "Today"}</span>
                <ArrowUpRight size={13} color="var(--study-accent)" />
              </div>
              <div>
                <div className="tabular" style={{ fontSize: 30, fontWeight: 500, letterSpacing: -1, color: "var(--study-text)" }}>
                  {formatDuration(todayTotal)}
                </div>
                <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>of study time</div>
              </div>
            </button>

            <div className="divider" />

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {(settings.showWeeklyTotal ?? true) && (
                <button
                  type="button"
                  className="btn-plain"
                  style={{ justifyContent: "space-between", width: "100%", padding: "4px 0" }}
                  onClick={() => onOpenProgress("week", studyDate)}
                >
                  <span>This week</span>
                  <span className="tabular" style={{ color: "var(--study-text)", fontWeight: 500 }}>
                    {formatDuration(weekTotal)}
                  </span>
                </button>
              )}
              {(settings.showYesterdayTotal ?? true) && (
                <button
                  type="button"
                  className="btn-plain"
                  style={{ justifyContent: "space-between", width: "100%", padding: "4px 0" }}
                  onClick={() => onOpenProgress("day", yesterdayDate)}
                >
                  <span>{continuingOvernight ? "Previous study day" : "Yesterday"}</span>
                  <span className="tabular" style={{ color: "var(--study-text)", fontWeight: 500 }}>
                    {formatDuration(yesterdayTotal)}
                  </span>
                </button>
              )}
              {(settings.showMonthlyTotal ?? false) && (
                <button
                  type="button"
                  className="btn-plain"
                  style={{ justifyContent: "space-between", width: "100%", padding: "4px 0" }}
                  onClick={() => onOpenProgress("month", studyDate)}
                >
                  <span>This month</span>
                  <span className="tabular" style={{ color: "var(--study-text)", fontWeight: 500 }}>
                    {formatDuration(monthTotal)}
                  </span>
                </button>
              )}
            </div>

            <div className="divider" />

            {/* Paired Daily & Weekly Goals */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <button
                  type="button"
                  className="btn-plain"
                  style={{ padding: 0, fontSize: 10, justifyContent: "space-between" }}
                  onClick={() => setEditingGoal("daily")}
                >
                  <span>Daily goal</span>
                  <Pencil size={9} color="var(--study-accent)" />
                </button>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span className="tabular" style={{ fontSize: 14, fontWeight: 500 }}>
                    {dailyGoalSecs ? formatReport(dailyGoalSecs, goalInMins) : "Off"}
                  </span>
                  <button
                    type="button"
                    className="btn-accent"
                    style={{ fontSize: 9, padding: "2px 5px" }}
                    onClick={() =>
                      onSaveSettings({ ...settings, goalDisplayMinutes: !goalInMins })
                    }
                  >
                    {goalInMins ? "h" : "m"}
                  </button>
                </div>
                {dailyGoalSecs && (
                  <>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.min(100, (todayTotal / dailyGoalSecs) * 100)}%` }}
                      />
                    </div>
                    <span style={{ fontSize: 10, color: "var(--study-secondary)" }}>
                      {todayTotal >= dailyGoalSecs
                        ? "Reached"
                        : `${formatReport(dailyGoalSecs - todayTotal, goalInMins)} to go`}
                    </span>
                  </>
                )}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <button
                  type="button"
                  className="btn-plain"
                  style={{ padding: 0, fontSize: 10, justifyContent: "space-between" }}
                  onClick={() => setEditingGoal("weekly")}
                >
                  <span>Weekly goal</span>
                  <Pencil size={9} color="var(--study-accent)" />
                </button>
                <span className="tabular" style={{ fontSize: 14, fontWeight: 500 }}>
                  {weeklyGoalSecs ? formatReport(weeklyGoalSecs, goalInMins) : "Off"}
                </span>
                {weeklyGoalSecs && (
                  <>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.min(100, (weekTotal / weeklyGoalSecs) * 100)}%` }}
                      />
                    </div>
                    <span style={{ fontSize: 10, color: "var(--study-secondary)" }}>
                      {weekTotal >= weeklyGoalSecs
                        ? "Reached"
                        : `${formatReport(weeklyGoalSecs - weekTotal, goalInMins)} to go`}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* 7-day Monday-start rhythm */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, textAlign: "center" }}>
              {["M", "T", "W", "T", "F", "S", "S"].map((lbl, idx) => {
                const day = weekDays[idx];
                const isToday = dateKey(day.date) === dateKey(studyDate);
                return (
                  <button
                    key={idx}
                    type="button"
                    className="btn-plain"
                    style={{
                      flexDirection: "column",
                      padding: "4px 0",
                      gap: 4,
                      background: isToday ? "var(--study-accent-soft)" : "transparent",
                    }}
                    title={`${day.date.toDateString()}: ${formatDuration(day.secs)}`}
                    onClick={() => onOpenProgress("day", day.date)}
                  >
                    <span style={{ fontSize: 9 }}>{lbl}</span>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: day.met
                          ? "var(--study-accent)"
                          : day.secs > 0
                          ? "var(--study-accent-mid)"
                          : "var(--study-line)",
                      }}
                    />
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", position: "relative" }}>
              <button
                type="button"
                className="btn-accent"
                style={{ paddingLeft: 0 }}
                onClick={() => onOpenProgress("week", studyDate)}
              >
                View progress <ArrowUpRight size={12} />
              </button>
              <button
                type="button"
                className="btn-plain"
                onClick={() => setShowTotalsMenu((v) => !v)}
                title="Choose totals to show"
              >
                <MoreHorizontal size={14} />
              </button>
              {showTotalsMenu && (
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    bottom: "100%",
                    background: "var(--study-surface)",
                    border: "1px solid var(--study-line)",
                    borderRadius: 12,
                    padding: 10,
                    boxShadow: "0 10px 24px rgba(0,0,0,0.16)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    zIndex: 30,
                    width: 150,
                  }}
                >
                  <label style={{ display: "flex", gap: 6, fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={settings.showWeeklyTotal ?? true}
                      onChange={(e) =>
                        onSaveSettings({ ...settings, showWeeklyTotal: e.target.checked })
                      }
                    />
                    This week
                  </label>
                  <label style={{ display: "flex", gap: 6, fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={settings.showYesterdayTotal ?? true}
                      onChange={(e) =>
                        onSaveSettings({ ...settings, showYesterdayTotal: e.target.checked })
                      }
                    />
                    Yesterday
                  </label>
                  <label style={{ display: "flex", gap: 6, fontSize: 11 }}>
                    <input
                      type="checkbox"
                      checked={settings.showMonthlyTotal ?? false}
                      onChange={(e) =>
                        onSaveSettings({ ...settings, showMonthlyTotal: e.target.checked })
                      }
                    />
                    This month
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Restore excluded time banner */}
      {phase !== "ready" && engine.session && sessionExcluded(engine.session) > 0 && (
        <div className="surface" style={{ padding: 16, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 12 }}>Were you still studying?</div>
            <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
              {formatDuration(sessionExcluded(engine.session))} wasn’t counted after an unanswered check-in.
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 34 }}
            onClick={() => engine.session && onRestoreExcluded(engine.session.id)}
          >
            Restore time
          </button>
        </div>
      )}

      {/* Completion summary card */}
      {showsCompletion && engine.session && (
        <div className="surface" style={{ padding: 18, display: "flex", alignItems: "center", gap: 14 }}>
          <CheckCircle2 size={24} color="var(--study-accent)" />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>
              {companionCompletion(engine.session).title}
            </div>
            <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>
              {companionCompletion(engine.session).detail}
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 34 }}
            onClick={() => engine.session && onOpenCheckIn(engine.session)}
          >
            Add check-in
          </button>
          <button type="button" className="btn-plain" onClick={onDismissCompletion}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Personal tip */}
      {firstTip && (
        <button
          type="button"
          className="btn-plain"
          style={{
            background: "var(--study-accent-soft)",
            padding: 12,
            borderRadius: 12,
            justifyContent: "space-between",
            width: "100%",
          }}
          onClick={onOpenTips}
        >
          <div style={{ display: "flex", gap: 9, alignItems: "flex-start", textAlign: "left" }}>
            <Lightbulb size={14} color="var(--study-accent)" style={{ marginTop: 2 }} />
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: "var(--study-accent)" }}>
                Your tip
              </div>
              <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>{firstTip.text}</div>
            </div>
          </div>
          <ArrowUpRight size={12} color="var(--study-accent)" />
        </button>
      )}

      {/* Recent sessions */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Recent sessions</span>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn-accent" onClick={onOpenCombine}>
              Combine sessions
            </button>
            <button type="button" className="btn-accent" onClick={() => onOpenSessions()}>
              View all
            </button>
          </div>
        </div>
        <div className="surface-flush">
          {recentEntries.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <Sparkles size={24} />
              </div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>Your first session starts here</div>
              <div style={{ fontSize: 12, color: "var(--study-secondary)", maxWidth: 320 }}>
                Choose a timer and press Start. Your study time and date are saved automatically.
              </div>
            </div>
          ) : (
            recentEntries.map((entry, idx) => (
              <React.Fragment key={entry.id}>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <button
                    type="button"
                    className="session-row"
                    onClick={() => onOpenCheckIn(entry.latest)}
                  >
                    <div className="session-icon">
                      <Clock size={15} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 500, fontSize: 12 }}>
                        {entry.subject}
                        {entry.isCombined ? ` (${entry.sessions.length} combined)` : ""}
                      </div>
                      {entry.latest.detail && (
                        <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
                          {entry.latest.detail}
                        </div>
                      )}
                      <div style={{ fontSize: 10, color: "var(--study-secondary)" }}>
                        {new Date(entry.latest.startedAt).toLocaleString()}
                      </div>
                    </div>
                    {sessionNeedsReview(entry.latest) && (
                      <Bookmark size={12} color="var(--study-accent)" />
                    )}
                    {entry.latest.rating && <span className="badge">{entry.latest.rating}</span>}
                    <span className="tabular" style={{ fontSize: 12, fontWeight: 500, minWidth: 50, textAlign: "right" }}>
                      {formatDuration(entry.seconds)}
                    </span>
                    <ChevronRight size={13} color="var(--study-tertiary)" />
                  </button>
                  {!entry.isCombined && (
                    <button
                      type="button"
                      className="btn-accent"
                      style={{ marginRight: 12 }}
                      disabled={sessionInProgress || isBreak}
                      title={`Study ${entry.subject} again`}
                      onClick={() => onPrepareRepeat(entry.latest)}
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                </div>
                {idx < recentEntries.length - 1 && <div className="divider" />}
              </React.Fragment>
            ))
          )}
        </div>
      </div>

      {/* Modals */}
      {editingDuration && (
        <DurationEditorModal
          title={
            breakSelected || isBreak
              ? "Set break duration"
              : isSetup
              ? "Set focus duration"
              : "Adjust remaining time"
          }
          initialSeconds={displayTime > 0 ? displayTime : focusDuration}
          presets={shortcuts}
          showResumeButton={!isSetup}
          onClose={() => setEditingDuration(false)}
          onApply={(secs, resumeAfter) => {
            if (isSetup) {
              if (breakSelected) {
                onSaveSettings({
                  ...settings,
                  breakSeconds: secs,
                  breakMinutes: Math.max(1, Math.round(secs / 60)),
                });
              } else {
                setSelectedMode("focus");
                onSaveSettings({
                  ...settings,
                  focusSeconds: secs,
                  focusMinutes: Math.max(1, Math.round(secs / 60)),
                });
              }
            } else {
              onSetTimeRemaining(secs, resumeAfter);
            }
            setEditingDuration(false);
          }}
        />
      )}

      {editingGoal && (
        <GoalEditorModal
          weekly={editingGoal === "weekly"}
          settings={settings}
          onClose={() => setEditingGoal(null)}
          onSave={onSaveSettings}
        />
      )}
    </div>
  );
};
