import type {
  CachedAsset,
  CachedNote,
  PendingOp,
  TreeEntry,
  VaultConfig,
} from '../types';
import { db, getLastTreeSha, setLastTreeSha } from './db';
import {
  fetchBlobBinary,
  fetchBlobText,
  fetchBranchTreeSha,
  fetchFileContents,
  fetchVaultTree,
  GitHubError,
  putFileContents,
} from './github';
import { parseFrontmatter } from './frontmatter';
import { merge3Way } from './merge3';

function hasAuth(config: VaultConfig, useServerProxy: boolean): boolean {
  return useServerProxy || Boolean(config.pat.trim());
}

export function toRepoPath(config: VaultConfig, vaultRelPath: string): string {
  const root = config.vaultRoot.replace(/^\/+|\/+$/g, '');
  const rel = vaultRelPath.replace(/^\/+/, '');
  return root ? `${root}/${rel}` : rel;
}

export function buildTreeEntryFromPath(
  config: VaultConfig,
  vaultRelPath: string,
  sha: string,
  size: number,
): TreeEntry {
  const rel = vaultRelPath.replace(/^\/+/, '');
  const lastSlash = rel.lastIndexOf('/');
  const folder = lastSlash >= 0 ? rel.slice(0, lastSlash) : '';
  const filename = lastSlash >= 0 ? rel.slice(lastSlash + 1) : rel;
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx > 0 ? filename.slice(dotIdx + 1).toLowerCase() : '';
  const basename = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;

  return {
    path: rel,
    repoPath: toRepoPath(config, rel),
    sha,
    size,
    folder,
    basename,
    ext,
  };
}

/**
 * Resets any pending ops left in 'syncing' state (e.g. from an abrupt app termination) back to 'queued'.
 */
export async function recoverStuckSyncingOps(): Promise<number> {
  const all = await db.pendingOps.toArray();
  const stuck = all.filter((op) => op.status === 'syncing');
  if (stuck.length === 0) return 0;

  await db.transaction('rw', [db.pendingOps], async () => {
    for (const op of stuck) {
      await db.pendingOps.update(op.path, { status: 'queued' });
    }
  });
  return stuck.length;
}

/**
 * Incrementally syncs the GitHub repository tree metadata into IndexedDB.
 * Keeps stale cached notes readable offline instead of deleting them; only removes notes deleted remotely.
 */
export async function syncTreeMetadata(
  config: VaultConfig,
  useServerProxy: boolean,
  force = false,
): Promise<{ changed: boolean; count: number; truncated: boolean; stalePaths: string[] }> {
  const latestTreeSha = await fetchBranchTreeSha(config, useServerProxy);
  const lastTreeSha = await getLastTreeSha();

  if (!force && lastTreeSha === latestTreeSha) {
    const count = await db.treeIndex.count();
    if (count > 0) {
      return { changed: false, count, truncated: false, stalePaths: [] };
    }
  }

  const { entries, truncated } = await fetchVaultTree(config, latestTreeSha, useServerProxy);
  const entryMap = new Map(entries.map((e) => [e.path, e]));
  const stalePaths: string[] = [];

  await db.transaction('rw', [db.treeIndex, db.noteCache, db.pendingOps], async () => {
    const pendingOps = await db.pendingOps.toArray();
    const pendingSet = new Set(pendingOps.map((p) => p.path));

    // Keep locally created, not-yet-pushed notes visible in the file tree.
    const localOnly = pendingOps
      .filter((p) => !entryMap.has(p.path))
      .map((p) => buildTreeEntryFromPath(config, p.path, '', p.content.length));

    await db.treeIndex.clear();
    await db.treeIndex.bulkPut([...entries, ...localOnly]);

    const cachedNotes = await db.noteCache.toArray();
    const deletedPaths: string[] = [];

    for (const note of cachedNotes) {
      if (pendingSet.has(note.path)) continue;
      const latest = entryMap.get(note.path);
      if (!latest) {
        deletedPaths.push(note.path);
      } else if (latest.sha !== note.remoteSha) {
        stalePaths.push(note.path);
      }
    }

    if (deletedPaths.length > 0) {
      await db.noteCache.bulkDelete(deletedPaths);
    }
  });

  await setLastTreeSha(latestTreeSha);
  return { changed: true, count: entries.length, truncated, stalePaths };
}

/**
 * Loads a markdown note from IndexedDB cache or fetches it on-demand from GitHub.
 */
