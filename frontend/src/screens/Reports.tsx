import { useState } from "react";
import { REPORTS, ANOMALY_TREND_24H } from "../data/mockData";
import { MACHINES } from "../data/mockData";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip } from "recharts";

export default function Reports() {
  const [showModal, setShowModal] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [reportType, setReportType] = useState("Weekly Operations Summary");
  const [dateFrom, setDateFrom] = useState("2026-08-25");
  const [dateTo, setDateTo] = useState("2026-09-02");
  const [machineFilter, setMachineFilter] = useState("all");

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-4">

        {/* Actions */}
        <div className="flex items-center justify-between">
          <p className="text-xs text-slate-500">{REPORTS.length} reports available</p>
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
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Report ID", "Type", "Date Range", "Machine Filter", "Generated", "Size", "Actions"].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {REPORTS.map(r => (
                <tr key={r.id} className="border-b transition-colors hover:bg-slate-50" style={{ borderColor: "#f1f5f9" }}>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700">{r.id}</td>
                  <td className="px-4 py-3 text-xs text-slate-800">{r.type}</td>
                  <td className="px-4 py-3 text-xs text-slate-500 font-mono">{r.dateRange}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{r.machineFilter}</td>
                  <td className="px-4 py-3 text-xs text-slate-400 font-mono">{r.generatedAt}</td>
                  <td className="px-4 py-3 text-xs text-slate-400 font-mono">{r.size}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setShowPreview(true)}
                        className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors"
                        style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
                        onMouseEnter={e => { e.currentTarget.style.background = "rgba(8,145,178,0.15)"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "rgba(8,145,178,0.08)"; }}
                      >Preview</button>
                      <button
                        className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors"
                        style={{ color: "#22c55e", background: "rgba(34,197,94,0.08)" }}
                        onMouseEnter={e => { e.currentTarget.style.background = "rgba(34,197,94,0.15)"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "rgba(34,197,94,0.08)"; }}
                      >↓ PDF</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>

      {/* Generate Report Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.5)" }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden">
            <div className="px-6 py-5 border-b flex items-center justify-between" style={{ borderColor: "#f1f5f9" }}>
              <h2 className="text-base font-semibold text-slate-800">Generate Report</h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                <svg viewBox="0 0 20 20" fill="currentColor" className="size-5">
                  <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                </svg>
              </button>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Report Type</label>
                <select value={reportType} onChange={e => setReportType(e.target.value)}
                  className="w-full text-sm border rounded-lg px-3 py-2 outline-none bg-white" style={{ borderColor: "#e2e8f0" }}>
                  {["Weekly Operations Summary", "Anomaly Incident Report", "Maintenance Forecast Report", "Model Performance Report"].map(t => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                  <option value="all">All Machines</option>
                  {["Zone A", "Zone B", "Zone C", "Zone D", "Zone E", "Zone F"].map(z => <option key={z}>{z}</option>)}
                  {MACHINES.slice(0, 10).map(m => <option key={m.id}>{m.id} — {m.name}</option>)}
                </select>
              </div>
            </div>
            <div className="px-6 py-4 border-t flex items-center justify-end gap-3" style={{ borderColor: "#f1f5f9" }}>
              <button onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100">Cancel</button>
              <button onClick={() => { setShowModal(false); }} className="px-5 py-2 rounded-lg text-sm font-semibold text-white" style={{ background: "linear-gradient(135deg, #0891b2, #0284c7)" }}>
                Generate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            {/* Report cover */}
            <div className="p-8 text-center border-b" style={{ background: "linear-gradient(135deg, #0b1929, #163260)", borderColor: "transparent" }}>
              <div className="text-white text-xl font-bold mb-1">PulseTrack</div>
              <div className="text-cyan-400 text-sm mb-6">Industrial Anomaly Monitoring System</div>
              <div className="text-white text-2xl font-semibold mb-2">Weekly Operations Summary</div>
              <div className="text-slate-400 text-sm">Period: Aug 25 – Sep 01, 2026 · All Machines</div>
              <div className="text-slate-500 text-xs mt-2 font-mono">Generated: 2026-09-01 08:00 UTC · Report ID: RPT-001</div>
            </div>
            {/* Executive summary */}
            <div className="p-6 border-b" style={{ borderColor: "#f1f5f9" }}>
              <h3 className="text-sm font-bold text-slate-800 mb-3 uppercase tracking-wide">Executive Summary</h3>
              <div className="grid grid-cols-4 gap-4 mb-4">
                {[["50", "Total Machines"],["31", "Running Normal"],["4", "Active Alerts"],["5", "Maintenance Due"]].map(([v,l]) => (
                  <div key={l} className="text-center p-3 rounded-lg" style={{ background: "#f8fafc" }}>
                    <div className="text-xl font-bold text-slate-800">{v}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{l}</div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Fleet performance remained within acceptable parameters for the majority of the reporting period. Two critical anomaly events were detected — Turbine Unit MCH-007 and Hydraulic Press MCH-023 — requiring immediate attention. Predictive models achieved 94.1% recall with domain adaptation active.
              </p>
            </div>
            {/* Trend chart */}
            <div className="p-6 border-b" style={{ borderColor: "#f1f5f9" }}>
              <h3 className="text-sm font-bold text-slate-800 mb-3 uppercase tracking-wide">24-Hour Anomaly Trend</h3>
              <div style={{ height: 120 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ANOMALY_TREND_24H.slice(8, 20)} margin={{ top: 0, right: 0, bottom: 0, left: -25 }}>
                    <CartesianGrid vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="hour" tick={{ fontSize: 9, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 9, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
                    <Bar dataKey="anomalies" fill="#ef4444" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            {/* Machine table (sample) */}
            <div className="p-6 border-b" style={{ borderColor: "#f1f5f9" }}>
              <h3 className="text-sm font-bold text-slate-800 mb-3 uppercase tracking-wide">Machine Status Summary</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
                    {["ID", "Name", "Status", "Anomaly Score", "Last Anomaly"].map(h => (
                      <th key={h} className="py-2 text-left font-semibold text-slate-400 pr-4">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MACHINES.slice(0, 8).map(m => (
                    <tr key={m.id} style={{ borderBottom: "1px solid #f8fafc" }}>
                      <td className="py-1.5 font-mono font-semibold text-slate-700 pr-4">{m.id}</td>
                      <td className="py-1.5 text-slate-600 pr-4">{m.name}</td>
                      <td className="py-1.5 pr-4">
                        <span className="capitalize text-xs font-medium" style={{ color: m.status === "normal" ? "#22c55e" : m.status === "warning" ? "#f59e0b" : m.status === "critical" ? "#ef4444" : "#94a3b8" }}>{m.status}</span>
                      </td>
                      <td className="py-1.5 font-mono pr-4" style={{ color: m.anomalyScore > 0.7 ? "#ef4444" : m.anomalyScore > 0.4 ? "#f59e0b" : "#22c55e" }}>{(m.anomalyScore * 100).toFixed(0)}%</td>
                      <td className="py-1.5 text-slate-400">{m.lastReading}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Recommendations */}
            <div className="p-6">
              <h3 className="text-sm font-bold text-slate-800 mb-3 uppercase tracking-wide">Recommendations</h3>
              {[
                "Schedule immediate maintenance for MCH-007 (Turbine Unit) — bearing replacement required within 48 hours.",
                "Review hydraulic seal integrity for MCH-023 — pressure anomaly pattern indicates imminent seal failure.",
                "Increase monitoring frequency for Zone A machines — elevated ambient temperature detected.",
              ].map((r, i) => (
                <div key={i} className="flex gap-2.5 mb-2">
                  <span className="size-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5" style={{ background: "#0891b2", color: "white" }}>{i + 1}</span>
                  <p className="text-xs text-slate-600 leading-relaxed">{r}</p>
                </div>
              ))}
            </div>
            <div className="px-6 py-4 border-t flex justify-end gap-3" style={{ borderColor: "#f1f5f9" }}>
              <button onClick={() => setShowPreview(false)} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors">Close</button>
              <button className="px-4 py-2 rounded-lg text-sm font-semibold text-white" style={{ background: "#0891b2" }}>↓ Download PDF</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
