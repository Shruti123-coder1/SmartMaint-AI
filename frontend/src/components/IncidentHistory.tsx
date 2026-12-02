import { useEffect, useMemo, useState } from "react";
import type { Alert, AlertEvent } from "../types";
import {
  DEFAULT_HISTORY_FILTERS,
  MAX_INCIDENTS_PER_MACHINE,
  useHistoryMachines,
  useMachineIncidents,
  type HistoryFilters,
  type HistoryRange,
} from "../hooks/useIncidentHistory";
import { fmtDuration, fmtIst, fmtIstDateTime, fmtIstSec, fmtScore, istDayKey, istDayLabel } from "../lib/format";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "./Feedback";
import StatusBadge from "./StatusBadge";

interface IncidentHistoryProps {
  /** Called by the "Live Monitor" button of a machine. */
  onOpenLive?: (machineId: string) => void;
}

const BORDER = "#e2e8f0";

const SEVERITY_COLOR: Record<string, string> = { critical: "#ef4444", warning: "#f59e0b", info: "#0ea5e9" };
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

const startOf = (alert: Alert): string => alert.startedAt ?? alert.timestamp;

/** How the incident ended, as people say it. */
function endingOf(alert: Alert): { label: string; color: string; bg: string } {
  if (alert.closeReason === "recovered") return { label: "Auto-recovered", color: "#15803d", bg: "rgba(34,197,94,0.12)" };
  if (alert.closeReason === "manual") {
    const name = shortName(alert.resolvedBy);
    return { label: name ? `Closed by ${name}` : "Closed", color: "#475569", bg: "rgba(100,116,139,0.12)" };
  }
  return { label: "Closed", color: "#475569", bg: "rgba(100,116,139,0.12)" };
}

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
    case "acknowledged": return by ? `${by} is checking` : "Someone is checking";
    case "recovered": return closedLate ? "Closed automatically (machine was Normal)" : "Back to Normal (automatic)";
    case "resolved": return by ? `Closed by ${by}` : "Closed";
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

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white rounded-xl border p-4 shadow-sm" style={{ borderColor: BORDER }}>
      <div className="text-xl font-bold text-slate-800 leading-tight">{value}</div>
      <div className="text-xs text-slate-500 mt-0.5">{label}</div>
    </div>
  );
}

/** What happened in one incident, step by step. Shown under the incident when it is opened. */
function IncidentDetails({ alert }: { alert: Alert }) {
  const end = endOf(alert);
  const events = timelineOf(alert);
  const rows: [string, string][] = [
    ["Started", fmtIstDateTime(startOf(alert))],
    ["Ended", end ? fmtIstDateTime(end) : endUnknown(alert) ? "not recorded" : "-"],
    ["Duration", fmtDuration(alert.durationSeconds)],
    ["Peak score", alert.peakScore !== null && alert.peakScore !== undefined ? fmtScore(alert.peakScore) : "-"],
    ["Abnormal readings", alert.readingCount !== null && alert.readingCount !== undefined ? String(alert.readingCount) : "-"],
    ["Alert ID", alert.id],
  ];
  return (
    <div className="px-5 py-4 border-b grid grid-cols-1 md:grid-cols-2 gap-5" style={{ background: "#f8fafc", borderColor: BORDER }} data-testid="incident-detail">
      <div className="space-y-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-slate-400 text-[11px]">{k}</dt>
              <dd className="text-slate-800 font-medium break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {alert.description && <p className="text-xs leading-relaxed text-slate-500">{alert.description}</p>}
      </div>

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
    </div>
  );
}

/**
 * The History, like a call log: the machines on the left (newest incident first),
 * and on the right the WHOLE story of the machine you tapped, from the newest incident down to the first one.
 */
