import {
  env,
  pipeline,
  WhisperTextStreamer,
  type AutomaticSpeechRecognitionPipeline,
  type AutomaticSpeechRecognitionOutput,
  type DataType,
  type DeviceType,
} from '@huggingface/transformers';
import type {
  ComputeDevice,
  RawTranscriptChunk,
  TranscribeRequestMessage,
  WhisperModelId,
  WorkerOutgoingMessage,
} from '../types';

// Always fetch models from Hugging Face Hub and cache in browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

let cachedPipeline: AutomaticSpeechRecognitionPipeline | null = null;
let cachedModelId: WhisperModelId | null = null;
let cachedDevice: ComputeDevice | null = null;

function post(msg: WorkerOutgoingMessage): void {
  self.postMessage(msg);
}

async function detectComputeDevice(): Promise<{ device: ComputeDevice; shaderF16: boolean }> {
  try {
    const nav = navigator as unknown as {
      gpu?: {
        requestAdapter: () => Promise<{ features?: Set<string> } | null>;
      };
    };
    if (nav.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        const shaderF16 = Boolean(adapter.features?.has('shader-f16'));
        return { device: 'webgpu', shaderF16 };
      }
    }
  } catch {
    // Fall back to WASM
  }
  return { device: 'wasm', shaderF16: false };
}

function getDtypeForModel(
  model: WhisperModelId,
  device: ComputeDevice,
  shaderF16: boolean,
): Record<string, DataType> | DataType {
  if (device === 'webgpu') {
    if (model === 'onnx-community/whisper-large-v3-turbo') {
      return {
        encoder_model: shaderF16 ? 'fp16' : 'fp32',
        decoder_model_merged: 'q4',
      };
    }
    return {
      encoder_model: 'fp32',
      decoder_model_merged: 'q4',
    };
  }

  // WASM CPU backend: quantized models give the best speed/RAM balance
  if (model === 'onnx-community/whisper-large-v3-turbo') {
    return {
      encoder_model: 'q4',
      decoder_model_merged: 'q4',
    };
  }
  return {
    encoder_model: 'q8',
    decoder_model_merged: 'q8',
  };
}

async function getOrLoadPipeline(
  model: WhisperModelId,
): Promise<{ transcriber: AutomaticSpeechRecognitionPipeline; device: ComputeDevice }> {
  const { device, shaderF16 } = await detectComputeDevice();
  post({ type: 'device', device, shaderF16 });

  if (cachedPipeline && cachedModelId === model && cachedDevice === device) {
    return { transcriber: cachedPipeline, device };
  }

  if (cachedPipeline) {
    try {
      await cachedPipeline.dispose();
    } catch {
      // Ignore disposal errors
    }
    cachedPipeline = null;
    cachedModelId = null;
  }

  post({
    type: 'status',
    status: 'loading-model',
    message: `AI 모델 불러오는 중 (${device === 'webgpu' ? 'WebGPU 가속' : 'WASM CPU'})...`,
  });

  const loadWithDevice = async (targetDevice: ComputeDevice, useF16: boolean) => {
    const dtype = getDtypeForModel(model, targetDevice, useF16);
    // Cast through unknown because Transformers.js pipeline overload unions are excessively complex
    const factory = pipeline as unknown as (
      task: 'automatic-speech-recognition',
      modelId: string,
      opts: {
        device: DeviceType;
        dtype: Record<string, DataType> | DataType;
        progress_callback: (info: {
          status?: string;
          file?: string;
          loaded?: number;
          total?: number;
          progress?: number;
        }) => void;
      },
    ) => Promise<AutomaticSpeechRecognitionPipeline>;

    return factory('automatic-speech-recognition', model, {
      device: targetDevice,
      dtype,
      progress_callback: (info) => {
        if (!info.file) return;
        post({
          type: 'download',
          file: info.file,
          loaded: info.loaded ?? 0,
          total: info.total ?? 0,
          progress: typeof info.progress === 'number' ? info.progress : info.status === 'done' ? 100 : 0,
          status: info.status ?? 'progress',
        });
      },
    });
  };

  try {
    cachedPipeline = await loadWithDevice(device, shaderF16);
    cachedModelId = model;
    cachedDevice = device;
    return { transcriber: cachedPipeline, device };
  } catch (err) {
    if (device === 'webgpu') {
      // Graceful fallback to WASM if WebGPU session creation fails on a specific GPU driver
      post({
        type: 'device',
        device: 'wasm',
        shaderF16: false,
      });
      post({
        type: 'status',
        status: 'loading-model',
        message: 'WebGPU 초기화 실패 — WASM 모드로 자동 전환합니다...',
      });
      cachedPipeline = await loadWithDevice('wasm', false);
      cachedModelId = model;
      cachedDevice = 'wasm';
      return { transcriber: cachedPipeline, device: 'wasm' };
    }
    throw err;
  }
}

