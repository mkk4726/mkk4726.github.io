import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSW } from 'virtual:pwa-register';
import {
  __resetPwaUpdaterForTests,
  checkForPwaUpdate,
  formatAppVersion,
  getAppVersionInfo,
  getPwaState,
  initPwaUpdater,
  isGatedSwResponse,
  isRedirectRegistrationError,
  REDIRECT_BLOCKED_MESSAGE,
  type PwaUpdateStage,
} from '../pwaUpdate';

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn(),
}));

const registerSWMock = vi.mocked(registerSW);

beforeEach(() => {
  __resetPwaUpdaterForTests();
  registerSWMock.mockReset();
});

class MockEventTarget {
  private listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
    if (!listener) return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
    if (!listener) return;
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of [...set]) {
      if (typeof listener === 'function') {
        listener(new Event(type));
      } else {
        listener.handleEvent(new Event(type));
      }
    }
  }
}

class MockServiceWorker extends MockEventTarget {
  state: ServiceWorkerState;
  scriptURL: string;
  postMessage = vi.fn();

  constructor(state: ServiceWorkerState, scriptURL = 'https://example.com/vault-pocket/sw.js') {
    super();
    this.state = state;
    this.scriptURL = scriptURL;
  }

  setState(next: ServiceWorkerState) {
    this.state = next;
    this.emit('statechange');
  }
}

class MockRegistration extends MockEventTarget {
  scope = 'https://example.com/vault-pocket/';
  updateViaCache: ServiceWorkerUpdateViaCache = 'imports';
  active: MockServiceWorker | null = new MockServiceWorker('activated');
  waiting: MockServiceWorker | null = null;
  installing: MockServiceWorker | null = null;
  update = vi.fn(async () => undefined);
}

class MockSwContainer extends MockEventTarget {
  registration: MockRegistration | undefined;
  register = vi.fn(async () => this.registration as unknown as ServiceWorkerRegistration);
  getRegistration = vi.fn(async () => this.registration as unknown as ServiceWorkerRegistration | undefined);
  getRegistrations = vi.fn(async () =>
    this.registration ? [this.registration as unknown as ServiceWorkerRegistration] : [],
  );

  constructor(registration?: MockRegistration) {
    super();
    this.registration = registration;
  }
}

