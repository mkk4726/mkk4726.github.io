import { describe, expect, it, vi } from 'vitest';
import { clearAppCachesAndWorkers } from '../appCacheReset';
import {
  confirmDestructiveReset,
  formatPendingOpsJson,
  formatPendingOpsMarkdown,
  isLoginRequiredPendingOp,
  pendingQueueLabel,
} from '../pendingExport';
import {
  shouldKeepLocalVaultVisible,
  shouldReusePersistedServerSession,
} from '../bootSession';
import { describeFlushResult } from '../syncFeedback';
import type { PendingOp } from '../../types';

const pending: PendingOp = {
  path: '일상과 목표/작은 걸음들/기록/하루기록 2026-12-20.md',
  op: 'upsert',
  content: '# 하루기록\n\n미전송 본문\n',
  baseSha: 'abc',
  baseContent: '# 하루기록\n',
  updatedAt: Date.parse('2026-12-20T12:00:00Z'),
  status: 'error',
  commitMessage: 'web: update 하루기록 2026-12-20.md',
  errorMessage: '기기에 저장됨 · 로그인 필요',
};

describe('clearAppCachesAndWorkers', () => {
  it('unregisters workers and deletes caches without opening IndexedDB', async () => {
    const unregister = vi.fn(async () => true);
    const cacheDelete = vi.fn(async () => true);
    const indexedDbOpen = vi.fn();
    vi.stubGlobal('indexedDB', { open: indexedDbOpen });

    const result = await clearAppCachesAndWorkers({
      serviceWorker: {
        getRegistrations: async () => [{ unregister }] as unknown as ServiceWorkerRegistration[],
      },
      cacheStorage: {
        keys: async () => ['vault-pocket-precache'],
        delete: cacheDelete,
      },
    });

    expect(result).toEqual({ unregistered: 1, cachesDeleted: 1 });
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(cacheDelete).toHaveBeenCalledWith('vault-pocket-precache');
    expect(indexedDbOpen).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('pending queue export and reset guard', () => {
  it('exports the full pending note body as markdown and json', () => {
    const markdown = formatPendingOpsMarkdown([pending]);
    expect(markdown).toContain('미전송 1건');
    expect(markdown).toContain(pending.path);
    expect(markdown).toContain('미전송 본문');

    const json = JSON.parse(formatPendingOpsJson([pending])) as {
      pendingCount: number;
      ops: Array<{ path: string; content: string }>;
    };
    expect(json.pendingCount).toBe(1);
    expect(json.ops[0]?.content).toContain('미전송 본문');
  });

  it('labels a sign-in failure as saved on device and needing login', () => {
    expect(isLoginRequiredPendingOp(pending)).toBe(true);
    expect(pendingQueueLabel(pending)).toBe('기기에 저장됨 · 로그인 필요');
  });

  it('names the exact pending count and exports before a destructive reset', async () => {
    const confirm = vi.fn((message: string) => {
      expect(message).toContain('미전송 1건');
      return true;
    });
    const exportFirst = vi.fn();

    const allowed = await confirmDestructiveReset({
      pendingCount: 1,
      confirm,
      exportFirst,
    });

    expect(allowed).toBe(true);
    expect(exportFirst).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toContain('먼저 내보낼까요');
    expect(confirm.mock.calls[1]?.[0]).toContain('삭제됩니다');
  });
});

describe('login-gate boot session', () => {
  it('does not reuse a confirmed session after a login-gate status', () => {
    expect(shouldReusePersistedServerSession('sign_in_required', true)).toBe(false);
    expect(shouldReusePersistedServerSession('unauthorized', true)).toBe(false);
    expect(shouldReusePersistedServerSession('unavailable', true)).toBe(true);
    expect(shouldReusePersistedServerSession(null, true)).toBe(true);
  });

  it('keeps the local vault visible when login is required and unsent notes exist', () => {
    expect(
      shouldKeepLocalVaultVisible({
        serverReady: false,
        hasPat: false,
        hasLocalCache: true,
        online: true,
        loginBlocked: true,
      }),
    ).toBe(true);
  });
});

describe('syncNow flush feedback', () => {
  it('never reports already up to date when the flush recorded errors', () => {
    const feedback = describeFlushResult(
      { synced: 0, autoMerged: 0, conflicts: 0, errors: 1 },
      false,
      12,
      true,
    );
    expect(feedback.text).not.toContain('이미 최신 상태입니다.');
    expect(feedback.text).toContain('로그인');
    expect(feedback.tone).toBe('warning');
  });
});
