import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useUsers } from "../hooks/useUsers";
import { useModelInsights } from "../hooks/useModelMetrics";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { featureLabel } from "../lib/format";
import type { HealthInfo, Role } from "../types";

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
      <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export default function Settings() {
  const users = useUsers();
  const insights = useModelInsights();
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    api.health().then(setHealth).catch((err: Error) => setHealthError(err.message));
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreated(null);
    const ok = await users.create({ email: email.trim(), password, role });
    if (ok) {
      setCreated(`User ${email.trim()} created.`);
      setEmail("");
      setPassword("");
    }
  };

  const t = insights.data?.thresholds;
  const w = insights.data?.fusion_weights;

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[900px] mx-auto space-y-5">

        {/* Model thresholds (read-only) */}
        <Card title="Model Thresholds" subtitle="Calibrated by the training notebook - read-only here">
          {insights.error && <div className="p-5"><ErrorBlock message={insights.error} onRetry={insights.refresh} /></div>}
          {insights.loading && <LoadingBlock />}
          {t && w && insights.data && (
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
              <div>
                <div className="text-slate-400 mb-1">Warning threshold (anomaly score)</div>
                <div className="font-mono text-lg font-bold" style={{ color: "#f59e0b" }}>{t.warning.toFixed(3)}</div>
              </div>
              <div>
                <div className="text-slate-400 mb-1">Critical threshold (anomaly score)</div>
                <div className="font-mono text-lg font-bold" style={{ color: "#ef4444" }}>{t.critical.toFixed(3)}</div>
              </div>
              <div>
                <div className="text-slate-400 mb-1">Score fusion</div>
                <div className="font-mono text-slate-700">{w.dae} × DAE + {w.gru} × GRU (sequence of {insights.data.sequence_length} readings)</div>
              </div>
              <div>
                <div className="text-slate-400 mb-1">Sensors used by the model</div>
                <div className="text-slate-700">{insights.data.features.map(featureLabel).join(", ")}</div>
              </div>
              <p className="sm:col-span-2 text-[11px] leading-relaxed text-slate-400">
                The score is the denoising autoencoder's reconstruction error (and the GRU's temporal error) divided by a scale learned from
                normal data. Changing the thresholds means recalibrating the model in the notebook and re-exporting it.
              </p>
            </div>
          )}
        </Card>

        {/* System status */}
        <Card title="System Status" subtitle="Live check of the backend (GET /health)">
          <div className="p-5 text-xs space-y-2">
            {healthError && <ErrorBlock message={healthError} />}
            {health && (
              <>
                <div className="flex items-center justify-between"><span className="text-slate-600">Backend</span><span className="font-semibold" style={{ color: "#22c55e" }}>{health.status}</span></div>
                <div className="flex items-center justify-between"><span className="text-slate-600">MongoDB</span><span className="font-semibold" style={{ color: health.mongodb_connected ? "#22c55e" : "#ef4444" }}>{health.mongodb_connected ? "connected" : "not connected"}</span></div>
                <div className="flex items-center justify-between"><span className="text-slate-600">ML models</span><span className="font-semibold" style={{ color: health.ml_artifacts_loaded ? "#22c55e" : "#ef4444" }}>{health.ml_artifacts_loaded ? "loaded" : "not loaded"}</span></div>
              </>
            )}
            <p className="pt-2 text-[11px] leading-relaxed text-slate-400">
              The Live Monitor replays rows of the dataset as a live feed (timestamps are the current time); it is not connected to physical sensors.
            </p>
          </div>
        </Card>

        {/* Users */}
        <Card title="User & Role Management" subtitle={users.data ? `${users.data.length} users` : undefined}>
          {users.error && <div className="p-5"><ErrorBlock message={users.error} onRetry={users.refresh} /></div>}
          {users.loading && <LoadingBlock />}
          {users.data && (
            <div className="overflow-x-auto"><table className="min-w-[420px] w-full text-sm">
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  {["User", "Role"].map(h => (
                    <th key={h} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.data.map(u => (
                  <tr key={u.email} className="border-b hover:bg-slate-50 transition-colors" style={{ borderColor: "#f1f5f9" }}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="size-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0" style={{ background: u.role === "admin" ? "rgba(8,145,178,0.15)" : "#f1f5f9", color: u.role === "admin" ? "#0891b2" : "#64748b" }}>
                          {u.email.slice(0, 2).toUpperCase()}
                        </div>
                        <span className="text-xs font-mono text-slate-700">{u.email}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full capitalize" style={{ background: u.role === "admin" ? "rgba(8,145,178,0.08)" : "#f1f5f9", color: u.role === "admin" ? "#0891b2" : "#64748b" }}>{u.role}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}

          <form onSubmit={handleCreate} className="p-5 border-t space-y-3" style={{ borderColor: "#f1f5f9" }}>
            <div className="text-xs font-semibold text-slate-700">Add a user</div>
            {users.actionError && <ErrorBlock message={users.actionError} />}
            {created && <div className="text-xs font-medium" style={{ color: "#22c55e" }}>{created}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_130px_auto] gap-3 items-end">
              <div>
                <label htmlFor="new-email" className="block text-[11px] text-slate-500 mb-1">Email</label>
                <input id="new-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} className="w-full text-sm border rounded-lg px-3 py-2 outline-none" style={{ borderColor: "#e2e8f0" }} />
              </div>
              <div>
                <label htmlFor="new-password" className="block text-[11px] text-slate-500 mb-1">Password (min. 6)</label>
                <input id="new-password" type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} className="w-full text-sm border rounded-lg px-3 py-2 outline-none" style={{ borderColor: "#e2e8f0" }} />
              </div>
              <div>
                <label htmlFor="new-role" className="block text-[11px] text-slate-500 mb-1">Role</label>
                <select id="new-role" value={role} onChange={e => setRole(e.target.value as Role)} className="w-full text-sm border rounded-lg px-3 py-2 outline-none bg-white" style={{ borderColor: "#e2e8f0" }}>
                  <option value="operator">operator</option>
                  <option value="admin">admin</option>
                </select>
              </div>
              <button type="submit" disabled={users.saving} className="px-4 py-2 rounded-lg text-sm font-semibold text-white" style={{ background: "#0891b2", opacity: users.saving ? 0.7 : 1 }}>
                {users.saving ? "Adding…" : "Add user"}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">Roles are enforced by the backend: operators cannot list or create users.</p>
          </form>
        </Card>

      </div>
    </div>
  );
}
