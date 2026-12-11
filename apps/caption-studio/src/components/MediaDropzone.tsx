import { useState, type DragEvent } from 'react';
import { Film, FileAudio, FileText, ShieldCheck, Sparkles, UploadCloud, Scissors } from 'lucide-react';

interface MediaDropzoneProps {
  onFileSelected: (file: File) => void;
  onPickMedia: () => void;
  onImportSubtitle: () => void;
  onLoadDemo: () => void;
}

export function MediaDropzone({
  onFileSelected,
  onPickMedia,
  onImportSubtitle,
  onLoadDemo,
}: MediaDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center justify-center px-4 py-10 sm:py-16">
      <div className="mb-8 text-center">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-300">
          <Scissors className="h-3.5 w-3.5" />
          <span>캡컷(CapCut) 유료 자동캡션 대안 · 무료 .SRT 추출</span>
        </div>
        <h2 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
          영상 올리면 자막(.SRT)을 바로 뽑아드려요
        </h2>
        <p className="mt-2.5 text-sm text-[var(--muted)] sm:text-base">
          Whisper AI가 브라우저 안에서 직접 음성을 인식합니다. 쇼츠·릴스 1줄 자막으로 자동 분할하고 캡컷에 바로 불러오세요.
        </p>
      </div>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={onPickMedia}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPickMedia();
          }
        }}
        className={`group relative flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition cursor-pointer sm:p-14 ${
          isDragging
            ? 'border-sky-400 bg-sky-500/10 scale-[1.01]'
            : 'border-[var(--border-strong)] bg-[var(--surface)]/80 hover:border-sky-400/70 hover:bg-[var(--surface-elevated)]'
        }`}
      >
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 border border-sky-400/30 text-sky-400 transition group-hover:scale-105">
          <UploadCloud className="h-7 w-7" />
        </div>
        <p className="text-base font-bold text-[var(--ink)] sm:text-lg">
          영상 또는 음성 파일을 드래그하거나 클릭해서 선택하세요
        </p>
        <p className="mt-1.5 text-xs text-[var(--muted)] sm:text-sm">
          MP4 · MOV · WebM · MKV · MP3 · WAV · M4A 지원
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg)]/80 border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            서버 전송 없음 (비공개)
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg)]/80 border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]">
            <Film className="h-3.5 w-3.5 text-sky-400" />
            캡컷 표준 SRT 내보내기
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg)]/80 border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]">
            <FileAudio className="h-3.5 w-3.5 text-cyan-400" />
            한국어 · 영어 · 일본어 · 중국어
          </span>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onLoadDemo}
          className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-2.5 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-500/20 cursor-pointer"
        >
          <Sparkles className="h-4 w-4" />
          데모 자막으로 편집·내보내기 먼저 체험하기
        </button>
        <button
          type="button"
          onClick={onImportSubtitle}
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--surface-elevated)] cursor-pointer"
        >
          <FileText className="h-4 w-4 text-[var(--muted)]" />
          기존 SRT / VTT 파일만 열기
        </button>
      </div>
    </div>
  );
}
