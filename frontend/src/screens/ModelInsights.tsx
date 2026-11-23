import { useModelInsights } from "../hooks/useModelMetrics";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import { featureLabel, fmtPct } from "../lib/format";
import type { BeforeAfterMetrics, ValidationRow } from "../types";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";

const METRICS: { key: "Precision" | "Recall" | "F1" | "MCC" | "ROC_AUC"; label: string; description: string }[] = [
  { key: "Precision", label: "Precision", description: "Of the readings flagged as anomalies, the share that really were. Higher is better." },
  { key: "Recall", label: "Recall", description: "Share of the real anomalies that were found. Higher is better." },
  { key: "F1", label: "F1", description: "Balance of precision and recall. Higher is better." },
  { key: "MCC", label: "MCC", description: "Matthews correlation coefficient - a balanced metric for imbalanced classes. Range: -1 to +1." },
  { key: "ROC_AUC", label: "ROC-AUC", description: "Ability to rank anomalies above normal readings, independent of the threshold." },
];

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
    </div>
  );
};

const pm = (m: { mean: number; std: number }, digits = 3) => `${m.mean.toFixed(digits)} ± ${m.std.toFixed(digits)}`;

function StatCard({ label, before, after, note, color }: { label: string; before: string; after: string; note?: string; color: string }) {
  return (
    <div className="bg-white rounded-xl border p-4 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
      <div className="text-[11px] uppercase tracking-wide font-semibold text-slate-400 mb-2">{label}</div>
      <div className="flex items-baseline gap-2 font-mono">
        <span className="text-sm text-slate-400">{before}</span>
        <span className="text-slate-300">→</span>
        <span className="text-xl font-bold" style={{ color }}>{after}</span>
      </div>
      {note && <div className="text-[11px] text-slate-500 mt-1.5">{note}</div>}
    </div>
  );
}

