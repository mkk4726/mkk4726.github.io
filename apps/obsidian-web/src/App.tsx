import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Cloud,
  CloudOff,
  Compass,
  FolderSearch,
  Loader2,
  Plane,
  RefreshCw,
  Search,
  Settings2,
  WifiOff,
  X,
} from 'lucide-react';
import type { TabId } from './types';
import { useVault, VaultProvider } from './hooks/useVault';
import { TodayTab } from './components/TodayTab';
import { TripTab } from './components/TripTab';
import { ExploreTab } from './components/ExploreTab';
import { SyncSettingsTab } from './components/SyncSettingsTab';
import { NoteView } from './components/NoteView';
import { VoucherModal } from './components/VoucherModal';
import { ConflictModal } from './components/ConflictModal';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'today', label: '오늘', icon: CalendarDays },
  { id: 'trip', label: '영국여행', icon: Plane },
  { id: 'explore', label: '탐색', icon: FolderSearch },
  { id: 'sync', label: '동기화', icon: Settings2 },
];

const QuickSwitcherModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { treeEntries, openNote, openVoucher } = useVault();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = treeEntries.filter((e) =>
      ['md', 'pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(e.ext),
    );
    if (!q) return list.slice(0, 15);
    return list
      .filter((e) => e.basename.toLowerCase().includes(q) || e.path.toLowerCase().includes(q))
      .slice(0, 20);
  }, [query, treeEntries]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-3 pt-16 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-3.5 py-3">
          <Search className="h-4 w-4 text-[var(--muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="노트 빠르게 열기 (Cmd+K)..."
            className="flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--muted)]">검색 결과 없음</div>
          ) : (
            results.map((entry) => (
              <button
                key={entry.path}
                type="button"
                onClick={() => {
                  if (entry.ext === 'md') openNote(entry.path);
                  else openVoucher(entry);
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-[var(--surface-subtle)]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--ink)]">
                    {entry.basename}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[var(--muted)]">
                    {entry.folder || '/'}
                  </div>
                </div>
                {entry.ext !== 'md' && (
                  <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--muted)]">
                    {entry.ext}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const AppShell: React.FC = () => {
  const {
    ready,
    isConnected,
    isOnline,
    isSyncing,
    pendingOps,
    conflicts,
    activeTab,
    setActiveTab,
    activeNotePath,
    goBackNote,
    closeNoteModal,
    syncNow,
    toasts,
  } = useVault();

  const [quickOpen, setQuickOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickOpen((v) => !v);
      } else if (e.key === 'Escape' && quickOpen) {
        setQuickOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickOpen]);

  const handleSelectTab = (tab: TabId) => {
    closeNoteModal();
    setActiveTab(tab);
  };

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Vault Pocket 준비 중...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] md:flex">
      {/* Desktop Left Rail */}
      <aside className="hidden md:fixed md:inset-y-0 md:left-0 md:flex md:w-[240px] md:flex-col md:border-r md:border-[var(--border)] md:bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--ink)] text-[var(--surface)]">
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-[var(--ink)]">Vault Pocket</div>
              <div className="font-mono text-[10px] text-[var(--muted)]">
                {isConnected ? 'obsidian-vault' : '샘플 모드'}
              </div>
            </div>
          </div>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => setQuickOpen(true)}
            className="flex w-full items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--muted)] hover:border-[var(--accent)]"
          >
            <span className="flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5" />
              빠른 검색
            </span>
            <kbd className="rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] border border-[var(--border)]">
              ⌘K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !activeNotePath;
            const badge =
              item.id === 'sync' && pendingOps.length > 0 ? pendingOps.length : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {badge !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      conflicts.length > 0
                        ? 'bg-amber-500 text-white'
                        : 'bg-[var(--accent)] text-white'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border)] p-3 text-xs">
          <div className="flex items-center justify-between text-[var(--muted)]">
            <span className="flex items-center gap-1.5">
              {!isOnline ? (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                  오프라인
                </>
              ) : isConnected ? (
                <>
                  <Cloud className="h-3.5 w-3.5 text-[var(--success)]" />
                  GitHub 연결됨
                </>
              ) : (
                <>
                  <CloudOff className="h-3.5 w-3.5 text-amber-500" />
                  샘플 모드
                </>
              )}
            </span>
            {isConnected && isOnline && (
              <button
                type="button"
                onClick={() => void syncNow(false)}
                disabled={isSyncing}
                className="rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
                title="지금 동기화"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-1 flex-col md:pl-[240px]">
        {/* Compact Sticky Top Header */}
        <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur">
          <div className="mx-auto flex h-13 max-w-3xl items-center justify-between gap-2 px-3 sm:px-5">
            <div className="flex items-center gap-2 md:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--ink)] text-[var(--surface)]">
                <Compass className="h-3.5 w-3.5" />
              </div>
              <span className="text-sm font-bold tracking-tight">Vault Pocket</span>
            </div>

            <div className="hidden text-xs font-medium text-[var(--muted)] md:block">
              {activeNotePath
                ? activeNotePath
                : activeTab === 'today'
                  ? '하루기록 · Daily Note'
                  : activeTab === 'trip'
                    ? '영국여행 · 2026.12.12–12.22'
                    : activeTab === 'explore'
                      ? 'Vault 전체 탐색'
                      : '동기화 · 오프라인 설정'}
            </div>

            <div className="flex items-center gap-1.5">
              {!isOnline && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  <WifiOff className="h-3 w-3" />
                  오프라인
                </span>
              )}

              {conflicts.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectTab('sync')}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  <AlertTriangle className="h-3 w-3" />
                  충돌 {conflicts.length}
                </button>
              )}

              {!isConnected ? (
                <button
                  type="button"
                  onClick={() => handleSelectTab('sync')}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]"
                >
                  샘플 · GitHub 연결
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void syncNow(false)}
                  disabled={!isOnline || isSyncing}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin text-[var(--accent)]' : ''}`} />
                  {pendingOps.length > 0 ? `대기 ${pendingOps.length}` : '동기화'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setQuickOpen(true)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--muted)] hover:text-[var(--ink)] md:hidden"
                aria-label="빠른 검색"
              >
                <Search className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="mx-auto w-full max-w-3xl flex-1 px-3 pt-4 pb-20 sm:px-5 md:pb-10">
          {activeNotePath ? (
            <NoteView path={activeNotePath} showBack onBack={goBackNote} />
          ) : activeTab === 'today' ? (
            <TodayTab />
          ) : activeTab === 'trip' ? (
            <TripTab />
          ) : activeTab === 'explore' ? (
            <ExploreTab />
          ) : (
            <SyncSettingsTab />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !activeNotePath;
            const badge =
              item.id === 'sync' && pendingOps.length > 0 ? pendingOps.length : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
                {badge !== null && (
                  <span
                    className={`absolute right-4 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[9px] font-bold text-white ${
                      conflicts.length > 0 ? 'bg-amber-600' : 'bg-[var(--accent)]'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Toasts */}
      <QuickSwitcherModal open={quickOpen} onClose={() => setQuickOpen(false)} />
      <VoucherModal />
      <ConflictModal />

      {toasts.length > 0 && (
        <div className="pointer-events-none fixed right-3 top-15 z-50 flex max-w-xs flex-col gap-2 sm:right-5">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur ${
                t.tone === 'error'
                  ? 'border-red-500/40 bg-red-950/90 text-red-100'
                  : t.tone === 'warning'
                    ? 'border-amber-500/40 bg-amber-950/90 text-amber-100'
                    : t.tone === 'success'
                      ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                      : 'border-[var(--border)] bg-[var(--ink)] text-[var(--surface)]'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export function App() {
  return (
    <VaultProvider>
      <AppShell />
    </VaultProvider>
  );
}

export default App;
