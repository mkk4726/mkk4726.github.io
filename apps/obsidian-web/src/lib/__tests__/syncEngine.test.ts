import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VaultConfig } from '../../types';
import { DEFAULT_CONFIG } from '../../types';

const mocks = vi.hoisted(() => {
  class MemTable<T extends { path: string }> {
    rows = new Map<string, T>();
    async get(key: string) {
      const row = this.rows.get(key);
      return row ? { ...row } : undefined;
    }
    async put(row: T) {
      this.rows.set(row.path, { ...row });
    }
    async bulkPut(rows: T[]) {
      for (const r of rows) this.rows.set(r.path, { ...r });
    }
    async delete(key: string) {
      this.rows.delete(key);
    }
    async bulkDelete(keys: string[]) {
      for (const k of keys) this.rows.delete(k);
    }
    async update(key: string, changes: Partial<T>) {
      const row = this.rows.get(key);
      if (!row) return 0;
      this.rows.set(key, { ...row, ...changes });
      return 1;
    }
    async toArray() {
      return [...this.rows.values()].map((r) => ({ ...r }));
    }
    async clear() {
      this.rows.clear();
    }
    async count() {
      return this.rows.size;
    }
    orderBy(field: keyof T) {
      return {
        toArray: async () =>
          (await this.toArray()).sort((a, b) => Number(a[field]) - Number(b[field])),
      };
    }
  }

  const db = {
    treeIndex: new MemTable<any>(),
    noteCache: new MemTable<any>(),
    assetCache: new MemTable<any>(),
    pendingOps: new MemTable<any>(),
    transaction: async (_mode: string, _tables: unknown, fn: () => Promise<unknown>) => fn(),
  };
  const meta = { lastTreeSha: '' };

  return {
    db,
    meta,
    putFileContents: vi.fn(),
    fetchFileContents: vi.fn(),
    fetchBlobText: vi.fn(),
    fetchBranchTreeSha: vi.fn(),
    fetchVaultTree: vi.fn(),
  };
});

vi.mock('../db', () => ({
  db: mocks.db,
  getLastTreeSha: async () => mocks.meta.lastTreeSha,
  setLastTreeSha: async (sha: string) => {
    mocks.meta.lastTreeSha = sha;
  },
}));

vi.mock('../github', async (importActual) => {
  const actual = await importActual<typeof import('../github')>();
  return {
    GitHubError: actual.GitHubError,
    putFileContents: mocks.putFileContents,
    fetchFileContents: mocks.fetchFileContents,
    fetchBlobText: mocks.fetchBlobText,
    fetchBranchTreeSha: mocks.fetchBranchTreeSha,
    fetchVaultTree: mocks.fetchVaultTree,
    fetchBlobBinary: vi.fn(),
  };
});

import { GitHubError } from '../github';
import {
  buildConflictCopyPath,
  buildTreeEntryFromPath,
  flushPendingOps,
  loadNote,
  recoverStuckSyncingOps,
  saveNoteOptimistic,
  selectPrefetchTargets,
  syncTreeMetadata,
} from '../syncEngine';

const config: VaultConfig = { ...DEFAULT_CONFIG, pat: 'test-token' };
const { db } = mocks;
const PATH = 'notes/a.md';

