import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../lib/api";
import { istDayStartUtc } from "../lib/format";
import type { Alert, AlertSummary } from "../types";
import { useResource } from "./useResource";

export type HistoryRange = "today" | "7d" | "30d" | "all";

export interface HistoryFilters {
  /** null = all machines */
  machineId: string | null;
  severity: "all" | "critical" | "warning";
  range: HistoryRange;
}

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = { machineId: null, severity: "all", range: "7d" };

const PAGE_SIZE = 20;
const REFRESH_MS = 15_000;

/** Start of the chosen period as UTC text (null = no limit). */
function rangeStart(range: HistoryRange): string | null {
  if (range === "today") return istDayStartUtc(0);
  if (range === "7d") return istDayStartUtc(6);
  if (range === "30d") return istDayStartUtc(29);
  return null;
}

/**
 * The incident History: resolved alerts, newest first, 20 at a time ("load more"), with the
 * summary numbers of the same filters. The first page refreshes itself every 15 s.
 */
export function useIncidentHistory(filters: HistoryFilters) {
  const { machineId, severity, range } = filters;
  const dateFrom = useMemo(() => rangeStart(range), [range]);
  const severityParam = severity === "all" ? null : severity;

  const first = useResource<Alert[]>(
    () => api.alertsPage({ view: "history", machineId, severity: severityParam, dateFrom, limit: PAGE_SIZE, offset: 0 }),
    [machineId, severityParam, dateFrom],
    REFRESH_MS,
  );
  const summary = useResource<AlertSummary>(
    () => api.alertSummary({ machineId, severity: severityParam, dateFrom }),
    [machineId, severityParam, dateFrom],
    REFRESH_MS,
  );

  // Older pages that were loaded with "Load more".
  const [extra, setExtra] = useState<Alert[]>([]);
  const [moreAvailable, setMoreAvailable] = useState<boolean | null>(null); // null = decided by the first page
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const filterKey = `${machineId}|${severityParam}|${dateFrom}`;
  const generation = useRef(0);

  useEffect(() => {
    generation.current += 1; // answers for the old filters must not be added
    setExtra([]);
    setMoreAvailable(null);
    setLoadingMore(false);
    setMoreError(null);
  }, [filterKey]);

  const items = useMemo(() => {
    const seen = new Set<string>();
    const merged: Alert[] = [];
    for (const alert of [...(first.data ?? []), ...extra]) {
      if (seen.has(alert.id)) continue; // a new incident shifts the pages: never show one twice
      seen.add(alert.id);
      merged.push(alert);
    }
    return merged;
  }, [first.data, extra]);

  const hasMore = moreAvailable ?? (first.data?.length ?? 0) >= PAGE_SIZE;

  const loadMore = useCallback(async () => {
    const mine = generation.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await api.alertsPage({
        view: "history", machineId, severity: severityParam, dateFrom, limit: PAGE_SIZE, offset: items.length,
      });
      if (mine !== generation.current) return;
      setExtra((old) => [...old, ...page]);
      setMoreAvailable(page.length >= PAGE_SIZE);
    } catch (err) {
      if (mine !== generation.current) return;
      setMoreError(err instanceof ApiError ? err.message : "Could not load more.");
    } finally {
      if (mine === generation.current) setLoadingMore(false);
    }
  }, [machineId, severityParam, dateFrom, items.length]);

  const refresh = useCallback(async () => {
    await Promise.all([first.refresh(), summary.refresh()]);
  }, [first.refresh, summary.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    items,
    loading: first.loading,
    error: first.error ?? moreError,
    summary: summary.data,
    hasMore,
    loadingMore,
    loadMore,
    refresh,
  };
}