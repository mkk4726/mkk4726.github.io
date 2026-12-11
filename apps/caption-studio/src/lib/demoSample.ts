import type { RawTranscriptChunk } from '../types';
import { computeWaveformPeaks } from './audioExtractor';

export const DEMO_RAW_CHUNKS: RawTranscriptChunk[] = [
  {
    start: 0.2,
    end: 3.6,
    text: '안녕하세요, 오늘은 캡컷에서 바로 쓸 수 있는 자막 추출 워크플로우를 보여드릴게요.',
  },
  {
    start: 3.8,
    end: 7.4,
    text: '영상을 올리면 브라우저 안에서 AI가 음성을 인식해서 타임스탬프까지 자동으로 잡아줍니다.',
  },
  {
    start: 7.7,
    end: 11.2,
    text: '쇼츠나 릴스용으로 한 줄에 14자씩 짧게 끊거나, 유튜브용 2줄 자막으로 바로 바꿀 수 있어요.',
  },
  {
    start: 11.5,
    end: 15.0,
    text: '오타만 가볍게 고치고 SRT로 내려받아서 캡컷 로컬 자막 가져오기에 넣으면 끝입니다.',
  },
];

/**
 * Generates a gentle 15.5-second WAV audio clip in memory so users can test playback,
 * timeline scrubbing, live caption overlay, and re-chunking even before uploading a video.
 */
export function createDemoAudioBlob(): { url: string; durationSec: number; waveformPeaks: number[] } {
  const sampleRate = 16000;
  const durationSec = 15.5;
  const numSamples = Math.floor(sampleRate * durationSec);
  const pcm = new Float32Array(numSamples);

  // Soft rhythmic ambient chime matching the 4 demo subtitle windows
  const notes = [261.63, 329.63, 392.0, 440.0];
  DEMO_RAW_CHUNKS.forEach((chunk, idx) => {
    const startSample = Math.floor(chunk.start * sampleRate);
    const endSample = Math.min(numSamples, Math.floor(chunk.end * sampleRate));
    const baseFreq = notes[idx % notes.length];

    for (let i = startSample; i < endSample; i++) {
      const t = (i - startSample) / sampleRate;
      const segDur = chunk.end - chunk.start;
      const env = Math.sin(Math.PI * Math.min(1, t / segDur));
      const syllableMod = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.8 * t);
      pcm[i] =
        0.16 *
        env *
        syllableMod *
        (Math.sin(2 * Math.PI * baseFreq * t) + 0.35 * Math.sin(2 * Math.PI * baseFreq * 1.5 * t));
    }
  });

  const wavBuffer = encodeMonoPcmToWav(pcm, sampleRate);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const waveformPeaks = computeWaveformPeaks(pcm, 150);

  return { url, durationSec, waveformPeaks };
}

function encodeMonoPcmToWav(pcm: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}
