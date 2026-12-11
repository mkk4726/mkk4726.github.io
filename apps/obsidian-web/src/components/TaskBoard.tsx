import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Circle, Clock, PlayCircle, RefreshCw } from 'lucide-react';
import type { TaskNoteItem } from '../types';

interface TaskBoardProps {
  tasks: TaskNoteItem[];
  loading: boolean;
  onUpdateStatus: (taskPath: string, nextStatus: string) => Promise<void>;
  onOpenTask: (taskPath: string) => void;
}

const NEXT_STATUS: Record<string, 'Not Started' | 'In Progress' | 'Done'> = {
  'Not Started': 'In Progress',
  'In Progress': 'Done',
  Done: 'Not Started',
};

export const TaskBoard: React.FC<TaskBoardProps> = ({
  tasks,
  loading,
  onUpdateStatus,
  onOpenTask,
}) => {
  const [open, setOpen] = useState(true);
  const [updatingPath, setUpdatingPath] = useState<string | null>(null);

  const doneCount = tasks.filter((t) => t.status === 'Done').length;
  const inProgressCount = tasks.filter((t) => t.status === 'In Progress').length;

  const handleCycle = async (task: TaskNoteItem) => {
    const next = NEXT_STATUS[task.status] ?? 'In Progress';
    setUpdatingPath(task.path);
    try {
      await onUpdateStatus(task.path, next);
    } finally {
      setUpdatingPath(null);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/70">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <div className="flex items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--muted)]" />
          )}
          <span className="text-xs font-semibold text-[var(--muted)]">
            날짜별 할 일.base
          </span>
          {!loading && tasks.length > 0 && (
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--ink)]">
              {doneCount}/{tasks.length} 완료
              {inProgressCount > 0 ? ` · 진행 ${inProgressCount}` : ''}
            </span>
          )}
        </div>
        <span className="text-[11px] text-[var(--muted)]">아이콘 탭으로 상태 전환</span>
      </button>

      {open && (
        <div className="border-t border-[var(--border)] p-3">
          {loading ? (
            <div className="flex items-center gap-2 py-3 text-xs text-[var(--muted)]">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              할 일 노트 불러오는 중...
            </div>
          ) : tasks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-center text-xs text-[var(--muted)]">
              이 날짜로 연결된 할 일 노트가 없습니다.
            </div>
          ) : (
            <div className="space-y-1.5">
              {tasks.map((task) => {
                const isDone = task.status === 'Done';
                const isProg = task.status === 'In Progress';
                return (
                  <div
                    key={task.path}
                    className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 transition-colors hover:border-[var(--accent)]/40"
                  >
                    <button
                      type="button"
                      disabled={updatingPath === task.path}
                      onClick={() => void handleCycle(task)}
                      aria-label={`${task.title} 상태 변경`}
                      title={`현재: ${task.status} (탭해서 변경)`}
                      className="mt-0.5 shrink-0 rounded-full p-0.5 transition-transform active:scale-90"
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                      ) : isProg ? (
                        <PlayCircle className="h-4 w-4 text-[var(--accent)]" />
                      ) : (
                        <Circle className="h-4 w-4 text-[var(--muted)]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenTask(task.path)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div
                        className={`text-xs font-medium leading-snug sm:text-sm ${
                          isDone ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                        }`}
                      >
                        {task.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono font-medium ${
                            task.priority === '0'
                              ? 'bg-red-500/12 text-red-600 dark:text-red-400'
                              : task.priority === '1'
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                                : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                          }`}
                        >
                          P{task.priority || '2'}
                        </span>
                        {task.allocatedMinutes ? (
                          <span className="inline-flex items-center gap-0.5 font-mono">
                            <Clock className="h-3 w-3" />
                            {task.allocatedMinutes}분
                          </span>
                        ) : null}
                        {task.goals.slice(0, 1).map((g) => (
                          <span
                            key={g}
                            className="max-w-[150px] truncate rounded bg-[var(--surface-subtle)] px-1.5 py-0.5"
                          >
                            {g}
                          </span>
                        ))}
                        {task.northStars.slice(0, 1).map((ns) => (
                          <span
                            key={ns}
                            className="max-w-[140px] truncate rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[var(--accent)]"
                          >
                            {ns}
                          </span>
                        ))}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