async function seedSyncedNote(content: string, sha: string) {
  await db.noteCache.put({ path: PATH, content, remoteSha: sha, syncedAt: 0, frontmatter: {} });
  await db.treeIndex.put(buildTreeEntryFromPath(config, PATH, sha, content.length));
}

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: true });
  for (const table of [db.treeIndex, db.noteCache, db.assetCache, db.pendingOps]) {
    await table.clear();
  }
  mocks.meta.lastTreeSha = '';
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('syncEngine data safety', () => {
  it('keeps an edit saved while its previous version was being pushed', async () => {
    await seedSyncedNote('v0\n', 'sha0');
    await saveNoteOptimistic(config, PATH, 'v1\n', 'msg');

    mocks.putFileContents.mockImplementationOnce(async () => {
      await new Promise((r) => setTimeout(r, 2));
      await saveNoteOptimistic(config, PATH, 'v2\n', 'msg');
      return { newSha: 'sha1' };
    });

    const outcome = await flushPendingOps(config, false);
    expect(outcome.synced).toBe(1);

    const pending = await db.pendingOps.get(PATH);
    expect(pending?.content).toBe('v2\n');
    expect(pending?.baseSha).toBe('sha1');
    expect(pending?.baseContent).toBe('v1\n');
    expect((await db.noteCache.get(PATH))?.content).toBe('v2\n');
  });

  it('keeps a newer edit on its old base after an auto-merged push', async () => {
    await seedSyncedNote('a\nb\nc\n', 'sha0');
    await saveNoteOptimistic(config, PATH, 'A\nb\nc\n', 'msg');

    mocks.putFileContents
      .mockRejectedValueOnce(new GitHubError('conflict', 409))
      .mockImplementationOnce(async () => {
        await saveNoteOptimistic(config, PATH, 'A\nb\nc\nd\n', 'msg');
        return { newSha: 'sha2' };
      });
    mocks.fetchFileContents.mockResolvedValueOnce({ content: 'a\nb\nC\n', sha: 'sha1' });

    const outcome = await flushPendingOps(config, false);
    expect(outcome.autoMerged).toBe(1);

    const pending = await db.pendingOps.get(PATH);
    expect(pending?.content).toBe('A\nb\nc\nd\n');
    expect(pending?.baseSha).toBe('sha0');
    expect((await db.noteCache.get(PATH))?.content).toBe('A\nb\nc\nd\n');
  });

  it('does not claim the tree SHA as base when the remote content was never loaded', async () => {
    await db.treeIndex.put(buildTreeEntryFromPath(config, PATH, 'remote-sha', 10));
    const { pending } = await saveNoteOptimistic(config, PATH, 'template\n', 'msg');
    expect(pending.baseSha).toBeNull();

    mocks.putFileContents.mockRejectedValueOnce(new GitHubError('sha missing', 422));
    mocks.fetchFileContents.mockResolvedValueOnce({ content: 'real remote\n', sha: 'remote-sha' });
    const outcome = await flushPendingOps(config, false);

    expect(outcome.conflicts).toBe(1);
    expect(mocks.putFileContents).toHaveBeenCalledTimes(1);
    expect((await db.pendingOps.get(PATH))?.status).toBe('conflict');
  });

  it('serializes concurrent flushes so an op is pushed once', async () => {
    await seedSyncedNote('v0\n', 'sha0');
    await saveNoteOptimistic(config, PATH, 'v1\n', 'msg');
    mocks.putFileContents.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 2));
      return { newSha: 'sha1' };
    });

    const [a, b] = await Promise.all([
      flushPendingOps(config, false),
      flushPendingOps(config, false),
    ]);
    expect(a.synced + b.synced).toBe(1);
    expect(mocks.putFileContents).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite a local edit saved while a remote fetch was in flight', async () => {
    await seedSyncedNote('old\n', 'sha0');
    await db.treeIndex.put(buildTreeEntryFromPath(config, PATH, 'sha1', 4));
    mocks.fetchBlobText.mockImplementationOnce(async () => {
      await saveNoteOptimistic(config, PATH, 'local edit\n', 'msg');
      return 'remote\n';
    });

    const note = await loadNote(config, PATH, false);
    expect(note?.content).toBe('local edit\n');
    expect((await db.noteCache.get(PATH))?.content).toBe('local edit\n');
  });

  it('keeps locally created, unpushed notes in the tree after a tree refresh', async () => {
    await saveNoteOptimistic(config, 'new/local.md', 'hello', 'msg');
    mocks.fetchBranchTreeSha.mockResolvedValueOnce('tree1');
    mocks.fetchVaultTree.mockResolvedValueOnce({
      entries: [buildTreeEntryFromPath(config, PATH, 'sha0', 3)],
      truncated: false,
    });

    await syncTreeMetadata(config, false, true);
    const paths = (await db.treeIndex.toArray()).map((e: { path: string }) => e.path).sort();
    expect(paths).toEqual(['new/local.md', PATH]);
  });

  it('builds conflict copy paths that never collide with the original', () => {
    const now = new Date(2026, 11, 18, 9, 5);
    expect(buildConflictCopyPath('a/b.md', now)).toBe('a/b (web-conflict 20261218-0905).md');
    expect(buildConflictCopyPath('a/data.base', now)).toBe('a/data (web-conflict 20261218-0905).base');
    expect(buildConflictCopyPath('a.b/README', now)).toBe('a.b/README (web-conflict 20261218-0905)');
  });
});

