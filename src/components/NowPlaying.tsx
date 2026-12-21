import { useState, type CSSProperties } from 'react';
import {
  ChevronDown,
  ExternalLink,
  Heart,
  ListMusic,
  Maximize2,
  MicVocal,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { artworkSrc } from '../lib/artwork';
import { clamp, cn, errorMessage, formatTime, originLabel, providerLabel } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { useLyricsStore } from '../store/useLyricsStore';
import { usePlayerStore } from '../store/usePlayer';
import { Artwork, IconButton, ProviderBadge, Spinner, SyncBadge } from './ui';
import { LyricsContent } from './lyrics/LyricsContent';

/**
 * Expanded Now Playing screen.
 *
 * Rendered above the library shell but below the persistent mini-player dock,
 * so the same playback session, queue and audio engine stay active while it
 * is open. Lyrics, queue, shuffle, repeat and the progress bar are handled by
 * the same stores as the rest of the app.
 */
export function NowPlaying() {
  const open = useAppStore((s) => s.nowPlayingOpen);
  const closeNowPlaying = useAppStore((s) => s.closeNowPlaying);
  const setQueueModalOpen = useAppStore((s) => s.setQueueModalOpen);
  const likedIds = useAppStore((s) => s.likedIds);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const navigate = useAppStore((s) => s.navigate);
  const toast = useAppStore((s) => s.toast);

  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoading = usePlayerStore((s) => s.isLoading);
  const currentTimeMs = usePlayerStore((s) => s.currentTimeMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const repeat = usePlayerStore((s) => s.repeat);
  const error = usePlayerStore((s) => s.error);
  const previewMode = usePlayerStore((s) => s.previewMode);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const previous = usePlayerStore((s) => s.previous);
  const next = usePlayerStore((s) => s.next);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const doc = useLyricsStore((s) => s.doc);
  const lyricsStatus = useLyricsStore((s) => s.status);
  const setFullscreenLyrics = useLyricsStore((s) => s.setFullscreen);

  const [showLyrics, setShowLyrics] = useState(false);

  if (!open) return null;

  const track = queue[currentIndex] ?? null;
  const liked = track ? Boolean(likedIds[track.id]) : false;
  const background = artworkSrc(track);
  const effectiveDuration = durationMs > 0 ? durationMs : track?.durationMs || 0;
  const progress = effectiveDuration > 0 ? clamp((currentTimeMs / effectiveDuration) * 100, 0, 100) : 0;
  const volumeValue = muted ? 0 : volume;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const handleOpenExternal = async () => {
    if (!track?.externalUrl) return;
    try {
      await openUrl(track.externalUrl);
    } catch (err) {
      toast(`Could not open the link: ${errorMessage(err)}`, 'error');
    }
  };

  return (
    <section
      data-testid="now-playing"
      aria-label="Now Playing"
      className="animate-fade-in fixed inset-x-0 top-0 bottom-[var(--mini-player-space)] z-40 flex flex-col overflow-hidden bg-[#07080a] text-white"
    >
      {/* Ambient blurred artwork backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {background ? (
          <img src={background} alt="" className="h-full w-full scale-125 object-cover opacity-30 blur-[110px]" />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_25%_15%,rgba(30,215,96,0.20),transparent_55%),radial-gradient(circle_at_82%_78%,rgba(59,130,246,0.14),transparent_50%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#07080a]/70 via-[#08090c]/85 to-[#07080a]" />
      </div>

      {/* Header */}
      <header className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 px-6 pb-2 pt-5 md:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <IconButton label="Close Now Playing" onClick={closeNowPlaying} className="glass-chip h-10 w-10 text-white">
            <ChevronDown size={20} />
          </IconButton>
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-spotify-green/90">Now Playing</div>
            <div className="mt-0.5 truncate text-[12px] text-spotify-muted">
              {queue.length > 0 ? `${currentIndex + 1} of ${queue.length} in the queue` : 'Queue is empty'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLyrics((value) => !value)}
            aria-label={showLyrics ? 'Hide lyrics pane' : 'Show lyrics pane'}
            aria-pressed={showLyrics}
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold transition-all duration-200',
              showLyrics ? 'bg-spotify-green text-black shadow-glow hover:bg-spotify-greenBright' : 'glass-chip text-white/85 hover:text-white'
            )}
          >
            <MicVocal size={15} />
            Lyrics
          </button>
          <button
            type="button"
            onClick={() => setQueueModalOpen(true)}
            disabled={queue.length === 0}
            aria-label="Open queue"
            className="glass-chip inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold text-white/85 transition-all duration-200 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ListMusic size={15} />
            Queue
          </button>
          <IconButton
            label="Full screen lyrics"
            onClick={() => setFullscreenLyrics(true)}
            disabled={!track}
            className="glass-chip h-9 w-9"
          >
            <Maximize2 size={15} />
          </IconButton>
        </div>
      </header>

      {!track ? (
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-8 text-center">
          <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl border border-white/[0.07] bg-white/[0.04]">
            <Music2 size={32} className="text-white/35" />
          </div>
          <h2 className="text-2xl font-extrabold tracking-[-0.025em]">Nothing playing</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-spotify-muted">
            Start a song from Home, Search or Your Library. The music keeps playing while you move between pages.
          </p>
          <button
            type="button"
            onClick={closeNowPlaying}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black transition hover:scale-[1.02] hover:bg-spotify-green"
          >
            Browse music
          </button>
        </div>
      ) : (
        <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1560px] flex-1 gap-6 px-6 pb-6 pt-2 md:px-8">
          {/* Large artwork and controls */}
          <div className="scroll-thin flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-7 overflow-y-auto py-2 xl:flex-row xl:gap-10">
            <div className="relative shrink-0">
              <div className="pointer-events-none absolute -inset-8 rounded-[44px] bg-spotify-green/15 blur-3xl" aria-hidden="true" />
              <Artwork
                item={track}
                alt={`${track.title} album artwork`}
                className="aspect-square w-[min(44vh,330px)] max-w-full shadow-[0_36px_90px_rgba(0,0,0,0.7)] ring-white/[0.1] xl:w-[min(52vh,400px)]"
                rounded="rounded-[26px]"
              />
            </div>

            <div className="flex w-full min-w-0 max-w-[470px] flex-col">
              <div className="flex flex-wrap items-center gap-2">
                <ProviderBadge provider={track.provider} />
                {previewMode ? (
                  <span className="rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white/65">
                    Preview
                  </span>
                ) : null}
                {track.explicit ? (
                  <span className="rounded-[3px] bg-white/15 px-1 text-[9px] font-bold leading-4 text-white/80" title="Explicit">
                    E
                  </span>
                ) : null}
              </div>

              <h1 className="mt-3 break-words text-[clamp(26px,3vw,42px)] font-extrabold leading-[1.05] tracking-[-0.03em] text-white">
                {track.title}
              </h1>
              <div className="mt-2.5 text-[16px] font-semibold text-white/75">
                {track.artistId ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeNowPlaying();
                      navigate({ name: 'collection', kind: 'artist', id: track.artistId as string });
                    }}
                    className="text-left transition hover:text-white hover:underline"
                  >
                    {track.artist}
                  </button>
                ) : (
                  track.artist
                )}
              </div>
              {track.album ? (
                <div className="mt-1 text-[13px] text-spotify-muted">
                  {track.albumId ? (
                    <button
                      type="button"
                      onClick={() => {
                        closeNowPlaying();
                        navigate({ name: 'collection', kind: 'album', id: track.albumId as string });
                      }}
                      className="text-left transition hover:text-white hover:underline"
                    >
                      {track.album}
                    </button>
                  ) : (
                    track.album
                  )}
                  {track.year ? <span> · {track.year}</span> : null}
                </div>
              ) : null}

              {/* Scrubbable progress bar */}
              {error ? (
                <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/15 bg-amber-400/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-amber-100/85">
                  <span className="min-w-0 flex-1 break-words">{error}</span>
                  {track.externalUrl ? (
                    <button
                      type="button"
                      onClick={() => void handleOpenExternal()}
                      className="shrink-0 font-bold text-white underline underline-offset-2 hover:text-spotify-green"
                    >
                      Open in {providerLabel(track.provider)}
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="mt-7">
                  <input
                    type="range"
                    className="sq-range"
                    aria-label="Seek"
                    min={0}
                    max={Math.max(1, effectiveDuration)}
                    step={250}
                    value={Math.min(currentTimeMs, Math.max(1, effectiveDuration))}
                    disabled={effectiveDuration <= 0}
                    onChange={(event) => seek(Number(event.target.value))}
                    style={{ '--fill': `${progress}%` } as CSSProperties}
                  />
                  <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-spotify-muted">
                    <span>{formatTime(currentTimeMs)}</span>
                    <span>{formatTime(effectiveDuration)}</span>
                  </div>
                </div>
              )}

              {/* Transport: shuffle, previous, play/pause, next, repeat */}
              <div className="mt-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1">
                  <IconButton
                    label={isShuffled ? 'Turn shuffle off' : 'Turn shuffle on'}
                    active={isShuffled}
                    onClick={toggleShuffle}
                    className="relative h-10 w-10"
                  >
                    <Shuffle size={18} />
                    {isShuffled ? <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify-green" /> : null}
                  </IconButton>
                  <IconButton
                    label={repeat === 'one' ? 'Repeat one track' : repeat === 'all' ? 'Repeat queue' : 'Repeat off'}
                    active={repeat !== 'off'}
                    onClick={cycleRepeat}
                    className="relative h-10 w-10"
                  >
                    {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
                    {repeat !== 'off' ? <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify-green" /> : null}
                  </IconButton>
                </div>

                <div className="flex items-center gap-2.5">
                  <IconButton label="Previous track" onClick={() => previous()} size="md">
                    <SkipBack size={22} fill="currentColor" />
                  </IconButton>
                  <button
                    type="button"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    title={isPlaying ? 'Pause' : 'Play'}
                    onClick={togglePlay}
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-black shadow-[0_12px_32px_rgba(0,0,0,0.5)] transition-all duration-200 hover:scale-105 hover:bg-spotify-green active:scale-95"
                  >
                    {isLoading && !isPlaying ? (
                      <Spinner size={24} className="text-black" />
                    ) : isPlaying ? (
                      <Pause size={24} fill="currentColor" />
                    ) : (
                      <Play size={24} fill="currentColor" className="translate-x-[1px]" />
                    )}
                  </button>
                  <IconButton label="Next track" onClick={() => next(false)} size="md">
                    <SkipForward size={22} fill="currentColor" />
                  </IconButton>
                </div>

                <div className="flex items-center gap-1">
                  <IconButton
                    label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    onClick={() => void toggleLike(track)}
                    className={cn('h-10 w-10', liked && 'text-spotify-green hover:text-spotify-green')}
                  >
                    <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
                  </IconButton>
                  {track.externalUrl ? (
                    <IconButton
                      label={`Open in ${providerLabel(track.provider)}`}
                      onClick={() => void handleOpenExternal()}
                      className="h-10 w-10"
                    >
                      <ExternalLink size={17} />
                    </IconButton>
                  ) : null}
                </div>
              </div>

              {/* Volume */}
              <div className="mt-3 flex items-center justify-end gap-2">
                <IconButton label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
                  <VolumeIcon size={17} />
                </IconButton>
                <input
                  type="range"
                  className="sq-range w-[130px]"
                  aria-label="Volume"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(volumeValue * 100)}
                  onChange={(event) => setVolume(Number(event.target.value) / 100)}
                  style={{ '--fill': `${Math.round(volumeValue * 100)}%` } as CSSProperties}
                />
              </div>
            </div>
          </div>

          {/* Lyrics access: in-screen lyrics pane */}
          {showLyrics ? (
            <aside
              data-testid="now-playing-lyrics"
              className="glass-panel flex min-h-0 w-[min(40vw,440px)] shrink-0 flex-col overflow-hidden rounded-2xl"
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-spotify-muted">
                    <MicVocal size={14} />
                    Lyrics
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    {doc ? (
                      <>
                        <span
                          className="max-w-[190px] truncate text-[11px] font-semibold text-white/80"
                          title={`${doc.sourceLabel} · ${originLabel(doc.origin)}`}
                        >
                          {doc.sourceLabel} · {originLabel(doc.origin)}
                        </span>
                        {!doc.instrumental ? <SyncBadge synced={doc.synced} wordSynced={doc.wordSynced} /> : null}
                      </>
                    ) : (
                      <span className="text-[11px] text-spotify-muted">
                        {lyricsStatus === 'loading' ? 'Selecting the best lyrics result…' : 'Lyrics for this track'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <IconButton label="Open full screen lyrics" onClick={() => setFullscreenLyrics(true)}>
                    <Maximize2 size={15} />
                  </IconButton>
                  <IconButton label="Hide lyrics in Now Playing" onClick={() => setShowLyrics(false)}>
                    <X size={16} />
                  </IconButton>
                </div>
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <LyricsContent variant="panel" />
              </div>
            </aside>
          ) : null}
        </div>
      )}
    </section>
  );
}
