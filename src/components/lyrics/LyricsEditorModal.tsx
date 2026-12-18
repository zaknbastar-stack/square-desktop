import { useEffect, useState } from 'react';
import { ArrowUpDown, Clock3, Plus, Trash2 } from 'lucide-react';
import { formatTimestamp, parseTimestamp } from '../../lib/format';
import type { LyricLine, LyricWord, LyricsDoc, Track } from '../../lib/types';
import { useLyricsStore } from '../../store/useLyricsStore';
import { usePlayerStore } from '../../store/usePlayer';
import { btnPrimary, btnSecondary, ErrorBanner, IconButton, inputClass, Modal } from '../ui';

interface EditorRow {
  id: number;
  timestamp: string;
  text: string;
  origIndex: number | null;
  origStartMs: number | null;
  origText: string;
  origWords: LyricWord[];
}

let rowCounter = 0;
const nextRowId = () => {
  rowCounter += 1;
  return rowCounter;
};

export function LyricsEditorModal() {
  const open = useLyricsStore((s) => s.modal === 'edit');
  const closeModal = useLyricsStore((s) => s.closeModal);
  const saveOverride = useLyricsStore((s) => s.saveOverride);
  const track = usePlayerStore((s) => s.queue[s.currentIndex] ?? null) as Track | null;

  const [rows, setRows] = useState<EditorRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shiftValue, setShiftValue] = useState('');

  useEffect(() => {
    if (!open) return;
    const doc = useLyricsStore.getState().doc;
    setError(null);
    setSaving(false);
    setShiftValue('');
    if (!doc) {
      setRows([]);
      return;
    }
    setRows(
      doc.lines.map((line, index) => ({
        id: nextRowId(),
        timestamp: line.startMs != null ? formatTimestamp(line.startMs) : '',
        text: line.text,
        origIndex: index,
        origStartMs: line.startMs,
        origText: line.text,
        origWords: line.words,
      }))
    );
  }, [open]);

  const updateRow = (id: number, patch: Partial<EditorRow>) => {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addRow = (afterId?: number) => {
    setRows((prev) => {
      const newRow: EditorRow = {
        id: nextRowId(),
        timestamp: '',
        text: '',
        origIndex: null,
        origStartMs: null,
        origText: '',
        origWords: [],
      };
      if (afterId == null) return [...prev, newRow];
      const index = prev.findIndex((row) => row.id === afterId);
      if (index < 0) return [...prev, newRow];
      const copy = [...prev];
      copy.splice(index + 1, 0, newRow);
      return copy;
    });
  };

  const removeRow = (id: number) => setRows((prev) => prev.filter((row) => row.id !== id));

  const useCurrentTime = (id: number) => {
    const time = usePlayerStore.getState().currentTimeMs;
    updateRow(id, { timestamp: formatTimestamp(time) });
  };

  const sortRows = () => {
    setRows((prev) => {
      const withMs = prev.map((row, index) => ({ row, index, ms: parseTimestamp(row.timestamp) }));
      withMs.sort((a, b) => {
        if (a.ms == null && b.ms == null) return a.index - b.index;
        if (a.ms == null) return 1;
        if (b.ms == null) return -1;
        return a.ms - b.ms || a.index - b.index;
      });
      return withMs.map((entry) => entry.row);
    });
  };

  const applyShift = () => {
    const seconds = Number(shiftValue.trim());
    if (!Number.isFinite(seconds) || seconds === 0) {
      setError('Enter a non-zero number of seconds to shift timestamps (for example -0.5 or 1.25).');
      return;
    }
    setError(null);
    setRows((prev) =>
      prev.map((row) => {
        const ms = parseTimestamp(row.timestamp);
        if (ms == null) return row;
        return { ...row, timestamp: formatTimestamp(Math.max(0, Math.round(ms + seconds * 1000))) };
      })
    );
    setShiftValue('');
  };

  const handleSave = async () => {
    if (!track) {
      setError('No song is currently playing.');
      return;
    }
    const existing = useLyricsStore.getState().doc;
    if (!existing) {
      setError('There are no lyrics loaded to edit. Load, search or import lyrics first.');
      return;
    }
    const filled = rows.filter((row) => row.text.trim() !== '' || row.timestamp.trim() !== '');
    if (filled.length === 0) {
      setError('Add at least one lyric line.');
      return;
    }
    const parsed = filled.map((row) => ({ row, ms: parseTimestamp(row.timestamp) }));
    if (filled.some((row) => row.timestamp.trim() !== '' && parseTimestamp(row.timestamp) === null)) {
      setError('One or more timestamps are invalid. Use mm:ss.xx, for example 01:23.45.');
      return;
    }
    const hasAnyTimed = filled.some((row) => row.timestamp.trim() !== '');
    if (hasAnyTimed && filled.some((row) => row.text.trim() !== '' && row.timestamp.trim() === '')) {
      setError('Add a timestamp to every lyric line, or clear all timestamps to save the lyrics as plain text.');
      return;
    }
    const textRows = parsed.filter((entry) => entry.row.text.trim() !== '');
    if (textRows.length === 0) {
      setError('Add at least one lyric line with text.');
      return;
    }

    const lines: LyricLine[] = textRows.map(({ row, ms }) => {
      const original = row.origIndex != null ? existing.lines[row.origIndex] : undefined;
      const unchanged =
        original != null &&
        row.origIndex != null &&
        original.startMs === ms &&
        row.origText === row.text;
      const words = unchanged ? row.origWords : [];
      return {
        startMs: ms,
        endMs: null,
        text: row.text.trim(),
        words,
        translation: null,
        isBackground: false,
      };
    });
    const wordSynced = lines.some((line) => line.words.length > 0);
    let sourceLabel = existing.sourceLabel;
    if (hasAnyTimed && !existing.synced) {
      sourceLabel = sourceLabel.replace(/ \(plain text\)$/i, '');
    }
    const nextDoc: LyricsDoc = {
      ...existing,
      lines,
      synced: hasAnyTimed,
      wordSynced,
      instrumental: false,
      origin: 'edited',
      sourceLabel,
      updatedAt: Date.now(),
    };
    setSaving(true);
    setError(null);
    const saved = await saveOverride(track.id, nextDoc, 'Lyrics updated.');
    setSaving(false);
    if (saved) closeModal();
  };

  return (
    <Modal
      open={open}
      onClose={closeModal}
      title="Edit lyrics and timestamps"
      subtitle={track ? `${track.title} — ${track.artist}` : undefined}
      widthClass="max-w-3xl"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={closeModal} disabled={saving}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void handleSave()} disabled={saving || !track}>
            {saving ? 'Saving…' : 'Save lyrics'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => addRow()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/20"
          >
            <Plus size={14} /> Add line
          </button>
          <button
            type="button"
            onClick={sortRows}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/20"
          >
            <ArrowUpDown size={14} /> Sort by time
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            <input
              value={shiftValue}
              onChange={(event) => setShiftValue(event.target.value)}
              placeholder="± seconds"
              aria-label="Shift all timestamps by seconds"
              className="h-8 w-24 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 text-xs text-white placeholder:text-spotify-subdued focus:border-white/30 focus:outline-none"
            />
            <button
              type="button"
              onClick={applyShift}
              className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/20"
              title="Add this offset to every timestamp"
            >
              Shift all
            </button>
          </div>
        </div>

        <p className="rounded-lg bg-white/[0.04] px-3 py-2 text-[11px] leading-relaxed text-spotify-muted">
          Timestamps use <span className="font-mono text-white/80">mm:ss.xx</span>. Use the clock button to stamp a line with
          the current playback position. Word-by-word timing is kept for lines you do not change. Include a timestamp on
          every line for synced lyrics, or leave all timestamps empty to save plain text.
        </p>

        {error ? <ErrorBanner message={error} /> : null}

        <div className="grid grid-cols-[112px_minmax(0,1fr)_76px] gap-2 px-1 text-[10.5px] font-bold uppercase tracking-wider text-spotify-muted">
          <span>Timestamp</span>
          <span>Lyric line</span>
          <span className="text-right">Actions</span>
        </div>

        <div className="scroll-thin max-h-[46vh] space-y-1.5 overflow-y-auto pr-1">
          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-spotify-muted">
              No lyric lines yet. Choose <span className="font-semibold text-white">Add line</span> to start writing lyrics.
            </div>
          ) : (
            rows.map((row, index) => (
              <div key={row.id} className="grid grid-cols-[112px_minmax(0,1fr)_76px] items-center gap-2">
                <input
                  value={row.timestamp}
                  onChange={(event) => updateRow(row.id, { timestamp: event.target.value })}
                  placeholder="mm:ss.xx"
                  aria-label={`Timestamp for line ${index + 1}`}
                  spellCheck={false}
                  className={`${inputClass} px-2.5 py-2 font-mono text-xs`}
                />
                <input
                  value={row.text}
                  onChange={(event) => updateRow(row.id, { text: event.target.value })}
                  placeholder="Lyric text"
                  aria-label={`Lyric text for line ${index + 1}`}
                  className={`${inputClass} py-2`}
                />
                <div className="flex items-center justify-end gap-0.5">
                  <IconButton label={`Use current playback time for line ${index + 1}`} size="xs" onClick={() => useCurrentTime(row.id)}>
                    <Clock3 size={14} />
                  </IconButton>
                  <IconButton label={`Delete line ${index + 1}`} size="xs" onClick={() => removeRow(row.id)}>
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}