self.addEventListener('message', async (event: MessageEvent<TranscribeRequestMessage>) => {
  const payload = event.data;
  if (!payload || payload.type !== 'transcribe') return;

  const startedAt = performance.now();
  try {
    const { transcriber } = await getOrLoadPipeline(payload.model);

    post({
      type: 'status',
      status: 'transcribing',
      message: '음성을 분석해 자막과 타임스탬프를 추출하는 중...',
    });

    const isLargeV3 = payload.model.includes('large-v3');
    const chunkLengthS = 30;
    const strideLengthS = 5;

    let streamedText = '';
    let latestChunkEnd = 0;
    let streamer: WhisperTextStreamer | undefined;

    try {
      const tokenizer = transcriber.tokenizer as unknown as ConstructorParameters<
        typeof WhisperTextStreamer
      >[0];
      const maxSourcePos =
        (transcriber.model.config as unknown as { max_source_positions?: number })
          ?.max_source_positions ?? 1500;
      const timePrecision = 30 / maxSourcePos;

      streamer = new WhisperTextStreamer(tokenizer, {
        time_precision: timePrecision,
        on_chunk_end: (t: number) => {
          if (Number.isFinite(t) && t > 0) {
            latestChunkEnd = Math.max(latestChunkEnd, t);
          }
        },
        callback_function: (tokenText: string) => {
          streamedText += tokenText;
          const progress =
            payload.durationSec > 0
              ? Math.min(98, Math.round((latestChunkEnd / payload.durationSec) * 100))
              : undefined;
          post({
            type: 'stream',
            text: streamedText.trim(),
            progress,
          });
        },
      });
    } catch {
      streamer = undefined;
    }

    const options: Record<string, unknown> = {
      task: payload.task,
      chunk_length_s: chunkLengthS,
      stride_length_s: strideLengthS,
      return_timestamps: true,
      top_k: 0,
      do_sample: false,
      ...(isLargeV3 ? {} : {}),
      ...(payload.language !== 'auto' ? { language: payload.language } : {}),
      ...(streamer ? { streamer } : {}),
    };

    const rawResult = (await transcriber(
      payload.audio,
      options,
    )) as AutomaticSpeechRecognitionOutput | AutomaticSpeechRecognitionOutput[];

    const output = Array.isArray(rawResult) ? rawResult[0] : rawResult;
    const rawChunks: RawTranscriptChunk[] = [];

    if (output.chunks && output.chunks.length > 0) {
      for (let i = 0; i < output.chunks.length; i++) {
        const ch = output.chunks[i];
        const text = (ch.text ?? '').trim();
        if (!text) continue;
        const start = typeof ch.timestamp?.[0] === 'number' ? ch.timestamp[0] : 0;
        const nextStart =
          i + 1 < output.chunks.length && typeof output.chunks[i + 1].timestamp?.[0] === 'number'
            ? output.chunks[i + 1].timestamp[0]
            : payload.durationSec;
        const end =
          typeof ch.timestamp?.[1] === 'number' && ch.timestamp[1] > start
            ? ch.timestamp[1]
            : Math.max(start + 1.0, nextStart);

        rawChunks.push({ start, end, text });
      }
    } else if (output.text?.trim()) {
      rawChunks.push({
        start: 0,
        end: Math.max(1, payload.durationSec),
        text: output.text.trim(),
      });
    }

    post({
      type: 'complete',
      chunks: rawChunks,
      fullText: (output.text ?? '').trim(),
      elapsedMs: Math.round(performance.now() - startedAt),
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : '알 수 없는 오류로 자막 추출에 실패했습니다.';
    post({
      type: 'error',
      message,
    });
  }
});
