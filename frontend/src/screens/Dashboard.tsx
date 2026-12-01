import React from "react";
import type { Screen } from "../types";
import { useData } from "../context/DataContext";
import { useAnomalyTrend } from "../hooks/useModelMetrics";
import { ErrorBlock, LoadingBlock, EmptyBlock } from "../components/Feedback";
import { fmtDate, fmtIstDateTime, fmtScore } from "../lib/format";
import { conditionHint, conditionOf } from "../lib/attention";
import { useConditions } from "../hooks/useConditions";
import StateIcon from "../components/StateIcon";
import StatusBadge from "../components/StatusBadge";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

interface DashboardProps {
  role: string;
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

/** Box of a machine on the grid. Health = green / amber / red. Open work = tinted box (violet / sky blue) with an outline + icon. */
const TILE: Record<string, { bg: string; border: string }> = {
  normal:   { bg: "rgba(34,197,94,0.10)",  border: "rgba(34,197,94,0.35)" },
  warning:  { bg: "rgba(245,158,11,0.14)", border: "rgba(245,158,11,0.55)" },
  critical: { bg: "rgba(239,68,68,0.14)",  border: "rgba(239,68,68,0.60)" },
  awaiting: { bg: "rgba(139,92,246,0.14)", border: "#8b5cf6" },
  review:   { bg: "rgba(14,165,233,0.14)", border: "#0ea5e9" },
  idle:     { bg: "rgba(148,163,184,0.10)", border: "rgba(148,163,184,0.40)" },
};

/** The mark inside a box: nothing for Normal, a warning triangle, a solid red dot, a wrench, an eye. */
function TileMark({ cond }: { cond: string }) {
  if (cond === "warning") return <span style={{ color: "#f59e0b" }}><StateIcon kind="warning" className="size-4" /></span>;
  if (cond === "critical") return <span className="size-3.5 rounded-full" style={{ background: "#ef4444" }} />;
  if (cond === "awaiting") return <span style={{ color: "#8b5cf6" }}><StateIcon kind="awaiting" className="size-4" /></span>;
  if (cond === "review") return <span style={{ color: "#0ea5e9" }}><StateIcon kind="review" className="size-4" /></span>;
  if (cond === "idle") return <span className="size-2 rounded-full" style={{ background: "#94a3b8" }} />;
  return null; // normal
}

const KPI_ICONS: Record<string, React.ReactElement> = {
  "⚙": <svg viewBox="0 0 20 20" fill="currentColor" className="size-5"><path fillRule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" /></svg>,
  "✓": <svg viewBox="0 0 20 20" fill="currentColor" className="size-5"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>,
  "⚠": <svg viewBox="0 0 20 20" fill="currentColor" className="size-5"><path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" /></svg>,
  "🔧": <svg viewBox="0 0 20 20" fill="currentColor" className="size-5"><path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd" /></svg>,
};

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-xl">
      <div className="text-slate-300 mb-1 font-mono">{label}</div>
      {payload.map((p: any) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-slate-400">{p.name}:</span>
          <span className="text-white font-medium">{p.value}</span>
        </div>
      ))}
    </div>
  );
};

