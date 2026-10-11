import { useState } from "react";
import type { Role, Screen } from "../types";
import { ALERTS, MAINTENANCE_ITEMS } from "../data/mockData";

interface HeaderProps {
  screen: Screen;
  role: Role;
  selectedMachineId: string | null;
  selectedMachineName: string | null;
  onNavigate: (screen: Screen) => void;
  onSelectMachine: (id: string) => void;
  onSearch: (query: string) => void;
}

const SCREEN_LABELS: Record<Screen, string> = {
  dashboard: "Dashboard",
  machines: "Machines",
  livemonitor: "Live Monitor",
  alerts: "Alerts",
  maintenance: "Maintenance",
  reports: "Reports",
  modelinsights: "Model Insights",
  settings: "Settings",
};

export default function Header({ screen, role, selectedMachineId, selectedMachineName, onNavigate, onSearch }: HeaderProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchVal, setSearchVal] = useState("");

  const openAlerts = ALERTS.filter(a => a.status === "open");
  const dueMaint = MAINTENANCE_ITEMS.filter(m => m.status !== "completed" && m.risk === "high");
  const totalNotifs = openAlerts.length + (role === "admin" ? dueMaint.length : 0);

  return (
    <header className="h-14 shrink-0 flex items-center gap-4 px-5 border-b bg-white" style={{ borderColor: "#e2e8f0" }}>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-slate-800">{SCREEN_LABELS[screen]}</span>
        {selectedMachineId && (screen === "livemonitor" || screen === "alerts") && (
          <>
            <span className="text-slate-300 text-sm">/</span>
            <span className="text-sm text-cyan-600 font-medium">{selectedMachineName ?? selectedMachineId}</span>
          </>
        )}
      </div>

      {/* Machine indicator pill */}
      {selectedMachineId && (
        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium cursor-pointer"
          style={{ borderColor: "#0891b2", color: "#0891b2", background: "rgba(8,145,178,0.05)" }}
          onClick={() => onNavigate("livemonitor")}
        >
          <span className="size-1.5 rounded-full bg-cyan-500 animate-pulse-dot" />
          {selectedMachineId} selected
        </div>
      )}

      {/* Search */}
      <div className="flex-1 max-w-sm ml-auto">
        <div className="relative">
          <svg viewBox="0 0 20 20" fill="currentColor" className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400">
            <path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" />
          </svg>
          <input
            type="text"
            placeholder="Search machines, alerts…"
            value={searchVal}
            onChange={e => { setSearchVal(e.target.value); onSearch(e.target.value); }}
            className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg border outline-none transition-colors"
            style={{ borderColor: "#e2e8f0", background: "#f8fafc", color: "#1e293b" }}
            onFocus={e => (e.target.style.borderColor = "#0891b2")}
            onBlur={e => (e.target.style.borderColor = "#e2e8f0")}
          />
        </div>
      </div>

      {/* Notification bell */}
      <div className="relative">
        <button
          onClick={() => setNotifOpen(!notifOpen)}
          className="relative size-8 rounded-lg flex items-center justify-center transition-colors"
          style={{ background: notifOpen ? "#f1f5f9" : "transparent" }}
          onMouseEnter={e => (e.currentTarget.style.background = "#f1f5f9")}
          onMouseLeave={e => { if (!notifOpen) e.currentTarget.style.background = "transparent"; }}
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5 text-slate-500">
            <path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z" />
          </svg>
          {totalNotifs > 0 && (
            <span className="absolute -top-0.5 -right-0.5 size-4 rounded-full text-[9px] font-bold flex items-center justify-center" style={{ background: "#ef4444", color: "white" }}>
              {totalNotifs}
            </span>
          )}
        </button>

        {notifOpen && (
          <div className="absolute right-0 top-10 w-80 rounded-xl shadow-xl border bg-white z-50 overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
            <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9" }}>
              <span className="text-sm font-semibold text-slate-800">Notifications</span>
              <span className="text-xs text-slate-400">{totalNotifs} pending</span>
            </div>
            <div className="divide-y max-h-72 overflow-y-auto" style={{ borderColor: "#f8fafc" }}>
              {openAlerts.slice(0, 3).map(a => (
                <div key={a.id} className="px-4 py-3 hover:bg-slate-50 transition-colors">
                  <div className="flex items-start gap-2.5">
                    <span className={`mt-0.5 size-2 rounded-full shrink-0 ${a.severity === "critical" ? "bg-red-500" : "bg-amber-500"}`} />
                    <div>
                      <div className="text-xs font-medium text-slate-800">{a.machineName} — {a.failureType}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{a.timestamp}</div>
                    </div>
                  </div>
                </div>
              ))}
              {role === "admin" && dueMaint.slice(0, 2).map(m => (
                <div key={m.id} className="px-4 py-3 hover:bg-slate-50 transition-colors">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 size-2 rounded-full shrink-0 bg-red-500" />
                    <div>
                      <div className="text-xs font-medium text-slate-800">{m.machineName} — Maintenance Due</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Due {m.dueDate} · {m.predictedFailure}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="px-4 py-2.5 border-t" style={{ borderColor: "#f1f5f9" }}>
              <button
                onClick={() => { setNotifOpen(false); onNavigate("alerts"); }}
                className="text-xs font-medium" style={{ color: "#0891b2" }}
              >View all alerts →</button>
            </div>
          </div>
        )}
      </div>

      {/* Profile chip */}
      <div className="flex items-center gap-2 pl-2 border-l" style={{ borderColor: "#e2e8f0" }}>
        <div className="size-7 rounded-full flex items-center justify-center text-xs font-semibold" style={{ background: "#0b1929", color: "#06b6d4" }}>
          {role === "admin" ? "AD" : "OP"}
        </div>
        <div className="hidden md:block">
          <div className="text-xs font-medium text-slate-700">{role === "admin" ? "Admin User" : "Operator"}</div>
          <div className="text-[10px]" style={{ color: "#0891b2" }}>{role === "admin" ? "Full Access" : "View Only"}</div>
        </div>
      </div>
    </header>
  );
}
