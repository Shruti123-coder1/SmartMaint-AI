import { api } from "../lib/api";
import type { Machine } from "../types";
import { useResource } from "./useResource";

/** All machines, refreshed every 5 s as a safety net; the dashboard WebSocket (DataContext) refreshes them instantly. */
export function useMachines() {
  return useResource<Machine[]>(() => api.machines(), [], 5_000);
}