import { useState, type FormEvent } from "react";
import { useUsers } from "../hooks/useUsers";
import { useModelInsights } from "../hooks/useModelMetrics";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { featureLabel } from "../lib/format";
import { getSession } from "../lib/auth";
import type { Role, UserRecord } from "../types";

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
  const myEmail = getSession()?.email ?? null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const ok = await users.create({ email: email.trim(), password, role });
    if (ok) {
      setNotice(`User ${email.trim()} created.`);
      setEmail("");
      setPassword("");
    }
  };

  const handleToggle = async (u: UserRecord) => {
    setNotice(null);
    const next = u.is_active === false; // currently inactive -> activate
    const ok = await users.setActive(u.email, next);
    if (ok) setNotice(`${u.email} ${next ? "activated" : "deactivated"}.`);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setNotice(null);
    const target = deleteTarget;
    const ok = await users.remove(target);
    if (ok) setNotice(`User ${target} deleted.`);
    setDeleteTarget(null);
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

        {/* Users */}
        <Card title="User & Role Management" subtitle={users.data ? `${users.data.length} users` : undefined}>
          {users.error && <div className="p-5"><ErrorBlock message={users.error} onRetry={users.refresh} /></div>}
          {users.actionError && <div className="px-5 pt-4"><ErrorBlock message={users.actionError} /></div>}
          {notice && <div className="px-5 pt-4 text-xs font-medium" style={{ color: "#16a34a" }}>{notice}</div>}
          {users.loading && <LoadingBlock />}

          {users.data && (
            <div className="overflow-x-auto"><table className="min-w-[620px] w-full text-sm mt-2">
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  {["User", "Role", "Status", "Actions"].map(h => (
                    <th key={h} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.data.map(u => {
                  const active = u.is_active !== false;
                  const isMe = u.email === myEmail;
                  const busy = users.busyEmail === u.email;
                  return (
                    <tr key={u.email} className="border-b hover:bg-slate-50 transition-colors" style={{ borderColor: "#f1f5f9", opacity: active ? 1 : 0.7 }}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="size-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0" style={{ background: u.role === "admin" ? "rgba(8,145,178,0.15)" : "#f1f5f9", color: u.role === "admin" ? "#0891b2" : "#64748b" }}>
                            {u.email.slice(0, 2).toUpperCase()}
                          </div>
                          <span className="text-xs font-mono text-slate-700">{u.email}</span>
                          {isMe && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">You</span>}
                        </div>
                      </td>

                      <td className="px-5 py-3">
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full capitalize" style={{ background: u.role === "admin" ? "rgba(8,145,178,0.08)" : "#f1f5f9", color: u.role === "admin" ? "#0891b2" : "#64748b" }}>{u.role}</span>
                      </td>

                      <td className="px-5 py-3">
                        <span
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            background: active ? "rgba(34,197,94,0.1)" : "rgba(239,68,68,0.08)",
                            color: active ? "#16a34a" : "#dc2626",
                          }}
                        >
                          <span className="size-1.5 rounded-full" style={{ background: active ? "#22c55e" : "#ef4444" }} />
                          {active ? "Active" : "Inactive"}
                        </span>
                      </td>

                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isMe || busy}
                            onClick={() => void handleToggle(u)}
                            title={isMe ? "You cannot change your own status" : undefined}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{
                              color: active ? "#b45309" : "#16a34a",
                              background: active ? "rgba(245,158,11,0.1)" : "rgba(34,197,94,0.1)",
                            }}
                          >
                            {busy ? "Please wait…" : active ? "Deactivate" : "Activate"}
                          </button>

                          <button
                            type="button"
                            disabled={isMe || busy}
                            onClick={() => setDeleteTarget(u.email)}
                            title={isMe ? "You cannot delete your own account" : undefined}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{ color: "#dc2626", background: "rgba(220,38,38,0.08)" }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}

          <form onSubmit={handleCreate} className="p-5 border-t space-y-3" style={{ borderColor: "#f1f5f9" }}>
            <div className="text-xs font-semibold text-slate-700">Add a user</div>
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
            <p className="text-[11px] text-slate-400">
              Roles are enforced by the backend: operators cannot list or create users. Inactive users cannot sign in.
            </p>
          </form>
        </Card>

      </div>

      {/* Delete confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.5)" }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="p-6">
              <div className="size-11 rounded-full flex items-center justify-center mb-4" style={{ background: "rgba(220,38,38,0.08)" }}>
                <svg viewBox="0 0 20 20" fill="#dc2626" className="size-5">
                  <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
              </div>
              <h3 className="text-base font-semibold text-slate-800 mb-1">Delete this user?</h3>
              <p className="text-sm text-slate-500">
                <span className="font-mono text-slate-700 break-all">{deleteTarget}</span> will be removed permanently and can no longer sign in.
              </p>
            </div>
            <div className="px-6 py-4 border-t flex justify-end gap-3" style={{ borderColor: "#f1f5f9" }}>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={users.busyEmail === deleteTarget}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-60"
                style={{ background: "#dc2626" }}
              >
                {users.busyEmail === deleteTarget ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}