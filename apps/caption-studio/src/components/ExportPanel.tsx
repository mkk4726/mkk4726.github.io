import { useState } from 'react';
import { Check, ClipboardCopy, Download, Scissors } from 'lucide-react';
import type { SubtitleCue } from '../types';
import {
  downloadTextFile,
  exportToJson,
  exportToSrt,
  exportToTxt,
  exportToVtt,
  stripFileExtension,
  type TxtExportMode,
} from '../lib/subtitleFormats';

interface ExportPanelProps {
  cues: SubtitleCue[];
  sourceName: string;
}

type CopyKind = 'srt' | 'vtt' | 'txt' | 'json' | null;

export function ExportPanel({ cues, sourceName }: ExportPanelProps) {
  const [txtMode, setTxtMode] = useState<TxtExportMode>('lines');
  const [copied, setCopied] = useState<CopyKind>(null);
  const [showGuide, setShowGuide] = useState(true);
  const baseName = stripFileExtension(sourceName || 'captions');
  const ready = cues.some((cue) => cue.text.trim().length > 0);

  const copy = async (kind: Exclude<CopyKind, null>, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[var(--ink)]">캡컷으로 내보내기</h2>
          <p className="text-[11px] text-[var(--muted)]">SRT가 캡컷 로컬 자막 가져오기 형식입니다</p>
        </div>
        <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-bold text-cyan-200">
          {cues.filter((cue) => cue.text.trim()).length}큐
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!ready}
          onClick={() =>
            downloadTextFile(`${baseName}.srt`, exportToSrt(cues), 'application/x-subrip;charset=utf-8', true)
          }
          className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 px-3 py-2.5 text-sm font-extrabold text-slate-950 transition hover:brightness-110 disabled:opacity-40 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          캡컷용 SRT 다운로드
        </button>

        <ExportButton
          label="VTT"
          disabled={!ready}
          onDownload={() => downloadTextFile(`${baseName}.vtt`, exportToVtt(cues), 'text/vtt;charset=utf-8')}
          copied={copied === 'vtt'}
          onCopy={() => copy('vtt', exportToVtt(cues))}
        />
        <ExportButton
          label="JSON"
          disabled={!ready}
          onDownload={() =>
            downloadTextFile(`${baseName}.json`, exportToJson(cues), 'application/json;charset=utf-8')
          }
          copied={copied === 'json'}
          onCopy={() => copy('json', exportToJson(cues))}
        />
      </div>

      <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/50 p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[var(--muted)]">캡션용 텍스트</span>
          <select
            aria-label="텍스트 형식"
            value={txtMode}
            onChange={(e) => setTxtMode(e.target.value as TxtExportMode)}
            className="h-7 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] text-[var(--ink)] outline-none cursor-pointer"
          >
            <option value="lines">한 줄에 한 자막</option>
            <option value="paragraph">이어 붙인 문단</option>
            <option value="timestamped">시간 포함</option>
          </select>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={!ready}
            onClick={() =>
              downloadTextFile(`${baseName}.txt`, exportToTxt(cues, txtMode), 'text/plain;charset=utf-8', true)
            }
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1.5 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            TXT 저장
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => copy('txt', exportToTxt(cues, txtMode))}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1.5 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-40 cursor-pointer"
          >
            {copied === 'txt' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
            {copied === 'txt' ? '복사됨' : '복사'}
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowGuide((open) => !open)}
        className="mt-3 flex w-full items-center gap-1.5 text-left text-[11px] font-semibold text-cyan-300 cursor-pointer"
      >
        <Scissors className="h-3.5 w-3.5" />
        {showGuide ? '캡컷에 넣는 방법 접기' : '캡컷에 넣는 방법 보기'}
      </button>
      {showGuide && (
        <ol className="mt-2 space-y-1.5 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
          <li>위에서 SRT를 받습니다. 파일 이름은 영상과 달라도 됩니다.</li>
          <li>캡컷 데스크톱에서 영상을 타임라인에 올립니다.</li>
          <li>텍스트 → 자막 → 로컬 자막, 또는 타임라인 우클릭 → 자막 가져오기를 엽니다.</li>
          <li>받은 .srt를 선택합니다. 글자 스타일은 캡컷에서 따로 입힙니다.</li>
        </ol>
      )}
    </section>
  );
}

function ExportButton({
  label,
  disabled,
  copied,
  onDownload,
  onCopy,
}: {
  label: string;
  disabled: boolean;
  copied: boolean;
  onDownload: () => void;
  onCopy: () => void;
}) {
  return (
    <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
      <button
        type="button"
        disabled={disabled}
        onClick={onDownload}
        className="inline-flex flex-1 items-center justify-center gap-1 bg-[var(--surface-elevated)] px-2 py-1.5 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-40 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5" />
        {label}
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={onCopy}
        title={`${label} 복사`}
        className="inline-flex w-8 items-center justify-center border-l border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] disabled:opacity-40 cursor-pointer"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