describe('app version formatting', () => {
  it('formats build time with commit hash when available', () => {
    expect(formatAppVersion('2026-12-19 17:55', 'abc1234')).toBe('2026-12-19 17:55 · abc1234');
  });

  it('falls back to build time only when commit hash is missing', () => {
    expect(formatAppVersion('2026-12-19 17:55', '')).toBe('2026-12-19 17:55');
  });

  it('exposes Vite-defined version info', () => {
    const info = getAppVersionInfo();
    expect(info.buildTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(info.display.startsWith(info.buildTime)).toBe(true);
  });
});

describe('checkForPwaUpdate', () => {
  it('returns offline without reloading when navigator is offline and sw.js cannot be fetched', async () => {
    const reg = new MockRegistration();
    const sw = new MockSwContainer(reg);
    const reload = vi.fn();
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => false,
        reload,
      },
    });

    expect(result).toEqual({ status: 'offline' });
    expect(reload).not.toHaveBeenCalled();
    expect(reg.update).not.toHaveBeenCalled();
  });

  it('does not report offline when navigator.onLine is false but sw.js is reachable', async () => {
    const reg = new MockRegistration();
    reg.updateViaCache = 'none';
    const sw = new MockSwContainer(reg);
    const fetchMock = vi.fn(
      async () =>
        new Response('self.addEventListener("install", () => {})', {
          status: 200,
          headers: { 'Content-Type': 'application/javascript' },
        }),
    );

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => false,
        reload: vi.fn(),
      },
    });

    expect(result).toEqual({ status: 'up-to-date' });
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('bypasses HTTP cache, upgrades updateViaCache, and returns up-to-date when no new SW exists', async () => {
    const reg = new MockRegistration();
    const sw = new MockSwContainer(reg);
    const reload = vi.fn();
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload,
      },
    });

    expect(result).toEqual({ status: 'up-to-date' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/vault-pocket/sw.js',
      expect.objectContaining({ cache: 'reload' }),
    );
    expect(sw.register).toHaveBeenCalledWith(
      'https://example.com/vault-pocket/sw.js',
      expect.objectContaining({ updateViaCache: 'none' }),
    );
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('sends SKIP_WAITING to waiting worker and reloads only on controllerchange', async () => {
    const reg = new MockRegistration();
    const waiting = new MockServiceWorker('installed');
    reg.waiting = waiting;
    const sw = new MockSwContainer(reg);
    const reload = vi.fn();
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));

    waiting.postMessage.mockImplementation(() => {
      queueMicrotask(() => sw.emit('controllerchange'));
    });

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload,
      },
    });

    expect(result).toEqual({ status: 'updating' });
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits for installing worker to finish, sends SKIP_WAITING, and reloads on controllerchange', async () => {
    const reg = new MockRegistration();
    const installing = new MockServiceWorker('installing');
    const sw = new MockSwContainer(reg);
    const reload = vi.fn();
    const stages: PwaUpdateStage[] = [];
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));

    reg.update.mockImplementation(async () => {
      reg.installing = installing;
      reg.emit('updatefound');
      queueMicrotask(() => {
        installing.setState('installed');
      });
    });

    installing.postMessage.mockImplementation(() => {
      queueMicrotask(() => {
        sw.emit('controllerchange');
      });
    });

    const result = await checkForPwaUpdate({
      onProgress: (stage) => stages.push(stage),
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload,
      },
    });

    expect(result).toEqual({ status: 'updating' });
    expect(stages).toContain('checking');
    expect(stages).toContain('downloading');
    expect(stages).toContain('activating');
    expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('returns error without reloading if installing worker becomes redundant', async () => {
    const reg = new MockRegistration();
    const installing = new MockServiceWorker('installing');
    const sw = new MockSwContainer(reg);
    const reload = vi.fn();
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));

    reg.update.mockImplementation(async () => {
      reg.installing = installing;
      reg.emit('updatefound');
      queueMicrotask(() => {
        installing.setState('redundant');
      });
    });

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload,
      },
    });

    expect(result.status).toBe('error');
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports a login-gate redirect on sw.js as blocked, not offline', async () => {
    const reg = new MockRegistration();
    const sw = new MockSwContainer(reg);
    const fetchMock = vi.fn(async () => {
      const resp = new Response(null, { status: 200 });
      Object.defineProperty(resp, 'type', { value: 'opaqueredirect' });
      Object.defineProperty(resp, 'status', { value: 0 });
      return resp;
    });

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result.status).toBe('blocked-by-redirect');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/vault-pocket/sw.js',
      expect.objectContaining({ redirect: 'manual', credentials: 'include' }),
    );
    expect(reg.update).not.toHaveBeenCalled();
    expect(getPwaState().blockedByRedirect).toBe(true);
  });

  it('reports an HTML sign-in page served as sw.js as blocked', async () => {
    const reg = new MockRegistration();
    const sw = new MockSwContainer(reg);
    const fetchMock = vi.fn(
      async () =>
        new Response('<!doctype html><a href="/__cursor/sign-in">Open this app</a>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    );

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result.status).toBe('blocked-by-redirect');
  });

  it('returns an error instead of offline when sw.js fetch fails while online', async () => {
    const reg = new MockRegistration();
    const sw = new MockSwContainer(reg);
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('Failed to fetch');
    }
  });
});

