import { useMemo, useState } from "react";
import type { Alert, AlertEvent, AlertSeverity } from "../types";
import { useData } from "../context/DataContext";
import { DEFAULT_HISTORY_FILTERS, useIncidentHistory, type HistoryFilters, type HistoryRange } from "../hooks/useIncidentHistory";
import { fmtDuration, fmtIst, fmtIstDateTime, fmtIstSec, fmtScore, istDayKey, istDayLabel } from "../lib/format";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "./Feedback";
import StatusBadge from "./StatusBadge";

interface IncidentHistoryProps {
  /** A fixed machine (the History tab of the Live Monitor). Leave it out to show the machine filter. */
  machineId?: string;
  /** Called by the "Live" button of an incident. */
  onOpenLive?: (machineId: string) => void;
}

const BORDER = "#e2e8f0";

const SEVERITY_COLOR: Record<AlertSeverity, string> = { critical: "#ef4444", warning: "#f59e0b", info: "#0ea5e9" };
const SEVERITY_NAME: Record<string, string> = { critical: "Critical", warning: "Warning", info: "Info" };

const RANGES: { value: HistoryRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All" },
];

/** "admin@example.com" -> "admin" */
const shortName = (who: string | null | undefined): string => (who ? who.split("@")[0] : "");

const sevName = (severity: string | null | undefined): string => SEVERITY_NAME[severity ?? ""] ?? "Unknown";

/** How the incident ended, as people say it. */
function endingOf(alert: Alert): { label: string; color: string; bg: string } {
  if (alert.closeReason === "recovered") return { label: "Auto-recovered", color: "#15803d", bg: "rgba(34,197,94,0.12)" };
  if (alert.closeReason === "manual") {
    const name = shortName(alert.resolvedBy);
    return { label: name ? `Resolved by ${name}` : "Resolved", color: "#475569", bg: "rgba(100,116,139,0.12)" };
  }
  return { label: "Resolved", color: "#475569", bg: "rgba(100,116,139,0.12)" };
}

const startOf = (alert: Alert): string => alert.startedAt ?? alert.timestamp;

/** An alert from before incident tracking that closed itself: only the time it was noticed is known, not the real end. */
const endUnknown = (alert: Alert): boolean =>
  alert.closeReason === "recovered" && (alert.durationSeconds === null || alert.durationSeconds === undefined);

const endOf = (alert: Alert): string | null => (endUnknown(alert) ? null : alert.endedAt ?? alert.resolvedAt ?? null);

/** The timeline of an incident; alerts from before incident tracking get a start event made from their time. */
function timelineOf(alert: Alert): AlertEvent[] {
  const events = [...(alert.events ?? [])];
  if (!events.some((e) => e.type === "started")) {
    events.unshift({ time: startOf(alert), type: "started", severity: alert.severity });
  }
  if (!alert.events?.length && alert.resolvedAt) {
    events.push({ time: alert.resolvedAt, type: "resolved", by: alert.resolvedBy });
  }
  return events;
}

function eventLabel(event: AlertEvent, closedLate = false): string {
  const by = shortName(event.by);
  switch (event.type) {
    case "started": return `${sevName(event.severity)} detected`;
    case "escalated": return `Escalated to ${sevName(event.severity)}`;
    case "acknowledged": return by ? `Acknowledged by ${by}` : "Acknowledged";
    case "recovered": return closedLate ? "Closed automatically (machine was Normal)" : "Back to Normal (automatic)";
    case "resolved": return by ? `Resolved by ${by}` : "Resolved";
    default: return event.type;
  }
}

const EVENT_COLOR: Record<string, string> = {
  started: "#f59e0b", escalated: "#ef4444", acknowledged: "#0891b2", recovered: "#22c55e", resolved: "#64748b",
};

function Pills<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center gap-1 bg-white rounded-lg border p-0.5 max-w-full overflow-x-auto" style={{ borderColor: BORDER }}>
      <span className="text-xs text-slate-400 px-2 shrink-0">{label}</span>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className="px-2.5 py-1 rounded-md text-xs font-medium transition-all shrink-0"
          style={{ background: value === o.value ? "#0891b2" : "transparent", color: value === o.value ? "white" : "#64748b" }}
        >{o.label}</button>
      ))}
    </div>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-white rounded-xl border p-4 shadow-sm" style={{ borderColor: BORDER }}>
      <div className="text-xl font-bold text-slate-800 leading-tight">{value}</div>
      <div className="text-xs text-slate-500 mt-0.5">{label}</div>
      {hint && <div className="text-[10px] text-slate-400 mt-0.5">{hint}</div>}
    </div>
  );
}

