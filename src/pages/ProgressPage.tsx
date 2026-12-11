import React, { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Calendar as CalendarIcon,
  BarChart3,
  Sun,
  ArrowUpRight,
  Bookmark,
} from "lucide-react";
import {
  AppSnapshot,
  ProgressPeriod,
  ReportChartStyle,
  StudySession,
  StudySettings,
} from "../types";
import {
  addDays,
  dateFromKey,
  dateKey,
  daysInInterval,
  formatDuration,
  formatReport,
  getDayTypes,
  groupSessionEntries,
  hourlyBuckets,
  noteKey,
  periodInterval,
  qualifiedSessions,
  sessionNeedsReview,
  startOfDay,
  subjectTotals,
  totalInInterval,
  totalOnDay,
} from "../studyLogic";
import { DaySceneControl } from "../components/DaySceneControl";

interface Props {
  snapshot: AppSnapshot;
  period: ProgressPeriod;
  setPeriod: (p: ProgressPeriod) => void;
  date: Date;
  setDate: (d: Date) => void;
  onSaveSettings: (next: StudySettings) => void;
  onOpenCheckIn: (session: StudySession) => void;
  onOpenSessions: (subject?: string, revisitsOnly?: boolean) => void;
}

export const ProgressPage: React.FC<Props> = ({
  snapshot,
  period,
  setPeriod,
  date,
  setDate,
  onSaveSettings,
  onOpenCheckIn,
  onOpenSessions,
}) => {
  const { settings, sessions, engine, notes } = snapshot;
  const now = new Date(snapshot.now);
  const studyDate = engine.studyDay?.key ? dateFromKey(engine.studyDay.key) : now;

  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showTimeMachine, setShowTimeMachine] = useState(false);
  const [breakdownMode, setBreakdownMode] = useState<"subjects" | "dayTypes">("subjects");
  const [calendarMonth, setCalendarMonth] = useState<Date>(
    new Date(date.getFullYear(), date.getMonth(), 1)
  );

  const reportMinutes = settings.reportDisplayMinutes ?? false;
  const chartStyle: ReportChartStyle = settings.reportChartStyle ?? "bars";
  const minDaySeconds = (settings.minimumDayMinutes ?? 10) * 60;

  const qual = useMemo(
    () => qualifiedSessions(sessions, minDaySeconds),
    [sessions, minDaySeconds]
  );

  const interval = useMemo(() => periodInterval(period, date), [period, date]);
  const dayTotal = useMemo(() => totalOnDay(qual, date), [qual, date]);
  const weekRange = useMemo(() => periodInterval("week", date), [date]);
  const weekTotal = useMemo(
    () => totalInInterval(qual, weekRange.start, weekRange.end),
    [qual, weekRange]
  );
  const monthRange = useMemo(() => periodInterval("month", date), [date]);
  const monthTotal = useMemo(
    () => totalInInterval(qual, monthRange.start, monthRange.end),
    [qual, monthRange]
  );

  const buckets = useMemo(() => {
    if (period === "day") {
      return hourlyBuckets(qual, date).map((b, i) => ({
        key: `${dateKey(date)}-${i}`,
        label: i % 4 === 0 ? `${i}:00` : "",
        tooltip: `${i}:00 – ${i + 1}:00`,
        start: b.start,
        seconds: b.seconds,
        isFuture: b.start > now && b.seconds === 0,
      }));
    }
    const todayStart = startOfDay(studyDate);
    return daysInInterval(interval.start, interval.end).map((d) => {
      const future = d > todayStart;
      return {
        key: dateKey(d),
        label:
          period === "week"
            ? d.toLocaleDateString(undefined, { weekday: "short" })
            : String(d.getDate()),
        tooltip: d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }),
        start: d,
        seconds: future ? 0 : totalOnDay(qual, d),
        isFuture: future,
      };
    });
  }, [period, qual, date, interval, studyDate, now]);

  const maxBucket = Math.max(60, ...buckets.map((b) => b.seconds));

  const selectedBucket =
    period !== "day" && selectedDayKey
      ? buckets.find((b) => b.key === selectedDayKey) ?? null
      : null;

  const breakdownRange = selectedBucket
    ? periodInterval("day", selectedBucket.start)
    : interval;

  const chartTotal = selectedBucket
    ? selectedBucket.seconds
    : totalInInterval(qual, interval.start, interval.end);

  const subjects = useMemo(
    () => subjectTotals(qual, breakdownRange.start, breakdownRange.end),
    [qual, breakdownRange]
  );

  const dayTypeBreakdown = useMemo(() => {
    const types = getDayTypes(settings);
    const assign = settings.dayTypeAssignments ?? {};
    const days = daysInInterval(breakdownRange.start, breakdownRange.end).filter(
      (d) => d <= startOfDay(studyDate)
    );
    const totals = new Map<string, { name: string; seconds: number; days: number }>();
    let unlabelledSecs = 0;
    let unlabelledDays = 0;
    for (const d of days) {
      const secs = totalOnDay(qual, d);
      const tid = assign[dateKey(d)];
      const found = tid ? types.find((t) => t.id === tid) : null;
      if (found) {
        const cur = totals.get(found.id) ?? { name: found.name, seconds: 0, days: 0 };
        cur.seconds += secs;
        cur.days += 1;
        totals.set(found.id, cur);
      } else if (secs > 0) {
        unlabelledSecs += secs;
        unlabelledDays += 1;
      }
    }
    const list = Array.from(totals.values()).sort((a, b) => b.seconds - a.seconds);
    if (unlabelledSecs > 0) {
      list.push({ name: "Unlabelled", seconds: unlabelledSecs, days: unlabelledDays });
    }
    return list;
  }, [qual, breakdownRange, settings, studyDate]);

  const periodEntries = useMemo(
    () =>
      groupSessionEntries(
        qual.filter((s) => totalInInterval([s], interval.start, interval.end) > 0)
      ),
    [qual, interval]
  );

  const periodNoteText = notes[noteKey(period, date)] ?? "";

  const shiftPeriod = (dir: number) => {
    setSelectedDayKey(null);
    if (period === "day") setDate(addDays(date, dir));
    else if (period === "week") setDate(addDays(date, dir * 7));
    else setDate(new Date(date.getFullYear(), date.getMonth() + dir, 1));
  };

  const rangeLabel =
    period === "day"
      ? dateKey(date) === dateKey(studyDate)
        ? "Today"
        : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })
      : period === "month"
      ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : `${interval.start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${addDays(
          interval.end,
          -1
        ).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;

  // Calendar grid for sidebar card
  const calStart = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
  const calEnd = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
  const calDays = daysInInterval(calStart, calEnd);
  const leadingBlanks = (calStart.getDay() + 6) % 7;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <div className="page-header">
        <span className="eyebrow">Progress</span>
        <div className="page-header-row">
          <h1 className="page-title">Your time, in perspective.</h1>
          <button
            type="button"
            className="btn-accent"
            onClick={() => setShowTimeMachine((v) => !v)}
          >
            <Clock size={13} /> Time Machine
          </button>
        </div>
        <p className="page-subtitle">
          Choose a day, week, or month. Follow the details that matter to you.
        </p>
      </div>

      {/* Top 3 metric cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 15 }}>
        {[
          { p: "day" as ProgressPeriod, label: "Day", value: dayTotal, icon: <Sun size={14} /> },
          { p: "week" as ProgressPeriod, label: "Week", value: weekTotal, icon: <BarChart3 size={14} /> },
          { p: "month" as ProgressPeriod, label: "Month", value: monthTotal, icon: <CalendarIcon size={14} /> },
        ].map((card) => (
          <button
            key={card.p}
            type="button"
            className="surface"
            style={{
              padding: 20,
              textAlign: "left",
              cursor: "pointer",
              borderColor: period === card.p ? "var(--study-accent)" : "var(--study-line)",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
            onClick={() => {
              setPeriod(card.p);
              setSelectedDayKey(null);
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", width: "100%", color: "var(--study-accent)" }}>
              <span className="eyebrow">{card.label}</span>
              {card.icon}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", width: "100%" }}>
              <span className="tabular" style={{ fontSize: 27, fontWeight: 500 }}>
                {formatReport(card.value, reportMinutes)}
              </span>
              <ArrowUpRight size={12} color="var(--study-accent)" />
            </div>
          </button>
        ))}
      </div>

      {/* Chart + Month Calendar */}
      <div style={{ display: "flex", gap: 18, alignItems: "flex-start" }}>
        <div className="surface" style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>Study time</span>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div className="segmented">
                {(["day", "week", "month"] as ProgressPeriod[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={period === p ? "active" : ""}
                    onClick={() => {
                      setPeriod(p);
                      setSelectedDayKey(null);
                    }}
                  >
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="pill-btn"
                style={{ fontSize: 11, padding: "5px 10px" }}
                onClick={() =>
                  onSaveSettings({
                    ...settings,
                    reportChartStyle: chartStyle === "bars" ? "line" : "bars",
                  })
                }
              >
                {chartStyle === "bars" ? "Bars" : "Line"}
              </button>
              <button
                type="button"
                className="pill-btn"
                style={{ fontSize: 11, padding: "5px 10px" }}
                onClick={() =>
                  onSaveSettings({ ...settings, reportDisplayMinutes: !reportMinutes })
                }
              >
                {reportMinutes ? "Min" : "h & m"}
              </button>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div className="tabular" style={{ fontSize: 29, fontWeight: 500, letterSpacing: -0.8 }}>
                {formatReport(
                  hoveredIdx != null ? buckets[hoveredIdx]?.seconds ?? chartTotal : chartTotal,
                  reportMinutes
                )}
              </div>
              <div style={{ fontSize: 11, color: "var(--study-secondary)", display: "flex", gap: 6, alignItems: "center" }}>
                <span>
                  {hoveredIdx != null
                    ? buckets[hoveredIdx]?.tooltip
                    : selectedBucket
                    ? selectedBucket.tooltip
                    : rangeLabel}
                </span>
                {selectedBucket && (
                  <button
                    type="button"
                    className="btn-accent"
                    style={{ fontSize: 10 }}
                    onClick={() => setSelectedDayKey(null)}
                  >
                    Full {period}
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button type="button" className="btn-plain" onClick={() => shiftPeriod(-1)}>
                <ChevronLeft size={15} />
              </button>
              <span style={{ fontSize: 11, color: "var(--study-secondary)" }}>{rangeLabel}</span>
              <button
                type="button"
                className="btn-plain"
                disabled={interval.start >= periodInterval(period, studyDate).start}
                onClick={() => shiftPeriod(1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          {showTimeMachine && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "6px 0" }}>
              {[-3, -2, -1, 0].map((offset) => {
                const target =
                  period === "day"
                    ? addDays(studyDate, offset)
                    : period === "week"
                    ? addDays(studyDate, offset * 7)
                    : new Date(studyDate.getFullYear(), studyDate.getMonth() + offset, 1);
                const active =
                  dateKey(periodInterval(period, target).start) === dateKey(interval.start);
                return (
                  <button
                    key={offset}
                    type="button"
                    className={`pill-btn ${active ? "active" : ""}`}
                    style={{ fontSize: 11 }}
                    onClick={() => {
                      setDate(target);
                      setSelectedDayKey(null);
                    }}
                  >
                    {offset === 0
                      ? "Current"
                      : target.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </button>
                );
              })}
            </div>
          )}

          {/* SVG Bar / Line Chart */}
          <div style={{ width: "100%", height: 190, paddingTop: 10 }}>
            <svg width="100%" height="100%" viewBox="0 0 600 175" preserveAspectRatio="none">
              {chartStyle === "bars" ? (
                buckets.map((b, i) => {
                  const colW = 600 / Math.max(1, buckets.length);
                  const barW = Math.max(4, colW * 0.56);
                  const x = i * colW + (colW - barW) / 2;
                  const h = b.isFuture ? 0 : (b.seconds / maxBucket) * 135;
                  const y = 148 - h;
                  const isSelected = selectedDayKey === b.key;
                  const isHovered = hoveredIdx === i;
                  return (
                    <g
                      key={b.key}
                      style={{ cursor: period === "day" || b.isFuture ? "default" : "pointer" }}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => {
                        if (period !== "day" && !b.isFuture) {
                          setSelectedDayKey(isSelected ? null : b.key);
                        }
                      }}
                    >
                      <rect x={i * colW} y={0} width={colW} height={150} fill="transparent" />
                      {h > 0 && (
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={Math.max(3, h)}
                          rx={3}
                          fill="var(--study-accent)"
                          opacity={isSelected || isHovered || !selectedDayKey ? 0.88 : 0.32}
                        />
                      )}
                      {b.label && (
                        <text
                          x={i * colW + colW / 2}
                          y={168}
                          textAnchor="middle"
                          fontSize={10}
                          fill="var(--study-secondary)"
                        >
                          {b.label}
                        </text>
                      )}
                    </g>
                  );
                })
              ) : (
                <>
                  <polyline
                    fill="none"
                    stroke="var(--study-accent)"
                    strokeWidth={2.5}
                    points={buckets
                      .filter((b) => !b.isFuture)
                      .map((b, i) => {
                        const colW = 600 / Math.max(1, buckets.length);
                        const x = i * colW + colW / 2;
                        const y = 148 - (b.seconds / maxBucket) * 135;
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />
                  {buckets.map((b, i) => {
                    const colW = 600 / Math.max(1, buckets.length);
                    const x = i * colW + colW / 2;
                    const y = 148 - (b.seconds / maxBucket) * 135;
                    return (
                      <g
                        key={b.key}
                        onMouseEnter={() => setHoveredIdx(i)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onClick={() => {
                          if (period !== "day" && !b.isFuture) {
                            setSelectedDayKey(selectedDayKey === b.key ? null : b.key);
                          }
                        }}
                      >
                        {!b.isFuture && (
                          <circle cx={x} cy={y} r={hoveredIdx === i ? 5 : 3} fill="var(--study-accent)" />
                        )}
                        {b.label && (
                          <text
                            x={x}
                            y={168}
                            textAnchor="middle"
                            fontSize={10}
                            fill="var(--study-secondary)"
                          >
                            {b.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
          </div>

          {dateKey(interval.start) !== dateKey(periodInterval(period, studyDate).start) && (
            <div style={{ textAlign: "right" }}>
              <button
                type="button"
                className="btn-accent"
                onClick={() => {
                  setDate(studyDate);
                  setSelectedDayKey(null);
                }}
              >
                Back to today
              </button>
            </div>
          )}
        </div>

        {/* Month Calendar Card */}
        <div className="surface" style={{ width: 250, minWidth: 250, padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>
              {calendarMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className="btn-plain"
                onClick={() =>
                  setCalendarMonth(
                    new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                  )
                }
              >
                <ChevronLeft size={13} />
              </button>
              <button
                type="button"
                className="btn-plain"
                onClick={() =>
                  setCalendarMonth(
                    new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                  )
                }
              >
                <ChevronRight size={13} />
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, textAlign: "center" }}>
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
              <span key={i} style={{ fontSize: 9, color: "var(--study-tertiary)" }}>
                {d}
              </span>
            ))}
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {calDays.map((d) => {
              const selected = dateKey(d) === dateKey(date);
              const hasStudy = totalOnDay(qual, d) > 0;
              return (
                <button
                  key={dateKey(d)}
                  type="button"
                  onClick={() => {
                    setPeriod("day");
                    setDate(d);
                    setSelectedDayKey(null);
                  }}
                  style={{
                    height: 28,
                    borderRadius: 7,
                    border: "none",
                    background: selected ? "var(--study-button)" : "transparent",
                    color: selected ? "#fff" : "var(--study-text)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 2,
                    cursor: "pointer",
                    fontSize: 10,
                  }}
                >
                  <span>{d.getDate()}</span>
                  <span
                    style={{
                      width: 3,
                      height: 3,
                      borderRadius: 999,
                      background: hasStudy
                        ? selected
                          ? "rgba(255,255,255,0.85)"
                          : "var(--study-accent)"
                        : "transparent",
                    }}
                  />
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <DaySceneControl
              settings={settings}
              date={selectedBucket ? selectedBucket.start : date}
              onSaveSettings={onSaveSettings}
            />
          </div>
        </div>
      </div>

      {/* Period Note */}
      {periodNoteText.trim() && (
        <div className="surface" style={{ padding: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: "var(--study-accent)", marginBottom: 6 }}>
            {period.charAt(0).toUpperCase() + period.slice(1)} note · {rangeLabel}
          </div>
          <div style={{ fontSize: 12, color: "var(--study-secondary)", whiteSpace: "pre-wrap" }}>
            {periodNoteText}
          </div>
        </div>
      )}

      {/* Where your time went: Subjects / Day types */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Where your time went</span>
          <div className="segmented">
            <button
              type="button"
              className={breakdownMode === "subjects" ? "active" : ""}
              onClick={() => setBreakdownMode("subjects")}
            >
              Subjects
            </button>
            <button
              type="button"
              className={breakdownMode === "dayTypes" ? "active" : ""}
              onClick={() => setBreakdownMode("dayTypes")}
            >
              Day types
            </button>
          </div>
        </div>
        <div className="surface" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          {breakdownMode === "subjects" ? (
            subjects.length === 0 ? (
              <span style={{ fontSize: 12, color: "var(--study-secondary)" }}>
                No recorded study time in this period yet.
              </span>
            ) : (
              subjects.slice(0, 8).map((sub) => (
                <button
                  key={sub.subject}
                  type="button"
                  className="btn-plain"
                  style={{ flexDirection: "column", alignItems: "stretch", width: "100%", padding: 0, gap: 6 }}
                  onClick={() => onOpenSessions(sub.subject, false)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                    <span style={{ fontWeight: 500, color: "var(--study-text)" }}>{sub.subject}</span>
                    <span className="tabular">{formatReport(sub.seconds, reportMinutes)}</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.max(2, (sub.seconds / Math.max(1, chartTotal)) * 100)}%`,
                      }}
                    />
                  </div>
                </button>
              ))
            )
          ) : dayTypeBreakdown.length === 0 ? (
            <span style={{ fontSize: 12, color: "var(--study-secondary)" }}>
              No day types recorded for this period.
            </span>
          ) : (
            dayTypeBreakdown.map((dt) => (
              <div key={dt.name} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                  <span style={{ fontWeight: 500 }}>
                    {dt.name}{" "}
                    <span style={{ color: "var(--study-secondary)", fontWeight: 400 }}>
                      · {dt.days} {dt.days === 1 ? "day" : "days"} (avg{" "}
                      {formatReport(dt.seconds / Math.max(1, dt.days), reportMinutes)})
                    </span>
                  </span>
                  <span className="tabular">{formatReport(dt.seconds, reportMinutes)}</span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.max(2, (dt.seconds / Math.max(1, chartTotal)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Period sessions preview */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>
            {period.charAt(0).toUpperCase() + period.slice(1)} sessions
          </span>
          {periodEntries.length > 0 && (
            <button type="button" className="btn-accent" onClick={() => onOpenSessions()}>
              View all {periodEntries.length}
            </button>
          )}
        </div>
        <div className="surface-flush">
          {periodEntries.length === 0 ? (
            <div className="empty-state">
              <div style={{ fontSize: 14, fontWeight: 600 }}>No study time recorded</div>
              <div style={{ fontSize: 12, color: "var(--study-secondary)" }}>
                Choose another date to look back.
              </div>
            </div>
          ) : (
            periodEntries.slice(0, 5).map((entry, idx) => (
              <React.Fragment key={entry.id}>
                <button
                  type="button"
                  className="session-row"
                  onClick={() => onOpenCheckIn(entry.latest)}
                >
                  <div className="session-icon">
                    <Clock size={15} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 500, fontSize: 12 }}>{entry.subject}</div>
                    <div style={{ fontSize: 10, color: "var(--study-secondary)" }}>
                      {new Date(entry.latest.startedAt).toLocaleString()}
                    </div>
                  </div>
                  {sessionNeedsReview(entry.latest) && (
                    <Bookmark size={12} color="var(--study-accent)" />
                  )}
                  <span className="tabular" style={{ fontSize: 12, fontWeight: 500 }}>
                    {formatDuration(entry.seconds)}
                  </span>
                </button>
                {idx < Math.min(4, periodEntries.length - 1) && <div className="divider" />}
              </React.Fragment>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
