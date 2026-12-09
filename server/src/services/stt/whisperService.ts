import { pipeline, env as transformersEnv } from '@huggingface/transformers';
import wavefile from 'wavefile';
import path from 'path';
import { config, ROOT_DIR } from '../../config.js';

transformersEnv.cacheDir = path.resolve(ROOT_DIR, 'data/models-cache');

export interface WhisperState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  model: string;
  progress: number;
  message: string;
  error?: string;
}

type ProgressListener = (state: WhisperState) => void;

class WhisperService {
  private transcriber: ((audio: Float32Array, options?: Record<string, unknown>) => Promise<unknown>) | null = null;
  private loadingPromise: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<ProgressListener>();

  public state: WhisperState = {
    status: 'idle',
    model: config.whisperModel,
    progress: 0,
    message: 'Self-hosted Whisper model ready to initialize on first use.',
  };

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState(partial: Partial<WhisperState>) {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      try {
        listener({ ...this.state });
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  async ensureLoaded(modelOverride?: string): Promise<void> {
    const targetModel = (modelOverride || config.whisperModel).trim();
    if (this.transcriber && this.state.model === targetModel && this.state.status === 'ready') {
      return;
    }

    if (this.loadingPromise && this.state.model === targetModel) {
      return this.loadingPromise;
    }

    if (this.state.model !== targetModel) {
      this.transcriber = null;
      this.loadingPromise = null;
    }

    this.loadingPromise = (async () => {
      try {
        this.emitState({
          status: 'loading',
          model: targetModel,
          progress: 5,
          error: undefined,
          message: `Loading open-source Whisper model (${targetModel})...`,
        });

        const pipe = await pipeline('automatic-speech-recognition', targetModel, {
          progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
            if (typeof info.progress === 'number') {
              const pct = Math.max(5, Math.min(99, Math.round(info.progress)));
              this.emitState({
                status: 'loading',
                progress: pct,
                message: `Downloading ${info.file || targetModel} (${pct}%)...`,
              });
            }
          },
        });

        this.transcriber = pipe as unknown as (
          audio: Float32Array,
          options?: Record<string, unknown>
        ) => Promise<unknown>;

        this.emitState({
          status: 'ready',
          progress: 100,
          error: undefined,
          message: `Whisper (${targetModel}) loaded and ready.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.transcriber = null;
        this.loadingPromise = null;
        this.emitState({
          status: 'error',
          progress: 0,
          error: msg,
          message: `Failed to load Whisper model: ${msg}`,
        });
        throw err;
      }
    })();

    return this.loadingPromise;
  }

  async transcribeFloat32(
    audioData: Float32Array,
    languageMode = 'multilingual',
    modelOverride?: string
  ): Promise<{ text: string; chunks?: Array<{ text: string; timestamp?: [number, number] }> }> {
    const task = this.queue.then(async () => {
      await this.ensureLoaded(modelOverride);
      if (!this.transcriber) {
        throw new Error('Whisper pipeline unavailable');
      }

      const options: Record<string, unknown> = {
        task: 'transcribe',
        chunk_length_s: 25,
        stride_length_s: 4,
        return_timestamps: true,
      };

      if (languageMode === 'hi') {
        options.language = 'hindi';
      } else if (languageMode === 'en') {
        options.language = 'english';
      }
      // For 'multilingual' / 'hinglish', leave language unset so Whisper auto-detects per chunk.

      const result = (await this.transcriber(audioData, options)) as {
        text?: string;
        chunks?: Array<{ text: string; timestamp?: [number, number] }>;
      };

      return {
        text: (result?.text || '').trim(),
        chunks: result?.chunks,
      };
    });

    this.queue = task.catch(() => undefined);
    return task;
  }

  decodeWavToFloat32(wavBuffer: Buffer): { samples: Float32Array; durationSeconds: number } {
    const wav = new wavefile.WaveFile(wavBuffer);
    wav.toBitDepth('32f');
    wav.toSampleRate(16000);
    let rawSamples = wav.getSamples(false, Float32Array) as unknown as
      | Float32Array
      | Float32Array[];

    let mono: Float32Array;
    if (Array.isArray(rawSamples)) {
      const length = rawSamples[0]?.length || 0;
      mono = new Float32Array(length);
      const channels = rawSamples.length || 1;
      for (let i = 0; i < length; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) {
          sum += rawSamples[c][i] || 0;
        }
        mono[i] = sum / channels;
      }
    } else {
      mono = rawSamples;
    }

    return {
      samples: mono,
      durationSeconds: Number((mono.length / 16000).toFixed(2)),
    };
  }
}

export const whisperService = new WhisperService();