export async function loadNote(
  config: VaultConfig,
  path: string,
  useServerProxy: boolean,
  options?: { forceRemote?: boolean },
): Promise<CachedNote | null> {
  const pending = await db.pendingOps.get(path);
  const cached = await db.noteCache.get(path);
  const treeEntry = await db.treeIndex.get(path);

  if (pending && !options?.forceRemote) {
    return (
      cached ?? {
        path,
        content: pending.content,
        remoteSha: pending.baseSha ?? '',
        syncedAt: pending.updatedAt,
        frontmatter: parseFrontmatter(pending.content).frontmatter,
      }
    );
  }

  if (cached && !options?.forceRemote) {
    if (!treeEntry || cached.remoteSha === treeEntry.sha || !navigator.onLine) {
      return cached;
    }
  }

  if (!hasAuth(config, useServerProxy) || !navigator.onLine) {
    return cached ?? null;
  }

  try {
    let content: string;
    let sha: string;

    if (treeEntry && !options?.forceRemote) {
      content = await fetchBlobText(config, treeEntry.sha, useServerProxy, treeEntry.repoPath);
      sha = treeEntry.sha;
    } else {
      const remote = await fetchFileContents(config, toRepoPath(config, path), useServerProxy);
      if (!remote) return null;
      content = remote.content;
      sha = remote.sha;
    }

    const note: CachedNote = {
      path,
      content,
      remoteSha: sha,
      syncedAt: Date.now(),
      frontmatter: parseFrontmatter(content).frontmatter,
    };
    // A local edit may have been saved while the fetch was in flight; never clobber it.
    const localEdit = await db.transaction('rw', [db.pendingOps, db.noteCache], async () => {
      if (await db.pendingOps.get(path)) {
        return (await db.noteCache.get(path)) ?? null;
      }
      await db.noteCache.put(note);
      return null;
    });
    return localEdit ?? note;
  } catch (err) {
    if (cached) return cached;
    throw err;
  }
}

/**
 * Loads a binary asset (PDF, PNG, JPG, etc.) from IndexedDB cache or fetches via Git Blobs API.
 */
export async function loadBinaryAsset(
  config: VaultConfig,
  entry: TreeEntry,
  useServerProxy: boolean,
): Promise<CachedAsset | null> {
  const cached = await db.assetCache.get(entry.path);
  if (cached && (cached.remoteSha === entry.sha || !navigator.onLine)) {
    return cached;
  }

  if (!hasAuth(config, useServerProxy) || !navigator.onLine) {
    return cached ?? null;
  }

  const { blob, mimeType } = await fetchBlobBinary(
    config,
    entry.sha,
    entry.ext,
    useServerProxy,
    entry.repoPath,
  );
  const asset: CachedAsset = {
    path: entry.path,
    blob,
    mimeType,
    remoteSha: entry.sha,
    size: blob.size,
    syncedAt: Date.now(),
  };
  await db.assetCache.put(asset);
  return asset;
}

/**
 * Optimistically saves a note locally into IndexedDB and enqueues it for GitHub commit.
 */
export async function saveNoteOptimistic(
  config: VaultConfig,
  path: string,
  newContent: string,
  commitMessage: string,
): Promise<{ note: CachedNote; pending: PendingOp }> {
  const existingNote = await db.noteCache.get(path);
  const existingPending = await db.pendingOps.get(path);
  const treeEntry = await db.treeIndex.get(path);

  // Only claim a base SHA whose content we actually hold. Falling back to the tree SHA without
  // its content would let the PUT silently overwrite a remote version this device never saw.
  const baseSha = existingPending
    ? existingPending.baseSha
    : existingNote?.remoteSha || null;
  const baseContent = existingPending ? existingPending.baseContent : (existingNote?.content ?? '');

  const now = Date.now();
  const note: CachedNote = {
    path,
    content: newContent,
    remoteSha: baseSha ?? '',
    syncedAt: now,
    frontmatter: parseFrontmatter(newContent).frontmatter,
  };

  const pending: PendingOp = {
    path,
    op: 'upsert',
    content: newContent,
    baseSha,
    baseContent,
    updatedAt: now,
    status: 'queued',
    commitMessage,
  };

  await db.transaction('rw', [db.noteCache, db.pendingOps, db.treeIndex], async () => {
    await db.noteCache.put(note);
    await db.pendingOps.put(pending);
    if (!treeEntry) {
      await db.treeIndex.put(buildTreeEntryFromPath(config, path, '', newContent.length));
    }
  });

  return { note, pending };
}

export interface FlushOutcome {
  synced: number;
  autoMerged: number;
  conflicts: number;
  errors: number;
}

/**
 * Records a successful push of `op`. If the note was edited again while the request was in
 * flight, the newer pending op is kept. It is rebased onto the pushed commit only when the pushed
 * content is exactly what the newer edit was derived from; otherwise it keeps its old base so the
 * next flush goes through the 3-way merge path.
 */
