import type { Alert, MachineStatus, MaintenanceItem } from "../types";

/**
 * The condition of a machine = what its sensors say NOW + what is still open for it.
 *
 *   normal     sensors Normal and nothing open
 *   warning    sensors say Warning
 *   critical   sensors say Critical
 *   awaiting   sensors are Normal again, but a maintenance job is not completed yet
 *   review     sensors are Normal again, no maintenance job, but an alert is not resolved yet
 *   idle       no sensor data
 *
 * A machine is only "normal" again when the maintenance is completed and the alert is resolved.
 */
export type Condition = "normal" | "warning" | "critical" | "awaiting" | "review" | "idle";

/** What is still open for one machine. */
export interface Attention {
  /** alerts that are not Resolved yet */
  alerts: number;
  /** maintenance jobs that are not Completed yet */
  jobs: number;
}

/** machineId -> open alerts / open maintenance jobs (machines with nothing open are not in the map). */
export function buildAttention(alerts: Alert[], maintenance: MaintenanceItem[]): Map<string, Attention> {
  const map = new Map<string, Attention>();
  const entry = (machineId: string): Attention => {
    let item = map.get(machineId);
    if (!item) {
      item = { alerts: 0, jobs: 0 };
      map.set(machineId, item);
    }
    return item;
  };

  for (const alert of alerts) {
    if (alert.status !== "resolved") entry(alert.machineId).alerts += 1;
  }
  for (const job of maintenance) {
    if (job.status !== "completed") entry(job.machineId).jobs += 1;
  }
  return map;
}

export function conditionOf(sensorStatus: MachineStatus, attention: Attention | undefined): Condition {
  if (sensorStatus === "warning" || sensorStatus === "critical") return sensorStatus;
  if (sensorStatus === "idle") return "idle";
  if (attention && attention.jobs > 0) return "awaiting";
  if (attention && attention.alerts > 0) return "review";
  return "normal";
}

/** One sentence for tooltips. */
export function conditionHint(condition: Condition, attention: Attention | undefined): string {
  if (condition === "awaiting") return `Sensors are normal again, but ${attention?.jobs ?? 0} maintenance job(s) are not completed yet.`;
  if (condition === "review") return `Sensors are normal again, but ${attention?.alerts ?? 0} alert(s) are not resolved yet.`;
  return "";
}