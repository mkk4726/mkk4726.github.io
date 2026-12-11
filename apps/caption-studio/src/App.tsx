import { useEffect, useMemo, useRef, useState } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { MediaDropzone } from './components/MediaDropzone';
import { VideoPreviewPanel } from './components/VideoPreviewPanel';
import { ExtractionControlBar } from './components/ExtractionControlBar';
import { CaptionToolsBar } from './components/CaptionToolsBar';
import { SubtitleEditor } from './components/SubtitleEditor';
import { ExportPanel } from './components/ExportPanel';
import { extractAudioForWhisper, probeMediaMetadata } from './lib/audioExtractor';
import { createDemoAudioBlob, DEMO_RAW_CHUNKS } from './lib/demoSample';
import { parseSubtitleFile } from './lib/subtitleFormats';
import {
  buildCuesFromRawChunks,
  findActiveCue,
  findAndReplaceInCues,
  mergeCueWithNext,
  nextCueId,
  shiftAllCues,
  splitCue,
} from './lib/subtitleEngine';
import { WhisperClient } from './lib/whisperClient';
import {
  CHUNKING_PRESETS,
  type ChunkingOptions,
  type ComputeDevice,
  type MediaInfo,
  type ModelDownloadFile,
  type OverlayStyleId,
  type RawTranscriptChunk,
  type SubtitleCue,
  type WhisperLanguage,
  type WhisperModelId,
  type WhisperTask,
  type WorkerStatus,
} from './types';

const DEFAULT_CHUNKING: ChunkingOptions = {
  preset: 'shorts',
  ...CHUNKING_PRESETS.shorts.options,
};

