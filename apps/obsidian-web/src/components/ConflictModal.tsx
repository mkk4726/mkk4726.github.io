import React from 'react';
import { AlertTriangle, Copy, DownloadCloud, UploadCloud, X } from 'lucide-react';
import { useVault } from '../hooks/useVault';

export const ConflictModal: React.FC = () => {
  const { activeConflict, setActiveConflict, resolveConflictOp, isSyncing } = useVault();

  if (!activeConflict) return null;

  const filename = activeConflict.path.split('/').pop() ?? activeConflict.path;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-semibold text-[var(--ink)]">동기화 충돌 해결 · {filename}</h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveConflict(null)}
            className="rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[var(--ink)]">
            같은 줄이 PC/원격과 웹에서 동시에 바뀌어 자동 병합을 멈췄습니다. 유실 없이 아래 3가지 중 하나를 선택하세요.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
              <div className="border-b border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--accent)]">
                내 웹 수정본
              </div>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
                {activeConflict.content}
              </pre>
            </div>

            <div className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
              <div className="border-b border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--success)]">
                GitHub 원격 최신본
              </div>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
                {activeConflict.conflictRemoteContent ?? ''}
              </pre>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3">
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void resolveConflictOp(activeConflict.path, 'save_copy')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)] hover:opacity-90"
          >
            <Copy className="h-3.5 w-3.5" />
            충돌 사본으로 따로 저장 (추천)
          </button>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void resolveConflictOp(activeConflict.path, 'use_remote')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            <DownloadCloud className="h-3.5 w-3.5" />
            원격 버전 받기
          </button>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void resolveConflictOp(activeConflict.path, 'keep_local')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white hover:opacity-95"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            내 버전으로 덮어쓰기
          </button>
        </div>
      </div>
    </div>
  );
};
