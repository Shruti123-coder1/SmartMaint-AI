import { useState } from "react";
import type { Machine, Screen } from "../types";
import { useData } from "../context/DataContext";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { LEVEL_COLOR, fmtDateTime, fmtScore, levelOf, scoreBarPct } from "../lib/format";
import StatusBadge from "../components/StatusBadge";
import { conditionOf } from "../lib/attention";
import { useConditions } from "../hooks/useConditions";

interface MachinesListProps {
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
  searchQuery: string;
}

const STATUS_FILTERS: { label: string; value: string }[] = [
  { label: "All", value: "all" },
  { label: "Normal", value: "normal" },
  { label: "Warning", value: "warning" },
  { label: "Critical", value: "critical" },
  { label: "Awaiting maintenance", value: "awaiting" },
];

export default function MachinesList({ selectedMachineId, onSelectMachine, onNavigate, searchQuery }: MachinesListProps) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<keyof Machine>("id");
  const [sortAsc, setSortAsc] = useState(true);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const { machines, thresholds } = useData();
  const attention = useConditions();
  const conditionFor = (m: Machine) => conditionOf(m.status, attention.get(m.id));
  const query = localSearch || searchQuery;

  const filtered = [...machines.items]
    .filter(m =>
      (statusFilter === "all" || (statusFilter === "awaiting" ? ["awaiting", "review"].includes(conditionFor(m)) : conditionFor(m) === statusFilter)) &&
      (query === "" || m.id.toLowerCase().includes(query.toLowerCase()) || m.name.toLowerCase().includes(query.toLowerCase()) || m.location.toLowerCase().includes(query.toLowerCase()))
    )
    .sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") return sortAsc ? av - bv : bv - av;
      return sortAsc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
    });

  const toggleSort = (key: keyof Machine) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(true); }
  };

  const SortIcon = ({ col }: { col: keyof Machine }) => (
    <span className="ml-1 text-slate-300">
      {sortKey === col ? (sortAsc ? "↑" : "↓") : "↕"}
    </span>
  );

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1400px] mx-auto space-y-4">

        {machines.error && <ErrorBlock message={machines.error} onRetry={machines.refresh} />}

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:flex-1 sm:max-w-xs">
            <svg viewBox="0 0 20 20" fill="currentColor" className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400">
              <path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" />
            </svg>
            <input
              type="text"
              placeholder="Search by ID, name, domain…"
              value={localSearch}
              onChange={e => setLocalSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg border bg-white outline-none"
              style={{ borderColor: "#e2e8f0" }}
              onFocus={e => (e.target.style.borderColor = "#0891b2")}
              onBlur={e => (e.target.style.borderColor = "#e2e8f0")}
            />
          </div>

          <div className="flex max-w-full overflow-x-auto items-center gap-1 bg-white rounded-lg border p-0.5" style={{ borderColor: "#e2e8f0" }}>
            {STATUS_FILTERS.map(f => (
              <button
                key={f.value}
                onClick={() => setStatusFilter(f.value)}
                className="px-3 py-1 rounded-md text-xs font-medium transition-all duration-100"
                style={{
                  background: statusFilter === f.value ? "#0891b2" : "transparent",
                  color: statusFilter === f.value ? "white" : "#64748b",
                }}
              >{f.label}</button>
            ))}
          </div>

          <div className="sm:ml-auto text-xs text-slate-400 font-mono">{filtered.length} machines</div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-[1050px] w-full text-sm">
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  {[
                    { label: "Machine ID", key: "id" as keyof Machine },
                    { label: "Name", key: "name" as keyof Machine },
                    { label: "Domain", key: "location" as keyof Machine },
                    { label: "Status", key: "status" as keyof Machine },
                    { label: "Temp (°C)", key: "temperature" as keyof Machine },
                    { label: "Vibration", key: "vibration" as keyof Machine },
                    { label: "Pressure", key: "pressure" as keyof Machine },
                    { label: "Energy", key: "energy" as keyof Machine },
                    { label: "Anomaly score", key: "anomalyScore" as keyof Machine },
                    { label: "Last Reading", key: "lastReading" as keyof Machine },
                    { label: "", key: null },
                  ].map(col =>
                    col.key ? (
                      <th
                        key={col.key}
                        onClick={() => toggleSort(col.key!)}
                        className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 cursor-pointer whitespace-nowrap hover:text-slate-700 transition-colors select-none"
                      >
                        {col.label}<SortIcon col={col.key} />
                      </th>
                    ) : (
                      <th key="actions" className="px-4 py-3" />
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.map((m, idx) => {
                  const selected = m.id === selectedMachineId;
                  const anomPct = scoreBarPct(m.anomalyScore, thresholds);
                  const anomColor = LEVEL_COLOR[levelOf(m.anomalyScore, thresholds)];
                  return (
                    <tr
                      key={m.id}
                      className="border-b transition-colors"
                      style={{
                        borderColor: "#f1f5f9",
                        background: selected ? "rgba(8,145,178,0.04)" : idx % 2 === 0 ? "white" : "#fafcfe",
                      }}
                    >
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-semibold" style={{ color: selected ? "#0891b2" : "#1e293b" }}>{m.id}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap text-xs">{m.name}</td>
                      <td className="px-4 py-3 text-slate-500 text-xs font-mono">{m.location}</td>
                      <td className="px-4 py-3"><StatusBadge status={conditionFor(m)} /></td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{m.temperature.toFixed(1)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{m.vibration.toFixed(2)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{m.pressure.toFixed(2)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{m.energy.toFixed(1)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full transition-all" style={{ width: `${anomPct}%`, background: anomColor }} />
                          </div>
                          <span className="text-xs font-mono font-medium" style={{ color: anomColor }}>{fmtScore(m.anomalyScore)}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400 font-mono whitespace-nowrap">{fmtDateTime(m.lastReading)}</td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => { onSelectMachine(m.id); onNavigate("livemonitor"); }}
                          className="px-3 py-1 rounded-lg text-xs font-semibold transition-all duration-150"
                          style={{ background: "rgba(8,145,178,0.08)", color: "#0891b2" }}
                          onMouseEnter={e => { e.currentTarget.style.background = "#0891b2"; e.currentTarget.style.color = "white"; }}
                          onMouseLeave={e => { e.currentTarget.style.background = "rgba(8,145,178,0.08)"; e.currentTarget.style.color = "#0891b2"; }}
                        >
                          View Live →
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="md:hidden divide-y divide-slate-100">
            {filtered.map(m => {
              const selected = m.id === selectedMachineId;
              const anomColor = LEVEL_COLOR[levelOf(m.anomalyScore, thresholds)];
              return <article key={m.id} className="p-4 space-y-3" style={{ background: selected ? "rgba(8,145,178,0.04)" : "white" }}>
                <div className="flex items-start justify-between gap-3"><div><div className="font-mono text-xs font-bold text-slate-800">{m.id}</div><div className="text-sm font-medium text-slate-700 mt-0.5">{m.name}</div><div className="text-xs text-slate-400 mt-0.5">{m.location}</div></div><StatusBadge status={conditionFor(m)} /></div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-500"><span>Temp <b className="font-mono text-slate-700">{m.temperature.toFixed(1)}</b></span><span>Vibration <b className="font-mono text-slate-700">{m.vibration.toFixed(2)}</b></span><span>Pressure <b className="font-mono text-slate-700">{m.pressure.toFixed(2)}</b></span><span>Energy <b className="font-mono text-slate-700">{m.energy.toFixed(1)}</b></span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-xs font-mono font-semibold" style={{ color: anomColor }}>Score {fmtScore(m.anomalyScore)}</span><button onClick={() => { onSelectMachine(m.id); onNavigate("livemonitor"); }} className="min-h-10 px-3 rounded-lg text-xs font-semibold" style={{ background: "rgba(8,145,178,0.08)", color: "#0891b2" }}>View Live →</button></div>
              </article>;
            })}
          </div>
          {machines.loading && machines.items.length === 0 && <LoadingBlock label="Loading machines..." />}
          {!machines.loading && filtered.length === 0 && (
            <div className="py-12 text-center text-sm text-slate-400">No machines match the current filters.</div>
          )}
        </div>
      </div>
    </div>
  );
}