import React, { useEffect, useState } from 'react';
import { Clock, Save, Tag, X } from 'lucide-react';
import type { LanguageMode, TranscriptionRecord } from '../types';

interface DetailModalProps {
  record: TranscriptionRecord | null;
  onClose: () => void;
  onEdit: (record: TranscriptionRecord) => void;
}

export const DetailModal: React.FC<DetailModalProps> = ({ record, onClose, onEdit }) => {
  if (!record) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-white">{record.title}</h3>
            <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-slate-400">
              <span>{new Date(record.created_at).toLocaleString()}</span>
              <span>•</span>
              <span className="text-indigo-300">{record.engine}</span>
              <span>•</span>
              <span>{Number(record.duration_seconds).toFixed(1)}s</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex flex-col gap-4">
          <div className="flex items-center gap-1.5 flex-wrap">
            {record.detected_languages.map((lang) => (
              <span
                key={lang}
                className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30"
              >
                {lang}
              </span>
            ))}
            {record.tags.map((tag) => (
              <span
                key={tag}
                className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700"
              >
                #{tag}
              </span>
            ))}
          </div>

          <div>
            <div className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1.5">
              Full Transcript
            </div>
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
              {record.transcript}
            </div>
          </div>

          {record.segments.length > 0 && (
            <div>
              <div className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1.5">
                Timestamped Segments ({record.segments.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {record.segments.map((seg, idx) => (
                  <div
                    key={seg.id || idx}
                    className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-2 text-xs text-slate-200 flex items-start gap-2.5"
                  >
                    <span className="inline-flex items-center gap-1 font-mono text-indigo-400 shrink-0 mt-0.5">
                      <Clock className="w-3 h-3" />
                      {seg.startSec.toFixed(1)}s–{seg.endSec.toFixed(1)}s
                    </span>
                    <span className="leading-relaxed">{seg.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {record.notes && (
            <div>
              <div className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-1">
                Notes
              </div>
              <p className="text-xs text-slate-300 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                {record.notes}
              </p>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end gap-2 bg-slate-900/90">
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(record);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
          >
            Edit Transcript
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

interface EditModalProps {
  isOpen: boolean;
  initialRecord: TranscriptionRecord | null;
  onClose: () => void;
  onSubmit: (payload: {
    id?: number;
    title: string;
    transcript: string;
    language: LanguageMode | string;
    notes: string;
    tags: string[];
  }) => Promise<void>;
}

export const EditModal: React.FC<EditModalProps> = ({
  isOpen,
  initialRecord,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [language, setLanguage] = useState('multilingual');
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialRecord?.title ?? '');
      setTranscript(initialRecord?.transcript ?? '');
      setLanguage(initialRecord?.language ?? 'multilingual');
      setNotes(initialRecord?.notes ?? '');
      setTagsInput(initialRecord?.tags?.join(', ') ?? '');
      setError(null);
    }
  }, [initialRecord, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transcript.trim()) {
      setError('Transcript text is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await onSubmit({
        id: initialRecord?.id,
        title: title.trim(),
        transcript: transcript.trim(),
        language,
        notes: notes.trim(),
        tags,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h3 className="text-base font-semibold text-white">
            {initialRecord ? 'Edit Transcription' : 'Create Manual Transcription'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3.5">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Auto-generated if left blank"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Language Mode</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              <option value="multilingual">Multilingual (Hindi + English)</option>
              <option value="hinglish">Hinglish (Code-Switched)</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="en">English</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Transcript</label>
            <textarea
              rows={5}
              required
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Type or edit Hindi / English / Hinglish transcript..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional context or meeting notes"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
              <Tag className="w-3 h-3" />
              Tags (comma separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="standup, hinglish, support"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end gap-2 bg-slate-900/90">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : initialRecord ? 'Update Record' : 'Create Record'}
          </button>
        </div>
      </form>
    </div>
  );
};
