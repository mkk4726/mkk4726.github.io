import { registerSW } from 'virtual:pwa-register';

export interface AppVersionInfo {
  buildTime: string;
  commitHash: string;
  display: string;
}

export interface PwaState {
  offlineReady: boolean;
  needRefresh: boolean;
  /** True while the initial registerSW() call has not settled yet. */
  registering: boolean;
  /** Last service worker registration failure, shown in settings instead of a generic message. */
  registrationError: string | null;
}

export type PwaUpdateStage = 'checking' | 'downloading' | 'activating';

export type PwaUpdateResult =
  | { status: 'updating' }
  | { status: 'up-to-date' }
  | { status: 'offline' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

export interface CheckForPwaUpdateOptions {
  onProgress?: (stage: PwaUpdateStage) => void;
  timeoutMs?: number;
  /** Internal overrides for unit testing */
  _deps?: {
    serviceWorker?: Pick<
      ServiceWorkerContainer,
      'getRegistration' | 'getRegistrations' | 'register' | 'addEventListener' | 'removeEventListener'
    >;
    fetch?: typeof fetch;
    reload?: () => void;
    isOnline?: () => boolean;
    swUrl?: string;
    baseUrl?: string;
    registration?: ServiceWorkerRegistration;
    registrationPromise?: Promise<ServiceWorkerRegistration | undefined>;
    registrationWaitTimeoutMs?: number;
  };
}

const VISIBILITY_CHECK_MIN_INTERVAL_MS = 60_000;
const PERIODIC_CHECK_INTERVAL_MS = 30 * 60_000;
const DEFAULT_UPDATE_TIMEOUT_MS = 45_000;
const SKIP_WAITING_TIMEOUT_MS = 5_000;
const REGISTRATION_WAIT_TIMEOUT_MS = 10_000;

let registeredSwUrl: string | undefined;
let registeredSwRegistration: ServiceWorkerRegistration | undefined;
let lastBackgroundCheckAt = 0;
let initialized = false;
/** Settles when the initial registerSW() succeeds or fails; checkForPwaUpdate awaits it. */
let initialRegistrationPromise: Promise<ServiceWorkerRegistration | undefined> | null = null;
let settleInitialRegistration: ((registration: ServiceWorkerRegistration | undefined) => void) | null =
  null;

let pwaState: PwaState = {
  offlineReady: false,
  needRefresh: false,
  registering: false,
  registrationError: null,
};

export function describeRegistrationError(error: unknown): string {
  if (error instanceof Error) {
    return error.name && error.name !== 'Error'
      ? `${error.name}: ${error.message}`
      : error.message;
  }
  return String(error);
}

function recordRegistrationError(error: unknown): string {
  const message = describeRegistrationError(error);
  setPwaState({ registering: false, registrationError: message });
  return message;
}

/** Internal: reset module state between unit tests. */
export function __resetPwaUpdaterForTests(): void {
  registeredSwUrl = undefined;
  registeredSwRegistration = undefined;
  lastBackgroundCheckAt = 0;
  initialized = false;
  initialRegistrationPromise = null;
  settleInitialRegistration = null;
  pwaState = {
    offlineReady: false,
    needRefresh: false,
    registering: false,
    registrationError: null,
  };
}

const stateListeners = new Set<(state: PwaState) => void>();

function setPwaState(patch: Partial<PwaState>): void {
  pwaState = { ...pwaState, ...patch };
  for (const listener of stateListeners) {
    listener(pwaState);
  }
}

export function getPwaState(): PwaState {
  return pwaState;
}

export function subscribePwaState(listener: (state: PwaState) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function formatAppVersion(buildTime: string, commitHash: string): string {
  const cleanTime = buildTime.trim();
  const cleanHash = commitHash.trim();
  if (cleanTime && cleanHash) return `${cleanTime} · ${cleanHash}`;
  return cleanTime || cleanHash || 'unknown';
}

export function getAppVersionInfo(): AppVersionInfo {
  const buildTime = typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : '';
  const commitHash = typeof __APP_COMMIT_HASH__ !== 'undefined' ? __APP_COMMIT_HASH__ : '';
  const display =
    typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
      ? __APP_VERSION__
      : formatAppVersion(buildTime, commitHash);
  return { buildTime, commitHash, display };
}

async function ensureNoCacheRegistration(
  swUrl: string,
  registration: ServiceWorkerRegistration,
  swContainer: Pick<ServiceWorkerContainer, 'register'> = navigator.serviceWorker,
): Promise<void> {
  if (registration.updateViaCache === 'none') return;
  try {
    await swContainer.register(swUrl, {
      scope: registration.scope,
      updateViaCache: 'none',
    });
  } catch {
    // Ignore if browser rejects re-registering or scope mismatch
  }
}

async function fetchSwScriptBypassCache(
  swUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  // Using cache: 'reload' forces a network fetch AND refreshes the HTTP cache
  // (important for GitHub Pages' Cache-Control: max-age=600 on sw.js).
  return fetchFn(swUrl, {
    cache: 'reload',
    headers: {
      'cache-control': 'no-cache',
    },
  });
}

async function checkBackgroundSwUpdate(
  swUrl: string,
  registration: ServiceWorkerRegistration,
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (registration.installing) return;

  try {
    const resp = await fetchSwScriptBypassCache(swUrl);
    if (resp.status === 200) {
      await registration.update();
    }
  } catch {
    // Offline or transient network error
  }
}

/**
 * Registers the PWA Service Worker with autoUpdate support, ensures updateViaCache: 'none'
 * so GitHub Pages max-age=600 doesn't serve stale sw.js, and runs visibility + periodic update checks.
 */
export function initPwaUpdater(): void {
  if (initialized) return;
  initialized = true;

  setPwaState({ registering: true, registrationError: null });
  initialRegistrationPromise = new Promise<ServiceWorkerRegistration | undefined>((resolve) => {
    settleInitialRegistration = resolve;
  });

  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        setPwaState({ offlineReady: true });
      },
      onNeedRefresh() {
        setPwaState({ needRefresh: true });
      },
      onRegisterError(error) {
        console.warn('[PWA] Service worker registration error:', error);
        recordRegistrationError(error);
        settleInitialRegistration?.(undefined);
        settleInitialRegistration = null;
      },
      onRegisteredSW(swUrl, registration) {
        if (!registration) {
          recordRegistrationError(new Error('서비스 워커 등록 정보를 받지 못했습니다.'));
          settleInitialRegistration?.(undefined);
          settleInitialRegistration = null;
          return;
        }
        registeredSwUrl = swUrl;
        registeredSwRegistration = registration;
        setPwaState({ registering: false, registrationError: null });
        settleInitialRegistration?.(registration);
        settleInitialRegistration = null;

        void ensureNoCacheRegistration(swUrl, registration);

        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            const now = Date.now();
            if (now - lastBackgroundCheckAt < VISIBILITY_CHECK_MIN_INTERVAL_MS) return;
            lastBackgroundCheckAt = now;
            void checkBackgroundSwUpdate(swUrl, registration);
          });
        }

        if (typeof window !== 'undefined') {
          window.setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
            lastBackgroundCheckAt = Date.now();
            void checkBackgroundSwUpdate(swUrl, registration);
          }, PERIODIC_CHECK_INTERVAL_MS);
        }
      },
    });
  } catch (error) {
    console.warn('[PWA] Service worker registration error:', error);
    recordRegistrationError(error);
    settleInitialRegistration?.(undefined);
    settleInitialRegistration = null;
  }
}

