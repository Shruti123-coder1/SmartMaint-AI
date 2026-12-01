import { Fragment, useEffect, useMemo, useState } from "react";
import type { Alert, Role, Screen } from "../types";
import { useData } from "../context/DataContext";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import StatusBadge from "../components/StatusBadge";
import { useConditions } from "../hooks/useConditions";
import { fmtDuration, fmtIstDateTime, fmtIstSec, fmtScore, secondsSince } from "../lib/format";

interface AlertsProps {
  role: Role;
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

type Level = "all" | "critical" | "warning";
type MachineFilter = "all" | "faulty" | "recovered";

const BORDER = "#e2e8f0";

/** The current time, refreshed every `ms`, so "running for 12 min" keeps counting. */
function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

const startOf = (alert: Alert): string => alert.startedAt ?? alert.timestamp;

export default function Alerts({ role, selectedMachineId, onSelectMachine, onNavigate }: AlertsProps) {
  const { alerts: data, machines } = useData();
  const attention = useConditions(); // open maintenance jobs per machine
  const now = useNow(30_000);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<Level>("all");
  const [machineFilter, setMachineFilter] = useState<MachineFilter>("all");

  /** What the machine's sensors say right now: still faulty, or recovered. */
  const isFaulty = (a: Alert): boolean => {
    const status = machines.items.find((m) => m.id === a.machineId)?.status;
    return status === "warning" || status === "critical";
  };
  const hasJob = (a: Alert): boolean => (attention.get(a.machineId)?.jobs ?? 0) > 0;

  // Active = not resolved yet. Machines that are still faulty first, then critical, then the newest.
  const active = useMemo(
    () =>
      data.items
        .filter((a) => a.status !== "resolved")
        .sort((a, b) => {
          const byFaulty = Number(isFaulty(b)) - Number(isFaulty(a));
          if (byFaulty !== 0) return byFaulty;
          const bySeverity = Number(b.severity === "critical") - Number(a.severity === "critical");
          return bySeverity !== 0 ? bySeverity : startOf(b).localeCompare(startOf(a));
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.items, machines.items],
  );

  const filtered = active.filter(
    (a) =>
      (levelFilter === "all" || (a.peakSeverity ?? a.severity) === levelFilter) &&
      (machineFilter === "all" || (machineFilter === "faulty" ? isFaulty(a) : !isFaulty(a))),
  );

  const acknowledge = (id: string) => void data.updateStatus(id, "acknowledged");
  const resolve = (id: string) => void data.updateStatus(id, "resolved");
  const openLive = (machineId: string) => { onSelectMachine(machineId); onNavigate("livemonitor"); };

  const faultyCount = active.filter(isFaulty).length;
  const counts = {
    active: active.length,
    faulty: faultyCount,
    recovered: active.length - faultyCount,
  };

  /** The ONE thing to do for this row. */
  const primaryAction = (a: Alert, big = false) => {
    const size = big ? "min-h-10 px-4" : "px-3 py-1.5";
    const base = `text-xs font-semibold rounded-md text-white transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap ${size}`;
    if (isFaulty(a)) {
      return (
        <button
          onClick={(e) => { e.stopPropagation(); openLive(a.machineId); }}
          className={base}
          style={{ background: "#0891b2" }}
          title="The machine still has a problem. Open the live view."
        >Check machine</button>
      );
    }
    if (role === "admin" && hasJob(a)) {
      return (
        <button
          onClick={(e) => { e.stopPropagation(); onNavigate("maintenance"); }}
          className={base}
          style={{ background: "#8b5cf6" }}
          title="The machine is normal. Finish the maintenance job (Job done) and this alert closes."
        >Open job</button>
      );
    }
    return (
      <button
        disabled={data.busyId === a.id}
        onClick={(e) => { e.stopPropagation(); resolve(a.id); }}
        className={base}
        style={{ background: "#22c55e" }}
        title="The machine is normal. Close this alert."
      >Close alert</button>
    );
  };

  const liveButton = (a: Alert, big = false) => (
    <button
      onClick={(e) => { e.stopPropagation(); openLive(a.machineId); }}
      className={`text-[11px] font-medium rounded-md ${big ? "min-h-10 px-3" : "px-2 py-1.5"}`}
      style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
    >Live →</button>
  );

  /** Worst level reached in this incident. It never changes. */
  const worstCell = (a: Alert) => <StatusBadge status={a.peakSeverity ?? a.severity} />;

  /** What the sensors say right now. */
  const nowCell = (a: Alert) => {
    const status = machines.items.find((m) => m.id === a.machineId)?.status;
    return status ? <StatusBadge status={status} /> : <span className="text-xs text-slate-400">-</span>;
  };

  const scoreText = (a: Alert) => (a.lastScore !== null && a.lastScore !== undefined ? fmtScore(a.lastScore) : "-");
  const runningFor = (a: Alert) => fmtDuration(secondsSince(startOf(a), now));

  const pills = <T extends string>(label: string, value: T, options: { value: T; label: string }[], set: (v: T) => void) => (
    <div className="flex items-center gap-1 bg-white rounded-lg border p-0.5" style={{ borderColor: BORDER }}>
      <span className="text-xs text-slate-400 px-2">{label}</span>
      {options.map((o) => (
        <button key={o.value} onClick={() => set(o.value)}
          className="px-2.5 py-1 rounded-md text-xs font-medium transition-all"
          style={{ background: value === o.value ? "#0891b2" : "transparent", color: value === o.value ? "white" : "#64748b" }}>
          {o.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-4">

        {data.error && <ErrorBlock message={data.error} onRetry={data.refresh} />}
        {data.actionError && <ErrorBlock message={data.actionError} />}

        {/* Summary cards */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Active incidents", value: counts.active,    color: "#64748b" },
            { label: "Machine faulty now", value: counts.faulty,  color: "#ef4444" },
            { label: "Machine recovered", value: counts.recovered, color: "#22c55e" },
          ].map((c) => (
            <div key={c.label} className="bg-white rounded-xl border p-4 flex items-center gap-3 shadow-sm" style={{ borderColor: BORDER }}>
              <div className="text-2xl font-bold" style={{ color: c.color }}>{c.value}</div>
              <div className="text-xs text-slate-500">{c.label}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          {pills<MachineFilter>("Machine", machineFilter, [
            { value: "all", label: "All" },
            { value: "faulty", label: "Faulty now" },
            { value: "recovered", label: "Recovered" },
          ], setMachineFilter)}
          {pills<Level>("Worst level", levelFilter, [
            { value: "all", label: "All" },
            { value: "critical", label: "Critical" },
            { value: "warning", label: "Warning" },
          ], setLevelFilter)}
          <div className="ml-auto text-xs text-slate-400 font-mono">{filtered.length} shown · times in IST</div>
        </div>

        {/* Active incidents */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: BORDER }}>
          <div className="hidden md:block overflow-x-auto"><table className="min-w-[900px] w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Machine", "Worst level", "Machine now", "Failure type", "Since (IST)", "Running for", "Action"].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => {
                const expanded = expandedId === a.id;
                const highlighted = a.machineId === selectedMachineId;
                return (
                  <Fragment key={a.id}>
                    <tr
                      className="border-b cursor-pointer transition-colors"
                      style={{ borderColor: "#f1f5f9", background: highlighted ? "rgba(8,145,178,0.04)" : expanded ? "#f8fafc" : "white" }}
                      onClick={() => setExpandedId(expanded ? null : a.id)}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-xs font-semibold text-slate-800">{a.machineName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{a.machineId}</div>
                      </td>
                      <td className="px-4 py-3">{worstCell(a)}</td>
                      <td className="px-4 py-3">{nowCell(a)}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{a.failureType}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{fmtIstDateTime(startOf(a))}</td>
                      <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">{runningFor(a)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {primaryAction(a)}
                          {liveButton(a)}
                          <span className="text-slate-300">{expanded ? "▲" : "▼"}</span>
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                        <td colSpan={7} className="px-5 py-3">
                          <div className="flex items-start gap-3">
                            <div className="size-1.5 rounded-full mt-1.5 shrink-0" style={{ background: (a.peakSeverity ?? a.severity) === "critical" ? "#ef4444" : "#f59e0b" }} />
                            <div>
                              <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">{a.description}</p>
                              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                                <span>Alert ID: <span className="font-mono text-slate-600">{a.id}</span></span>
                                <span>Score now: <span className="font-mono text-slate-600">{scoreText(a)}</span></span>
                                <span>Peak score: <span className="font-mono text-slate-600">{a.peakScore !== null && a.peakScore !== undefined ? fmtScore(a.peakScore) : "-"}</span></span>
                                <span>Abnormal readings: <span className="font-mono text-slate-600">{a.readingCount ?? "-"}</span></span>
                                <span>Last reading: <span className="font-mono text-slate-600">{fmtIstSec(a.lastSeenAt)}</span></span>
                                {a.acknowledgedAt && <span>Checking since: <span className="font-mono text-slate-600">{fmtIstDateTime(a.acknowledgedAt)}</span></span>}
                                {a.status === "open" && (
                                  <button
                                    disabled={data.busyId === a.id}
                                    onClick={(e) => { e.stopPropagation(); acknowledge(a.id); }}
                                    className="font-medium text-cyan-600 hover:underline"
                                  >Mark as "I'm checking"</button>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table></div>

          <div className="md:hidden divide-y divide-slate-100">
            {filtered.map((a) => (
              <article key={a.id} className="p-4 space-y-3" style={{ background: a.machineId === selectedMachineId ? "rgba(8,145,178,0.04)" : "white" }}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-800">{a.machineName}</div>
                    <div className="font-mono text-[11px] text-slate-400">{a.machineId} · {a.failureType} · {runningFor(a)}</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                    worst {worstCell(a)} now {nowCell(a)}
                  </div>
                </div>
                <div className="flex gap-2">{primaryAction(a, true)}{liveButton(a, true)}</div>
              </article>
            ))}
          </div>

          {data.loading && data.items.length === 0 && <LoadingBlock label="Loading alerts..." />}
          {!data.loading && filtered.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-400">
              {active.length === 0 ? "No active incidents. Every machine is running normally." : "No active incidents match the filters."}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}