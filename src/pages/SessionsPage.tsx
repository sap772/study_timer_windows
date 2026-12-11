import React, { useMemo, useState } from "react";
import {
  Search,
  Clock,
  Bookmark,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Layers,
  X,
} from "lucide-react";
import { AppSnapshot, StudySession } from "../types";
import {
  FOCUS_BADGES,
  displaySubject,
  formatDuration,
  groupSessionEntries,
  sessionNeedsReview,
  sessionStudied,
} from "../studyLogic";

interface Props {
  snapshot: AppSnapshot;
  subjectFilter: string | null;
  setSubjectFilter: (v: string | null) => void;
  revisitsOnly: boolean;
  setRevisitsOnly: (v: boolean) => void;
  onOpenCheckIn: (session: StudySession) => void;
  onPrepareRepeat: (session: StudySession) => void;
  onOpenCombine: () => void;
  onSeparateGroup: (groupId: string) => void;
}

const PAGE_SIZE = 5;

export const SessionsPage: React.FC<Props> = ({
  snapshot,
  subjectFilter,
  setSubjectFilter,
  revisitsOnly,
  setRevisitsOnly,
  onOpenCheckIn,
  onPrepareRepeat,
  onOpenCombine,
  onSeparateGroup,
}) => {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.sessions.filter((s) => {
      if (!s.finishedAt) return false;
      if (revisitsOnly && !sessionNeedsReview(s)) return false;
      if (
        subjectFilter &&
        displaySubject(s).toLowerCase() !== subjectFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = [
          s.subject,
          s.detail ?? "",
          s.sessionNotes ?? "",
          s.nextSessionNote ?? "",
          s.revisitTopic ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.sessions, query, subjectFilter, revisitsOnly]);

  const allEntries = useMemo(() => groupSessionEntries(filtered), [filtered]);
  const pageCount = Math.max(1, Math.ceil(allEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = allEntries.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div className="page-header">
        <span className="eyebrow">Sessions</span>
        <div className="page-header-row">
          <h1 className="page-title">
            {revisitsOnly ? "Topics to revisit" : "Your study history."}
          </h1>
          <button type="button" className="btn-accent" onClick={onOpenCombine}>
            <Layers size={13} /> Combine sessions
          </button>
        </div>
        <p className="page-subtitle">
          Browse five entries per page, search across all notes, or click any session to edit its
          check-in.
        </p>
      </div>

      {/* Search & Filter Chips */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 220 }}>
          <Search
            size={14}
            color="var(--study-secondary)"
            style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }}
          />
          <input
            className="input-box"
            style={{ paddingLeft: 32 }}
            placeholder="Search subjects, notes, or topics to revisit…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>

        <button
          type="button"
          className={`pill-btn ${revisitsOnly ? "active" : ""}`}
          onClick={() => {
            setRevisitsOnly(!revisitsOnly);
            setPage(0);
          }}
        >
          <Bookmark size={11} style={{ marginRight: 4 }} /> To revisit
        </button>

        {subjectFilter && (
          <button
            type="button"
            className="pill-btn active"
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
            onClick={() => {
              setSubjectFilter(null);
              setPage(0);
            }}
          >
            {subjectFilter} <X size={11} />
          </button>
        )}
      </div>

      {/* Entries List */}
      <div className="surface-flush">
        {visible.length === 0 ? (
          <div className="empty-state">
            <div style={{ fontSize: 15, fontWeight: 600 }}>No matching sessions</div>
            <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>
              Try clearing a filter or finish a study session to see it here.
            </div>
          </div>
        ) : (
          visible.map((entry, idx) => (
            <React.Fragment key={entry.id}>
              {entry.isCombined ? (
                <div style={{ padding: "14px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>
                        {entry.subject} · {entry.sessions.length} combined sessions
                      </span>
                      <span style={{ marginLeft: 8, fontSize: 12, color: "var(--study-accent)" }} className="tabular">
                        {formatDuration(entry.seconds)}
                      </span>
                    </div>
                    {entry.latest.groupId && (
                      <button
                        type="button"
                        className="btn-plain"
                        style={{ fontSize: 11 }}
                        onClick={() => entry.latest.groupId && onSeparateGroup(entry.latest.groupId)}
                      >
                        Separate
                      </button>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingLeft: 12, borderLeft: "2px solid var(--study-line)" }}>
                    {entry.sessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="session-row"
                        style={{ padding: "8px 10px", borderRadius: 8 }}
                        onClick={() => onOpenCheckIn(s)}
                      >
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 12, fontWeight: 500 }}>{displaySubject(s)}</div>
                          <div style={{ fontSize: 10, color: "var(--study-secondary)" }}>
                            {new Date(s.startedAt).toLocaleString()}
                          </div>
                        </div>
                        <span className="tabular" style={{ fontSize: 12 }}>
                          {formatDuration(sessionStudied(s))}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", alignItems: "center" }}>
                  <button
                    type="button"
                    className="session-row"
                    onClick={() => onOpenCheckIn(entry.latest)}
                  >
                    <div className="session-icon">
                      <Clock size={15} />
                    </div>
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
                      <div style={{ fontWeight: 500, fontSize: 13 }}>{entry.subject}</div>
                      {entry.latest.detail && (
                        <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
                          {entry.latest.detail}
                        </div>
                      )}
                      {entry.latest.sessionNotes && (
                        <div style={{ fontSize: 11, color: "var(--study-secondary)" }}>
                          {entry.latest.sessionNotes}
                        </div>
                      )}
                      {entry.latest.revisitTopic && (
                        <div style={{ fontSize: 11, color: "var(--study-accent)" }}>
                          Revisit: {entry.latest.revisitTopic}
                        </div>
                      )}
                      <div style={{ fontSize: 10, color: "var(--study-tertiary)" }}>
                        {new Date(entry.latest.startedAt).toLocaleString()}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      {sessionNeedsReview(entry.latest) && (
                        <Bookmark size={12} color="var(--study-accent)" />
                      )}
                      {entry.latest.focusLevel && (
                        <span className="badge accent">
                          {FOCUS_BADGES[entry.latest.focusLevel]}
                        </span>
                      )}
                      {entry.latest.rating && (
                        <span className="badge">{entry.latest.rating}</span>
                      )}
                      <span className="tabular" style={{ fontSize: 12, fontWeight: 500, minWidth: 50, textAlign: "right" }}>
                        {formatDuration(entry.seconds)}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="btn-accent"
                    style={{ marginRight: 14 }}
                    title={`Study ${entry.subject} again`}
                    onClick={() => onPrepareRepeat(entry.latest)}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              )}
              {idx < visible.length - 1 && <div className="divider" />}
            </React.Fragment>
          ))
        )}
      </div>

      {/* Pagination */}
      {pageCount > 1 && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 34 }}
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            <ChevronLeft size={14} /> Newer
          </button>
          <span style={{ fontSize: 11, color: "var(--study-secondary)" }}>
            Page {safePage + 1} of {pageCount} ({allEntries.length} entries)
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 34 }}
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          >
            Older <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
};