function resolveSwScriptUrl(
  registration: ServiceWorkerRegistration,
  explicitUrl?: string,
): string | undefined {
  return (
    explicitUrl ||
    registeredSwUrl ||
    registration.active?.scriptURL ||
    registration.waiting?.scriptURL ||
    registration.installing?.scriptURL
  );
}

/**
 * Manually checks for a PWA update, bypassing HTTP cache for sw.js, waits for any installing
 * or waiting Service Worker to activate (sending SKIP_WAITING), and reloads only on controllerchange.
 * Never touches IndexedDB or local vault data.
 */
export async function checkForPwaUpdate(
  options: CheckForPwaUpdateOptions = {},
): Promise<PwaUpdateResult> {
  const { onProgress, timeoutMs = DEFAULT_UPDATE_TIMEOUT_MS, _deps } = options;

  const swContainer =
    _deps?.serviceWorker ??
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined);

  if (!swContainer) {
    return { status: 'unsupported' };
  }

  const isOnline = _deps?.isOnline ?? (() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  if (!isOnline()) {
    return { status: 'offline' };
  }

  const fetchFn = _deps?.fetch ?? fetch;
  const reloadFn = _deps?.reload ?? (() => window.location.reload());

  onProgress?.('checking');

  let registration = _deps?.registration ?? registeredSwRegistration;

  // If the initial registerSW() is still in flight, wait for it to settle
  // before deciding there is no registration.
  const pendingRegistration = _deps?.registrationPromise ?? initialRegistrationPromise;
  if (!registration && pendingRegistration) {
    const waitMs = _deps?.registrationWaitTimeoutMs ?? REGISTRATION_WAIT_TIMEOUT_MS;
    registration = await Promise.race([
      pendingRegistration.catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), waitMs)),
    ]);
    registration ??= registeredSwRegistration;
  }

  if (!registration) {
    try {
      registration = await swContainer.getRegistration();
      if (!registration) {
        const regs = await swContainer.getRegistrations();
        registration = regs[0];
      }
    } catch {
      // Fall through to the direct re-register attempt below.
    }
  }

  if (!registration) {
    // No registration found (initial registration failed, never ran, or this
    // page is served from a different origin/path than expected): retry
    // registering sw.js directly under the build base URL, and surface the
    // real error if that also fails instead of claiming SW is "disabled".
    const baseUrl = _deps?.baseUrl ?? import.meta.env.BASE_URL ?? '/';
    const scope = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const retrySwUrl = _deps?.swUrl ?? `${scope}sw.js`;
    try {
      registration = await swContainer.register(retrySwUrl, {
        scope,
        updateViaCache: 'none',
      });
      registeredSwUrl = retrySwUrl;
      registeredSwRegistration = registration;
      setPwaState({ registering: false, registrationError: null });
    } catch (err) {
      const message = recordRegistrationError(err);
      return {
        status: 'error',
        message: `서비스 워커 등록 실패: ${message} (${retrySwUrl})`,
      };
    }
  }

  const swUrl = resolveSwScriptUrl(registration, _deps?.swUrl);

  let reloadScheduled = false;
  let controllerChanged = false;
  let updateFound = false;
  let settleWaiter: ((result: PwaUpdateResult) => void) | null = null;

  const triggerReload = () => {
    if (reloadScheduled) return;
    reloadScheduled = true;
    onProgress?.('activating');
    reloadFn();
  };

  const onControllerChange = () => {
    controllerChanged = true;
    triggerReload();
    settleWaiter?.({ status: 'updating' });
  };

  const onUpdateFound = () => {
    updateFound = true;
  };

  swContainer.addEventListener('controllerchange', onControllerChange);
  registration.addEventListener('updatefound', onUpdateFound);

  const cleanup = () => {
    swContainer.removeEventListener('controllerchange', onControllerChange);
    registration.removeEventListener('updatefound', onUpdateFound);
  };

  try {
    if (swUrl) {
      try {
        const resp = await fetchSwScriptBypassCache(swUrl, fetchFn);
        if (!resp.ok) {
          cleanup();
          return {
            status: 'error',
            message: `업데이트 확인 응답 오류 (HTTP ${resp.status})`,
          };
        }
      } catch {
        cleanup();
        return { status: 'offline' };
      }

      await ensureNoCacheRegistration(swUrl, registration, swContainer);
    }

    try {
      await registration.update();
    } catch (err) {
      cleanup();
      if (!isOnline()) {
        return { status: 'offline' };
      }
      return {
        status: 'error',
        message: err instanceof Error ? err.message : '업데이트 확인 중 오류가 발생했습니다.',
      };
    }

    if (controllerChanged) {
      cleanup();
      return { status: 'updating' };
    }

    const activateWaitingWorker = (worker: ServiceWorker): Promise<PwaUpdateResult> => {
      onProgress?.('activating');
      setPwaState({ needRefresh: true });
      return new Promise<PwaUpdateResult>((resolve) => {
        const timer = setTimeout(() => {
          settleWaiter = null;
          if (worker.state === 'activated' || controllerChanged) {
            triggerReload();
            resolve({ status: 'updating' });
          } else {
            resolve({
              status: 'error',
              message: '새 버전 적용 시간이 초과되었습니다. 앱을 다시 열어 주세요.',
            });
          }
        }, SKIP_WAITING_TIMEOUT_MS);

        settleWaiter = (res) => {
          clearTimeout(timer);
          settleWaiter = null;
          resolve(res);
        };

        try {
          worker.postMessage({ type: 'SKIP_WAITING' });
        } catch {
          // Worker may already be activating
        }

        if (worker.state === 'activated') {
          clearTimeout(timer);
          settleWaiter = null;
          triggerReload();
          resolve({ status: 'updating' });
        }
      });
    };

    if (registration.waiting) {
      const result = await activateWaitingWorker(registration.waiting);
      cleanup();
      return result;
    }

    const installing = registration.installing;
    if (installing || updateFound) {
      if (!installing) {
        // updatefound fired and worker already transitioned past installing
        if (registration.waiting) {
          const result = await activateWaitingWorker(registration.waiting);
          cleanup();
          return result;
        }
        cleanup();
        return controllerChanged ? { status: 'updating' } : { status: 'up-to-date' };
      }

      onProgress?.('downloading');

      const result = await new Promise<PwaUpdateResult>((resolve) => {
        const finish = (res: PwaUpdateResult) => {
          clearTimeout(timer);
          installing.removeEventListener('statechange', onStateChange);
          settleWaiter = null;
          resolve(res);
        };

        const timer = setTimeout(() => {
          finish({
            status: 'error',
            message: '새 버전 다운로드 시간이 초과되었습니다. 네트워크를 확인 후 다시 시도해 주세요.',
          });
        }, timeoutMs);

        settleWaiter = finish;

        const onStateChange = () => {
          if (installing.state === 'installed') {
            onProgress?.('activating');
            setPwaState({ needRefresh: true });
            try {
              installing.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // Ignore
            }
            if (registration.waiting && registration.waiting !== installing) {
              try {
                registration.waiting.postMessage({ type: 'SKIP_WAITING' });
              } catch {
                // Ignore
              }
            }
          } else if (installing.state === 'activated') {
            triggerReload();
            finish({ status: 'updating' });
          } else if (installing.state === 'redundant') {
            if (controllerChanged) {
              finish({ status: 'updating' });
            } else {
              finish({
                status: 'error',
                message: '새 버전 설치에 실패했습니다. 네트워크 상태를 확인 후 다시 시도해 주세요.',
              });
            }
          }
        };

        installing.addEventListener('statechange', onStateChange);

        // Handle case where state already transitioned before listener was attached
        if (installing.state === 'installed' || installing.state === 'activated' || installing.state === 'redundant') {
          onStateChange();
        }
      });

      cleanup();
      return result;
    }

    cleanup();
    return { status: 'up-to-date' };
  } catch (err) {
    cleanup();
    return {
      status: 'error',
      message: err instanceof Error ? err.message : '업데이트 확인 중 오류가 발생했습니다.',
    };
  }
}
