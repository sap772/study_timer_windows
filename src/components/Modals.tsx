import React, { useState } from "react";
import {
  X,
  Trash2,
  Hand,
  Timer,
  Volume2,
  ShieldCheck,
  Moon,
  FolderOpen,
} from "lucide-react";
import {
  AppSnapshot,
  FocusLevel,
  SessionRating,
  StudyAppearance,
  StudyChime,
  StudySession,
  StudySettings,
} from "../types";
import {
  FOCUS_CAPTIONS,
  FOCUS_LEVELS,
  RATINGS,
  formatClock,
  formatDuration,
  formatGoalUnit,
  getBreakDuration,
  getFocusDuration,
  parseGoalDuration,
  parseTimerDuration,
  sessionPending,
  sessionStudied,
} from "../studyLogic";

export const PresencePrompt: React.FC<{
  snapshot: AppSnapshot;
  onConfirm: () => void;
  onPause: () => void;
}> = ({ snapshot, onConfirm, onPause }) => {
  const pending = snapshot.engine.session ? sessionPending(snapshot.engine.session) : 0;
  const remaining = Math.ceil(snapshot.engine.confirmationRemaining);
  return (
    <div className="modal-backdrop">
      <div
        className="modal-card"
        style={{
          width: 410,
          padding: 32,
          alignItems: "center",
          textAlign: "center",
          gap: 16,
          background: "var(--study-surface)",
        }}
      >
        <Hand size={30} color="var(--study-accent)" />
        <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>Still studying?</h2>
        <p style={{ margin: 0, fontSize: 13, color: "var(--study-secondary)", lineHeight: 1.5 }}>
          Quiet reading counts, too. Confirm to keep the last {formatDuration(pending)} of study
          time.
        </p>
        <div
          className="tabular"
          style={{ fontSize: 12, fontWeight: 500, color: "var(--study-secondary)" }}
        >
          Pausing in {remaining} seconds
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="btn-secondary" onClick={onPause}>
            Pause instead
          </button>
          <button type="button" className="btn-primary" onClick={onConfirm}>
            I’m studying
          </button>
        </div>
        <div style={{ fontSize: 11, color: "var(--study-tertiary)" }}>
          Unconfirmed time can be restored later.
        </div>
      </div>
    </div>
  );
};

