import { useEffect, useState, type CSSProperties } from 'react';
import {
  Download,
  Minimize2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { artworkSrc } from '../../lib/artwork';
import { clamp, errorMessage, formatTime, originLabel } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { useLyricsStore } from '../../store/useLyricsStore';
import { usePlayerStore } from '../../store/usePlayer';
import { Artwork, IconButton, ProviderBadge, Spinner, SyncBadge } from '../ui';
import { LyricsContent } from './LyricsContent';
import { LyricsStylePopover } from './LyricsStylePopover';
import { TranslationControls } from './TranslationControls';
import { useLyricsActions } from './useLyricsActions';

export function FullscreenLyrics() {
  const track = usePlayerStore((s) => s.queue[s.currentIndex] ?? null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoading = usePlayerStore((s) => s.isLoading);
  const currentTimeMs = usePlayerStore((s) => s.currentTimeMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const previewMode = usePlayerStore((s) => s.previewMode);
  const error = usePlayerStore((s) => s.error);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const previous = usePlayerStore((s) => s.previous);
  const next = usePlayerStore((s) => s.next);
  const seek = usePlayerStore((s) => s.seek);

  const doc = useLyricsStore((s) => s.doc);
  const status = useLyricsStore((s) => s.status);
  const setFullscreen = useLyricsStore((s) => s.setFullscreen);
  const actions = useLyricsActions(track);

  const [styleOpen, setStyleOpen] = useState(false);

  useEffect(() => {
    if (!track) setFullscreen(false);
  }, [track, setFullscreen]);

  if (!track) return null;

  const background = artworkSrc(track);
  const handleOpenExternal = (url: string) => {
    void openUrl(url).catch((err) => {
      useAppStore.getState().toast(`Could not open the link: ${errorMessage(err)}`, 'error');
    });
  };
  const effectiveDuration = durationMs > 0 ? durationMs : track.durationMs || 0;
  const progress = effectiveDuration > 0 ? clamp((currentTimeMs / effectiveDuration) * 100, 0, 100) : 0;

  return (
    <div className="animate-fade-in fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[#080808] text-white">
      {/* Blurred artwork backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {background ? (
          <img src={background} alt="" className="h-full w-full scale-125 object-cover opacity-25 blur-[90px]" aria-hidden="true" />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_30%_20%,#134e35,transparent_55%),radial-gradient(circle_at_80%_70%,#1c2a4a,transparent_50%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/70 to-black/95" />
      </div>

      {/* Top bar */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4 px-6 pb-2 pt-6 md:px-10">
        <div className="flex min-w-0 items-center gap-4">
          <Artwork item={track} className="h-14 w-14 md:h-16 md:w-16" rounded="rounded-xl" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-xl font-extrabold tracking-tight md:text-2xl" title={track.title}>
                {track.title}
              </h1>
              {previewMode ? (
                <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white/70">
                  Preview
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-white/65">
              <span className="truncate">{track.artist}</span>
              <ProviderBadge provider={track.provider} />
              {doc ? (
                <>
                  <span className="hidden text-white/25 sm:inline">•</span>
                  <span className="hidden max-w-[220px] truncate text-xs text-white/55 sm:inline" title={`${doc.sourceLabel} · ${originLabel(doc.origin)}`}>
                    {doc.sourceLabel} · {originLabel(doc.origin)}
                  </span>
                  {!doc.instrumental ? <SyncBadge synced={doc.synced} wordSynced={doc.wordSynced} /> : null}
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <TranslationControls className="w-[230px]" />
          <div className="relative">
            <IconButton
              label="Lyrics appearance"
              active={styleOpen}
              onClick={() => setStyleOpen((v) => !v)}
              className="bg-white/[0.06]"
            >
              <SlidersHorizontal size={16} />
            </IconButton>
            <LyricsStylePopover open={styleOpen} onClose={() => setStyleOpen(false)} />
          </div>
          <IconButton label="Search lyrics manually" onClick={actions.search} className="bg-white/[0.06]">
            <Search size={16} />
          </IconButton>
          <IconButton label="Edit lyrics and timestamps" onClick={actions.edit} disabled={!doc} className="bg-white/[0.06]">
            <Pencil size={15} />
          </IconButton>
          <IconButton label="Import lyrics file" onClick={() => void actions.importFile()} className="bg-white/[0.06]">
            <Upload size={15} />
          </IconButton>
          <IconButton label="Export lyrics as LRC" onClick={() => void actions.exportFile()} disabled={!doc} className="bg-white/[0.06]">
            <Download size={15} />
          </IconButton>
          <IconButton label="Reset to automatic lyrics" onClick={() => void actions.reset()} className="bg-white/[0.06]">
            <RotateCcw size={15} />
          </IconButton>
          <IconButton label="Refresh lyrics" onClick={actions.refresh} disabled={status === 'loading'} className="bg-white/[0.06]">
            <RefreshCw size={15} className={status === 'loading' ? 'animate-spin' : ''} />
          </IconButton>
          <IconButton
            label="Exit full screen lyrics (Esc)"
            onClick={() => setFullscreen(false)}
            className="bg-white/[0.1] text-white hover:bg-white/20"
          >
            <Minimize2 size={17} />
          </IconButton>
        </div>
      </div>

      {/* Lyrics */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <LyricsContent variant="fullscreen" />
      </div>

      {/* Bottom transport */}
      <div className="relative z-10 border-t border-white/[0.07] bg-black/35 px-6 py-4 backdrop-blur-md md:px-10">
        <div className="mx-auto w-full max-w-3xl">
          {error ? (
            <div className="mb-2 flex items-center justify-center gap-3 text-center text-xs text-amber-200/90" title={error}>
              <span className="truncate">{error}</span>
              {track.externalUrl ? (
                <button
                  type="button"
                  onClick={() => handleOpenExternal(track.externalUrl as string)}
                  className="shrink-0 font-bold text-white underline underline-offset-2"
                >
                  Open externally
                </button>
              ) : null}
            </div>
          ) : (
            <div className="mb-2 flex items-center gap-3">
              <span className="w-10 text-right text-[11px] tabular-nums text-white/60">{formatTime(currentTimeMs)}</span>
              <input
                type="range"
                className="sq-range flex-1"
                aria-label="Seek"
                min={0}
                max={Math.max(1, effectiveDuration)}
                step={250}
                value={Math.min(currentTimeMs, Math.max(1, effectiveDuration))}
                disabled={effectiveDuration <= 0}
                onChange={(event) => seek(Number(event.target.value))}
                style={{ '--fill': `${progress}%` } as CSSProperties}
              />
              <span className="w-10 text-[11px] tabular-nums text-white/60">{formatTime(effectiveDuration)}</span>
            </div>
          )}
          <div className="flex items-center justify-center gap-5">
            <IconButton label="Previous track" onClick={() => previous()} className="bg-white/[0.06] text-white/80 hover:bg-white/15 hover:text-white" size="md">
              <SkipBack size={20} fill="currentColor" />
            </IconButton>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 active:scale-95"
            >
              {isLoading && !isPlaying ? (
                <Spinner size={22} className="text-black" />
              ) : isPlaying ? (
                <Pause size={22} fill="currentColor" />
              ) : (
                <Play size={22} fill="currentColor" className="translate-x-[1px]" />
              )}
            </button>
            <IconButton label="Next track" onClick={() => next(false)} className="bg-white/[0.06] text-white/80 hover:bg-white/15 hover:text-white" size="md">
              <SkipForward size={20} fill="currentColor" />
            </IconButton>
          </div>
        </div>
      </div>
    </div>
  );
}
