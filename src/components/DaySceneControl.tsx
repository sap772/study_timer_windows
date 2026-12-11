import React, { useState } from "react";
import { Sparkles, Check, Plus, X } from "lucide-react";
import { StudyDayType, StudySettings } from "../types";
import { dateKey, getDayTypes } from "../studyLogic";

interface Props {
  settings: StudySettings;
  date: Date;
  disabled?: boolean;
  onSaveSettings: (next: StudySettings) => void;
}

export const DaySceneControl: React.FC<Props> = ({
  settings,
  date,
  disabled,
  onSaveSettings,
}) => {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const key = dateKey(date);
  const types = getDayTypes(settings);
  const activeTypes = types.filter((t) => !t.archived);
  const assignedId = settings.dayTypeAssignments?.[key];
  const current = types.find((t) => t.id === assignedId) ?? null;

  const assign = (id: string | null) => {
    const assignments = { ...(settings.dayTypeAssignments || {}) };
    if (id) assignments[key] = id;
    else delete assignments[key];
    onSaveSettings({ ...settings, dayTypeAssignments: assignments });
    setOpen(false);
  };

  const addCustom = () => {
    const name = newName.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!name) return;
    const created: StudyDayType = {
      id: crypto.randomUUID(),
      name,
      archived: false,
    };
    const nextTypes = [...types, created];
    const assignments = { ...(settings.dayTypeAssignments || {}), [key]: created.id };
    onSaveSettings({ ...settings, dayTypes: nextTypes, dayTypeAssignments: assignments });
    setNewName("");
    setOpen(false);
  };

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        className="pill-btn"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          fontSize: 11,
          color: current ? "var(--study-accent)" : "var(--study-secondary)",
          background: current ? "var(--study-accent-soft)" : "var(--study-subtle)",
        }}
        title="Label this study day (Home, College, Exam, or custom)"
      >
        <Sparkles size={12} />
        <span>{current ? current.name : "Set the scene"}</span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 6px)",
            width: 220,
            background: "var(--study-surface)",
            border: "1px solid var(--study-line)",
            borderRadius: 14,
            boxShadow: "0 12px 30px rgba(0,0,0,0.16)",
            padding: 10,
            zIndex: 40,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "2px 6px 6px",
            }}
          >
            <span className="eyebrow">Day scene</span>
            <button type="button" className="btn-plain" onClick={() => setOpen(false)}>
              <X size={12} />
            </button>
          </div>
          {activeTypes.map((t) => (
            <button
              key={t.id}
              type="button"
              className="btn-plain"
              style={{
                justifyContent: "space-between",
                width: "100%",
                padding: "6px 8px",
                color: t.id === assignedId ? "var(--study-accent)" : "var(--study-text)",
                fontWeight: t.id === assignedId ? 600 : 400,
              }}
              onClick={() => assign(t.id === assignedId ? null : t.id)}
            >
              <span>{t.name}</span>
              {t.id === assignedId && <Check size={13} />}
            </button>
          ))}
          {current && (
            <button
              type="button"
              className="btn-plain"
              style={{ width: "100%", padding: "6px 8px", fontSize: 11 }}
              onClick={() => assign(null)}
            >
              Clear scene
            </button>
          )}
          <div className="divider" style={{ margin: "4px 0" }} />
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="input-box"
              placeholder="Add label…"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addCustom();
              }}
              style={{ padding: "5px 8px", fontSize: 11 }}
            />
            <button
              type="button"
              className="btn-accent"
              onClick={addCustom}
              disabled={!newName.trim()}
            >
              <Plus size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
