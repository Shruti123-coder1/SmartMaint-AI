import { Fragment, useState } from "react";
import type { Role, Screen } from "../types";
import { useData } from "../context/DataContext";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { fmtDateTime } from "../lib/format";
import StatusBadge from "../components/StatusBadge";

interface AlertsProps {
  role: Role;
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

export default function Alerts({ role, selectedMachineId, onSelectMachine, onNavigate }: AlertsProps) {
  const { alerts: data } = useData();
  const alerts = data.items;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<"all" | "critical" | "warning" | "info">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "acknowledged" | "resolved">("all");

  const filtered = alerts.filter(a =>
    (severityFilter === "all" || a.severity === severityFilter) &&
    (statusFilter === "all" || a.status === statusFilter)
  );

  const acknowledge = (id: string) => void data.updateStatus(id, "acknowledged");
  const resolve = (id: string) => void data.updateStatus(id, "resolved");

  const counts = {
    open: alerts.filter(a => a.status === "open").length,
    critical: alerts.filter(a => a.severity === "critical").length,
    acknowledged: alerts.filter(a => a.status === "acknowledged").length,
    resolved: alerts.filter(a => a.status === "resolved").length,
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-4">

        {data.error && <ErrorBlock message={data.error} onRetry={data.refresh} />}
        {data.actionError && <ErrorBlock message={data.actionError} />}

        {/* Summary cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Open Alerts",    value: counts.open,         color: "#ef4444", bg: "rgba(239,68,68,0.08)" },
            { label: "Critical",       value: counts.critical,     color: "#ef4444", bg: "rgba(239,68,68,0.06)" },
            { label: "Acknowledged",   value: counts.acknowledged, color: "#f59e0b", bg: "rgba(245,158,11,0.08)" },
            { label: "Resolved",       value: counts.resolved,     color: "#22c55e", bg: "rgba(34,197,94,0.08)" },
          ].map(c => (
            <div key={c.label} className="bg-white rounded-xl border p-4 flex items-center gap-3 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
              <div className="text-2xl font-bold" style={{ color: c.color }}>{c.value}</div>
              <div className="text-xs text-slate-500">{c.label}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 bg-white rounded-lg border p-0.5" style={{ borderColor: "#e2e8f0" }}>
            <span className="text-xs text-slate-400 px-2">Severity:</span>
            {(["all", "critical", "warning", "info"] as const).map(f => (
              <button key={f} onClick={() => setSeverityFilter(f)}
                className="px-2.5 py-1 rounded-md text-xs font-medium transition-all"
                style={{ background: severityFilter === f ? "#0891b2" : "transparent", color: severityFilter === f ? "white" : "#64748b" }}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 bg-white rounded-lg border p-0.5" style={{ borderColor: "#e2e8f0" }}>
            <span className="text-xs text-slate-400 px-2">Status:</span>
            {(["all", "open", "acknowledged", "resolved"] as const).map(f => (
              <button key={f} onClick={() => setStatusFilter(f)}
                className="px-2.5 py-1 rounded-md text-xs font-medium transition-all"
                style={{ background: statusFilter === f ? "#0891b2" : "transparent", color: statusFilter === f ? "white" : "#64748b" }}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          <div className="ml-auto text-xs text-slate-400 font-mono">{filtered.length} alerts</div>
        </div>

        {/* Alerts table */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="hidden md:block overflow-x-auto"><table className="min-w-[780px] w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Timestamp (UTC)", "Machine", "Severity", "Failure Type", "Status", "Actions"].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const expanded = expandedId === a.id;
                const highlighted = a.machineId === selectedMachineId;
                return (
                  <Fragment key={a.id}>
                    <tr
                      className="border-b cursor-pointer transition-colors"
                      style={{
                        borderColor: "#f1f5f9",
                        background: highlighted ? "rgba(8,145,178,0.04)" : expanded ? "#f8fafc" : "white",
                      }}
                      onClick={() => setExpandedId(expanded ? null : a.id)}
                    >
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{fmtDateTime(a.timestamp)}</td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-semibold text-slate-800">{a.machineName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{a.machineId}</div>
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={a.severity} /></td>
                      <td className="px-4 py-3 text-xs text-slate-700">{a.failureType}</td>
                      <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={e => { e.stopPropagation(); onSelectMachine(a.machineId); onNavigate("livemonitor"); }}
                            className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                            style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
                          >Live →</button>
                          {role === "admin" && a.status === "open" && (
                            <button
                              disabled={data.busyId === a.id}
                              onClick={e => { e.stopPropagation(); acknowledge(a.id); }}
                              className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                              style={{ color: "#f59e0b", background: "rgba(245,158,11,0.08)" }}
                            >Ack</button>
                          )}
                          {role === "admin" && a.status !== "resolved" && (
                            <button
                              disabled={data.busyId === a.id}
                              onClick={e => { e.stopPropagation(); resolve(a.id); }}
                              className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                              style={{ color: "#22c55e", background: "rgba(34,197,94,0.08)" }}
                            >Resolve</button>
                          )}
                          <span className="text-slate-300">{expanded ? "▲" : "▼"}</span>
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                        <td colSpan={6} className="px-5 py-3">
                          <div className="flex items-start gap-3">
                            <div className="size-1.5 rounded-full mt-1.5 shrink-0" style={{ background: a.severity === "critical" ? "#ef4444" : "#f59e0b" }} />
                            <div>
                              <div className="text-xs font-semibold text-slate-700 mb-1">Event Description</div>
                              <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">{a.description}</p>
                              <div className="mt-2 flex gap-4 text-[11px] text-slate-400">
                                <span>Alert ID: <span className="font-mono text-slate-600">{a.id}</span></span>
                                <span>Machine: <span className="font-mono text-slate-600">{a.machineId}</span></span>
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
            {filtered.map(a => <article key={a.id} className="p-4 space-y-3" style={{ background: a.machineId === selectedMachineId ? "rgba(8,145,178,0.04)" : "white" }}>
              <div className="flex items-start justify-between gap-3"><div><div className="text-sm font-semibold text-slate-800">{a.machineName}</div><div className="font-mono text-[11px] text-slate-400">{a.machineId} · {fmtDateTime(a.timestamp)}</div></div><StatusBadge status={a.severity} /></div>
              <div className="text-xs text-slate-600">{a.failureType}</div><div className="flex items-center justify-between gap-2"><StatusBadge status={a.status} /><div className="flex gap-2"><button onClick={() => { onSelectMachine(a.machineId); onNavigate("livemonitor"); }} className="min-h-10 px-3 rounded-md text-xs font-medium" style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}>Live →</button>{role === "admin" && a.status === "open" && <button onClick={() => acknowledge(a.id)} className="min-h-10 px-3 rounded-md text-xs font-medium" style={{ color: "#f59e0b", background: "rgba(245,158,11,0.08)" }}>Ack</button>}</div></div>
              {expandedId === a.id && <p className="text-xs leading-relaxed text-slate-600">{a.description}</p>}<button onClick={() => setExpandedId(expandedId === a.id ? null : a.id)} className="text-xs font-medium text-cyan-600">{expandedId === a.id ? "Hide details" : "Show details"}</button>
            </article>)}
          </div>
          {data.loading && alerts.length === 0 && <LoadingBlock label="Loading alerts..." />}
          {!data.loading && filtered.length === 0 && <div className="py-10 text-center text-sm text-slate-400">No alerts match the current filters.</div>}
        </div>

      </div>
    </div>
  );
}
