import { useState } from "react";
import React from "react";
import type { Screen, Role } from "../types";
import { useData } from "../context/DataContext";

interface SidebarProps {
  screen: Screen;
  role: Role;
  email: string;
  selectedMachineId: string | null;
  onNavigate: (screen: Screen) => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}

const NAV_ITEMS: {
  id: Screen;
  label: string;
  icon: string;
  adminOnly?: boolean;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: "▦" },
  { id: "machines", label: "Machines", icon: "⚙" },
  { id: "livemonitor", label: "Live Monitor", icon: "◉" },
  { id: "alerts", label: "Alerts", icon: "⚠" },
  { id: "history", label: "History", icon: "🕘" },
  { id: "maintenance", label: "Maintenance", icon: "🔧", adminOnly: true },
  { id: "reports", label: "Reports", icon: "📄", adminOnly: true },
  { id: "modelinsights", label: "Model Insights", icon: "◈", adminOnly: true },
  { id: "settings", label: "Settings", icon: "⊞", adminOnly: true },

  // Profile - available for both Admin and Operator
  { id: "profile", label: "My Profile", icon: "♙" },
];

const ICON_SVG: Record<string, React.ReactElement> = {
  "▦": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <rect x="2" y="2" width="7" height="7" rx="1.5" />
      <rect x="11" y="2" width="7" height="7" rx="1.5" />
      <rect x="2" y="11" width="7" height="7" rx="1.5" />
      <rect x="11" y="11" width="7" height="7" rx="1.5" />
    </svg>
  ),

  "⚙": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z"
        clipRule="evenodd"
      />
    </svg>
  ),

  "◉": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path d="M10 2a8 8 0 100 16A8 8 0 0010 2zm0 3a5 5 0 110 10A5 5 0 015 10zm0 3a2 2 0 100-4 2 2 0 000 4z" />
    </svg>
  ),

  "🕘": (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-4.5">
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 5.8V10l2.8 1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),

  "⚠": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
        clipRule="evenodd"
      />
    </svg>
  ),

  "🔧": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z"
        clipRule="evenodd"
      />
    </svg>
  ),

  "📄": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z"
        clipRule="evenodd"
      />
    </svg>
  ),

  "◈": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z" />
    </svg>
  ),

  "⊞": (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z"
        clipRule="evenodd"
      />
    </svg>
  ),

  // Professional Profile icon
  "♙": (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      className="size-4.5"
    >
      <circle cx="10" cy="6.5" r="3.2" />
      <path d="M3.5 17a6.5 6.5 0 0113 0" />
    </svg>
  ),
};

