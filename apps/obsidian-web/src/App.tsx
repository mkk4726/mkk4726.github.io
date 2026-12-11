import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Calendar,
  Cloud,
  CloudOff,
  Command,
  FileText,
  Layers,
  PanelLeft,
  PanelRight,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import type { LeftSidebarTab, RightSidebarTab } from './types';
import { VaultProvider, useVault } from './hooks/useVault';
import { LeftSidebar } from './components/LeftSidebar';
import { RightSidebar } from './components/RightSidebar';
import { ObsidianPane } from './components/ObsidianPane';
import { CommandPaletteModal, type PaletteMode } from './components/CommandPaletteModal';
import { TemplatePickerModal } from './components/TemplatePickerModal';
import { SettingsModal } from './components/SettingsModal';
import { VoucherModal } from './components/VoucherModal';
import { ConflictModal } from './components/ConflictModal';

const ObsidianShell: React.FC = () => {
  const {
    ready,
    config,
    isConnected,
    isOnline,
    isSyncing,
    pendingOps,
    conflicts,
    tabs,
    activeTab,
    splitTab,
    activeStats,
    toasts,
    openDailyNote,
    activateTab,
    closeTab,
    closeSplit,
    setTabViewMode,
    tabGoBack,
    tabGoForward,
    syncNow,
  } = useVault();

  // Desktop collapsible sidebars
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftSidebarTab>('files');
  const [rightTab, setRightTab] = useState<RightSidebarTab>('outline');

  // Mobile slide-over drawers & tab sheet
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [mobileTabsOpen, setMobileTabsOpen] = useState(false);

  // Modals
  const [paletteMode, setPaletteMode] = useState<PaletteMode | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Global Obsidian keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === 'p') {
        e.preventDefault();
        setPaletteMode((prev) => (prev === 'commands' ? null : 'commands'));
      } else if (key === 'o' || key === 'k') {
        e.preventDefault();
        setPaletteMode((prev) => (prev === 'switcher' ? null : 'switcher'));
      } else if (key === ',') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (key === 'e' && activeTab) {
        e.preventDefault();
        setTabViewMode(activeTab.id, activeTab.viewMode === 'read' ? 'live' : 'read');
      } else if (key === '\\') {
        e.preventDefault();
        if (e.shiftKey) setRightOpen((v) => !v);
        else setLeftOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, setTabViewMode]);

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]">
        Vault 불러오는 중...
      </div>
    );
  }

  const activeTitle = activeTab
    ? activeTab.path.split('/').pop()?.replace(/\.md$/i, '') ?? activeTab.path
    : 'Obsidian';
  const canGoBack = Boolean(activeTab && activeTab.historyIndex > 0);
  const canGoForward = Boolean(activeTab && activeTab.historyIndex < activeTab.history.length - 1);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)]">
      {/* ============================================================
          MOBILE TOP HEADER (Pure Obsidian Mobile Style)
         ============================================================ */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border)] bg-[var(--surface)] px-2 md:hidden">
        <button
          type="button"
          onClick={() => setMobileLeftOpen(true)}
          className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          aria-label="파일 탐색기 열기"
        >
          <PanelLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setPaletteMode('switcher')}
          className="min-w-0 flex-1 truncate px-1 text-center text-sm font-semibold text-[var(--ink)]"
        >
          {activeTitle}
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          {activeTab && (
            <button
              type="button"
              onClick={() =>
                setTabViewMode(activeTab.id, activeTab.viewMode === 'read' ? 'live' : 'read')
              }
              className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              aria-label={activeTab.viewMode === 'read' ? '편집 모드' : '읽기 모드'}
            >
              {activeTab.viewMode === 'read' ? (
                <PencilLine className="h-4 w-4 text-[var(--accent)]" />
              ) : (
                <BookOpen className="h-4 w-4" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileTabsOpen(true)}
            className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-1.5 font-mono text-[11px] font-bold text-[var(--ink)]"
            aria-label="열린 탭 목록"
          >
            {tabs.length}
          </button>

          <button
            type="button"
            onClick={() => setMobileRightOpen(true)}
            className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
            aria-label="개요 및 백링크 열기"
          >
            <PanelRight className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* ============================================================
          MAIN WORKSPACE BODY (Ribbon + Left + Tabs/Panes + Right)
         ============================================================ */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Far-Left Ribbon */}
        <aside className="hidden w-11 shrink-0 flex-col items-center justify-between border-r border-[var(--border)] bg-[var(--surface)] py-2 md:flex">
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => setLeftOpen((v) => !v)}
              className={`rounded-lg p-2 transition-colors ${
                leftOpen
                  ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
              }`}
              title="사이드바 토글 (⌘\\)"
            >
              <PanelLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setPaletteMode('switcher')}
              className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="빠른 전환 (⌘O)"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setPaletteMode('commands')}
              className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="명령 팔레트 (⌘P)"
            >
              <Command className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => openDailyNote()}
              className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="오늘 하루기록 열기"
            >
              <Calendar className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="템플릿 삽입"
            >
              <Sparkles className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setLeftTab('bookmarks');
                setLeftOpen(true);
              }}
              className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="북마크"
            >
              <Bookmark className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => void syncNow(true)}
              disabled={isSyncing}
              className="relative rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="지금 동기화"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin text-[var(--accent)]' : ''}`} />
              {pendingOps.length > 0 && (
                <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="설정 (⌘,)"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </aside>

        {/* Desktop Left Sidebar */}
        {leftOpen && (
          <aside className="hidden w-[264px] shrink-0 border-r border-[var(--border)] md:block">
            <LeftSidebar activePanel={leftTab} onSelectPanel={setLeftTab} />
          </aside>
        )}

        {/* Center Tabs + Panes */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Desktop Obsidian Tab Strip */}
          <div className="hidden h-9 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-1 md:flex">
            <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
              {tabs.map((tab) => {
                const isActive = activeTab?.id === tab.id;
                const isSplit = splitTab?.id === tab.id;
                const label = tab.path.split('/').pop()?.replace(/\.md$/i, '') ?? tab.path;
                return (
                  <div
                    key={tab.id}
                    onClick={() => activateTab(tab.id)}
                    className={`group flex h-7 max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border-b-2 px-2.5 text-xs transition-colors ${
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--bg)] font-semibold text-[var(--ink)]'
                        : isSplit
                          ? 'border-[var(--accent)]/40 bg-[var(--surface-subtle)]/80 text-[var(--ink)]'
                          : 'border-transparent text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <FileText className="h-3 w-3 shrink-0 opacity-65" />
                    <span className="truncate">{label}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="rounded p-0.5 opacity-0 hover:bg-[var(--surface-subtle)] group-hover:opacity-100"
                      aria-label="탭 닫기"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => setPaletteMode('switcher')}
                className="ml-0.5 rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
                title="새 탭 열기 (⌘O)"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRightOpen((v) => !v)}
              className={`ml-1 rounded-md p-1.5 transition-colors ${
                rightOpen
                  ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
              }`}
              title="오른쪽 사이드바 토글 (⌘⇧\\)"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          </div>

          {/* Primary + Optional Split Pane */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {activeTab && (
              <ObsidianPane
                key={activeTab.id}
                tab={activeTab}
                isPrimary={true}
                canSplit={!splitTab}
              />
            )}

            {splitTab && (
              <div className="hidden min-w-0 flex-1 border-l border-[var(--border)] md:flex">
                <ObsidianPane
                  key={splitTab.id}
                  tab={splitTab}
                  isPrimary={false}
                  onCloseSplit={closeSplit}
                  onFocusPane={() => activateTab(splitTab.id)}
                />
              </div>
            )}
          </div>
        </main>

        {/* Desktop Right Sidebar */}
        {rightOpen && (
          <aside className="hidden w-[252px] shrink-0 border-l border-[var(--border)] md:block">
            <RightSidebar activePanel={rightTab} onSelectPanel={setRightTab} />
          </aside>
        )}
      </div>

      {/* ============================================================
          DESKTOP OBSIDIAN STATUS BAR
         ============================================================ */}
      <footer className="hidden h-6 shrink-0 items-center justify-between border-t border-[var(--border)] bg-[var(--surface)] px-3 text-[11px] text-[var(--muted)] md:flex">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1 hover:text-[var(--ink)]"
          >
            {!isOnline ? (
              <CloudOff className="h-3 w-3 text-amber-500" />
            ) : (
              <Cloud
                className={`h-3 w-3 ${isConnected ? 'text-emerald-500' : 'text-[var(--muted)]'}`}
              />
            )}
            <span>
              {!isOnline
                ? '오프라인'
                : isConnected
                  ? `${config.owner}/${config.repo}`
                  : '샘플 모드 (설정에서 연결)'}
            </span>
          </button>

          {conflicts.length > 0 && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center gap-1 font-semibold text-amber-500 hover:underline"
            >
              <AlertTriangle className="h-3 w-3" />
              충돌 {conflicts.length}건
            </button>
          )}

          {pendingOps.length > 0 && conflicts.length === 0 && (
            <span className="font-mono text-[var(--accent)]">
              {isSyncing ? '동기화 중...' : `대기 ${pendingOps.length}건`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 font-mono">
          <span>
            Ln {activeStats.line}, Col {activeStats.col}
          </span>
          <span>{activeStats.words.toLocaleString()} words</span>
          <span>{activeStats.chars.toLocaleString()} chars</span>
          <span className="uppercase text-[10px]">
            {activeTab?.viewMode === 'read'
              ? 'Reading'
              : activeTab?.viewMode === 'source'
                ? 'Source'
                : 'Live Preview'}
          </span>
        </div>
      </footer>

      {/* ============================================================
          MOBILE OBSIDIAN 5-BUTTON BOTTOM BAR
         ============================================================ */}
      <nav
        aria-label="Obsidian 모바일 하단 바"
        className="flex h-13 shrink-0 items-center justify-around border-t border-[var(--border)] bg-[var(--surface)] px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <button
          type="button"
          disabled={!canGoBack}
          onClick={() => activeTab && tabGoBack(activeTab.id)}
          className="rounded-xl p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] disabled:opacity-30"
          aria-label="뒤로"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          disabled={!canGoForward}
          onClick={() => activeTab && tabGoForward(activeTab.id)}
          className="rounded-xl p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] disabled:opacity-30"
          aria-label="앞으로"
        >
          <ArrowRight className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => openDailyNote()}
          className="rounded-xl p-2 text-[var(--accent)] active:bg-[var(--surface-subtle)]"
          aria-label="오늘 하루기록"
        >
          <Calendar className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setPaletteMode('switcher')}
          className="rounded-xl p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
          aria-label="빠른 전환"
        >
          <Search className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setPaletteMode('commands')}
          className="relative rounded-xl p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
          aria-label="명령 팔레트 및 설정"
        >
          <Command className="h-5 w-5" />
          {(pendingOps.length > 0 || conflicts.length > 0) && (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
          )}
        </button>
      </nav>

      {/* ============================================================
          MOBILE DRAWERS (Left Sidebar / Right Sidebar / Open Tabs)
         ============================================================ */}
      {mobileLeftOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileLeftOpen(false)}
        >
          <div
            className="flex h-full w-[82vw] max-w-[320px] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex-1 overflow-hidden">
              <LeftSidebar
                activePanel={leftTab}
                onSelectPanel={setLeftTab}
                onSelectItem={() => setMobileLeftOpen(false)}
              />
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border)] px-3 py-2">
              <button
                type="button"
                onClick={() => {
                  setMobileLeftOpen(false);
                  void syncNow(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                동기화
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileLeftOpen(false);
                  setSettingsOpen(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]"
              >
                <Settings className="h-3.5 w-3.5" />
                설정
              </button>
            </div>
          </div>
        </div>
      )}

      {mobileRightOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileRightOpen(false)}
        >
          <div
            className="h-full w-[80vw] max-w-[300px] border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <RightSidebar
              activePanel={rightTab}
              onSelectPanel={setRightTab}
              onSelectItem={() => setMobileRightOpen(false)}
            />
          </div>
        </div>
      )}

      {mobileTabsOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileTabsOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
                <Layers className="h-4 w-4 text-[var(--accent)]" />
                열린 탭 ({tabs.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  setMobileTabsOpen(false);
                  setPaletteMode('switcher');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                새 탭
              </button>
            </div>
            <div className="max-h-[45vh] space-y-1.5 overflow-y-auto">
              {tabs.map((tab) => {
                const isActive = activeTab?.id === tab.id;
                const label = tab.path.split('/').pop()?.replace(/\.md$/i, '') ?? tab.path;
                return (
                  <div
                    key={tab.id}
                    onClick={() => {
                      activateTab(tab.id);
                      setMobileTabsOpen(false);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 ${
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[var(--ink)]">
                        {label}
                      </div>
                      <div className="truncate text-[10px] text-[var(--muted)]">{tab.path}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="ml-2 rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          OBSIDIAN MODALS & TOASTS
         ============================================================ */}
      {paletteMode && (
        <CommandPaletteModal
          mode={paletteMode}
          onClose={() => setPaletteMode(null)}
          onOpenTemplates={() => setTemplatesOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleLeftSidebar={() => setLeftOpen((v) => !v)}
          onToggleRightSidebar={() => setRightOpen((v) => !v)}
        />
      )}
      {templatesOpen && <TemplatePickerModal onClose={() => setTemplatesOpen(false)} />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      <VoucherModal />
      <ConflictModal />

      {/* Toast stack */}
      <div className="pointer-events-none fixed bottom-16 right-4 z-50 flex flex-col gap-1.5 md:bottom-9">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto max-w-xs rounded-xl border px-3 py-2 text-xs font-medium shadow-lg backdrop-blur ${
              toast.tone === 'error'
                ? 'border-red-500/40 bg-red-600 text-white'
                : toast.tone === 'warning'
                  ? 'border-amber-500/40 bg-amber-500 text-white'
                  : toast.tone === 'success'
                    ? 'border-emerald-500/40 bg-emerald-600 text-white'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
            }`}
          >
            {toast.text}
          </div>
        ))}
      </div>
    </div>
  );
};

export const App: React.FC = () => (
  <VaultProvider>
    <ObsidianShell />
  </VaultProvider>
);

export default App;