async function commitPushed(
  config: VaultConfig,
  op: PendingOp,
  pushedContent: string,
  newSha: string,
): Promise<void> {
  await db.transaction('rw', [db.pendingOps, db.noteCache, db.treeIndex], async () => {
    const current = await db.pendingOps.get(op.path);
    const newer =
      current && (current.updatedAt !== op.updatedAt || current.content !== op.content)
        ? current
        : null;

    if (newer) {
      if (pushedContent === op.content) {
        await db.pendingOps.update(op.path, { baseSha: newSha, baseContent: pushedContent });
        await db.noteCache.update(op.path, { remoteSha: newSha });
      }
    } else {
      if (current) await db.pendingOps.delete(op.path);
      await db.noteCache.put({
        path: op.path,
        content: pushedContent,
        remoteSha: newSha,
        syncedAt: Date.now(),
        frontmatter: parseFrontmatter(pushedContent).frontmatter,
      });
    }
    await db.treeIndex.put(
      buildTreeEntryFromPath(config, op.path, newSha, (newer?.content ?? pushedContent).length),
    );
  });
}

let flushQueue: Promise<unknown> = Promise.resolve();

/**
 * Flushes all queued offline edits to GitHub, with automatic 3-way merge on 409 SHA conflicts.
 * Concurrent calls are serialized so the same op is never pushed twice in parallel.
 */
export function flushPendingOps(config: VaultConfig, useServerProxy: boolean): Promise<FlushOutcome> {
  const run = flushQueue.then(() => flushPendingOpsNow(config, useServerProxy));
  flushQueue = run.catch(() => undefined);
  return run;
}

async function flushPendingOpsNow(
  config: VaultConfig,
  useServerProxy: boolean,
): Promise<FlushOutcome> {
  const outcome: FlushOutcome = { synced: 0, autoMerged: 0, conflicts: 0, errors: 0 };
  if (!hasAuth(config, useServerProxy) || !navigator.onLine) return outcome;

  const snapshot = await db.pendingOps.orderBy('updatedAt').toArray();
  for (const queued of snapshot) {
    const op = await db.pendingOps.get(queued.path);
    if (!op) continue;
    if (op.status === 'conflict') {
      outcome.conflicts++;
      continue;
    }

    await db.pendingOps.update(op.path, { status: 'syncing', errorMessage: undefined });
    const repoPath = toRepoPath(config, op.path);

    try {
      const { newSha } = await putFileContents(
        config,
        repoPath,
        op.content,
        op.commitMessage,
        op.baseSha,
        useServerProxy,
      );

      await commitPushed(config, op, op.content, newSha);
      outcome.synced++;
    } catch (err) {
      if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) {
        try {
          const remote = await fetchFileContents(config, repoPath, useServerProxy);
          if (!remote) {
            const { newSha } = await putFileContents(
              config,
              repoPath,
              op.content,
              op.commitMessage,
              null,
              useServerProxy,
            );
            await commitPushed(config, op, op.content, newSha);
            outcome.synced++;
            continue;
          }

          const mergeResult = merge3Way(op.baseContent, op.content, remote.content);
          if (mergeResult.ok) {
            const { newSha } = await putFileContents(
              config,
              repoPath,
              mergeResult.merged,
              `${op.commitMessage} (auto-merged)`,
              remote.sha,
              useServerProxy,
            );
            await commitPushed(config, op, mergeResult.merged, newSha);
            outcome.synced++;
            outcome.autoMerged++;
          } else {
            await db.pendingOps.update(op.path, {
              status: 'conflict',
              conflictRemoteContent: remote.content,
              conflictRemoteSha: remote.sha,
              errorMessage: '원격 파일과 같은 줄이 수정되어 충돌이 발생했습니다.',
            });
            outcome.conflicts++;
          }
        } catch (nestedErr) {
          const loginRequired =
            nestedErr instanceof GitHubError &&
            (nestedErr.status === 401 || /sign_in_required/i.test(nestedErr.message));
          await db.pendingOps.update(op.path, {
            status: 'error',
            errorMessage: loginRequired
              ? '기기에 저장됨 · 로그인 필요'
              : nestedErr instanceof Error
                ? nestedErr.message
                : '충돌 확인 실패',
          });
          outcome.errors++;
        }
      } else {
        const loginRequired =
          err instanceof GitHubError &&
          (err.status === 401 || /sign_in_required/i.test(err.message));
        await db.pendingOps.update(op.path, {
          status: navigator.onLine ? 'error' : 'queued',
          errorMessage: loginRequired
            ? '기기에 저장됨 · 로그인 필요'
            : err instanceof Error
              ? err.message
              : '동기화 오류',
        });
        outcome.errors++;
      }
    }
  }

  return outcome;
}

