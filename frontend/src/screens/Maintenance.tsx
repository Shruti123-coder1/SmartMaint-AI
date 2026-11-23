import type { Screen } from "../types";
import { useData } from "../context/DataContext";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { fmtDate } from "../lib/format";
import StatusBadge from "../components/StatusBadge";

interface MaintenanceProps {
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

export default function Maintenance({ onSelectMachine, onNavigate }: MaintenanceProps) {
  const { maintenance: data } = useData();
  const items = data.items;

  const schedule = (id: string) => void data.updateStatus(id, "scheduled");
  const complete = (id: string) => void data.updateStatus(id, "completed");

  const byRisk = (r: string) => items.filter(m => m.risk === r && m.status !== "completed");
  const completed = items.filter(m => m.status === "completed");

  const RiskSection = ({ risk, label }: { risk: string; label: string }) => {
    const section = byRisk(risk);
    if (section.length === 0) return null;
    const badgeColor = risk === "high" ? "#ef4444" : risk === "medium" ? "#f59e0b" : "#06b6d4";
    const badgeBg = risk === "high" ? "rgba(239,68,68,0.08)" : risk === "medium" ? "rgba(245,158,11,0.08)" : "rgba(6,182,212,0.08)";
    return (
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="size-2 rounded-full" style={{ background: badgeColor }} />
          <h3 className="text-sm font-semibold text-slate-700">{label} Priority</h3>
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: badgeBg, color: badgeColor }}>{section.length}</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
          {section.map(m => (
            <div key={m.id} className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: m.risk === "high" ? "rgba(239,68,68,0.3)" : m.risk === "medium" ? "rgba(245,158,11,0.2)" : "#e2e8f0" }}>
              {/* Card header */}
              <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9", background: risk === "high" ? "rgba(239,68,68,0.03)" : "transparent" }}>
                <div>
                  <div className="font-mono text-xs font-bold text-slate-800">{m.machineId}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{m.machineName}</div>
                </div>
                <StatusBadge status={m.risk} size="md" />
              </div>

              <div className="px-4 py-3 space-y-3">
                {/* Predicted failure */}
                <div>
                  <div className="text-[10px] uppercase tracking-wide font-semibold text-slate-400 mb-1">Predicted Failure</div>
                  <div className="text-xs font-medium text-slate-800">{m.predictedFailure}</div>
                </div>

                {/* Confidence bar */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] uppercase tracking-wide font-semibold text-slate-400">Model Confidence</span>
                    <span className="text-xs font-mono font-bold" style={{ color: badgeColor }}>{m.confidence}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${m.confidence}%`, background: badgeColor }} />
                  </div>
                </div>

                {/* Recommendation */}
                <div>
                  <div className="text-[10px] uppercase tracking-wide font-semibold text-slate-400 mb-1">Recommendation</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{m.recommendation}</p>
                </div>

                {/* Due date */}
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Due Date</span>
                  <span className="font-mono font-semibold text-slate-700">{fmtDate(m.dueDate)}</span>
                </div>

                {/* Actions */}
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => { onSelectMachine(m.machineId); onNavigate("livemonitor"); }}
                    className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors"
                    style={{ background: "rgba(8,145,178,0.08)", color: "#0891b2" }}
                    onMouseEnter={e => { e.currentTarget.style.background = "rgba(8,145,178,0.15)"; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "rgba(8,145,178,0.08)"; }}
                  >View Live</button>

                  {m.status === "pending" && (
                    <button
                      disabled={data.busyId === m.id}
                      onClick={() => schedule(m.id)}
                      className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors text-white"
                      style={{ background: badgeColor }}
                      onMouseEnter={e => { e.currentTarget.style.opacity = "0.85"; }}
                      onMouseLeave={e => { e.currentTarget.style.opacity = "1"; }}
                    >Schedule</button>
                  )}
                  {m.status === "scheduled" && (
                    <button
                      disabled={data.busyId === m.id}
                      onClick={() => complete(m.id)}
                      className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors text-white"
                      style={{ background: "#22c55e" }}
                    >Mark Complete</button>
                  )}
                </div>

                {m.status === "scheduled" && (
                  <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: "#f59e0b" }}>
                    <svg viewBox="0 0 12 12" fill="currentColor" className="size-3">
                      <path fillRule="evenodd" d="M1 4a1 1 0 011-1h8a1 1 0 011 1v6a1 1 0 01-1 1H2a1 1 0 01-1-1V4zm2-3a1 1 0 00-1 1h8a1 1 0 00-1-1V1zm-1 4h8v5H2V5z" clipRule="evenodd" />
                    </svg>
                    Maintenance Scheduled
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1400px] mx-auto">

        {data.error && <div className="mb-4"><ErrorBlock message={data.error} onRetry={data.refresh} /></div>}
        {data.actionError && <div className="mb-4"><ErrorBlock message={data.actionError} /></div>}
        {data.loading && items.length === 0 && <LoadingBlock label="Loading maintenance items..." />}

        {/* Summary bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
          {[
            { label: "High Risk",   value: byRisk("high").length,   color: "#ef4444", bg: "rgba(239,68,68,0.08)" },
            { label: "Medium Risk", value: byRisk("medium").length, color: "#f59e0b", bg: "rgba(245,158,11,0.08)" },
            { label: "Low Risk",    value: byRisk("low").length,    color: "#06b6d4", bg: "rgba(6,182,212,0.08)" },
          ].map(s => (
            <div key={s.label} className="bg-white rounded-xl border p-4 flex items-center gap-3 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
              <div className="text-2xl font-bold" style={{ color: s.color }}>{s.value}</div>
              <div className="text-xs text-slate-500">{s.label} machines</div>
            </div>
          ))}
        </div>

        <RiskSection risk="high" label="High" />
        <RiskSection risk="medium" label="Medium" />
        <RiskSection risk="low" label="Low" />

        {completed.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="size-2 rounded-full bg-emerald-500" />
              <h3 className="text-sm font-semibold text-slate-500">Completed</h3>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "rgba(34,197,94,0.08)", color: "#22c55e" }}>{completed.length}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {completed.map(m => (
                <div key={m.id} className="bg-white rounded-xl border p-4 opacity-60 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-mono text-xs font-bold text-slate-600">{m.machineId}</span>
                      <span className="text-xs text-slate-400 ml-2">— {m.machineName}</span>
                    </div>
                    <StatusBadge status="resolved" />
                  </div>
                  <div className="text-xs text-slate-500 mt-2">{m.predictedFailure}</div>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
