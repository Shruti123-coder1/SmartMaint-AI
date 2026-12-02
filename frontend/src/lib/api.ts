import type {
  Alert, AlertSummary, ExplainResult, HealthInfo, LoginResponse, Machine, MachineHistory, MaintenanceItem, ModelInsights,
  Report, ReportContent, Role, SensorReading, TrendPoint, UserRecord,
} from "../types";
import { getToken, handleUnauthorized } from "./auth";

/** Backend base URL. Override with VITE_API_URL in frontend/.env */
export const API_BASE: string = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function detailToMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    // FastAPI validation errors: [{ loc, msg, type }]
    return detail.map((d) => (typeof d?.msg === "string" ? d.msg : "invalid value")).join("; ");
  }
  return fallback;
}

interface RequestOptions {
  /** false = do not send the token and do not treat 401 as "session expired" (login, health). */
  auth?: boolean;
}

async function send(method: string, path: string, body: unknown, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token && options.auth !== false) headers["Authorization"] = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, `Cannot reach the backend at ${API_BASE}. Is it running (and is CORS_ORIGINS set)?`);
  }
  if (response.status === 401 && options.auth !== false) handleUnauthorized();
  if (!response.ok) {
    let detail: unknown;
    try {
      detail = (await response.json())?.detail;
    } catch {
      detail = undefined;
    }
    throw new ApiError(response.status, detailToMessage(detail, `Request failed (${response.status})`));
  }
  return response;
}

async function request<T>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  const response = await send(method, path, body, options);
  return (await response.json()) as T;
}

/* ---- backend shapes that differ slightly from the UI types ---- */

interface MaintenanceApi extends Omit<MaintenanceItem, "confidence"> {
  /** 0..1 from the backend */
  confidence: number;
}

const toMaintenance = (item: MaintenanceApi): MaintenanceItem => ({
  ...item,
  confidence: Math.round(item.confidence * 100), // the UI shows a percentage
});

/** Filters of the incident History (the backend's GET /alerts and GET /alerts/summary). */
export interface AlertQuery {
  view?: "active" | "history";
  machineId?: string | null;
  severity?: "critical" | "warning" | null;
  /** UTC text, e.g. 2026-11-22T00:00:00 */
  dateFrom?: string | null;
  limit?: number;
  offset?: number;
}

function alertQueryString(query: AlertQuery): string {
  const params = new URLSearchParams();
  if (query.view) params.set("view", query.view);
  if (query.machineId) params.set("machineId", query.machineId);
  if (query.severity) params.set("severity", query.severity);
  if (query.dateFrom) params.set("dateFrom", query.dateFrom);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const api = {
  login: (email: string, password: string) =>
    request<LoginResponse>("POST", "/auth/login", { email, password }, { auth: false }),
  health: () => request<HealthInfo>("GET", "/health", undefined, { auth: false }),

  machines: () => request<Machine[]>("GET", "/machines"),
  history: (machineId: string, limit = 30) =>
    request<SensorReading[]>("GET", `/machines/${encodeURIComponent(machineId)}/history?limit=${limit}`),

  alerts: (limit = 500) => request<Alert[]>("GET", `/alerts?limit=${limit}`),
  /** One page of alerts with filters (used by the History). */
  alertsPage: (query: AlertQuery) => request<Alert[]>("GET", `/alerts${alertQueryString(query)}`),
  /** Count / average / longest duration of the same History filters. */
  alertSummary: (query: AlertQuery) =>
    request<AlertSummary>("GET", `/alerts/summary${alertQueryString({ ...query, view: undefined, limit: undefined, offset: undefined })}`),
  /** The machines that have History (with their incident counts), newest incident first. */
  alertMachines: (query: AlertQuery) =>
    request<MachineHistory[]>("GET", `/alerts/machines${alertQueryString({ ...query, view: undefined, machineId: undefined, limit: undefined, offset: undefined })}`),
  updateAlert: (id: string, status: Alert["status"]) =>
    request<Alert>("PATCH", `/alerts/${encodeURIComponent(id)}`, { status }),

  maintenance: async () => (await request<MaintenanceApi[]>("GET", "/maintenance?limit=500")).map(toMaintenance),
  updateMaintenance: async (id: string, status: MaintenanceItem["status"]) =>
    toMaintenance(await request<MaintenanceApi>("PATCH", `/maintenance/${encodeURIComponent(id)}`, { status })),

  reports: () => request<Report[]>("GET", "/reports?limit=200"),
  createReport: (payload: { type: string; dateRange: string; machineFilter: string }) =>
    request<Report>("POST", "/reports", payload),
  reportContent: (id: string) => request<ReportContent>("GET", `/reports/${encodeURIComponent(id)}/download`),

  modelInsights: () => request<ModelInsights>("GET", "/model/insights"),
  anomalyTrend: (hours = 24, machineId?: string) =>
    request<TrendPoint[]>(
      "GET",
      `/model/anomaly-trend?hours=${hours}${machineId ? `&machineId=${encodeURIComponent(machineId)}` : ""}`,
    ),
  explain: (machineId: string) => request<ExplainResult>("GET", `/model/explain/${encodeURIComponent(machineId)}`),

  users: () => request<UserRecord[]>("GET", "/settings/users/"),
  createUser: (payload: { email: string; password: string; role: Role }) =>
    request<UserRecord>("POST", "/settings/users/", payload),
  setUserActive: (email: string, is_active: boolean) =>
    request<UserRecord>("PATCH", `/settings/users/${encodeURIComponent(email)}/status`, { is_active }),
  deleteUser: (email: string) =>
    request<{ message: string }>("DELETE", `/settings/users/${encodeURIComponent(email)}`),
};

/** Downloads a finished report as a .json file (the download needs the auth header, so a plain link would not work). */
export async function downloadReportFile(id: string): Promise<void> {
  const response = await send("GET", `/reports/${encodeURIComponent(id)}/download`, undefined, {});
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${id}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}