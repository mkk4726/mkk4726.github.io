import React, { useState } from 'react';
import { CheckSquare, Clock, FilePlus2, Send, Sparkles, X } from 'lucide-react';
import { useVault } from '../hooks/useVault';
import { formatDateISO, getYearMonth } from '../lib/dates';

type CaptureMode = 'log' | 'task' | 'note';

interface QuickCaptureSheetProps {
  initialText?: string;
  onClose: () => void;
  onOpenTemplates: () => void;
}

export const QuickCaptureSheet: React.FC<QuickCaptureSheetProps> = ({
  initialText = '',
  onClose,
  onOpenTemplates,
}) => {
  const { config, quickLogToday, saveNote, openTab, updateConfig, pushToast } = useVault();

  const [mode, setMode] = useState<CaptureMode>('log');
  const [logText, setLogText] = useState(initialText);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState('1');
  const [taskMinutes, setTaskMinutes] = useState('30');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteFolder, setNoteFolder] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const todayISO = formatDateISO(new Date(), config.timezone);

  const handleQuickLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = logText.trim();
    if (!cleaned || submitting) return;
    setSubmitting(true);
    try {
      await quickLogToday(todayISO, cleaned, config.quickLogTimestamp);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = taskTitle.trim().replace(/[\\/]/g, '-');
    if (!cleaned || submitting) return;
    setSubmitting(true);
    try {
      const ym = getYearMonth(todayISO);
      const baseFolder = config.tasksFolder.replace(/\/+$/, '');
      const path = `${baseFolder}/${ym}/${cleaned}.md`;
      const minutesLine = taskMinutes.trim() ? `할당시간: ${Number(taskMinutes) || 30}\n` : '';
      const content = [
        '---',
        '유형: 할일',
        `날짜: ${todayISO}`,
        '상태: Not Started',
        `우선순위: "${taskPriority}"`,
        minutesLine.trimEnd(),
        '---',
        '',
        `# ${cleaned}`,
        '',
      ]
        .filter((l, i) => !(i === 5 && l === ''))
        .join('\n');

      await saveNote(path, content, `mobile: add task ${cleaned}`);
      pushToast(`오늘 할 일 추가됨: ${cleaned}`, 'success');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = noteTitle.trim().replace(/^\/+/, '');
    if (!cleaned || submitting) return;
    setSubmitting(true);
    try {
      const folder = noteFolder.trim().replace(/^\/+|\/+$/g, '');
      const withExt = cleaned.endsWith('.md') ? cleaned : `${cleaned}.md`;
      const fullPath = folder ? `${folder}/${withExt}` : withExt;
      const title = withExt.replace(/\.md$/i, '').split('/').pop() ?? cleaned;
      await saveNote(fullPath, `# ${title}\n\n`, `mobile: create ${title}.md`);
      openTab(fullPath, { newTab: true });
      pushToast(`새 노트 생성: ${title}`, 'success');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] rounded-t-3xl border-t border-[var(--border)] bg-[var(--surface)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)]" />

        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-1 rounded-xl bg-[var(--surface-subtle)] p-1">
            {(
              [
                { id: 'log', label: '잡다한 기록' },
                { id: 'task', label: '오늘 할 일' },
                { id: 'note', label: '새 노트' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === t.id
                    ? 'bg-[var(--bg)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--muted)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === 'log' && (
          <form onSubmit={(e) => void handleQuickLog(e)} className="space-y-3">
            <textarea
              autoFocus
              rows={3}
              value={logText}
              onChange={(e) => setLogText(e.target.value)}
              placeholder={`오늘(${todayISO}) 하루기록 '잡다한 기록들'에 바로 추가할 메모...`}
              className="w-full resize-none rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-base text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  void updateConfig({ quickLogTimestamp: !config.quickLogTimestamp })
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 font-mono text-xs font-medium ${
                  config.quickLogTimestamp
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {config.quickLogTimestamp ? '시각 자동 포함 ON' : '시각 미포함'}
              </button>

              <button
                type="submit"
                disabled={!logText.trim() || submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white active:scale-95 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                기록 추가
              </button>
            </div>
          </form>
        )}

        {mode === 'task' && (
          <form onSubmit={(e) => void handleCreateTask(e)} className="space-y-3">
            <input
              autoFocus
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="할 일 제목 (예: 히드로 익스프레스 탑승)"
              className="w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 text-base text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                우선순위
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value)}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                >
                  <option value="0">P0 (최우선)</option>
                  <option value="1">P1 (중요)</option>
                  <option value="2">P2 (보통)</option>
                  <option value="3">P3 (여유)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                예상 시간 (분)
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={taskMinutes}
                  onChange={(e) => setTaskMinutes(e.target.value)}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm text-[var(--ink)]"
                />
              </label>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="font-mono text-xs text-[var(--muted)]">날짜: {todayISO}</span>
              <button
                type="submit"
                disabled={!taskTitle.trim() || submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white active:scale-95 disabled:opacity-40"
              >
                <CheckSquare className="h-4 w-4" />
                할 일 생성
              </button>
            </div>
          </form>
        )}

        {mode === 'note' && (
          <form onSubmit={(e) => void handleCreateNote(e)} className="space-y-3">
            <input
              autoFocus
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="새 노트 제목"
              className="w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 text-base text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '루트', value: '' },
                { label: '영국여행', value: config.tripFolder },
                { label: '하루기록', value: config.dailyFolder },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setNoteFolder(preset.value)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    noteFolder === preset.value
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={noteFolder}
              onChange={(e) => setNoteFolder(e.target.value)}
              placeholder="저장 폴더 경로 (비우면 루트)"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTemplates();
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--ink)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                템플릿 삽입
              </button>
              <button
                type="submit"
                disabled={!noteTitle.trim() || submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white active:scale-95 disabled:opacity-40"
              >
                <FilePlus2 className="h-4 w-4" />
                노트 만들기
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