describe('syncEngine offline-first behavior', () => {
  it('returns cached note offline even when tree SHA is newer, and returns null for uncached note', async () => {
    await seedSyncedNote('cached body\n', 'sha0');
    await db.treeIndex.put(buildTreeEntryFromPath(config, PATH, 'sha1-newer', 20));
    await db.treeIndex.put(buildTreeEntryFromPath(config, 'notes/uncached.md', 'sha2', 15));

    vi.stubGlobal('navigator', { onLine: false });

    const hit = await loadNote(config, PATH, false);
    expect(hit?.content).toBe('cached body\n');
    expect(hit?.remoteSha).toBe('sha0');

    const miss = await loadNote(config, 'notes/uncached.md', false);
    expect(miss).toBeNull();

    expect(mocks.fetchBlobText).not.toHaveBeenCalled();
    expect(mocks.fetchFileContents).not.toHaveBeenCalled();
  });

  it('keeps pending op queued and preserves baseSha/baseContent across repeated offline edits', async () => {
    await seedSyncedNote('original\n', 'sha-base');
    vi.stubGlobal('navigator', { onLine: false });

    await saveNoteOptimistic(config, PATH, 'offline edit 1\n', 'msg1');
    await saveNoteOptimistic(config, PATH, 'offline edit 2\n', 'msg2');

    const pending = await db.pendingOps.get(PATH);
    expect(pending?.status).toBe('queued');
    expect(pending?.content).toBe('offline edit 2\n');
    expect(pending?.baseSha).toBe('sha-base');
    expect(pending?.baseContent).toBe('original\n');

    const cached = await db.noteCache.get(PATH);
    expect(cached?.content).toBe('offline edit 2\n');
  });

  it('marks a 401 sign_in_required flush as a login-required device save and keeps the note', async () => {
    await seedSyncedNote('original\n', 'sha-base');
    await saveNoteOptimistic(config, PATH, '하루기록 초안\n', 'msg');
    mocks.putFileContents.mockRejectedValueOnce(new GitHubError('sign_in_required', 401));

    const outcome = await flushPendingOps(config, true);

    expect(outcome.errors).toBe(1);
    const pending = await db.pendingOps.get(PATH);
    expect(pending?.status).toBe('error');
    expect(pending?.content).toBe('하루기록 초안\n');
    expect(pending?.errorMessage).toBe('기기에 저장됨 · 로그인 필요');
  });

  it('does not hit network and keeps ops queued when flushing offline', async () => {
    await seedSyncedNote('original\n', 'sha-base');
    vi.stubGlobal('navigator', { onLine: false });

    await saveNoteOptimistic(config, PATH, 'offline edit\n', 'msg');
    const outcome = await flushPendingOps(config, false);

    expect(outcome).toEqual({ synced: 0, autoMerged: 0, conflicts: 0, errors: 0 });
    expect(mocks.putFileContents).not.toHaveBeenCalled();
    expect(mocks.fetchFileContents).not.toHaveBeenCalled();
    expect((await db.pendingOps.get(PATH))?.status).toBe('queued');
  });

  it('preserves stale cached notes during syncTreeMetadata and only deletes remotely removed notes', async () => {
    await seedSyncedNote('stale content\n', 'sha-old');
    await db.noteCache.put({
      path: 'notes/deleted.md',
      content: 'bye\n',
      remoteSha: 'sha-del',
      syncedAt: 0,
      frontmatter: {},
    });

    mocks.fetchBranchTreeSha.mockResolvedValueOnce('tree-new');
    mocks.fetchVaultTree.mockResolvedValueOnce({
      entries: [buildTreeEntryFromPath(config, PATH, 'sha-new', 18)],
      truncated: false,
    });

    const res = await syncTreeMetadata(config, false, true);
    expect(res.stalePaths).toEqual([PATH]);
    expect((await db.noteCache.get(PATH))?.content).toBe('stale content\n');
    expect(await db.noteCache.get('notes/deleted.md')).toBeUndefined();
  });

  it('recovers stuck syncing ops back to queued without touching conflict or error ops', async () => {
    await db.pendingOps.bulkPut([
      {
        path: 'a.md',
        op: 'upsert',
        content: 'a',
        baseSha: 's1',
        baseContent: '',
        updatedAt: 1,
        status: 'syncing',
        commitMessage: 'm1',
      },
      {
        path: 'b.md',
        op: 'upsert',
        content: 'b',
        baseSha: 's2',
        baseContent: '',
        updatedAt: 2,
        status: 'conflict',
        commitMessage: 'm2',
      },
      {
        path: 'c.md',
        op: 'upsert',
        content: 'c',
        baseSha: 's3',
        baseContent: '',
        updatedAt: 3,
        status: 'error',
        commitMessage: 'm3',
      },
    ]);

    const recovered = await recoverStuckSyncingOps();
    expect(recovered).toBe(1);
    expect((await db.pendingOps.get('a.md'))?.status).toBe('queued');
    expect((await db.pendingOps.get('b.md'))?.status).toBe('conflict');
    expect((await db.pendingOps.get('c.md'))?.status).toBe('error');
  });

  it('selects priority notes, recent 30 dailies, month tasks, vouchers, and stale cached notes while skipping up-to-date and pending items', () => {
    const entries = [
      // Trip notes
      buildTreeEntryFromPath(config, `${config.tripFolder}/영국여행.md`, 'sha-trip-1', 100),
      buildTreeEntryFromPath(config, `${config.tripFolder}/숙소.md`, 'sha-trip-2', 100),
      buildTreeEntryFromPath(config, `${config.tripFolder}/수정중.md`, 'sha-trip-3', 100),
      // Voucher assets
      buildTreeEntryFromPath(config, `${config.tripFolder}/예약/항공권.pdf`, 'sha-v1', 500),
      buildTreeEntryFromPath(config, `${config.tripFolder}/예약/호텔.png`, 'sha-v2', 300),
      buildTreeEntryFromPath(config, `${config.tripFolder}/예약/메모.txt`, 'sha-v3', 50),
      // 35 daily notes (only newest 30 should be picked)
      ...Array.from({ length: 35 }, (_, i) => {
        const day = String(i + 1).padStart(2, '0');
        return buildTreeEntryFromPath(
          config,
          `${config.dailyFolder}/${config.dailyPrefix}2026-01-${day}.md`,
          `sha-d-${day}`,
          50,
        );
      }),
      // Tasks (current month vs other month)
      buildTreeEntryFromPath(config, `${config.tasksFolder}/2026-12/할일1.md`, 'sha-t1', 40),
      buildTreeEntryFromPath(config, `${config.tasksFolder}/2026-11/지난할일.md`, 'sha-t2', 40),
      // Non-priority note that is stale in cache
      buildTreeEntryFromPath(config, 'Projects/stale.md', 'sha-stale-new', 40),
      // Non-priority note that is fresh in cache
      buildTreeEntryFromPath(config, 'Projects/fresh.md', 'sha-fresh', 40),
      // Non-priority uncached note (should NOT be selected)
      buildTreeEntryFromPath(config, 'Archive/old.md', 'sha-archive', 40),
    ];

    const targets = selectPrefetchTargets(entries, config, '2026-12', {
      cachedNotes: new Map([
        [`${config.tripFolder}/숙소.md`, 'sha-trip-2'], // already up-to-date -> skip
        ['Projects/stale.md', 'sha-stale-old'], // stale -> include
        ['Projects/fresh.md', 'sha-fresh'], // up-to-date -> skip
      ]),
      cachedAssets: new Map([
        [`${config.tripFolder}/예약/호텔.png`, 'sha-v2'], // already up-to-date -> skip
      ]),
      pendingPaths: new Set([`${config.tripFolder}/수정중.md`]), // pending -> skip
    });

    const notePaths = targets.notes.map((e) => e.path);
    expect(notePaths).toContain('Projects/stale.md');
    expect(notePaths).toContain(`${config.tripFolder}/영국여행.md`);
    expect(notePaths).toContain(`${config.tasksFolder}/2026-12/할일1.md`);
    expect(notePaths).not.toContain(`${config.tripFolder}/숙소.md`);
    expect(notePaths).not.toContain(`${config.tripFolder}/수정중.md`);
    expect(notePaths).not.toContain(`${config.tasksFolder}/2026-11/지난할일.md`);
    expect(notePaths).not.toContain('Projects/fresh.md');
    expect(notePaths).not.toContain('Archive/old.md');

    const dailySelected = notePaths.filter((p) => p.startsWith(`${config.dailyFolder}/`));
    expect(dailySelected).toHaveLength(30);
    expect(dailySelected).toContain(`${config.dailyFolder}/${config.dailyPrefix}2026-01-35.md`);
    expect(dailySelected).not.toContain(`${config.dailyFolder}/${config.dailyPrefix}2026-01-05.md`);

    const assetPaths = targets.assets.map((e) => e.path);
    expect(assetPaths).toEqual([`${config.tripFolder}/예약/항공권.pdf`]);
  });
});