export default function Dashboard({ selectedMachineId, onSelectMachine, onNavigate }: DashboardProps) {
  const { machines, alerts, maintenance, live } = useData();
  const trend = useAnomalyTrend(24, undefined, 15_000);

  const machineList = machines.items;
  const attention = useConditions(); // what is still open per machine (alerts not resolved, maintenance not completed)
  const recentAlerts = alerts.items.slice(0, 5); // the backend sends the newest first
  const conditions = machineList.map((m) => conditionOf(m.status, attention.get(m.id)));
  const normalCount = conditions.filter((c) => c === "normal").length;               // normal AND nothing open
  const awaitingCount = conditions.filter((c) => c === "awaiting").length;           // sensors normal, maintenance not done
  const reviewCount = conditions.filter((c) => c === "review").length;               // sensors normal, alert not resolved
  const openAlerts = alerts.items.filter((a) => a.status !== "resolved");            // same as the Alerts page
  const openCritical = openAlerts.filter((a) => (a.peakSeverity ?? a.severity) === "critical").length;
  const dueItems = maintenance.items.filter((m) => m.status !== "completed");
  const nextDue = dueItems.map((m) => m.dueDate).sort()[0];

  const kpis: { label: string; value: string; sub?: string; subColor?: string; icon: string; color: string; bg: string }[] = [
    { label: "Total Machines",  value: String(machineList.length), icon: "⚙", color: "#0891b2", bg: "rgba(8,145,178,0.08)" },
    { label: "Running Normal",  value: String(normalCount), sub: !machineList.length ? "-" : awaitingCount + reviewCount > 0 ? [awaitingCount ? `${awaitingCount} awaiting maintenance` : "", reviewCount ? `${reviewCount} need review` : ""].filter(Boolean).join(" · ") : `${Math.round((normalCount / machineList.length) * 100)}% of machines`, subColor: awaitingCount + reviewCount > 0 ? "#0ea5e9" : undefined, icon: "✓", color: "#22c55e", bg: "rgba(34,197,94,0.08)" },
    { label: "Open Alerts",     value: String(openAlerts.length), sub: `${openCritical} critical`, icon: "⚠", color: "#ef4444", bg: "rgba(239,68,68,0.08)" },
    { label: "Maintenance Due", value: String(dueItems.length), sub: nextDue ? `Next: ${fmtDate(nextDue)}` : "Nothing pending", icon: "🔧", color: "#f59e0b", bg: "rgba(245,158,11,0.08)" },
  ];

  // Hour labels for the trend chart: "2025-03-11T09:00" -> "03-11 09h"
  const trendData = (trend.data ?? []).map((t) => ({ ...t, label: `${t.hour.slice(5, 10)} ${t.hour.slice(11, 13)}h` }));

  if (machines.loading && machineList.length === 0) return <div className="flex-1"><LoadingBlock label="Loading fleet..." /></div>;

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1400px] mx-auto space-y-5">

        {machines.error && <ErrorBlock message={machines.error} onRetry={machines.refresh} />}

        <div className="flex items-center justify-end gap-2 text-[11px] font-medium" style={{ color: live ? "#16a34a" : "#94a3b8" }}>
         
         
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          {kpis.map(k => (
            <div key={k.label} className="bg-white rounded-xl p-4 border flex items-start gap-3.5 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
              <div className="size-10 rounded-lg flex items-center justify-center shrink-0" style={{ background: k.bg, color: k.color }}>
                {KPI_ICONS[k.icon]}
              </div>
              <div>
                <div className="text-2xl font-bold text-slate-800 leading-none">{k.value}</div>
                <div className="text-xs text-slate-500 mt-1">{k.label}</div>
                {k.sub && <div className="text-[10px] mt-0.5 font-medium" style={{ color: k.subColor ?? k.color }}>{k.sub}</div>}
              </div>
            </div>
          ))}
        </div>

        {/* Machine health grid + recent alerts */}
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-4">
          {/* Health grid */}
          <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: "#e2e8f0" }}>
            <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9" }}>
              <div>
                <h2 className="text-sm font-semibold text-slate-800">Fleet Health Grid</h2>
                <p className="text-xs text-slate-400 mt-0.5">{machineList.length} machines — click to open Live Monitor</p>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-slate-500">
                <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: "rgba(34,197,94,0.35)", border: "1px solid rgba(34,197,94,0.6)" }} />Normal</span>
                <span className="flex items-center gap-1" style={{ color: "#f59e0b" }}><StateIcon kind="warning" className="size-3.5" /><span className="text-slate-500">Warning</span></span>
                <span className="flex items-center gap-1"><span className="size-2.5 rounded-full" style={{ background: "#ef4444" }} />Critical</span>
                <span className="flex items-center gap-1" style={{ color: "#8b5cf6" }}><StateIcon kind="awaiting" className="size-3.5" /><span className="text-slate-500">Awaiting maintenance</span></span>
                <span className="flex items-center gap-1" style={{ color: "#0ea5e9" }}><StateIcon kind="review" className="size-3.5" /><span className="text-slate-500">Needs review</span></span>
              </div>
            </div>
            <div className="p-3 sm:p-4 grid grid-cols-5 sm:grid-cols-7 md:grid-cols-10 gap-1.5">
              {machineList.map(m => {
                const att = attention.get(m.id);
                const cond = conditionOf(m.status, att);
                const hint = conditionHint(cond, att);
                return (
                  <button
                    key={m.id}
                    onClick={() => { onSelectMachine(m.id); onNavigate("livemonitor"); }}
                    title={`${m.id} — ${m.name}\nSensors: ${m.status}\nAnomaly score: ${fmtScore(m.anomalyScore)}${hint ? `\n${cond === "awaiting" ? "Awaiting maintenance" : "Needs review"}: ${hint}` : ""}`}
                    className="group relative aspect-square rounded-md flex flex-col items-center justify-center transition-all duration-150 hover:scale-110 hover:shadow-md hover:z-10"
                    style={{
                      background: TILE[cond].bg,
                      border: `1.5px solid ${m.id === selectedMachineId ? "#0891b2" : TILE[cond].border}`,
                      outline: m.id === selectedMachineId ? "2px solid #0891b2" : "none",
                      outlineOffset: 1,
                    }}
                  >
                    <span className="h-4 flex items-center justify-center"><TileMark cond={cond} /></span>
                    <span className="text-[8px] font-mono font-medium mt-0.5 text-slate-500">{m.id.replace("MCH-","")}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent alerts */}
          <div className="bg-white rounded-xl border shadow-sm flex flex-col" style={{ borderColor: "#e2e8f0" }}>
            <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9" }}>
              <h2 className="text-sm font-semibold text-slate-800">Recent Alerts</h2>
              <button className="text-xs font-medium" style={{ color: "#0891b2" }} onClick={() => onNavigate("alerts")}>View all →</button>
            </div>
            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto" style={{ borderColor: "#f8fafc" }}>
              {alerts.loading && recentAlerts.length === 0 && <LoadingBlock />}
              {!alerts.loading && recentAlerts.length === 0 && <EmptyBlock>No alerts.</EmptyBlock>}
              {recentAlerts.map(a => (
                <div
                  key={a.id}
                  className="px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer"
                  onClick={() => { onSelectMachine(a.machineId); onNavigate("alerts"); }}
                >
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <span className="text-xs font-medium text-slate-800 leading-snug">{a.failureType}</span>
                    <StatusBadge status={a.severity} />
                  </div>
                  <div className="text-[11px] text-slate-500">{a.machineName} · {a.machineId}</div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">{fmtIstDateTime(a.startedAt ?? a.timestamp)} IST · {a.status}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 24h anomaly trend */}
        <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">24-Hour Anomaly Trend</h2>
            <p className="text-xs text-slate-400 mt-0.5">Fleet-wide readings above the warning / critical threshold, per hour — the 24 most recent hours of data</p>
          </div>
          {trend.error && <div className="p-4"><ErrorBlock message={trend.error} onRetry={trend.refresh} /></div>}
          <div className="p-3 sm:p-4 chart-container h-44 sm:h-[180px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
                <defs>
                  <linearGradient id="critGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="warnGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8", fontFamily: "JetBrains Mono" }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
                <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="warnings" name="Warnings" stroke="#f59e0b" strokeWidth={1.5} fill="url(#warnGrad)" dot={false} />
                <Area type="monotone" dataKey="anomalies" name="Anomalies" stroke="#ef4444" strokeWidth={2} fill="url(#critGrad)" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>
    </div>
  );
}