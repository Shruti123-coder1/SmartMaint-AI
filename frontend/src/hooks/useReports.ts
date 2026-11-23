import { useCallback, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Report } from "../types";
import { useResource } from "./useResource";

export function useReports() {
  // Faster refresh while a report is being generated, slow otherwise.
  const [generating, setGenerating] = useState(false);
  const resource = useResource<Report[]>(
    async () => {
      const list = await api.reports();
      setGenerating(list.some((r) => r.status === "generating"));
      return list;
    },
    [],
    generating ? 1500 : 20_000,
  );
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { refresh } = resource;

  const create = useCallback(
    async (payload: { type: string; dateRange: string; machineFilter: string }): Promise<boolean> => {
      setCreating(true);
      setActionError(null);
      try {
        await api.createReport(payload);
        await refresh();
        return true;
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : "Could not create the report.");
        return false;
      } finally {
        setCreating(false);
      }
    },
    [refresh],
  );

  return { ...resource, creating, actionError, create };
}