export default function ModelInsights() {
  const { data, error, loading, refresh } = useModelInsights();

  if (loading) return <div className="flex-1"><LoadingBlock label="Loading model insights..." /></div>;
  if (error || !data) {
    return (
      <div className="flex-1 p-3 sm:p-4 lg:p-6">
        <ErrorBlock message={error ?? "No model data."} onRetry={refresh} />
        <p className="text-xs text-slate-400 mt-3">If the backend says the model metadata is missing, run <span className="font-mono">python -m scripts.seed_db</span>.</p>
      </div>
    );
  }

  const before: BeforeAfterMetrics = data.before_da;
  const after: BeforeAfterMetrics = data.after_da;
  const chartData = METRICS.map((m) => ({
    metric: m.label,
    withDA: after[m.key] ?? 0,
    withoutDA: before[m.key] ?? 0,
  }));

  const bestF1 = Math.max(...data.validation.map((v) => v.F1.mean));
  const proposed = (v: ValidationRow) => v.variant.startsWith("D)");

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1100px] mx-auto space-y-5">

        {/* Methodology */}
        <div className="rounded-xl border-l-4 px-5 py-4" style={{ background: "rgba(8,145,178,0.06)", borderColor: "#0891b2" }}>
          <div className="text-sm font-semibold mb-1" style={{ color: "#0b1929" }}>How the model works</div>
          <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
            A <strong>denoising autoencoder (DAE, Gaussian input noise)</strong> is trained on normal readings of the source-domain machines. To make it work on machines
            whose data is distributed differently (the target domain), the encoder is <strong>domain-adapted</strong> by reducing the
            difference between source and target latent features (<strong>MMD</strong> and <strong>CORAL</strong> losses). A <strong>GRU autoencoder</strong> over
            the last {data.sequence_length} latent vectors adds a temporal score, and the final anomaly score is{" "}
            <strong>{data.fusion_weights.dae} × DAE + {data.fusion_weights.gru} × GRU</strong>, compared against a warning and a critical threshold.
            The target-domain shift used for training and evaluation is <strong>synthetic</strong>.
          </p>
        </div>

        {/* Domain adaptation headline numbers */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <StatCard
            label="Domain discrepancy (MMD)"
            before={before.MMD.toFixed(5)}
            after={after.MMD.toFixed(5)}
            note={`${data.mmd_improvement_percent.toFixed(1)}% lower after adaptation`}
            color="#0891b2"
          />
          <StatCard
            label="F1 on target machines"
            before={fmtPct(before.F1)}
            after={fmtPct(after.F1)}
            note="One evaluation on the target machines"
            color="#22c55e"
          />
          <StatCard
            label="Domain classifier accuracy"
            before={before.Domain_Acc.toFixed(3)}
            after={after.Domain_Acc.toFixed(3)}
            note="Close to 0.5 means the domains are hard to tell apart"
            color="#8b5cf6"
          />
        </div>

        {/* Bar chart */}
        <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Performance Comparison: With DA vs. Without DA</h2>
            <p className="text-xs text-slate-400 mt-0.5">Target-domain machines · one evaluation · threshold = mean + 3 × std of the source-domain errors</p>
          </div>
          <div className="p-5" style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 20, bottom: 0, left: -10 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: "#64748b", fontWeight: 500 }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={v => `${(v * 100).toFixed(0)}%`} tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={false} domain={[0, 1]} />
                <Tooltip content={<CustomTooltip />} />
                <Legend formatter={(v) => <span style={{ fontSize: 11, color: "#64748b" }}>{v}</span>} />
                <Bar dataKey="withDA" name="With DA" radius={[4, 4, 0, 0]} fill="#0891b2" />
                <Bar dataKey="withoutDA" name="Without DA" radius={[4, 4, 0, 0]} fill="#bae6fd" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Comparison table */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Metric Detail Table</h2>
          </div>
          <div className="overflow-x-auto"><table className="min-w-[700px] w-full text-sm">
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                {["Metric", "With DA", "Without DA", "Change", "Description"].map(h => (
                  <th key={h} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {METRICS.map(m => {
                const a = after[m.key] ?? 0;
                const b = before[m.key] ?? 0;
                const delta = a - b;
                const improved = delta >= 0;
                return (
                  <tr key={m.key} className="border-b hover:bg-slate-50 transition-colors" style={{ borderColor: "#f1f5f9" }}>
                    <td className="px-5 py-3 font-semibold text-xs text-slate-800">{m.label}</td>
                    <td className="px-5 py-3 font-mono text-xs font-bold" style={{ color: "#0891b2" }}>{fmtPct(a)}</td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">{fmtPct(b)}</td>
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-full" style={{ color: improved ? "#22c55e" : "#ef4444", background: improved ? "rgba(34,197,94,0.08)" : "rgba(239,68,68,0.08)" }}>
                        {improved ? "▲ +" : "▼ "}{(delta * 100).toFixed(1)}%
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500 max-w-xs">{m.description}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </div>

        {/* Multi-seed validation */}
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: "#e2e8f0" }}>
          <div className="px-5 py-4 border-b" style={{ borderColor: "#f1f5f9" }}>
            <h2 className="text-sm font-semibold text-slate-800">Validation on Unseen Machines</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Mean ± standard deviation over {data.validation_seeds ?? "several"} different splits of target machines. A single split (above) is more optimistic.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[720px] w-full text-sm">
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  {["Variant", "F1", "MCC", "ROC-AUC", "Precision", "Recall", "False alarm rate"].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.validation.map(v => (
                  <tr key={v.variant} className="border-b" style={{ borderColor: "#f1f5f9", background: proposed(v) ? "rgba(8,145,178,0.05)" : "white" }}>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {v.variant}
                      {proposed(v) && <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: "rgba(8,145,178,0.12)", color: "#0891b2" }}>proposed</span>}
                      {v.F1.mean === bestF1 && <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: "rgba(34,197,94,0.12)", color: "#16a34a" }}>best F1</span>}
                    </td>
                    {([v.F1, v.MCC, v.ROC_AUC, v.Precision, v.Recall, v.False_Alarm_Rate]).map((m, i) => (
                      <td key={i} className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">{pm(m)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Caveats */}
        <div className="bg-white rounded-xl border p-5 shadow-sm" style={{ borderColor: "#e2e8f0" }}>
          <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: "#f59e0b" }}>Read these results with care</div>
          <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
            {data.caveats.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>

        {/* Model info cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { title: "Architecture", body: `Denoising autoencoder (encoder, decoder) + GRU temporal autoencoder over ${data.sequence_length} consecutive latent vectors. Domain adaptation with MMD and CORAL losses.`, color: "#0891b2" },
            { title: "Data", body: "50 machines with 5 sensors each: 25 source-domain and 25 target-domain machines. Source machines are split into training and validation machines. The target-domain shift is synthetic; the final threshold is calibrated on a separate set of target machines that is kept out of the evaluation.", color: "#8b5cf6" },
            { title: "Inference", body: `Sensors: ${data.features.map(featureLabel).join(", ")}. Warning above ${data.thresholds.warning.toFixed(2)}, critical above ${data.thresholds.critical.toFixed(2)}. SHAP explains which sensor drives a score.`, color: "#22c55e" },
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
