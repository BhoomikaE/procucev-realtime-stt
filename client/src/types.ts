export type SttEngine = 'whisper-local' | 'gemini-live' | 'web-speech' | 'manual';

export type LanguageMode = 'multilingual' | 'hinglish' | 'hi' | 'en';

export interface TranscriptSegment {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  language?: string;
  isFinal: boolean;
  createdAt: string;
}

export interface TranscriptionRecord {
  id: number;
  title: string;
  transcript: string;
  language: string;
  detected_languages: string[];
  engine: string;
  duration_seconds: number;
  segments: TranscriptSegment[];
  notes: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface TranscriptionStats {
  totalCount: number;
  totalDurationSeconds: number;
  multilingualCount: number;
  byEngine: Array<{ engine: string; count: number }>;
}

export interface WhisperState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  model: string;
  progress: number;
  message: string;
  error?: string;
}

export interface HealthResponse {
  ok: boolean;
  dbDriver: 'postgres' | 'pglite';
  whisper: WhisperState;
  geminiConfigured: boolean;
  timestamp: string;
}
