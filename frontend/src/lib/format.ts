import type { MachineStatus, Thresholds } from "../types";

/** "2025-03-11T09:22:00+00:00" -> "2025-03-11 09:22" (the times in the data are UTC) */
export const fmtDateTime = (iso: string | undefined | null): string =>
  iso ? iso.slice(0, 16).replace("T", " ") : "-";

export const fmtDateTimeSec = (iso: string | undefined | null): string =>
  iso ? iso.slice(0, 19).replace("T", " ") : "-";

export const fmtDate = (iso: string | undefined | null): string => (iso ? iso.slice(0, 10) : "-");

export const fmtTimeSec = (iso: string | undefined | null): string => (iso ? iso.slice(11, 19) : "");

/** 0.4324 -> "43.2%" */
export const fmtPct = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined ? "-" : `${(value * 100).toFixed(digits)}%`;

export const fmtScore = (score: number): string => (score >= 100 ? score.toFixed(0) : score.toFixed(2));

export type Level = "normal" | "warning" | "critical";

/** Where an anomaly score sits relative to the model's thresholds (null = thresholds not loaded yet). */
export function levelOf(score: number, thresholds: Thresholds | null): Level {
  if (!thresholds) return "normal";
  if (score > thresholds.critical) return "critical";
  if (score > thresholds.warning) return "warning";
  return "normal";
}

export const LEVEL_COLOR: Record<Level, string> = {
  normal: "#22c55e",
  warning: "#f59e0b",
  critical: "#ef4444",
};

export const STATUS_COLOR: Record<MachineStatus, string> = {
  normal: "#22c55e",
  warning: "#f59e0b",
  critical: "#ef4444",
  idle: "#94a3b8",
};

/** Width (0-100) of a score bar: the full bar is the critical threshold. */
export function scoreBarPct(score: number, thresholds: Thresholds | null): number {
  if (!thresholds || thresholds.critical <= 0) return 0;
  return Math.max(0, Math.min(100, (score / thresholds.critical) * 100));
}

/** Model feature name -> key used in stored readings */
export const readingKey = (feature: string): string => (feature === "energy_consumption" ? "energy" : feature);

export const FEATURE_LABEL: Record<string, string> = {
  temperature: "Temperature",
  vibration: "Vibration",
  humidity: "Humidity",
  pressure: "Pressure",
  energy_consumption: "Energy consumption",
  energy: "Energy consumption",
};

export const featureLabel = (feature: string): string => FEATURE_LABEL[feature] ?? feature;