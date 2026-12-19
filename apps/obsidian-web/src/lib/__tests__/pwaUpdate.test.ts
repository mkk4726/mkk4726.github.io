import { describe, expect, it, vi } from 'vitest';
import {
  checkForPwaUpdate,
  formatAppVersion,
  getAppVersionInfo,
  type PwaUpdateStage,
} from '../pwaUpdate';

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
  it('returns offline without reloading when navigator is offline', async () => {
    const reg = new MockRegistration();
    const sw = new MockSwContainer(reg);
    const reload = vi.fn();

    const result = await checkForPwaUpdate({
      _deps: {
        serviceWorker: sw as unknown as ServiceWorkerContainer,
        registration: reg as unknown as ServiceWorkerRegistration,
        isOnline: () => false,
        reload,
      },
    });

    expect(result).toEqual({ status: 'offline' });
    expect(reload).not.toHaveBeenCalled();
    expect(reg.update).not.toHaveBeenCalled();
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
});
