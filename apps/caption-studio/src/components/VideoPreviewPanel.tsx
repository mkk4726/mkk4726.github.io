import { useMemo, useRef, type MouseEvent, type RefObject } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Eye,
  Film,
  Music,
} from 'lucide-react';
import type { MediaInfo, OverlayStyleId, SubtitleCue } from '../types';
import { formatDisplayTime } from '../lib/subtitleFormats';

interface VideoPreviewPanelProps {
  media: MediaInfo | null;
  mediaRef: RefObject<HTMLVideoElement | HTMLAudioElement | null>;
  isPlaying: boolean;
  currentTime: number;
  durationSec: number;
  playbackRate: number;
  isMuted: boolean;
  waveformPeaks: number[];
  cues: SubtitleCue[];
  activeCue: SubtitleCue | null;
  overlayStyle: OverlayStyleId;
  onOverlayStyleChange: (style: OverlayStyleId) => void;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onToggleMute: () => void;
  onTimeUpdate: (time: number) => void;
  onLoadedDuration: (duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
}

const OVERLAY_STYLES: Array<{ id: OverlayStyleId; label: string }> = [
  { id: 'capcut', label: '캡컷 볼드' },
  { id: 'youtube', label: '유튜브 박스' },
  { id: 'cinema', label: '시네마 옐로우' },
  { id: 'none', label: '숨김' },
];

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

function formatBytes(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function VideoPreviewPanel({
  media,
  mediaRef,
  isPlaying,
  currentTime,
  durationSec,
  playbackRate,
  isMuted,
  waveformPeaks,
  cues,
  activeCue,
  overlayStyle,
  onOverlayStyleChange,
  onTogglePlay,
  onSeek,
  onChangePlaybackRate,
  onToggleMute,
  onTimeUpdate,
  onLoadedDuration,
  onPlayStateChange,
}: VideoPreviewPanelProps) {
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const progressRatio = durationSec > 0 ? Math.min(1, Math.max(0, currentTime / durationSec)) : 0;

  const cueRanges = useMemo(() => {
    if (durationSec <= 0) return [];
    return cues.map((cue) => ({
      id: cue.id,
      leftPct: Math.min(100, Math.max(0, (cue.start / durationSec) * 100)),
      widthPct: Math.max(0.5, Math.min(100, ((cue.end - cue.start) / durationSec) * 100)),
      isActive: activeCue?.id === cue.id,
    }));
  }, [cues, durationSec, activeCue?.id]);

  const handleTimelineClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current || durationSec <= 0) return;
    const rect = timelineRef.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * durationSec);
  };

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      {/* Media Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {media?.isVideo ? (
            <Film className="h-4 w-4 shrink-0 text-sky-400" />
          ) : (
            <Music className="h-4 w-4 shrink-0 text-cyan-400" />
          )}
          <span className="truncate text-xs font-semibold text-[var(--ink)]">
            {media?.name ?? '미디어 없음 (자막 단독 편집)'}
          </span>
          {media?.isDemo && (
            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300 border border-cyan-500/30">
              데모 샘플
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--muted)] font-mono">
          {media?.width && media?.height && (
            <span>
              {media.width}×{media.height}
            </span>
          )}
          {media?.sizeBytes ? <span>{formatBytes(media.sizeBytes)}</span> : null}
          {durationSec > 0 && <span>{formatDisplayTime(durationSec)}</span>}
        </div>
      </div>

      {/* Video / Audio Stage with Live Caption Overlay */}
      <div className="relative flex aspect-video w-full items-center justify-center bg-black overflow-hidden">
        {media?.isVideo ? (
          <video
            ref={mediaRef as RefObject<HTMLVideoElement>}
            src={media.url}
            playsInline
            muted={isMuted}
            className="h-full w-full object-contain"
            onClick={onTogglePlay}
            onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              if (Number.isFinite(e.currentTarget.duration)) {
                onLoadedDuration(e.currentTarget.duration);
              }
            }}
            onPlay={() => onPlayStateChange(true)}
            onPause={() => onPlayStateChange(false)}
            onEnded={() => onPlayStateChange(false)}
          />
        ) : (
          <div
            onClick={media ? onTogglePlay : undefined}
            className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0e1525] via-[#0b101b] to-[#11192c] px-6 text-center cursor-pointer"
          >
            {media && (
              <audio
                ref={mediaRef as RefObject<HTMLAudioElement>}
                src={media.url}
                muted={isMuted}
                onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  if (Number.isFinite(e.currentTarget.duration)) {
                    onLoadedDuration(e.currentTarget.duration);
                  }
                }}
                onPlay={() => onPlayStateChange(true)}
                onPause={() => onPlayStateChange(false)}
                onEnded={() => onPlayStateChange(false)}
              />
            )}
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/30 bg-sky-500/10 text-sky-300">
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-0.5" />}
            </div>
            <p className="text-xs font-medium text-[var(--muted)]">
              {media?.isDemo
                ? '데모 오디오 · 재생하며 캡컷 자막 미리보기 확인'
                : media
                  ? '오디오 파일 재생 중 · 아래 파형에서 구간 이동 가능'
                  : 'SRT/VTT 자막 편집 모드'}
            </p>
          </div>
        )}

        {/* Live Synced Caption Overlay Preview */}
        {overlayStyle !== 'none' && activeCue && (
          <div className="pointer-events-none absolute inset-x-4 bottom-5 flex justify-center sm:bottom-7">
            <div
              className={
                overlayStyle === 'capcut'
                  ? 'caption-stroke-capcut max-w-[90%] whitespace-pre-line text-center text-lg font-extrabold leading-snug tracking-tight text-white sm:text-2xl'
                  : overlayStyle === 'cinema'
                    ? 'caption-stroke-cinema max-w-[90%] whitespace-pre-line text-center text-base font-bold leading-snug text-amber-300 sm:text-xl'
                    : 'max-w-[90%] whitespace-pre-line rounded-lg bg-black/75 px-3.5 py-1.5 text-center text-sm font-semibold leading-snug text-white backdrop-blur-xs sm:text-lg'
              }
            >
              {activeCue.text}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Waveform + Cue Timeline */}
      <div className="border-t border-[var(--border)] bg-[var(--bg)]/60 px-4 pt-3 pb-2">
        <div
          ref={timelineRef}
          onClick={handleTimelineClick}
          className="relative h-12 w-full select-none overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] cursor-pointer"
          title="클릭하여 재생 위치 이동"
        >
          {/* Waveform Bars */}
          <div className="absolute inset-0 flex items-center gap-[1.5px] px-1">
            {(waveformPeaks.length > 0 ? waveformPeaks : Array.from({ length: 80 }, () => 0.2)).map(
              (peak, i, arr) => {
                const barRatio = i / Math.max(1, arr.length - 1);
                const passed = barRatio <= progressRatio;
                return (
                  <div
                    key={i}
                    className={`flex-1 rounded-full transition-colors ${
                      passed ? 'bg-sky-400/80' : 'bg-slate-600/45'
                    }`}
                    style={{ height: `${Math.max(10, Math.round(peak * 74))}%` }}
                  />
                );
              },
            )}
          </div>

          {/* Subtitle Cue Blocks along bottom of timeline */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2 bg-black/35">
            {cueRanges.map((r) => (
              <div
                key={r.id}
                className={`absolute top-0 bottom-0 rounded-[1px] ${
                  r.isActive ? 'bg-cyan-300' : 'bg-sky-400/60'
                }`}
                style={{ left: `${r.leftPct}%`, width: `${r.widthPct}%` }}
              />
            ))}
          </div>

          {/* Playhead */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
            style={{ left: `${progressRatio * 100}%` }}
          />
        </div>
      </div>

      {/* Transport & Overlay Style Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[var(--surface)]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!media}
            onClick={() => onSeek(Math.max(0, currentTime - 2))}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--muted)] transition hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
            title="2초 뒤로"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!media}
            onClick={onTogglePlay}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-40 cursor-pointer"
            title="재생 / 일시정지 (Space)"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? '정지' : '재생'}</span>
          </button>

          <button
            type="button"
            disabled={!media}
            onClick={() => onSeek(Math.min(durationSec, currentTime + 2))}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--muted)] transition hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
            title="2초 앞으로"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <span className="ml-1.5 font-mono text-xs text-[var(--ink)]">
            {formatDisplayTime(currentTime)}
            <span className="text-[var(--muted)]"> / {formatDisplayTime(durationSec)}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Speed Selector */}
          <select
            aria-label="재생 속도"
            value={playbackRate}
            onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
            className="h-7 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 font-mono text-[11px] text-[var(--ink)] outline-none focus:border-sky-400 cursor-pointer"
          >
            {PLAYBACK_RATES.map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleMute}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--muted)] transition hover:text-[var(--ink)] cursor-pointer"
            title={isMuted ? '음소거 해제' : '음소거'}
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          {/* Preview Style Toggle */}
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
            <Eye className="ml-1.5 h-3 w-3 text-[var(--muted)] hidden sm:block" />
            {OVERLAY_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onOverlayStyleChange(st.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                  overlayStyle === st.id
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
