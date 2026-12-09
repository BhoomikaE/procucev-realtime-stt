import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import {
  createTranscription,
  deleteTranscription,
  deleteTranscriptionsBulk,
  getTranscriptionById,
  getTranscriptionStats,
  listTranscriptions,
  updateTranscription,
} from '../db/transcriptionRepo.js';
import { whisperService } from '../services/stt/whisperService.js';
import { detectScriptLanguages } from '../utils/languageDetect.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max
});

const SAMPLE_TRANSCRIPTIONS = [
  {
    title: 'Client Standup — Hinglish Product Sync',
    transcript:
      'Namaste team! Aaj ka sprint review 4 PM ko schedule hai. Please make sure ki API integration aur PostgreSQL schema tests complete ho jayein before demo.',
    language: 'hinglish',
    detected_languages: ['Hindi', 'English', 'Hinglish'],
    engine: 'whisper-local',
    duration_seconds: 14.5,
    notes: 'Daily engineering standup discussing sprint review and DB tests.',
    tags: ['standup', 'hinglish', 'engineering'],
    segments: [
      {
        id: 'seg-1',
        text: 'Namaste team! Aaj ka sprint review 4 PM ko schedule hai.',
        startSec: 0,
        endSec: 6.2,
        language: 'Hinglish',
        isFinal: true,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'seg-2',
        text: 'Please make sure ki API integration aur PostgreSQL schema tests complete ho jayein before demo.',
        startSec: 6.2,
        endSec: 14.5,
        language: 'Hinglish',
        isFinal: true,
        createdAt: new Date().toISOString(),
      },
    ],
  },
  {
    title: 'Customer Support Call — Order Status (Hindi + English)',
    transcript:
      'नमस्ते सर, आपका order number 4821 dispatch हो चुका है। Tomorrow morning 11 AM तक delivery executive आपके address पर पहुंच जाएगा।',
    language: 'multilingual',
    detected_languages: ['Hindi', 'English', 'Hinglish'],
    engine: 'gemini-live',
    duration_seconds: 11.8,
    notes: 'Multilingual Devanagari + English support update.',
    tags: ['support', 'hindi', 'logistics'],
    segments: [
      {
        id: 'seg-1',
        text: 'नमस्ते सर, आपका order number 4821 dispatch हो चुका है।',
        startSec: 0,
        endSec: 5.5,
        language: 'Hindi/English',
        isFinal: true,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'seg-2',
        text: 'Tomorrow morning 11 AM तक delivery executive आपके address पर पहुंच जाएगा।',
        startSec: 5.5,
        endSec: 11.8,
        language: 'Hindi/English',
        isFinal: true,
        createdAt: new Date().toISOString(),
      },
    ],
  },
  {
    title: 'Architecture Notes — Real-Time Audio Pipeline',
    transcript:
      'We capture 16kHz mono PCM audio in the browser using AudioWorklet, stream frames over WebSockets to Node.js, and store finalized multilingual segments in PostgreSQL.',
    language: 'en',
    detected_languages: ['English'],
    engine: 'whisper-local',
    duration_seconds: 12.2,
    notes: 'Technical voice memo explaining streaming architecture.',
    tags: ['architecture', 'websocket', 'audio'],
    segments: [
      {
        id: 'seg-1',
        text: 'We capture 16kHz mono PCM audio in the browser using AudioWorklet, stream frames over WebSockets to Node.js, and store finalized multilingual segments in PostgreSQL.',
        startSec: 0,
        endSec: 12.2,
        language: 'English',
        isFinal: true,
        createdAt: new Date().toISOString(),
      },
    ],
  },
];

export const transcriptionsRouter = Router();

transcriptionsRouter.get('/', async (req, res, next) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const language = typeof req.query.language === 'string' ? req.query.language : undefined;
    const engine = typeof req.query.engine === 'string' ? req.query.engine : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const offset = req.query.offset ? Number(req.query.offset) : 0;

    const [listResult, stats] = await Promise.all([
      listTranscriptions({ search, language, engine, limit, offset }),
      getTranscriptionStats(),
    ]);

    res.json({
      items: listResult.items,
      total: listResult.total,
      stats,
    });
  } catch (err) {
    next(err);
  }
});

