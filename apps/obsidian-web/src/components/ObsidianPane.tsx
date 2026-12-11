import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Code2,
  Columns2,
  FilePlus2,
  Loader2,
  PencilLine,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import type { CachedNote, TaskNoteItem, WorkspaceTab } from '../types';
import { useVault } from '../hooks/useVault';
import {
  parseFrontmatter,
  removeFrontmatterProperty,
  setFrontmatterProperty,
} from '../lib/frontmatter';
import { countWordsAndChars } from '../lib/obsidianMeta';
import { resolveVaultTarget } from '../lib/wikilink';
import { PropertiesEditor } from './PropertiesEditor';
import { ObsidianEditor, type ObsidianEditorHandle } from './ObsidianEditor';
import { MarkdownView } from './MarkdownView';
import { TaskBoard } from './TaskBoard';
import { QuickLogBar } from './QuickLogBar';

interface ObsidianPaneProps {
  tab: WorkspaceTab;
  isPrimary: boolean;
  canSplit?: boolean;
  onCloseSplit?: () => void;
  onFocusPane?: () => void;
}

export const ObsidianPane: React.FC<ObsidianPaneProps> = ({
  tab,
  isPrimary,
  canSplit = false,
  onCloseSplit,
  onFocusPane,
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
    quickLogToday,
    toggleCheckbox,
    getTasksForDate,
    updateTaskStatus,
    togglePin,
    openTab,
    openVoucher,
    splitActiveTab,
    setTabViewMode,
    tabGoBack,
    tabGoForward,
    setActiveConflict,
    setActiveNoteSnapshot,
    setActiveStats,
    scrollToLineRequest,
    insertTextRequest,
    pushToast,
  } = useVault();

  const [note, setNote] = useState<CachedNote | null>(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tasks, setTasks] = useState<TaskNoteItem[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);

  const editorRef = useRef<ObsidianEditorHandle | null>(null);
  const draftRef = useRef(draft);
  const loadedContentRef = useRef('');
  const loadedPathRef = useRef(tab.path);
  const autoSaveTimerRef = useRef<number | null>(null);

  draftRef.current = draft;

  const dirty = note !== null && draft !== loadedContentRef.current;

  const parsed = useMemo(() => parseFrontmatter(draft), [draft]);
  const hasTaskEmbed = useMemo(() => draft.includes('날짜별 할 일.base'), [draft]);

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
    loadedPathRef.current = tab.path;
  }, [tab.path, flushDirtyIfNeeded]);

  // Load note whenever path or remote revision changes
  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      const loaded = await getNote(tab.path);
      if (!active) return;
      setNote(loaded);
      const nextContent = loaded?.content ?? '';
      // Avoid clobbering active unsaved typing if same path and user has local edits
      if (loadedPathRef.current === tab.path && draftRef.current !== loadedContentRef.current) {
        setLoading(false);
        return;
      }
      loadedContentRef.current = nextContent;
      setDraft(nextContent);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [tab.path, noteRevision, getNote]);

  // Load tasks when viewing a daily note that embeds 날짜별 할 일.base
  useEffect(() => {
    if (!dailyDateISO || !hasTaskEmbed) {
      setTasks([]);
      return;
    }
    let active = true;
    setLoadingTasks(true);
    getTasksForDate(dailyDateISO)
      .then((list) => {
        if (active) setTasks(list);
      })
      .finally(() => {
        if (active) setLoadingTasks(false);
      });
    return () => {
      active = false;
    };
  }, [dailyDateISO, hasTaskEmbed, noteRevision, getTasksForDate]);

  // Publish live snapshot & stats for Right Sidebar & Status Bar when this is the primary pane
  useEffect(() => {
    if (!isPrimary) return;
    setActiveNoteSnapshot(tab.path, draft);
    const { words, chars } = countWordsAndChars(draft);
    setActiveStats({ words, chars });
  }, [isPrimary, tab.path, draft, setActiveNoteSnapshot, setActiveStats]);

  // Debounced auto-save (Obsidian-style: never lose edits!)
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

  // Handle Outline jump requests
  useEffect(() => {
    if (!scrollToLineRequest || scrollToLineRequest.tabId !== tab.id) return;
    if (tab.viewMode === 'read') {
      const container = document.getElementById(`pane-scroll-${tab.id}`);
      const headings = container?.querySelectorAll('h1, h2, h3, h4, h5, h6');
      if (headings && headings.length > 0) {
        // Approximate match by finding matching heading text at that line
        const lines = draft.split(/\r?\n/);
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
      // In Live Preview mode, body starts after rawFrontmatter lines
      const fmLines =
        tab.viewMode === 'live' && parsed.rawFrontmatter
          ? parsed.rawFrontmatter.split(/\r?\n/).length - 1
          : 0;
      const editorLine = Math.max(1, scrollToLineRequest.line - fmLines);
      editorRef.current?.scrollToLine(editorLine);
    }
  }, [scrollToLineRequest, tab.id, tab.viewMode, draft, parsed.rawFrontmatter]);

  // Handle Template / Text insertion requests
  useEffect(() => {
    if (!insertTextRequest || insertTextRequest.tabId !== tab.id) return;
    if (tab.viewMode === 'read') {
      const appended = `${draft.replace(/\s*$/, '')}\n\n${insertTextRequest.text}\n`;
      setDraft(appended);
      scheduleAutoSave(appended);
      setTabViewMode(tab.id, 'live');
    } else {
      editorRef.current?.insertText(insertTextRequest.text);
    }
  }, [insertTextRequest, tab.id]);

  const handleSaveNow = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    if (!note && !draft.trim()) return;
    loadedContentRef.current = draft;
    const saved = await saveNote(tab.path, draft);
    setNote(saved);
    pushToast('저장했습니다.', 'success');
  }, [draft, note, pushToast, saveNote, tab.path]);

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
      const saved = await saveNote(tab.path, updated, `web: update property ${key}`);
      setNote(saved);
    },
    [draft, saveNote, tab.path],
  );

  const handleRemoveProperty = useCallback(
    async (key: string) => {
      const updated = removeFrontmatterProperty(draft, key);
      setDraft(updated);
      loadedContentRef.current = updated;
      const saved = await saveNote(tab.path, updated, `web: remove property ${key}`);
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
      if (resolved.ext === 'md') {
        openTab(resolved.path, { newTab });
      } else if (resolved.ext === 'base') {
        pushToast(`.base 뷰 (${resolved.basename})는 현재 노트 안에서 인라인 보드로 표시됩니다.`, 'info');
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
    const created = await saveNote(tab.path, initial, `web: create ${title}.md`);
    setNote(created);
    loadedContentRef.current = created.content;
    setDraft(created.content);
  };

  const isPinned = pinnedPaths.includes(tab.path);
  const pendingOp = pendingOps.find((op) => op.path === tab.path);
  const pathParts = tab.path.split('/');
  const fileName = pathParts[pathParts.length - 1] ?? tab.path;
  const title = fileName.replace(/\.md$/i, '');
  const folderTrail = pathParts.slice(0, -1).join(' / ');

  const canGoBack = tab.historyIndex > 0;
  const canGoForward = tab.historyIndex < tab.history.length - 1;

  return (
    <div
      onMouseDown={onFocusPane}
      className="flex min-w-0 flex-1 flex-col bg-[var(--bg)]"
    >
      {/* Obsidian Pane Header (Desktop) */}
      <div className="hidden h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)]/70 px-2.5 md:flex">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={() => tabGoBack(tab.id)}
            className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] disabled:opacity-30"
            title="뒤로"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canGoForward}
            onClick={() => tabGoForward(tab.id)}
            className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] disabled:opacity-30"
            title="앞으로"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <div className="ml-1 flex min-w-0 items-center gap-1 text-xs">
            {folderTrail && (
              <span className="truncate text-[var(--muted)]">{folderTrail} /</span>
            )}
            <span className="truncate font-semibold text-[var(--ink)]">{title}</span>
            {dirty && (
              <span
                className="ml-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                title="저장되지 않은 변경"
              />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {/* View Mode Switcher: Live Preview / Reading / Source */}
          <div className="mr-1 flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setTabViewMode(tab.id, 'live')}
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                tab.viewMode === 'live'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
              title="Live Preview (바로 편집)"
            >
              <span className="inline-flex items-center gap-1">
                <PencilLine className="h-3 w-3" />
                Live
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTabViewMode(tab.id, 'read')}
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                tab.viewMode === 'read'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
              title="Reading View (읽기 전용)"
            >
              <span className="inline-flex items-center gap-1">
                <BookOpen className="h-3 w-3" />
                Read
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTabViewMode(tab.id, 'source')}
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                tab.viewMode === 'source'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
              title="Source Mode (원문 YAML + Markdown)"
            >
              <Code2 className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void togglePin(tab.path)}
            className={`rounded p-1 transition-colors ${
              isPinned
                ? 'text-amber-500'
                : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
            }`}
            title={isPinned ? '북마크 해제' : '북마크 추가'}
          >
            <Star className={`h-3.5 w-3.5 ${isPinned ? 'fill-amber-500' : ''}`} />
          </button>

          {isConnected && isOnline && (
            <button
              type="button"
              onClick={handleRefreshRemote}
              disabled={refreshing}
              className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="원격에서 새로고침"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}

          {canSplit && (
            <button
              type="button"
              onClick={splitActiveTab}
              className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="오른쪽으로 분할"
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}

          {onCloseSplit && (
            <button
              type="button"
              onClick={onCloseSplit}
              className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="분할 닫기"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Note Canvas */}
      <div id={`pane-scroll-${tab.id}`} className="flex-1 overflow-y-auto px-4 py-4 md:px-10 md:py-6">
        <div className="mx-auto w-full max-w-[760px]">
          {/* Mobile breadcrumb */}
          {folderTrail && (
            <div className="mb-1 truncate text-[11px] text-[var(--muted)] md:hidden">
              {folderTrail}
            </div>
          )}

          {/* Inline Obsidian Note Title */}
          <h1 className="mb-3 text-2xl font-bold tracking-tight text-[var(--ink)] md:text-[28px]">
            {title}
          </h1>

          {/* Sync / Conflict Notice */}
          {pendingOp && (
            <div
              className={`mb-3 flex items-center justify-between rounded-xl px-3 py-2 text-xs ${
                pendingOp.status === 'conflict'
                  ? 'border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                  : 'border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--muted)]'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {pendingOp.status === 'conflict' && <AlertTriangle className="h-3.5 w-3.5" />}
                {pendingOp.status === 'conflict'
                  ? '원격 파일과 충돌이 감지되었습니다.'
                  : pendingOp.status === 'syncing'
                    ? 'GitHub에 커밋 중...'
                    : '동기화 대기 중 (로컬에 안전하게 저장됨)'}
              </span>
              {pendingOp.status === 'conflict' && (
                <button
                  type="button"
                  onClick={() => setActiveConflict(pendingOp)}
                  className="rounded-md bg-amber-500 px-2 py-0.5 font-semibold text-white"
                >
                  충돌 해결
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
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <p className="text-sm font-semibold text-[var(--ink)]">
                아직 생성되지 않은 노트입니다
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]">{tab.path}</p>
              <div className="mt-4 flex justify-center gap-2">
                {dailyDateISO ? (
                  <button
                    type="button"
                    onClick={handleCreateDaily}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    하루기록 {dailyDateISO} 템플릿으로 만들기
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCreateEmptyNote}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    새 노트 만들기
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Properties GUI Panel (Live Preview & Reading View) */}
              {tab.viewMode !== 'source' && (
                <PropertiesEditor
                  notePath={tab.path}
                  frontmatter={parsed.frontmatter}
                  onSetProperty={handleSetProperty}
                  onRemoveProperty={handleRemoveProperty}
                />
              )}

              {/* Inline Interactive Task Board when note embeds 날짜별 할 일.base */}
              {dailyDateISO && hasTaskEmbed && tab.viewMode !== 'source' && (
                <div className="mb-4">
                  <TaskBoard
                    tasks={tasks}
                    loading={loadingTasks}
                    onUpdateStatus={async (taskPath, nextStatus) => {
                      await updateTaskStatus(taskPath, nextStatus);
                      const fresh = await getTasksForDate(dailyDateISO);
                      setTasks(fresh);
                    }}
                    onOpenTask={(taskPath) => openTab(taskPath)}
                  />
                </div>
              )}

              {/* Main Editor or Reading View */}
              {tab.viewMode === 'read' ? (
                <div className="pb-16">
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
                  value={tab.viewMode === 'live' ? parsed.body : draft}
                  livePreview={tab.viewMode === 'live'}
                  onChange={tab.viewMode === 'live' ? handleBodyChange : handleFullSourceChange}
                  onSave={handleSaveNow}
                  onWikilinkClick={handleWikilinkClick}
                  onCursorChange={isPrimary ? (pos) => setActiveStats(pos) : undefined}
                  dirty={dirty}
                  treeEntries={treeEntries}
                />
              )}

              {/* Optional 1-tap Quick Log bar on Daily Notes */}
              {dailyDateISO && tab.viewMode !== 'source' && (
                <div className="mt-4 pb-8">
                  <QuickLogBar
                    onSubmit={async (text, withTs) => {
                      if (dirty) {
                        await flushDirtyIfNeeded(tab.path, draft);
                      }
                      const saved = await quickLogToday(dailyDateISO, text, withTs);
                      setNote(saved);
                      loadedContentRef.current = saved.content;
                      setDraft(saved.content);
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
