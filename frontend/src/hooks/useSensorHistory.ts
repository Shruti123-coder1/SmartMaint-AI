import { api } from "../lib/api";
import type { SensorReading } from "../types";
import { useResource } from "./useResource";

/** The newest `limit` saved readings of a machine, oldest first. */
export function useSensorHistory(machineId: string | null, limit = 30) {
  return useResource<SensorReading[]>(
    async () => (machineId ? api.history(machineId, limit) : []),
    [machineId, limit],
  );
}