transcriptionsRouter.get('/stats', async (_req, res, next) => {
  try {
    const stats = await getTranscriptionStats();
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

transcriptionsRouter.post('/seed', async (_req, res, next) => {
  try {
    const created = [];
    for (const sample of SAMPLE_TRANSCRIPTIONS) {
      created.push(await createTranscription(sample));
    }
    res.status(201).json({ createdCount: created.length, items: created });
  } catch (err) {
    next(err);
  }
});

transcriptionsRouter.post('/upload', upload.single('audio'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Audio WAV file is required in field "audio".' });
      return;
    }

    const language =
      typeof req.body?.language === 'string' ? req.body.language : 'multilingual';
    const title = typeof req.body?.title === 'string' ? req.body.title : req.file.originalname;
    const saveToDb = req.body?.save !== 'false';

    const { samples, durationSeconds } = whisperService.decodeWavToFloat32(req.file.buffer);
    const result = await whisperService.transcribeFloat32(samples, language);
    const detected = detectScriptLanguages(result.text, language);

    const segments = (result.chunks || []).map((c, idx) => ({
      id: `upload-${Date.now()}-${idx}`,
      text: c.text.trim(),
      startSec: c.timestamp?.[0] ?? 0,
      endSec: c.timestamp?.[1] ?? durationSeconds,
      isFinal: true,
      createdAt: new Date().toISOString(),
    }));

    if (!saveToDb) {
      res.json({
        title,
        transcript: result.text,
        language,
        detected_languages: detected,
        duration_seconds: durationSeconds,
        segments,
      });
      return;
    }

    const saved = await createTranscription({
      title,
      transcript: result.text || '(No speech detected in audio file)',
      language,
      detected_languages: detected,
      engine: 'whisper-local',
      duration_seconds: durationSeconds,
      segments,
      notes: `Uploaded audio file: ${req.file.originalname}`,
      tags: ['upload', 'wav'],
    });

    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
});

transcriptionsRouter.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid transcription id.' });
      return;
    }

    const item = await getTranscriptionById(id);
    if (!item) {
      res.status(404).json({ error: 'Transcription not found.' });
      return;
    }

    res.json(item);
  } catch (err) {
    next(err);
  }
});

transcriptionsRouter.post('/', async (req, res, next) => {
  try {
    const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript : '';
    if (!transcript.trim()) {
      res.status(400).json({ error: 'Field "transcript" is required and cannot be empty.' });
      return;
    }

    const created = await createTranscription({
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      transcript,
      language: typeof req.body?.language === 'string' ? req.body.language : 'multilingual',
      detected_languages: Array.isArray(req.body?.detected_languages)
        ? req.body.detected_languages
        : undefined,
      engine: typeof req.body?.engine === 'string' ? req.body.engine : 'manual',
      duration_seconds: Number(req.body?.duration_seconds) || 0,
      segments: Array.isArray(req.body?.segments) ? req.body.segments : [],
      notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      tags: Array.isArray(req.body?.tags) ? req.body.tags : [],
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

const handleUpdateTranscription: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid transcription id.' });
      return;
    }

    if (req.body?.transcript !== undefined && !String(req.body.transcript).trim()) {
      res.status(400).json({ error: 'Transcript cannot be empty.' });
      return;
    }

    const updated = await updateTranscription(id, {
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      transcript: typeof req.body?.transcript === 'string' ? req.body.transcript : undefined,
      language: typeof req.body?.language === 'string' ? req.body.language : undefined,
      detected_languages: Array.isArray(req.body?.detected_languages)
        ? req.body.detected_languages
        : undefined,
      notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
      tags: Array.isArray(req.body?.tags) ? req.body.tags : undefined,
      segments: Array.isArray(req.body?.segments) ? req.body.segments : undefined,
      duration_seconds:
        req.body?.duration_seconds !== undefined ? Number(req.body.duration_seconds) : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Transcription not found.' });
      return;
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
};

transcriptionsRouter.patch('/:id', handleUpdateTranscription);
transcriptionsRouter.put('/:id', handleUpdateTranscription);

transcriptionsRouter.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid transcription id.' });
      return;
    }

    const deleted = await deleteTranscription(id);
    if (!deleted) {
      res.status(404).json({ error: 'Transcription not found.' });
      return;
    }

    res.json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
});

transcriptionsRouter.delete('/', async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const deletedCount = await deleteTranscriptionsBulk(ids);
    res.json({ deletedCount });
  } catch (err) {
    next(err);
  }
});