export default function IncidentHistory({ onOpenLive }: IncidentHistoryProps) {
  const [filters, setFilters] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openIncidentId, setOpenIncidentId] = useState<string | null>(null);

  const machinesRes = useHistoryMachines(filters);
  const machineList = machinesRes.data ?? [];

  const query = search.trim().toLowerCase();
  const visible = machineList.filter(
    (m) => !query || m.machineId.toLowerCase().includes(query) || m.machineName.toLowerCase().includes(query),
  );

  // The tapped machine; when nothing is tapped (or it has no History in this period) the newest machine is shown.
  const activeId =
    selectedId && machineList.some((m) => m.machineId === selectedId)
      ? selectedId
      : visible[0]?.machineId ?? machineList[0]?.machineId ?? null;
  const active = machineList.find((m) => m.machineId === activeId) ?? null;

  const incidentsRes = useMachineIncidents(activeId, filters);
  const incidents = incidentsRes.data ?? [];

  useEffect(() => {
    setOpenIncidentId(null);
  }, [activeId]);

  // Numbers of this machine, from the incidents that are shown.
  const stats = useMemo(() => {
    const durations = incidents
      .map((a) => a.durationSeconds)
      .filter((d): d is number => typeof d === "number");
    const ends = incidents.map((a) => endOf(a)).filter((e): e is string => typeof e === "string");
    return {
      total: incidents.length,
      critical: incidents.filter((a) => (a.peakSeverity ?? a.severity) === "critical").length,
      avg: durations.length ? durations.reduce((sum, d) => sum + d, 0) / durations.length : null,
      lastEnded: ends.length ? ends.reduce((a, b) => (a > b ? a : b)) : null,
    };
  }, [incidents]);

  // The incidents of the machine grouped by IST day, in the order the backend sent them (newest first).
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Alert[] }[] = [];
    for (const alert of incidents) {
      const key = istDayKey(startOf(alert));
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(alert);
      else out.push({ key, label: istDayLabel(key), items: [alert] });
    }
    return out;
  }, [incidents]);

  const changed = filters.severity !== DEFAULT_HISTORY_FILTERS.severity || filters.range !== DEFAULT_HISTORY_FILTERS.range;

  return (
    <div className="space-y-4" data-testid="incident-history">
      {machinesRes.error && <ErrorBlock message={machinesRes.error} onRetry={machinesRes.refresh} />}
      {incidentsRes.error && <ErrorBlock message={incidentsRes.error} onRetry={incidentsRes.refresh} />}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Pills label="Period" value={filters.range} options={RANGES} onChange={(range) => setFilters({ ...filters, range })} />
        <Pills
          label="Worst level"
          value={filters.severity}
          options={[{ value: "all", label: "All" }, { value: "critical", label: "Critical" }, { value: "warning", label: "Warning" }]}
          onChange={(severity) => setFilters({ ...filters, severity })}
        />
        {changed && (
          <button onClick={() => setFilters(DEFAULT_HISTORY_FILTERS)} className="text-xs font-medium text-cyan-600 px-2 py-1">Clear</button>
        )}
        <div className="ml-auto text-xs text-slate-400 font-mono">Times are in IST</div>
      </div>

      {machinesRes.loading && machineList.length === 0 && <LoadingBlock label="Loading history..." />}
      {!machinesRes.loading && machineList.length === 0 && !machinesRes.error && (
        <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: BORDER }}>
          <EmptyBlock>No incidents in this period.</EmptyBlock>
        </div>
      )}

      {machineList.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 items-start">
          {/* Machines */}
          <aside className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: BORDER }}>
            <div className="p-3 border-b" style={{ borderColor: BORDER }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${machineList.length} machines...`}
                aria-label="Search machines"
                className="w-full text-xs rounded-lg border px-3 py-2 outline-none bg-white"
                style={{ borderColor: BORDER }}
              />
            </div>
            <ul className="max-h-[320px] lg:max-h-[calc(100vh-260px)] overflow-y-auto">
              {visible.map((m) => {
                const isActive = m.machineId === activeId;
                return (
                  <li key={m.machineId}>
                    <button
                      onClick={() => setSelectedId(m.machineId)}
                      className="w-full text-left px-4 py-3 border-b flex items-center gap-3 transition-colors hover:bg-slate-50"
                      style={{ borderColor: "#f1f5f9", background: isActive ? "rgba(8,145,178,0.07)" : undefined }}
                    >
                      <span
                        className="size-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                        style={{ background: m.critical > 0 ? "rgba(239,68,68,0.12)" : "rgba(245,158,11,0.14)", color: m.critical > 0 ? "#b91c1c" : "#b45309" }}
                      >{m.machineId.replace("MCH-", "")}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-slate-800 truncate">{m.machineName}</span>
                        <span className="block text-[10px] text-slate-400 font-mono truncate">last: {fmtIstDateTime(m.lastStartedAt)}</span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="block text-sm font-bold text-slate-700 leading-none">{m.total}</span>
                        <span className="block text-[10px] text-slate-400">{m.total === 1 ? "incident" : "incidents"}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {visible.length === 0 && <li className="px-4 py-6 text-center text-xs text-slate-400">No machine matches your search.</li>}
            </ul>
          </aside>

          {/* The whole story of the selected machine */}
          <section className="space-y-4 min-w-0">
            {active && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-800">{active.machineName}</h2>
                  <div className="text-[11px] font-mono text-slate-400">{active.machineId}</div>
                </div>
                {onOpenLive && (
                  <button
                    onClick={() => onOpenLive(active.machineId)}
                    className="text-[11px] font-medium px-3 py-2 rounded-md"
                    style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
                  >Open Live Monitor →</button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Incidents" value={String(stats.total)} />
              <StatCard label="Reached Critical" value={String(stats.critical)} />
              <StatCard label="Average duration" value={fmtDuration(stats.avg)} />
              <StatCard label="Last incident ended" value={stats.lastEnded ? fmtIstDateTime(stats.lastEnded) : "-"} />
            </div>

            <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: BORDER }}>
              {incidentsRes.loading && incidents.length === 0 && <LoadingBlock label="Loading incidents..." />}
              {!incidentsRes.loading && incidents.length === 0 && <EmptyBlock>No incidents for this machine in this period.</EmptyBlock>}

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
                      const isOpen = a.id === openIncidentId;
                      return (
                        <li key={a.id}>
                          <button
                            onClick={() => setOpenIncidentId(isOpen ? null : a.id)}
                            aria-expanded={isOpen}
                            className="w-full text-left px-4 py-3 border-b flex flex-wrap items-center gap-x-4 gap-y-1.5 transition-colors hover:bg-slate-50"
                            style={{ borderColor: "#f1f5f9", background: isOpen ? "rgba(8,145,178,0.06)" : undefined }}
                          >
                            <span className="size-2 rounded-full shrink-0" style={{ background: SEVERITY_COLOR[peak] ?? "#94a3b8" }} />
                            <span className="font-mono text-xs text-slate-700 w-[118px] shrink-0">
                              {fmtIst(startOf(a))} → {end ? (sameDay ? fmtIst(end) : fmtIstDateTime(end)) : "-"}
                            </span>
                            <span className="min-w-0 flex-1 basis-32 text-xs font-semibold text-slate-800 truncate">{a.failureType}</span>
                            <StatusBadge status={peak} />
                            <span className="text-xs text-slate-600 w-[64px] text-right shrink-0">{fmtDuration(a.durationSeconds)}</span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0" style={{ background: ending.bg, color: ending.color }}>{ending.label}</span>
                            <span className="text-slate-300 text-xs">{isOpen ? "▲" : "▼"}</span>
                          </button>
                          {isOpen && <IncidentDetails alert={a} />}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>

            {incidents.length >= MAX_INCIDENTS_PER_MACHINE && (
              <p className="text-[11px] text-slate-400">Showing the latest {MAX_INCIDENTS_PER_MACHINE} incidents of this machine. Use the Period filter to see older ones.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}