function DetailPanel({ alert, onOpenLive }: { alert: Alert | null; onOpenLive?: (machineId: string) => void }) {
  if (!alert) return null;
  const ending = endingOf(alert);
  const peak = alert.peakSeverity ?? alert.severity;
  const events = timelineOf(alert);
  const end = endOf(alert);
  const rows: [string, string][] = [
    ["Started", fmtIstDateTime(startOf(alert))],
    ["Ended", end ? fmtIstDateTime(end) : endUnknown(alert) ? "not recorded" : "-"],
    ["Duration", fmtDuration(alert.durationSeconds)],
    ["Worst level", sevName(peak)],
    ["Peak score", alert.peakScore !== null && alert.peakScore !== undefined ? fmtScore(alert.peakScore) : "-"],
    ["Abnormal readings", alert.readingCount !== null && alert.readingCount !== undefined ? String(alert.readingCount) : "-"],
  ];
  return (
    <div className="bg-white rounded-xl border shadow-sm p-5 space-y-4" style={{ borderColor: BORDER }} data-testid="incident-detail">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-800">{alert.machineName}</div>
          <div className="text-[11px] font-mono text-slate-400">{alert.machineId} · {alert.id}</div>
        </div>
        <StatusBadge status={peak} />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-600">{alert.failureType}</span>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium" style={{ background: ending.bg, color: ending.color }}>{ending.label}</span>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-slate-400 text-[11px]">{k}</dt>
            <dd className="text-slate-800 font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      <div>
        <div className="text-xs font-semibold text-slate-700 mb-2">Timeline <span className="font-normal text-slate-400">(IST)</span></div>
        <ol className="relative border-l pl-4 space-y-3" style={{ borderColor: BORDER }}>
          {events.map((e, i) => (
            <li key={`${e.type}-${e.time}-${i}`} className="relative text-xs">
              <span className="absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-white" style={{ background: EVENT_COLOR[e.type] ?? "#94a3b8" }} />
              <div className="font-mono text-[11px] text-slate-400">{fmtIstSec(e.time)}</div>
              <div className="text-slate-700">{eventLabel(e, endUnknown(alert))}</div>
            </li>
          ))}
        </ol>
      </div>

      {alert.description && <p className="text-xs leading-relaxed text-slate-500">{alert.description}</p>}

      {onOpenLive && (
        <button
          onClick={() => onOpenLive(alert.machineId)}
          className="text-[11px] font-medium px-2.5 py-1.5 rounded-md"
          style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
        >Open Live Monitor →</button>
      )}
    </div>
  );
}

