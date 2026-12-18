import { Download, Disc3, FileAudio, Pencil, RefreshCw, Search, Upload } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useLyricsStore } from '../../store/useLyricsStore';
import { usePlayerStore } from '../../store/usePlayer';
import { btnPrimary, btnSecondary, EmptyState, ErrorBanner, Spinner } from '../ui';
import { LyricsView } from './LyricsView';
import { useLyricsActions } from './useLyricsActions';
import type { Track } from '../../lib/types';

export function LyricsContent({ variant }: { variant: 'panel' | 'fullscreen' }) {
  const track = usePlayerStore((s) => s.queue[s.currentIndex] ?? null) as Track | null;
  const currentTimeMs = usePlayerStore((s) => s.currentTimeMs);
  const seek = usePlayerStore((s) => s.seek);

  const doc = useLyricsStore((s) => s.doc);
  const status = useLyricsStore((s) => s.status);
  const message = useLyricsStore((s) => s.message);
  const fromCache = useLyricsStore((s) => s.fromCache);
  const translation = useLyricsStore((s) => s.translation);
  const translationLoading = useLyricsStore((s) => s.translationLoading);
  const translationError = useLyricsStore((s) => s.translationError);
  const translate = useLyricsStore((s) => s.translate);

  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const actions = useLyricsActions(track);

  if (!track) {
    return (
      <EmptyState
        className={variant === 'fullscreen' ? 'flex-1' : 'flex-1'}
        icon={<Disc3 size={26} />}
        title="Lyrics live here"
        description="Play a song to load synced lyrics, word-by-word timing and translations. Missing lyrics can be searched or imported."
      />
    );
  }

  if (status === 'loading' && !doc) {
    return (
      <div className="flex min-h-0 flex-1 flex-col px-4 pt-6" aria-busy="true">
        <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-spotify-muted">
          <Spinner size={14} />
          Searching for lyrics…
        </div>
        <div className="space-y-3">
          {[82, 64, 90, 55, 74, 68, 86, 48].map((width, index) => (
            <div
              key={index}
              className="skeleton h-6"
              style={{ width: `${width}%`, animationDelay: `${index * 90}ms` }}
            />
          ))}
        </div>
        <p className="mt-7 text-[11px] leading-relaxed text-spotify-subdued">
          Checking local files, AMLL TTML DB, lrc.red, LRCLIB and Lyrics.ovh.
        </p>
      </div>
    );
  }

  if (!doc) {
    const missing = status === 'missing' || status === 'idle';
    return (
      <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-8">
        {missing ? (
          <EmptyState
            className="py-2"
            icon={<Search size={24} />}
            title="No lyrics found for this song"
            description={
              message ??
              'The local files and online providers had no match. Search manually, import an .lrc or .ttml file, or add a .lrc file next to your local audio file.'
            }
          >
            <button type="button" className={btnPrimary} onClick={actions.search}>
              <Search size={16} /> Search manually
            </button>
            <button type="button" className={btnSecondary} onClick={() => void actions.importFile()}>
              <Upload size={16} /> Import file
            </button>
            <button type="button" className={btnSecondary} onClick={actions.refresh}>
              <RefreshCw size={15} /> Try again
            </button>
          </EmptyState>
        ) : status === 'error' ? (
          <div className="w-full max-w-md">
            <ErrorBanner message={message ?? 'Lyrics could not be loaded.'} onRetry={actions.refresh} />
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button type="button" className={btnSecondary} onClick={actions.search}>
                <Search size={15} /> Search manually
              </button>
              <button type="button" className={btnSecondary} onClick={() => void actions.importFile()}>
                <Upload size={15} /> Import file
              </button>
            </div>
            <p className="mt-4 text-center text-[11px] leading-relaxed text-spotify-subdued">
              Online lyrics need an internet connection. You can always import or edit lyrics offline.
            </p>
          </div>
        ) : status === 'loading' && settings.lyricsAutoFetch === false ? (
          <EmptyState
            className="py-2"
            icon={<Disc3 size={24} />}
            title="Lyrics are ready to load"
            description="Automatic fetching is turned off in your lyrics preferences."
          >
            <button type="button" className={btnPrimary} onClick={actions.refresh}>
              <Download size={16} /> Load lyrics
            </button>
          </EmptyState>
        ) : (
          <EmptyState
            className="py-2"
            icon={<Disc3 size={24} />}
            title="Lyrics are ready to load"
            description="Automatic fetching is turned off. Load lyrics for this song, search manually or import a file."
          >
            <button type="button" className={btnPrimary} onClick={actions.refresh}>
              <Download size={16} /> Load lyrics
            </button>
            <button type="button" className={btnSecondary} onClick={actions.search}>
              <Search size={16} /> Search manually
            </button>
            <button type="button" className={btnSecondary} onClick={() => void actions.importFile()}>
              <Upload size={16} /> Import file
            </button>
            <button type="button" className={btnSecondary} onClick={() => updateSettings({ lyricsAutoFetch: true })}>
              Turn auto-fetch on
            </button>
          </EmptyState>
        )}
      </div>
    );
  }

  if (doc.instrumental) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.06]">
          <Disc3 size={28} className="text-spotify-green" />
        </div>
        <h3 className="text-xl font-bold text-white">Instrumental track</h3>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-spotify-muted">
          {doc.sourceLabel} lists this track as an instrumental with no lyrics.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" className={btnSecondary} onClick={actions.search}>
            <Search size={15} /> Search manually
          </button>
          <button type="button" className={btnSecondary} onClick={() => void actions.importFile()}>
            <Upload size={15} /> Import file
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {status === 'loading' ? (
        <div className="flex items-center gap-2 border-b border-white/[0.06] bg-white/[0.03] px-4 py-1.5 text-[11px] font-semibold text-spotify-muted">
          <Spinner size={12} /> Refreshing lyrics…
        </div>
      ) : null}
      {message ? (
        <div className="border-b border-white/[0.06] bg-amber-400/[0.07] px-4 py-2 text-[11px] leading-relaxed text-amber-100/80">
          {message}
          {fromCache ? ' (from cache)' : ''}
        </div>
      ) : null}
      {translationError ? (
        <div className="border-b border-white/[0.06] px-4 py-2">
          <ErrorBanner
            className="px-3 py-2 text-xs"
            message={`Translation failed: ${translationError}`}
            onRetry={() => void translate(track.id, doc, settings.translationLanguage, false)}
          />
        </div>
      ) : null}
      {translation?.warning ? (
        <div className="border-b border-white/[0.06] bg-amber-400/[0.06] px-4 py-2 text-[11px] leading-relaxed text-amber-100/80">
          {translation.warning}
        </div>
      ) : null}
      {translationLoading ? (
        <div className="flex items-center gap-2 border-b border-white/[0.06] bg-white/[0.02] px-4 py-1.5 text-[11px] font-semibold text-spotify-muted">
          <Spinner size={12} /> Translating with MyMemory…
        </div>
      ) : null}

      <LyricsView
        doc={doc}
        translation={translation}
        settings={settings}
        currentTimeMs={currentTimeMs}
        variant={variant}
        onSeek={seek}
      />

      {!doc.synced ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-[11px] leading-relaxed text-spotify-muted">
          <span className="flex items-center gap-1.5">
            <FileAudio size={13} />
            Plain text — no timestamps. Add timestamps to enable synced highlighting.
          </span>
          <button
            type="button"
            onClick={actions.edit}
            className="inline-flex items-center gap-1 font-bold text-white transition hover:text-spotify-green"
          >
            <Pencil size={12} /> Add timestamps
          </button>
        </div>
      ) : null}
    </div>
  );
}
