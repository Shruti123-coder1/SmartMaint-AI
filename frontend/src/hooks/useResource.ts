import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";

export interface Resource<T> {
  data: T | null;
  error: string | null;
  /** true only until the first response (or error) arrives */
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Loads something from the backend, optionally keeps refreshing it, and
 * ignores answers that arrive late (after the inputs changed or the
 * component went away).
 */
export function useResource<T>(
  fetcher: () => Promise<T>,
  deps: ReadonlyArray<unknown>,
  intervalMs?: number,
): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const load = useCallback(async () => {
    const mine = generation.current;
    try {
      const result = await fetcherRef.current();
      if (mine !== generation.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (mine !== generation.current) return;
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      if (mine === generation.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    generation.current += 1; // invalidates answers that are still on the way
    setData(null);
    setError(null);
    setLoading(true);
    void load();
    if (!intervalMs) return () => { generation.current += 1; };
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, intervalMs);
    return () => {
      clearInterval(timer);
      generation.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs]);

  return { data, error, loading, refresh: load };
}