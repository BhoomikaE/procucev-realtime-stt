import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { whisperService } from '../services/stt/whisperService.js';
import { GeminiLiveSession } from '../services/stt/geminiLiveService.js';
import { createTranscription } from '../db/transcriptionRepo.js';
import { detectScriptLanguages } from '../utils/languageDetect.js';
import type { TranscriptSegment } from '../types.js';

const SAMPLE_RATE = 16000;
const SPEECH_RMS_THRESHOLD = 0.011;
const SILENCE_COMMIT_MS = 900;
const INTERIM_INTERVAL_MS = 1400;
const MAX_UTTERANCE_SECONDS = 12;

const WHISPER_HALLUCINATION_PATTERN =
  /^(\[.*\]|\(.*\)|thank you\.?|thanks for watching\.?|you\.?|bye\.?)$/i;

function pcm16BufferToFloat32(buf: Buffer): Float32Array {
  const sampleCount = Math.floor(buf.length / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = buf.readInt16LE(i * 2) / 32768;
  }
  return float32;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / samples.length);
}

function concatFloat32(chunks: Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;
  const result = new Float32Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    result.set(c, offset);
    offset += c.length;
  }
  return result;
}

function cleanWhisperText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || WHISPER_HALLUCINATION_PATTERN.test(trimmed)) {
    return '';
  }
  return trimmed;
}

interface StartMessage {
  type: 'start';
  engine?: 'whisper-local' | 'gemini-live';
  language?: string;
  whisperModel?: string;
  geminiApiKey?: string;
  title?: string;
  autoSave?: boolean;
}

interface StopMessage {
  type: 'stop';
  save?: boolean;
  title?: string;
}

type ControlMessage = StartMessage | StopMessage | { type: 'commit' } | { type: 'ping' };

