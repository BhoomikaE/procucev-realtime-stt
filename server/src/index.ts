import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import { config, ROOT_DIR } from './config.js';
import { getDb } from './db/index.js';
import { transcriptionsRouter } from './routes/transcriptions.js';
import { whisperService } from './services/stt/whisperService.js';
import { attachTranscriptionWebSocket } from './ws/transcribeSocket.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function createAppServer() {
  const db = await getDb();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({
        ok: true,
        dbDriver: db.driver,
        whisper: whisperService.state,
        geminiConfigured: Boolean(config.geminiApiKey),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/stt/status', (_req, res) => {
    res.json({
      whisper: whisperService.state,
      geminiConfigured: Boolean(config.geminiApiKey),
      geminiLiveModel: config.geminiLiveModel,
      supportedEngines: [
        {
          id: 'whisper-local',
          name: 'Self-Hosted OpenAI Whisper (ONNX)',
          type: 'open-source',
          description:
            'Runs multilingual Whisper locally on your Node.js server via Transformers.js (Hindi, English, Hinglish).',
          ready: whisperService.state.status === 'ready',
        },
        {
          id: 'gemini-live',
          name: 'Gemini Live API',
          type: 'cloud-realtime',
          description:
            'Bi-directional low-latency streaming transcription with automatic multilingual Hindi + English detection.',
          ready: Boolean(config.geminiApiKey),
        },
        {
          id: 'web-speech',
          name: 'Browser Web Speech API',
          type: 'browser-native',
          description:
            'Instant zero-download browser speech recognition (en-IN / hi-IN) with PostgreSQL persistence.',
          ready: true,
        },
      ],
    });
  });

  app.post('/api/stt/preload', async (req, res) => {
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;
    whisperService.ensureLoaded(model).catch(() => undefined);
    res.json({ started: true, state: whisperService.state });
  });

  app.use('/api/transcriptions', transcriptionsRouter);

  // Serve built React client in production
  const clientDistDir = path.resolve(ROOT_DIR, 'dist/client');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use(
    (
      err: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('[API Error]', err);
      res.status(err.status || 500).json({
        error: err.message || 'Internal Server Error',
      });
    }
  );

  const server = http.createServer(app);
  attachTranscriptionWebSocket(server);

  return { app, server, db };
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  createAppServer()
    .then(({ server }) => {
      server.listen(config.port, () => {
        console.log(`[Server] Listening on http://localhost:${config.port}`);
      });
    })
    .catch((err) => {
      console.error('[Server] Startup failed:', err);
      process.exit(1);
    });
}
