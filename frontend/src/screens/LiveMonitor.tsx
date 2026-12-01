import { useMemo, useState } from "react";
import type { LiveReading, MachineStatus, Screen, SensorReading, Severity, Thresholds } from "../types";
import { useData } from "../context/DataContext";
import { useSensorHistory } from "../hooks/useSensorHistory";
import { useLiveSocket } from "../hooks/useLiveSocket";
import { useExplain } from "../hooks/useExplain";
import type { LiveStatus, Scenario } from "../lib/ws";
import { LEVEL_COLOR, featureLabel, fmtDateTimeSec, fmtScore, levelOf, readingKey, type Level } from "../lib/format";
import { ErrorBlock, LoadingBlock } from "../components/Feedback";
import StatusBadge from "../components/StatusBadge";
import { conditionOf } from "../lib/attention";
import { useConditions } from "../hooks/useConditions";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

interface LiveMonitorProps {
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

type SensorKey = "temperature" | "vibration" | "humidity" | "pressure" | "energy";

// The dataset does not state units for vibration, pressure and energy, so none are shown for them.
const SENSORS: { key: SensorKey; label: string; unit: string; color: string }[] = [
  { key: "temperature", label: "Temperature", unit: "°C", color: "#ef4444" },
  { key: "vibration", label: "Vibration", unit: "", color: "#f59e0b" },
  { key: "humidity", label: "Humidity", unit: "%", color: "#06b6d4" },
  { key: "pressure", label: "Pressure", unit: "", color: "#8b5cf6" },
  { key: "energy", label: "Energy consumption", unit: "", color: "#10b981" },
];

const MAX_POINTS = 30;

interface Point {
  time: string;
  label: string;
  temperature: number;
  vibration: number;
  humidity: number;
  pressure: number;
  energy: number;
  anomalyScore: number;
}

const toPoint = (r: SensorReading | LiveReading): Point => ({
  time: r.time,
  label: fmtDateTimeSec(r.time),
  temperature: r.temperature,
  vibration: r.vibration,
  humidity: r.humidity,
  pressure: r.pressure,
  energy: r.energy,
  anomalyScore: r.anomalyScore,
});

const SEVERITY_LEVEL: Record<Severity, Level> = { Normal: "normal", Warning: "warning", Critical: "critical" };

const ChartTooltip = ({ active, payload }: any) => {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs shadow-xl">
      <div className="text-slate-400 font-mono mb-0.5">{p.payload.label}</div>
      <span className="font-semibold" style={{ color: p.color }}>{p.value}</span>
    </div>
  );
};