describe('service worker registration recovery', () => {
  it('retries registering sw.js under the base URL when no registration exists', async () => {
    const reg = new MockRegistration();
    reg.updateViaCache = 'none';
    const sw = new MockSwContainer(undefined);
    sw.register.mockResolvedValue(reg as unknown as ServiceWorkerRegistration);
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        baseUrl: '/vault-pocket/',
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(sw.register).toHaveBeenCalledWith('/vault-pocket/sw.js', {
      scope: '/vault-pocket/',
      updateViaCache: 'none',
    });
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: 'up-to-date' });
    expect(getPwaState().registrationError).toBeNull();
  });

  it('returns and stores the real error when the registration retry also fails', async () => {
    const sw = new MockSwContainer(undefined);
    const failure = new Error('Failed to register a ServiceWorker for scope');
    failure.name = 'SecurityError';
    sw.register.mockRejectedValue(failure);

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        baseUrl: '/vault-pocket/',
        fetch: vi.fn(async () => new Response('', { status: 200 })) as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.message).toContain('서비스 워커 등록 실패');
      expect(result.message).toContain('SecurityError: Failed to register a ServiceWorker');
      expect(result.message).toContain('/vault-pocket/sw.js');
    }
    expect(getPwaState().registrationError).toContain('SecurityError');
    expect(getPwaState().registering).toBe(false);
  });

  it('waits for an in-flight initial registration before judging', async () => {
    const reg = new MockRegistration();
    reg.updateViaCache = 'none';
    const sw = new MockSwContainer(undefined);
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    const registrationPromise = new Promise<ServiceWorkerRegistration | undefined>((resolve) =>
      setTimeout(() => resolve(reg as unknown as ServiceWorkerRegistration), 20),
    );

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registrationPromise,
        baseUrl: '/vault-pocket/',
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result).toEqual({ status: 'up-to-date' });
    expect(sw.register).not.toHaveBeenCalled();
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('stores the initial registration error in state, then clears it on a successful retry', async () => {
    let capturedOptions: Parameters<typeof registerSW>[0];
    registerSWMock.mockImplementation((options) => {
      capturedOptions = options;
      return vi.fn(async () => undefined);
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    try {
      await initPwaUpdater();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(getPwaState().registering).toBe(true);

    capturedOptions!.onRegisterError?.(new Error('script load failed'));
    expect(getPwaState().registering).toBe(false);
    expect(getPwaState().registrationError).toBe('script load failed');

    const reg = new MockRegistration();
    reg.updateViaCache = 'none';
    const sw = new MockSwContainer(undefined);
    sw.register.mockResolvedValue(reg as unknown as ServiceWorkerRegistration);
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        baseUrl: '/vault-pocket/',
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result).toEqual({ status: 'up-to-date' });
    expect(getPwaState().registrationError).toBeNull();
  });

  it('classifies a redirected sw.js registration failure as blocked by a login gate', async () => {
    let capturedOptions: Parameters<typeof registerSW>[0];
    registerSWMock.mockImplementation((options) => {
      capturedOptions = options;
      return vi.fn(async () => undefined);
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    try {
      await initPwaUpdater();
    } finally {
      vi.unstubAllGlobals();
    }
    capturedOptions!.onRegisterError?.(
      new TypeError(
        "Failed to register a ServiceWorker for scope ('https://vault-pocket.apps.grok.bot/') with script ('https://vault-pocket.apps.grok.bot/sw.js'): The script resource is behind a redirect, which is disallowed.",
      ),
    );

    expect(getPwaState().blockedByRedirect).toBe(true);
    expect(getPwaState().registrationError).toContain('behind a redirect');

    const sw = new MockSwContainer(undefined);
    sw.register.mockRejectedValue(new TypeError('The script resource is behind a redirect, which is disallowed.'));

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        baseUrl: '/',
        fetch: vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result).toEqual({ status: 'blocked-by-redirect', message: REDIRECT_BLOCKED_MESSAGE });
    expect(getPwaState().blockedByRedirect).toBe(true);
  });

  it('does not flag non-redirect registration failures as gated', () => {
    expect(isRedirectRegistrationError(new Error('script load failed'))).toBe(false);
    expect(isRedirectRegistrationError(new TypeError('behind a redirect, which is disallowed'))).toBe(true);
  });

  it('treats a login-gate redirect and sign-in HTML as gated, and ignores the Vite HTML shell', async () => {
    const redirected = new Response(null, { status: 200 });
    Object.defineProperty(redirected, 'type', { value: 'opaqueredirect' });
    Object.defineProperty(redirected, 'status', { value: 0 });
    expect(await isGatedSwResponse(redirected)).toBe(true);

    const signIn = new Response('<!doctype html><title>An app made with Grok Build</title>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    expect(await isGatedSwResponse(signIn)).toBe(true);

    const viteShell = new Response('<!doctype html><html lang="ko"><div id="root"></div>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
    expect(await isGatedSwResponse(viteShell)).toBe(false);
  });

  it('skips service worker registration when the sw.js probe hits the login gate', async () => {
    const fetchMock = vi.fn(async () => {
      const resp = new Response(null, { status: 200 });
      Object.defineProperty(resp, 'type', { value: 'opaqueredirect' });
      Object.defineProperty(resp, 'status', { value: 0 });
      return resp;
    });
    const unregister = vi.fn(async () => true);
    const cacheDelete = vi.fn(async () => true);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: {
        getRegistrations: vi.fn(async () => [{ unregister }]),
      },
    });
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => ['workbox-precache']),
      delete: cacheDelete,
    });
    const indexedDbOpen = vi.fn();
    vi.stubGlobal('indexedDB', { open: indexedDbOpen });
    try {
      await initPwaUpdater();
    } finally {
      vi.unstubAllGlobals();
    }

    expect(registerSWMock).not.toHaveBeenCalled();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(cacheDelete).toHaveBeenCalledWith('workbox-precache');
    expect(indexedDbOpen).not.toHaveBeenCalled();
    expect(getPwaState().blockedByRedirect).toBe(true);
    expect(getPwaState().registering).toBe(false);
    expect(getPwaState().registrationError).toBeNull();
  });

  it('does not retry register() when sw.js is behind the login gate', async () => {
    const sw = new MockSwContainer(undefined);
    const fetchMock = vi.fn(async () => {
      const resp = new Response(null, { status: 200 });
      Object.defineProperty(resp, 'type', { value: 'opaqueredirect' });
      Object.defineProperty(resp, 'status', { value: 0 });
      return resp;
    });

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        baseUrl: '/',
        fetch: fetchMock as unknown as typeof fetch,
        isOnline: () => true,
        reload: vi.fn(),
      },
    });

    expect(result).toEqual({ status: 'blocked-by-redirect', message: REDIRECT_BLOCKED_MESSAGE });
    expect(sw.register).not.toHaveBeenCalled();
  });

  it('reports unsupported only when the serviceWorker API itself is missing', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    try {
      const result = await checkForPwaUpdate();
      expect(result).toEqual({ status: 'unsupported' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
