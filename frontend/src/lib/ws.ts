import type { LiveHello, LiveReading } from "../types";
import { API_BASE } from "./api";
import { getToken } from "./auth";

export type LiveStatus = "connecting" | "live" | "reconnecting" | "closed" | "error";
export type Scenario = "random" | "anomaly";

export interface LiveHandlers {
  onStatus: (status: LiveStatus, detail?: string) => void;
  onHello: (hello: LiveHello) => void;
  onReading: (reading: LiveReading) => void;
  /** An {"type":"error"} message sent by the server. */
  onServerError: (detail: string) => void;
}

const MAX_ATTEMPTS = 5;

function wsUrl(machineId: string, scenario: Scenario): string {
  const base = API_BASE.replace(/^http/, "ws"); // http -> ws, https -> wss
  const token = encodeURIComponent(getToken() ?? "");
  return `${base}/ws/live/${encodeURIComponent(machineId)}?token=${token}&scenario=${scenario}`;
}

/**
 * Opens the live stream of one machine and keeps it open: if the connection
 * drops it reconnects with a growing delay (1 s, 2 s, 4 s ... max 10 s) and
 * gives up after MAX_ATTEMPTS failed attempts in a row.
 * Call the returned function to close it for good.
 */
export function openLiveSocket(machineId: string, scenario: Scenario, handlers: LiveHandlers): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (stopped) return;
    handlers.onStatus(failures === 0 ? "connecting" : "reconnecting");
    let opened = false;
    const ws = new WebSocket(wsUrl(machineId, scenario));
    socket = ws;

    ws.onopen = () => {
      opened = true;
    };
    ws.onmessage = (event) => {
      let message: { type?: string } & Record<string, unknown>;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === "hello") {
        failures = 0;
        handlers.onStatus("live");
        handlers.onHello(message as unknown as LiveHello);
      } else if (message.type === "reading") {
        handlers.onReading(message as unknown as LiveReading);
      } else if (message.type === "error") {
        handlers.onServerError(String(message.detail ?? "server error"));
      }
    };
    ws.onclose = () => {
      if (stopped) return;
      failures = opened ? 1 : failures + 1;
      if (failures > MAX_ATTEMPTS) {
        handlers.onStatus(
          "error",
          opened ? "The live stream keeps closing." : "Cannot open the live stream (backend down, or the login expired).",
        );
        return;
      }
      handlers.onStatus("reconnecting");
      timer = setTimeout(connect, Math.min(10_000, 1000 * 2 ** (failures - 1)));
    };
    ws.onerror = () => {
      /* onclose always follows and handles the retry */
    };
  };

  connect();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close();
    handlers.onStatus("closed");
  };
}

/**
 * Dashboard feed: the backend sends a small "fleet_update" message whenever any
 * machine got a new reading. `onUpdate` is called for each one (the caller decides
 * what to refresh), `onStatus` tells whether the live connection is up.
 * Reconnects by itself (3 s) until the returned function is called.
 */
export function openDashboardSocket(onUpdate: () => void, onStatus: (live: boolean) => void): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (stopped) return;
    const base = API_BASE.replace(/^http/, "ws");
    const ws = new WebSocket(`${base}/ws/dashboard?token=${encodeURIComponent(getToken() ?? "")}`);
    socket = ws;
    ws.onopen = () => onStatus(true);
    ws.onmessage = () => onUpdate();
    ws.onclose = () => {
      onStatus(false);
      if (!stopped) timer = setTimeout(connect, 3000);
    };
    ws.onerror = () => {
      /* onclose always follows */
    };
  };

  connect();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close();
  };
}