function AnomalyGauge({ score, thresholds, level }: { score: number; thresholds: Thresholds | null; level: Level }) {
  const max = thresholds ? thresholds.critical * 1.5 : 3; // full scale = 1.5 x critical threshold
  const pct = Math.min(1, Math.max(0, score / max));
  const warnFrac = thresholds ? thresholds.warning / max : 0.4;
  const critFrac = thresholds ? thresholds.critical / max : 0.7;
  const color = LEVEL_COLOR[level];
  const radius = 70;
  const cx = 90, cy = 90;
  // fraction 0 = far left, 0.5 = top, 1 = far right (a half circle over the centre point)
  const pointAt = (fraction: number, r: number) => {
    const theta = Math.PI * (1 - fraction);
    return { x: cx + r * Math.cos(theta), y: cy - r * Math.sin(theta) };
  };
  const arcPath = (from: number, to: number) => {
    const p1 = pointAt(from, radius);
    const p2 = pointAt(to, radius);
    return `M ${p1.x} ${p1.y} A ${radius} ${radius} 0 0 1 ${p2.x} ${p2.y}`;
  };
  const needle = pointAt(pct, radius - 12);

  return (
    <div className="flex flex-col items-center">
      <svg width={180} height={128} viewBox="0 0 180 128">
        <path d={arcPath(0, warnFrac)} fill="none" stroke="#22c55e" strokeWidth={8} strokeLinecap="round" opacity={0.3} />
        <path d={arcPath(warnFrac, critFrac)} fill="none" stroke="#f59e0b" strokeWidth={8} strokeLinecap="round" opacity={0.3} />
        <path d={arcPath(critFrac, 1)} fill="none" stroke="#ef4444" strokeWidth={8} strokeLinecap="round" opacity={0.3} />
        {pct > 0 && <path d={arcPath(0, pct)} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" />}
        <line x1={cx} y1={cy} x2={needle.x} y2={needle.y} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={4} fill={color} />
        <text x={cx} y={cy + 24} textAnchor="middle" fontSize={18} fontWeight={700} fill={color} fontFamily="JetBrains Mono" data-testid="gauge-score">
          {fmtScore(score)}
        </text>
        <text x={cx} y={cy + 37} textAnchor="middle" fontSize={9} fill="#94a3b8" fontFamily="Inter">Anomaly Score</text>
      </svg>
      <div className="text-xs font-medium px-3 py-1 rounded-full mt-1" style={{ background: `${color}15`, color }}>
        {level === "critical" ? "⚠ CRITICAL" : level === "warning" ? "△ WARNING" : "✓ Normal"}
      </div>
    </div>
  );
}

function ConnectionChip({ status, interval, detail }: { status: LiveStatus; interval?: number; detail: string | null }) {
  const live = status === "live";
  const color = live ? "#22c55e" : status === "reconnecting" || status === "connecting" ? "#f59e0b" : "#ef4444";
  const bg = live ? "#f0fdf4" : status === "reconnecting" || status === "connecting" ? "#fffbeb" : "#fef2f2";
  const text =
    status === "live" ? `Live · dataset replay · ${interval ?? 2}s`
    : status === "connecting" ? "Connecting…"
    : status === "reconnecting" ? "Reconnecting…"
    : status === "error" ? "Disconnected"
    : "Closed";
  return (
    <div title={detail ?? undefined} className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg" style={{ background: bg, color }} data-testid="connection-chip">
      <span className={`size-1.5 rounded-full ${live ? "animate-pulse-dot" : ""}`} style={{ background: color }} />
      {text}
    </div>
  );
}

function ExplainCard({ machineId }: { machineId: string }) {
  const { state, run } = useExplain(machineId);
  return (
    <div className="bg-white rounded-xl border shadow-sm p-4" style={{ borderColor: "#e2e8f0" }}>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-semibold text-slate-700">Why this score? (SHAP)</div>
        <button
          onClick={() => void run()}
          disabled={state.status === "loading"}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-md"
          style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)", opacity: state.status === "loading" ? 0.6 : 1 }}
        >
          {state.status === "done" ? "Refresh" : "Explain latest reading"}
        </button>
      </div>
      {state.status === "idle" && (
        <p className="text-[11px] leading-relaxed text-slate-400">Shows how much each sensor pushed the model's anomaly score up or down.</p>
      )}
      {state.status === "loading" && <p className="text-[11px] text-slate-400">Computing SHAP values… the first request can take several seconds.</p>}
      {state.status === "error" && <ErrorBlock message={state.message} />}
      {state.status === "done" && (() => {
        const e = state.data;
        const rows = e.features
          .map((f) => ({ f, v: e.contributions[f] ?? 0 }))
          .sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
        const maxAbs = Math.max(...rows.map((r) => Math.abs(r.v)), 1e-9);
        return (
          <div data-testid="explain-result">
            <div className="space-y-1.5">
              {rows.map((r) => (
                <div key={r.f} className="text-[10px]">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-slate-600">{featureLabel(r.f)}</span>
                    <span className="font-mono" style={{ color: r.v >= 0 ? "#ef4444" : "#22c55e" }}>{r.v >= 0 ? "+" : ""}{r.v.toFixed(3)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(Math.abs(r.v) / maxAbs) * 100}%`, background: r.v >= 0 ? "#ef4444" : "#22c55e" }} />
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] leading-relaxed text-slate-400 mt-2.5">
              Reading at {fmtDateTimeSec(e.readingTime)} UTC: DAE score {e.anomalyScore.toFixed(3)} = baseline {e.baseValue.toFixed(3)} + the contributions above.
              Red raises the score, green lowers it.
            </p>
            <p className="text-[10px] leading-relaxed text-slate-600 mt-1.5"><strong>Top sensor:</strong> {featureLabel(e.topFeature)} ({e.sharePercent[e.topFeature]}%) - {e.recommendation}</p>
          </div>
        );
      })()}
    </div>
  );
}

export default function LiveMonitor({ selectedMachineId, onSelectMachine }: LiveMonitorProps) {
  const { machines, thresholds: modelThresholds } = useData();
  const machineId = selectedMachineId ?? machines.items[0]?.id ?? "MCH-001";
  const machine = machines.items.find((m) => m.id === machineId);

  const [scenario, setScenario] = useState<Scenario>("random");
  const history = useSensorHistory(machineId, MAX_POINTS);
  const live = useLiveSocket(machineId, scenario);

  const thresholds = live.hello?.thresholds ?? modelThresholds;

  // Saved history first, then the readings that arrive live (same timestamp = same reading).
  const points = useMemo(() => {
    const byTime = new Map<string, Point>();
    for (const r of history.data ?? []) byTime.set(r.time, toPoint(r));
    for (const r of live.readings) byTime.set(r.time, toPoint(r));
    return [...byTime.values()].sort((a, b) => (a.time < b.time ? -1 : 1)).slice(-MAX_POINTS);
  }, [history.data, live.readings]);

  const latestPoint = points.length > 0 ? points[points.length - 1] : null;
  const latest = live.latest;
  const score = latest?.anomalyScore ?? latestPoint?.anomalyScore ?? machine?.anomalyScore ?? 0;
  const level: Level = latest ? SEVERITY_LEVEL[latest.severity] : levelOf(score, thresholds);
  const status: MachineStatus = latest?.status ?? machine?.status ?? "normal";
  const attention = useConditions();
  const condition = conditionOf(status, attention.get(machineId)); // "awaiting" / "review" when sensors are normal but work is still open
  const isAnomalous = level !== "normal";
  const topKey = isAnomalous && latest ? readingKey(latest.dominantSensor) : null;

  if (machines.loading && machines.items.length === 0) return <div className="flex-1"><LoadingBlock label="Loading machines..." /></div>;

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-5" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1400px] mx-auto space-y-4">

        {machines.error && <ErrorBlock message={machines.error} onRetry={machines.refresh} />}
        {history.error && <ErrorBlock message={history.error} onRetry={history.refresh} />}
        {live.status === "error" && <ErrorBlock message={live.statusDetail ?? "Live stream stopped."} />}

        {/* Machine header */}
        <div className="bg-white rounded-xl border shadow-sm p-4 flex flex-wrap items-center gap-4" style={{ borderColor: "#e2e8f0" }}>
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="size-10 rounded-lg flex items-center justify-center shrink-0" style={{ background: "rgba(8,145,178,0.1)" }}>
              <svg viewBox="0 0 20 20" fill="currentColor" className="size-5" style={{ color: "#0891b2" }}>
                <path fillRule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-sm font-bold text-slate-800">{machineId}</span>
                <span className="text-slate-400 text-xs">—</span>
                <span className="text-sm font-semibold text-slate-700">{machine?.name ?? ""}</span>
                <StatusBadge status={status} size="md" />
                {(condition === "awaiting" || condition === "review") && <StatusBadge status={condition} size="md" />}
                {isAnomalous && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold animate-pulse" style={{ background: `${LEVEL_COLOR[level]}1a`, color: LEVEL_COLOR[level] }}>
                    ⚠ {level === "critical" ? "Anomaly Detected" : "Warning"}
                  </span>
                )}
                {latest?.replay.groundTruthAnomaly && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold" style={{ background: "rgba(139,92,246,0.1)", color: "#7c3aed" }} title="The dataset marks this row as a real anomaly">
                    dataset label: anomaly
                  </span>
                )}
              </div>
              {machine && (
                <div className="text-xs text-slate-400 mt-0.5 font-mono">{machine.location} · {machine.type} · {machine.uptime.toFixed(1)}% normal readings</div>
              )}
            </div>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            <label htmlFor="machine-select" className="text-xs text-slate-500">Switch machine:</label>
            <select
              id="machine-select"
              value={machineId}
              onChange={(e) => onSelectMachine(e.target.value)}
              className="min-w-0 flex-1 sm:flex-none text-xs rounded-lg border px-2 py-2.5 outline-none font-mono bg-white"
              style={{ borderColor: "#e2e8f0" }}
            >
              {machines.items.map((m) => (
                <option key={m.id} value={m.id}>{m.id} — {m.name}</option>
              ))}
            </select>
          </div>

          <div className="flex max-w-full overflow-x-auto items-center gap-1 bg-slate-50 rounded-lg border p-0.5" style={{ borderColor: "#e2e8f0" }} title="Which part of the dataset is replayed">
            {([["random", "Random replay"], ["anomaly", "Near an anomaly"]] as [Scenario, string][]).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setScenario(value)}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-all"
                style={{ background: scenario === value ? "#0891b2" : "transparent", color: scenario === value ? "white" : "#64748b" }}
              >{label}</button>
            ))}
          </div>

          <ConnectionChip status={live.status} interval={live.hello?.intervalSeconds} detail={live.statusDetail} />
        </div>

        {/* Charts + gauge */}
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_240px] gap-4">
          <div className="space-y-3">
            {history.loading && points.length === 0 && <LoadingBlock label="Loading readings..." />}
            {SENSORS.map((s) => {
              const val = latestPoint ? latestPoint[s.key] : 0;
              const isTop = topKey === s.key;
              const valColor = isTop ? LEVEL_COLOR[level] : s.color;
              const values = points.map((r) => r[s.key]);
              const minV = values.length ? Math.min(...values) : 0;
              const maxV = values.length ? Math.max(...values) : 1;
              const pad = (maxV - minV) * 0.2 || 1;
              return (
                <div
                  key={s.key}
                  className="bg-white rounded-xl border shadow-sm p-3 sm:p-4 chart-container"
                  style={{ borderColor: isTop ? LEVEL_COLOR[level] : "#e2e8f0", boxShadow: isTop ? `0 0 0 1px ${LEVEL_COLOR[level]}55` : undefined }}
                  data-testid={`sensor-${s.key}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="size-2 rounded-full" style={{ background: valColor }} />
                      <span className="text-xs font-semibold text-slate-700">{s.label}</span>
                      {isTop && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: `${LEVEL_COLOR[level]}1a`, color: LEVEL_COLOR[level] }}>
                          top contributor
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-sm font-bold" style={{ color: valColor }} title={s.unit ? undefined : "Unit not specified in the dataset"}>
                      {val.toFixed(s.key === "vibration" || s.key === "pressure" || s.key === "energy" ? 2 : 1)} {s.unit}
                    </span>
                  </div>
                  <div className="h-24 sm:h-[70px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={points} margin={{ top: 2, right: 4, bottom: 0, left: -30 }}>
                        <CartesianGrid vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="label" hide tickLine={false} axisLine={false} />
                        <YAxis domain={[minV - pad, maxV + pad]} tick={false} tickLine={false} axisLine={false} width={0} />
                        <Tooltip content={<ChartTooltip />} />
                        <Line type="monotone" dataKey={s.key} stroke={valColor} strokeWidth={1.5} dot={false} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right col: gauge + recommendation + explain + event log */}
          <div className="space-y-4">
            <div className="bg-white rounded-xl border shadow-sm p-4 flex flex-col items-center" style={{ borderColor: "#e2e8f0" }}>
              <div className="text-xs font-semibold text-slate-700 mb-2">Anomaly Score</div>
              <AnomalyGauge score={score} thresholds={thresholds} level={level} />
              <div className="w-full mt-3 space-y-1.5">
                {[
                  { label: "Normal", range: thresholds ? `≤ ${thresholds.warning.toFixed(2)}` : "-", color: "#22c55e" },
                  { label: "Warning", range: thresholds ? `${thresholds.warning.toFixed(2)} – ${thresholds.critical.toFixed(2)}` : "-", color: "#f59e0b" },
                  { label: "Critical", range: thresholds ? `> ${thresholds.critical.toFixed(2)}` : "-", color: "#ef4444" },
                ].map((z) => (
                  <div key={z.label} className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1">
                      <span className="size-1.5 rounded-full" style={{ background: z.color }} />
                      <span className="text-slate-500">{z.label}</span>
                    </span>
                    <span className="text-slate-400 font-mono">{z.range}</span>
                  </div>
                ))}
              </div>
              {latest && isAnomalous && (
                <p className="w-full mt-3 pt-3 border-t text-[11px] leading-relaxed text-slate-600" style={{ borderColor: "#f1f5f9" }} data-testid="recommendation">
                  <strong>{featureLabel(latest.dominantSensor)}:</strong> {latest.recommendation}
                </p>
              )}
            </div>

            <ExplainCard machineId={machineId} />

            <div className="bg-white rounded-xl border shadow-sm flex-1" style={{ borderColor: "#e2e8f0" }}>
              <div className="px-4 py-3 border-b" style={{ borderColor: "#f1f5f9" }}>
                <div className="text-xs font-semibold text-slate-700">Live Event Log <span className="font-normal text-slate-400">(UTC)</span></div>
              </div>
              <div className="overflow-y-auto p-3 space-y-1.5" style={{ maxHeight: 300, fontFamily: "JetBrains Mono" }} data-testid="event-log">
                {live.log.length === 0 && <div className="text-[10px] text-slate-400">Waiting for the first reading…</div>}
                {live.log.map((e, i) => (
                  <div key={i} className="flex gap-2 text-[10px]">
                    <span className="text-slate-400 shrink-0">{e.time}</span>
                    <span style={{ color: e.level === "crit" ? "#ef4444" : e.level === "warn" ? "#f59e0b" : "#64748b" }}>{e.msg}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}