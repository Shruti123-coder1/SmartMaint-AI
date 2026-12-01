import { useMemo } from "react";
import { useData } from "../context/DataContext";
import { buildAttention, type Attention } from "../lib/attention";

/** machineId -> what is still open (alerts not resolved, maintenance not completed). Updates by itself. */
export function useConditions(): Map<string, Attention> {
  const { alerts, maintenance } = useData();
  return useMemo(() => buildAttention(alerts.items, maintenance.items), [alerts.items, maintenance.items]);
}