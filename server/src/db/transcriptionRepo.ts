import { getDb } from './index.js';
import type {
  CreateTranscriptionInput,
  TranscriptSegment,
  TranscriptionRecord,
  UpdateTranscriptionInput,
} from '../types.js';
import { buildAutoTitle, detectScriptLanguages } from '../utils/languageDetect.js';

function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeRow(row: Record<string, unknown>): TranscriptionRecord {
  return {
    id: Number(row.id),
    title: String(row.title ?? ''),
    transcript: String(row.transcript ?? ''),
    language: String(row.language ?? 'multilingual'),
    detected_languages: parseJsonArray<string>(row.detected_languages),
    engine: String(row.engine ?? 'whisper-local'),
    duration_seconds: Number(row.duration_seconds ?? 0),
    segments: parseJsonArray<TranscriptSegment>(row.segments),
    notes: String(row.notes ?? ''),
    tags: parseJsonArray<string>(row.tags),
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date().toISOString()),
    updated_at:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at ?? new Date().toISOString()),
  };
}

export interface ListTranscriptionsFilter {
  search?: string;
  language?: string;
  engine?: string;
  limit?: number;
  offset?: number;
}

export async function listTranscriptions(filter: ListTranscriptionsFilter = {}) {
  const db = await getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filter.search && filter.search.trim()) {
    params.push(`%${filter.search.trim()}%`);
    const idx = params.length;
    conditions.push(`(title ILIKE $${idx} OR transcript ILIKE $${idx} OR notes ILIKE $${idx})`);
  }

  if (filter.language && filter.language !== 'all') {
    params.push(filter.language);
    const idx = params.length;
    conditions.push(`language = $${idx}`);
  }

  if (filter.engine && filter.engine !== 'all') {
    params.push(filter.engine);
    const idx = params.length;
    conditions.push(`engine = $${idx}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(filter.limit) || 50, 1), 200);
  const offset = Math.max(Number(filter.offset) || 0, 0);

  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM transcriptions ${whereClause}`,
    params
  );

  const listParams = [...params, limit, offset];
  const rowsRes = await db.query(
    `SELECT * FROM transcriptions ${whereClause}
     ORDER BY created_at DESC, id DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: rowsRes.rows.map(normalizeRow),
    total: Number(countRes.rows[0]?.count ?? 0),
  };
}

export async function getTranscriptionStats() {
  const db = await getDb();
  const summaryRes = await db.query<{
    total_count: string;
    total_duration: string;
    multilingual_count: string;
  }>(`
    SELECT
      COUNT(*)::text AS total_count,
      COALESCE(SUM(duration_seconds), 0)::text AS total_duration,
      COUNT(*) FILTER (WHERE jsonb_array_length(detected_languages) > 1 OR language IN ('multilingual', 'hinglish'))::text AS multilingual_count
    FROM transcriptions
  `);

  const engineRes = await db.query<{ engine: string; count: string }>(`
    SELECT engine, COUNT(*)::text AS count
    FROM transcriptions
    GROUP BY engine
    ORDER BY COUNT(*) DESC
  `);

  const summary = summaryRes.rows[0];
  return {
    totalCount: Number(summary?.total_count ?? 0),
    totalDurationSeconds: Number(summary?.total_duration ?? 0),
    multilingualCount: Number(summary?.multilingual_count ?? 0),
    byEngine: engineRes.rows.map((r) => ({
      engine: r.engine,
      count: Number(r.count),
    })),
  };
}

export async function getTranscriptionById(id: number): Promise<TranscriptionRecord | null> {
  const db = await getDb();
  const res = await db.query('SELECT * FROM transcriptions WHERE id = $1', [id]);
  if (res.rows.length === 0) return null;
  return normalizeRow(res.rows[0]);
}

export async function createTranscription(
  input: CreateTranscriptionInput
): Promise<TranscriptionRecord> {
  const db = await getDb();
  const transcript = input.transcript.trim();
  const language = (input.language || 'multilingual').trim();
  const title = (input.title || '').trim() || buildAutoTitle(transcript);
  const detected =
    input.detected_languages && input.detected_languages.length > 0
      ? input.detected_languages
      : detectScriptLanguages(transcript, language);
  const engine = (input.engine || 'whisper-local').trim();
  const duration = Number(input.duration_seconds) || 0;
  const segments = input.segments ?? [];
  const notes = (input.notes || '').trim();
  const tags = input.tags ?? [];

  const res = await db.query(
    `INSERT INTO transcriptions
      (title, transcript, language, detected_languages, engine, duration_seconds, segments, notes, tags)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9::jsonb)
     RETURNING *`,
    [
      title,
      transcript,
      language,
      JSON.stringify(detected),
      engine,
      duration,
      JSON.stringify(segments),
      notes,
      JSON.stringify(tags),
    ]
  );

  return normalizeRow(res.rows[0]);
}

export async function updateTranscription(
  id: number,
  input: UpdateTranscriptionInput
): Promise<TranscriptionRecord | null> {
  const existing = await getTranscriptionById(id);
  if (!existing) return null;

  const db = await getDb();
  const nextTitle = input.title !== undefined ? input.title.trim() || existing.title : existing.title;
  const nextTranscript =
    input.transcript !== undefined ? input.transcript.trim() : existing.transcript;
  const nextLanguage = input.language !== undefined ? input.language.trim() : existing.language;
  const nextDetected =
    input.detected_languages !== undefined
      ? input.detected_languages
      : input.transcript !== undefined
        ? detectScriptLanguages(nextTranscript, nextLanguage)
        : existing.detected_languages;
  const nextNotes = input.notes !== undefined ? input.notes : existing.notes;
  const nextTags = input.tags !== undefined ? input.tags : existing.tags;
  const nextSegments = input.segments !== undefined ? input.segments : existing.segments;
  const nextDuration =
    input.duration_seconds !== undefined
      ? Number(input.duration_seconds) || 0
      : existing.duration_seconds;

  const res = await db.query(
    `UPDATE transcriptions
     SET title = $1,
         transcript = $2,
         language = $3,
         detected_languages = $4::jsonb,
         notes = $5,
         tags = $6::jsonb,
         segments = $7::jsonb,
         duration_seconds = $8,
         updated_at = NOW()
     WHERE id = $9
     RETURNING *`,
    [
      nextTitle,
      nextTranscript,
      nextLanguage,
      JSON.stringify(nextDetected),
      nextNotes,
      JSON.stringify(nextTags),
      JSON.stringify(nextSegments),
      nextDuration,
      id,
    ]
  );

  return res.rows.length > 0 ? normalizeRow(res.rows[0]) : null;
}

export async function deleteTranscription(id: number): Promise<boolean> {
  const db = await getDb();
  const res = await db.query('DELETE FROM transcriptions WHERE id = $1 RETURNING id', [id]);
  return res.rows.length > 0;
}

export async function deleteTranscriptionsBulk(ids: number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const db = await getDb();
  const cleanIds = ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
  if (cleanIds.length === 0) return 0;

  const placeholders = cleanIds.map((_, idx) => `$${idx + 1}`).join(', ');
  const res = await db.query(
    `DELETE FROM transcriptions WHERE id IN (${placeholders}) RETURNING id`,
    cleanIds
  );
  return res.rows.length;
}
