export type Role = "operator" | "admin";

export type MachineStatus = "normal" | "warning" | "critical" | "idle";

export interface Machine {
  id: string;
  name: string;
  type: string;
  location: string;
  status: MachineStatus;
  lastReading: string;
  temperature: number;
  vibration: number;
  humidity: number;
  pressure: number;
  energy: number;
  anomalyScore: number;
  uptime: number;
}

export interface Alert {
  id: string;
  timestamp: string;
  machineId: string;
  machineName: string;
  severity: "critical" | "warning" | "info";
  failureType: string;
  status: "open" | "acknowledged" | "resolved";
  description: string;
}

export interface MaintenanceItem {
  id: string;
  machineId: string;
  machineName: string;
  risk: "high" | "medium" | "low";
  predictedFailure: string;
  recommendation: string;
  confidence: number;
  dueDate: string;
  status: "pending" | "scheduled" | "completed";
}

export interface SensorReading {
  time: string;
  temperature: number;
  vibration: number;
  humidity: number;
  pressure: number;
  energy: number;
  anomalyScore: number;
}

export interface Report {
  id: string;
  type: string;
  dateRange: string;
  machineFilter: string;
  generatedAt: string;
  size: string;
  status: "ready" | "generating";
}

export type Screen =
  | "dashboard"
  | "machines"
  | "livemonitor"
  | "alerts"
  | "maintenance"
  | "reports"
  | "modelinsights"
  | "settings";
