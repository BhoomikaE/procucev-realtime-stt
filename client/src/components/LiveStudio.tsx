import React, { useRef, useState } from 'react';
import {
  Cpu,
  Download,
  Globe,
  KeyRound,
  Loader2,
  Mic,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LanguageMode, SttEngine, TranscriptionRecord, WhisperState } from '../types';
import { preloadWhisperModel, uploadAudioFileApi } from '../api/transcriptions';
import type { useRealtimeTranscription } from '../hooks/useRealtimeTranscription';

interface LiveStudioProps {
  stt: ReturnType<typeof useRealtimeTranscription>;
  whisperState: WhisperState;
  geminiConfigured: boolean;
  onUploaded: (record: TranscriptionRecord) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const LiveStudio: React.FC<LiveStudioProps> = ({
  stt,
  whisperState,
  geminiConfigured,
  onUploaded,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    stt.setError(null);
    try {
      const record = await uploadAudioFileApi(file, stt.language, file.name);
      onUploaded(record);
    } catch (err) {
      stt.setError(err instanceof Error ? err.message : 'WAV upload failed');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const engines: Array<{ id: SttEngine; label: string; badge: string; icon: React.ReactNode }> = [
    {
      id: 'whisper-local',
      label: 'Self-Hosted Whisper',
      badge: 'Open Source',
      icon: <Cpu className="w-4 h-4" />,
    },
    {
      id: 'gemini-live',
      label: 'Gemini Live API',
      badge: 'Real-Time AI',
      icon: <Sparkles className="w-4 h-4" />,
    },
    {
      id: 'web-speech',
      label: 'Browser Speech',
      badge: 'Instant',
      icon: <Globe className="w-4 h-4" />,
    },
  ];

  const languages: Array<{ id: LanguageMode; label: string }> = [
    { id: 'multilingual', label: 'Multilingual (Hindi + English)' },
    { id: 'hinglish', label: 'Hinglish (Code-Switched)' },
    { id: 'hi', label: 'Hindi (हिन्दी)' },
    { id: 'en', label: 'English' },
  ];

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 backdrop-blur-sm p-5 flex flex-col gap-4 shadow-xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                stt.isRecording ? 'bg-rose-500 animate-pulse' : 'bg-emerald-400'
              }`}
            />
            Live Transcription Studio
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">{stt.statusMessage}</p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono bg-slate-950/80 border border-slate-800 px-3 py-1.5 rounded-lg text-slate-300">
          <span>REC</span>
          <span className={stt.isRecording ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
            {formatDuration(stt.elapsedSec)}
          </span>
        </div>
      </div>

      {/* Engine Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {engines.map((item) => {
          const active = stt.engine === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={stt.isRecording || stt.isConnecting}
              onClick={() => stt.setEngine(item.id)}
              className={`text-left p-2.5 rounded-xl border transition-all flex flex-col gap-1 ${
                active
                  ? 'border-indigo-500 bg-indigo-500/15 text-white shadow-sm'
                  : 'border-slate-800 bg-slate-950/50 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              } disabled:opacity-60`}
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-medium text-xs">
                  {item.icon}
                  {item.label}
                </span>
              </div>
              <span className="text-[10px] uppercase tracking-wider text-indigo-300/80">
                {item.badge}
              </span>
            </button>
          );
        })}
      </div>

      {/* Engine-specific controls */}
      {stt.engine === 'whisper-local' && (
        <div className="rounded-xl bg-slate-950/70 border border-slate-800/90 p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400">Model:</label>
              <select
                value={stt.whisperModel}
                disabled={stt.isRecording}
                onChange={(e) => stt.setWhisperModel(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="Xenova/whisper-tiny">whisper-tiny (Fastest, ~40MB)</option>
                <option value="Xenova/whisper-base">whisper-base (Balanced, ~75MB)</option>
                <option value="Xenova/whisper-small">whisper-small (Best Hindi/EN, ~244MB)</option>
              </select>
            </div>

            {whisperState.status !== 'ready' && (
              <button
                type="button"
                onClick={() => preloadWhisperModel(stt.whisperModel)}
                disabled={whisperState.status === 'loading'}
                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 disabled:opacity-50"
              >
                {whisperState.status === 'loading' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Downloading {whisperState.progress}%
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    Preload Model
                  </>
                )}
              </button>
            )}
          </div>
          {whisperState.status === 'loading' && (
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${whisperState.progress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {stt.engine === 'gemini-live' && !geminiConfigured && (
        <div className="rounded-xl bg-slate-950/70 border border-amber-500/30 p-3 flex flex-col gap-1.5">
          <label className="text-xs text-amber-300 flex items-center gap-1.5 font-medium">
            <KeyRound className="w-3.5 h-3.5" />
            Gemini API Key (or set GEMINI_API_KEY in .env)
          </label>
          <input
            type="password"
            value={stt.geminiApiKey}
            onChange={(e) => stt.setGeminiApiKey(e.target.value)}
            placeholder="AIza..."
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          />
        </div>
      )}

      {/* Language + Title */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Language Mode</label>
          <select
            value={stt.language}
            disabled={stt.isRecording}
            onChange={(e) => stt.setLanguage(e.target.value as LanguageMode)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            {languages.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Session Title (Optional)</label>
          <input
            type="text"
            value={stt.sessionTitle}
            onChange={(e) => stt.setSessionTitle(e.target.value)}
            placeholder="e.g., Hinglish Product Meeting"
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Live Waveform + Mic CTA */}
      <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 flex flex-col items-center gap-4">
        <div className="w-full h-12 flex items-center justify-center gap-1">
          {stt.audioLevels.map((lvl, idx) => (
            <div
              key={idx}
              className={`w-1.5 rounded-full transition-all duration-75 ${
                stt.isRecording ? 'bg-indigo-400' : 'bg-slate-800'
              }`}
              style={{ height: `${Math.max(8, lvl)}%` }}
            />
          ))}
        </div>

        <div className="flex items-center gap-3 flex-wrap justify-center">
          {!stt.isRecording ? (
            <button
              type="button"
              disabled={stt.isConnecting}
              onClick={stt.startRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm shadow-lg shadow-indigo-600/25 transition disabled:opacity-60 cursor-pointer"
            >
              {stt.isConnecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Connecting...
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  Start Real-Time Mic
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={stt.stopRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-medium text-sm shadow-lg shadow-rose-600/25 transition cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
              {stt.autoSave ? 'Stop & Save' : 'Stop Listening'}
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".wav,audio/wav"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploading || stt.isRecording}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 disabled:opacity-50 cursor-pointer"
          >
            {isUploading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Transcribing WAV...
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" />
                Upload .WAV
              </>
            )}
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={stt.autoSave}
            onChange={(e) => stt.setAutoSave(e.target.checked)}
            className="rounded border-slate-700 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
          />
          Auto-save transcript to PostgreSQL when stopping
        </label>
      </div>

      {stt.error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
          {stt.error}
        </div>
      )}

      {/* Live Transcript Canvas */}
      <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 min-h-[210px] max-h-[340px] overflow-y-auto flex flex-col gap-2.5">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
          <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
            Live Transcript Stream
          </span>
          <div className="flex items-center gap-1.5">
            {stt.detectedLanguages.map((lang) => (
              <span
                key={lang}
                className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30"
              >
                {lang}
              </span>
            ))}
          </div>
        </div>

        {stt.segments.length === 0 && !stt.interimText ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-500 text-xs">
            <p>Speak a sentence in English, Hindi, or Hinglish...</p>
            <p className="mt-1 text-slate-600">
              Example: &ldquo;Namaste team, aaj ka demo 5 PM ko start hoga.&rdquo;
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {stt.segments.map((seg) => (
              <div
                key={seg.id}
                className="rounded-xl bg-slate-900/90 border border-slate-800/80 px-3 py-2 text-sm text-slate-100 leading-relaxed"
              >
                <span className="text-[10px] font-mono text-indigo-400 mr-2">
                  [{formatDuration(seg.startSec)}]
                </span>
                <span>{seg.text}</span>
              </div>
            ))}
            {stt.interimText && (
              <div className="rounded-xl bg-indigo-950/40 border border-indigo-500/30 px-3 py-2 text-sm text-indigo-200 italic animate-pulse">
                {stt.interimText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Manual Save / Clear Footer */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={stt.clearSession}
          disabled={stt.isRecording || (stt.segments.length === 0 && !stt.interimText)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear Canvas
        </button>

        <button
          type="button"
          onClick={stt.saveCurrentManually}
          disabled={stt.isSaving || !stt.fullTranscript.trim()}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
        >
          {stt.isSaving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          Save to PostgreSQL
        </button>
      </div>
    </section>
  );
};
