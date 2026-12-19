import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Code2,
  Download,
  FolderOpen,
  Layers,
  Menu,
  MoreHorizontal,
  PanelRight,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
import type { LeftSidebarTab, RightSidebarTab, ViewMode } from './types';
import { VaultProvider, useVault } from './hooks/useVault';
import { useAndroidPwa } from './hooks/useAndroidPwa';
import { useAndroidBackButton } from './hooks/useAndroidBackButton';
import { LeftSidebar } from './components/LeftSidebar';
import { RightSidebar } from './components/RightSidebar';
import { ObsidianPane } from './components/ObsidianPane';
import { CommandPaletteModal, type PaletteMode } from './components/CommandPaletteModal';
import { TemplatePickerModal } from './components/TemplatePickerModal';
import { SettingsModal } from './components/SettingsModal';
import { QuickCaptureSheet } from './components/QuickCaptureSheet';
import { VoucherModal } from './components/VoucherModal';
import { ConflictModal } from './components/ConflictModal';

const NEXT_VIEW_MODE: Record<ViewMode, ViewMode> = {
  live: 'read',
  read: 'source',
  source: 'live',
};

const MobileObsidianShell: React.FC = () => {
  const {
    ready,
    config,
    isOnline,
    isSyncing,
    pendingOps,
    conflicts,
    tabs,
    activeTab,
    activeVoucher,
    activeConflict,
    toasts,
    openTab,
    openDailyNote,
    activateTab,
    closeTab,
    closeVoucher,
    setActiveConflict,
    setTabViewMode,
    tabGoBack,
    tabGoForward,
    syncNow,
    pushToast,
  } = useVault();

  const {
    canInstall,
    keyboardOpen,
    launchIntent,
    consumeLaunchIntent,
    promptInstall,
  } = useAndroidPwa();

  const [leftTab, setLeftTab] = useState<LeftSidebarTab>('files');
  const [rightTab, setRightTab] = useState<RightSidebarTab>('outline');

  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [tabsSheetOpen, setTabsSheetOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureInitialText, setCaptureInitialText] = useState('');

  const [paletteMode, setPaletteMode] = useState<PaletteMode | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dismissInstallBanner, setDismissInstallBanner] = useState(false);
  const [editorFocused, setEditorFocused] = useState(false);

  // Reset editor focus state cleanly when switching tabs or entering Read mode
  useEffect(() => {
    if (activeTab?.viewMode === 'read') {
      setEditorFocused(false);
    }
  }, [activeTab?.id, activeTab?.viewMode]);

  // Intercept Android hardware/gesture Back button so it navigates inside the app instead of closing immediately
  const overlayCount =
    (activeVoucher ? 1 : 0) +
    (activeConflict ? 1 : 0) +
    (templatesOpen ? 1 : 0) +
    (paletteMode !== null ? 1 : 0) +
    (captureOpen ? 1 : 0) +
    (settingsOpen ? 1 : 0) +
    (tabsSheetOpen ? 1 : 0) +
    (leftDrawerOpen ? 1 : 0) +
    (rightDrawerOpen ? 1 : 0);

  useAndroidBackButton({
    overlayCount,
    noteHistoryDepth: activeTab?.historyIndex ?? 0,
    onBackAction: () => {
      if (activeVoucher) {
        closeVoucher();
        return true;
      }
      if (activeConflict) {
        setActiveConflict(null);
        return true;
      }
      if (templatesOpen) {
        setTemplatesOpen(false);
        return true;
      }
      if (paletteMode !== null) {
        setPaletteMode(null);
        return true;
      }
      if (captureOpen) {
        setCaptureOpen(false);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (tabsSheetOpen) {
        setTabsSheetOpen(false);
        return true;
      }
      if (leftDrawerOpen) {
        setLeftDrawerOpen(false);
        return true;
      }
      if (rightDrawerOpen) {
        setRightDrawerOpen(false);
        return true;
      }
      if (activeTab && activeTab.historyIndex > 0) {
        tabGoBack(activeTab.id);
        return true;
      }
      return false;
    },
    onExitPrompt: () => {
      pushToast('한 번 더 뒤로가기하면 앱이 종료됩니다.', 'info');
    },
  });

  // Edge swipe gesture state (Android native feel: swipe from left/right edge for drawers)
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = Math.abs(t.clientY - start.y);
    const dt = Date.now() - start.time;
    if (dt > 550 || dy > 65 || Math.abs(dx) < 64) return;

    // Swipe right starting near left edge -> Left Drawer (Files / Bookmarks)
    if (dx > 64 && start.x < 44) {
      setLeftDrawerOpen(true);
      return;
    }
    // Swipe left starting near right edge -> Right Drawer (Outline / Backlinks / Links)
    if (dx < -64 && start.x > window.innerWidth - 44) {
      setRightDrawerOpen(true);
    }
  };

  // Handle Android App Shortcuts & Android Share Sheet intents
  useEffect(() => {
    if (!ready || !launchIntent) return;
    if (launchIntent.action === 'today') {
      openDailyNote();
    } else if (launchIntent.action === 'trip') {
      openTab(`${config.tripFolder.replace(/\/+$/, '')}/영국여행.md`);
    } else if (launchIntent.action === 'search') {
      setPaletteMode('switcher');
    } else if (launchIntent.action === 'capture') {
      setCaptureInitialText('');
      setCaptureOpen(true);
    } else if (launchIntent.action === 'share') {
      setCaptureInitialText(launchIntent.sharedText ?? '');
      setCaptureOpen(true);
    }
    consumeLaunchIntent();
  }, [ready, launchIntent, config.tripFolder, openDailyNote, openTab, consumeLaunchIntent]);

  // Keep basic keyboard shortcuts working if an external Bluetooth keyboard is paired with Android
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, setTabViewMode]);

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]">
        Vault Pocket 불러오는 중...
      </div>
    );
  }

  const activeTitle = activeTab
    ? activeTab.path.split('/').pop()?.replace(/\.(md|base)$/i, '') ?? activeTab.path
    : 'Vault Pocket';
  const canGoBack = Boolean(activeTab && activeTab.historyIndex > 0);
  const canGoForward = Boolean(activeTab && activeTab.historyIndex < activeTab.history.length - 1);

  return (
    <div className="flex h-full w-full justify-center bg-[var(--surface)]">
      {/* Mobile-First App Frame (100% full screen on phones, clean phone-width frame on large screens) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex h-full w-full max-w-[560px] flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)] shadow-xl sm:border-x sm:border-[var(--border)]"
      >
        {/* ============================================================
            ANDROID APP TOP BAR
           ============================================================ */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border)] bg-[var(--surface)] px-2 pt-[env(safe-area-inset-top)]">
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setLeftDrawerOpen(true)}
              className="relative rounded-xl p-2 text-[var(--ink)] active:bg-[var(--surface-subtle)]"
              aria-label="탐색기 열기"
            >
              <Menu className="h-5 w-5" />
              {/* Live sync status dot */}
              <span
                className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${
                  !isOnline
                    ? 'bg-amber-500'
                    : conflicts.length > 0
                      ? 'bg-red-500'
                      : isSyncing
                        ? 'animate-pulse bg-[var(--accent)]'
                        : pendingOps.length > 0
                          ? 'bg-amber-400'
                          : 'bg-emerald-500'
                }`}
              />
            </button>

            <button
              type="button"
              disabled={!canGoBack}
              onClick={() => activeTab && tabGoBack(activeTab.id)}
              className="rounded-xl p-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)] disabled:opacity-25"
              aria-label="뒤로"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPaletteMode('switcher')}
            className="min-w-0 flex-1 truncate px-1 text-center text-sm font-semibold text-[var(--ink)] active:opacity-70"
          >
            {activeTitle}
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {activeTab && (
              <button
                type="button"
                onClick={() =>
                  setTabViewMode(activeTab.id, NEXT_VIEW_MODE[activeTab.viewMode])
                }
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] font-semibold text-[var(--ink)] active:bg-[var(--surface-subtle)]"
                aria-label="보기 모드 전환"
              >
                {activeTab.viewMode === 'live' ? (
                  <>
                    <PencilLine className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Live</span>
                  </>
                ) : activeTab.viewMode === 'read' ? (
                  <>
                    <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Read</span>
                  </>
                ) : (
                  <>
                    <Code2 className="h-3.5 w-3.5 text-amber-500" />
                    <span>Src</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setTabsSheetOpen(true)}
              className="inline-flex h-8 min-w-[30px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)] px-1.5 font-mono text-xs font-bold text-[var(--ink)] active:bg-[var(--surface-subtle)]"
              aria-label="열린 탭 목록"
            >
              {tabs.length}
            </button>

            <button
              type="button"
              onClick={() => setRightDrawerOpen(true)}
              className="rounded-xl p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
              aria-label="개요 및 백링크"
            >
              <PanelRight className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* One-Tap Android WebAPK Install Banner */}
        {canInstall && !dismissInstallBanner && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--accent-soft)] px-3 py-2 text-xs">
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-[var(--ink)]">안드로이드 앱으로 설치</span>
              <span className="ml-1.5 text-[var(--muted)]">홈 화면·공유 메뉴 바로 연동</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await promptInstall();
                if (ok) pushToast('Vault Pocket이 앱으로 설치되었습니다!', 'success');
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              설치
            </button>
            <button
              type="button"
              onClick={() => setDismissInstallBanner(true)}
              className="rounded-lg p-1 text-[var(--muted)]"
              aria-label="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Offline slim status strip */}
        {!isOnline && (
          <div
            role="status"
            className="flex shrink-0 items-center justify-center gap-1.5 border-b border-amber-500/25 bg-amber-500/10 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
          >
            <WifiOff className="h-3 w-3 shrink-0" />
            <span>
              오프라인 모드
              {pendingOps.length > 0 ? ` · 대기 ${pendingOps.length}건` : ''}
            </span>
          </div>
        )}

        {/* Conflict quick alert strip */}
        {conflicts.length > 0 && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex shrink-0 items-center justify-center gap-1.5 border-b border-amber-500/30 bg-amber-500/15 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            동기화 충돌 {conflicts.length}건 — 탭해서 해결
          </button>
        )}

        {/* ============================================================
            MAIN FULL-SCREEN MOBILE NOTE CANVAS
           ============================================================ */}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {activeTab && (
            <ObsidianPane
              key={activeTab.id}
              tab={activeTab}
              keyboardOpen={keyboardOpen}
              onEditorFocusChange={setEditorFocused}
            />
          )}
        </main>

        {/* ============================================================
            ANDROID THUMB-ZONE 5-BUTTON BOTTOM BAR (swaps cleanly to Formatting Dock while typing)
           ============================================================ */}
        {!keyboardOpen && !editorFocused && (
          <nav
            aria-label="모바일 하단 탐색 바"
            className="flex h-15 shrink-0 items-center justify-around border-t border-[var(--border)] bg-[var(--surface)] px-2 pb-[env(safe-area-inset-bottom)]"
          >
            <button
              type="button"
              onClick={() => {
                setLeftTab('files');
                setLeftDrawerOpen(true);
              }}
              className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
            >
              <FolderOpen className="h-5 w-5" />
              <span className="text-[10px] font-medium">파일</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteMode('switcher')}
              className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
            >
              <Search className="h-5 w-5" />
              <span className="text-[10px] font-medium">검색</span>
            </button>

            {/* Center Prominent Quick Capture (+) */}
            <button
              type="button"
              onClick={() => {
                setCaptureInitialText('');
                setCaptureOpen(true);
              }}
              aria-label="빠른 기록 · 할 일 · 새 노트"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)] text-white shadow-md shadow-[var(--accent)]/30 transition-transform active:scale-90"
            >
              <Plus className="h-6 w-6" />
            </button>

            <button
              type="button"
              onClick={() => openDailyNote()}
              className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--accent)]"
            >
              <Calendar className="h-5 w-5" />
              <span className="text-[10px] font-medium">오늘</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteMode('commands')}
              className="relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
            >
              <MoreHorizontal className="h-5 w-5" />
              <span className="text-[10px] font-medium">도구</span>
              {(pendingOps.length > 0 || conflicts.length > 0) && (
                <span className="absolute right-2.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>
          </nav>
        )}

        {/* ============================================================
            LEFT DRAWER (Files / Search / Bookmarks / Tags + Sync/Settings)
           ============================================================ */}
        {leftDrawerOpen && (
          <div
            className="fixed inset-0 z-40 flex bg-black/55 backdrop-blur-xs"
            onClick={() => setLeftDrawerOpen(false)}
          >
            <div
              className="flex h-full w-[86vw] max-w-[340px] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex-1 overflow-hidden">
                <LeftSidebar
                  activePanel={leftTab}
                  onSelectPanel={setLeftTab}
                  onSelectItem={() => setLeftDrawerOpen(false)}
                />
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border)] px-3 py-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => {
                    setLeftDrawerOpen(false);
                    void syncNow(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin text-[var(--accent)]' : ''}`} />
                  {isSyncing ? '동기화 중...' : '지금 동기화'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLeftDrawerOpen(false);
                    setSettingsOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                >
                  <Settings className="h-3.5 w-3.5" />
                  설정
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            RIGHT DRAWER (Outline / Backlinks / Outgoing Links & Vouchers)
           ============================================================ */}
        {rightDrawerOpen && (
          <div
            className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-xs"
            onClick={() => setRightDrawerOpen(false)}
          >
            <div
              className="flex h-full w-[82vw] max-w-[320px] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex-1 overflow-hidden">
                <RightSidebar
                  activePanel={rightTab}
                  onSelectPanel={setRightTab}
                  onSelectItem={() => setRightDrawerOpen(false)}
                />
              </div>
              <div className="flex items-center justify-between border-t border-[var(--border)] px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={!canGoBack}
                  onClick={() => activeTab && tabGoBack(activeTab.id)}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--muted)] disabled:opacity-30"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  뒤로
                </button>
                <button
                  type="button"
                  disabled={!canGoForward}
                  onClick={() => activeTab && tabGoForward(activeTab.id)}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--muted)] disabled:opacity-30"
                >
                  앞으로
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            OPEN TABS BOTTOM SHEET
           ============================================================ */}
        {tabsSheetOpen && (
          <div
            className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 backdrop-blur-xs"
            onClick={() => setTabsSheetOpen(false)}
          >
            <div
              className="w-full max-w-[560px] rounded-t-3xl border-t border-[var(--border)] bg-[var(--surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)]" />
              <div className="mb-3 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
                  <Layers className="h-4 w-4 text-[var(--accent)]" />
                  열린 탭 ({tabs.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTabsSheetOpen(false);
                    setPaletteMode('switcher');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  새 탭 열기
                </button>
              </div>
              <div className="max-h-[50vh] space-y-1.5 overflow-y-auto">
                {tabs.map((tab) => {
                  const isActive = activeTab?.id === tab.id;
                  const label = tab.path.split('/').pop()?.replace(/\.(md|base)$/i, '') ?? tab.path;
                  return (
                    <div
                      key={tab.id}
                      onClick={() => {
                        activateTab(tab.id);
                        setTabsSheetOpen(false);
                      }}
                      className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 ${
                        isActive
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border)] bg-[var(--bg)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[var(--ink)]">
                          {label}
                        </div>
                        <div className="truncate text-[11px] text-[var(--muted)]">{tab.path}</div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTab(tab.id);
                        }}
                        className="ml-2 rounded-xl p-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
                        aria-label="탭 닫기"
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
            MODALS & QUICK CAPTURE SHEET
           ============================================================ */}
        {captureOpen && (
          <QuickCaptureSheet
            initialText={captureInitialText}
            onClose={() => setCaptureOpen(false)}
            onOpenTemplates={() => setTemplatesOpen(true)}
          />
        )}

        {paletteMode && (
          <CommandPaletteModal
            mode={paletteMode}
            onClose={() => setPaletteMode(null)}
            onOpenTemplates={() => setTemplatesOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleLeftSidebar={() => setLeftDrawerOpen((v) => !v)}
            onToggleRightSidebar={() => setRightDrawerOpen((v) => !v)}
          />
        )}

        {templatesOpen && <TemplatePickerModal onClose={() => setTemplatesOpen(false)} />}
        {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
        <VoucherModal />
        <ConflictModal />

        {/* Mobile Toast stack */}
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 flex w-[92vw] max-w-[440px] -translate-x-1/2 flex-col items-center gap-1.5">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto rounded-2xl border px-4 py-2.5 text-xs font-semibold shadow-xl backdrop-blur ${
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
    </div>
  );
};

export const App: React.FC = () => (
  <VaultProvider>
    <MobileObsidianShell />
  </VaultProvider>
);

export default App;
