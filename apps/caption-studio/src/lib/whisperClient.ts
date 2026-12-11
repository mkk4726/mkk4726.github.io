import type {
  ComputeDevice,
  ModelDownloadFile,
  RawTranscriptChunk,
  TranscribeRequestMessage,
  WhisperLanguage,
  WhisperModelId,
  WhisperTask,
  WorkerOutgoingMessage,
  WorkerStatus,
} from '../types';

export interface TranscribeCallbacks {
  onDevice?: (device: ComputeDevice, shaderF16: boolean) => void;
  onStatus?: (status: WorkerStatus, message: string) => void;
  onDownload?: (file: ModelDownloadFile) => void;
  onStream?: (text: string, progress?: number) => void;
  onComplete: (result: { chunks: RawTranscriptChunk[]; fullText: string; elapsedMs: number }) => void;
  onError: (message: string) => void;
}

export class WhisperClient {
  private worker: Worker | null = null;
  private active = false;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    return this.worker;
  }

  public isRunning(): boolean {
    return this.active;
  }

  public transcribe(
    params: {
      audio: Float32Array;
      model: WhisperModelId;
      language: WhisperLanguage;
      task: WhisperTask;
      durationSec: number;
    },
    callbacks: TranscribeCallbacks,
  ): void {
    if (this.active) {
      this.cancel();
    }
    const worker = this.ensureWorker();
    this.active = true;

    worker.onmessage = (event: MessageEvent<WorkerOutgoingMessage>) => {
      const msg = event.data;
      if (!msg) return;

      switch (msg.type) {
        case 'device':
          callbacks.onDevice?.(msg.device, msg.shaderF16);
          break;
        case 'status':
          callbacks.onStatus?.(msg.status, msg.message);
          break;
        case 'download':
          callbacks.onDownload?.({
            file: msg.file,
            loaded: msg.loaded,
            total: msg.total,
            progress: msg.progress,
            status: msg.status,
          });
          break;
        case 'stream':
          callbacks.onStream?.(msg.text, msg.progress);
          break;
        case 'complete':
          this.active = false;
          callbacks.onComplete({
            chunks: msg.chunks,
            fullText: msg.fullText,
            elapsedMs: msg.elapsedMs,
          });
          break;
        case 'error':
          this.active = false;
          callbacks.onError(msg.message);
          break;
      }
    };

    worker.onerror = (err) => {
      this.active = false;
      callbacks.onError(err.message || 'AI 워커 실행 중 오류가 발생했습니다.');
    };

    // Clone PCM so caller keeps waveform/audio available if user retries with another model
    const audioCopy = new Float32Array(params.audio.length);
    audioCopy.set(params.audio);

    const request: TranscribeRequestMessage = {
      type: 'transcribe',
      audio: audioCopy,
      model: params.model,
      language: params.language,
      task: params.task,
      durationSec: params.durationSec,
    };

    worker.postMessage(request, [audioCopy.buffer]);
  }

  public cancel(): void {
    this.active = false;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  public dispose(): void {
    this.cancel();
  }
}
