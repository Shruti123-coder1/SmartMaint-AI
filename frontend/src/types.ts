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

export type AlertSeverity = "critical" | "warning" | "info";

export interface AlertEvent {
  time: string;
  type: string; // started | escalated | acknowledged | recovered | resolved
  severity?: string | null;
  by?: string | null;
}

export interface Alert {
  id: string;
  timestamp: string;
  machineId: string;
  machineName: string;
  severity: AlertSeverity;
  failureType: string;
  status: "open" | "acknowledged" | "resolved";
  description: string;

  startedAt?: string | null;
  currentSeverity?: AlertSeverity | "normal" | null;
  peakSeverity?: AlertSeverity | null;
  lastSeenAt?: string | null;
  lastScore?: number | null;
  peakScore?: number | null;
  readingCount?: number | null;
  acknowledgedAt?: string | null;
  acknowledgedBy?: string | null;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  recoveredAt?: string | null;
  endedAt?: string | null;
  durationSeconds?: number | null;
  closeReason?: "recovered" | "escalated" | "manual" | null;
  events?: AlertEvent[] | null;
}

/** One line of the History's machine list. */
export interface MachineHistory {
  machineId: string;
  machineName: string;
  total: number;
  critical: number;
  warning: number;
  lastStartedAt?: string | null;
  lastEndedAt?: string | null;
}

export interface AlertSummary {
  total: number;
  critical: number;
  warning: number;
  avgDurationSeconds?: number | null;
  longestDurationSeconds?: number | null;
  lastEndedAt?: string | null;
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
  /** when the job was created (jobs from before this field have none) */
  createdAt?: string | null;
  scheduledAt?: string | null;
  scheduledBy?: string | null;
  completedAt?: string | null;
  completedBy?: string | null;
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
  | "history"
  | "alerts"
  | "maintenance"
  | "reports"
  | "modelinsights"
  | "settings"
  | "profile";

/* ------------------------------------------------------------------ */
/* Types for data that comes from the backend (Phases 10-12)           */
/* ------------------------------------------------------------------ */

export type Severity = "Normal" | "Warning" | "Critical";

export interface Thresholds {
  warning: number;
  critical: number;
}

export interface MetricStat {
  mean: number;
  std: number;
}

export interface ValidationRow {
  variant: string;
  Precision: MetricStat;
  Recall: MetricStat;
  F1: MetricStat;
  MCC: MetricStat;
  ROC_AUC: MetricStat;
  False_Alarm_Rate: MetricStat;
}

export interface BeforeAfterMetrics {
  MMD: number;
  Domain_Acc: number;
  Precision?: number | null;
  Recall?: number | null;
  F1?: number | null;
  MCC?: number | null;
  ROC_AUC?: number | null;
}

export interface ModelInsights {
  features: string[];
  sequence_length: number;
  fusion_weights: { dae: number; gru: number };
  thresholds: Thresholds;
  before_da: BeforeAfterMetrics;
  after_da: BeforeAfterMetrics;
  domain_adaptation_success: boolean;
  mmd_improvement_percent: number;
  validation: ValidationRow[];
  validation_seeds: number | null;
  caveats: string[];
}

export interface TrendPoint {
  hour: string;
  avgScore: number;
  maxScore: number;
  readings: number;
  warnings: number;
  anomalies: number;
}

export interface ExplainResult {
  machineId: string;
  readingTime: string;
  domain: string;
  method: string;
  features: string[];
  rawValues: Record<string, number>;
  scaledValues: Record<string, number>;
  anomalyScore: number;
  baseValue: number;
  contributions: Record<string, number>;
  sharePercent: Record<string, number>;
  topFeature: string;
  recommendation: string;
  computedMs: number;
}

export interface LiveHello {
  type: "hello";
  machineId: string;
  mode: string;
  note: string;
  intervalSeconds: number;
  scenario: string;
  features: string[];
  thresholds: Thresholds;
}

export interface LiveReading {
  type: "reading";
  machineId: string;
  time: string;
  temperature: number;
  vibration: number;
  humidity: number;
  pressure: number;
  energy: number;
  anomalyScore: number;
  severity: Severity;
  status: MachineStatus;
  dominantSensor: string;
  recommendation: string;
  usedGru: boolean;
  replay: { index: number; total: number; groundTruthAnomaly: boolean };
}

export interface UserRecord {
  email: string;
  role: Role;
  is_active: boolean;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  role: Role;
}

export interface HealthInfo {
  status: string;
  mongodb_connected: boolean;
  ml_artifacts_loaded: boolean;
}

export interface CountMap {
  [key: string]: number;
}

/** What GET /reports/{id}/download returns. */
export interface ReportContent {
  report: { id: string; type: string; dateRange: string; machineFilter: string };
  generatedAt: string;
  machines: { total: number; byStatus: CountMap };
  alerts: { total: number; bySeverity: CountMap; byStatus: CountMap };
  maintenance: { total: number; byRisk: CountMap; byStatus: CountMap };
  note: string;
}