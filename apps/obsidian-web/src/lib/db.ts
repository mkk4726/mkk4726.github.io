import Dexie, { type Table } from 'dexie';
import type { CachedAsset, CachedNote, PendingOp, TreeEntry, VaultConfig } from '../types';
import { DEFAULT_CONFIG } from '../types';

interface MetaRecord {
  key: string;
  value: unknown;
}

class VaultPocketDB extends Dexie {
  treeIndex!: Table<TreeEntry, string>;
  noteCache!: Table<CachedNote, string>;
  assetCache!: Table<CachedAsset, string>;
  pendingOps!: Table<PendingOp, string>;
  meta!: Table<MetaRecord, string>;

  constructor() {
    super('vault-pocket-db');
    this.version(1).stores({
      treeIndex: 'path, folder, ext, basename',
      noteCache: 'path, syncedAt',
      assetCache: 'path, syncedAt',
      pendingOps: 'path, status, updatedAt',
      meta: 'key',
    });
  }
}

export const db = new VaultPocketDB();

const CONFIG_KEY = 'vault_config';
const LAST_TREE_SHA_KEY = 'last_tree_sha';
const LAST_SYNC_AT_KEY = 'last_sync_at';
const PINNED_KEY = 'pinned_paths';
const RECENT_KEY = 'recent_paths';
const SERVER_SESSION_KEY = 'server_proxy_session';

export interface PersistedServerSession {
  confirmed: boolean;
  viewerName: string;
}

export async function loadServerSession(): Promise<PersistedServerSession> {
  const rec = await db.meta.get(SERVER_SESSION_KEY);
  if (!rec || typeof rec.value !== 'object' || rec.value === null) {
    return { confirmed: false, viewerName: '' };
  }
  const val = rec.value as Partial<PersistedServerSession>;
  return {
    confirmed: Boolean(val.confirmed),
    viewerName: typeof val.viewerName === 'string' ? val.viewerName : '',
  };
}

export async function saveServerSession(session: PersistedServerSession): Promise<void> {
  await db.meta.put({ key: SERVER_SESSION_KEY, value: session });
}

export async function loadConfig(): Promise<VaultConfig> {
  const rec = await db.meta.get(CONFIG_KEY);
  if (!rec || typeof rec.value !== 'object' || rec.value === null) {
    return { ...DEFAULT_CONFIG };
  }
  return { ...DEFAULT_CONFIG, ...(rec.value as Partial<VaultConfig>) };
}

export async function saveConfig(config: VaultConfig): Promise<void> {
  await db.meta.put({ key: CONFIG_KEY, value: config });
}

export async function getMetaValue<T>(key: string, fallback: T): Promise<T> {
  const rec = await db.meta.get(key);
  return rec ? (rec.value as T) : fallback;
}

export async function setMetaValue<T>(key: string, value: T): Promise<void> {
  await db.meta.put({ key, value });
}

export async function getLastTreeSha(): Promise<string> {
  return getMetaValue<string>(LAST_TREE_SHA_KEY, '');
}

export async function setLastTreeSha(sha: string): Promise<void> {
  await setMetaValue(LAST_TREE_SHA_KEY, sha);
  await setMetaValue(LAST_SYNC_AT_KEY, Date.now());
}

export async function getLastSyncAt(): Promise<number | null> {
  return getMetaValue<number | null>(LAST_SYNC_AT_KEY, null);
}

export async function getPinnedPaths(): Promise<string[]> {
  return getMetaValue<string[]>(PINNED_KEY, [
    'Development/여행/영국여행/영국여행.md',
    'Development/여행/영국여행/준비/✅ 영국여행 준비 체크리스트.md',
  ]);
}

export async function setPinnedPaths(paths: string[]): Promise<void> {
  await setMetaValue(PINNED_KEY, paths);
}

export async function getRecentPaths(): Promise<string[]> {
  return getMetaValue<string[]>(RECENT_KEY, []);
}

export async function pushRecentPath(path: string): Promise<string[]> {
  const prev = await getRecentPaths();
  const next = [path, ...prev.filter((p) => p !== path)].slice(0, 15);
  await setMetaValue(RECENT_KEY, next);
  return next;
}

export async function clearVaultCaches(): Promise<void> {
  await db.transaction('rw', [db.treeIndex, db.noteCache, db.assetCache, db.pendingOps, db.meta], async () => {
    await db.treeIndex.clear();
    await db.noteCache.clear();
    await db.assetCache.clear();
    await db.pendingOps.clear();
    await db.meta.delete(LAST_TREE_SHA_KEY);
    await db.meta.delete(LAST_SYNC_AT_KEY);
  });
}
