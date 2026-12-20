import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CachedAsset,
  CachedNote,
  PendingOp,
  TaskNoteItem,
  ToastMessage,
  TreeEntry,
  VaultConfig,
  ViewMode,
  WorkspaceTab,
} from '../types';
import { DEFAULT_CONFIG } from '../types';
import {
  clearVaultCaches,
  db,
  getLastSyncAt,
  getPinnedPaths,
  getRecentPaths,
  loadConfig,
  loadServerSession,
  pushRecentPath,
  saveConfig,
  saveServerSession,
  setPinnedPaths,
} from '../lib/db';
import { fetchServerVaultStatus, type ServerVaultStatusState } from '../lib/github';
import {
  isLoginBlockedState,
  shouldKeepLocalVaultVisible,
  shouldReusePersistedServerSession,
} from '../lib/bootSession';
import { describeFlushResult } from '../lib/syncFeedback';
import {
  confirmDestructiveReset,
  downloadTextFile,
  formatPendingOpsJson,
  formatPendingOpsMarkdown,
  isLoginRequiredPendingOp,
} from '../lib/pendingExport';
import { clearAppCachesAndWorkers } from '../lib/appCacheReset';
import {
  flushPendingOps,
  loadBinaryAsset,
  loadNote,
  prefetchPriorityCache,
  recoverStuckSyncingOps,
  resolveConflict,
  saveNoteOptimistic,
  syncTreeMetadata,
} from '../lib/syncEngine';
import { buildSampleVault } from '../lib/sampleVault';
import {
  appendQuickLogEntry,
  buildDailyNoteTemplate,
  toggleCheckboxAtLine,
} from '../lib/dailyTemplate';
import {
  extractWikilinkLabels,
  normalizeDateValue,
  parseFrontmatter,
  updateFrontmatterScalar,
} from '../lib/frontmatter';
import { formatDateISO, formatTimeHHMM, getYearMonth } from '../lib/dates';
import { parseBookmarksJson, type BookmarkItem } from '../lib/obsidianMeta';

export type AuthSource = 'server' | 'pat' | 'sample';

const WORKSPACE_STORAGE_KEY = 'vault_pocket_workspace_v2';

interface PersistedWorkspace {
  tabs: WorkspaceTab[];
  activeTabId: string;
  splitTabId: string | null;
}

