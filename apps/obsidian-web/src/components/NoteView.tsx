import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CloudUpload,
  Edit3,
  Eye,
  Loader2,
  Pin,
  RefreshCw,
} from 'lucide-react';
import type { CachedNote } from '../types';
import { useVault } from '../hooks/useVault';
import { MarkdownView } from './MarkdownView';
import { CodeMirrorEditor } from './CodeMirrorEditor';

interface NoteViewProps {
  path: string;
  showBack?: boolean;
  onBack?: () => void;
  sectionPills?: Array<{ label: string; targetId: string }>;
  emptyAction?: {
    title: string;
    description: string;
    buttonLabel: string;
    onCreate: () => Promise<void>;
  };
}

export const NoteView: React.FC<NoteViewProps> = ({
  path,
  showBack = false,
  onBack,
  sectionPills,
  emptyAction,
}) => {
  const {
    getNote,
    saveNote,
    toggleCheckbox,
    pinnedPaths,
    togglePin,
    pendingOps,
    setActiveConflict,
    treeEntries,
    noteRevision,
    isConnected,
    isOnline,
  } = useVault();

  const [note, setNote] = useState<CachedNote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [creating, setCreating] = useState(false);

  const autosaveTimerRef = useRef<number | null>(null);

  const pendingForPath = pendingOps.find((op) => op.path === path);
  const isPinned = pinnedPaths.includes(path);
  const title = path.split('/').pop()?.replace(/\.md$/i, '') ?? path;
  const folderLabel = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

  useEffect(() => {
    setMode('read');
    setDirty(false);
  }, [path]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getNote(path)
      .then((loaded) => {
        if (!active) return;
        setNote(loaded);
        if (!dirty) {
          setDraft(loaded?.content ?? '');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '노트를 불러오지 못했습니다.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, getNote, noteRevision]);

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  const commitDraft = async (contentToSave: string) => {
    if (!note || contentToSave === note.content) {
      setDirty(false);
      return;
    }
    const saved = await saveNote(path, contentToSave);
    setNote(saved);
    setDirty(false);
  };

  const handleDraftChange = (next: string) => {
    setDraft(next);
    setDirty(true);
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      void commitDraft(next);
    }, 2200);
  };

  const handleManualSave = async () => {
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    await commitDraft(draft);
  };

  const handleSwitchMode = async () => {
    if (mode === 'edit') {
      if (dirty) await handleManualSave();
      setMode('read');
    } else {
      setDraft(note?.content ?? '');
      setDirty(false);
      setMode('edit');
    }
  };

  const handleRefreshRemote = async () => {
    if (!isConnected || !isOnline) return;
    setLoading(true);
    try {
      const fresh = await getNote(path, true);
      setNote(fresh);
      setDraft(fresh?.content ?? '');
      setDirty(false);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleCheckbox = async (lineNumber: number) => {
    const updated = await toggleCheckbox(path, lineNumber);
    if (updated) {
      setNote(updated);
      setDraft(updated.content);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-3">
      {/* Note Header Bar */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {showBack && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              aria-label="뒤로"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0">
            {folderLabel && (
              <div className="truncate font-mono text-[11px] text-[var(--muted)]">{folderLabel}</div>
            )}
            <h1 className="break-words text-xl font-bold tracking-tight text-[var(--ink)]">
              {title}
            </h1>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void togglePin(path)}
            title={isPinned ? '고정 해제' : '즐겨찾기 고정'}
            className={`rounded-lg border p-2 transition-colors ${
              isPinned
                ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Pin className="h-4 w-4" />
          </button>

          {isConnected && isOnline && !pendingForPath && (
            <button
              type="button"
              onClick={() => void handleRefreshRemote()}
              title="GitHub 최신본 다시 불러오기"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--muted)] hover:text-[var(--ink)]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}

          {note && (
            <button
              type="button"
              onClick={() => void handleSwitchMode()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                mode === 'edit'
                  ? 'bg-[var(--ink)] text-[var(--surface)]'
                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)]'
              }`}
            >
              {mode === 'edit' ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  읽기
                </>
              ) : (
                <>
                  <Edit3 className="h-3.5 w-3.5" />
                  편집
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Pending / Conflict Banner */}
      {pendingForPath && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            pendingForPath.status === 'conflict'
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              : 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]'
          }`}
        >
          <span className="flex items-center gap-1.5 font-medium">
            {pendingForPath.status === 'conflict' ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                원격 파일과 충돌이 발생했습니다.
              </>
            ) : (
              <>
                <CloudUpload className="h-3.5 w-3.5 shrink-0" />
                {pendingForPath.status === 'syncing'
                  ? 'GitHub에 커밋 중...'
                  : '로컬 저장됨 · 온라인 시 자동 커밋 대기'}
              </>
            )}
          </span>
          {pendingForPath.status === 'conflict' && (
            <button
              type="button"
              onClick={() => setActiveConflict(pendingForPath)}
              className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              충돌 해결
            </button>
          )}
        </div>
      )}

      {/* Optional Section Jump Pills (used on Today tab) */}
      {note && mode === 'read' && sectionPills && sectionPills.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {sectionPills.map((pill) => (
            <button
              key={pill.targetId}
              type="button"
              onClick={() => scrollToSection(pill.targetId)}
              className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content */}
      {loading && !note ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-16 text-sm text-[var(--muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          노트 불러오는 중...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/8 p-5 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : !note ? (
        emptyAction ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-5 py-12 text-center">
            <h2 className="text-base font-semibold text-[var(--ink)]">{emptyAction.title}</h2>
            <p className="mt-1.5 text-sm text-[var(--muted)]">{emptyAction.description}</p>
            <button
              type="button"
              disabled={creating}
              onClick={async () => {
                setCreating(true);
                try {
                  await emptyAction.onCreate();
                } finally {
                  setCreating(false);
                }
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {emptyAction.buttonLabel}
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
            노트를 찾을 수 없습니다: <span className="font-mono">{path}</span>
          </div>
        )
      ) : mode === 'edit' ? (
        <CodeMirrorEditor
          value={draft}
          onChange={handleDraftChange}
          onSave={() => void handleManualSave()}
          dirty={dirty}
          treeEntries={treeEntries}
        />
      ) : (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
          <MarkdownView
            path={path}
            markdown={note.content}
            onToggleCheckbox={(line) => void handleToggleCheckbox(line)}
          />
        </div>
      )}
    </div>
  );
};
