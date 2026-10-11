import type { Machine, Alert, MaintenanceItem, Report, SensorReading } from "../types";

const statuses = ["normal", "normal", "normal", "normal", "warning", "warning", "critical", "idle"] as const;

export const MACHINES: Machine[] = Array.from({ length: 50 }, (_, i) => {
  const status = statuses[i % statuses.length];
  const base = {
    id: `MCH-${String(i + 1).padStart(3, "0")}`,
    name: [
      "Centrifugal Pump", "Air Compressor", "Conveyor Motor", "Hydraulic Press",
      "Cooling Tower", "Heat Exchanger", "Turbine Unit", "Generator Set",
      "CNC Milling Machine", "Robotic Arm"
    ][i % 10],
    type: ["Pump", "Compressor", "Motor", "Press", "Cooling", "Heat Exchange", "Turbine", "Generator", "CNC", "Robotics"][i % 10],
    location: [`Zone ${String.fromCharCode(65 + (i % 6))}`, `Bay ${(i % 8) + 1}`].join(" / "),
    status,
    lastReading: `${Math.floor(Math.random() * 10 + 1)}m ago`,
    temperature: status === "critical" ? 82 + Math.random() * 15 : status === "warning" ? 70 + Math.random() * 12 : 45 + Math.random() * 20,
    vibration: status === "critical" ? 8 + Math.random() * 4 : status === "warning" ? 5 + Math.random() * 3 : 1 + Math.random() * 3,
    humidity: 35 + Math.random() * 30,
    pressure: status === "critical" ? 7.5 + Math.random() * 2 : 3 + Math.random() * 4,
    energy: 12 + Math.random() * 80,
    anomalyScore: status === "critical" ? 0.75 + Math.random() * 0.25 : status === "warning" ? 0.45 + Math.random() * 0.3 : Math.random() * 0.3,
    uptime: status === "idle" ? 0 : 85 + Math.random() * 15,
  };
  return base;
});

export const ALERTS: Alert[] = [
  { id: "ALT-001", timestamp: "2026-09-02 14:32:10", machineId: "MCH-007", machineName: "Turbine Unit", severity: "critical", failureType: "Bearing Overtemperature", status: "open", description: "Temperature exceeded critical threshold of 95°C. Immediate shutdown recommended." },
  { id: "ALT-002", timestamp: "2026-09-02 13:58:42", machineId: "MCH-013", machineName: "Air Compressor", severity: "warning", failureType: "Vibration Anomaly", status: "open", description: "Vibration levels elevated above warning threshold. Monitor for progression." },
  { id: "ALT-003", timestamp: "2026-09-02 12:15:07", machineId: "MCH-023", machineName: "Hydraulic Press", severity: "critical", failureType: "Pressure Spike", status: "acknowledged", description: "Hydraulic pressure spike detected. Seal degradation likely." },
  { id: "ALT-004", timestamp: "2026-09-02 11:44:22", machineId: "MCH-031", machineName: "Centrifugal Pump", severity: "warning", failureType: "Energy Consumption Anomaly", status: "open", description: "Energy draw 23% above baseline. Motor efficiency declining." },
  { id: "ALT-005", timestamp: "2026-09-02 10:20:55", machineId: "MCH-038", machineName: "CNC Milling Machine", severity: "critical", failureType: "Spindle Anomaly", status: "acknowledged", description: "Anomaly score crossed critical threshold. Spindle bearing degradation detected." },
  { id: "ALT-006", timestamp: "2026-09-02 09:05:31", machineId: "MCH-002", machineName: "Conveyor Motor", severity: "warning", failureType: "Thermal Drift", status: "resolved", description: "Gradual thermal drift detected over 6h window. Cooling system check advised." },
  { id: "ALT-007", timestamp: "2026-09-01 22:47:18", machineId: "MCH-045", machineName: "Robotic Arm", severity: "warning", failureType: "Joint Friction Anomaly", status: "resolved", description: "Increased joint resistance detected. Lubrication cycle recommended." },
  { id: "ALT-008", timestamp: "2026-09-01 18:33:00", machineId: "MCH-019", machineName: "Generator Set", severity: "critical", failureType: "Rotor Imbalance", status: "resolved", description: "Harmonic distortion pattern consistent with rotor imbalance." },
];