function makeTabId(): string {
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function createTab(path: string, viewMode: ViewMode = 'live'): WorkspaceTab {
  return {
    id: makeTabId(),
    path,
    viewMode,
    history: [path],
    historyIndex: 0,
  };
}

function loadSavedWorkspace(): PersistedWorkspace | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedWorkspace;
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface ActiveNoteSnapshot {
  path: string;
  content: string;
}

interface ActiveStats {
  words: number;
  chars: number;
  line: number;
  col: number;
}

interface VaultContextValue {
  config: VaultConfig;
  ready: boolean;
  authSource: AuthSource;
  serverConfigured: boolean;
  serverStatusState: ServerVaultStatusState | 'unknown';
  viewerName: string;
  isConnected: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: number | null;
  treeEntries: TreeEntry[];
  cachedNotePaths: Set<string>;
  cachedAssetPaths: Set<string>;
  pendingOps: PendingOp[];
  conflicts: PendingOp[];
  pinnedPaths: string[];
  vaultBookmarks: BookmarkItem[];
  recentPaths: string[];

  // Obsidian multi-tab & split workspace
  tabs: WorkspaceTab[];
  activeTabId: string;
  activeTab: WorkspaceTab | null;
  splitTabId: string | null;
  splitTab: WorkspaceTab | null;
  openTab: (
    path: string,
    options?: { newTab?: boolean; inSplit?: boolean; viewMode?: ViewMode },
  ) => void;
  openDailyNote: (dateISO?: string, newTab?: boolean) => void;
  closeTab: (tabId: string) => void;
  activateTab: (tabId: string) => void;
  splitActiveTab: () => void;
  closeSplit: () => void;
  setTabViewMode: (tabId: string, mode: ViewMode) => void;
  tabGoBack: (tabId: string) => void;
  tabGoForward: (tabId: string) => void;

  // Live active note state for Right Sidebar & Status Bar
  activeNoteSnapshot: ActiveNoteSnapshot | null;
  setActiveNoteSnapshot: (path: string, content: string) => void;
  activeStats: ActiveStats;
  setActiveStats: (stats: Partial<ActiveStats>) => void;
  scrollToLineRequest: { tabId: string; line: number; seq: number } | null;
  requestScrollToLine: (tabId: string, line: number) => void;
  insertTextRequest: { tabId: string; text: string; seq: number } | null;
  requestInsertText: (tabId: string, text: string) => void;

  // Modals & notifications
  activeVoucher: TreeEntry | null;
  openVoucher: (entry: TreeEntry) => void;
  closeVoucher: () => void;
  activeConflict: PendingOp | null;
  setActiveConflict: (op: PendingOp | null) => void;
  noteRevision: number;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;

  // Vault operations
  updateConfig: (partial: Partial<VaultConfig>) => Promise<void>;
  disconnectPat: () => Promise<void>;
  refreshServerStatus: () => Promise<ServerVaultStatusState>;
  getNote: (path: string, forceRemote?: boolean) => Promise<CachedNote | null>;
  loadNotesForPaths: (paths: string[]) => Promise<CachedNote[]>;
  getAllCachedNotes: () => Promise<CachedNote[]>;
  saveNote: (path: string, content: string, commitMessage?: string) => Promise<CachedNote>;
  toggleCheckbox: (path: string, lineNumber: number) => Promise<CachedNote | null>;
  getDailyNotePath: (dateISO: string) => string;
  createDailyNote: (dateISO: string) => Promise<CachedNote>;
  quickLogToday: (dateISO: string, text: string, withTimestamp: boolean) => Promise<CachedNote>;
  getTasksForDate: (dateISO: string) => Promise<TaskNoteItem[]>;
  updateTaskStatus: (taskPath: string, nextStatus: string) => Promise<void>;
  getAsset: (entry: TreeEntry) => Promise<CachedAsset | null>;
  togglePin: (path: string) => Promise<void>;
  syncNow: (forceTree?: boolean) => Promise<void>;
  resetAppCachesPreservingQueue: () => Promise<void>;
  resetLocalVaultData: () => Promise<void>;
  exportPendingOps: (format: 'markdown' | 'json') => Promise<void>;
  resolveConflictOp: (
    path: string,
    resolution: 'keep_local' | 'use_remote' | 'save_copy',
  ) => Promise<void>;
  getCacheStats: () => Promise<{ notes: number; assets: number; assetBytes: number }>;
  searchCachedContent: (query: string) => Promise<Array<{ path: string; snippet: string }>>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export const VaultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<VaultConfig>(DEFAULT_CONFIG);
  const [serverConfigured, setServerConfigured] = useState(false);
  const [serverStatusState, setServerStatusState] = useState<ServerVaultStatusState | 'unknown'>('unknown');
  const [viewerName, setViewerName] = useState('');
  const [ready, setReady] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [treeEntries, setTreeEntries] = useState<TreeEntry[]>([]);
  const [cachedNotePaths, setCachedNotePaths] = useState<Set<string>>(new Set());
  const [cachedAssetPaths, setCachedAssetPaths] = useState<Set<string>>(new Set());
  const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);
  const [pinnedPaths, setPinnedPathsState] = useState<string[]>([]);
  const [vaultBookmarks, setVaultBookmarks] = useState<BookmarkItem[]>([]);
  const [recentPaths, setRecentPathsState] = useState<string[]>([]);
  const [offlineCacheOnly, setOfflineCacheOnly] = useState(false);

  // Multi-tab Obsidian workspace
  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => {
    const saved = loadSavedWorkspace();
    if (saved) return saved.tabs;
    const today = formatDateISO(new Date(), DEFAULT_CONFIG.timezone);
    const dailyPath = `${DEFAULT_CONFIG.dailyFolder}/${DEFAULT_CONFIG.dailyPrefix}${today}.md`;
    return [createTab(dailyPath, 'live')];
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => {
    const saved = loadSavedWorkspace();
    return saved?.activeTabId ?? '';
  });
  const [splitTabId, setSplitTabId] = useState<string | null>(() => {
    const saved = loadSavedWorkspace();
    return saved?.splitTabId ?? null;
  });

  const [activeNoteSnapshot, setActiveNoteSnapshotState] = useState<ActiveNoteSnapshot | null>(null);
  const [activeStats, setActiveStatsState] = useState<ActiveStats>({
    words: 0,
    chars: 0,
    line: 1,
    col: 1,
  });
  const [scrollToLineRequest, setScrollToLineRequest] = useState<{
    tabId: string;
    line: number;
    seq: number;
  } | null>(null);
  const [insertTextRequest, setInsertTextRequest] = useState<{
    tabId: string;
    text: string;
    seq: number;
  } | null>(null);

  const [activeVoucher, setActiveVoucher] = useState<TreeEntry | null>(null);
  const [activeConflict, setActiveConflict] = useState<PendingOp | null>(null);
  const [noteRevision, setNoteRevision] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const sampleRef = useRef<ReturnType<typeof buildSampleVault> | null>(null);
  const configRef = useRef<VaultConfig>(DEFAULT_CONFIG);
  const serverConfiguredRef = useRef(false);
  const offlineCacheOnlyRef = useRef(false);
  const toastIdRef = useRef(1);
  const flushTimerRef = useRef<number | null>(null);
  const seqRef = useRef(1);

  const isRealVaultMode = useCallback(
    () =>
      serverConfiguredRef.current ||
      Boolean(configRef.current.pat.trim()) ||
      offlineCacheOnlyRef.current,
    [],
  );

  // Ensure activeTabId always points to a valid tab
  const resolvedActiveTabId = useMemo(() => {
    if (tabs.some((t) => t.id === activeTabId)) return activeTabId;
    return tabs[0]?.id ?? '';
  }, [tabs, activeTabId]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === resolvedActiveTabId) ?? null,
    [tabs, resolvedActiveTabId],
  );

  const splitTab = useMemo(
    () => (splitTabId && splitTabId !== resolvedActiveTabId ? tabs.find((t) => t.id === splitTabId) ?? null : null),
    [tabs, splitTabId, resolvedActiveTabId],
  );

  // Persist workspace tabs to localStorage
  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        tabs,
        activeTabId: resolvedActiveTabId,
        splitTabId: splitTab?.id ?? null,
      };
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota errors
    }
  }, [tabs, resolvedActiveTabId, splitTab]);

  const authSource: AuthSource = serverConfigured
    ? 'server'
    : config.pat.trim()
      ? 'pat'
      : offlineCacheOnly
        ? 'server'
        : 'sample';
  const isConnected = authSource !== 'sample';

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const loadObsidianBookmarks = useCallback(async (cfg: VaultConfig, useServer: boolean) => {
    try {
      const bmNote = await loadNote(cfg, '.obsidian/bookmarks.json', useServer);
      if (bmNote?.content) {
        setVaultBookmarks(parseBookmarksJson(bmNote.content));
      }
    } catch {
      // bookmarks.json is optional
    }
  }, []);

  const refreshLocalMeta = useCallback(async (connected: boolean) => {
    if (!connected) {
      if (!sampleRef.current) {
        sampleRef.current = buildSampleVault();
      }
      setTreeEntries(sampleRef.current.tree);
      setCachedNotePaths(new Set(Object.keys(sampleRef.current.notes)));
      setCachedAssetPaths(new Set(Object.keys(sampleRef.current.assets)));
      setPendingOps([]);
      setLastSyncAt(null);
      return;
    }

    const [tree, noteKeys, assetKeys, ops, syncAt] = await Promise.all([
      db.treeIndex.toArray(),
      db.noteCache.toCollection().primaryKeys(),
      db.assetCache.toCollection().primaryKeys(),
      db.pendingOps.orderBy('updatedAt').toArray(),
      getLastSyncAt(),
    ]);
    setTreeEntries(tree);
    setCachedNotePaths(new Set(noteKeys as string[]));
    setCachedAssetPaths(new Set(assetKeys as string[]));
    setPendingOps(ops);
    setLastSyncAt(syncAt);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (config.theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else if (config.theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.remove('dark', 'light');
    }
  }, [config.theme]);

  const triggerBackgroundPrefetch = useCallback(
    (cfg: VaultConfig, useServer: boolean) => {
      if (!navigator.onLine || (!useServer && !cfg.pat.trim())) return;
      const ym = getYearMonth(formatDateISO(new Date(), cfg.timezone));
      void prefetchPriorityCache(cfg, ym, useServer).then(async (res) => {
        if (res.notesCount > 0 || res.assetsCount > 0) {
          await refreshLocalMeta(true);
          if (res.notesCount > 0) {
            setNoteRevision((r) => r + 1);
          }
        }
      });
    },
    [refreshLocalMeta],
  );

  // Initial hydration + check Cursor server-side secret proxy status
  useEffect(() => {
    let active = true;
    (async () => {
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        void navigator.storage.persist().catch(() => {
          // Best-effort storage persistence request
        });
      }

      await recoverStuckSyncingOps();

      const [cfg, pins, recents, persistedServer, serverStatus] = await Promise.all([
        loadConfig(),
        getPinnedPaths(),
        getRecentPaths(),
        loadServerSession(),
        navigator.onLine ? fetchServerVaultStatus() : Promise.resolve(null),
      ]);
      if (!active) return;

      let srvReady = false;
      let nextViewerName = '';
      let nextServerStatusState: ServerVaultStatusState | 'unknown' = 'unknown';

      if (serverStatus !== null) {
        nextServerStatusState = serverStatus.state;
        if (serverStatus.state === 'configured') {
          srvReady = true;
          nextViewerName = serverStatus.viewerName;
          await saveServerSession({ confirmed: true, viewerName: nextViewerName });
        } else if (
          serverStatus.state === 'unauthorized' ||
          serverStatus.state === 'sign_in_required'
        ) {
          srvReady = false;
          nextViewerName = '';
          await saveServerSession({ confirmed: false, viewerName: '' });
        } else if (serverStatus.state === 'unconfigured') {
          srvReady = false;
          nextViewerName = serverStatus.viewerName;
          await saveServerSession({ confirmed: false, viewerName: '' });
        } else if (
          shouldReusePersistedServerSession(serverStatus.state, persistedServer.confirmed)
        ) {
          srvReady = true;
          nextViewerName = persistedServer.viewerName;
          nextServerStatusState = 'configured';
        } else {
          await saveServerSession({ confirmed: false, viewerName: '' });
        }
      } else if (
        shouldReusePersistedServerSession(null, persistedServer.confirmed)
      ) {
        srvReady = true;
        nextViewerName = persistedServer.viewerName;
        nextServerStatusState = 'configured';
      }

      serverConfiguredRef.current = srvReady;
      setServerConfigured(srvReady);
      setServerStatusState(nextServerStatusState);
      setViewerName(nextViewerName);

      const mergedCfg: VaultConfig =
        serverStatus?.state === 'configured'
          ? {
              ...cfg,
              owner: serverStatus.owner,
              repo: serverStatus.repo,
              branch: serverStatus.branch,
              vaultRoot: serverStatus.vaultRoot,
            }
          : cfg;

      if (
        serverStatus?.state === 'configured' &&
        (cfg.owner !== mergedCfg.owner ||
          cfg.repo !== mergedCfg.repo ||
          cfg.branch !== mergedCfg.branch ||
          cfg.vaultRoot !== mergedCfg.vaultRoot)
      ) {
        await saveConfig(mergedCfg);
      }

      configRef.current = mergedCfg;
      setConfig(mergedCfg);
      setPinnedPathsState(pins);
      setRecentPathsState(recents);

      const [cachedTreeCount, cachedNoteCount, pendingCount] = await Promise.all([
        db.treeIndex.count(),
        db.noteCache.count(),
        db.pendingOps.count(),
      ]);
      const hasLocalCache = cachedTreeCount > 0 || cachedNoteCount > 0 || pendingCount > 0;
      const cacheOnlyFallback = shouldKeepLocalVaultVisible({
        serverReady: srvReady,
        hasPat: Boolean(mergedCfg.pat.trim()),
        hasLocalCache,
        online: navigator.onLine,
        loginBlocked: isLoginBlockedState(nextServerStatusState),
      }) && !srvReady && !mergedCfg.pat.trim();
      offlineCacheOnlyRef.current = cacheOnlyFallback;
      setOfflineCacheOnly(cacheOnlyFallback);

      const connected = srvReady || Boolean(mergedCfg.pat.trim()) || cacheOnlyFallback;
      await refreshLocalMeta(connected);
      setReady(true);

      if ((srvReady || mergedCfg.pat.trim()) && navigator.onLine) {
        try {
          setIsSyncing(true);
          await flushPendingOps(mergedCfg, srvReady);
          await syncTreeMetadata(mergedCfg, srvReady, false);
          void loadObsidianBookmarks(mergedCfg, srvReady);
          if (active) {
            await refreshLocalMeta(true);
            setNoteRevision((r) => r + 1);
            triggerBackgroundPrefetch(mergedCfg, srvReady);
          }
        } catch {
          // Stay usable on local cache if remote call fails on boot
        } finally {
          if (active) setIsSyncing(false);
        }
      } else if (connected) {
        void loadObsidianBookmarks(mergedCfg, srvReady);
      }
    })();

    return () => {
      active = false;
    };
  }, [loadObsidianBookmarks, refreshLocalMeta, triggerBackgroundPrefetch]);

  const scheduleFlush = useCallback(
    (delayMs = 400) => {
      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current);
      }
      flushTimerRef.current = window.setTimeout(async () => {
        const cfg = configRef.current;
        const useServer = serverConfiguredRef.current;
        if ((!useServer && !cfg.pat.trim()) || !navigator.onLine) return;
        setIsSyncing(true);
        try {
          const outcome = await flushPendingOps(cfg, useServer);
          await refreshLocalMeta(true);
          if (outcome.errors > 0) {
            const pendingAfter = await db.pendingOps.toArray();
            const loginRequired = pendingAfter.some((op) => isLoginRequiredPendingOp(op));
            const feedback = describeFlushResult(outcome, false, 0, loginRequired);
            pushToast(feedback.text, feedback.tone);
          } else if (outcome.autoMerged > 0) {
            pushToast(`원격 변경과 자동 병합하여 ${outcome.autoMerged}건 동기화했습니다.`, 'success');
            setNoteRevision((r) => r + 1);
          } else if (outcome.conflicts > 0) {
            pushToast('원격 파일과 충돌이 있습니다. 설정에서 충돌을 해결해 주세요.', 'warning');
          }
        } catch (err) {
          pushToast(err instanceof Error ? err.message : '동기화 실패', 'error');
        } finally {
          setIsSyncing(false);
        }
      }, delayMs);
    },
    [pushToast, refreshLocalMeta],
  );

  const refreshServerStatus = useCallback(async (): Promise<ServerVaultStatusState> => {
    const status = await fetchServerVaultStatus();
    setServerStatusState(status.state);
    if (status.state === 'configured') {
      serverConfiguredRef.current = true;
      setServerConfigured(true);
      setViewerName(status.viewerName);
      offlineCacheOnlyRef.current = false;
      setOfflineCacheOnly(false);
      await saveServerSession({ confirmed: true, viewerName: status.viewerName });
      const next = {
        ...configRef.current,
        owner: status.owner,
        repo: status.repo,
        branch: status.branch,
        vaultRoot: status.vaultRoot,
      };
      configRef.current = next;
      setConfig(next);
      await saveConfig(next);
      await refreshLocalMeta(true);
      void loadObsidianBookmarks(next, true);
      setNoteRevision((r) => r + 1);
      return 'configured';
    }
    if (status.state === 'unauthorized' || status.state === 'sign_in_required') {
      serverConfiguredRef.current = false;
      setServerConfigured(false);
      setViewerName('');
      await saveServerSession({ confirmed: false, viewerName: '' });
      const pendingCount = await db.pendingOps.count();
      const cachedNotes = await db.noteCache.count();
      const keepLocal = pendingCount > 0 || cachedNotes > 0;
      offlineCacheOnlyRef.current = keepLocal;
      setOfflineCacheOnly(keepLocal);
      await refreshLocalMeta(keepLocal || Boolean(configRef.current.pat.trim()));
      return status.state;
    }
    if (status.state === 'unconfigured') {
      serverConfiguredRef.current = false;
      setServerConfigured(false);
      setViewerName(status.viewerName);
      await saveServerSession({ confirmed: false, viewerName: '' });
      return 'unconfigured';
    }
    if (!serverConfiguredRef.current) {
      await saveServerSession({ confirmed: false, viewerName: '' });
    }
    return 'unavailable';
  }, [loadObsidianBookmarks, refreshLocalMeta]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void (async () => {
        if (!configRef.current.pat.trim()) {
          await refreshServerStatus();
        }
        const cfg = configRef.current;
        const useServer = serverConfiguredRef.current;
        if (useServer || cfg.pat.trim()) {
          pushToast('온라인 복귀 — 대기 중인 변경을 동기화합니다.', 'info');
          setIsSyncing(true);
          try {
            const outcome = await flushPendingOps(cfg, useServer);
            await syncTreeMetadata(cfg, useServer, false);
            await refreshLocalMeta(true);
            setNoteRevision((r) => r + 1);
            if (outcome.errors > 0) {
              const pendingAfter = await db.pendingOps.toArray();
              const loginRequired = pendingAfter.some((op) => isLoginRequiredPendingOp(op));
              const feedback = describeFlushResult(outcome, false, 0, loginRequired);
              pushToast(feedback.text, feedback.tone);
            } else if (outcome.autoMerged > 0) {
              pushToast(`원격 변경과 자동 병합하여 ${outcome.autoMerged}건 동기화했습니다.`, 'success');
            } else if (outcome.conflicts > 0) {
              pushToast('원격 파일과 충돌이 있습니다. 설정에서 충돌을 해결해 주세요.', 'warning');
            }
            triggerBackgroundPrefetch(cfg, useServer);
          } catch {
            // Retry flush via scheduled timer if immediate online burst failed
            scheduleFlush(1500);
          } finally {
            setIsSyncing(false);
          }
        }
      })();
    };
    const handleOffline = () => {
      setIsOnline(false);
      pushToast('오프라인 모드 — 변경사항은 로컬에 안전하게 보관됩니다.', 'warning');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void (async () => {
          if (!serverConfiguredRef.current && !configRef.current.pat.trim() && offlineCacheOnlyRef.current) {
            await refreshServerStatus();
          }
          if (serverConfiguredRef.current || configRef.current.pat.trim()) {
            const cnt = await db.pendingOps.count();
            if (cnt > 0) scheduleFlush(300);
          }
        })();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pushToast, refreshLocalMeta, refreshServerStatus, scheduleFlush, triggerBackgroundPrefetch]);

  // Multi-tab workspace actions
  const openTab = useCallback(
    (
      path: string,
      options?: { newTab?: boolean; inSplit?: boolean; viewMode?: ViewMode },
    ) => {
      void pushRecentPath(path).then(setRecentPathsState);

      if (options?.inSplit) {
        const fresh = createTab(path, options.viewMode ?? 'live');
        setTabs((prev) => [...prev, fresh]);
        setSplitTabId(fresh.id);
        return;
      }

      if (options?.newTab) {
        const existing = tabs.find((t) => t.path === path);
        if (existing) {
          setActiveTabId(existing.id);
          return;
        }
        const fresh = createTab(path, options?.viewMode ?? 'live');
        setTabs((prev) => [...prev, fresh]);
        setActiveTabId(fresh.id);
        return;
      }

      setTabs((prev) => {
        if (prev.length === 0) {
          const fresh = createTab(path, options?.viewMode ?? 'live');
          setActiveTabId(fresh.id);
          return [fresh];
        }
        const targetId = prev.some((t) => t.id === activeTabId) ? activeTabId : prev[0].id;
        return prev.map((tab) => {
          if (tab.id !== targetId) return tab;
          if (tab.path === path) {
            return options?.viewMode ? { ...tab, viewMode: options.viewMode } : tab;
          }
          const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), path];
          return {
            ...tab,
            path,
            viewMode: options?.viewMode ?? tab.viewMode,
            history: nextHistory.slice(-40),
            historyIndex: Math.min(nextHistory.length - 1, 39),
          };
        });
      });
    },
    [activeTabId, tabs],
  );

  const getDailyNotePath = useCallback((dateISO: string): string => {
    const cfg = configRef.current;
    const folder = cfg.dailyFolder.replace(/\/+$/, '');
    return `${folder}/${cfg.dailyPrefix}${dateISO}.md`;
  }, []);

  const openDailyNote = useCallback(
    (dateISO?: string, newTab = false) => {
      const targetDate = dateISO ?? formatDateISO(new Date(), configRef.current.timezone);
      const path = getDailyNotePath(targetDate);
      openTab(path, { newTab });
    },
    [getDailyNotePath, openTab],
  );

  const closeTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) {
          const today = formatDateISO(new Date(), configRef.current.timezone);
          const fresh = createTab(getDailyNotePath(today), 'live');
          setActiveTabId(fresh.id);
          setSplitTabId(null);
          return [fresh];
        }
        const idx = prev.findIndex((t) => t.id === tabId);
        const next = prev.filter((t) => t.id !== tabId);
        if (tabId === resolvedActiveTabId) {
          const fallback = next[Math.max(0, idx - 1)] ?? next[0];
          setActiveTabId(fallback.id);
        }
        if (tabId === splitTabId) {
          setSplitTabId(null);
        }
        return next;
      });
    },
    [getDailyNotePath, resolvedActiveTabId, splitTabId],
  );

  const activateTab = useCallback((tabId: string) => {
    setActiveTabId(tabId);
  }, []);

  const splitActiveTab = useCallback(() => {
    if (!activeTab) return;
    const fresh = createTab(activeTab.path, activeTab.viewMode);
    setTabs((prev) => [...prev, fresh]);
    setSplitTabId(fresh.id);
  }, [activeTab]);

  const closeSplit = useCallback(() => {
    if (!splitTabId) return;
    const idToRemove = splitTabId;
    setSplitTabId(null);
    setTabs((prev) => (prev.length > 1 ? prev.filter((t) => t.id !== idToRemove) : prev));
  }, [splitTabId]);

  const setTabViewMode = useCallback((tabId: string, mode: ViewMode) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, viewMode: mode } : t)));
  }, []);

  const tabGoBack = useCallback((tabId: string) => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId || t.historyIndex <= 0) return t;
        const nextIdx = t.historyIndex - 1;
        return { ...t, historyIndex: nextIdx, path: t.history[nextIdx] };
      }),
    );
  }, []);

  const tabGoForward = useCallback((tabId: string) => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId || t.historyIndex >= t.history.length - 1) return t;
        const nextIdx = t.historyIndex + 1;
        return { ...t, historyIndex: nextIdx, path: t.history[nextIdx] };
      }),
    );
  }, []);

  const setActiveNoteSnapshot = useCallback((path: string, content: string) => {
    setActiveNoteSnapshotState({ path, content });
  }, []);

  const setActiveStats = useCallback((partial: Partial<ActiveStats>) => {
    setActiveStatsState((prev) => ({ ...prev, ...partial }));
  }, []);

  const requestScrollToLine = useCallback((tabId: string, line: number) => {
    setScrollToLineRequest({ tabId, line, seq: seqRef.current++ });
  }, []);

  const requestInsertText = useCallback((tabId: string, text: string) => {
    setInsertTextRequest({ tabId, text, seq: seqRef.current++ });
  }, []);

  /**
   * Tries to push queued edits before an action that clears local caches.
   * Returns false if unsynced edits remain and the user declined to discard them.
   */
  const confirmDiscardPending = useCallback(async (cfg: VaultConfig): Promise<boolean> => {
    if ((await db.pendingOps.count()) === 0) return true;
    if (navigator.onLine) {
      try {
        await flushPendingOps(cfg, serverConfiguredRef.current);
      } catch {
        // fall through to the confirmation below
      }
    }
    const remaining = await db.pendingOps.count();
    if (remaining === 0) return true;
    const ops = await db.pendingOps.orderBy('updatedAt').toArray();
    return confirmDestructiveReset({
      pendingCount: remaining,
      confirm: (message) => window.confirm(message),
      exportFirst: () => {
        downloadTextFile(
          `vault-pocket-pending-${remaining}.md`,
          formatPendingOpsMarkdown(ops),
          'text/markdown;charset=utf-8',
        );
      },
    });
  }, []);

  const updateConfig = useCallback(
    async (partial: Partial<VaultConfig>) => {
      const prev = configRef.current;
      const next = { ...prev, ...partial };

      const repoChanged =
        prev.owner !== next.owner ||
        prev.repo !== next.repo ||
        prev.branch !== next.branch ||
        prev.vaultRoot !== next.vaultRoot;
      const willClear = repoChanged && (serverConfiguredRef.current || Boolean(next.pat.trim()));

      if (willClear && !(await confirmDiscardPending(prev))) {
        throw new Error('저장소 변경을 취소했습니다. 대기 중인 변경이 유지됩니다.');
      }

      configRef.current = next;
      setConfig(next);
      await saveConfig(next);

      if (willClear) {
        await clearVaultCaches();
      }
      await refreshLocalMeta(serverConfiguredRef.current || Boolean(next.pat.trim()));
      setNoteRevision((r) => r + 1);
    },
    [confirmDiscardPending, refreshLocalMeta],
  );

  const disconnectPat = useCallback(async () => {
    if (!serverConfiguredRef.current && !(await confirmDiscardPending(configRef.current))) {
      return;
    }
    const next = { ...configRef.current, pat: '' };
    configRef.current = next;
    setConfig(next);
    await saveConfig(next);
    if (!serverConfiguredRef.current) {
      await clearVaultCaches();
      sampleRef.current = buildSampleVault();
      await refreshLocalMeta(false);
    }
    setNoteRevision((r) => r + 1);
    pushToast('저장된 연결을 해제했습니다.', 'info');
  }, [confirmDiscardPending, pushToast, refreshLocalMeta]);

  const getNote = useCallback(async (path: string, forceRemote = false): Promise<CachedNote | null> => {
    const cfg = configRef.current;
    const useServer = serverConfiguredRef.current;
    if (!isRealVaultMode()) {
      if (!sampleRef.current) sampleRef.current = buildSampleVault();
      return sampleRef.current.notes[path] ?? null;
    }
    const note = await loadNote(cfg, path, useServer, { forceRemote });
    if (note) {
      setCachedNotePaths((prev) => {
        if (prev.has(path)) return prev;
        const next = new Set(prev);
        next.add(path);
        return next;
      });
    }
    return note;
  }, [isRealVaultMode]);

  const getAllCachedNotes = useCallback(async (): Promise<CachedNote[]> => {
    if (!isRealVaultMode()) {
      const sample = sampleRef.current ?? buildSampleVault();
      return Object.values(sample.notes);
    }
    return db.noteCache.toArray();
  }, [isRealVaultMode]);

  const loadNotesForPaths = useCallback(async (paths: string[]): Promise<CachedNote[]> => {
    if (paths.length === 0) return [];
    const cfg = configRef.current;
    const useServer = serverConfiguredRef.current;
    if (!isRealVaultMode()) {
      const sample = sampleRef.current ?? buildSampleVault();
      return paths
        .map((p) => sample.notes[p])
        .filter((n): n is CachedNote => Boolean(n));
    }

    const cached = await db.noteCache.bulkGet(paths);
    const missing: string[] = [];
    const byPath = new Map<string, CachedNote>();
    paths.forEach((p, idx) => {
      const hit = cached[idx];
      if (hit) byPath.set(p, hit);
      else missing.push(p);
    });

    if (missing.length > 0 && navigator.onLine) {
      let cursor = 0;
      const concurrency = Math.min(8, missing.length);
      const workers = Array.from({ length: concurrency }, async () => {
        while (cursor < missing.length) {
          const p = missing[cursor++];
          try {
            const loaded = await loadNote(cfg, p, useServer);
            if (loaded) byPath.set(p, loaded);
          } catch {
            // ignore individual fetch error
          }
        }
      });
      await Promise.all(workers);

      setCachedNotePaths((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const p of byPath.keys()) {
          if (!next.has(p)) {
            next.add(p);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    return paths
      .map((p) => byPath.get(p))
      .filter((n): n is CachedNote => Boolean(n));
  }, [isRealVaultMode]);

  const saveNote = useCallback(
    async (path: string, content: string, commitMessage?: string): Promise<CachedNote> => {
      const cfg = configRef.current;
      const baseName = path.split('/').pop() ?? path;
      const msg = commitMessage ?? `web: update ${baseName}`;

      if (!isRealVaultMode()) {
        if (!sampleRef.current) sampleRef.current = buildSampleVault();
        const note: CachedNote = {
          path,
          content,
          remoteSha: `sample-${path}`,
          syncedAt: Date.now(),
          frontmatter: parseFrontmatter(content).frontmatter,
        };
        sampleRef.current.notes[path] = note;
        if (!sampleRef.current.tree.some((e) => e.path === path)) {
          const lastSlash = path.lastIndexOf('/');
          const folder = lastSlash >= 0 ? path.slice(0, lastSlash) : '';
          const filename = lastSlash >= 0 ? path.slice(lastSlash + 1) : path;
          const basename = filename.replace(/\.md$/i, '');
          sampleRef.current.tree = [
            ...sampleRef.current.tree,
            {
              path,
              repoPath: `posts/${path}`,
              sha: note.remoteSha,
              size: content.length,
              folder,
              basename,
              ext: 'md',
            },
          ];
          setTreeEntries(sampleRef.current.tree);
        }
        setCachedNotePaths(new Set(Object.keys(sampleRef.current.notes)));
        setNoteRevision((r) => r + 1);
        return note;
      }

      const { note } = await saveNoteOptimistic(cfg, path, content, msg);
      await refreshLocalMeta(true);
      setNoteRevision((r) => r + 1);

      if (navigator.onLine) {
        scheduleFlush(250);
      } else {
        pushToast('오프라인 저장됨 (온라인 복귀 시 자동 커밋)', 'info');
      }
      return note;
    },
    [isRealVaultMode, pushToast, refreshLocalMeta, scheduleFlush],
  );

  const toggleCheckbox = useCallback(
    async (path: string, lineNumber: number): Promise<CachedNote | null> => {
      const note = await getNote(path);
      if (!note) return null;
      const updated = toggleCheckboxAtLine(note.content, lineNumber);
      if (updated === note.content) return note;
      return saveNote(path, updated, `web: toggle checkbox in ${path.split('/').pop()}`);
    },
    [getNote, saveNote],
  );

  const createDailyNote = useCallback(
    async (dateISO: string): Promise<CachedNote> => {
      const path = getDailyNotePath(dateISO);
      const existing = await getNote(path);
      if (existing) return existing;
      const template = buildDailyNoteTemplate(dateISO);
      const saved = await saveNote(path, template, `web: create 하루기록 ${dateISO}`);
      pushToast(`하루기록 ${dateISO} 노트를 만들었습니다.`, 'success');
      return saved;
    },
    [getDailyNotePath, getNote, pushToast, saveNote],
  );

  const quickLogToday = useCallback(
    async (dateISO: string, text: string, withTimestamp: boolean): Promise<CachedNote> => {
      const path = getDailyNotePath(dateISO);
      let existing = await getNote(path);
      if (!existing) {
        const template = buildDailyNoteTemplate(dateISO);
        existing = await saveNote(path, template, `web: create 하루기록 ${dateISO}`);
      }
      const hhmm = withTimestamp ? formatTimeHHMM(new Date(), configRef.current.timezone) : undefined;
      const updated = appendQuickLogEntry(existing.content, text, hhmm);
      const saved = await saveNote(path, updated, `web: quick log ${dateISO}`);
      pushToast('잡다한 기록에 추가했습니다.', 'success');
      return saved;
    },
    [getDailyNotePath, getNote, pushToast, saveNote],
  );

  const getTasksForDate = useCallback(async (dateISO: string): Promise<TaskNoteItem[]> => {
    const cfg = configRef.current;
    const useServer = serverConfiguredRef.current;
    const ym = getYearMonth(dateISO);
    const folderPrefix = `${cfg.tasksFolder.replace(/\/+$/, '')}/${ym}/`;

    if (!isRealVaultMode()) {
      if (!sampleRef.current) sampleRef.current = buildSampleVault();
      const items: TaskNoteItem[] = [];
      for (const [path, note] of Object.entries(sampleRef.current.notes)) {
        if (!path.startsWith(folderPrefix)) continue;
        const fmDate = normalizeDateValue(note.frontmatter['날짜']);
        if (fmDate !== dateISO) continue;
        items.push({
          path,
          title: path.split('/').pop()?.replace(/\.md$/i, '') ?? path,
          date: fmDate,
          status: String(note.frontmatter['상태'] ?? 'Not Started'),
          priority: String(note.frontmatter['우선순위'] ?? '2'),
          allocatedMinutes: note.frontmatter['할당시간']
            ? Number(note.frontmatter['할당시간'])
            : undefined,
          northStars: extractWikilinkLabels(note.frontmatter['북극성']),
          goals: extractWikilinkLabels(note.frontmatter['목표']),
        });
      }
      return sortTasks(items);
    }

    const monthEntries = (await db.treeIndex.toArray()).filter(
      (e) => e.path.startsWith(folderPrefix) && e.ext === 'md',
    );

    if (navigator.onLine) {
      const cachedKeys = new Set((await db.noteCache.toCollection().primaryKeys()) as string[]);
      const missing = monthEntries.filter((e) => !cachedKeys.has(e.path));
      if (missing.length > 0 && missing.length <= 160) {
        let idx = 0;
        const workers = Array.from({ length: Math.min(6, missing.length) }, async () => {
          while (idx < missing.length) {
            const entry = missing[idx++];
            try {
              await loadNote(cfg, entry.path, useServer);
            } catch {
              // ignore individual fetch error
            }
          }
        });
        await Promise.all(workers);
      }
    }

    const cached = await db.noteCache.bulkGet(monthEntries.map((e) => e.path));
    const items: TaskNoteItem[] = [];
    for (const note of cached) {
      if (!note) continue;
      const fmDate = normalizeDateValue(note.frontmatter['날짜']);
      if (fmDate !== dateISO) continue;
      const status = String(note.frontmatter['상태'] ?? 'Not Started');
      if (status === 'Failed') continue;
      items.push({
        path: note.path,
        title: note.path.split('/').pop()?.replace(/\.md$/i, '') ?? note.path,
        date: fmDate,
        status,
        priority: String(note.frontmatter['우선순위'] ?? '2'),
        allocatedMinutes: note.frontmatter['할당시간']
          ? Number(note.frontmatter['할당시간'])
          : undefined,
        northStars: extractWikilinkLabels(note.frontmatter['북극성']),
        goals: extractWikilinkLabels(note.frontmatter['목표']),
      });
    }

    return sortTasks(items);
  }, [isRealVaultMode]);

  const updateTaskStatus = useCallback(
    async (taskPath: string, nextStatus: string) => {
      const note = await getNote(taskPath);
      if (!note) return;
      const updated = updateFrontmatterScalar(note.content, '상태', nextStatus);
      await saveNote(taskPath, updated, `web: task ${nextStatus} (${taskPath.split('/').pop()})`);
      pushToast(`할 일 상태 → ${nextStatus}`, 'success');
    },
    [getNote, pushToast, saveNote],
  );

  const getAsset = useCallback(async (entry: TreeEntry): Promise<CachedAsset | null> => {
    const cfg = configRef.current;
    const useServer = serverConfiguredRef.current;
    if (!isRealVaultMode()) {
      if (!sampleRef.current) sampleRef.current = buildSampleVault();
      return sampleRef.current.assets[entry.path] ?? null;
    }
    const asset = await loadBinaryAsset(cfg, entry, useServer);
    if (asset) {
      setCachedAssetPaths((prev) => {
        if (prev.has(entry.path)) return prev;
        const next = new Set(prev);
        next.add(entry.path);
        return next;
      });
    }
    return asset;
  }, [isRealVaultMode]);

  const togglePin = useCallback(async (path: string) => {
    setPinnedPathsState((prev) => {
      const next = prev.includes(path) ? prev.filter((p) => p !== path) : [path, ...prev];
      void setPinnedPaths(next);
      return next;
    });
  }, []);

  const syncNow = useCallback(
    async (forceTree = false) => {
      const cfg = configRef.current;
      let useServer = serverConfiguredRef.current;
      let statusState: ServerVaultStatusState | null = null;
      if (!useServer && !cfg.pat.trim()) {
        statusState = await refreshServerStatus();
        useServer = statusState === 'configured';
      }
      if (!useServer && !cfg.pat.trim()) {
        if (statusState === 'unavailable') {
          pushToast(
            '이 주소(GitHub Pages)에서는 Cursor ID 로그인이 동작하지 않습니다. Cursor Apps에 게시된 앱 주소로 열어야 자동 연결됩니다.',
            'warning',
          );
        } else if (statusState === 'unauthorized' || statusState === 'sign_in_required') {
          pushToast(
            'Cursor ID 로그인이 필요합니다. 설정에서 다시 로그인해 주세요. 미전송 노트는 기기에 남아 있습니다.',
            'warning',
          );
        } else if (statusState === 'unconfigured') {
          pushToast(
            'OBSIDIAN_VAULT_TOKEN 시크릿이 아직 없습니다. Apps > App Secrets에 등록하면 Vault가 자동 연결됩니다.',
            'warning',
          );
        } else {
          pushToast('Cursor ID로 로그인하면 실제 Vault와 동기화할 수 있습니다.', 'warning');
        }
        return;
      }
      if (!navigator.onLine) {
        pushToast('현재 오프라인 상태입니다.', 'warning');
        return;
      }

      setIsSyncing(true);
      try {
        const flushRes = await flushPendingOps(cfg, useServer);
        const treeRes = await syncTreeMetadata(cfg, useServer, forceTree);
        void loadObsidianBookmarks(cfg, useServer);
        await refreshLocalMeta(true);
        setNoteRevision((r) => r + 1);

        const pendingAfter = await db.pendingOps.toArray();
        const loginRequired = pendingAfter.some((op) => isLoginRequiredPendingOp(op));
        const feedback = describeFlushResult(
          flushRes,
          treeRes.changed,
          treeRes.count,
          loginRequired,
        );
        pushToast(feedback.text, feedback.tone);

        triggerBackgroundPrefetch(cfg, useServer);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '동기화 실패', 'error');
      } finally {
        setIsSyncing(false);
      }
    },
    [loadObsidianBookmarks, pushToast, refreshLocalMeta, refreshServerStatus, triggerBackgroundPrefetch],
  );

  const resolveConflictOp = useCallback(
    async (path: string, resolution: 'keep_local' | 'use_remote' | 'save_copy') => {
      const cfg = configRef.current;
      const useServer = serverConfiguredRef.current;
      setIsSyncing(true);
      try {
        const resultPath = await resolveConflict(cfg, path, resolution, useServer);
        await refreshLocalMeta(true);
        setActiveConflict(null);
        setNoteRevision((r) => r + 1);
        if (resolution === 'save_copy' && resultPath) {
          pushToast(`충돌 사본으로 저장했습니다: ${resultPath.split('/').pop()}`, 'success');
        } else {
          pushToast('충돌을 해결했습니다.', 'success');
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '충돌 해결 실패', 'error');
      } finally {
        setIsSyncing(false);
      }
    },
    [pushToast, refreshLocalMeta],
  );

  const exportPendingOps = useCallback(async (format: 'markdown' | 'json') => {
    const ops = await db.pendingOps.orderBy('updatedAt').toArray();
    if (ops.length === 0) {
      pushToast('내보낼 미전송 노트가 없습니다.', 'info');
      return;
    }
    if (format === 'json') {
      downloadTextFile(
        `vault-pocket-pending-${ops.length}.json`,
        formatPendingOpsJson(ops),
        'application/json;charset=utf-8',
      );
    } else {
      downloadTextFile(
        `vault-pocket-pending-${ops.length}.md`,
        formatPendingOpsMarkdown(ops),
        'text/markdown;charset=utf-8',
      );
    }
    pushToast(`미전송 ${ops.length}건을 내보냈습니다.`, 'success');
  }, [pushToast]);

  const resetAppCachesPreservingQueue = useCallback(async () => {
    const pendingCount = await db.pendingOps.count();
    await clearAppCachesAndWorkers();
    pushToast(
      pendingCount > 0
        ? `앱 캐시와 워커만 초기화했습니다. 미전송 ${pendingCount}건은 기기에 남아 있습니다.`
        : '앱 캐시와 워커만 초기화했습니다.',
      'success',
    );
    window.location.reload();
  }, [pushToast]);

  const resetLocalVaultData = useCallback(async () => {
    const pendingCount = await db.pendingOps.count();
    if (pendingCount === 0) {
      if (!window.confirm('로컬 캐시와 대기 큐를 모두 지울까요? 미전송 노트는 없습니다.')) return;
    } else if (!(await confirmDiscardPending(configRef.current))) {
      return;
    }
    await clearVaultCaches();
    await refreshLocalMeta(serverConfiguredRef.current || Boolean(configRef.current.pat.trim()));
    setNoteRevision((r) => r + 1);
    pushToast('로컬 캐시와 대기 큐를 비웠습니다.', 'info');
  }, [confirmDiscardPending, pushToast, refreshLocalMeta]);

  const getCacheStats = useCallback(async () => {
    if (!isRealVaultMode()) {
      const sample = sampleRef.current ?? buildSampleVault();
      const assets = Object.values(sample.assets);
      return {
        notes: Object.keys(sample.notes).length,
        assets: assets.length,
        assetBytes: assets.reduce((acc, a) => acc + a.size, 0),
      };
    }
    const [notes, assets] = await Promise.all([db.noteCache.count(), db.assetCache.toArray()]);
    return {
      notes,
      assets: assets.length,
      assetBytes: assets.reduce((acc, a) => acc + (a.size || a.blob.size), 0),
    };
  }, [isRealVaultMode]);

  const searchCachedContent = useCallback(async (query: string) => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{ path: string; snippet: string }> = [];
    const notes = await getAllCachedNotes();

    for (const note of notes) {
      const idx = note.content.toLowerCase().indexOf(q);
      if (idx !== -1) {
        const start = Math.max(0, idx - 36);
        const end = Math.min(note.content.length, idx + q.length + 64);
        const snippet = note.content.slice(start, end).replace(/\s+/g, ' ').trim();
        results.push({ path: note.path, snippet });
        if (results.length >= 40) break;
      }
    }
    return results;
  }, [getAllCachedNotes]);

  const conflicts = useMemo(
    () => pendingOps.filter((op) => op.status === 'conflict'),
    [pendingOps],
  );

  const value: VaultContextValue = {
    config,
    ready,
    authSource,
    serverConfigured,
    serverStatusState,
    viewerName,
    isConnected,
    isOnline,
    isSyncing,
    lastSyncAt,
    treeEntries,
    cachedNotePaths,
    cachedAssetPaths,
    pendingOps,
    conflicts,
    pinnedPaths,
    vaultBookmarks,
    recentPaths,
    tabs,
    activeTabId: resolvedActiveTabId,
    activeTab,
    splitTabId: splitTab?.id ?? null,
    splitTab,
    openTab,
    openDailyNote,
    closeTab,
    activateTab,
    splitActiveTab,
    closeSplit,
    setTabViewMode,
    tabGoBack,
    tabGoForward,
    activeNoteSnapshot,
    setActiveNoteSnapshot,
    activeStats,
    setActiveStats,
    scrollToLineRequest,
    requestScrollToLine,
    insertTextRequest,
    requestInsertText,
    activeVoucher,
    openVoucher: setActiveVoucher,
    closeVoucher: () => setActiveVoucher(null),
    activeConflict,
    setActiveConflict,
    noteRevision,
    toasts,
    pushToast,
    updateConfig,
    disconnectPat,
    refreshServerStatus,
    getNote,
    loadNotesForPaths,
    getAllCachedNotes,
    saveNote,
    toggleCheckbox,
    getDailyNotePath,
    createDailyNote,
    quickLogToday,
    getTasksForDate,
    updateTaskStatus,
    getAsset,
    togglePin,
    syncNow,
    resetAppCachesPreservingQueue,
    resetLocalVaultData,
    exportPendingOps,
    resolveConflictOp,
    getCacheStats,
    searchCachedContent,
  };

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
};

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}

function sortTasks(items: TaskNoteItem[]): TaskNoteItem[] {
  const statusOrder: Record<string, number> = {
    'In Progress': 0,
    'Not Started': 1,
    Done: 2,
  };
  return [...items].sort((a, b) => {
    const sa = statusOrder[a.status] ?? 3;
    const sb = statusOrder[b.status] ?? 3;
    if (sa !== sb) return sa - sb;
    const pa = Number(a.priority || 9);
    const pb = Number(b.priority || 9);
    if (pa !== pb) return pa - pb;
    return a.title.localeCompare(b.title, 'ko');
  });
}
