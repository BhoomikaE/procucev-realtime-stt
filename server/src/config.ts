import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../..');

export const config = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  pgliteDataDir: process.env.PGLITE_DATA_DIR
    ? path.resolve(ROOT_DIR, process.env.PGLITE_DATA_DIR)
    : path.resolve(ROOT_DIR, 'data/pglite'),
  whisperModel: (process.env.WHISPER_MODEL || 'Xenova/whisper-base').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiLiveModel: (
    process.env.GEMINI_LIVE_MODEL || 'gemini-2.5-flash-native-audio-preview-12-2025'
  ).trim(),
};