export function attachTranscriptionWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws/transcribe' });

  wss.on('connection', (ws: WebSocket) => {
    let active = false;
    let engine: 'whisper-local' | 'gemini-live' = 'whisper-local';
    let language = 'multilingual';
    let whisperModel: string | undefined;
    let sessionTitle = '';
    let autoSave = false;
    let startedAt = 0;

    let audioChunks: Float32Array[] = [];
    let totalUtteranceSamples = 0;
    let utteranceStartSec = 0;
    let totalAudioSec = 0;
    let hasSpeechInUtterance = false;
    let lastSpeechAt = 0;
    let lastInterimAt = 0;
    let interimInFlight = false;
    let silenceTimer: NodeJS.Timeout | null = null;
    let segmentCounter = 0;

    const segments: TranscriptSegment[] = [];
    let geminiSession: GeminiLiveSession | null = null;

    const send = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const unsubscribeWhisper = whisperService.subscribe((state) => {
      if (engine === 'whisper-local') {
        send({ type: 'model_status', ...state });
      }
    });

    const getFullTranscript = () =>
      segments
        .map((s) => s.text.trim())
        .filter(Boolean)
        .join(' ');

    const emitFinalSegment = (text: string, startSec: number, endSec: number) => {
      const clean = text.trim();
      if (!clean) return;
      segmentCounter += 1;
      const seg: TranscriptSegment = {
        id: `seg-${Date.now()}-${segmentCounter}`,
        text: clean,
        startSec: Number(startSec.toFixed(2)),
        endSec: Number(endSec.toFixed(2)),
        isFinal: true,
        createdAt: new Date().toISOString(),
      };
      segments.push(seg);
      const fullTranscript = getFullTranscript();
      send({
        type: 'final',
        segment: seg,
        fullTranscript,
        detectedLanguages: detectScriptLanguages(fullTranscript, language),
      });
    };

    const flushWhisperUtterance = async () => {
      if (audioChunks.length === 0 || !hasSpeechInUtterance) {
        audioChunks = [];
        totalUtteranceSamples = 0;
        hasSpeechInUtterance = false;
        return;
      }

      const snapshot = concatFloat32(audioChunks);
      const segStart = utteranceStartSec;
      const segEnd = totalAudioSec;

      audioChunks = [];
      totalUtteranceSamples = 0;
      hasSpeechInUtterance = false;
      utteranceStartSec = totalAudioSec;

      if (snapshot.length < SAMPLE_RATE * 0.35) {
        return;
      }

      try {
        const res = await whisperService.transcribeFloat32(snapshot, language, whisperModel);
        const cleaned = cleanWhisperText(res.text);
        if (cleaned) {
          emitFinalSegment(cleaned, segStart, segEnd);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        send({ type: 'error', message: `Whisper transcription error: ${msg}` });
      }
    };

    const runWhisperInterim = async () => {
      if (interimInFlight || !hasSpeechInUtterance || audioChunks.length === 0) return;
      const now = Date.now();
      if (now - lastInterimAt < INTERIM_INTERVAL_MS) return;

      interimInFlight = true;
      lastInterimAt = now;
      const snapshot = concatFloat32(audioChunks);

      try {
        const res = await whisperService.transcribeFloat32(snapshot, language, whisperModel);
        const cleaned = cleanWhisperText(res.text);
        if (cleaned && active && hasSpeechInUtterance) {
          send({
            type: 'interim',
            text: cleaned,
            startSec: Number(utteranceStartSec.toFixed(2)),
            endSec: Number(totalAudioSec.toFixed(2)),
          });
        }
      } catch {
        // Ignore transient interim errors
      } finally {
        interimInFlight = false;
      }
    };

    const cleanupSession = async (shouldSave: boolean, overrideTitle?: string) => {
      active = false;
      if (silenceTimer) {
        clearInterval(silenceTimer);
        silenceTimer = null;
      }

      if (engine === 'whisper-local') {
        await flushWhisperUtterance();
      } else if (geminiSession) {
        const leftover = geminiSession.flush();
        if (leftover) {
          emitFinalSegment(leftover, utteranceStartSec, totalAudioSec);
        }
        geminiSession.close();
        geminiSession = null;
      }

      const fullTranscript = getFullTranscript();
      const durationSec = Number(
        Math.max(totalAudioSec, startedAt ? (Date.now() - startedAt) / 1000 : 0).toFixed(2)
      );

      if (shouldSave && fullTranscript) {
        try {
          const saved = await createTranscription({
            title: overrideTitle || sessionTitle || undefined,
            transcript: fullTranscript,
            language,
            detected_languages: detectScriptLanguages(fullTranscript, language),
            engine,
            duration_seconds: durationSec,
            segments,
            notes: `Recorded via ${engine} (${language})`,
            tags: ['realtime', language],
          });
          send({ type: 'session_saved', record: saved });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          send({ type: 'error', message: `Failed to save session: ${msg}` });
        }
      }

      send({
        type: 'stopped',
        fullTranscript,
        durationSeconds: durationSec,
      });
    };

    ws.on('message', async (data, isBinary) => {
      if (!isBinary) {
        let msg: ControlMessage;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          send({ type: 'error', message: 'Invalid JSON control frame.' });
          return;
        }

        if (msg.type === 'ping') {
          send({ type: 'pong' });
          return;
        }

        if (msg.type === 'start') {
          engine = msg.engine === 'gemini-live' ? 'gemini-live' : 'whisper-local';
          language = msg.language || 'multilingual';
          whisperModel = msg.whisperModel;
          sessionTitle = msg.title || '';
          autoSave = Boolean(msg.autoSave);

          audioChunks = [];
          totalUtteranceSamples = 0;
          utteranceStartSec = 0;
          totalAudioSec = 0;
          hasSpeechInUtterance = false;
          segments.length = 0;
          segmentCounter = 0;
          startedAt = Date.now();
          active = true;

          if (silenceTimer) clearInterval(silenceTimer);

          if (engine === 'gemini-live') {
            try {
              geminiSession = new GeminiLiveSession();
              await geminiSession.connect(msg.geminiApiKey, language, {
                onReady: () => {
                  send({ type: 'ready', engine, language });
                },
                onInterim: (text) => {
                  send({
                    type: 'interim',
                    text,
                    startSec: Number(utteranceStartSec.toFixed(2)),
                    endSec: Number(totalAudioSec.toFixed(2)),
                  });
                },
                onFinal: (text) => {
                  emitFinalSegment(text, utteranceStartSec, totalAudioSec);
                  utteranceStartSec = totalAudioSec;
                },
                onError: (message) => {
                  send({ type: 'error', message });
                },
                onClose: () => {
                  if (active) {
                    send({ type: 'info', message: 'Gemini Live session closed.' });
                  }
                },
              });
            } catch (err) {
              active = false;
              const message = err instanceof Error ? err.message : String(err);
              send({ type: 'error', message });
            }
            return;
          }

          // Whisper local streaming mode
          send({ type: 'ready', engine, language });
          whisperService.ensureLoaded(whisperModel).catch((err) => {
            const message = err instanceof Error ? err.message : String(err);
            send({ type: 'error', message });
          });

          silenceTimer = setInterval(() => {
            if (!active) return;
            if (hasSpeechInUtterance && Date.now() - lastSpeechAt >= SILENCE_COMMIT_MS) {
              void flushWhisperUtterance();
            }
          }, 250);

          return;
        }

        if (msg.type === 'commit') {
          if (engine === 'whisper-local') {
            await flushWhisperUtterance();
          } else if (geminiSession) {
            const flushed = geminiSession.flush();
            if (flushed) emitFinalSegment(flushed, utteranceStartSec, totalAudioSec);
          }
          return;
        }

        if (msg.type === 'stop') {
          await cleanupSession(msg.save ?? autoSave, msg.title);
          return;
        }

        return;
      }

      if (!active) return;

      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (buffer.length < 2) return;

      const chunkSamples = Math.floor(buffer.length / 2);
      totalAudioSec += chunkSamples / SAMPLE_RATE;

      if (engine === 'gemini-live') {
        geminiSession?.sendPcm16(buffer);
        return;
      }

      const floatSamples = pcm16BufferToFloat32(buffer);
      const rms = computeRms(floatSamples);

      if (rms >= SPEECH_RMS_THRESHOLD) {
        if (!hasSpeechInUtterance) {
          utteranceStartSec = Math.max(0, totalAudioSec - chunkSamples / SAMPLE_RATE);
        }
        hasSpeechInUtterance = true;
        lastSpeechAt = Date.now();
      }

      if (hasSpeechInUtterance) {
        audioChunks.push(floatSamples);
        totalUtteranceSamples += floatSamples.length;

        if (totalUtteranceSamples >= SAMPLE_RATE * MAX_UTTERANCE_SECONDS) {
          await flushWhisperUtterance();
        } else {
          void runWhisperInterim();
        }
      }
    });

    ws.on('close', () => {
      unsubscribeWhisper();
      if (silenceTimer) {
        clearInterval(silenceTimer);
        silenceTimer = null;
      }
      geminiSession?.close();
      geminiSession = null;
    });
  });

  return wss;
}
