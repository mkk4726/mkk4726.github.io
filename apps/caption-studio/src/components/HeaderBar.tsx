import { Captions, Cpu, FileUp, FolderOpen, Sparkles, ShieldCheck } from 'lucide-react';
import type { ComputeDevice } from '../types';

interface HeaderBarProps {
  device: ComputeDevice | null;
  hasMedia: boolean;
  onPickMedia: () => void;
  onImportSubtitle: () => void;
  onLoadDemo: () => void;
}

export function HeaderBar({
  device,
  hasMedia,
  onPickMedia,
  onImportSubtitle,
  onLoadDemo,
}: HeaderBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500/20 to-cyan-400/10 border border-sky-400/30 text-sky-400">
            <Captions className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-base font-bold tracking-tight text-[var(--ink)] sm:text-lg">
                Caption Cut
              </h1>
              <span className="hidden rounded-md bg-cyan-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-cyan-300 border border-cyan-500/25 sm:inline-block">
                CapCut 자막 추출기
              </span>
            </div>
            <p className="hidden text-xs text-[var(--muted)] sm:block">
              영상에서 무료로 AI 자막(.SRT) 추출 · 편집 후 캡컷에 바로 넣기
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="hidden items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--muted)] md:flex"
            title="영상과 음성은 서버로 전송되지 않고 브라우저 내에서만 처리됩니다"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>100% 로컬 처리</span>
            {device && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <Cpu className="h-3.5 w-3.5 text-sky-400" />
                <span className="font-mono text-[11px] uppercase text-sky-300">{device}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onImportSubtitle}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)] cursor-pointer"
          >
            <FileUp className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span className="hidden sm:inline">SRT 불러오기</span>
            <span className="sm:hidden">SRT</span>
          </button>

          {hasMedia ? (
            <button
              type="button"
              onClick={onPickMedia}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>다른 영상</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>데모 체험</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
