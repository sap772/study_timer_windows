import React, { useEffect, useState } from "react";
import {
  Timer,
  BarChart3,
  ListChecks,
  CheckSquare,
  Lightbulb,
  Bookmark,
  Moon,
  SlidersHorizontal,
  HardDrive,
  Sun,
  Contrast,
  AlertTriangle,
  Info,
} from "lucide-react";
import { api } from "./api";
import {
  AppSnapshot,
  Destination,
  ProgressPeriod,
  StudyAppearance,
  StudyMode,
  StudySession,
  StudySettings,
} from "./types";
import {
  buildPomodoroPlan,
  dateFromKey,
  getBreakDuration,
  getFocusDuration,
  sessionNeedsReview,
} from "./studyLogic";
import { TimerPage } from "./pages/TimerPage";
import { ProgressPage } from "./pages/ProgressPage";
import { SessionsPage } from "./pages/SessionsPage";
import { ToDoPage } from "./pages/ToDoPage";
import { TipsPage } from "./pages/TipsPage";
import {
  CombineSessionsModal,
  OpeningGreetingOverlay,
  PresencePrompt,
  SettingsModal,
  TakeawayEditorModal,
} from "./components/Modals";

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [destination, setDestination] = useState<Destination>("timer");
  const [selectedMode, setSelectedMode] = useState<StudyMode>("focus");
  const [breakSelected, setBreakSelected] = useState(false);
  const [subject, setSubject] = useState("");
  const [detailDraft, setDetailDraft] = useState("");

  // Progress state
  const [progressPeriod, setProgressPeriod] = useState<ProgressPeriod>("week");
  const [progressDate, setProgressDate] = useState<Date>(new Date());

  // Sessions filter state
  const [sessionSubjectFilter, setSessionSubjectFilter] = useState<string | null>(null);
  const [revisitsOnly, setRevisitsOnly] = useState(false);

  // Modals
  const [reflectionSession, setReflectionSession] = useState<StudySession | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showCombine, setShowCombine] = useState(false);

  // Load initial state + subscribe to backend events
  useEffect(() => {
    let active = true;
    api.getState().then((s) => {
      if (active) {
        setSnapshot(s);
        if (s.engine.studyDay?.key) {
          setProgressDate(dateFromKey(s.engine.studyDay.key));
        }
      }
    });
    const unlistenPromise = api.onState((s) => {
      if (active) setSnapshot(s);
    });
    return () => {
      active = false;
      unlistenPromise.then((fn) => fn());
    };
  }, []);

  // Apply Light / Dark / System theme
  useEffect(() => {
    const pref: StudyAppearance = snapshot?.settings.appearance ?? "system";
    const apply = () => {
      const dark =
        pref === "dark" ||
        (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [snapshot?.settings.appearance]);

  // Opening greeting auto-progression (0.7s intro -> 5s header, or 6s corner)
  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.greetingStyle === "intro") {
      const t = window.setTimeout(() => {
        api.dismissGreeting(true).then(setSnapshot);
      }, 700);
      return () => window.clearTimeout(t);
    }
    if (snapshot.greetingStyle === "header") {
      const t = window.setTimeout(() => {
        api.dismissGreeting(false).then(setSnapshot);
      }, 5000);
      return () => window.clearTimeout(t);
    }
    if (snapshot.greetingStyle === "corner") {
      const t = window.setTimeout(() => {
        api.dismissGreeting(false).then(setSnapshot);
      }, 6000);
      return () => window.clearTimeout(t);
    }
  }, [snapshot?.greetingStyle]);

  // Keyboard shortcuts (Ctrl+1..6, Ctrl+,, Ctrl+Q, Ctrl+Shift+S)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (e.key === ",") {
        e.preventDefault();
        setShowSettings(true);
      } else if (e.key === "1") {
        e.preventDefault();
        setDestination("timer");
      } else if (e.key === "2") {
        e.preventDefault();
        setDestination("progress");
      } else if (e.key === "3") {
        e.preventDefault();
        setSessionSubjectFilter(null);
        setRevisitsOnly(false);
        setDestination("sessions");
      } else if (e.key === "4") {
        e.preventDefault();
        setSessionSubjectFilter(null);
        setRevisitsOnly(true);
        setDestination("sessions");
      } else if (e.key === "5") {
        e.preventDefault();
        setDestination("todo");
      } else if (e.key === "6") {
        e.preventDefault();
        setDestination("tips");
      } else if (e.key.toLowerCase() === "q") {
        e.preventDefault();
        api.quitApp();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!snapshot) {
    return (
      <div className="intro-overlay">
        <div style={{ fontSize: 18, color: "var(--study-secondary)" }}>Loading Study…</div>
      </div>
    );
  }

  const reviewCount = snapshot.sessions.filter(sessionNeedsReview).length;

  const handleSaveSettings = (next: StudySettings) => {
    setSnapshot((prev) => (prev ? { ...prev, settings: next } : prev));
    api.saveSettings(next).then(setSnapshot);
  };

  const handleStartStudy = () => {
    const focusDur = getFocusDuration(snapshot.settings);
    const breakDur = getBreakDuration(snapshot.settings);
    const pomo =
      selectedMode === "focus" && snapshot.settings.pomodoroEnabled
        ? buildPomodoroPlan(focusDur, snapshot.settings.pomodoroStyle ?? "balanced", breakDur)
        : null;
    api
      .startStudy({
        mode: selectedMode,
        targetSeconds: focusDur,
        subject,
        detail: detailDraft.trim() || null,
        pomodoroPlan: pomo,
        activity: null,
      })
      .then((s) => {
        setDetailDraft("");
        setSnapshot(s);
      });
  };

  const handlePrepareRepeat = (session: StudySession) => {
    setBreakSelected(false);
    setSelectedMode(session.mode);
    setSubject(session.subject);
    if (session.mode === "focus") {
      handleSaveSettings({
        ...snapshot.settings,
        focusSeconds: session.targetSeconds,
        focusMinutes: Math.max(1, Math.round(session.targetSeconds / 60)),
      });
    }
    setDestination("timer");
  };

  const cycleAppearance = () => {
    const order: StudyAppearance[] = ["system", "light", "dark"];
    const cur = snapshot.settings.appearance ?? "system";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    handleSaveSettings({ ...snapshot.settings, appearance: next });
  };

  const appearance = snapshot.settings.appearance ?? "system";

  const navItems: { id: Destination; label: string; icon: React.ReactNode }[] = [
    { id: "timer", label: "Timer", icon: <Timer size={16} /> },
    { id: "progress", label: "Progress", icon: <BarChart3 size={16} /> },
    { id: "sessions", label: "Sessions", icon: <ListChecks size={16} /> },
    { id: "todo", label: "To-do", icon: <CheckSquare size={16} /> },
    { id: "tips", label: "Tips", icon: <Lightbulb size={16} /> },
  ];

  const showIntro =
    snapshot.greetingStyle === "intro" &&
    snapshot.engine.phase !== "awaitingConfirmation" &&
    !snapshot.saveError &&
    !showSettings &&
    !showCombine &&
    !reflectionSession;

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Timer size={20} />
          </div>
          <span className="brand-title">Study</span>
        </div>

        <div className="eyebrow" style={{ padding: "0 24px 10px" }}>
          Workspace
        </div>

        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item ${destination === item.id ? "active" : ""}`}
            onClick={() => {
              if (item.id === "sessions") {
                setSessionSubjectFilter(null);
                setRevisitsOnly(false);
              }
              setDestination(item.id);
            }}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.id === "sessions" && reviewCount > 0 && (
              <span className="nav-badge tabular">{reviewCount}</span>
            )}
          </button>
        ))}

        {reviewCount > 0 && (
          <button
            type="button"
            className="btn-accent"
            style={{ margin: "6px 14px", justifyContent: "space-between", padding: "8px 11px" }}
            onClick={() => {
              setSessionSubjectFilter(null);
              setRevisitsOnly(true);
              setDestination("sessions");
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Bookmark size={14} /> To revisit
            </span>
            <span className="tabular">{reviewCount}</span>
          </button>
        )}

        <div className="sleep-card">
          <div className="sleep-card-title">
            <Moon size={13} /> Sleep safe
          </div>
          <div className="sleep-card-body">
            Close your laptop.
            <br />
            Your timer pauses with it.
          </div>
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn-plain"
            onClick={() => setShowSettings(true)}
          >
            <SlidersHorizontal size={13} /> Settings
          </button>
          <button
            type="button"
            className="btn-plain"
            title={`Appearance: ${appearance}`}
            onClick={cycleAppearance}
          >
            {appearance === "light" ? (
              <Sun size={14} />
            ) : appearance === "dark" ? (
              <Moon size={14} />
            ) : (
              <Contrast size={14} />
            )}
          </button>
        </div>

        <div className="sidebar-storage">
          <HardDrive size={11} /> Stored on this PC
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-area">
        {snapshot.saveError && (
          <div className="banner-warn">
            <AlertTriangle size={15} color="var(--study-orange)" />
            <span style={{ flex: 1 }}>{snapshot.saveError}</span>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 30, fontSize: 11 }}
              onClick={() => api.retrySave().then(setSnapshot)}
            >
              Retry saving
            </button>
          </div>
        )}

        {snapshot.dataRecoveryNotice && (
          <div className="banner-info">
            <Info size={15} color="var(--study-accent)" />
            <span style={{ flex: 1 }}>{snapshot.dataRecoveryNotice}</span>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 30, fontSize: 11 }}
              onClick={() => api.dismissRecoveryNotice().then(setSnapshot)}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="main-scroll">
          <div className="main-inner">
            {destination === "timer" && (
              <TimerPage
                snapshot={snapshot}
                selectedMode={selectedMode}
                setSelectedMode={setSelectedMode}
                breakSelected={breakSelected}
                setBreakSelected={setBreakSelected}
                subject={subject}
                setSubject={setSubject}
                detailDraft={detailDraft}
                setDetailDraft={setDetailDraft}
                onStart={handleStartStudy}
                onCancelStart={() => api.cancelStart().then(setSnapshot)}
                onPause={() => api.pauseStudy("manual").then(setSnapshot)}
                onResume={() => api.resumeStudy().then(setSnapshot)}
                onFinish={() => api.finishStudy().then(setSnapshot)}
                onReset={() => api.resetTimer().then(setSnapshot)}
                onStartBreak={(secs, timing) => api.startBreak(secs, timing).then(setSnapshot)}
                onTakeSessionBreak={(secs) => api.takeSessionBreak(secs).then(setSnapshot)}
                onSkipBreak={() => api.skipBreak().then(setSnapshot)}
                onSetTimeRemaining={(secs, res) =>
                  api.setTimeRemaining(secs, res).then(setSnapshot)
                }
                onUpdateActiveMeta={(subj, det) =>
                  api.updateActiveSessionMeta(subj, det).then(setSnapshot)
                }
                onRestoreExcluded={(id) => api.restoreExcluded(id).then(setSnapshot)}
                onDismissCompletion={() => api.dismissCompletion().then(setSnapshot)}
                onSaveSettings={handleSaveSettings}
                onOpenCheckIn={(s) => setReflectionSession(s)}
                onOpenProgress={(p, d) => {
                  setProgressPeriod(p);
                  if (d) setProgressDate(d);
                  setDestination("progress");
                }}
                onOpenSessions={(subj, rev) => {
                  setSessionSubjectFilter(subj ?? null);
                  setRevisitsOnly(Boolean(rev));
                  setDestination("sessions");
                }}
                onOpenCombine={() => setShowCombine(true)}
                onOpenTips={() => setDestination("tips")}
                onPrepareRepeat={handlePrepareRepeat}
              />
            )}

            {destination === "progress" && (
              <ProgressPage
                snapshot={snapshot}
                period={progressPeriod}
                setPeriod={setProgressPeriod}
                date={progressDate}
                setDate={setProgressDate}
                onSaveSettings={handleSaveSettings}
                onOpenCheckIn={(s) => setReflectionSession(s)}
                onOpenSessions={(subj, rev) => {
                  setSessionSubjectFilter(subj ?? null);
                  setRevisitsOnly(Boolean(rev));
                  setDestination("sessions");
                }}
              />
            )}

            {destination === "sessions" && (
              <SessionsPage
                snapshot={snapshot}
                subjectFilter={sessionSubjectFilter}
                setSubjectFilter={setSessionSubjectFilter}
                revisitsOnly={revisitsOnly}
                setRevisitsOnly={setRevisitsOnly}
                onOpenCheckIn={(s) => setReflectionSession(s)}
                onPrepareRepeat={handlePrepareRepeat}
                onOpenCombine={() => setShowCombine(true)}
                onSeparateGroup={(gid) => api.separateSessionGroup(gid).then(setSnapshot)}
              />
            )}

            {destination === "todo" && (
              <ToDoPage
                snapshot={snapshot}
                onSaveTasks={(tasks) => api.saveTasks(tasks).then(setSnapshot)}
                onSaveNote={(key, text) => api.saveNote(key, text).then(setSnapshot)}
              />
            )}

            {destination === "tips" && (
              <TipsPage settings={snapshot.settings} onSaveSettings={handleSaveSettings} />
            )}
          </div>
        </div>
      </main>

      {/* Corner Greeting */}
      {snapshot.greetingStyle === "corner" &&
        snapshot.openingGreeting &&
        snapshot.engine.phase !== "awaitingConfirmation" && (
          <button
            type="button"
            className="corner-greeting"
            onClick={() => api.dismissGreeting(false).then(setSnapshot)}
          >
            {snapshot.openingGreeting}
          </button>
        )}

      {/* Intro Overlay */}
      {showIntro && (
        <OpeningGreetingOverlay
          onContinue={() => api.dismissGreeting(true).then(setSnapshot)}
        />
      )}

      {/* Modals */}
      {snapshot.engine.phase === "awaitingConfirmation" && (
        <PresencePrompt
          snapshot={snapshot}
          onConfirm={() => api.confirmPresence().then(setSnapshot)}
          onPause={() => api.pauseStudy("inactivity").then(setSnapshot)}
        />
      )}

      {reflectionSession && (
        <TakeawayEditorModal
          session={reflectionSession}
          onClose={() => setReflectionSession(null)}
          onSave={(updated) => api.saveSession(updated).then(setSnapshot)}
          onDelete={(id) => api.deleteSession(id).then(setSnapshot)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={snapshot.settings}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
          onPreviewChime={(c) => api.previewChime(c)}
          onOpenDataFolder={() => api.openDataFolder()}
        />
      )}

      {showCombine && (
        <CombineSessionsModal
          sessions={snapshot.sessions}
          onClose={() => setShowCombine(false)}
          onCombine={(ids) => api.combineSessions(ids).then(setSnapshot)}
        />
      )}
    </div>
  );
};

export default App;
