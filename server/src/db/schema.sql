CREATE TABLE IF NOT EXISTS transcriptions (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  transcript TEXT NOT NULL,
  language VARCHAR(64) NOT NULL DEFAULT 'multilingual',
  detected_languages JSONB NOT NULL DEFAULT '[]'::jsonb,
  engine VARCHAR(64) NOT NULL DEFAULT 'whisper-local',
  duration_seconds NUMERIC(10, 2) NOT NULL DEFAULT 0,
  segments JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transcriptions_created_at
  ON transcriptions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transcriptions_language
  ON transcriptions (language);

CREATE INDEX IF NOT EXISTS idx_transcriptions_engine
  ON transcriptions (engine);
