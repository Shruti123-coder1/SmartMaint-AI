import { MODEL_METRICS } from "../data/mockData";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell,
} from "recharts";

const METRIC_DESCRIPTIONS: Record<string, string> = {
  "Recall": "Proportion of actual anomalies correctly identified. Higher is better.",
  "Specificity": "Proportion of true normals correctly identified. Higher is better.",
  "MCC": "Matthews Correlation Coefficient — balanced metric for imbalanced classes. Range: −1 to +1.",
  "PR-AUC": "Area Under Precision-Recall Curve. High value indicates strong detection at varied thresholds.",
  "False Alarm Rate": "Rate of normal events incorrectly flagged as anomalous. Lower is better.",
};

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-xs shadow-xl">
      <div className="font-semibold text-white mb-2">{label}</div>
      {payload.map((p: any) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: p.color }} />
            <span className="text-slate-400">{p.name}</span>
          </span>
          <span className="font-mono font-semibold" style={{ color: p.color }}>{(p.value * 100).toFixed(1)}%</span>
        </div>
      ))}
      {payload.length === 2 && (
        <div className="mt-1.5 pt-1.5 border-t border-slate-700 text-slate-400">
          Δ <span className="font-mono text-emerald-400">+{((payload[0].value - payload[1].value) * 100).toFixed(1)}%</span> with DA
        </div>
      )}
    </div>
  );
};

export default function ModelInsights() {
  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-5">

        {/* Domain-shift callout */}
        <div className="rounded-xl border-l-4 px-5 py-4" style={{ background: "rgba(8,145,178,0.06)", borderColor: "#0891b2" }}>
          <div className="flex items-start gap-3">
            <svg viewBox="0 0 20 20" fill="currentColor" className="size-5 shrink-0 mt-0.5" style={{ color: "#0891b2" }}>
              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
            </svg>
            <div>
              <div className="text-sm font-semibold mb-1" style={{ color: "#0b1929" }}>Domain Adaptation Methodology</div>
              <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                PulseTrack employs <strong>Domain-Adaptive (DA) anomaly detection</strong> to handle distribution shift across machine types, operating conditions, and sensor drift over time. The DA model uses adversarial feature alignment to project source-domain training data and target-domain sensor readings into a shared latent space — reducing domain discrepancy while preserving anomaly-discriminative features. Results below compare DA-enabled vs. baseline (no adaptation) performance across key evaluation metrics on held-out industrial test data.
              </p>
            </div>
          </div>
        </div>

        {/* Bar chart */}
        <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Performance Comparison: With DA vs. Without DA</h2>
            <p className="text-xs text-slate-400 mt-0.5">Held-out industrial test set · 50-machine fleet · n=2,840 anomaly events</p>
          </div>
          <div className="p-5" style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={MODEL_METRICS} margin={{ top: 10, right: 20, bottom: 0, left: -10 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: "#64748b", fontWeight: 500 }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={v => `${(v * 100).toFixed(0)}%`} tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={false} domain={[0, 1]} />
                <Tooltip content={<CustomTooltip />} />
                <Legend formatter={(v) => <span style={{ fontSize: 11, color: "#64748b" }}>{v}</span>} />
                <Bar dataKey="withDA" name="With DA" radius={[4, 4, 0, 0]}>
                  {MODEL_METRICS.map((_, i) => (
                    <Cell key={i} fill={MODEL_METRICS[i].metric === "False Alarm Rate" ? "#22c55e" : "#0891b2"} />
                  ))}
                </Bar>
                <Bar dataKey="withoutDA" name="Without DA" radius={[4, 4, 0, 0]}>
                  {MODEL_METRICS.map((_, i) => (
                    <Cell key={i} fill={MODEL_METRICS[i].metric === "False Alarm Rate" ? "#86efac" : "#bae6fd"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Comparison table */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Metric Detail Table</h2>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Metric", "With DA", "Without DA", "Δ Improvement", "Description"].map(h => (
                  <th key={h} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MODEL_METRICS.map((m, i) => {
                const delta = m.withDA - m.withoutDA;
                const improved = m.metric === "False Alarm Rate" ? delta < 0 : delta > 0;
                const deltaStr = m.metric === "False Alarm Rate"
                  ? `${delta > 0 ? "+" : ""}${(delta * 100).toFixed(1)}%`
                  : `+${(Math.abs(delta) * 100).toFixed(1)}%`;
                return (
                  <tr key={m.metric} className="border-b hover:bg-slate-50 transition-colors" style={{ borderColor: "#f1f5f9" }}>
                    <td className="px-5 py-3 font-semibold text-xs text-slate-800">{m.metric}</td>
                    <td className="px-5 py-3 font-mono text-xs font-bold" style={{ color: "#0891b2" }}>{(m.withDA * 100).toFixed(1)}%</td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">{(m.withoutDA * 100).toFixed(1)}%</td>
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-full" style={{
                        color: improved ? "#22c55e" : "#ef4444",
                        background: improved ? "rgba(34,197,94,0.08)" : "rgba(239,68,68,0.08)",
                      }}>{improved ? "▲" : "▼"} {deltaStr}</span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500 max-w-xs">{METRIC_DESCRIPTIONS[m.metric]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Model info cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { title: "Architecture", body: "Adversarial domain-adaptive autoencoder with shared encoder, domain discriminator, and reconstruction-based anomaly scoring.", color: "#0891b2" },
            { title: "Training Data", body: "Source: 12 machine types × 180 days of labeled sensor data. Target: live fleet sensor streams (unlabeled). Alignment: DANN-style gradient reversal.", color: "#8b5cf6" },
            { title: "Inference", body: "Reconstruction error scored per 30s sensor window. Anomaly score = normalized MAE across 5 sensor channels. Threshold tuned at 0.40 (Youden's J).", color: "#22c55e" },
          ].map(c => (
            <div key={c.title} className="bg-white rounded-xl border p-4 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
              <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: c.color }}>{c.title}</div>
              <p className="text-xs text-slate-600 leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>

      </div>
    </div>
  );
}