export default function Sidebar({
  screen,
  role,
  email,
  onNavigate,
  onLogout,
  mobileOpen,
  onMobileClose,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || role === "admin"
  );

  const { alerts } = useData();

  const alertCount = alerts.items.filter(
    (a) => a.status === "open"
  ).length;

  return (<>
    {mobileOpen && <button aria-label="Close navigation" onClick={onMobileClose} className="fixed inset-0 z-40 bg-slate-950/45 lg:hidden" />}
    <aside
      className={`fixed inset-y-0 left-0 z-50 flex h-full flex-col shrink-0 transition-transform duration-300 lg:static lg:z-auto lg:translate-x-0 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
      style={{
        width: collapsed ? 64 : 220,
        background: "#0b1929",
        borderRight: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      {/* Logo + Collapse Toggle */}
      <div
        className={`flex border-b ${
          collapsed
            ? "flex-col items-center gap-3 px-2 py-4"
            : "items-center gap-2 px-3 py-4"
        }`}
        style={{ borderColor: "rgba(255,255,255,0.07)" }}
      >
        {/* The logo and the name take you to the Dashboard */}
        <button
          type="button"
          onClick={() => { onNavigate("dashboard"); onMobileClose(); }}
          title="Go to Dashboard"
          aria-label="Go to Dashboard"
          className="flex items-center gap-2 min-w-0 rounded-lg cursor-pointer transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <img
            src="/logo-256.png"
            alt=""
            className="shrink-0 object-contain"
            style={{
              width: collapsed ? 40 : 48,
              height: collapsed ? 40 : 48,
            }}
            draggable={false}
          />

          {!collapsed && (
            <span className="min-w-0 text-left">
              <span className="block text-white font-semibold text-sm leading-tight">
                SmartMaint AI
              </span>
            </span>
          )}
        </button>

        <button
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`hidden lg:flex shrink-0 size-10 rounded items-center justify-center transition-colors ${
            collapsed ? "" : "ml-auto"
          }`}
          style={{
            color: collapsed ? "#94a3b8" : "#64748b",
            background: collapsed
              ? "rgba(255,255,255,0.06)"
              : "transparent",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = "#e2e8f0";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = collapsed
              ? "#94a3b8"
              : "#64748b";
          }}
        >
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className="size-3.5"
          >
            {collapsed ? (
              <path
                fillRule="evenodd"
                d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                clipRule="evenodd"
              />
            ) : (
              <path
                fillRule="evenodd"
                d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            )}
          </svg>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto overflow-x-hidden">
        {visibleItems.map((item) => {
          const active = screen === item.id;

          return (
            <button
              key={item.id}
              onClick={() => { onNavigate(item.id); onMobileClose(); }}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-left transition-all duration-150 group relative ${
                collapsed ? "justify-center" : ""
              }`}
              style={{
                color: active ? "#ffffff" : "#94a3b8",
                background: active
                  ? "rgba(8,145,178,0.2)"
                  : "transparent",
              }}
              onMouseEnter={(e) => {
                if (!active) {
                  e.currentTarget.style.background =
                    "rgba(255,255,255,0.05)";
                }
              }}
              onMouseLeave={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "transparent";
                }
              }}
            >
              {/* Active indicator */}
              {active && (
                <span
                  className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-r"
                  style={{ background: "#06b6d4" }}
                />
              )}

              {/* Icon */}
              <span
                style={{
                  color: active ? "#06b6d4" : "inherit",
                }}
              >
                {ICON_SVG[item.icon]}
              </span>

              {/* Label */}
              {!collapsed && (
                <span className="text-sm font-medium">
                  {item.label}
                </span>
              )}

              {/* Alert count */}
              {!collapsed &&
                item.id === "alerts" &&
                alertCount > 0 && (
                  <span
                    className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                    style={{
                      background: "#ef4444",
                      color: "white",
                    }}
                  >
                    {alertCount}
                  </span>
                )}

              {/* Collapsed alert indicator */}
              {collapsed &&
                item.id === "alerts" &&
                alertCount > 0 && (
                  <span
                    className="absolute top-1 right-1 size-2 rounded-full"
                    style={{ background: "#ef4444" }}
                  />
                )}
            </button>
          );
        })}
      </nav>

      {/* User Profile + Logout */}
      <div
        className="border-t px-3 py-3"
        style={{ borderColor: "rgba(255,255,255,0.07)" }}
      >
        <div
          className={`flex items-center ${
            collapsed ? "flex-col gap-2.5" : "gap-2.5"
          }`}
        >
          {/* User Avatar */}
          <div
            className="shrink-0 size-7 rounded-full flex items-center justify-center text-xs font-semibold"
            style={{
              background: "#163260",
              color: "#06b6d4",
            }}
            title={
              collapsed
                ? email || (role === "admin" ? "Admin" : "Operator")
                : undefined
            }
          >
            {role === "admin" ? "AD" : "OP"}
          </div>

          {/* User Details */}
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div
                className="text-xs font-medium text-white truncate"
                title={email}
              >
                {email || (role === "admin" ? "Admin" : "Operator")}
              </div>

              <div
                className="text-[10px]"
                style={{ color: "#0891b2" }}
              >
                {role === "admin" ? "Admin" : "Operator"}
              </div>
            </div>
          )}

          {/* Logout */}
          <button
            onClick={onLogout}
            className="shrink-0 size-6 rounded flex items-center justify-center transition-colors"
            style={{ color: "#64748b" }}
            title="Sign out"
            aria-label="Sign out"
            onMouseEnter={(e) => {
              e.currentTarget.style.color = "#ef4444";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = "#64748b";
            }}
          >
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className="size-3.5"
            >
              <path
                fillRule="evenodd"
                d="M3 3a1 1 0 00-1 1v12a1 1 0 102 0V4a1 1 0 00-1-1zm10.293 9.293a1 1 0 001.414 1.414l3-3a1 1 0 000-1.414l-3-3a1 1 0 10-1.414 1.414L14.586 9H7a1 1 0 100 2h7.586l-1.293 1.293z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>
      </div>
    </aside>
  </>);
}