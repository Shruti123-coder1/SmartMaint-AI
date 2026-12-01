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

/* ------------------------------------------------------------------ */
/* India time (IST) - the stored times are UTC, people read local time */
/* ------------------------------------------------------------------ */

const IST = "Asia/Kolkata";

/** Stored UTC text ("2026-11-28T11:54:12.345+00:00", also without a zone) -> Date, or null. */
export function parseUtc(iso: string | undefined | null): Date | null {
  if (!iso) return null;
  const text = /([zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

const istTime = new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit", hour12: false });
const istTimeSec = new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const istDay = new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" });
const istDayLong = new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short", year: "numeric", weekday: "short" });
const istDayShort = new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short" });

/** "17:24" in IST ("-" when there is no time) */
export const fmtIst = (iso: string | undefined | null): string => {
  const date = parseUtc(iso);
  return date ? istTime.format(date) : "-";
};

/** "17:24:05" in IST */
export const fmtIstSec = (iso: string | undefined | null): string => {
  const date = parseUtc(iso);
  return date ? istTimeSec.format(date) : "-";
};

/** "29 Nov, 17:24" in IST */
export const fmtIstDateTime = (iso: string | undefined | null): string => {
  const date = parseUtc(iso);
  return date ? `${istDayShort.format(date)}, ${istTime.format(date)}` : "-";
};

/** "2026-11-29": the IST calendar day of a time (used to group the History by day). */
export const istDayKey = (iso: string | undefined | null): string => {
  const date = parseUtc(iso);
  return date ? istDay.format(date) : "";
};

/** Heading of a day group: Today / Yesterday / "27 Nov 2026, Fri". */
export function istDayLabel(dayKey: string, now: Date = new Date()): string {
  if (!dayKey) return "Unknown date";
  const today = istDay.format(now);
  const yesterday = istDay.format(new Date(now.getTime() - 24 * 3600 * 1000));
  if (dayKey === today) return "Today";
  if (dayKey === yesterday) return "Yesterday";
  const date = new Date(`${dayKey}T12:00:00+05:30`);
  return Number.isNaN(date.getTime()) ? dayKey : istDayLong.format(date);
}

/** Start of the IST day that is `daysBack` days before today, as UTC text for the backend's ?dateFrom= */
export function istDayStartUtc(daysBack: number, now: Date = new Date()): string {
  const key = istDay.format(new Date(now.getTime() - daysBack * 24 * 3600 * 1000));
  return new Date(`${key}T00:00:00+05:30`).toISOString().slice(0, 19);
}

/** 90 -> "1 min 30 s", 3900 -> "1 h 5 min", null -> "-" */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "-";
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) {
    const rest = total % 60;
    return rest && minutes < 10 ? `${minutes} min ${rest} s` : `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

/** Seconds from a UTC text until now (null when the text cannot be read). */
export function secondsSince(iso: string | undefined | null, now: Date = new Date()): number | null {
  const date = parseUtc(iso);
  return date ? Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000)) : null;
}