export const OpeningGreetingOverlay: React.FC<{ onContinue: () => void }> = ({ onContinue }) => (
  <div className="intro-overlay" onClick={onContinue}>
    <div
      style={{
        width: 58,
        height: 58,
        borderRadius: 18,
        background: "var(--study-button)",
        color: "#fff",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Timer size={30} />
    </div>
    <div style={{ fontSize: 28, fontWeight: 600, letterSpacing: -0.7 }}>Study</div>
  </div>
);

export const DurationEditorModal: React.FC<{
  title: string;
  initialSeconds: number;
  presets: number[];
  showResumeButton?: boolean;
  onClose: () => void;
  onApply: (seconds: number, resumeAfter: boolean) => void;
}> = ({ title, initialSeconds, presets, showResumeButton, onClose, onApply }) => {
  const [text, setText] = useState(
    initialSeconds % 60 === 0 ? String(Math.round(initialSeconds / 60)) : formatClock(initialSeconds)
  );
  const parsed = parseTimerDuration(text);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 340, padding: 22, gap: 14, background: "var(--study-surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{title}</h3>
          <button type="button" className="btn-plain" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <input
          className="input-box tabular"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="25, 25:00, or 1:15:00"
          onKeyDown={(e) => {
            if (e.key === "Enter" && parsed) onApply(parsed, Boolean(showResumeButton));
            if (e.key === "Escape") onClose();
          }}
        />
        <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
          Enter minutes (25), mm:ss (25:00), or h:mm:ss (1:15:00), up to 4 hours.
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              className="pill-btn"
              onClick={() => setText(p % 60 === 0 ? String(p / 60) : formatClock(p))}
            >
              {formatDuration(p)}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          {showResumeButton ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={!parsed}
                onClick={() => parsed && onApply(parsed, false)}
              >
                Apply
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!parsed}
                onClick={() => parsed && onApply(parsed, true)}
              >
                Apply & resume
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-primary"
              disabled={!parsed}
              onClick={() => parsed && onApply(parsed, false)}
            >
              Set time
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const GoalEditorModal: React.FC<{
  weekly: boolean;
  settings: StudySettings;
  onClose: () => void;
  onSave: (next: StudySettings) => void;
}> = ({ weekly, settings, onClose, onSave }) => {
  const dailyMins = Math.max(1, Math.min(720, settings.dailyGoalMinutes ?? 60));
  const initialMins = weekly ? settings.weeklyGoalMinutes ?? dailyMins * 7 : dailyMins;
  const [unit, setUnit] = useState<"minutes" | "hours">("minutes");
  const [text, setText] = useState(formatGoalUnit(initialMins, "minutes"));
  const [enabled, setEnabled] = useState(
    (weekly ? settings.weeklyGoalEnabled : settings.dailyGoalEnabled) ?? true
  );
  const [automatic, setAutomatic] = useState(weekly && settings.weeklyGoalMinutes == null);
  const maxMins = weekly ? 10080 : 720;
  const parsed = parseGoalDuration(text, unit, maxMins);

  const switchUnit = (nextUnit: "minutes" | "hours") => {
    if (parsed) setText(formatGoalUnit(parsed, nextUnit));
    setUnit(nextUnit);
  };

  const handleSave = () => {
    if (enabled && !automatic && !parsed) return;
    if (weekly) {
      onSave({
        ...settings,
        weeklyGoalEnabled: enabled,
        weeklyGoalMinutes: automatic ? null : parsed ?? settings.weeklyGoalMinutes ?? dailyMins * 7,
      });
    } else {
      onSave({
        ...settings,
        dailyGoalEnabled: enabled,
        dailyGoalMinutes: parsed ?? dailyMins,
      });
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 340, padding: 22, gap: 14, background: "var(--study-surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: 0, fontSize: 19, fontWeight: 600 }}>
          {weekly ? "Weekly study goal" : "Daily study goal"}
        </h3>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          {weekly ? "Use a weekly goal" : "Use a daily goal"}
        </label>
        {weekly && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
            <input
              type="checkbox"
              disabled={!enabled}
              checked={automatic}
              onChange={(e) => {
                setAutomatic(e.target.checked);
                if (e.target.checked) setText(formatGoalUnit(dailyMins * 7, unit));
              }}
            />
            Follow daily goal × 7
          </label>
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            className="input-box tabular"
            style={{ width: 95 }}
            disabled={!enabled || automatic}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
          />
          <div className="segmented" style={{ flex: 1 }}>
            <button
              type="button"
              className={unit === "minutes" ? "active" : ""}
              disabled={!enabled}
              onClick={() => switchUnit("minutes")}
            >
              Minutes
            </button>
            <button
              type="button"
              className={unit === "hours" ? "active" : ""}
              disabled={!enabled}
              onClick={() => switchUnit("hours")}
            >
              Hours
            </button>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(weekly ? [300, 420, 600, 900] : [30, 60, 90, 120]).map((v) => (
            <button
              key={v}
              type="button"
              className="pill-btn"
              disabled={!enabled || automatic}
              onClick={() => setText(formatGoalUnit(v, unit))}
            >
              {formatDuration(v * 60)}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 10, color: "var(--study-secondary)" }}>
          You can also type 90m or 1.5h. Rounded to the nearest minute.
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={enabled && !automatic && !parsed}
            onClick={handleSave}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};

export const TakeawayEditorModal: React.FC<{
  session: StudySession;
  onClose: () => void;
  onSave: (updated: StudySession) => void;
  onDelete: (sessionId: string) => void;
}> = ({ session, onClose, onSave, onDelete }) => {
  const [draft, setDraft] = useState<StudySession>({ ...session });
  const [confirmDelete, setConfirmDelete] = useState(false);

  const combinedNotes = [
    draft.sessionNotes || "",
    draft.improvement ? `Next time\n${draft.improvement}` : "",
    draft.learning ? `Learning\n${draft.learning}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const [reflectionText, setReflectionText] = useState(combinedNotes);
  const studied = sessionStudied(draft);

  const handleSave = () => {
    onSave({
      ...draft,
      sessionNotes: reflectionText.trim() ? reflectionText : null,
      learning: "",
      improvement: "",
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: "22px 26px 16px",
            borderBottom: "1px solid var(--study-line)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span className="eyebrow">Session check-in</span>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>
              {studied < 600 ? "A quick look back." : "What would you like to remember?"}
            </h2>
            <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
              {new Date(draft.startedAt).toLocaleString()} · {formatDuration(studied)} studied
            </div>
          </div>
          <button type="button" className="btn-plain" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: "20px 26px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>Subject</label>
            <input
              className="input-box"
              placeholder="Miscellaneous"
              value={draft.subject}
              onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>Session notes</label>
            <textarea
              className="textarea-box"
              rows={2}
              placeholder="What you planned or worked on…"
              value={draft.detail ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, detail: e.target.value ? e.target.value : null })
              }
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>To revisit</label>
            <textarea
              className="textarea-box"
              rows={2}
              placeholder="A topic to come back to…"
              value={draft.revisitTopic ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                setDraft({
                  ...draft,
                  revisitTopic: v || null,
                  revisit: v.trim() ? true : draft.revisit,
                  reviewed: v.trim() ? false : draft.reviewed,
                });
              }}
            />
            <div style={{ display: "flex", gap: 18, fontSize: 11, color: "var(--study-secondary)" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={draft.revisit}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      revisit: e.target.checked,
                      reviewed: e.target.checked ? draft.reviewed : false,
                    })
                  }
                />
                Revisit this session
              </label>
              {draft.revisit && (
                <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={draft.reviewed}
                    onChange={(e) => setDraft({ ...draft, reviewed: e.target.checked })}
                  />
                  Already reviewed
                </label>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>How did it go?</label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}>
              {RATINGS.map((r: SessionRating) => {
                const selected = draft.rating === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDraft({ ...draft, rating: selected ? null : r })}
                    style={{
                      padding: "10px 6px",
                      borderRadius: 10,
                      border: `1px solid ${selected ? "var(--study-accent)" : "var(--study-line)"}`,
                      background: selected ? "var(--study-accent-soft)" : "var(--study-subtle)",
                      color: selected ? "var(--study-accent)" : "var(--study-secondary)",
                      fontSize: 11,
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>
              How much were you able to focus?
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}>
              {FOCUS_LEVELS.map((lvl: FocusLevel) => {
                const selected = draft.focusLevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setDraft({ ...draft, focusLevel: selected ? null : lvl })}
                    style={{
                      padding: "9px 6px",
                      borderRadius: 9,
                      border: `1px solid ${selected ? "var(--study-accent)" : "var(--study-line)"}`,
                      background: selected ? "var(--study-accent-soft)" : "var(--study-subtle)",
                      color: selected ? "var(--study-accent)" : "var(--study-secondary)",
                      fontSize: 11,
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    {lvl}
                  </button>
                );
              })}
            </div>
            <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
              {draft.focusLevel
                ? FOCUS_CAPTIONS[draft.focusLevel]
                : "Your own estimate. The timer measures time, not attention."}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>Reflection</label>
            <textarea
              className="textarea-box"
              rows={3}
              placeholder="How did the session go? Anything to remember…"
              value={reflectionText}
              onChange={(e) => setReflectionText(e.target.value)}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>Next session</label>
            <textarea
              className="textarea-box"
              rows={2}
              placeholder="Where should you pick up? A page, exercise, question, or first step…"
              value={draft.nextSessionNote ?? ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  nextSessionNote: e.target.value ? e.target.value : null,
                })
              }
            />
          </div>
        </div>

        <div
          style={{
            padding: "14px 26px",
            borderTop: "1px solid var(--study-line)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {!confirmDelete ? (
              <button
                type="button"
                className="btn-plain"
                style={{ color: "var(--study-danger)" }}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} /> Delete
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                style={{
                  height: 32,
                  color: "var(--study-danger)",
                  borderColor: "var(--study-danger)",
                }}
                onClick={() => {
                  onDelete(draft.id);
                  onClose();
                }}
              >
                Confirm delete
              </button>
            )}
            <span style={{ fontSize: 10, color: "var(--study-secondary)" }}>
              All optional. A short check-in is enough.
            </span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={handleSave}>
              Save check-in
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<{
  settings: StudySettings;
  onClose: () => void;
  onSave: (next: StudySettings) => void;
  onPreviewChime: (chime: StudyChime) => void;
  onOpenDataFolder: () => void;
}> = ({ settings, onClose, onSave, onPreviewChime, onOpenDataFolder }) => {
  const [s, setS] = useState<StudySettings>({ ...settings });
  const update = (patch: Partial<StudySettings>) => {
    const next = { ...s, ...patch };
    setS(next);
    onSave(next);
  };

  const chime: StudyChime = s.completionChime ?? "gentle";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 520, padding: 26, gap: 18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <div className="eyebrow">Settings</div>
          <h2 style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 600 }}>
            A rhythm that works for you.
          </h2>
        </div>

        <div
          style={{
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 16,
            paddingRight: 4,
          }}
        >
          <div className="surface" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontWeight: 600 }}>Account</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span style={{ fontSize: 12 }}>Name</span>
              <input
                className="input-box"
                style={{ width: 210 }}
                placeholder="Your name"
                maxLength={30}
                value={s.displayName ?? ""}
                onChange={(e) => update({ displayName: e.target.value })}
              />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={s.greetingsEnabled ?? true}
                onChange={(e) => update({ greetingsEnabled: e.target.checked })}
              />
              Greet me when I open Study
            </label>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 12 }}>Appearance</span>
              <div className="segmented">
                {(["system", "light", "dark"] as StudyAppearance[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={(s.appearance ?? "system") === a ? "active" : ""}
                    onClick={() => update({ appearance: a })}
                  >
                    {a.charAt(0).toUpperCase() + a.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="surface" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontWeight: 600 }}>Session defaults</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12 }}>Daily minimum (minutes)</span>
              <input
                type="number"
                className="input-box tabular"
                style={{ width: 80 }}
                min={0}
                max={120}
                value={s.minimumDayMinutes ?? 10}
                onChange={(e) =>
                  update({ minimumDayMinutes: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })
                }
              />
            </div>
            <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
              A day counts once finished sessions total this many minutes. Short sessions stay in
              history. Set 0 to count every finished session.
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12 }}>Focus duration (minutes)</span>
              <input
                type="number"
                className="input-box tabular"
                style={{ width: 80 }}
                min={1}
                max={240}
                value={Math.round(getFocusDuration(s) / 60)}
                onChange={(e) => {
                  const m = Math.max(1, Math.min(240, Number(e.target.value) || 25));
                  update({ focusMinutes: m, focusSeconds: m * 60 });
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12 }}>Break duration (minutes)</span>
              <input
                type="number"
                className="input-box tabular"
                style={{ width: 80 }}
                min={1}
                max={240}
                value={Math.round(getBreakDuration(s) / 60)}
                onChange={(e) => {
                  const m = Math.max(1, Math.min(240, Number(e.target.value) || 5));
                  update({ breakMinutes: m, breakSeconds: m * 60 });
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12 }}>Chime</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select
                  className="input-box"
                  style={{ width: 120 }}
                  value={chime}
                  onChange={(e) => update({ completionChime: e.target.value as StudyChime })}
                >
                  <option value="off">Off</option>
                  <option value="gentle">Gentle</option>
                  <option value="bell">Bell</option>
                  <option value="marimba">Marimba</option>
                  <option value="rise">Rise</option>
                </select>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 32, padding: "0 10px", fontSize: 11 }}
                  disabled={chime === "off"}
                  onClick={() => onPreviewChime(chime)}
                >
                  <Volume2 size={13} /> Preview
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingLeft: 4 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--study-secondary)" }}>
                <input
                  type="checkbox"
                  disabled={chime === "off"}
                  checked={s.soundEnabled}
                  onChange={(e) => update({ soundEnabled: e.target.checked })}
                />
                Chime when study ends and on idle check-ins
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--study-secondary)" }}>
                <input
                  type="checkbox"
                  disabled={chime === "off"}
                  checked={s.breakSoundEnabled ?? true}
                  onChange={(e) => update({ breakSoundEnabled: e.target.checked })}
                />
                Chime when break ends
              </label>
            </div>

            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12 }}>
              <span>Show completion notifications</span>
              <input
                type="checkbox"
                checked={s.completionNotificationsEnabled ?? false}
                onChange={(e) => update({ completionNotificationsEnabled: e.target.checked })}
              />
            </label>
            <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
              A banner when a study timer or break ends, even with the chime off.
            </div>
          </div>

          <div className="surface" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 600 }}>
              <span>Check in when I’m inactive</span>
              <input
                type="checkbox"
                checked={s.idleChecksEnabled}
                onChange={(e) => update({ idleChecksEnabled: e.target.checked })}
              />
            </label>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12 }}>Ask after</span>
              <select
                className="input-box"
                style={{ width: 130 }}
                disabled={!s.idleChecksEnabled}
                value={s.idleMinutes}
                onChange={(e) => update({ idleMinutes: Number(e.target.value) })}
              >
                {[5, 10, 15, 20, 30].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </div>
            <div style={{ fontSize: 11, color: "var(--study-secondary)", lineHeight: 1.45 }}>
              Reading without touching the keyboard counts as inactivity. You’ll have 60 seconds to
              confirm. If you miss it, the timer pauses and the unconfirmed interval can be restored
              later.
            </div>
            <div className="divider" />
            <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--study-accent)", fontSize: 11, fontWeight: 600 }}>
              <ShieldCheck size={14} /> No keylogging. No camera. No screen recording.
            </div>
            <div style={{ fontSize: 10, color: "var(--study-secondary)", lineHeight: 1.45 }}>
              Study reads only the number of seconds since the last input event via Windows
              GetLastInputInfo. It does not read or store what you type, your mouse movements, or
              which apps you use.
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, fontSize: 11, color: "var(--study-secondary)", lineHeight: 1.45 }}>
            <Moon size={15} color="var(--study-accent)" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Lid closure, PC sleep, display sleep, and screen lock always pause tracking. Waking or
              unlocking never resumes it automatically.
            </span>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button type="button" className="btn-accent" onClick={onOpenDataFolder}>
            <FolderOpen size={13} /> Show local data
          </button>
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export const CombineSessionsModal: React.FC<{
  sessions: StudySession[];
  onClose: () => void;
  onCombine: (ids: string[]) => void;
}> = ({ sessions, onClose, onCombine }) => {
  const candidates = sessions.filter((s) => Boolean(s.finishedAt));
  const [selected, setSelected] = useState<string[]>([]);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 520, padding: 24, gap: 16 }} onClick={(e) => e.stopPropagation()}>
        <div>
          <div className="eyebrow">Combine sessions</div>
          <h3 style={{ margin: "4px 0 0", fontSize: 20, fontWeight: 600 }}>
            Group sessions into one entry
          </h3>
          <div style={{ fontSize: 12, color: "var(--study-secondary)", marginTop: 4 }}>
            Reversible anytime. Original sessions and timestamps remain intact.
          </div>
        </div>
        <div style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
          {candidates.slice(0, 30).map((s) => (
            <label
              key={s.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 12px",
                borderRadius: 10,
                background: "var(--study-surface)",
                border: "1px solid var(--study-line)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={() => toggle(s.id)}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 500, fontSize: 12 }}>
                  {s.subject.trim() || "Miscellaneous"}
                </div>
                <div style={{ fontSize: 10, color: "var(--study-secondary)" }}>
                  {new Date(s.startedAt).toLocaleString()}
                </div>
              </div>
              <span className="tabular" style={{ fontSize: 12, fontWeight: 500 }}>
                {formatDuration(sessionStudied(s))}
              </span>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={selected.length < 2}
            onClick={() => {
              onCombine(selected);
              onClose();
            }}
          >
            Combine {selected.length >= 2 ? `(${selected.length})` : ""}
          </button>
        </div>
      </div>
    </div>
  );
};
