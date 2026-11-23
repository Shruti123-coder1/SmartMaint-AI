import { createContext, useContext, type ReactNode } from "react";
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
}

const DataContext = createContext<DataValue | null>(null);

/** Loads the data that several screens share once, instead of every screen loading its own copy. */
export function DataProvider({ children }: { children: ReactNode }) {
  const machines = useMachines();
  const alerts = useAlerts();
  const maintenance = useMaintenance();
  const insights = useModelInsights(10 * 60_000);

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
      updateStatus: maintenance.updateStatus,
    },
    thresholds: insights.data?.thresholds ?? null,
  };

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataValue {
  const value = useContext(DataContext);
  if (!value) throw new Error("useData must be used inside <DataProvider>");
  return value;
}