import { useState, useEffect, useCallback, useRef } from "react";
import type { Machine, SensorReading, Screen } from "../types";
import { MACHINES, generateSensorHistory } from "../data/mockData";
import StatusBadge from "../components/StatusBadge";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";

interface LiveMonitorProps {
  selectedMachineId: string | null;
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

const SENSORS = [
  { key: "temperature" as keyof SensorReading, label: "Temperature", unit: "°C",  color: "#ef4444", thresholdWarn: 75, thresholdCrit: 90 },
  { key: "vibration"   as keyof SensorReading, label: "Vibration",   unit: "mm/s",color: "#f59e0b", thresholdWarn: 5,  thresholdCrit: 8  },
  { key: "humidity"    as keyof SensorReading, label: "Humidity",     unit: "%",   color: "#06b6d4", thresholdWarn: 70, thresholdCrit: 85 },
  { key: "pressure"    as keyof SensorReading, label: "Pressure",     unit: "bar", color: "#8b5cf6", thresholdWarn: 6,  thresholdCrit: 8  },
  { key: "energy"      as keyof SensorReading, label: "Energy Draw",  unit: "kW",  color: "#10b981", thresholdWarn: 80, thresholdCrit: 95 },
];

const MAX_POINTS = 30;
const TICK_INTERVAL = 2000;

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs shadow-xl">
      <div className="text-slate-400 font-mono mb-0.5">{label}</div>
      <span className="font-semibold" style={{ color: p.color }}>{p.value}</span>
    </div>
  );
};

