import { AsyncLocalStorage } from "node:async_hooks";
import { resolvePersistenceMode } from "./runtime-mode";
import {
  loadRemoteDataset,
  syncRemoteDatasetChanges,
  type RemoteDatasetHandle,
} from "./supabase-dataset-adapter";
import type { HouseholdDataset } from "./types";

interface RequestDatasetStore {
  userId: string;
  dataset: HouseholdDataset;
  dirty: boolean;
  remoteHandle?: RemoteDatasetHandle;
}

const requestDatasetStorage = new AsyncLocalStorage<RequestDatasetStore>();

export function getActiveRequestDataset(): HouseholdDataset | null {
  return requestDatasetStorage.getStore()?.dataset ?? null;
}

export function markActiveRequestDatasetDirty(next: HouseholdDataset): boolean {
  const store = requestDatasetStorage.getStore();
  if (!store) return false;
  store.dataset = next;
  store.dirty = true;
  return true;
}

/**
 * Envolve páginas e rotas API autenticadas:
 * - Em modo "local": delega direto ao LocalStore síncrono.
 * - Em modo "supabase": carrega o dataset da família via RLS uma única vez,
 *   executa a operação síncrona sobre o snapshot em memória e persiste o diff
 *   no PostgreSQL caso `saveLocalDataset` tenha sido invocado.
 */
export async function runWithHouseholdDataset<T>(
  userId: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  const mode = resolvePersistenceMode();
  if (mode === "local") {
    return await fn();
  }

  const existing = requestDatasetStorage.getStore();
  if (existing && existing.userId === userId) {
    return await fn();
  }

  const loaded = await loadRemoteDataset(userId);
  const store: RequestDatasetStore = {
    userId,
    dataset: loaded.dataset,
    dirty: false,
    remoteHandle: loaded.handle,
  };

  const result = await requestDatasetStorage.run(store, fn);

  if (store.dirty && store.remoteHandle) {
    await syncRemoteDatasetChanges({
      handle: store.remoteHandle,
      after: store.dataset,
    });
  }

  return result;
}