/** The incident History: filters, summary numbers, a day-by-day list and the timeline of the selected incident. */
export default function IncidentHistory({ machineId, onOpenLive }: IncidentHistoryProps) {
  const { machines } = useData();
  const [filters, setFilters] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const effective: HistoryFilters = { ...filters, machineId: machineId ?? filters.machineId };
  const history = useIncidentHistory(effective);
  const selected = history.items.find((a) => a.id === selectedId) ?? null;

  // The list grouped by IST day, in the order the backend sent it (newest first).
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Alert[] }[] = [];
    for (const alert of history.items) {
      const key = istDayKey(startOf(alert));
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(alert);
      else out.push({ key, label: istDayLabel(key), items: [alert] });
    }
    return out;
  }, [history.items]);

  const summary = history.summary;
  const changed = filters.severity !== "all" || filters.range !== DEFAULT_HISTORY_FILTERS.range || (!machineId && filters.machineId !== null);

  return (
    <div className="space-y-4" data-testid="incident-history">
      {history.error && <ErrorBlock message={history.error} onRetry={history.refresh} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Incidents" value={summary ? String(summary.total) : "-"} hint={summary ? `${summary.critical} critical · ${summary.warning} warning` : undefined} />
        <StatCard label="Average duration" value={fmtDuration(summary?.avgDurationSeconds)} />
        <StatCard label="Longest" value={fmtDuration(summary?.longestDurationSeconds)} />
        <StatCard label="Last incident ended" value={summary?.lastEndedAt ? fmtIstDateTime(summary.lastEndedAt) : "-"} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {!machineId && (
          <select
            aria-label="Machine"
            value={filters.machineId ?? ""}
            onChange={(e) => setFilters({ ...filters, machineId: e.target.value || null })}
            className="text-xs rounded-lg border px-2 py-2 outline-none bg-white font-mono"
            style={{ borderColor: BORDER }}
          >
            <option value="">All machines</option>
            {machines.items.map((m) => <option key={m.id} value={m.id}>{m.id} — {m.name}</option>)}
          </select>
        )}
        <Pills
          label="Severity"
          value={filters.severity}
          options={[{ value: "all", label: "All" }, { value: "critical", label: "Critical" }, { value: "warning", label: "Warning" }]}
          onChange={(severity) => setFilters({ ...filters, severity })}
        />
        <Pills label="Period" value={filters.range} options={RANGES} onChange={(range) => setFilters({ ...filters, range })} />
        {changed && (
          <button onClick={() => setFilters(DEFAULT_HISTORY_FILTERS)} className="text-xs font-medium text-cyan-600 px-2 py-1">Clear</button>
        )}
        <div className="ml-auto text-xs text-slate-400 font-mono">Times are in IST</div>
      </div>

      <div className={`grid grid-cols-1 gap-4 items-start ${selected ? "lg:grid-cols-[1fr_360px]" : ""}`}>
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: BORDER }}>
          {history.loading && history.items.length === 0 && <LoadingBlock label="Loading history..." />}
          {!history.loading && history.items.length === 0 && <EmptyBlock>No incidents in this period.</EmptyBlock>}

          {groups.map((group) => (
            <section key={group.key}>
              <h3 className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 border-b" style={{ background: "#f8fafc", borderColor: BORDER }}>
                {group.label}
              </h3>
              <ul>
                {group.items.map((a) => {
                  const ending = endingOf(a);
                  const peak = a.peakSeverity ?? a.severity;
                  const end = endOf(a);
                  const sameDay = end ? istDayKey(end) === istDayKey(startOf(a)) : true;
                  const active = a.id === selectedId;
                  return (
                    <li key={a.id}>
                      <button
                        onClick={() => setSelectedId(active ? null : a.id)}
                        className="w-full text-left px-4 py-3 border-b flex flex-wrap items-center gap-x-4 gap-y-1.5 transition-colors hover:bg-slate-50"
                        style={{ borderColor: "#f1f5f9", background: active ? "rgba(8,145,178,0.06)" : undefined }}
                      >
                        <span className="size-2 rounded-full shrink-0" style={{ background: SEVERITY_COLOR[peak] }} />
                        <span className="font-mono text-xs text-slate-700 w-[118px] shrink-0">
                          {fmtIst(startOf(a))} → {end ? (sameDay ? fmtIst(end) : fmtIstDateTime(end)) : "-"}
                        </span>
                        <span className="min-w-0 flex-1 basis-32">
                          <span className="block text-xs font-semibold text-slate-800 truncate">{machineId ? a.failureType : a.machineName}</span>
                          <span className="block text-[10px] font-mono text-slate-400 truncate">{machineId ? a.id : `${a.machineId} · ${a.failureType}`}</span>
                        </span>
                        <StatusBadge status={peak} />
                        <span className="text-xs text-slate-600 w-[64px] text-right shrink-0">{fmtDuration(a.durationSeconds)}</span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0" style={{ background: ending.bg, color: ending.color }}>{ending.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {history.hasMore && (
            <div className="p-3 text-center">
              <button
                onClick={() => void history.loadMore()}
                disabled={history.loadingMore}
                className="text-xs font-semibold px-4 py-2 rounded-lg"
                style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)", opacity: history.loadingMore ? 0.6 : 1 }}
              >{history.loadingMore ? "Loading..." : "Load more"}</button>
            </div>
          )}
        </div>

        {selected && (
          <div className="lg:sticky lg:top-4">
            <DetailPanel alert={selected} onOpenLive={onOpenLive} />
          </div>
        )}
      </div>
    </div>
  );
}