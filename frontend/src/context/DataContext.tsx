import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { openDashboardSocket } from "../lib/ws";
import { useAlerts } from "../hooks/useAlerts";
import { useMachines } from "../hooks/useMachines";
import { useMaintenance } from "../hooks/useMaintenance";
import { useModelInsights } from "../hooks/useModelMetrics";
import type { Alert, Machine, MaintenanceItem, Thresholds } from "../types";

interface ListState<T> {
  items: T[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

interface DataValue {
  machines: ListState<Machine>;
  alerts: ListState<Alert> & {
    busyId: string | null;
    actionError: string | null;
    updateStatus: (id: string, status: Alert["status"]) => Promise<void>;
  };
  maintenance: ListState<MaintenanceItem> & {
    busyId: string | null;
    actionError: string | null;
    updateStatus: (id: string, status: MaintenanceItem["status"]) => Promise<void>;
  };
  /** Warning / critical limits of the model's anomaly score (null until loaded). */
  thresholds: Thresholds | null;
  /** true while the dashboard WebSocket is connected (data is pushed, not only polled). */
  live: boolean;
}

const DataContext = createContext<DataValue | null>(null);

/** Loads the data that several screens share once, instead of every screen loading its own copy. */
export function DataProvider({ children }: { children: ReactNode }) {
  const machines = useMachines();
  const alerts = useAlerts();
  const maintenance = useMaintenance();
  const insights = useModelInsights(10 * 60_000);

  const [live, setLive] = useState(false);

  // Always call the newest refresh functions from the socket callback.
  const refreshers = useRef<Array<() => Promise<void>>>([]);
  refreshers.current = [machines.refresh, alerts.refresh, maintenance.refresh];

  useEffect(() => {
    let last = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      last = Date.now();
      refreshers.current.forEach((refresh) => void refresh());
    };
    const close = openDashboardSocket(
      () => {
        if (pending) return; // many machines update every second: refresh at most once per 2 s
        pending = setTimeout(() => {
          pending = null;
          run();
        }, Math.max(0, 2000 - (Date.now() - last)));
      },
      setLive,
    );
    return () => {
      close();
      if (pending) clearTimeout(pending);
    };
  }, []);

  const value: DataValue = {
    machines: { items: machines.data ?? [], loading: machines.loading, error: machines.error, refresh: machines.refresh },
    alerts: {
      items: alerts.data ?? [],
      loading: alerts.loading,
      error: alerts.error,
      refresh: alerts.refresh,
      busyId: alerts.busyId,
      actionError: alerts.actionError,
      updateStatus: alerts.updateStatus,
    },
    maintenance: {
      items: maintenance.data ?? [],
      loading: maintenance.loading,
      error: maintenance.error,
      refresh: maintenance.refresh,
      busyId: maintenance.busyId,
      actionError: maintenance.actionError,
      // Completing a job also closes the machine's alerts on the server, so reload them (and the machines) at once.
      updateStatus: async (id, status) => {
        await maintenance.updateStatus(id, status);
        if (status === "completed") {
          await alerts.refresh();
          await machines.refresh();
        }
      },
    },
    thresholds: insights.data?.thresholds ?? null,
    live,
  };

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataValue {
  const value = useContext(DataContext);
  if (!value) throw new Error("useData must be used inside <DataProvider>");
  return value;
}