export function buildConflictCopyPath(path: string, now: Date): string {
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  if (dot > slash + 1) {
    return `${path.slice(0, dot)} (web-conflict ${stamp})${path.slice(dot)}`;
  }
  return `${path} (web-conflict ${stamp})`;
}

export async function resolveConflict(
  config: VaultConfig,
  path: string,
  resolution: 'keep_local' | 'use_remote' | 'save_copy',
  useServerProxy: boolean,
): Promise<string | null> {
  const op = await db.pendingOps.get(path);
  if (!op || !op.conflictRemoteSha || op.conflictRemoteContent === undefined) return null;

  const repoPath = toRepoPath(config, path);

  if (resolution === 'use_remote') {
    await db.transaction('rw', [db.pendingOps, db.noteCache, db.treeIndex], async () => {
      await db.pendingOps.delete(path);
      await db.noteCache.put({
        path,
        content: op.conflictRemoteContent!,
        remoteSha: op.conflictRemoteSha!,
        syncedAt: Date.now(),
        frontmatter: parseFrontmatter(op.conflictRemoteContent!).frontmatter,
      });
      await db.treeIndex.put(
        buildTreeEntryFromPath(config, path, op.conflictRemoteSha!, op.conflictRemoteContent!.length),
      );
    });
    return path;
  }

  if (resolution === 'keep_local') {
    const { newSha } = await putFileContents(
      config,
      repoPath,
      op.content,
      `${op.commitMessage} (resolve conflict: keep local)`,
      op.conflictRemoteSha,
      useServerProxy,
    );
    await commitPushed(config, op, op.content, newSha);
    return path;
  }

  const copyPath = buildConflictCopyPath(path, new Date());

  const { newSha } = await putFileContents(
    config,
    toRepoPath(config, copyPath),
    op.content,
    `web: conflict copy for ${path}`,
    null,
    useServerProxy,
  );

  await db.transaction('rw', [db.pendingOps, db.noteCache, db.treeIndex], async () => {
    await db.pendingOps.delete(path);
    await db.noteCache.put({
      path,
      content: op.conflictRemoteContent!,
      remoteSha: op.conflictRemoteSha!,
      syncedAt: Date.now(),
      frontmatter: parseFrontmatter(op.conflictRemoteContent!).frontmatter,
    });
    await db.noteCache.put({
      path: copyPath,
      content: op.content,
      remoteSha: newSha,
      syncedAt: Date.now(),
      frontmatter: parseFrontmatter(op.content).frontmatter,
    });
    await db.treeIndex.put(buildTreeEntryFromPath(config, copyPath, newSha, op.content.length));
  });

  return copyPath;
}

const VOUCHER_ASSET_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp']);

export interface PrefetchTargets {
  notes: TreeEntry[];
  assets: TreeEntry[];
}

export interface PrefetchSelectionState {
  /** Map of cached note path -> cached remoteSha */
  cachedNotes?: ReadonlyMap<string, string>;
  /** Map of cached asset path -> cached remoteSha */
  cachedAssets?: ReadonlyMap<string, string>;
  /** Paths with pending local edits (must not be overwritten by prefetch) */
  pendingPaths?: ReadonlySet<string>;
}

/**
 * Pure target selector for background offline prefetch.
 * Selects:
 * - Stale already-cached notes whose remote SHA changed
 * - Trip folder markdown notes
 * - Most recent 30 daily notes
 * - Current month task notes
 * - Trip reservation voucher assets (PDF/images)
 * Skips items already up-to-date in cache and notes with pending local edits.
 */
