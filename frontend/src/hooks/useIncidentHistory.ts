import { useMemo } from "react";
import { api } from "../lib/api";
import { istDayStartUtc } from "../lib/format";
import type { Alert, MachineHistory } from "../types";
import { useResource } from "./useResource";

export type HistoryRange = "today" | "7d" | "30d" | "all";

export interface HistoryFilters {
  severity: "all" | "critical" | "warning";
  range: HistoryRange;
}

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = { severity: "all", range: "all" };

/** The backend sends at most this many alerts per request. */
export const MAX_INCIDENTS_PER_MACHINE = 500;

const REFRESH_MS = 15_000;

/** Start of the chosen period as UTC text (null = no limit). */
function rangeStart(range: HistoryRange): string | null {
  if (range === "today") return istDayStartUtc(0);
  if (range === "7d") return istDayStartUtc(6);
  if (range === "30d") return istDayStartUtc(29);
  return null;
}

/** The machines that have History, with their incident counts. Newest incident first. */
export function useHistoryMachines(filters: HistoryFilters) {
  const dateFrom = useMemo(() => rangeStart(filters.range), [filters.range]);
  const severity = filters.severity === "all" ? null : filters.severity;
  return useResource<MachineHistory[]>(
    () => api.alertMachines({ severity, dateFrom }),
    [severity, dateFrom],
    REFRESH_MS,
  );
}

/** Every incident of ONE machine (newest first). No paging: the whole story of the machine. */
export function useMachineIncidents(machineId: string | null, filters: HistoryFilters) {
  const dateFrom = useMemo(() => rangeStart(filters.range), [filters.range]);
  const severity = filters.severity === "all" ? null : filters.severity;
  return useResource<Alert[]>(
    () =>
      machineId
        ? api.alertsPage({ view: "history", machineId, severity, dateFrom, limit: MAX_INCIDENTS_PER_MACHINE })
        : Promise.resolve([]),
    [machineId, severity, dateFrom],
    REFRESH_MS,
  );
}