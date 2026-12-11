import { Loader2, Sparkles, Square, AlertCircle, CheckCircle2, Download } from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  WHISPER_MODELS,
  type ModelDownloadFile,
  type WhisperLanguage,
  type WhisperModelId,
  type WhisperTask,
  type WorkerStatus,
} from '../types';

interface ExtractionControlBarProps {
  model: WhisperModelId;
  language: WhisperLanguage;
  task: WhisperTask;
  status: WorkerStatus;
  statusMessage: string;
  downloadFiles: Record<string, ModelDownloadFile>;
  streamText: string;
  streamProgress: number | null;
  elapsedMs: number | null;
  errorMessage: string | null;
  canExtract: boolean;
  isDemoMedia: boolean;
  onModelChange: (model: WhisperModelId) => void;
  onLanguageChange: (language: WhisperLanguage) => void;
  onTaskChange: (task: WhisperTask) => void;
  onStartExtract: () => void;
  onCancelExtract: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ExtractionControlBar({
  model,
  language,
  task,
  status,
  statusMessage,
  downloadFiles,
  streamText,
  streamProgress,
  elapsedMs,
  errorMessage,
  canExtract,
  isDemoMedia,
  onModelChange,
  onLanguageChange,
  onTaskChange,
  onStartExtract,
  onCancelExtract,
}: ExtractionControlBarProps) {
  const isBusy = status === 'decoding' || status === 'loading-model' || status === 'transcribing';
  const activeModel = WHISPER_MODELS.find((m) => m.id === model) ?? WHISPER_MODELS[1];

  const activeDownloads = Object.values(downloadFiles).filter(
    (f) => f.status !== 'done' && f.progress < 100 && f.total > 0,
  );
  const overallDownloadPct = (() => {
    const entries = Object.values(downloadFiles).filter((f) => f.total > 0);
    if (entries.length === 0) return null;
    const loaded = entries.reduce((sum, f) => sum + f.loaded, 0);
    const total = entries.reduce((sum, f) => sum + f.total, 0);
    if (total <= 0) return null;
    return Math.min(100, Math.round((loaded / total) * 100));
  })();

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-end gap-3">
        {/* Model Selector */}
        <div className="flex-1 min-w-[175px]">
          <label className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[var(--muted)]">
            <span>AI 음성 인식 모델</span>
            <span className="font-mono text-[10px] text-sky-300">{activeModel.sizeLabel}</span>
          </label>
          <select
            value={model}
            disabled={isBusy}
            onChange={(e) => onModelChange(e.target.value as WhisperModelId)}
            className="h-9 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-xs font-medium text-[var(--ink)] outline-none focus:border-sky-400 disabled:opacity-60 cursor-pointer"
          >
            {WHISPER_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.sizeLabel}) — {m.qualityNote}
              </option>
            ))}
          </select>
        </div>

        {/* Language Selector */}
        <div className="w-[155px]">
          <label className="mb-1 block text-[11px] font-semibold text-[var(--muted)]">
            영상 언어
          </label>
          <select
            value={language}
            disabled={isBusy}
            onChange={(e) => onLanguageChange(e.target.value as WhisperLanguage)}
            className="h-9 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-xs font-medium text-[var(--ink)] outline-none focus:border-sky-400 disabled:opacity-60 cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Task Selector */}
        <div className="w-[130px]">
          <label className="mb-1 block text-[11px] font-semibold text-[var(--muted)]">
            추출 작업
          </label>
          <select
            value={task}
            disabled={isBusy}
            onChange={(e) => onTaskChange(e.target.value as WhisperTask)}
            className="h-9 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-xs font-medium text-[var(--ink)] outline-none focus:border-sky-400 disabled:opacity-60 cursor-pointer"
          >
            <option value="transcribe">원어 자막 추출</option>
            <option value="translate">영어로 번역 자막</option>
          </select>
        </div>

        {/* Action Button */}
        <div className="flex items-center">
          {isBusy ? (
            <button
              type="button"
              onClick={onCancelExtract}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              추출 중지
            </button>
          ) : (
            <button
              type="button"
              disabled={!canExtract}
              onClick={onStartExtract}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 px-4 text-xs font-extrabold text-slate-950 shadow-sm shadow-sky-500/20 transition hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {isDemoMedia ? '내 영상 올려서 AI 추출' : 'AI 자막 추출 시작'}
            </button>
          )}
        </div>
      </div>

      {/* Hint under controls */}
      {status === 'idle' && !errorMessage && (
        <p className="mt-2.5 text-[11px] text-[var(--muted)]">
          첫 실행 시 선택한 Whisper 모델({activeModel.sizeLabel})을 브라우저 캐시에 1회 다운로드하며, 다음부터는 오프라인에서도 즉시 실행됩니다.
        </p>
      )}

      {/* Progress & Live Stream Panel */}
      {isBusy && (
        <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>{statusMessage || '처리 중...'}</span>
            </div>
            {status === 'loading-model' && overallDownloadPct !== null && (
              <span className="font-mono text-xs font-bold text-sky-300">
                {overallDownloadPct}%
              </span>
            )}
            {status === 'transcribing' && streamProgress !== null && (
              <span className="font-mono text-xs font-bold text-cyan-300">
                ~{streamProgress}%
              </span>
            )}
          </div>

          {/* Model Download Progress Bar */}
          {status === 'loading-model' && overallDownloadPct !== null && (
            <div className="mt-2 space-y-1.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-200"
                  style={{ width: `${overallDownloadPct}%` }}
                />
              </div>
              {activeDownloads.slice(0, 2).map((f) => (
                <div
                  key={f.file}
                  className="flex items-center justify-between text-[11px] text-[var(--muted)] font-mono"
                >
                  <span className="flex items-center gap-1 truncate">
                    <Download className="h-3 w-3 shrink-0 text-sky-400" />
                    {f.file.split('/').pop()}
                  </span>
                  <span className="shrink-0">
                    {formatMb(f.loaded)} / {formatMb(f.total)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Live Streaming Text Preview */}
          {status === 'transcribing' && streamText && (
            <div className="mt-2.5 max-h-20 overflow-y-auto rounded-lg bg-[var(--bg)]/80 px-2.5 py-2 text-xs leading-relaxed text-[var(--ink)]/90 border border-[var(--border)]">
              <span className="mr-1.5 inline-block rounded bg-cyan-500/20 px-1 py-0.5 text-[10px] font-bold text-cyan-300">
                실시간 인식
              </span>
              {streamText.slice(-240)}
            </div>
          )}
        </div>
      )}

      {/* Done banner */}
      {status === 'done' && elapsedMs !== null && !errorMessage && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              자막 추출 완료 ({(elapsedMs / 1000).toFixed(1)}초 소요) — 오른쪽에서 캡컷 프리셋으로 줄바꿈을 다듬고 .SRT로 내보내세요!
            </span>
          </div>
        </div>
      )}

      {/* Error banner */}
      {errorMessage && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <p className="leading-relaxed">{errorMessage}</p>
        </div>
      )}
    </section>
  );
}
