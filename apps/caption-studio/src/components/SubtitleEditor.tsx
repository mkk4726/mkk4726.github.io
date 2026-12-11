import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Merge, Plus, Scissors, Search, Trash2 } from 'lucide-react';
import type { SubtitleCue } from '../types';
import { formatDisplayTime, parseTimestamp } from '../lib/subtitleFormats';

interface SubtitleEditorProps {
  cues: SubtitleCue[];
  activeCueId: string | null;
  onChangeCue: (id: string, patch: Partial<Pick<SubtitleCue, 'start' | 'end' | 'text'>>) => void;
  onDeleteCue: (id: string) => void;
  onSplitCue: (id: string) => void;
  onMergeWithNext: (id: string) => void;
  onAddCueAfter: (id: string | null) => void;
  onSeekToCue: (cue: SubtitleCue) => void;
  onFindReplace: (find: string, replace: string) => number;
}

export function SubtitleEditor({
  cues,
  activeCueId,
  onChangeCue,
  onDeleteCue,
  onSplitCue,
  onMergeWithNext,
  onAddCueAfter,
  onSeekToCue,
  onFindReplace,
}: SubtitleEditorProps) {
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [replaceNotice, setReplaceNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeCueId || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-cue-id="${activeCueId}"]`);
    if (el && 'scrollIntoView' in el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeCueId]);

  const runReplace = () => {
    if (!findText.trim()) return;
    const count = onFindReplace(findText, replaceText);
    setReplaceNotice(count > 0 ? `${count}곳을 바꿨습니다` : '일치하는 글자가 없습니다');
    window.setTimeout(() => setReplaceNotice(null), 2200);
  };

  return (
    <section className="flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
        <div>
          <h2 className="text-sm font-bold text-[var(--ink)]">자막 편집</h2>
          <p className="text-[11px] text-[var(--muted)]">
            {cues.length}개 큐 · 줄을 누르면 그 시점부터 재생됩니다
          </p>
        </div>
        <button
          type="button"
          onClick={() => onAddCueAfter(cues[cues.length - 1]?.id ?? null)}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] transition hover:border-sky-400/50 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 text-sky-400" />
          자막 추가
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--bg)]/40 px-3 py-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
        <input
          value={findText}
          onChange={(e) => setFindText(e.target.value)}
          placeholder="찾을 말"
          className="h-7 w-24 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)] outline-none focus:border-sky-400 sm:w-28 sm:flex-none"
        />
        <input
          value={replaceText}
          onChange={(e) => setReplaceText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') runReplace();
          }}
          placeholder="바꿀 말"
          className="h-7 w-24 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)] outline-none focus:border-sky-400 sm:w-28 sm:flex-none"
        />
        <button
          type="button"
          onClick={runReplace}
          disabled={!findText.trim() || cues.length === 0}
          className="h-7 rounded-md bg-sky-500/20 px-2.5 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/30 disabled:opacity-40 cursor-pointer"
        >
          모두 바꾸기
        </button>
        {replaceNotice && (
          <span className="text-[11px] font-medium text-cyan-300">{replaceNotice}</span>
        )}
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        {cues.length === 0 ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center px-6 text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">아직 자막이 없습니다</p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--muted)]">
              영상을 올린 뒤 AI 자막 추출을 누르거나, 가지고 있는 SRT 파일을 불러오세요.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {cues.map((cue, index) => (
              <CueRow
                key={cue.id}
                index={index}
                cue={cue}
                isActive={cue.id === activeCueId}
                isLast={index === cues.length - 1}
                onChangeCue={onChangeCue}
                onDeleteCue={onDeleteCue}
                onSplitCue={onSplitCue}
                onMergeWithNext={onMergeWithNext}
                onSeekToCue={onSeekToCue}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function CueRow({
  index,
  cue,
  isActive,
  isLast,
  onChangeCue,
  onDeleteCue,
  onSplitCue,
  onMergeWithNext,
  onSeekToCue,
}: {
  index: number;
  cue: SubtitleCue;
  isActive: boolean;
  isLast: boolean;
  onChangeCue: SubtitleEditorProps['onChangeCue'];
  onDeleteCue: (id: string) => void;
  onSplitCue: (id: string) => void;
  onMergeWithNext: (id: string) => void;
  onSeekToCue: (cue: SubtitleCue) => void;
}) {
  const [draftStart, setDraftStart] = useState(formatDisplayTime(cue.start));
  const [draftEnd, setDraftEnd] = useState(formatDisplayTime(cue.end));
  const [timeError, setTimeError] = useState<string | null>(null);

  useEffect(() => {
    setDraftStart(formatDisplayTime(cue.start));
    setDraftEnd(formatDisplayTime(cue.end));
  }, [cue.start, cue.end]);

  const commitTime = (which: 'start' | 'end', raw: string) => {
    const parsed = parseTimestamp(raw);
    if (parsed === null) {
      setTimeError('시간 형식을 확인해 주세요');
      if (which === 'start') setDraftStart(formatDisplayTime(cue.start));
      else setDraftEnd(formatDisplayTime(cue.end));
      return;
    }
    setTimeError(null);
    if (which === 'start') {
      const start = parsed;
      const end = Math.max(cue.end, start + 0.1);
      onChangeCue(cue.id, { start, end });
    } else {
      onChangeCue(cue.id, { end: Math.max(cue.start + 0.1, parsed) });
    }
  };

  return (
    <li
      data-cue-id={cue.id}
      className={`px-3 py-2.5 ${isActive ? 'bg-sky-500/10' : 'bg-transparent'}`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onSeekToCue(cue)}
          className={`mt-0.5 w-7 shrink-0 rounded-md py-1 text-center font-mono text-[11px] font-bold cursor-pointer ${
            isActive ? 'bg-sky-500 text-slate-950' : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
          }`}
          title="이 자막부터 재생"
        >
          {index + 1}
        </button>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <TimeField
              label="시작"
              value={draftStart}
              onChange={setDraftStart}
              onCommit={(value) => commitTime('start', value)}
            />
            <span className="text-[11px] text-[var(--muted)]">→</span>
            <TimeField
              label="끝"
              value={draftEnd}
              onChange={setDraftEnd}
              onCommit={(value) => commitTime('end', value)}
            />
            {timeError && <span className="text-[10px] text-rose-300">{timeError}</span>}
          </div>

          <textarea
            value={cue.text}
            rows={Math.min(4, Math.max(2, cue.text.split('\n').length))}
            onChange={(e) => onChangeCue(cue.id, { text: e.target.value })}
            className="w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-sm leading-snug text-[var(--ink)] outline-none focus:border-sky-400"
          />

          <div className="flex items-center gap-1">
            <IconAction title="둘로 나누기" onClick={() => onSplitCue(cue.id)}>
              <Scissors className="h-3.5 w-3.5" />
            </IconAction>
            <IconAction
              title="다음 자막과 합치기"
              disabled={isLast}
              onClick={() => onMergeWithNext(cue.id)}
            >
              <Merge className="h-3.5 w-3.5" />
            </IconAction>
            <IconAction title="이 자막 삭제" onClick={() => onDeleteCue(cue.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </IconAction>
          </div>
        </div>
      </div>
    </li>
  );
}

function TimeField({
  label,
  value,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
}) {
  return (
    <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5">
      <span className="text-[10px] font-semibold text-[var(--muted)]">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => onCommit(value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        className="w-[72px] bg-transparent font-mono text-[11px] text-[var(--ink)] outline-none"
        aria-label={label}
      />
    </label>
  );
}

function IconAction({
  title,
  disabled,
  onClick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted)] transition hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
    >
      {children}
    </button>
  );
}
