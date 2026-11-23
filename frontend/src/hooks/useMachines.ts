import { api } from "../lib/api";
import type { Machine } from "../types";
import { useResource } from "./useResource";

/** All machines, refreshed every 10 s (the live simulator updates them in the database). */
export function useMachines() {
  return useResource<Machine[]>(() => api.machines(), [], 10_000);
}