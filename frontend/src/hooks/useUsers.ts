import { useCallback, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Role, UserRecord } from "../types";
import { useResource } from "./useResource";

export function useUsers() {
  const resource = useResource<UserRecord[]>(() => api.users(), []);
  const [saving, setSaving] = useState(false);
  /** email of the row whose Activate/Deactivate/Delete request is running */
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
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

  const setActive = useCallback(
    async (email: string, isActive: boolean): Promise<boolean> => {
      setBusyEmail(email);
      setActionError(null);
      try {
        await api.setUserActive(email, isActive);
        await refresh();
        return true;
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : "Could not change the user's status.");
        return false;
      } finally {
        setBusyEmail(null);
      }
    },
    [refresh],
  );

  const remove = useCallback(
    async (email: string): Promise<boolean> => {
      setBusyEmail(email);
      setActionError(null);
      try {
        await api.deleteUser(email);
        await refresh();
        return true;
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : "Could not delete the user.");
        return false;
      } finally {
        setBusyEmail(null);
      }
    },
    [refresh],
  );

  return { ...resource, saving, busyEmail, actionError, create, setActive, remove };
}