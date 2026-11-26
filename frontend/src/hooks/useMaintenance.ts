import { useCallback, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { MaintenanceItem } from "../types";
import { useResource } from "./useResource";

export function useMaintenance() {
  const resource = useResource<MaintenanceItem[]>(() => api.maintenance(), [], 15_000);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { refresh } = resource;

  /** Moves an item forward (pending -> scheduled -> completed). The backend enforces the order. */
  const updateStatus = useCallback(
    async (id: string, status: MaintenanceItem["status"]) => {
      setBusyId(id);
      setActionError(null);
      try {
        await api.updateMaintenance(id, status);
        await refresh();
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : "Could not update the maintenance item.");
        await refresh();
      } finally {
        setBusyId(null);
      }
    },
    [refresh],
  );

  return { ...resource, busyId, actionError, updateStatus };
}