export default function App() {
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const whisperRef = useRef<WhisperClient | null>(null);
  const pcmRef = useRef<Float32Array | null>(null);
  const rawChunksRef = useRef<RawTranscriptChunk[]>([]);
  const mediaUrlRef = useRef<string | null>(null);

  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [chunking, setChunking] = useState<ChunkingOptions>(DEFAULT_CHUNKING);
  const [hasRaw, setHasRaw] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [overlayStyle, setOverlayStyle] = useState<OverlayStyleId>('capcut');

  const [model, setModel] = useState<WhisperModelId>('onnx-community/whisper-base');
  const [language, setLanguage] = useState<WhisperLanguage>('korean');
  const [task, setTask] = useState<WhisperTask>('transcribe');
  const [status, setStatus] = useState<WorkerStatus>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [downloads, setDownloads] = useState<Record<string, ModelDownloadFile>>({});
  const [streamText, setStreamText] = useState('');
  const [streamProgress, setStreamProgress] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [device, setDevice] = useState<ComputeDevice | null>(null);

  const activeCue = useMemo(() => findActiveCue(cues, currentTime), [cues, currentTime]);

  useEffect(() => {
    const client = new WhisperClient();
    whisperRef.current = client;
    return () => {
      client.dispose();
      if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (!mediaRef.current) return;
      event.preventDefault();
      if (mediaRef.current.paused) void mediaRef.current.play();
      else mediaRef.current.pause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const rememberMediaUrl = (url: string) => {
    if (mediaUrlRef.current && mediaUrlRef.current !== url) {
      URL.revokeObjectURL(mediaUrlRef.current);
    }
    mediaUrlRef.current = url;
  };

  const applyChunking = (next: ChunkingOptions) => {
    setChunking(next);
    if (rawChunksRef.current.length > 0) {
      setCues(buildCuesFromRawChunks(rawChunksRef.current, next));
    }
  };

  const handleFile = async (file: File) => {
    const looksLikeSubtitle = /\.(srt|vtt)$/i.test(file.name);
    if (looksLikeSubtitle) {
      const text = await file.text();
      loadImportedCues(parseSubtitleFile(text), file.name);
      return;
    }

    setErrorMessage(null);
    setElapsedMs(null);
    setStreamText('');
    setCues([]);
    setHasRaw(false);
    rawChunksRef.current = [];
    pcmRef.current = null;

    const url = URL.createObjectURL(file);
    rememberMediaUrl(url);
    const meta = await probeMediaMetadata(file, url);
    setMedia({
      name: file.name,
      url,
      isVideo: meta.isVideo,
      sizeBytes: file.size,
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
    });
    setDurationSec(meta.durationSec);
    setCurrentTime(0);
    setIsPlaying(false);
    setStatus('decoding');
    setStatusMessage('오디오 트랙을 16kHz로 추출하는 중...');

    try {
      const decoded = await extractAudioForWhisper(file);
      pcmRef.current = decoded.pcm;
      setWaveform(decoded.waveformPeaks);
      if (decoded.durationSec > 0) setDurationSec(decoded.durationSec);
      setStatus('idle');
      setStatusMessage('');
    } catch (err) {
      pcmRef.current = null;
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : '오디오를 읽지 못했습니다.');
    }
  };

  const loadImportedCues = (imported: SubtitleCue[], name: string) => {
    if (imported.length === 0) {
      setErrorMessage('SRT/VTT에서 자막 줄을 찾지 못했습니다.');
      setStatus('error');
      return;
    }
    const asRaw: RawTranscriptChunk[] = imported.map((cue) => ({
      start: cue.start,
      end: cue.end,
      text: cue.text.replace(/\s*\n\s*/g, ' ').trim(),
    }));
    rawChunksRef.current = asRaw;
    setHasRaw(true);
    setCues(buildCuesFromRawChunks(asRaw, chunking));
    setErrorMessage(null);
    setStatus('done');
    setElapsedMs(null);
    if (!media) {
      setMedia({
        name,
        url: '',
        isVideo: false,
        sizeBytes: 0,
        durationSec: imported[imported.length - 1]?.end ?? 0,
      });
    }
    setDurationSec((current) => Math.max(current, imported[imported.length - 1]?.end ?? 0));
  };

  const loadDemo = () => {
    const demo = createDemoAudioBlob();
    rememberMediaUrl(demo.url);
    pcmRef.current = null;
    rawChunksRef.current = DEMO_RAW_CHUNKS.map((chunk) => ({ ...chunk }));
    setHasRaw(true);
    setMedia({
      name: '캡컷 자막 데모.wav',
      url: demo.url,
      isVideo: false,
      sizeBytes: 0,
      durationSec: demo.durationSec,
      isDemo: true,
    });
    setWaveform(demo.waveformPeaks);
    setDurationSec(demo.durationSec);
    setCurrentTime(0);
    setCues(buildCuesFromRawChunks(rawChunksRef.current, chunking));
    setStatus('idle');
    setErrorMessage(null);
    setElapsedMs(null);
  };

  const startExtract = () => {
    const audio = pcmRef.current;
    if (!audio || !whisperRef.current) return;
    setErrorMessage(null);
    setElapsedMs(null);
    setStreamText('');
    setStreamProgress(null);
    setDownloads({});
    setStatus('loading-model');
    setStatusMessage('음성 인식 모델을 준비하는 중...');

    whisperRef.current.transcribe(
      {
        audio,
        model,
        language,
        task,
        durationSec: durationSec || media?.durationSec || 0,
      },
      {
        onDevice: (nextDevice) => setDevice(nextDevice),
        onStatus: (nextStatus, message) => {
          setStatus(nextStatus);
          setStatusMessage(message);
        },
        onDownload: (file) => {
          setDownloads((current) => ({ ...current, [file.file]: file }));
        },
        onStream: (text, progress) => {
          setStreamText(text);
          setStreamProgress(progress ?? null);
        },
        onComplete: ({ chunks, elapsedMs: elapsed }) => {
          rawChunksRef.current = chunks;
          setHasRaw(chunks.length > 0);
          setCues(buildCuesFromRawChunks(chunks, chunking));
          setElapsedMs(elapsed);
          setStatus('done');
          setStatusMessage('');
          if (chunks.length === 0) {
            setErrorMessage('음성은 분석했지만 자막으로 쓸 문장을 찾지 못했습니다. 다른 모델이나 언어를 시도해 보세요.');
          }
        },
        onError: (message) => {
          setStatus('error');
          setErrorMessage(message);
        },
      },
    );
  };

  const seekTo = (seconds: number) => {
    const el = mediaRef.current;
    const next = Math.max(0, seconds);
    setCurrentTime(next);
    if (el) el.currentTime = next;
  };

  const showStudio = Boolean(media) || cues.length > 0;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <HeaderBar
        device={device}
        hasMedia={Boolean(media)}
        onPickMedia={() => mediaInputRef.current?.click()}
        onImportSubtitle={() => subtitleInputRef.current?.click()}
        onLoadDemo={loadDemo}
      />

      <input
        ref={mediaInputRef}
        type="file"
        accept="video/*,audio/*,.mp4,.mov,.webm,.mkv,.m4v,.mp3,.wav,.m4a,.aac,.ogg,.srt,.vtt"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleFile(file);
        }}
      />
      <input
        ref={subtitleInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          void file.text().then((text) => loadImportedCues(parseSubtitleFile(text), file.name));
        }}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {!showStudio ? (
          <MediaDropzone
            onFileSelected={(file) => void handleFile(file)}
            onPickMedia={() => mediaInputRef.current?.click()}
            onImportSubtitle={() => subtitleInputRef.current?.click()}
            onLoadDemo={loadDemo}
          />
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)]">
            <div className="space-y-4">
              <VideoPreviewPanel
                media={media && media.url ? media : null}
                mediaRef={mediaRef}
                isPlaying={isPlaying}
                currentTime={currentTime}
                durationSec={durationSec}
                playbackRate={playbackRate}
                isMuted={isMuted}
                waveformPeaks={waveform}
                cues={cues}
                activeCue={activeCue}
                overlayStyle={overlayStyle}
                onOverlayStyleChange={setOverlayStyle}
                onTogglePlay={() => {
                  const el = mediaRef.current;
                  if (!el) return;
                  if (el.paused) void el.play();
                  else el.pause();
                }}
                onSeek={seekTo}
                onChangePlaybackRate={(rate) => {
                  setPlaybackRate(rate);
                  if (mediaRef.current) mediaRef.current.playbackRate = rate;
                }}
                onToggleMute={() => {
                  setIsMuted((muted) => {
                    if (mediaRef.current) mediaRef.current.muted = !muted;
                    return !muted;
                  });
                }}
                onTimeUpdate={setCurrentTime}
                onLoadedDuration={(duration) => {
                  if (duration > 0) setDurationSec(duration);
                }}
                onPlayStateChange={setIsPlaying}
              />

              <ExtractionControlBar
                model={model}
                language={language}
                task={task}
                status={status}
                statusMessage={statusMessage}
                downloadFiles={downloads}
                streamText={streamText}
                streamProgress={streamProgress}
                elapsedMs={elapsedMs}
                errorMessage={errorMessage}
                canExtract={Boolean(pcmRef.current) && status !== 'decoding'}
                isDemoMedia={Boolean(media?.isDemo)}
                onModelChange={setModel}
                onLanguageChange={setLanguage}
                onTaskChange={setTask}
                onStartExtract={startExtract}
                onCancelExtract={() => {
                  whisperRef.current?.cancel();
                  const replacement = new WhisperClient();
                  whisperRef.current = replacement;
                  setStatus('idle');
                  setStatusMessage('');
                }}
              />

              <CaptionToolsBar
                chunkingOptions={chunking}
                hasRawSource={hasRaw}
                hasCues={cues.length > 0}
                onApplyPreset={(preset) => {
                  if (preset === 'raw') {
                    applyChunking({
                      preset: 'raw',
                      maxCharsPerLine: 80,
                      maxLines: 1,
                      maxDurationSec: 30,
                      stripPunctuation: false,
                    });
                    return;
                  }
                  if (preset === 'custom') return;
                  applyChunking({ preset, ...CHUNKING_PRESETS[preset].options });
                }}
                onUpdateCustomOptions={applyChunking}
                onShiftTime={(delta) => setCues((current) => shiftAllCues(current, delta))}
              />
            </div>

            <div className="space-y-4 xl:sticky xl:top-20">
              <ExportPanel cues={cues} sourceName={media?.name ?? 'captions'} />
              <SubtitleEditor
                cues={cues}
                activeCueId={activeCue?.id ?? null}
                onChangeCue={(id, patch) =>
                  setCues((current) =>
                    current.map((cue) => (cue.id === id ? { ...cue, ...patch } : cue)),
                  )
                }
                onDeleteCue={(id) => setCues((current) => current.filter((cue) => cue.id !== id))}
                onSplitCue={(id) => setCues((current) => splitCue(current, id))}
                onMergeWithNext={(id) => setCues((current) => mergeCueWithNext(current, id))}
                onAddCueAfter={(id) =>
                  setCues((current) => {
                    const index = id ? current.findIndex((cue) => cue.id === id) : current.length - 1;
                    const anchor = index >= 0 ? current[index] : null;
                    const start = anchor ? anchor.end : currentTime;
                    const created: SubtitleCue = {
                      id: nextCueId(),
                      start,
                      end: start + 2,
                      text: '',
                    };
                    const next = [...current];
                    next.splice(index + 1, 0, created);
                    return next;
                  })
                }
                onSeekToCue={(cue) => seekTo(cue.start)}
                onFindReplace={(find, replace) => {
                  const result = findAndReplaceInCues(cues, find, replace);
                  setCues(result.cues);
                  return result.matchCount;
                }}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
