import { useState } from "react";
import type { Alert, Role, Screen } from "../types";
import { ALERTS } from "../data/mockData";
import StatusBadge from "../components/StatusBadge";

interface AlertsProps {
  role: Role;
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

export default function Alerts({ role, selectedMachineId, onSelectMachine, onNavigate }: AlertsProps) {
  const [alerts, setAlerts] = useState<Alert[]>(ALERTS);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<"all" | "critical" | "warning" | "info">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "acknowledged" | "resolved">("all");

  const filtered = alerts.filter(a =>
    (severityFilter === "all" || a.severity === severityFilter) &&
    (statusFilter === "all" || a.status === statusFilter)
  );

  const acknowledge = (id: string) => setAlerts(prev => prev.map(a => a.id === id ? { ...a, status: "acknowledged" } : a));
  const resolve = (id: string) => setAlerts(prev => prev.map(a => a.id === id ? { ...a, status: "resolved" } : a));

  const counts = {
    open: alerts.filter(a => a.status === "open").length,
    critical: alerts.filter(a => a.severity === "critical").length,
    acknowledged: alerts.filter(a => a.status === "acknowledged").length,
    resolved: alerts.filter(a => a.status === "resolved").length,
  };

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-4">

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
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Timestamp", "Machine", "Severity", "Failure Type", "Status", "Actions"].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const expanded = expandedId === a.id;
                const highlighted = a.machineId === selectedMachineId;
                return (
                  <>
                    <tr
                      key={a.id}
                      className="border-b cursor-pointer transition-colors"
                      style={{
                        borderColor: "#f1f5f9",
                        background: highlighted ? "rgba(8,145,178,0.04)" : expanded ? "#f8fafc" : "white",
                      }}
                      onClick={() => setExpandedId(expanded ? null : a.id)}
                    >
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{a.timestamp}</td>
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
                              onClick={e => { e.stopPropagation(); acknowledge(a.id); }}
                              className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                              style={{ color: "#f59e0b", background: "rgba(245,158,11,0.08)" }}
                            >Ack</button>
                          )}
                          {role === "admin" && a.status !== "resolved" && (
                            <button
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
                      <tr key={`${a.id}-exp`} style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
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
                  </>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && <div className="py-10 text-center text-sm text-slate-400">No alerts match the current filters.</div>}
        </div>

      </div>
    </div>
  );
}
