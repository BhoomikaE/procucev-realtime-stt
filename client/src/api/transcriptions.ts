import type {
  HealthResponse,
  TranscriptionRecord,
  TranscriptionStats,
  TranscriptSegment,
} from '../types';

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error('Failed to fetch server health');
  return res.json();
}

export async function preloadWhisperModel(model?: string): Promise<void> {
  const res = await fetch('/api/stt/preload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  });
  if (!res.ok) throw new Error('Failed to trigger model preload');
}

export async function fetchTranscriptions(params: {
  search?: string;
  language?: string;
  engine?: string;
}): Promise<{
  items: TranscriptionRecord[];
  total: number;
  stats: TranscriptionStats;
}> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.language && params.language !== 'all') qs.set('language', params.language);
  if (params.engine && params.engine !== 'all') qs.set('engine', params.engine);

  const res = await fetch(`/api/transcriptions?${qs.toString()}`);
  if (!res.ok) throw new Error('Failed to load transcriptions');
  return res.json();
}

export async function createTranscriptionApi(payload: {
  title?: string;
  transcript: string;
  language?: string;
  detected_languages?: string[];
  engine?: string;
  duration_seconds?: number;
  segments?: TranscriptSegment[];
  notes?: string;
  tags?: string[];
}): Promise<TranscriptionRecord> {
  const res = await fetch('/api/transcriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to create transcription');
  }
  return res.json();
}

export async function updateTranscriptionApi(
  id: number,
  payload: {
    title?: string;
    transcript?: string;
    language?: string;
    notes?: string;
    tags?: string[];
  }
): Promise<TranscriptionRecord> {
  const res = await fetch(`/api/transcriptions/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update transcription');
  }
  return res.json();
}

export async function deleteTranscriptionApi(id: number): Promise<void> {
  const res = await fetch(`/api/transcriptions/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete transcription');
}

export async function deleteTranscriptionsBulkApi(ids: number[]): Promise<{ deletedCount: number }> {
  const res = await fetch('/api/transcriptions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error('Failed to delete selected transcriptions');
  return res.json();
}

export async function seedSampleTranscriptionsApi(): Promise<{
  createdCount: number;
  items: TranscriptionRecord[];
}> {
  const res = await fetch('/api/transcriptions/seed', { method: 'POST' });
  if (!res.ok) throw new Error('Failed to seed sample transcriptions');
  return res.json();
}

export async function uploadAudioFileApi(
  file: File,
  language: string,
  title?: string
): Promise<TranscriptionRecord> {
  const formData = new FormData();
  formData.append('audio', file);
  formData.append('language', language);
  if (title) formData.append('title', title);

  const res = await fetch('/api/transcriptions/upload', {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to transcribe uploaded audio file');
  }
  return res.json();
}
