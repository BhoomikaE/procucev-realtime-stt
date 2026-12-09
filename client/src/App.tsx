import { useCallback, useEffect, useState } from 'react';
import { AudioWaveform, Cpu, Database, Sparkles } from 'lucide-react';
import {
  createTranscriptionApi,
  deleteTranscriptionApi,
  deleteTranscriptionsBulkApi,
  fetchHealth,
  fetchTranscriptions,
  seedSampleTranscriptionsApi,
  updateTranscriptionApi,
} from './api/transcriptions';
import { Dashboard } from './components/Dashboard';
import { LiveStudio } from './components/LiveStudio';
import { DetailModal, EditModal } from './components/TranscriptionModals';
import { useRealtimeTranscription } from './hooks/useRealtimeTranscription';
import type {
  HealthResponse,
  TranscriptionRecord,
  TranscriptionStats,
  WhisperState,
} from './types';

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [whisperState, setWhisperState] = useState<WhisperState>({
    status: 'idle',
    model: 'Xenova/whisper-base',
    progress: 0,
    message: 'Idle',
  });

  const [items, setItems] = useState<TranscriptionRecord[]>([]);
  const [stats, setStats] = useState<TranscriptionStats>({
    totalCount: 0,
    totalDurationSeconds: 0,
    multilingualCount: 0,
    byEngine: [],
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [engineFilter, setEngineFilter] = useState('all');

  const [viewingRecord, setViewingRecord] = useState<TranscriptionRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<TranscriptionRecord | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const data = await fetchTranscriptions({
        search,
        language: languageFilter,
        engine: engineFilter,
      });
      setItems(data.items);
      setStats(data.stats);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [search, languageFilter, engineFilter]);

  useEffect(() => {
    fetchHealth()
      .then((h) => {
        setHealth(h);
        setWhisperState(h.whisper);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadHistory();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadHistory]);

  const stt = useRealtimeTranscription({
    onSaved: () => {
      void loadHistory();
    },
    onWhisperStateChange: (state) => {
      setWhisperState(state);
    },
  });

  const handleSaveModal = async (payload: {
    id?: number;
    title: string;
    transcript: string;
    language: string;
    notes: string;
    tags: string[];
  }) => {
    if (payload.id) {
      await updateTranscriptionApi(payload.id, {
        title: payload.title,
        transcript: payload.transcript,
        language: payload.language,
        notes: payload.notes,
        tags: payload.tags,
      });
    } else {
      await createTranscriptionApi({
        title: payload.title,
        transcript: payload.transcript,
        language: payload.language,
        notes: payload.notes,
        tags: payload.tags,
        engine: 'manual',
      });
    }
    await loadHistory();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/60 text-slate-100">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-slate-950/70 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <AudioWaveform className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">
                VaaniStream <span className="text-indigo-400 font-medium">Multilingual STT</span>
              </h1>
              <p className="text-[11px] text-slate-400">
                Real-Time Hindi + English / Hinglish Transcription &amp; PostgreSQL Dashboard
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
              <Database className="w-3.5 h-3.5 text-emerald-400" />
              {health?.dbDriver === 'postgres' ? 'PostgreSQL Connected' : 'PostgreSQL (Embedded PGlite)'}
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
              <Cpu className="w-3.5 h-3.5 text-indigo-400" />
              Whisper: {whisperState.status}
              {whisperState.status === 'loading' ? ` (${whisperState.progress}%)` : ''}
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Gemini Live: {health?.geminiConfigured ? 'Configured' : 'Key Optional'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5">
          <LiveStudio
            stt={stt}
            whisperState={whisperState}
            geminiConfigured={Boolean(health?.geminiConfigured)}
            onUploaded={() => {
              void loadHistory();
            }}
          />
        </div>

        <div className="lg:col-span-7">
          <Dashboard
            items={items}
            stats={stats}
            loading={loading}
            search={search}
            onSearchChange={setSearch}
            languageFilter={languageFilter}
            onLanguageFilterChange={setLanguageFilter}
            engineFilter={engineFilter}
            onEngineFilterChange={setEngineFilter}
            onView={(rec) => setViewingRecord(rec)}
            onEdit={(rec) => {
              setEditingRecord(rec);
              setIsEditModalOpen(true);
            }}
            onCreateNew={() => {
              setEditingRecord(null);
              setIsEditModalOpen(true);
            }}
            onDelete={async (id) => {
              await deleteTranscriptionApi(id);
              await loadHistory();
            }}
            onBulkDelete={async (ids) => {
              await deleteTranscriptionsBulkApi(ids);
              await loadHistory();
            }}
            onSeedSamples={async () => {
              await seedSampleTranscriptionsApi();
              await loadHistory();
            }}
          />
        </div>
      </main>

      <DetailModal
        record={viewingRecord}
        onClose={() => setViewingRecord(null)}
        onEdit={(rec) => {
          setEditingRecord(rec);
          setIsEditModalOpen(true);
        }}
      />

      <EditModal
        isOpen={isEditModalOpen}
        initialRecord={editingRecord}
        onClose={() => setIsEditModalOpen(false)}
        onSubmit={handleSaveModal}
      />
    </div>
  );
}

export default App;
