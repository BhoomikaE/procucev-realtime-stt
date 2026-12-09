import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  LanguageMode,
  SttEngine,
  TranscriptSegment,
  TranscriptionRecord,
  WhisperState,
} from '../types';
import { createTranscriptionApi } from '../api/transcriptions';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function downsampleTo16kPcm16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(input.length / ratio);
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return out;
}

export interface UseRealtimeOptions {
  onSaved?: (record: TranscriptionRecord) => void;
  onWhisperStateChange?: (state: WhisperState) => void;
}

export function useRealtimeTranscription(options: UseRealtimeOptions = {}) {
  const [isRecording, setIsRecording] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [engine, setEngine] = useState<SttEngine>('whisper-local');
  const [language, setLanguage] = useState<LanguageMode>('multilingual');
  const [whisperModel, setWhisperModel] = useState('Xenova/whisper-base');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [autoSave, setAutoSave] = useState(true);
  const [sessionTitle, setSessionTitle] = useState('');

  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interimText, setInterimText] = useState('');
  const [detectedLanguages, setDetectedLanguages] = useState<string[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(Array(24).fill(4));
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('Ready to transcribe in real-time');
  const [isSaving, setIsSaving] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const segmentsRef = useRef<TranscriptSegment[]>([]);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  const fullTranscript = segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ');

  const teardownAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setAudioLevels(Array(24).fill(4));
  }, []);

  useEffect(() => {
    return () => {
      teardownAudio();
      wsRef.current?.close();
    };
  }, [teardownAudio]);

  const startVisualizer = useCallback((ctx: AudioContext, source: MediaStreamAudioSourceNode) => {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const update = () => {
      analyser.getByteFrequencyData(data);
      const bars: number[] = [];
      for (let i = 0; i < 24; i++) {
        const val = data[i % data.length] || 0;
        bars.push(Math.max(4, Math.min(100, Math.round((val / 255) * 100))));
      }
      setAudioLevels(bars);
      rafRef.current = requestAnimationFrame(update);
    };
    rafRef.current = requestAnimationFrame(update);
  }, []);

  const startRecording = useCallback(async () => {
    setError(null);
    setInterimText('');
    setIsConnecting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      startVisualizer(audioCtx, source);

      startedAtRef.current = Date.now();
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 500);

      if (engine === 'web-speech') {
        const win = window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        };
        const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
        if (!SpeechRec) {
          throw new Error(
            'Web Speech API is not supported in this browser. Switch to Self-Hosted Whisper or Gemini Live.'
          );
        }

        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';

        rec.onresult = (event) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            const transcriptPiece = result[0]?.transcript?.trim() || '';
            if (!transcriptPiece) continue;

            if (result.isFinal) {
              const nowSec = Number(((Date.now() - startedAtRef.current) / 1000).toFixed(2));
              const newSeg: TranscriptSegment = {
                id: `ws-${Date.now()}-${i}`,
                text: transcriptPiece,
                startSec: Math.max(0, Number((nowSec - 2).toFixed(2))),
                endSec: nowSec,
                isFinal: true,
                createdAt: new Date().toISOString(),
              };
              setSegments((prev) => [...prev, newSeg]);
              setInterimText('');
            } else {
              interim += `${transcriptPiece} `;
            }
          }
          if (interim) {
            setInterimText(interim.trim());
          }
        };

        rec.onerror = (ev) => {
          if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
            setError(`Browser Speech API error: ${ev.error}`);
          }
        };

        rec.onend = () => {
          if (speechRecRef.current === rec) {
            try {
              rec.start();
            } catch {
              // ignore restart race
            }
          }
        };

        speechRecRef.current = rec;
        rec.start();
        setIsConnecting(false);
        setIsRecording(true);
        setStatusMessage(`Listening with Browser Web Speech (${rec.lang})...`);
        return;
      }

      // WebSocket streaming for Whisper Local or Gemini Live
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/transcribe`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          reject(new Error('WebSocket connection timed out.'));
        }, 12000);

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'start',
              engine,
              language,
              whisperModel,
              geminiApiKey: geminiApiKey.trim() || undefined,
              title: sessionTitle.trim() || undefined,
              autoSave,
            })
          );
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data));
            if (msg.type === 'ready') {
              window.clearTimeout(timeout);
              resolve();
              setStatusMessage(
                engine === 'gemini-live'
                  ? 'Connected to Gemini Live API — speak in Hindi, English, or Hinglish...'
                  : `Streaming to Self-Hosted Whisper (${whisperModel})...`
              );
            } else if (msg.type === 'model_status') {
              options.onWhisperStateChange?.(msg as WhisperState);
              if (msg.message) setStatusMessage(msg.message);
            } else if (msg.type === 'interim') {
              setInterimText(msg.text || '');
            } else if (msg.type === 'final') {
              if (msg.segment) {
                setSegments((prev) => [...prev, msg.segment]);
              }
              setInterimText('');
              if (Array.isArray(msg.detectedLanguages)) {
                setDetectedLanguages(msg.detectedLanguages);
              }
            } else if (msg.type === 'session_saved' && msg.record) {
              options.onSaved?.(msg.record);
              setStatusMessage('Session saved to PostgreSQL.');
            } else if (msg.type === 'error') {
              window.clearTimeout(timeout);
              setError(msg.message || 'Transcription error');
              reject(new Error(msg.message || 'Transcription error'));
            }
          } catch {
            // ignore parse errors
          }
        };

        ws.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error('WebSocket connection error'));
        };
      });

      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const inputData = e.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16kPcm16(inputData, audioCtx.sampleRate);
        ws.send(pcm16.buffer);
      };
      source.connect(processor);
      processor.connect(audioCtx.destination);

      setIsConnecting(false);
      setIsRecording(true);
    } catch (err) {
      teardownAudio();
      wsRef.current?.close();
      wsRef.current = null;
      setIsConnecting(false);
      setIsRecording(false);
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setStatusMessage('Ready');
    }
  }, [
    autoSave,
    engine,
    geminiApiKey,
    language,
    options,
    sessionTitle,
    startVisualizer,
    teardownAudio,
    whisperModel,
  ]);

  const stopRecording = useCallback(async () => {
    setIsRecording(false);
    setInterimText('');
    const finalElapsed = startedAtRef.current
      ? Number(((Date.now() - startedAtRef.current) / 1000).toFixed(2))
      : elapsedSec;

    if (engine === 'web-speech') {
      teardownAudio();
      const text = segmentsRef.current.map((s) => s.text).join(' ').trim();
      if (autoSave && text) {
        setIsSaving(true);
        try {
          const saved = await createTranscriptionApi({
            title: sessionTitle.trim() || undefined,
            transcript: text,
            language,
            engine: 'web-speech',
            duration_seconds: finalElapsed,
            segments: segmentsRef.current,
            notes: `Recorded via Browser Web Speech (${language})`,
            tags: ['realtime', language],
          });
          options.onSaved?.(saved);
          setStatusMessage('Saved transcript to PostgreSQL.');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to save transcript');
        } finally {
          setIsSaving(false);
        }
      } else {
        setStatusMessage('Recording stopped.');
      }
      return;
    }

    teardownAudio();
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      setStatusMessage(autoSave ? 'Finalizing & saving to PostgreSQL...' : 'Finalizing...');
      ws.send(
        JSON.stringify({
          type: 'stop',
          save: autoSave,
          title: sessionTitle.trim() || undefined,
        })
      );
      window.setTimeout(() => {
        if (wsRef.current === ws) {
          ws.close();
          wsRef.current = null;
        }
      }, 4000);
    }
  }, [autoSave, elapsedSec, engine, language, options, sessionTitle, teardownAudio]);

  const saveCurrentManually = useCallback(async () => {
    const text = fullTranscript.trim();
    if (!text) return;
    setIsSaving(true);
    setError(null);
    try {
      const saved = await createTranscriptionApi({
        title: sessionTitle.trim() || undefined,
        transcript: text,
        language,
        detected_languages: detectedLanguages,
        engine,
        duration_seconds: elapsedSec,
        segments,
        notes: `Saved manually from Live Studio (${engine})`,
        tags: ['realtime', language],
      });
      options.onSaved?.(saved);
      setStatusMessage('Saved transcript to PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transcript');
    } finally {
      setIsSaving(false);
    }
  }, [
    detectedLanguages,
    elapsedSec,
    engine,
    fullTranscript,
    language,
    options,
    segments,
    sessionTitle,
  ]);

  const clearSession = useCallback(() => {
    setSegments([]);
    setInterimText('');
    setDetectedLanguages([]);
    setElapsedSec(0);
    setError(null);
    setStatusMessage('Ready to transcribe in real-time');
  }, []);

  return {
    isRecording,
    isConnecting,
    isSaving,
    engine,
    setEngine,
    language,
    setLanguage,
    whisperModel,
    setWhisperModel,
    geminiApiKey,
    setGeminiApiKey,
    autoSave,
    setAutoSave,
    sessionTitle,
    setSessionTitle,
    segments,
    interimText,
    fullTranscript,
    detectedLanguages,
    elapsedSec,
    audioLevels,
    error,
    setError,
    statusMessage,
    startRecording,
    stopRecording,
    saveCurrentManually,
    clearSession,
  };
}