export const MAINTENANCE_ITEMS: MaintenanceItem[] = [
  { id: "MNT-001", machineId: "MCH-007", machineName: "Turbine Unit", risk: "high", predictedFailure: "Bearing failure within 48h", recommendation: "Immediate bearing replacement and thermal inspection. Schedule emergency downtime.", confidence: 94, dueDate: "2026-09-04", status: "pending" },
  { id: "MNT-002", machineId: "MCH-023", machineName: "Hydraulic Press", risk: "high", predictedFailure: "Hydraulic seal rupture within 72h", recommendation: "Replace hydraulic seals (Part #HP-4420). Pressure test after replacement.", confidence: 88, dueDate: "2026-09-05", status: "scheduled" },
  { id: "MNT-003", machineId: "MCH-038", machineName: "CNC Milling Machine", risk: "medium", predictedFailure: "Spindle bearing degradation within 2 weeks", recommendation: "Schedule spindle inspection. Replace bearings if runout exceeds 0.002mm.", confidence: 79, dueDate: "2026-09-16", status: "pending" },
  { id: "MNT-004", machineId: "MCH-013", machineName: "Air Compressor", risk: "medium", predictedFailure: "Valve wear — estimated 1 week", recommendation: "Inspect intake and discharge valves. Replace if valve leakage > 5%.", confidence: 72, dueDate: "2026-09-09", status: "pending" },
  { id: "MNT-005", machineId: "MCH-031", machineName: "Centrifugal Pump", risk: "low", predictedFailure: "Motor winding degradation — 3 weeks", recommendation: "Motor resistance test and winding inspection. Consider rewinding if resistance drops below spec.", confidence: 65, dueDate: "2026-09-23", status: "pending" },
  { id: "MNT-006", machineId: "MCH-002", machineName: "Conveyor Motor", risk: "low", predictedFailure: "Belt tension loss — 4 weeks", recommendation: "Belt tension measurement and adjustment. Inspect pulley alignment.", confidence: 61, dueDate: "2026-09-30", status: "completed" },
];

export const REPORTS: Report[] = [
  { id: "RPT-001", type: "Weekly Operations Summary", dateRange: "Aug 25 – Sep 01, 2026", machineFilter: "All Machines", generatedAt: "2026-09-01 08:00", size: "1.8 MB", status: "ready" },
  { id: "RPT-002", type: "Anomaly Incident Report", dateRange: "Sep 01 – Sep 02, 2026", machineFilter: "Zone A/B Machines", generatedAt: "2026-09-02 06:00", size: "843 KB", status: "ready" },
  { id: "RPT-003", type: "Maintenance Forecast Report", dateRange: "Sep 2026", machineFilter: "All Machines", generatedAt: "2026-09-02 09:30", size: "2.1 MB", status: "ready" },
  { id: "RPT-004", type: "Model Performance Report", dateRange: "Aug 2026", machineFilter: "All Machines", generatedAt: "2026-09-01 00:00", size: "3.4 MB", status: "ready" },
];

function generateSensorHistory(machineId: string, points = 60): SensorReading[] {
  const seed = parseInt(machineId.replace("MCH-", ""), 10);
  const machine = MACHINES.find(m => m.id === machineId) ?? MACHINES[0];
  const now = Date.now();
  return Array.from({ length: points }, (_, i) => {
    const t = new Date(now - (points - i) * 30_000);
    const noise = () => (Math.random() - 0.5) * 2;
    const trend = (i / points) * (seed % 3 === 0 ? 0.1 : -0.05);
    return {
      time: t.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      temperature: parseFloat((machine.temperature + noise() * 3 + trend * 5).toFixed(1)),
      vibration: parseFloat((machine.vibration + noise() * 0.5).toFixed(2)),
      humidity: parseFloat((machine.humidity + noise() * 2).toFixed(1)),
      pressure: parseFloat((machine.pressure + noise() * 0.3).toFixed(2)),
      energy: parseFloat((machine.energy + noise() * 5).toFixed(1)),
      anomalyScore: parseFloat(Math.min(1, Math.max(0, machine.anomalyScore + noise() * 0.08)).toFixed(3)),
    };
  });
}

export { generateSensorHistory };

export const ANOMALY_TREND_24H = Array.from({ length: 24 }, (_, i) => ({
  hour: `${String(i).padStart(2, "0")}:00`,
  anomalies: [0, 0, 1, 0, 0, 2, 1, 0, 3, 5, 4, 6, 8, 7, 5, 9, 12, 8, 6, 4, 3, 5, 7, 4][i],
  warnings: [1, 0, 2, 1, 0, 3, 2, 1, 4, 6, 5, 7, 9, 8, 6, 10, 14, 9, 7, 5, 4, 6, 8, 5][i],
}));

export const MODEL_METRICS = [
  { metric: "Recall", withDA: 0.924, withoutDA: 0.731 },
  { metric: "Specificity", withDA: 0.887, withoutDA: 0.802 },
  { metric: "MCC", withDA: 0.841, withoutDA: 0.612 },
  { metric: "PR-AUC", withDA: 0.913, withoutDA: 0.678 },
  { metric: "False Alarm Rate", withDA: 0.113, withoutDA: 0.198 },
];
