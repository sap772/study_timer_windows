import React, { useMemo, useState } from "react";
import { Plus, X, ChevronDown, ChevronRight } from "lucide-react";
import { AppSnapshot, StudyTask, TaskPeriod } from "../types";
import { addDays, anchorKeyForTask, dateFromKey, noteKey } from "../studyLogic";

interface Props {
  snapshot: AppSnapshot;
  onSaveTasks: (tasks: StudyTask[]) => void;
  onSaveNote: (key: string, text: string) => void;
}

export const ToDoPage: React.FC<Props> = ({ snapshot, onSaveTasks, onSaveNote }) => {
  const [period, setPeriod] = useState<TaskPeriod>("day");
  const [newTitle, setNewTitle] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);

  const now = new Date(snapshot.now);
  const studyDate = snapshot.engine.studyDay?.key
    ? dateFromKey(snapshot.engine.studyDay.key)
    : now;
  const tomorrowDate = addDays(studyDate, 1);
  const currentAnchor = anchorKeyForTask(period, studyDate);

  const visible = useMemo(
    () =>
      snapshot.tasks.filter((t) => {
        if (t.period !== period) return false;
        if (t.isCompleted) {
          const compAnchor = t.completedAt
            ? anchorKeyForTask(period, new Date(t.completedAt))
            : t.anchorKey;
          return compAnchor === currentAnchor;
        }
        return t.anchorKey <= currentAnchor;
      }),
    [snapshot.tasks, period, currentAnchor]
  );

  const unfinished = visible.filter((t) => !t.isCompleted);
  const completed = visible.filter((t) => t.isCompleted);

  const addTask = () => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const task: StudyTask = {
      id: crypto.randomUUID(),
      title: trimmed,
      isCompleted: false,
      period,
      anchorKey: currentAnchor,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    onSaveTasks([...snapshot.tasks, task]);
    setNewTitle("");
  };

  const toggleTask = (id: string) => {
    onSaveTasks(
      snapshot.tasks.map((t) =>
        t.id === id
          ? {
              ...t,
              isCompleted: !t.isCompleted,
              completedAt: !t.isCompleted ? new Date().toISOString() : null,
            }
          : t
      )
    );
  };

  const updateTitle = (id: string, title: string) => {
    onSaveTasks(snapshot.tasks.map((t) => (t.id === id ? { ...t, title } : t)));
  };

  const deleteTask = (id: string) => {
    onSaveTasks(snapshot.tasks.filter((t) => t.id !== id));
  };

  const activeNoteKey = noteKey(period, studyDate);
  const tomorrowNoteKey = noteKey("day", tomorrowDate);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 className="page-title" style={{ fontSize: 25 }}>
          To-do
        </h1>
        <div className="segmented" style={{ width: 280 }}>
          {(["day", "week", "month", "year"] as TaskPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              className={period === p ? "active" : ""}
              onClick={() => setPeriod(p)}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Checklist Card */}
      <div className="surface" style={{ padding: 20, display: "flex", flexDirection: "column" }}>
        {unfinished.map((task) => (
          <div
            key={task.id}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "11px 0",
              borderBottom: "1px solid var(--study-line)",
            }}
          >
            <input
              type="checkbox"
              style={{ marginTop: 3 }}
              checked={task.isCompleted}
              onChange={() => toggleTask(task.id)}
            />
            <div style={{ flex: 1 }}>
              <input
                className="input-clean"
                style={{ fontSize: 13, padding: 0 }}
                value={task.title}
                onChange={(e) => updateTitle(task.id, e.target.value)}
              />
              {task.anchorKey < currentAnchor && (
                <div style={{ fontSize: 10, color: "var(--study-secondary)", marginTop: 2 }}>
                  From {dateFromKey(task.anchorKey).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </div>
              )}
            </div>
            <button type="button" className="btn-plain" onClick={() => deleteTask(task.id)}>
              <X size={12} />
            </button>
          </div>
        ))}

        <div style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 12 }}>
          <Plus size={14} color="var(--study-accent)" />
          <input
            className="input-clean"
            style={{ fontSize: 13 }}
            placeholder="Add a task…"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addTask()}
          />
          <button
            type="button"
            className="btn-accent"
            disabled={!newTitle.trim()}
            onClick={addTask}
          >
            Add
          </button>
        </div>

        {completed.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn-plain"
              style={{ fontSize: 11, paddingLeft: 0 }}
              onClick={() => setShowCompleted((v) => !v)}
            >
              {showCompleted ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {showCompleted ? "Hide" : "Show"} completed ({completed.length})
            </button>
            {showCompleted &&
              completed.map((task) => (
                <div
                  key={task.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 0",
                    color: "var(--study-secondary)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={task.isCompleted}
                    onChange={() => toggleTask(task.id)}
                  />
                  <span style={{ flex: 1, fontSize: 13, textDecoration: "line-through" }}>
                    {task.title}
                  </span>
                  <button type="button" className="btn-plain" onClick={() => deleteTask(task.id)}>
                    <X size={12} />
                  </button>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Period Notes */}
      <div className="surface" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>Notes</span>
          <span style={{ fontSize: 11, color: "var(--study-secondary)" }}>{currentAnchor}</span>
        </div>
        <textarea
          className="textarea-box"
          rows={period === "day" ? 5 : 8}
          placeholder="Notes, focus points, or plans for this period…"
          value={snapshot.notes[activeNoteKey] ?? ""}
          onChange={(e) => onSaveNote(activeNoteKey, e.target.value)}
        />
      </div>

      {/* For tomorrow (Day view) */}
      {period === "day" && (
        <div className="surface" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>For tomorrow</span>
            <span style={{ fontSize: 11, color: "var(--study-secondary)" }}>
              {tomorrowDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
            </span>
          </div>
          <textarea
            className="textarea-box"
            rows={4}
            placeholder="Where to start, things to remember…"
            value={snapshot.notes[tomorrowNoteKey] ?? ""}
            onChange={(e) => onSaveNote(tomorrowNoteKey, e.target.value)}
          />
        </div>
      )}
    </div>
  );
};
