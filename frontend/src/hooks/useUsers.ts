import { useCallback, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Role, UserRecord } from "../types";
import { useResource } from "./useResource";

export function useUsers() {
  const resource = useResource<UserRecord[]>(() => api.users(), []);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { refresh } = resource;

  const create = useCallback(
    async (payload: { email: string; password: string; role: Role }): Promise<boolean> => {
      setSaving(true);
      setActionError(null);
      try {
        await api.createUser(payload);
        await refresh();
        return true;
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : "Could not create the user.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [refresh],
  );

  return { ...resource, saving, actionError, create };
}