const WHISPER_SAMPLE_RATE = 16000;

export interface DecodedAudioResult {
  pcm: Float32Array;
  durationSec: number;
  waveformPeaks: number[];
}

/**
 * Computes normalized waveform bar amplitudes (0..1) from mono PCM audio.
 */
export function computeWaveformPeaks(pcm: Float32Array, barCount = 140): number[] {
  if (pcm.length === 0 || barCount <= 0) return [];
  const blockSize = Math.max(1, Math.floor(pcm.length / barCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(pcm.length, start + blockSize);
    let sumSq = 0;
    let count = 0;
    // Step by 4 samples for fast RMS on long audio tracks
    const step = blockSize > 2000 ? 4 : 1;
    for (let j = start; j < end; j += step) {
      const sample = pcm[j];
      sumSq += sample * sample;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    if (rms > maxPeak) maxPeak = rms;
    rawPeaks.push(rms);
  }

  return rawPeaks.map((p) => Math.max(0.06, Math.min(1, p / maxPeak)));
}

/**
 * Extracts and resamples the audio track of any browser-supported video or audio File
 * into 16kHz mono Float32Array PCM ready for Whisper inference.
 */
export async function extractAudioForWhisper(file: File): Promise<DecodedAudioResult> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('이 브라우저는 Web Audio API를 지원하지 않습니다. 최신 Chrome/Edge/Safari를 사용해 주세요.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioCtx();

  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    await audioCtx.close().catch(() => {});
    throw new Error(
      '영상에서 오디오 트랙을 디코딩할 수 없습니다. 오디오가 없는 영상이거나 브라우저가 지원하지 않는 코덱입니다. (MP4/WebM/MOV/MP3/WAV 권장)',
    );
  }

  await audioCtx.close().catch(() => {});

  const durationSec = decoded.duration;
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('유효한 오디오 길이를 확인할 수 없습니다.');
  }

  // Mix down to mono and resample cleanly to 16kHz via OfflineAudioContext
  const targetLength = Math.max(1, Math.ceil(durationSec * WHISPER_SAMPLE_RATE));
  const offlineCtx = new OfflineAudioContext(1, targetLength, WHISPER_SAMPLE_RATE);

  const source = offlineCtx.createBufferSource();
  source.buffer = decoded;
  source.connect(offlineCtx.destination);
  source.start(0);

  const rendered = await offlineCtx.startRendering();
  const pcm = rendered.getChannelData(0);
  // Copy into a detached Float32Array so it can be cleanly transferred to the Web Worker
  const transferablePcm = new Float32Array(pcm.length);
  transferablePcm.set(pcm);

  const waveformPeaks = computeWaveformPeaks(transferablePcm, 150);

  return {
    pcm: transferablePcm,
    durationSec,
    waveformPeaks,
  };
}

/**
 * Reads duration and video resolution metadata from a local Media File.
 */
export async function probeMediaMetadata(
  file: File,
  objectUrl: string,
): Promise<{ durationSec: number; width?: number; height?: number; isVideo: boolean }> {
  const isVideo =
    file.type.startsWith('video/') ||
    /\.(mp4|mov|webm|mkv|m4v|ogv)$/i.test(file.name);

  return new Promise((resolve) => {
    const el = document.createElement(isVideo ? 'video' : 'audio');
    el.preload = 'metadata';
    el.src = objectUrl;

    const cleanup = () => {
      el.removeAttribute('src');
      el.load();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve({ durationSec: 0, isVideo });
    }, 5000);

    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const durationSec = Number.isFinite(el.duration) ? el.duration : 0;
      const width = isVideo ? (el as HTMLVideoElement).videoWidth || undefined : undefined;
      const height = isVideo ? (el as HTMLVideoElement).videoHeight || undefined : undefined;
      cleanup();
      resolve({ durationSec, width, height, isVideo });
    };

    el.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve({ durationSec: 0, isVideo });
    };
  });
}
