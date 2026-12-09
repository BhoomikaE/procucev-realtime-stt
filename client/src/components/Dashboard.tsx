import React, { useState } from 'react';
import {
  Clock,
  Database,
  Download,
  Edit3,
  Eye,
  FileText,
  Languages,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TranscriptionRecord, TranscriptionStats } from '../types';

interface DashboardProps {
  items: TranscriptionRecord[];
  stats: TranscriptionStats;
  loading: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  languageFilter: string;
  onLanguageFilterChange: (val: string) => void;
  engineFilter: string;
  onEngineFilterChange: (val: string) => void;
  onView: (record: TranscriptionRecord) => void;
  onEdit: (record: TranscriptionRecord) => void;
  onCreateNew: () => void;
  onDelete: (id: number) => Promise<void>;
  onBulkDelete: (ids: number[]) => Promise<void>;
  onSeedSamples: () => Promise<void>;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function toSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(
    2,
    '0'
  )},${String(ms).padStart(3, '0')}`;
}

export const Dashboard: React.FC<DashboardProps> = ({
  items,
  stats,
  loading,
  search,
  onSearchChange,
  languageFilter,
  onLanguageFilterChange,
  engineFilter,
  onEngineFilterChange,
  onView,
  onEdit,
  onCreateNew,
  onDelete,
  onBulkDelete,
  onSeedSamples,
}) => {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleTts = (record: TranscriptionRecord) => {
    if (!('speechSynthesis' in window)) return;

    if (speakingId === record.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(record.transcript);
    const hasDevanagari = /[\u0900-\u097F]/.test(record.transcript);
    utterance.lang = hasDevanagari || record.language === 'hi' ? 'hi-IN' : 'en-IN';
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(record.id);
    window.speechSynthesis.speak(utterance);
  };

  const handleExportTxt = (record: TranscriptionRecord) => {
    const content = `${record.title}\nEngine: ${record.engine} | Languages: ${record.detected_languages.join(', ')}\nCreated: ${record.created_at}\n\n${record.transcript}\n`;
    downloadFile(`transcription-${record.id}.txt`, content, 'text/plain;charset=utf-8');
  };

  const handleExportSrt = (record: TranscriptionRecord) => {
    const segs =
      record.segments.length > 0
        ? record.segments
        : [
            {
              id: '1',
              text: record.transcript,
              startSec: 0,
              endSec: Math.max(3, record.duration_seconds || 5),
              isFinal: true,
              createdAt: record.created_at,
            },
          ];
    const srt = segs
      .map(
        (s, idx) =>
          `${idx + 1}\n${toSrtTimestamp(s.startSec)} --> ${toSrtTimestamp(
            Math.max(s.startSec + 0.5, s.endSec)
          )}\n${s.text}\n`
      )
      .join('\n');
    downloadFile(`transcription-${record.id}.srt`, srt, 'text/plain;charset=utf-8');
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 backdrop-blur-sm p-5 flex flex-col gap-4 shadow-xl">
      {/* Header + Action Buttons */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-400" />
            Transcription History &amp; CRUD Dashboard
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Stored in PostgreSQL with full Create, Read, Update, Delete, TTS &amp; Export
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSeedSamples}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-medium border border-slate-700 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Load Demo Samples
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Entry
          </button>
        </div>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <FileText className="w-3.5 h-3.5 text-indigo-400" />
            Total Records
          </div>
          <div className="text-lg font-semibold text-white mt-0.5">{stats.totalCount}</div>
        </div>
        <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            Audio Duration
          </div>
          <div className="text-lg font-semibold text-white mt-0.5">
            {stats.totalDurationSeconds.toFixed(1)}s
          </div>
        </div>
        <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <Languages className="w-3.5 h-3.5 text-amber-400" />
            Multilingual
          </div>
          <div className="text-lg font-semibold text-white mt-0.5">{stats.multilingualCount}</div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search title, transcript, or notes..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <select
          value={languageFilter}
          onChange={(e) => onLanguageFilterChange(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All Languages</option>
          <option value="multilingual">Multilingual</option>
          <option value="hinglish">Hinglish</option>
          <option value="hi">Hindi</option>
          <option value="en">English</option>
        </select>

        <select
          value={engineFilter}
          onChange={(e) => onEngineFilterChange(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500"
        >
          <option value="all">All Engines</option>
          <option value="whisper-local">Whisper Local</option>
          <option value="gemini-live">Gemini Live</option>
          <option value="web-speech">Browser Speech</option>
          <option value="manual">Manual</option>
        </select>
      </div>

      {selectedIds.length > 0 && (
        <div className="flex items-center justify-between rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs">
          <span className="text-rose-200">{selectedIds.length} selected</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-slate-300 hover:text-white"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={async () => {
                await onBulkDelete(selectedIds);
                setSelectedIds([]);
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium"
            >
              Delete Selected
            </button>
          </div>
        </div>
      )}

      {/* Records List */}
      <div className="flex flex-col gap-2.5 max-h-[540px] overflow-y-auto pr-1">
        {loading ? (
          <div className="text-center py-12 text-xs text-slate-500">
            Loading transcriptions from PostgreSQL...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 py-12 px-4 text-center">
            <p className="text-sm text-slate-400">No transcriptions saved yet.</p>
            <p className="text-xs text-slate-500 mt-1">
              Record live speech on the left, upload a .WAV file, or click &ldquo;Load Demo
              Samples&rdquo;.
            </p>
          </div>
        ) : (
          items.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-slate-800 bg-slate-950/75 hover:border-slate-700 transition p-3.5 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(item.id)}
                    onChange={() => toggleSelect(item.id)}
                    className="mt-1 rounded border-slate-700 bg-slate-900 text-indigo-500"
                  />
                  <div className="min-w-0">
                    <h3
                      onClick={() => onView(item)}
                      className="text-sm font-medium text-white truncate cursor-pointer hover:text-indigo-300"
                    >
                      {item.title}
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                      <span>{new Date(item.created_at).toLocaleString()}</span>
                      <span>•</span>
                      <span className="text-slate-400">{item.engine}</span>
                      <span>•</span>
                      <span>{Number(item.duration_seconds).toFixed(1)}s</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.detected_languages.slice(0, 3).map((lang) => (
                    <span
                      key={lang}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25"
                    >
                      {lang}
                    </span>
                  ))}
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed line-clamp-3 pl-6">
                {item.transcript}
              </p>

              <div className="flex items-center justify-between gap-2 pt-1 pl-6 flex-wrap">
                <div className="flex items-center gap-1 flex-wrap">
                  {item.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="text-[10px] px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="View details"
                    onClick={() => onView(item)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    title={speakingId === item.id ? 'Stop Read Aloud' : 'Read Aloud (TTS)'}
                    onClick={() => handleToggleTts(item)}
                    className={`p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer ${
                      speakingId === item.id ? 'text-emerald-400' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {speakingId === item.id ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    title="Export .TXT"
                    onClick={() => handleExportTxt(item)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    title="Export .SRT Subtitles"
                    onClick={() => handleExportSrt(item)}
                    className="px-1.5 py-1 rounded-lg text-[10px] font-mono text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    SRT
                  </button>

                  <button
                    type="button"
                    title="Edit"
                    onClick={() => onEdit(item)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  {confirmDeleteId === item.id ? (
                    <div className="flex items-center gap-1 ml-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDelete(item.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-medium cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
};
