# VaaniStream — Real-Time Multilingual Speech-to-Text (Hindi + English / Hinglish)

Full-stack real-time Speech-to-Text web application built for the **Procucev AI Tech Hiring Assignment**. It supports real-time multilingual transcription (Hindi, English, and code-switched Hinglish) using a **self-hosted open-source Whisper ONNX service**, optional **Gemini Live API** streaming, and **Browser Web Speech API** fallback, backed by **PostgreSQL** with a full CRUD dashboard.

---

## Features

- **Real-Time Multilingual Transcription**:
  - **Self-Hosted Open-Source Whisper (`@huggingface/transformers`)**: Runs ONNX Whisper (`whisper-tiny`, `whisper-base`, `whisper-small`) directly inside the Node.js backend with energy-based Voice Activity Detection (VAD), periodic interim captions, and finalized timestamped segments.
  - **Gemini Live API (`@google/genai`)**: Bi-directional low-latency WebSocket audio streaming (`16kHz PCM16`) with automatic multilingual transcription.
  - **Browser Web Speech API**: Zero-download fallback (`en-IN` / `hi-IN`) with database persistence.
  - **Pre-Recorded `.WAV` Upload**: Upload `.wav` files to transcribe via self-hosted Whisper and store in PostgreSQL.
- **PostgreSQL Persistence & Full CRUD Dashboard**:
  - **Create**: Auto-save live sessions on stop, manual entry creation, `.wav` upload, or one-click demo seeding.
  - **Read**: Live search (`ILIKE`), language & engine filters, summary statistics, and segment-by-segment inspection modal.
  - **Update**: Edit title, transcript text, language mode, notes, and tags (`PATCH /api/transcriptions/:id`).
  - **Delete**: Single-record deletion with confirmation and bulk deletion (`DELETE /api/transcriptions`).
- **Extras**:
  - **Live Audio Waveform** driven by Web Audio `AnalyserNode`.
  - **Text-to-Speech (TTS) Read-Aloud** for saved transcripts (`hi-IN` / `en-IN`).
  - **Export** transcripts as `.txt` or `.srt` subtitle files.
  - **Zero-Config Local PostgreSQL**: Uses embedded **PGlite** automatically when `DATABASE_URL` is omitted, and switches seamlessly to external **PostgreSQL** (`pg`) when `DATABASE_URL` is configured.

---

## Tech Stack

- **Backend**: Node.js, Express, WebSocket (`ws`), TypeScript
- **AI / Speech-to-Text**: `@huggingface/transformers` (Whisper ONNX), `@google/genai` (Gemini Live API), `wavefile`
- **Database**: PostgreSQL (`pg` driver in production / `@electric-sql/pglite` embedded PostgreSQL for local zero-setup)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons

---

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional)
```bash
cp .env.example .env
```
- Leave `DATABASE_URL` empty to use embedded PostgreSQL (`./data/pglite`) automatically, or set `DATABASE_URL=postgresql://...` to connect to an external PostgreSQL database.
- Optionally set `GEMINI_API_KEY` if you want to use Gemini Live API without pasting a key in the UI.

### 3. Run in Development
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend & WebSocket: `http://localhost:4000`

### 4. Production Build & Start
```bash
npm run build
npm start
```

### 5. Run Automated Tests
```bash
npm test
```

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server health, DB driver (`postgres` or `pglite`), Whisper & Gemini status |
| `GET` | `/api/stt/status` | Supported STT engines and model status |
| `POST` | `/api/stt/preload` | Preload Whisper ONNX weights in background |
| `GET` | `/api/transcriptions` | List/search/filter transcriptions (`search`, `language`, `engine`) + stats |
| `GET` | `/api/transcriptions/:id` | Fetch single transcription with segments |
| `POST` | `/api/transcriptions` | Create a transcription record |
| `POST` | `/api/transcriptions/upload` | Upload `.wav` audio and transcribe via Whisper |
| `POST` | `/api/transcriptions/seed` | Seed 3 multilingual Hindi/English/Hinglish sample records |
| `PATCH` / `PUT` | `/api/transcriptions/:id` | Update title, transcript, language, notes, tags |
| `DELETE` | `/api/transcriptions/:id` | Delete a single record |
| `DELETE` | `/api/transcriptions` | Bulk delete (`{ ids: number[] }`) |
| `WS` | `/ws/transcribe` | Real-time 16kHz PCM16 audio streaming & interim/final captions |

---

## Deployment

### Option A: Docker Compose (App + PostgreSQL 16)
```bash
docker compose up --build -d
```

### Option B: Render (Managed PostgreSQL + Node Web Service)
This repository includes [`render.yaml`](./render.yaml). Push this repository to GitHub, then in Render select **New → Blueprint** and link your GitHub repository. Note: On free-tier 512MB RAM instances, `WHISPER_MODEL=Xenova/whisper-tiny` is pre-configured in `render.yaml` for low memory footprint.
