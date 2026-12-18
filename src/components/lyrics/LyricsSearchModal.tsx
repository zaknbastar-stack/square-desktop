import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../../lib/api';
import { cn, errorMessage, formatTime } from '../../lib/format';
import type { LyricsCandidate, Track } from '../../lib/types';
import { useLyricsStore } from '../../store/useLyricsStore';
import { usePlayerStore } from '../../store/usePlayer';
import { btnPrimary, btnSecondary, EmptyState, ErrorBanner, inputClass, Modal, Spinner } from '../ui';

function sourceLabel(source: string): string {
  switch (source) {
    case 'lrclib':
      return 'LRCLIB';
    case 'lrc.red':
      return 'lrc.red';
    case 'amll':
      return 'AMLL TTML DB';
    default:
      return source;
  }
}

function sourceClass(source: string): string {
  switch (source) {
    case 'lrc.red':
      return 'bg-rose-400/15 text-rose-200';
    case 'amll':
      return 'bg-violet-400/15 text-violet-200';
    case 'lrclib':
      return 'bg-sky-400/15 text-sky-200';
    default:
      return 'bg-white/10 text-white/80';
  }
}

export function LyricsSearchModal() {
  const open = useLyricsStore((s) => s.modal === 'search');
  const closeModal = useLyricsStore((s) => s.closeModal);
  const saveOverride = useLyricsStore((s) => s.saveOverride);
  const track = usePlayerStore((s) => s.queue[s.currentIndex] ?? null) as Track | null;

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LyricsCandidate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usingId, setUsingId] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const seqRef = useRef(0);

  const runSearch = async (target: Track, q: string) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    setSearched(false);
    try {
      const res = await api.searchLyricsManual(target, q.trim() || undefined);
      if (seq !== seqRef.current) return;
      setResults(res);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(errorMessage(err));
      setResults(null);
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setSearched(true);
      }
    }
  };

  const trackId = track?.id ?? null;
  useEffect(() => {
    if (!open) {
      seqRef.current += 1;
      return;
    }
    const current = usePlayerStore.getState().queue[usePlayerStore.getState().currentIndex] ?? null;
    if (!current) {
      setResults(null);
      setSearched(true);
      setLoading(false);
      return;
    }
    const initial = `${current.title} ${current.artist}`.trim();
    setQuery(initial);
    setResults(null);
    setError(null);
    void runSearch(current, initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trackId]);

  const handleUse = async (candidate: LyricsCandidate) => {
    const current = usePlayerStore.getState().queue[usePlayerStore.getState().currentIndex] ?? null;
    if (!current) return;
    setUsingId(candidate.id);
    setError(null);
    try {
      const doc = await api.getLyricsCandidate(candidate.id);
      const saved = await saveOverride(
        current.id,
        { ...doc, origin: 'provider' },
        `Lyrics updated from ${doc.sourceLabel}.`
      );
      if (saved) closeModal();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUsingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={closeModal}
      title="Search lyrics manually"
      subtitle={track ? `${track.title} — ${track.artist}` : undefined}
      widthClass="max-w-2xl"
      footer={
        <button type="button" className={btnSecondary} onClick={closeModal}>
          Close
        </button>
      }
    >
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (track && !loading) void runSearch(track, query);
        }}
      >
        <input
          className={inputClass}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Song title and artist"
          aria-label="Lyrics search query"
          autoFocus
        />
        <button type="submit" className={cn(btnPrimary, 'shrink-0 px-4 py-2')} disabled={!track || loading}>
          {loading ? <Spinner size={16} /> : <Search size={16} />}
          Search
        </button>
      </form>

      <div className="mt-4">
        {error ? <ErrorBanner message={error} onRetry={track ? () => void runSearch(track, query) : undefined} /> : null}

        {loading && !results ? (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="flex items-center gap-3 rounded-xl border border-white/[0.06] px-4 py-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="skeleton h-4 w-2/5" />
                  <div className="skeleton h-3 w-3/5" />
                </div>
                <div className="skeleton h-8 w-24 rounded-full" />
              </div>
            ))}
            <p className="pt-1 text-xs text-spotify-muted">Searching lrc.red, AMLL TTML DB and LRCLIB…</p>
          </div>
        ) : null}

        {!loading && results && results.length === 0 && searched && !error ? (
          <EmptyState
            icon={<Search size={22} />}
            title="No matches found"
            description="Try a shorter query, another spelling, or only the song title."
            className="py-8"
          />
        ) : null}

        {results && results.length > 0 ? (
          <div>
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-spotify-muted">
              <span>
                {results.length} {results.length === 1 ? 'match' : 'matches'}
              </span>
              {loading ? (
                <span className="flex items-center gap-1.5">
                  <Spinner size={12} /> Updating…
                </span>
              ) : null}
            </div>
            <div className="scroll-thin max-h-[46vh] space-y-2 overflow-y-auto pr-1">
              {results.map((candidate) => (
                <div
                  key={candidate.id}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3 transition-colors hover:bg-white/[0.06]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-white" title={candidate.title}>
                      {candidate.title}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-spotify-muted" title={`${candidate.artist}${candidate.album ? ` · ${candidate.album}` : ''}`}>
                      {candidate.artist || 'Unknown artist'}
                      {candidate.album ? ` · ${candidate.album}` : ''}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', sourceClass(candidate.source))}>
                        {sourceLabel(candidate.source)}
                      </span>
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                          candidate.synced ? 'bg-spotify-green/10 text-spotify-green/90' : 'bg-amber-400/10 text-amber-300/90'
                        )}
                      >
                        {candidate.synced ? 'Synced' : 'Plain text'}
                      </span>
                      {candidate.durationMs > 0 ? (
                        <span className="text-[11px] tabular-nums text-spotify-muted">{formatTime(candidate.durationMs)}</span>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleUse(candidate)}
                    disabled={usingId !== null || !track}
                    className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {usingId === candidate.id ? (
                      <span className="flex items-center gap-1.5">
                        <Spinner size={12} /> Loading
                      </span>
                    ) : (
                      'Use lyrics'
                    )}
                  </button>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-spotify-subdued">
              Choosing a result saves it as a lyrics override for this song, so it takes priority over automatic sources.
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
