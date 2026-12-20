import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FilePlus2,
  Hash,
  Link2,
  Loader2,
  Quote,
  Redo2,
  RefreshCw,
  Save,
  Star,
  Undo2,
  WifiOff,
} from 'lucide-react';
import type { CachedNote, WorkspaceTab } from '../types';
import { useVault } from '../hooks/useVault';
import {
  parseFrontmatter,
  removeFrontmatterProperty,
  setFrontmatterProperty,
} from '../lib/frontmatter';
import { formatDateISO, formatTimeHHMM, getKoreanWeekday, shiftDateISO } from '../lib/dates';
import { resolveVaultTarget } from '../lib/wikilink';
import { PropertiesEditor } from './PropertiesEditor';
import { ObsidianEditor, type ObsidianEditorHandle } from './ObsidianEditor';
import { MarkdownView } from './MarkdownView';
import { BaseView } from './BaseView';
import { triggerGateLoginReload } from './SyncSettingsTab';

interface ObsidianPaneProps {
  tab: WorkspaceTab;
  keyboardOpen?: boolean;
  onEditorFocusChange?: (focused: boolean) => void;
}

export const ObsidianPane: React.FC<ObsidianPaneProps> = ({
  tab,
  keyboardOpen = false,
  onEditorFocusChange,
}) => {
  const {
    config,
    treeEntries,
    pinnedPaths,
    pendingOps,
    noteRevision,
    isOnline,
    isConnected,
    getNote,
    saveNote,
    createDailyNote,
    toggleCheckbox,
    togglePin,
    openTab,
    openDailyNote,
    openVoucher,
    setTabViewMode,
    setActiveConflict,
    setActiveNoteSnapshot,
    scrollToLineRequest,
    insertTextRequest,
    pushToast,
  } = useVault();

  const [note, setNote] = useState<CachedNote | null>(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editorFocused, setEditorFocused] = useState(false);

  const handleEditorFocus = useCallback(
    (focused: boolean) => {
      setEditorFocused(focused);
      onEditorFocusChange?.(focused);
    },
    [onEditorFocusChange],
  );

  const editorRef = useRef<ObsidianEditorHandle | null>(null);
  const draftRef = useRef(draft);
  const loadedContentRef = useRef('');
  const loadedPathRef = useRef<string | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const snapshotTimerRef = useRef<number | null>(null);
  const lastScrollSeqRef = useRef<number>(0);
  const lastInsertSeqRef = useRef<number>(0);

  draftRef.current = draft;

  const isBaseFile = tab.path.toLowerCase().endsWith('.base');
  const dirty = note !== null && draft !== loadedContentRef.current;

  // Extract raw YAML frontmatter slice first so typing in the body never invalidates frontmatter/contextNote!
  const rawFrontmatterSlice = useMemo(() => {
    const m = draft.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
    return m ? m[0] : '';
  }, [draft]);

  const parsedFrontmatter = useMemo(
    () => parseFrontmatter(rawFrontmatterSlice),
    [rawFrontmatterSlice],
  );

  const parsed = useMemo(
    () => ({
      frontmatter: parsedFrontmatter.frontmatter,
      rawFrontmatter: rawFrontmatterSlice,
      body: draft.slice(rawFrontmatterSlice.length),
      hasFrontmatter: parsedFrontmatter.hasFrontmatter,
      bodyStartLine: parsedFrontmatter.bodyStartLine,
    }),
    [parsedFrontmatter, rawFrontmatterSlice, draft],
  );

  const contextNote = useMemo(
    () => ({ path: tab.path, frontmatter: parsedFrontmatter.frontmatter }),
    [tab.path, parsedFrontmatter.frontmatter],
  );

  // Detect if this path is a Daily Note (`하루기록 YYYY-MM-DD.md`)
  const dailyDateISO = useMemo(() => {
    const fileName = tab.path.split('/').pop() ?? '';
    const match = fileName.match(/(\d{4}-\d{2}-\d{2})\.md$/);
    if (!match) return null;
    if (tab.path.startsWith(config.dailyFolder.replace(/\/+$/, ''))) {
      return match[1];
    }
    return null;
  }, [tab.path, config.dailyFolder]);

  const todayISO = formatDateISO(new Date(), config.timezone);

  const flushDirtyIfNeeded = useCallback(
    async (targetPath: string, contentToSave: string) => {
      if (contentToSave === loadedContentRef.current) return;
      loadedContentRef.current = contentToSave;
      await saveNote(targetPath, contentToSave);
    },
    [saveNote],
  );

  // Save previous note cleanly if switching path while dirty
  useEffect(() => {
    const prevPath = loadedPathRef.current;
    if (prevPath && prevPath !== tab.path && draftRef.current !== loadedContentRef.current) {
      void flushDirtyIfNeeded(prevPath, draftRef.current);
    }
  }, [tab.path, flushDirtyIfNeeded]);

  // Load note on path switch (with spinner) or silently reconcile on background noteRevision (NO spinner, NO scroll jump!)
  useEffect(() => {
    let active = true;
    const isPathSwitch = loadedPathRef.current !== tab.path;
    if (isPathSwitch) {
      setLoading(true);
    }
    (async () => {
      const loaded = await getNote(tab.path);
      if (!active) return;

      if (!isPathSwitch) {
        // Background sync/revision tick for the SAME open note:
        // Never unmount editor or lose scroll/focus; skip entirely if content is unchanged or user has unsaved edits.
        const nextContent = loaded?.content ?? '';
        if (
          nextContent === loadedContentRef.current ||
          draftRef.current !== loadedContentRef.current
        ) {
          return;
        }
        setNote(loaded);
        loadedContentRef.current = nextContent;
        setDraft(nextContent);
        return;
      }

      loadedPathRef.current = tab.path;
      setNote(loaded);
      const nextContent = loaded?.content ?? '';
      loadedContentRef.current = nextContent;
      setDraft(nextContent);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [tab.path, noteRevision, getNote]);

  // Publish debounced snapshot for Right Drawer Outline/Links (never re-renders root context on every keystroke)
  useEffect(() => {
    if (snapshotTimerRef.current) {
      window.clearTimeout(snapshotTimerRef.current);
    }
    snapshotTimerRef.current = window.setTimeout(() => {
      setActiveNoteSnapshot(tab.path, draft);
    }, 400);
    return () => {
      if (snapshotTimerRef.current) {
        window.clearTimeout(snapshotTimerRef.current);
      }
    };
  }, [tab.path, draft, setActiveNoteSnapshot]);

  // Debounced auto-save
  const scheduleAutoSave = useCallback(
    (nextContent: string) => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveTimerRef.current = window.setTimeout(async () => {
        if (nextContent === loadedContentRef.current) return;
        loadedContentRef.current = nextContent;
        const saved = await saveNote(tab.path, nextContent);
        setNote(saved);
      }, 1500);
    },
    [saveNote, tab.path],
  );

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  // Handle Outline jump requests (strictly once per seq so typing never re-triggers scroll)
  useEffect(() => {
    if (!scrollToLineRequest || scrollToLineRequest.tabId !== tab.id) return;
    if (scrollToLineRequest.seq <= lastScrollSeqRef.current) return;
    lastScrollSeqRef.current = scrollToLineRequest.seq;

    if (tab.viewMode === 'read') {
      const container = document.getElementById(`pane-scroll-${tab.id}`);
      const headings = container?.querySelectorAll('h1, h2, h3, h4, h5, h6');
      if (headings && headings.length > 0) {
        const lines = draftRef.current.split(/\r?\n/);
        const targetLineText = (lines[scrollToLineRequest.line - 1] ?? '')
          .replace(/^#+\s+/, '')
          .trim();
        for (const el of Array.from(headings)) {
          if (el.textContent?.trim() === targetLineText) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            break;
          }
        }
      }
    } else {
      const fmLines =
        tab.viewMode === 'live' && rawFrontmatterSlice
          ? rawFrontmatterSlice.split(/\r?\n/).length - 1
          : 0;
      const editorLine = Math.max(1, scrollToLineRequest.line - fmLines);
      editorRef.current?.scrollToLine(editorLine);
    }
  }, [scrollToLineRequest, tab.id, tab.viewMode, rawFrontmatterSlice]);

  // Handle Template / Text insertion requests (strictly once per seq)
  useEffect(() => {
    if (!insertTextRequest || insertTextRequest.tabId !== tab.id) return;
    if (insertTextRequest.seq <= lastInsertSeqRef.current) return;
    lastInsertSeqRef.current = insertTextRequest.seq;

    if (tab.viewMode === 'read') {
      const appended = `${draftRef.current.replace(/\s*$/, '')}\n\n${insertTextRequest.text}\n`;
      setDraft(appended);
      scheduleAutoSave(appended);
      setTabViewMode(tab.id, 'live');
    } else {
      editorRef.current?.insertText(insertTextRequest.text);
    }
  }, [insertTextRequest, tab.id, tab.viewMode, scheduleAutoSave, setTabViewMode]);

  const handleSaveNow = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    const flushed = editorRef.current?.flushPendingChange();
    const latestDraft =
      flushed !== null && flushed !== undefined
        ? tab.viewMode === 'live' && !isBaseFile
          ? `${rawFrontmatterSlice}${flushed}`
          : flushed
        : draftRef.current;
    if (!note && !latestDraft.trim()) return;
    loadedContentRef.current = latestDraft;
    setDraft(latestDraft);
    const saved = await saveNote(tab.path, latestDraft);
    setNote(saved);
    pushToast('저장했습니다.', 'success');
  }, [isBaseFile, note, pushToast, rawFrontmatterSlice, saveNote, tab.path, tab.viewMode]);

  const handleBodyChange = useCallback(
    (nextBody: string) => {
      const combined = `${parsed.rawFrontmatter}${nextBody}`;
      setDraft(combined);
      scheduleAutoSave(combined);
    },
    [parsed.rawFrontmatter, scheduleAutoSave],
  );

  const handleFullSourceChange = useCallback(
    (nextFull: string) => {
      setDraft(nextFull);
      scheduleAutoSave(nextFull);
    },
    [scheduleAutoSave],
  );

  const handleSetProperty = useCallback(
    async (key: string, value: unknown) => {
      const updated = setFrontmatterProperty(draft, key, value);
      setDraft(updated);
      loadedContentRef.current = updated;
      const saved = await saveNote(tab.path, updated, `mobile: update property ${key}`);
      setNote(saved);
    },
    [draft, saveNote, tab.path],
  );

  const handleRemoveProperty = useCallback(
    async (key: string) => {
      const updated = removeFrontmatterProperty(draft, key);
      setDraft(updated);
      loadedContentRef.current = updated;
      const saved = await saveNote(tab.path, updated, `mobile: remove property ${key}`);
      setNote(saved);
    },
    [draft, saveNote, tab.path],
  );

  const handleWikilinkClick = useCallback(
    (targetPath: string, newTab: boolean) => {
      const resolved = resolveVaultTarget(targetPath, treeEntries, tab.path);
      if (!resolved) {
        pushToast(`링크 대상을 찾지 못했습니다: ${targetPath}`, 'warning');
        return;
      }
      if (resolved.ext === 'md' || resolved.ext === 'base') {
        openTab(resolved.path, { newTab });
      } else {
        openVoucher(resolved);
      }
    },
    [openTab, openVoucher, pushToast, tab.path, treeEntries],
  );

  const handleRefreshRemote = async () => {
    if (!isOnline || !isConnected) return;
    setRefreshing(true);
    try {
      const fresh = await getNote(tab.path, true);
      if (fresh) {
        setNote(fresh);
        loadedContentRef.current = fresh.content;
        setDraft(fresh.content);
        pushToast('원격 최신 버전으로 새로고침했습니다.', 'info');
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreateDaily = async () => {
    if (!dailyDateISO) return;
    const created = await createDailyNote(dailyDateISO);
    setNote(created);
    loadedContentRef.current = created.content;
    setDraft(created.content);
  };

  const handleCreateEmptyNote = async () => {
    const initial = `# ${title}\n\n`;
    const created = await saveNote(tab.path, initial, `mobile: create ${title}.md`);
    setNote(created);
    loadedContentRef.current = created.content;
    setDraft(created.content);
  };

  const isPinned = pinnedPaths.includes(tab.path);
  const pendingOp = pendingOps.find((op) => op.path === tab.path);
  const existsInTree = useMemo(
    () => treeEntries.some((e) => e.path === tab.path),
    [treeEntries, tab.path],
  );
  const pathParts = tab.path.split('/');
  const fileName = pathParts[pathParts.length - 1] ?? tab.path;
  const title = fileName.replace(/\.(md|base)$/i, '');
  const folderTrail = pathParts.slice(0, -1).join(' / ');

  const showDockedEditorBar =
    !loading &&
    note !== null &&
    tab.viewMode !== 'read' &&
    (!isBaseFile || tab.viewMode === 'source') &&
    editorFocused;

  const keepFocusAndRun = (action: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      action();
    },
    onMouseDown: (e: React.MouseEvent) => {
      e.preventDefault();
    },
  });

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div
        id={`pane-scroll-${tab.id}`}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain scroll-pt-14 scroll-pb-24 px-4 py-3.5"
      >
        <div className="mx-auto w-full min-w-0 max-w-full">
          {/* Compact folder breadcrumb + note quick actions */}
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="min-w-0 truncate text-[11px] text-[var(--muted)]">
              {folderTrail || '/'}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {dirty && (
                <button
                  type="button"
                  onClick={() => void handleSaveNow()}
                  className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)] active:opacity-80"
                >
                  편집 중 · 저장
                </button>
              )}
            <button
              type="button"
              onClick={() => void togglePin(tab.path)}
              className={`rounded-lg p-1.5 ${
                isPinned ? 'text-amber-500' : 'text-[var(--muted)] active:bg-[var(--surface-subtle)]'
              }`}
              aria-label={isPinned ? '북마크 해제' : '북마크 추가'}
            >
              <Star className={`h-4 w-4 ${isPinned ? 'fill-amber-500' : ''}`} />
            </button>
            {isConnected && isOnline && (
              <button
                type="button"
                onClick={handleRefreshRemote}
                disabled={refreshing}
                className="rounded-lg p-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
                aria-label="원격 새로고침"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Inline Note Title (styled like Obsidian `.inline-title`) */}
        <h1 className="vp-inline-title mb-2.5 text-[22px] font-bold leading-tight tracking-tight">
          {title}
        </h1>

        {/* Daily Note Mobile Date Stepper */}
        {dailyDateISO && (
          <div className="mb-3 flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1">
            <button
              type="button"
              onClick={() => openDailyNote(shiftDateISO(dailyDateISO, -1))}
              className="inline-flex items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] active:bg-[var(--surface-subtle)]"
            >
              <ChevronLeft className="h-4 w-4" />
              이전 날
            </button>

            <button
              type="button"
              onClick={() => openDailyNote(todayISO)}
              className="rounded-xl px-2.5 py-1 font-mono text-xs font-semibold text-[var(--ink)] active:bg-[var(--surface-subtle)]"
            >
              {dailyDateISO.slice(5)} ({getKoreanWeekday(dailyDateISO)})
              {dailyDateISO === todayISO && (
                <span className="ml-1.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">
                  오늘
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openDailyNote(shiftDateISO(dailyDateISO, 1))}
              className="inline-flex items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] active:bg-[var(--surface-subtle)]"
            >
              다음 날
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Sync / Conflict Notice */}
        {pendingOp && (
          <div
            className={`mb-3 flex items-center justify-between rounded-2xl px-3 py-2.5 text-xs ${
              pendingOp.status === 'conflict'
                ? 'border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                : 'border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--muted)]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {pendingOp.status === 'conflict' && <AlertTriangle className="h-4 w-4" />}
              {pendingOp.status === 'conflict'
                ? '원격 파일과 충돌이 감지되었습니다.'
                : pendingOp.status === 'syncing'
                  ? 'GitHub에 동기화 중...'
                  : pendingOp.status === 'error' &&
                      /sign_in_required|로그인 필요|unauthorized/i.test(pendingOp.errorMessage ?? '')
                    ? '기기에 저장됨 · 로그인 필요'
                    : pendingOp.status === 'error'
                      ? pendingOp.errorMessage || '동기화 오류'
                      : '기기에 저장됨 · 전송 대기'}
            </span>
            {pendingOp.status === 'conflict' && (
              <button
                type="button"
                onClick={() => setActiveConflict(pendingOp)}
                className="rounded-lg bg-amber-500 px-2.5 py-1 font-semibold text-white"
              >
                해결
              </button>
            )}
            {pendingOp.status === 'error' &&
              /sign_in_required|로그인 필요|unauthorized/i.test(pendingOp.errorMessage ?? '') && (
                <button
                  type="button"
                  onClick={() => triggerGateLoginReload(pushToast)}
                  className="rounded-lg bg-[var(--accent)] px-2.5 py-1 font-semibold text-white"
                >
                  다시 로그인
                </button>
              )}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20 text-sm text-[var(--muted)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            노트 불러오는 중...
          </div>
        ) : !note ? (
          existsInTree ? (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-7 text-center">
              <WifiOff className="mx-auto mb-2.5 h-6 w-6 text-amber-500" />
              <p className="text-sm font-semibold text-[var(--ink)]">
                {isOnline
                  ? '노트를 불러오지 못했습니다'
                  : '오프라인이라 아직 받아오지 못한 노트입니다'}
              </p>
              <p className="mt-1 break-all text-xs text-[var(--muted)]">{tab.path}</p>
              <p className="mt-2 text-xs text-[var(--muted)]">
                {isOnline
                  ? '네트워크 상태를 확인한 뒤 다시 시도해 주세요.'
                  : '온라인에 연결되면 원격 내용을 자동으로 불러옵니다.'}
              </p>
              {isOnline && isConnected && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void handleRefreshRemote()}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white active:scale-95 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                    다시 불러오기
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-7 text-center">
              <p className="text-sm font-semibold text-[var(--ink)]">아직 생성되지 않은 노트입니다</p>
              <p className="mt-1 break-all text-xs text-[var(--muted)]">{tab.path}</p>
              <div className="mt-4 flex justify-center">
                {dailyDateISO ? (
                  <button
                    type="button"
                    onClick={handleCreateDaily}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white active:scale-95"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    하루기록 {dailyDateISO} 만들기
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCreateEmptyNote}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white active:scale-95"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    새 노트 만들기
                  </button>
                )}
              </div>
            </div>
          )
        ) : isBaseFile && tab.viewMode !== 'source' ? (
          <div className="pb-16">
            <BaseView basePath={tab.path} />
          </div>
        ) : (
          <>
            {/* Properties GUI Panel */}
            {!isBaseFile && tab.viewMode !== 'source' && (
              <PropertiesEditor
                notePath={tab.path}
                frontmatter={parsed.frontmatter}
                onSetProperty={handleSetProperty}
                onRemoveProperty={handleRemoveProperty}
              />
            )}

            {/* Main Editor or Reading View */}
            {tab.viewMode === 'read' ? (
              <div className="pb-20">
                <MarkdownView
                  path={tab.path}
                  markdown={draft}
                  onToggleCheckbox={async (lineNumber) => {
                    const updated = await toggleCheckbox(tab.path, lineNumber);
                    if (updated) {
                      setNote(updated);
                      loadedContentRef.current = updated.content;
                      setDraft(updated.content);
                    }
                  }}
                />
              </div>
            ) : (
              <ObsidianEditor
                ref={editorRef}
                value={tab.viewMode === 'live' && !isBaseFile ? parsed.body : draft}
                livePreview={tab.viewMode === 'live' && !isBaseFile}
                keyboardOpen={keyboardOpen}
                contextNote={contextNote}
                onChange={
                  tab.viewMode === 'live' && !isBaseFile
                    ? handleBodyChange
                    : handleFullSourceChange
                }
                onSave={handleSaveNow}
                onWikilinkClick={handleWikilinkClick}
                onFocusChange={handleEditorFocus}
                treeEntries={treeEntries}
              />
            )}
          </>
        )}
        </div>
      </div>

      {/* Fixed Bottom Formatting Dock — OUTSIDE the scroll container so it NEVER jumps or hides the caret */}
      {showDockedEditorBar && (
        <div
          onTouchStart={(e) => e.stopPropagation()}
          className="flex h-12 shrink-0 items-center justify-between gap-1 border-t border-[var(--border)] bg-[var(--surface)] px-2 pb-[env(safe-area-inset-bottom)]"
        >
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto overscroll-x-contain">
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.insertText('- [ ] '))}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="체크박스 (- [ ])"
              aria-label="체크박스"
            >
              <CheckSquare className="h-4 w-4" />
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.insertText('[['))}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="위키링크 ([[)"
              aria-label="위키링크"
            >
              <Link2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.insertText('**', '**'))}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="굵게 (**)"
              aria-label="굵게"
            >
              <Bold className="h-4 w-4" />
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.insertText('## '))}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="제목 (##)"
              aria-label="제목"
            >
              <Hash className="h-4 w-4" />
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.insertText('> '))}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="인용 (>)"
              aria-label="인용"
            >
              <Quote className="h-4 w-4" />
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() =>
                editorRef.current?.insertText(`- ${formatTimeHHMM(new Date(), config.timezone)} `),
              )}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 font-mono text-[11px] font-medium text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="현재 시각 스탬프"
            >
              <Clock className="h-3.5 w-3.5" />
              HH:mm
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.undo())}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="실행 취소"
              aria-label="실행 취소"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              {...keepFocusAndRun(() => editorRef.current?.redo())}
              className="shrink-0 rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="다시 실행"
              aria-label="다시 실행"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1 pl-1">
            <button
              type="button"
              {...keepFocusAndRun(() => {
                void handleSaveNow();
              })}
              disabled={!dirty}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                dirty
                  ? 'bg-[var(--accent)] text-white active:scale-95'
                  : 'bg-[var(--surface-subtle)] text-[var(--muted)] opacity-60'
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              저장
            </button>
            <button
              type="button"
              onClick={() => editorRef.current?.blur()}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
              aria-label="키보드 닫기"
              title="키보드 닫기"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
