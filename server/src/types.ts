export type SttEngine = 'whisper-local' | 'gemini-live' | 'web-speech' | 'manual';

export type LanguageMode = 'multilingual' | 'hi' | 'en' | 'hinglish';

export interface TranscriptSegment {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  language?: string;
  isFinal: boolean;
  confidence?: number;
  createdAt: string;
}

export interface TranscriptionRecord {
  id: number;
  title: string;
  transcript: string;
  language: LanguageMode | string;
  detected_languages: string[];
  engine: SttEngine | string;
  duration_seconds: number;
  segments: TranscriptSegment[];
  notes: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface CreateTranscriptionInput {
  title?: string;
  transcript: string;
  language?: string;
  detected_languages?: string[];
  engine?: string;
  duration_seconds?: number;
  segments?: TranscriptSegment[];
  notes?: string;
  tags?: string[];
}

export interface UpdateTranscriptionInput {
  title?: string;
  transcript?: string;
  language?: string;
  detected_languages?: string[];
  notes?: string;
  tags?: string[];
  segments?: TranscriptSegment[];
  duration_seconds?: number;
}
