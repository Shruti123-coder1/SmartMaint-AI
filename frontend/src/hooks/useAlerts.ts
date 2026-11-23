import { useCallback, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Alert } from "../types";
import { useResource } from "./useResource";

export function useAlerts() {
  const resource = useResource<Alert[]>(() => api.alerts(), [], 15_000);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { refresh } = resource;

  /** Moves an alert forward (open -> acknowledged -> resolved). The backend enforces the order. */
  const updateStatus = useCallback(
    async (id: string, status: Alert["status"]) => {
      setBusyId(id);
      setActionError(null);
      try {
        await api.updateAlert(id, status);
        await refresh();
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : "Could not update the alert.");
        await refresh();
      } finally {
        setBusyId(null);
      }
    },
    [refresh],
  );

  return { ...resource, busyId, actionError, updateStatus };
}