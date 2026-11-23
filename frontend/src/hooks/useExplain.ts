import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { ExplainResult } from "../types";

export type ExplainState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; data: ExplainResult }
  | { status: "error"; message: string };

/** On-demand SHAP explanation of a machine's latest saved reading (slow: first call can take several seconds). */
export function useExplain(machineId: string) {
  const [state, setState] = useState<ExplainState>({ status: "idle" });

  useEffect(() => {
    setState({ status: "idle" }); // a different machine -> forget the old explanation
  }, [machineId]);

  const run = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const data = await api.explain(machineId);
      setState({ status: "done", data });
    } catch (err) {
      setState({ status: "error", message: err instanceof ApiError ? err.message : "Could not explain this reading." });
    }
  }, [machineId]);

  return { state, run };
}