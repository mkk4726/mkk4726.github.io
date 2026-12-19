import { describe, expect, it, vi } from 'vitest';
import { fetchServerVaultStatus } from '../github';
import { buildSampleVault } from '../sampleVault';
import {
  CURSOR_APPS_URL,
  STATIC_HOST_UNAVAILABLE_MESSAGE,
  UNAUTHORIZED_RELOAD_TOAST,
  triggerGateLoginReload,
} from '../../components/SyncSettingsTab';

describe('fetchServerVaultStatus', () => {
  it('returns configured with metadata on 200 JSON with configured: true', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          configured: true,
          owner: 'mkk4726',
          repo: 'obsidian-vault',
          branch: 'main',
          vaultRoot: 'posts',
          viewerName: 'Min',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await fetchServerVaultStatus(mockFetch as unknown as typeof fetch);

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/vault?action=status',
      expect.objectContaining({
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      }),
    );
    expect(result).toEqual({
      state: 'configured',
      owner: 'mkk4726',
      repo: 'obsidian-vault',
      branch: 'main',
      vaultRoot: 'posts',
      viewerName: 'Min',
    });
  });

  it('returns unauthorized on 401 and 403 responses from published host gate', async () => {
    for (const status of [401, 403]) {
      const mockFetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const result = await fetchServerVaultStatus(mockFetch as unknown as typeof fetch);
      expect(result).toEqual({ state: 'unauthorized' });
    }
  });

  it('returns unavailable on 404 (static hosting like GitHub Pages)', async () => {
    const mockFetch = vi.fn(async () => new Response('Not Found', { status: 404 }));

    const result = await fetchServerVaultStatus(mockFetch as unknown as typeof fetch);
    expect(result).toEqual({ state: 'unavailable' });
  });

  it('returns unavailable on 200 non-JSON HTML response', async () => {
    const mockFetch = vi.fn(async () =>
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    const result = await fetchServerVaultStatus(mockFetch as unknown as typeof fetch);
    expect(result).toEqual({ state: 'unavailable' });
  });

  it('returns unconfigured when the proxy is signed in but the vault secret is missing', async () => {
    const falseFetch = vi.fn(async () =>
      new Response(JSON.stringify({ configured: false, viewerName: 'Dev Viewer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await fetchServerVaultStatus(falseFetch as unknown as typeof fetch)).toEqual({
      state: 'unconfigured',
      viewerName: 'Dev Viewer',
    });
  });

  it('returns unavailable when configured is missing', async () => {
    const invalidFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await fetchServerVaultStatus(invalidFetch as unknown as typeof fetch)).toEqual({
      state: 'unavailable',
    });
  });

  it('returns unavailable on network error', async () => {
    const mockFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const result = await fetchServerVaultStatus(mockFetch as unknown as typeof fetch);
    expect(result).toEqual({ state: 'unavailable' });
  });
});

describe('Cursor ID login guidance & unauthorized reload flow', () => {
  it('toasts and reloads the page to enter the Cursor Apps login gate', () => {
    const pushToast = vi.fn();
    const reload = vi.fn();
    const schedule = vi.fn((fn: () => void) => fn());

    triggerGateLoginReload(pushToast, reload, schedule);

    expect(pushToast).toHaveBeenCalledWith(UNAUTHORIZED_RELOAD_TOAST, 'info');
    expect(schedule).toHaveBeenCalledWith(reload, 350);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('exposes accurate static-host unavailable message and cursor.com link', () => {
    expect(STATIC_HOST_UNAVAILABLE_MESSAGE).toBe(
      '이 주소(GitHub Pages)에서는 Cursor ID 로그인이 동작하지 않습니다. Cursor Apps에 게시된 앱 주소로 열어야 자동 연결됩니다.',
    );
    expect(CURSOR_APPS_URL).toBe('https://cursor.com');
  });

  it('explains Cursor Apps vs GitHub Pages accurately in sample vault notes', () => {
    const sample = buildSampleVault();
    const travelNote = sample.notes['Development/여행/영국여행/영국여행.md'];
    expect(travelNote?.content).toContain('GitHub Pages');
    expect(travelNote?.content).toContain('Cursor Apps에 게시된 앱 주소');
    expect(travelNote?.content).not.toContain('PAT');
  });
});
