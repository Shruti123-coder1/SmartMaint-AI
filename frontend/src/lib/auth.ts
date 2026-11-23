import type { Role } from "../types";

const STORAGE_KEY = "smartmaint.session";

export interface Session {
  token: string;
  role: Role;
  email: string;
  /** Unix seconds, or null if the token has no expiry. */
  expiresAt: number | null;
}

function decodePayload(token: string): { sub?: string; role?: Role; exp?: number } {
  try {
    const part = token.split(".")[1];
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return {};
  }
}

export function sessionFromToken(token: string, role: Role): Session {
  const payload = decodePayload(token);
  return { token, role, email: payload.sub ?? "", expiresAt: payload.exp ?? null };
}

export function saveSession(session: Session): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* storage can be unavailable (private mode); the session then lives only in memory */
  }
  memorySession = session;
}

let memorySession: Session | null = null;

export function getSession(): Session | null {
  let session = memorySession;
  if (!session) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      session = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      session = null;
    }
  }
  if (session && session.expiresAt !== null && session.expiresAt * 1000 <= Date.now()) {
    clearSession();
    return null;
  }
  memorySession = session;
  return session;
}

export function getToken(): string | null {
  return getSession()?.token ?? null;
}

export function clearSession(): void {
  memorySession = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

let unauthorizedListener: (() => void) | null = null;

/** App.tsx registers here so an expired/invalid token sends the user back to the login screen. */
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListener = listener;
  return () => {
    if (unauthorizedListener === listener) unauthorizedListener = null;
  };
}

export function handleUnauthorized(): void {
  clearSession();
  unauthorizedListener?.();
}