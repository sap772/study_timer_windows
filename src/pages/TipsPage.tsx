import React, { useState } from "react";
import { Lightbulb, Plus, Trash2, Pencil } from "lucide-react";
import { StudySettings, StudyTip } from "../types";

interface Props {
  settings: StudySettings;
  onSaveSettings: (next: StudySettings) => void;
}

export const TipsPage: React.FC<Props> = ({ settings, onSaveSettings }) => {
  const tips = settings.personalTips ?? [];
  const [editing, setEditing] = useState<StudyTip | null>(null);
  const [draftText, setDraftText] = useState("");

  const openNew = () => {
    setEditing({ id: crypto.randomUUID(), text: "" });
    setDraftText("");
  };

  const openEdit = (tip: StudyTip) => {
    setEditing(tip);
    setDraftText(tip.text);
  };

  const saveTip = () => {
    if (!editing || !draftText.trim()) return;
    const exists = tips.some((t) => t.id === editing.id);
    const next = exists
      ? tips.map((t) => (t.id === editing.id ? { ...t, text: draftText.trim() } : t))
      : [{ id: editing.id, text: draftText.trim() }, ...tips];
    onSaveSettings({ ...settings, personalTips: next });
    setEditing(null);
  };

  const deleteTip = (id: string) => {
    onSaveSettings({ ...settings, personalTips: tips.filter((t) => t.id !== id) });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <div className="page-header">
        <span className="eyebrow">Tips</span>
        <div className="page-header-row">
          <h1 className="page-title">Notes to yourself</h1>
          <button type="button" className="btn-primary" onClick={openNew}>
            <Plus size={14} /> New tip
          </button>
        </div>
        <p className="page-subtitle">
          Save reminders you’d like Study to show from time to time.
        </p>
      </div>

      {tips.length === 0 ? (
        <div className="surface">
          <div className="empty-state">
            <div className="empty-icon">
              <Lightbulb size={24} />
            </div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>What helps you study?</div>
            <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>
              Save a reminder you’d like to see again.
            </div>
          </div>
        </div>
      ) : (
        <div className="surface-flush">
          {tips.map((tip, idx) => (
            <React.Fragment key={tip.id}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14, padding: 18 }}>
                <Lightbulb size={15} color="var(--study-accent)" style={{ marginTop: 2 }} />
                <div style={{ flex: 1, fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                  {tip.text}
                </div>
                <button type="button" className="btn-plain" onClick={() => openEdit(tip)}>
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="btn-plain"
                  style={{ color: "var(--study-danger)" }}
                  onClick={() => deleteTip(tip.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              {idx < tips.length - 1 && <div className="divider" />}
            </React.Fragment>
          ))}
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div
            className="modal-card"
            style={{ width: 390, padding: 22, gap: 14, background: "var(--study-surface)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0, fontSize: 19, fontWeight: 600 }}>
              {editing.text ? "Edit tip" : "New tip"}
            </h3>
            <textarea
              className="textarea-box"
              rows={4}
              autoFocus
              placeholder="A reminder for yourself…"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!draftText.trim()}
                onClick={saveTip}
              >
                Save tip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