function AnomalyGauge({ score }: { score: number }) {
  const pct = Math.min(1, Math.max(0, score));
  const deg = pct * 180 - 90;
  const color = pct > 0.7 ? "#ef4444" : pct > 0.4 ? "#f59e0b" : "#22c55e";
  const radius = 70;
  const cx = 90, cy = 90;
  const arcPath = (from: number, to: number, col: string) => {
    const toRad = (a: number) => ((a - 90) * Math.PI) / 180;
    const x1 = cx + radius * Math.cos(toRad(from));
    const y1 = cy + radius * Math.sin(toRad(from));
    const x2 = cx + radius * Math.cos(toRad(to));
    const y2 = cy + radius * Math.sin(toRad(to));
    const large = to - from > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2}`;
  };
  const needleX = cx + (radius - 12) * Math.cos(((deg - 90) * Math.PI) / 180);
  const needleY = cy + (radius - 12) * Math.sin(((deg - 90) * Math.PI) / 180);

  return (
    <div className="flex flex-col items-center">
      <svg width={180} height={105} viewBox="0 0 180 105">
        {/* Track arcs */}
        <path d={arcPath(180, 252, "#22c55e")} fill="none" stroke="#22c55e" strokeWidth={8} strokeLinecap="round" opacity={0.3} />
        <path d={arcPath(252, 324, "#f59e0b")} fill="none" stroke="#f59e0b" strokeWidth={8} strokeLinecap="round" opacity={0.3} />
        <path d={arcPath(324, 360, "#ef4444")} fill="none" stroke="#ef4444" strokeWidth={8} strokeLinecap="round" opacity={0.3} />

        {/* Filled arc */}
        {pct > 0 && <path d={arcPath(180, 180 + pct * 180, color)} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" />}

        {/* Threshold line at 0.4 */}
        {(() => {
          const a = 180 + 0.4 * 180;
          const r2 = radius + 4;
          const r1 = radius - 4;
          const toRad = (x: number) => ((x - 90) * Math.PI) / 180;
          return <line x1={cx + r1 * Math.cos(toRad(a))} y1={cy + r1 * Math.sin(toRad(a))} x2={cx + r2 * Math.cos(toRad(a))} y2={cy + r2 * Math.sin(toRad(a))} stroke="#f59e0b" strokeWidth={2} />;
        })()}

        {/* Needle */}
        <line x1={cx} y1={cy} x2={needleX} y2={needleY} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={4} fill={color} />

        {/* Score text */}
        <text x={cx} y={cy + 22} textAnchor="middle" fontSize={18} fontWeight={700} fill={color} fontFamily="JetBrains Mono">
          {(pct * 100).toFixed(0)}%
        </text>
        <text x={cx} y={cy + 34} textAnchor="middle" fontSize={9} fill="#94a3b8" fontFamily="Inter">Anomaly Score</text>
      </svg>
      <div className="text-xs font-medium px-3 py-1 rounded-full mt-1" style={{ background: `${color}15`, color }}>
        {pct > 0.7 ? "⚠ CRITICAL" : pct > 0.4 ? "△ WARNING" : "✓ Normal"}
      </div>
    </div>
  );
}

export default function LiveMonitor({ selectedMachineId, onSelectMachine }: LiveMonitorProps) {
  const machineId = selectedMachineId ?? MACHINES[0].id;
  const machine = MACHINES.find(m => m.id === machineId) ?? MACHINES[0];

  const [history, setHistory] = useState<SensorReading[]>(() => generateSensorHistory(machineId, MAX_POINTS));
  const [log, setLog] = useState<{ time: string; msg: string; level: "info" | "warn" | "crit" }[]>(() => [
    { time: new Date().toLocaleTimeString(), msg: `Monitoring started for ${machineId}`, level: "info" },
    { time: new Date().toLocaleTimeString(), msg: `Anomaly score baseline: ${(machine.anomalyScore * 100).toFixed(0)}%`, level: machine.anomalyScore > 0.7 ? "crit" : machine.anomalyScore > 0.4 ? "warn" : "info" },
  ]);
  const prevMachineRef = useRef(machineId);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const resetForMachine = useCallback((id: string) => {
    const m = MACHINES.find(x => x.id === id) ?? MACHINES[0];
    setHistory(generateSensorHistory(id, MAX_POINTS));
    setLog([
      { time: new Date().toLocaleTimeString(), msg: `Switched to machine ${id} — ${m.name}`, level: "info" },
      { time: new Date().toLocaleTimeString(), msg: `Anomaly score baseline: ${(m.anomalyScore * 100).toFixed(0)}%`, level: m.anomalyScore > 0.7 ? "crit" : m.anomalyScore > 0.4 ? "warn" : "info" },
    ]);
  }, []);

  useEffect(() => {
    if (machineId !== prevMachineRef.current) {
      prevMachineRef.current = machineId;
      resetForMachine(machineId);
    }
  }, [machineId, resetForMachine]);

  useEffect(() => {
    const m = MACHINES.find(x => x.id === machineId) ?? MACHINES[0];
    tickRef.current = setInterval(() => {
      const noise = () => (Math.random() - 0.5) * 2;
      const newReading: SensorReading = {
        time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        temperature: parseFloat((m.temperature + noise() * 3).toFixed(1)),
        vibration: parseFloat((m.vibration + noise() * 0.5).toFixed(2)),
        humidity: parseFloat((m.humidity + noise() * 2).toFixed(1)),
        pressure: parseFloat((m.pressure + noise() * 0.3).toFixed(2)),
        energy: parseFloat((m.energy + noise() * 5).toFixed(1)),
        anomalyScore: parseFloat(Math.min(1, Math.max(0, m.anomalyScore + noise() * 0.06)).toFixed(3)),
      };
      setHistory(prev => [...prev.slice(-(MAX_POINTS - 1)), newReading]);

      if (newReading.anomalyScore > 0.7) {
        setLog(prev => [{
          time: newReading.time,
          msg: `Anomaly score spike: ${(newReading.anomalyScore * 100).toFixed(0)}% — threshold exceeded`,
          level: "crit" as const,
        }, ...prev].slice(0, 50));
      } else if (Math.random() < 0.12) {
        setLog(prev => [{
          time: newReading.time,
          msg: `Sensor reading — T:${newReading.temperature}°C V:${newReading.vibration}mm/s P:${newReading.pressure}bar`,
          level: "info" as const,
        }, ...prev].slice(0, 50));
      }
    }, TICK_INTERVAL);

    return () => { if (tickRef.current) clearInterval(tickRef.current); };
  }, [machineId]);

  const latest = history[history.length - 1];
  const anomalyScore = latest?.anomalyScore ?? machine.anomalyScore;
  const isAnomalous = anomalyScore > 0.4;

  const displayHistory = history.slice(-MAX_POINTS);
  const tickCount = Math.min(displayHistory.length, 6);
  const tickIndices = Array.from({ length: tickCount }, (_, i) => Math.floor(i * (displayHistory.length - 1) / (tickCount - 1)));
  const tickTimes = tickIndices.map(i => displayHistory[i]?.time ?? "");

  return (
    <div className="flex-1 overflow-y-auto p-5" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1400px] mx-auto space-y-4">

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
                <span className="font-mono text-sm font-bold text-slate-800">{machine.id}</span>
                <span className="text-slate-400 text-xs">—</span>
                <span className="text-sm font-semibold text-slate-700">{machine.name}</span>
                <StatusBadge status={machine.status} size="md" />
                {isAnomalous && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold animate-pulse" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444" }}>
                    ⚠ Anomaly Detected
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-400 mt-0.5 font-mono">{machine.location} · {machine.type} · Uptime {machine.uptime.toFixed(1)}%</div>
            </div>
          </div>

          {/* Machine selector */}
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500">Switch machine:</label>
            <select
              value={machineId}
              onChange={e => onSelectMachine(e.target.value)}
              className="text-xs rounded-lg border px-2 py-1.5 outline-none font-mono bg-white"
              style={{ borderColor: "#e2e8f0" }}
            >
              {MACHINES.map(m => (
                <option key={m.id} value={m.id}>{m.id} — {m.name}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg" style={{ background: "#f0fdf4", color: "#22c55e" }}>
            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse-dot" />
            Live · {TICK_INTERVAL / 1000}s refresh
          </div>
        </div>

        {/* Charts + gauge */}
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_200px] gap-4">
          {/* Sensor charts */}
          <div className="space-y-3">
            {SENSORS.map(s => {
              const val = latest ? (latest[s.key] as number) : 0;
              const isWarn = val >= s.thresholdWarn && val < s.thresholdCrit;
              const isCrit = val >= s.thresholdCrit;
              const valColor = isCrit ? "#ef4444" : isWarn ? "#f59e0b" : s.color;
              const values = displayHistory.map(r => r[s.key] as number);
              const minV = Math.min(...values);
              const maxV = Math.max(...values);
              const pad = (maxV - minV) * 0.2 || 1;
              return (
                <div key={s.key} className="bg-white rounded-xl border shadow-sm p-4 chart-container" style={{ borderColor: "#e2e8f0" }}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="size-2 rounded-full" style={{ background: valColor }} />
                      <span className="text-xs font-semibold text-slate-700">{s.label}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-400">Warn: {s.thresholdWarn}{s.unit}</span>
                      <span className="text-xs text-slate-400">Crit: {s.thresholdCrit}{s.unit}</span>
                      <span className="font-mono text-sm font-bold" style={{ color: valColor }}>
                        {val.toFixed(s.key === "vibration" ? 2 : 1)} {s.unit}
                      </span>
                    </div>
                  </div>
                  <div style={{ height: 70 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={displayHistory} margin={{ top: 2, right: 4, bottom: 0, left: -30 }}>
                        <CartesianGrid vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="time" hide tickLine={false} axisLine={false} />
                        <YAxis domain={[minV - pad, maxV + pad]} tick={false} tickLine={false} axisLine={false} width={0} />
                        <Tooltip content={<ChartTooltip />} />
                        <ReferenceLine y={s.thresholdWarn} stroke="#f59e0b" strokeDasharray="3 3" strokeWidth={1} />
                        <ReferenceLine y={s.thresholdCrit} stroke="#ef4444" strokeDasharray="3 3" strokeWidth={1} />
                        <Line
                          type="monotone"
                          dataKey={s.key as string}
                          stroke={valColor}
                          strokeWidth={1.5}
                          dot={false}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right col: gauge + event log */}
          <div className="space-y-4">
            {/* Anomaly gauge */}
            <div className="bg-white rounded-xl border shadow-sm p-4 flex flex-col items-center" style={{ borderColor: "#e2e8f0" }}>
              <div className="text-xs font-semibold text-slate-700 mb-2">Anomaly Score</div>
              <AnomalyGauge score={anomalyScore} />
              <div className="w-full mt-3 space-y-1.5">
                {[
                  { label: "Normal", range: "0–40%", color: "#22c55e" },
                  { label: "Warning", range: "40–70%", color: "#f59e0b" },
                  { label: "Critical", range: ">70%", color: "#ef4444" },
                ].map(z => (
                  <div key={z.label} className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1">
                      <span className="size-1.5 rounded-full" style={{ background: z.color }} />
                      <span className="text-slate-500">{z.label}</span>
                    </span>
                    <span className="text-slate-400 font-mono">{z.range}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Event log */}
            <div className="bg-white rounded-xl border shadow-sm flex-1" style={{ borderColor: "#e2e8f0" }}>
              <div className="px-4 py-3 border-b" style={{ borderColor: "#f1f5f9" }}>
                <div className="text-xs font-semibold text-slate-700">Live Event Log</div>
              </div>
              <div className="overflow-y-auto p-3 space-y-1.5" style={{ maxHeight: 300, fontFamily: "JetBrains Mono" }}>
                {log.map((e, i) => (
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
