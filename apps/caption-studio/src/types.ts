export type WhisperModelId =
  | 'onnx-community/whisper-tiny'
  | 'onnx-community/whisper-base'
  | 'onnx-community/whisper-small'
  | 'onnx-community/whisper-large-v3-turbo';

export type WhisperLanguage = 'korean' | 'auto' | 'english' | 'japanese' | 'chinese';

export type WhisperTask = 'transcribe' | 'translate';

export type ComputeDevice = 'webgpu' | 'wasm';

export interface WhisperModelInfo {
  id: WhisperModelId;
  label: string;
  shortLabel: string;
  sizeLabel: string;
  speedNote: string;
  qualityNote: string;
  recommended?: boolean;
  webgpuRecommended?: boolean;
}

export const WHISPER_MODELS: WhisperModelInfo[] = [
  {
    id: 'onnx-community/whisper-tiny',
    label: 'Whisper Tiny',
    shortLabel: 'Tiny',
    sizeLabel: '~45 MB',
    speedNote: '가장 빠름',
    qualityNote: '짧은 테스트 · 영어 위주',
  },
  {
    id: 'onnx-community/whisper-base',
    label: 'Whisper Base',
    shortLabel: 'Base',
    sizeLabel: '~85 MB',
    speedNote: '빠름',
    qualityNote: '한국어 · 영어 균형 추천',
    recommended: true,
  },
  {
    id: 'onnx-community/whisper-small',
    label: 'Whisper Small',
    shortLabel: 'Small',
    sizeLabel: '~260 MB',
    speedNote: '보통',
    qualityNote: '한국어 정확도 우수',
  },
  {
    id: 'onnx-community/whisper-large-v3-turbo',
    label: 'Whisper Large v3 Turbo',
    shortLabel: 'Large v3 Turbo',
    sizeLabel: '~800 MB',
    speedNote: 'WebGPU 권장',
    qualityNote: '최상급 한국어 · 다국어',
    webgpuRecommended: true,
  },
];

export const LANGUAGE_OPTIONS: Array<{ value: WhisperLanguage; label: string }> = [
  { value: 'korean', label: '한국어 (Korean)' },
  { value: 'auto', label: '자동 감지 (Auto)' },
  { value: 'english', label: '영어 (English)' },
  { value: 'japanese', label: '일본어 (日本語)' },
  { value: 'chinese', label: '중국어 (中文)' },
];

export interface RawTranscriptChunk {
  start: number;
  end: number;
  text: string;
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

export type CaptionPresetId = 'shorts' | 'youtube' | 'sentence' | 'raw' | 'custom';

export interface ChunkingOptions {
  preset: CaptionPresetId;
  maxCharsPerLine: number;
  maxLines: 1 | 2;
  maxDurationSec: number;
  stripPunctuation: boolean;
}

export const CHUNKING_PRESETS: Record<
  Exclude<CaptionPresetId, 'custom' | 'raw'>,
  { label: string; description: string; options: Omit<ChunkingOptions, 'preset'> }
> = {
  shorts: {
    label: '쇼츠 · 릴스 (캡컷)',
    description: '1줄 최대 14자 · 2.2초 · 짧고 리듬감 있게',
    options: {
      maxCharsPerLine: 14,
      maxLines: 1,
      maxDurationSec: 2.2,
      stripPunctuation: true,
    },
  },
  youtube: {
    label: '유튜브 · 일반',
    description: '최대 2줄(줄당 20자) · 4.0초 · 가독성 중심',
    options: {
      maxCharsPerLine: 20,
      maxLines: 2,
      maxDurationSec: 4.0,
      stripPunctuation: false,
    },
  },
  sentence: {
    label: '문장 · 캡션용',
    description: '최대 48자 · 6.5초 · 자연스러운 문장 단위',
    options: {
      maxCharsPerLine: 48,
      maxLines: 1,
      maxDurationSec: 6.5,
      stripPunctuation: false,
    },
  },
};

export type OverlayStyleId = 'capcut' | 'youtube' | 'cinema' | 'none';

export interface MediaInfo {
  name: string;
  url: string;
  isVideo: boolean;
  sizeBytes: number;
  durationSec: number;
  width?: number;
  height?: number;
  isDemo?: boolean;
}

export interface ModelDownloadFile {
  file: string;
  loaded: number;
  total: number;
  progress: number;
  status: string;
}

export type WorkerStatus =
  | 'idle'
  | 'decoding'
  | 'loading-model'
  | 'transcribing'
  | 'done'
  | 'error';

export interface TranscribeRequestMessage {
  type: 'transcribe';
  audio: Float32Array;
  model: WhisperModelId;
  language: WhisperLanguage;
  task: WhisperTask;
  durationSec: number;
}

export type WorkerOutgoingMessage =
  | { type: 'device'; device: ComputeDevice; shaderF16: boolean }
  | { type: 'status'; status: WorkerStatus; message: string }
  | { type: 'download'; file: string; loaded: number; total: number; progress: number; status: string }
  | { type: 'stream'; text: string; progress?: number }
  | { type: 'complete'; chunks: RawTranscriptChunk[]; fullText: string; elapsedMs: number }
  | { type: 'error'; message: string };
