import { useState } from "react";
import type { Role, Screen } from "../types";
import { useData } from "../context/DataContext";
import { fmtDateTime, fmtDate } from "../lib/format";

interface HeaderProps {
  screen: Screen;
  role: Role;
  email: string;
  selectedMachineId: string | null;
  selectedMachineName: string | null;
  onNavigate: (screen: Screen) => void;
  onSelectMachine: (id: string) => void;
  onSearch: (query: string) => void;
  onOpenMenu: () => void;
}

const SCREEN_LABELS: Record<Screen, string> = {
  machines: "Machines",
  livemonitor: "Live Monitor",
  history: "History",
  alerts: "Alerts",
  maintenance: "Maintenance",
  reports: "Reports",
  modelinsights: "Model Insights",
  settings: "Settings",
  profile: "My Profile",
};

export default function Header({
  screen,
  role,
  email,
  selectedMachineId,
  selectedMachineName,
  onNavigate,
  onSearch,
  onOpenMenu,
}: HeaderProps) {
  const { alerts, maintenance } = useData();

  const [notifOpen, setNotifOpen] = useState(false);
  const [searchVal, setSearchVal] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const openAlerts = alerts.items.filter(
    (a) => a.status === "open"
  );

  const dueMaint = maintenance.items.filter(
    (m) => m.status !== "completed" && m.risk === "high"
  );

  const totalNotifs =
    openAlerts.length + (role === "admin" ? dueMaint.length : 0);

  const handleProfileClick = () => {
    setNotifOpen(false);
    onNavigate("profile");
  };

  return (
    <header
      className="relative min-h-14 shrink-0 flex items-center gap-2 sm:gap-4 px-3 sm:px-5 py-2 border-b bg-white"
      style={{ borderColor: "#e2e8f0" }}
    >
      {/* Breadcrumb / Current Page */}
      <button onClick={onOpenMenu} className="lg:hidden size-10 shrink-0 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100" aria-label="Open navigation">
        <svg viewBox="0 0 20 20" fill="currentColor" className="size-5"><path fillRule="evenodd" d="M2 5a1 1 0 011-1h14a1 1 0 110 2H3a1 1 0 01-1-1zm0 5a1 1 0 011-1h14a1 1 0 110 2H3a1 1 0 01-1-1zm0 5a1 1 0 011-1h14a1 1 0 110 2H3a1 1 0 01-1-1z" clipRule="evenodd" /></svg>
      </button>
      <div className="flex items-center gap-2 min-w-0 shrink">
        <span className="text-sm font-semibold text-slate-800 truncate">
          {SCREEN_LABELS[screen]}
        </span>

        {selectedMachineId &&
          (screen === "livemonitor" || screen === "alerts") && (
            <>
              <span className="text-slate-300 text-sm">/</span>

              <span className="hidden sm:inline text-sm text-cyan-600 font-medium truncate">
                {selectedMachineName ?? selectedMachineId}
              </span>
            </>
          )}
      </div>

      {/* Selected Machine Indicator */}
      {selectedMachineId && (
        <button
          type="button"
          onClick={() => onNavigate("livemonitor")}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors"
          style={{
            borderColor: "#0891b2",
            color: "#0891b2",
            background: "rgba(8,145,178,0.05)",
          }}
          title="Open Live Monitor"
        >
          <span className="size-1.5 rounded-full bg-cyan-500 animate-pulse-dot" />

          {selectedMachineId} selected
        </button>
      )}

      {/* Search */}
      <div className="hidden sm:block flex-1 max-w-sm ml-auto min-w-0">
        <div className="relative">
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400"
          >
            <path
              fillRule="evenodd"
              d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z"
              clipRule="evenodd"
            />
          </svg>

          <input
            type="text"
            placeholder="Search machines, alerts..."
            value={searchVal}
            onChange={(e) => {
              setSearchVal(e.target.value);
              onSearch(e.target.value);
            }}
            className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg border outline-none transition-colors"
            style={{
              borderColor: "#e2e8f0",
              background: "#f8fafc",
              color: "#1e293b",
            }}
            onFocus={(e) => {
              e.target.style.borderColor = "#0891b2";
            }}
            onBlur={(e) => {
              e.target.style.borderColor = "#e2e8f0";
            }}
          />
        </div>
      </div>

      <button onClick={() => setMobileSearchOpen((open) => !open)} className="sm:hidden size-10 shrink-0 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100" aria-label="Search">
        <svg viewBox="0 0 20 20" fill="currentColor" className="size-5"><path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" /></svg>
      </button>

      {mobileSearchOpen && <div className="absolute left-3 right-3 top-[calc(100%+0.25rem)] z-40 sm:hidden rounded-lg border bg-white p-2 shadow-lg" style={{ borderColor: "#e2e8f0" }}>
        <input autoFocus type="text" placeholder="Search machines, alerts..." value={searchVal} onChange={(e) => { setSearchVal(e.target.value); onSearch(e.target.value); }} className="w-full min-h-10 rounded-md border px-3 text-sm outline-none" style={{ borderColor: "#e2e8f0", background: "#f8fafc" }} />
      </div>}

      {/* Notifications */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setNotifOpen(!notifOpen)}
          className="relative size-10 rounded-lg flex items-center justify-center transition-colors"
          style={{
            background: notifOpen ? "#f1f5f9" : "transparent",
          }}
          aria-label="Notifications"
          title="Notifications"
          onMouseEnter={(e) => {
            e.currentTarget.style.background = "#f1f5f9";
          }}
          onMouseLeave={(e) => {
            if (!notifOpen) {
              e.currentTarget.style.background = "transparent";
            }
          }}
        >
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className="size-4.5 text-slate-500"
          >
            <path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z" />
          </svg>

          {totalNotifs > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 size-4 rounded-full text-[9px] font-bold flex items-center justify-center"
              style={{
                background: "#ef4444",
                color: "white",
              }}
            >
              {totalNotifs > 99 ? "99+" : totalNotifs}
            </span>
          )}
        </button>

        {/* Notification Dropdown */}
        {notifOpen && (
          <div
            className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-10 w-[calc(100vw-1.5rem)] sm:w-80 rounded-xl shadow-xl border bg-white z-50 overflow-hidden"
            style={{ borderColor: "#e2e8f0" }}
          >
            {/* Notification Header */}
            <div
              className="px-4 py-3 border-b flex items-center justify-between"
              style={{ borderColor: "#f1f5f9" }}
            >
              <span className="text-sm font-semibold text-slate-800">
                Notifications
              </span>

              <span className="text-xs text-slate-400">
                {totalNotifs} pending
              </span>
            </div>

            {/* Notification List */}
            <div
              className="divide-y divide-slate-100 max-h-72 overflow-y-auto"
              style={{ borderColor: "#f8fafc" }}
            >
              {/* Alert Notifications */}
              {openAlerts.slice(0, 3).map((a) => (
                <div
                  key={a.id}
                  className="px-4 py-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 size-2 rounded-full shrink-0 ${
                        a.severity === "critical"
                          ? "bg-red-500"
                          : "bg-amber-500"
                      }`}
                    />

                    <div>
                      <div className="text-xs font-medium text-slate-800">
                        {a.machineName} — {a.failureType}
                      </div>

                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {fmtDateTime(a.timestamp)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              {/* Maintenance Notifications - Admin only */}
              {role === "admin" &&
                dueMaint.slice(0, 2).map((m) => (
                  <div
                    key={m.id}
                    className="px-4 py-3 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 size-2 rounded-full shrink-0 bg-red-500" />

                      <div>
                        <div className="text-xs font-medium text-slate-800">
                          {m.machineName} — Maintenance Due
                        </div>

                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Due {fmtDate(m.dueDate)} · {m.predictedFailure}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}

              {/* Empty state */}
              {openAlerts.length === 0 &&
                (role !== "admin" || dueMaint.length === 0) && (
                  <div className="px-4 py-8 text-center">
                    <div className="text-sm text-slate-500">
                      No new notifications
                    </div>

                    <div className="text-xs text-slate-400 mt-1">
                      You're all caught up.
                    </div>
                  </div>
                )}
            </div>

            {/* View Alerts */}
            <div
              className="px-4 py-2.5 border-t"
              style={{ borderColor: "#f1f5f9" }}
            >
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  onNavigate("alerts");
                }}
                className="text-xs font-medium hover:underline"
                style={{ color: "#0891b2" }}
              >
                View all alerts →
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile Avatar Only - No Email / No View Profile Text */}
      <button
        type="button"
        onClick={handleProfileClick}
          className="flex size-10 items-center justify-center ml-1 shrink-0 rounded-full transition-all hover:ring-2 hover:ring-cyan-400 hover:ring-offset-2"
        title="My Profile"
        aria-label="Open My Profile"
      >
        <div
          className="size-8 rounded-full flex items-center justify-center text-xs font-semibold"
          style={{
            background: "#0b1929",
            color: "#06b6d4",
          }}
        >
          {role === "admin" ? "AD" : "OP"}
        </div>
      </button>
    </header>
  );
}