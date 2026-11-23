import { useState } from "react";
import { useReports } from "../hooks/useReports";
import { useData } from "../context/DataContext";
import { api, ApiError } from "../lib/api";
import { downloadReportPdf } from "../lib/reportPdf";
import { fmtDateTime } from "../lib/format";
import type { Report, ReportContent } from "../types";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip } from "recharts";

const REPORT_TYPES = ["Weekly Operations Summary", "Anomaly Incident Report", "Maintenance Forecast Report", "Model Performance Report"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-08-25" -> "Aug 25, 2026" */
function prettyDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? `${MONTHS[m - 1]} ${String(d).padStart(2, "0")}, ${y}` : iso;
}

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const COLORS = { normal: "#22c55e", warning: "#f59e0b", critical: "#ef4444", info: "#06b6d4", high: "#ef4444", medium: "#f59e0b", low: "#06b6d4", open: "#ef4444", acknowledged: "#f59e0b", resolved: "#22c55e", pending: "#f59e0b", scheduled: "#06b6d4", completed: "#22c55e", idle: "#94a3b8" } as Record<string, string>;

function CountChart({ title, counts }: { title: string; counts: Record<string, number> }) {
  const data = Object.entries(counts).map(([name, value]) => ({ name, value }));
  return (
    <div>
      <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">{title}</div>
      {data.length === 0 ? (
        <div className="text-xs text-slate-400 py-6 text-center">No data</div>
      ) : (
        <div style={{ height: 110 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: -25 }}>
              <CartesianGrid vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 9, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fontSize: 9, fill: "#94a3b8" }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" radius={[2, 2, 0, 0]} fill="#0891b2" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export default function Reports() {
  const { machines } = useData();
  const { data, error, loading, refresh, creating, actionError, create } = useReports();
  const reports: Report[] = data ?? [];

  const [showModal, setShowModal] = useState(false);
  const [reportType, setReportType] = useState(REPORT_TYPES[0]);
  const [dateFrom, setDateFrom] = useState(daysAgo(7));
  const [dateTo, setDateTo] = useState(today());
  const [machineFilter, setMachineFilter] = useState("All Machines");

  const [preview, setPreview] = useState<{ report: Report; content: ReportContent } | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleGenerate = async () => {
    const ok = await create({
      type: reportType,
      dateRange: `${prettyDate(dateFrom)} – ${prettyDate(dateTo)}`,
      machineFilter,
    });
    if (ok) setShowModal(false);
  };

  const openPreview = async (report: Report) => {
    setBusyId(report.id);
    setRowError(null);
    try {
      setPreview({ report, content: await api.reportContent(report.id) });
    } catch (err) {
      setRowError(err instanceof ApiError ? err.message : "Could not open the report.");
    } finally {
      setBusyId(null);
    }
  };

  /** Builds and downloads the PDF. Reuses already-loaded content when available (preview modal). */
  const downloadPdf = async (report: Report, content?: ReportContent) => {
    setBusyId(report.id);
    setRowError(null);
    try {
      const data = content ?? (await api.reportContent(report.id));
      downloadReportPdf(data);
    } catch (err) {
      setRowError(err instanceof ApiError ? err.message : "Could not generate the PDF.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-4">

        {error && <ErrorBlock message={error} onRetry={refresh} />}
        {rowError && <ErrorBlock message={rowError} />}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">{reports.length} {reports.length === 1 ? "report" : "reports"} available</p>
          <button
            onClick={() => setShowModal(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-all"
            style={{ background: "linear-gradient(135deg, #0891b2, #0284c7)" }}
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="size-4">
              <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
            </svg>
            Generate Report
          </button>
        </div>

        {/* Reports table */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="overflow-x-auto"><table className="min-w-[760px] w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Report ID", "Type", "Date Range", "Machine Filter", "Generated (UTC)", "Actions"].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reports.map(r => (
                <tr key={r.id} className="border-b transition-colors hover:bg-slate-50" style={{ borderColor: "#f1f5f9" }}>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700">{r.id}</td>
                  <td className="px-4 py-3 text-xs text-slate-800">{r.type}</td>
                  <td className="px-4 py-3 text-xs text-slate-500 font-mono">{r.dateRange}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{r.machineFilter}</td>
                  <td className="px-4 py-3 text-xs text-slate-400 font-mono">{fmtDateTime(r.generatedAt)}</td>
                  <td className="px-4 py-3">
                    {r.status === "generating" ? (
                      <span className="text-[11px] font-medium px-2.5 py-1 rounded-md" style={{ color: "#f59e0b", background: "rgba(245,158,11,0.1)" }}>Generating…</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          disabled={busyId === r.id}
                          onClick={() => void openPreview(r)}
                          className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors disabled:opacity-60"
                          style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
                        >Preview</button>
                        <button
                          disabled={busyId === r.id}
                          onClick={() => void downloadPdf(r)}
                          className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors disabled:opacity-60"
                          style={{ color: "#dc2626", background: "rgba(220,38,38,0.08)" }}
                        >{busyId === r.id ? "Preparing…" : "↓ PDF"}</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {loading && reports.length === 0 && <LoadingBlock label="Loading reports..." />}
          {!loading && reports.length === 0 && <div className="py-10 text-center text-sm text-slate-400">No reports yet. Click “Generate Report”.</div>}
        </div>
      </div>

      {/* Generate Report Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" style={{ background: "rgba(0,0,0,0.5)" }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="px-4 sm:px-6 py-4 sm:py-5 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9" }}>
              <h2 className="text-base font-semibold text-slate-800">Generate Report</h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 transition-colors" aria-label="Close">
                <svg viewBox="0 0 20 20" fill="currentColor" className="size-5">
                  <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                </svg>
              </button>
            </div>
            <div className="px-4 sm:px-6 py-4 sm:py-5 space-y-4">
              {actionError && <ErrorBlock message={actionError} />}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Report Type</label>
                <select value={reportType} onChange={e => setReportType(e.target.value)}
                  className="w-full text-sm border rounded-lg px-3 py-2 outline-none bg-white" style={{ borderColor: "#e2e8f0" }}>
                  {REPORT_TYPES.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">Date From</label>
                  <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
                    className="w-full text-sm border rounded-lg px-3 py-2 outline-none" style={{ borderColor: "#e2e8f0" }} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">Date To</label>
                  <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
                    className="w-full text-sm border rounded-lg px-3 py-2 outline-none" style={{ borderColor: "#e2e8f0" }} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Machine Filter</label>
                <select value={machineFilter} onChange={e => setMachineFilter(e.target.value)}
                  className="w-full text-sm border rounded-lg px-3 py-2 outline-none bg-white" style={{ borderColor: "#e2e8f0" }}>
                  <option>All Machines</option>
                  <option>Source Domain</option>
                  <option>Target Domain</option>
                  {machines.items.map(m => <option key={m.id}>{m.id} — {m.name}</option>)}
                </select>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                The report is a snapshot of the current machine status, alerts and maintenance items for the chosen machines.
                The date range is stored as a label and does not filter the data.
              </p>
            </div>
            <div className="px-4 sm:px-6 py-4 border-t flex flex-wrap items-center justify-end gap-3" style={{ borderColor: "#f1f5f9" }}>
              <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100">Cancel</button>
              <button onClick={() => void handleGenerate()} disabled={creating} className="px-5 py-2 rounded-lg text-sm font-semibold text-white" style={{ background: "linear-gradient(135deg, #0891b2, #0284c7)", opacity: creating ? 0.7 : 1 }}>
                {creating ? "Generating…" : "Generate"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report preview (the real report content from the backend) */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-4 sm:p-8 text-center border-b" style={{ background: "linear-gradient(135deg, #0b1929, #163260)", borderColor: "transparent" }}>
              <div className="text-white text-xl font-bold mb-1">SmartMaint AI</div>
              <div className="text-cyan-400 text-sm mb-6">Predictive Maintenance Report</div>
              <div className="text-white text-2xl font-semibold mb-2">{preview.content.report.type}</div>
              <div className="text-slate-400 text-sm">Period label: {preview.content.report.dateRange} · {preview.content.report.machineFilter}</div>
              <div className="text-slate-500 text-xs mt-2 font-mono">Generated: {preview.content.generatedAt} UTC · Report ID: {preview.content.report.id}</div>
            </div>

            <div className="p-4 sm:p-6 border-b" style={{ borderColor: "#f1f5f9" }}>
              <h3 className="text-sm font-bold text-slate-800 mb-3 uppercase tracking-wide">Summary</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-4">
                {[
                  [preview.content.machines.total, "Machines"],
                  [preview.content.alerts.total, "Alerts"],
                  [preview.content.maintenance.total, "Maintenance items"],
                ].map(([v, l]) => (
                  <div key={String(l)} className="text-center p-3 rounded-lg" style={{ background: "#f8fafc" }}>
                    <div className="text-xl font-bold text-slate-800">{v}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{l}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
                {Object.entries(preview.content.machines.byStatus).map(([k, v]) => (
                  <span key={k} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: COLORS[k] ?? "#94a3b8" }} />{v} {k}</span>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-6 border-b grid grid-cols-1 sm:grid-cols-2 gap-5" style={{ borderColor: "#f1f5f9" }}>
              <CountChart title="Alerts by severity" counts={preview.content.alerts.bySeverity} />
              <CountChart title="Alerts by status" counts={preview.content.alerts.byStatus} />
              <CountChart title="Maintenance by risk" counts={preview.content.maintenance.byRisk} />
              <CountChart title="Maintenance by status" counts={preview.content.maintenance.byStatus} />
            </div>

            <div className="p-4 sm:p-6">
              <p className="text-[11px] leading-relaxed text-slate-400">{preview.content.note}</p>
            </div>
            <div className="px-4 sm:px-6 py-4 border-t flex flex-wrap justify-end gap-3" style={{ borderColor: "#f1f5f9" }}>
              <button onClick={() => setPreview(null)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors">Close</button>
              <button
                disabled={busyId === preview.report.id}
                onClick={() => void downloadPdf(preview.report, preview.content)}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-60"
                style={{ background: "#0891b2" }}
              >
                {busyId === preview.report.id ? "Preparing…" : "↓ Download PDF"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