export function selectPrefetchTargets(
  allEntries: TreeEntry[],
  config: Pick<VaultConfig, 'tripFolder' | 'dailyFolder' | 'tasksFolder'>,
  yearMonth: string,
  state?: PrefetchSelectionState,
): PrefetchTargets {
  const cachedNotes = state?.cachedNotes;
  const cachedAssets = state?.cachedAssets;
  const pendingPaths = state?.pendingPaths;

  const tripRoot = config.tripFolder.replace(/^\/+|\/+$/g, '');
  const dailyRoot = config.dailyFolder.replace(/^\/+|\/+$/g, '');
  const tasksRoot = config.tasksFolder.replace(/^\/+|\/+$/g, '');

  const tripPrefix = tripRoot ? `${tripRoot}/` : '';
  const voucherPrefix = tripRoot ? `${tripRoot}/예약/` : '예약/';
  const dailyPrefix = dailyRoot ? `${dailyRoot}/` : '';
  const tasksMonthPrefix = tasksRoot ? `${tasksRoot}/${yearMonth}/` : `${yearMonth}/`;

  const entryByPath = new Map(allEntries.map((e) => [e.path, e]));
  const noteTargetsMap = new Map<string, TreeEntry>();

  const addNoteIfNeeded = (entry: TreeEntry | undefined) => {
    if (!entry || !entry.sha) return;
    if (pendingPaths?.has(entry.path)) return;
    if (cachedNotes?.get(entry.path) === entry.sha) return;
    noteTargetsMap.set(entry.path, entry);
  };

  // 1. Refresh any stale already-cached notes first
  if (cachedNotes) {
    for (const [path, cachedSha] of cachedNotes.entries()) {
      const entry = entryByPath.get(path);
      if (entry && entry.sha && entry.sha !== cachedSha) {
        addNoteIfNeeded(entry);
      }
    }
  }

  // 2. Trip folder notes
  if (tripPrefix) {
    for (const e of allEntries) {
      if (e.ext === 'md' && e.path.startsWith(tripPrefix)) {
        addNoteIfNeeded(e);
      }
    }
  }

  // 3. Recent 30 daily notes
  if (dailyPrefix) {
    const recentDaily = allEntries
      .filter((e) => e.ext === 'md' && e.path.startsWith(dailyPrefix))
      .sort((a, b) => b.path.localeCompare(a.path))
      .slice(0, 30);
    for (const e of recentDaily) {
      addNoteIfNeeded(e);
    }
  }

  // 4. Current month tasks
  for (const e of allEntries) {
    if (e.ext === 'md' && e.path.startsWith(tasksMonthPrefix)) {
      addNoteIfNeeded(e);
    }
  }

  // 5. Reservation voucher assets
  const assets: TreeEntry[] = [];
  for (const e of allEntries) {
    if (!e.sha) continue;
    if (!e.path.startsWith(voucherPrefix)) continue;
    if (!VOUCHER_ASSET_EXTS.has(e.ext.toLowerCase())) continue;
    if (cachedAssets?.get(e.path) === e.sha) continue;
    assets.push(e);
  }

  return {
    notes: [...noteTargetsMap.values()],
    assets,
  };
}

let prefetchInFlight: Promise<{ notesCount: number; assetsCount: number }> | null = null;

/**
 * Quietly prefetches priority notes, stale cached notes, and reservation vouchers in the background
 * with bounded concurrency. Never throws and prevents concurrent runs.
 */
export function prefetchPriorityCache(
  config: VaultConfig,
  yearMonth: string,
  useServerProxy: boolean,
): Promise<{ notesCount: number; assetsCount: number }> {
  if (prefetchInFlight) return prefetchInFlight;

  const run = (async () => {
    let notesCount = 0;
    let assetsCount = 0;
    try {
      if (!hasAuth(config, useServerProxy) || !navigator.onLine) {
        return { notesCount, assetsCount };
      }

      const [allEntries, cachedNotesArr, cachedAssetsArr, pendingOpsArr] = await Promise.all([
        db.treeIndex.toArray(),
        db.noteCache.toArray(),
        db.assetCache.toArray(),
        db.pendingOps.toArray(),
      ]);

      const { notes, assets } = selectPrefetchTargets(allEntries, config, yearMonth, {
        cachedNotes: new Map(cachedNotesArr.map((n) => [n.path, n.remoteSha])),
        cachedAssets: new Map(cachedAssetsArr.map((a) => [a.path, a.remoteSha])),
        pendingPaths: new Set(pendingOpsArr.map((p) => p.path)),
      });

      async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
        let idx = 0;
        const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
          while (idx < items.length) {
            if (!navigator.onLine) break;
            const current = items[idx++];
            await worker(current);
          }
        });
        await Promise.all(runners);
      }

      await runPool(notes, 4, async (entry) => {
        try {
          const loaded = await loadNote(config, entry.path, useServerProxy);
          if (loaded) notesCount++;
        } catch {
          // Silently ignore individual prefetch failures
        }
      });

      await runPool(assets, 2, async (entry) => {
        try {
          const loaded = await loadBinaryAsset(config, entry, useServerProxy);
          if (loaded) assetsCount++;
        } catch {
          // Silently ignore individual voucher prefetch failures
        }
      });
    } catch {
      // Background prefetch must never disrupt app operation
    }
    return { notesCount, assetsCount };
  })();

  prefetchInFlight = run.finally(() => {
    prefetchInFlight = null;
  });

  return prefetchInFlight;
}
