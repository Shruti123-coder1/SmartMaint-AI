import { useState } from "react";
import type { Role } from "../types";

interface LoginProps {
  onLogin: (role: Role) => void;
}

export default function Login({ onLogin }: LoginProps) {
  const [selectedRole, setSelectedRole] = useState<Role>("operator");
  const [loading, setLoading] = useState(false);

  const handleLogin = () => {
    setLoading(true);
    setTimeout(() => { setLoading(false); onLogin(selectedRole); }, 800);
  };

  return (
    <div className="min-h-screen flex" style={{ background: "#0b1929" }}>
      {/* Left panel */}
      <div className="hidden lg:flex flex-col justify-between w-[440px] shrink-0 p-12" style={{ background: "#050e1a", borderRight: "1px solid rgba(255,255,255,0.06)" }}>
        <div>
          <div className="flex items-center gap-3 mb-14">
            <div className="size-10 rounded-xl flex items-center justify-center" style={{ background: "linear-gradient(135deg, #0891b2, #06b6d4)" }}>
              <svg viewBox="0 0 20 20" fill="white" className="size-5">
                <path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z" />
              </svg>
            </div>
            <div>
              <div className="text-white font-bold text-lg leading-none">PulseTrack</div>
              <div className="text-xs mt-0.5" style={{ color: "#0891b2" }}>Anomaly Monitoring System</div>
            </div>
          </div>

          <h2 className="text-white text-2xl font-semibold mb-3 leading-snug">Smart Predictive<br />Maintenance Console</h2>
          <p className="text-sm leading-relaxed" style={{ color: "#64748b" }}>
            Domain-adaptive anomaly detection across 50 industrial IoT machines. Real-time sensor fusion with predictive failure modeling.
          </p>

          <div className="mt-10 space-y-4">
            {[
              { label: "50 Machines Monitored", value: "Live", color: "#22c55e" },
              { label: "Anomaly Detection Accuracy", value: "94.1%", color: "#06b6d4" },
              { label: "False Alarm Rate", value: "11.3%", color: "#f59e0b" },
              { label: "Active Alerts", value: "4 Open", color: "#ef4444" },
            ].map(stat => (
              <div key={stat.label} className="flex items-center justify-between py-2 border-b" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
                <span className="text-xs" style={{ color: "#64748b" }}>{stat.label}</span>
                <span className="text-xs font-semibold font-mono" style={{ color: stat.color }}>{stat.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="text-[11px]" style={{ color: "#334155" }}>
          © 2026 PulseTrack Industrial · v2.4.1
        </div>
      </div>

      {/* Right panel — login form */}
      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          {/* Mobile logo */}
          <div className="flex items-center gap-2.5 mb-10 lg:hidden">
            <div className="size-9 rounded-xl flex items-center justify-center" style={{ background: "linear-gradient(135deg, #0891b2, #06b6d4)" }}>
              <svg viewBox="0 0 20 20" fill="white" className="size-4.5">
                <path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z" />
              </svg>
            </div>
            <span className="text-white font-bold text-lg">PulseTrack</span>
          </div>

          <h1 className="text-2xl font-semibold text-white mb-1.5">Sign in</h1>
          <p className="text-sm mb-8" style={{ color: "#64748b" }}>Select your access role to continue</p>

          {/* Role selector */}
          <div className="mb-6">
            <label className="block text-xs font-medium mb-2" style={{ color: "#94a3b8" }}>Access Role</label>
            <div className="grid grid-cols-2 gap-2">
              {(["operator", "admin"] as Role[]).map(r => (
                <button
                  key={r}
                  onClick={() => setSelectedRole(r)}
                  className="relative flex flex-col items-start p-4 rounded-xl border transition-all duration-150"
                  style={{
                    borderColor: selectedRole === r ? "#0891b2" : "rgba(255,255,255,0.08)",
                    background: selectedRole === r ? "rgba(8,145,178,0.1)" : "rgba(255,255,255,0.03)",
                  }}
                >
                  <div className="size-8 rounded-lg flex items-center justify-center mb-2.5" style={{ background: selectedRole === r ? "rgba(8,145,178,0.2)" : "rgba(255,255,255,0.05)" }}>
                    {r === "operator"
                      ? <svg viewBox="0 0 20 20" fill="currentColor" className="size-4" style={{ color: selectedRole === r ? "#06b6d4" : "#64748b" }}>
                          <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd" />
                        </svg>
                      : <svg viewBox="0 0 20 20" fill="currentColor" className="size-4" style={{ color: selectedRole === r ? "#06b6d4" : "#64748b" }}>
                          <path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </svg>
                    }
                  </div>
                  <div className="text-xs font-semibold capitalize" style={{ color: selectedRole === r ? "#e2e8f0" : "#94a3b8" }}>{r}</div>
                  <div className="text-[10px] mt-0.5" style={{ color: selectedRole === r ? "#64748b" : "#475569" }}>
                    {r === "operator" ? "View-only access" : "Full system access"}
                  </div>
                  {selectedRole === r && (
                    <span className="absolute top-2 right-2 size-4 rounded-full flex items-center justify-center" style={{ background: "#0891b2" }}>
                      <svg viewBox="0 0 12 12" fill="white" className="size-2.5">
                        <path fillRule="evenodd" d="M10 2.5L4.5 8 2 5.5l-.7.7L4.5 9.4l6.2-6.2L10 2.5z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Credentials note */}
          <div className="mb-5 px-3.5 py-3 rounded-lg text-xs" style={{ background: "rgba(255,255,255,0.04)", color: "#64748b", border: "1px solid rgba(255,255,255,0.06)" }}>
            Demo mode — no credentials required. Role determines feature access.
          </div>

          <button
            onClick={handleLogin}
            disabled={loading}
            className="w-full py-3 rounded-xl text-sm font-semibold text-white transition-all duration-150"
            style={{ background: loading ? "#0e6b8a" : "linear-gradient(135deg, #0891b2, #0284c7)", opacity: loading ? 0.8 : 1 }}
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="animate-spin size-4" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Authenticating…
              </span>
            ) : `Sign in as ${selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
