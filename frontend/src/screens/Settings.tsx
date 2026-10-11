import { useState } from "react";

const INITIAL_USERS = [
  { id: 1, name: "Alice Chen",    email: "a.chen@plant.io",   role: "admin" as const,    active: true },
  { id: 2, name: "Marcus Webb",  email: "m.webb@plant.io",    role: "operator" as const, active: true },
  { id: 3, name: "Priya Rao",    email: "p.rao@plant.io",     role: "operator" as const, active: true },
  { id: 4, name: "James Okoye",  email: "j.okoye@plant.io",   role: "admin" as const,    active: false },
  { id: 5, name: "Sandra Liu",   email: "s.liu@plant.io",     role: "operator" as const, active: true },
];

export default function Settings() {
  const [tempThresholdWarn, setTempThresholdWarn] = useState(75);
  const [tempThresholdCrit, setTempThresholdCrit] = useState(90);
  const [anomalyThreshold, setAnomalyThreshold] = useState(40);
  const [vibThreshold, setVibThreshold] = useState(5);
  const [users, setUsers] = useState(INITIAL_USERS);
  const [notifs, setNotifs] = useState({
    emailCritical: true,
    emailWarning: false,
    smsCritical: true,
    maintenanceDue: true,
    modelDrift: false,
    weeklyReport: true,
  });

  const toggleRole = (id: number) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, role: u.role === "admin" ? "operator" : "admin" } : u));
  };
  const toggleActive = (id: number) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, active: !u.active } : u));
  };

  const ThresholdSlider = ({ label, value, min, max, unit, onChange, warnColor }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void; warnColor?: string }) => (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-medium text-slate-700">{label}</label>
        <span className="font-mono text-sm font-bold" style={{ color: warnColor ?? "#0891b2" }}>{value}{unit}</span>
      </div>
      <input
        type="range" min={min} max={max} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
        style={{ background: `linear-gradient(to right, ${warnColor ?? "#0891b2"} 0%, ${warnColor ?? "#0891b2"} ${((value - min) / (max - min)) * 100}%, #e2e8f0 ${((value - min) / (max - min)) * 100}%, #e2e8f0 100%)` }}
      />
      <div className="flex justify-between text-[10px] text-slate-400 mt-1">
        <span>{min}{unit}</span><span>{max}{unit}</span>
      </div>
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[900px] mx-auto space-y-5">

        {/* Thresholds */}
        <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Alert Thresholds</h2>
            <p className="text-xs text-slate-400 mt-0.5">Adjust sensor and model thresholds for anomaly detection</p>
          </div>
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <ThresholdSlider label="Temperature Warning" value={tempThresholdWarn} min={50} max={85} unit="°C" onChange={setTempThresholdWarn} warnColor="#f59e0b" />
            <ThresholdSlider label="Temperature Critical" value={tempThresholdCrit} min={70} max={110} unit="°C" onChange={setTempThresholdCrit} warnColor="#ef4444" />
            <ThresholdSlider label="Anomaly Score Threshold" value={anomalyThreshold} min={10} max={80} unit="%" onChange={setAnomalyThreshold} warnColor="#0891b2" />
            <ThresholdSlider label="Vibration Warning" value={vibThreshold} min={1} max={12} unit=" mm/s" onChange={setVibThreshold} warnColor="#f59e0b" />
          </div>
          <div className="px-5 pb-4">
            <button className="px-4 py-2 rounded-lg text-sm font-semibold text-white transition-opacity hover:opacity-90" style={{ background: "#0891b2" }}>
              Save Thresholds
            </button>
          </div>
        </div>

        {/* Notifications */}
        <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Notification Settings</h2>
          </div>
          <div className="p-5 space-y-0 divide-y" style={{ borderColor: "#f8fafc" }}>
            {([
              { key: "emailCritical", label: "Email on Critical Alerts", desc: "Immediate email when anomaly score > critical threshold" },
              { key: "emailWarning",  label: "Email on Warnings",         desc: "Email when anomaly score enters warning zone" },
              { key: "smsCritical",   label: "SMS on Critical Alerts",    desc: "SMS to on-call engineers for critical events" },
              { key: "maintenanceDue",label: "Maintenance Due Reminders", desc: "Alert 48h and 24h before scheduled maintenance" },
              { key: "modelDrift",    label: "Model Drift Alerts",        desc: "Alert when model performance degrades beyond threshold" },
              { key: "weeklyReport",  label: "Weekly Report Email",       desc: "Automated weekly summary every Monday 08:00" },
            ] as { key: keyof typeof notifs; label: string; desc: string }[]).map(n => (
              <div key={n.key} className="flex items-center justify-between py-3">
                <div>
                  <div className="text-xs font-medium text-slate-800">{n.label}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{n.desc}</div>
                </div>
                <button
                  onClick={() => setNotifs(prev => ({ ...prev, [n.key]: !prev[n.key] }))}
                  className="shrink-0 relative w-10 h-5 rounded-full transition-all duration-200"
                  style={{ background: notifs[n.key] ? "#0891b2" : "#e2e8f0" }}
                >
                  <span
                    className="absolute top-0.5 size-4 rounded-full bg-white shadow transition-all duration-200"
                    style={{ left: notifs[n.key] ? "calc(100% - 18px)" : "2px" }}
                  />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* User management */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9" }}>
            <div>
              <h2 className="text-sm font-semibold text-slate-800">User & Role Management</h2>
              <p className="text-xs text-slate-400 mt-0.5">{users.filter(u => u.active).length} active users</p>
            </div>
            <button className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white" style={{ background: "#0891b2" }}>
              + Invite User
            </button>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["User", "Email", "Role", "Status", "Actions"].map(h => (
                  <th key={h} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} className="border-b hover:bg-slate-50 transition-colors" style={{ borderColor: "#f1f5f9", opacity: u.active ? 1 : 0.55 }}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="size-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0" style={{ background: u.role === "admin" ? "rgba(8,145,178,0.15)" : "#f1f5f9", color: u.role === "admin" ? "#0891b2" : "#64748b" }}>
                        {u.name.split(" ").map(n => n[0]).join("")}
                      </div>
                      <span className="text-xs font-medium text-slate-800">{u.name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500 font-mono">{u.email}</td>
                  <td className="px-5 py-3">
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full capitalize" style={{
                      background: u.role === "admin" ? "rgba(8,145,178,0.08)" : "#f1f5f9",
                      color: u.role === "admin" ? "#0891b2" : "#64748b",
                    }}>{u.role}</span>
                  </td>
                  <td className="px-5 py-3">
                    <span className="text-xs font-medium" style={{ color: u.active ? "#22c55e" : "#94a3b8" }}>
                      {u.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <button onClick={() => toggleRole(u.id)} className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors" style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}>
                        Toggle Role
                      </button>
                      <button onClick={() => toggleActive(u.id)} className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors" style={{ color: u.active ? "#ef4444" : "#22c55e", background: u.active ? "rgba(239,68,68,0.08)" : "rgba(34,197,94,0.08)" }}>
                        {u.active ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>
    </div>
  );
}
