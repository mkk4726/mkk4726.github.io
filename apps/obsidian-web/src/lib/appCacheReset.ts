export interface AppCacheResetResult {
  unregistered: number;
  cachesDeleted: number;
}

export interface AppCacheResetDeps {
  serviceWorker?: Pick<ServiceWorkerContainer, 'getRegistrations'>;
  cacheStorage?: Pick<CacheStorage, 'keys' | 'delete'>;
}

/**
 * Drops the controlling Service Worker and Cache Storage only.
 * IndexedDB (`vault-pocket-db`, including `pendingOps`) is left untouched.
 */
export async function clearAppCachesAndWorkers(
  deps: AppCacheResetDeps = {},
): Promise<AppCacheResetResult> {
  let unregistered = 0;
  let cachesDeleted = 0;

  const sw =
    deps.serviceWorker ??
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined);
  if (sw) {
    const registrations = await sw.getRegistrations();
    for (const registration of registrations) {
      const ok = await registration.unregister();
      if (ok) unregistered += 1;
    }
  }

  const cacheStorage =
    deps.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  if (cacheStorage) {
    const keys = await cacheStorage.keys();
    for (const key of keys) {
      const ok = await cacheStorage.delete(key);
      if (ok) cachesDeleted += 1;
    }
  }

  return { unregistered, cachesDeleted };
}
