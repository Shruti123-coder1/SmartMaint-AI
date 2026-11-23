import { api } from "../lib/api";
import type { ModelInsights, TrendPoint } from "../types";
import { useResource } from "./useResource";

/** Model facts, domain-adaptation results and multi-seed validation (GET /model/insights). */
export function useModelInsights(intervalMs?: number) {
  return useResource<ModelInsights>(() => api.modelInsights(), [], intervalMs);
}

/** Hourly warning/anomaly counts (GET /model/anomaly-trend). */
export function useAnomalyTrend(hours = 24, machineId?: string, intervalMs = 30_000) {
  return useResource<TrendPoint[]>(() => api.anomalyTrend(hours, machineId), [hours, machineId], intervalMs);
}