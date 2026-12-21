import type { CSSProperties } from 'react';
import {
  ChevronUp,
  ExternalLink,
  Heart,
  ListMusic,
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
} from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';
import { cn, formatTime, providerLabel } from '../lib/format';
import { Artwork, IconButton, Spinner } from './ui';

/**
 * Persistent mini-player dock.
 *
 * It is mounted once by App outside the page switch, so it stays visible on
 * every screen and never reloads the audio engine while the user navigates.
 */
export function PlayerBar() {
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
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const likedIds = useAppStore((s) => s.likedIds);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const navigate = useAppStore((s) => s.navigate);
  const rightPanelOpen = useAppStore((s) => s.settings.rightPanelOpen);
  const toggleRightPanel = useAppStore((s) => s.toggleRightPanel);
  const setQueueModalOpen = useAppStore((s) => s.setQueueModalOpen);
  const openNowPlaying = useAppStore((s) => s.openNowPlaying);
  const toast = useAppStore((s) => s.toast);

  const track = queue[currentIndex] ?? null;
  const liked = track ? Boolean(likedIds[track.id]) : false;
  const effectiveDuration = durationMs > 0 ? durationMs : track?.durationMs || 0;
  const progress = effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTimeMs / effectiveDuration) * 100)) : 0;
  const volumeValue = muted ? 0 : volume;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const handleOpenExternal = async () => {
    if (!track?.externalUrl) return;
    try {
      await openUrl(track.externalUrl);
    } catch (err) {
      toast(`Could not open the link: ${String(err)}`, 'error');
    }
  };

  return (
    <footer className="relative z-30 shrink-0 px-2.5 pb-2.5 pt-1" data-testid="mini-player">
      <div className="mini-dock relative flex h-[78px] items-center gap-4 px-4">
        {/* Playback progress hairline */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-white/[0.05]" aria-hidden="true">
          <div
            className="h-full rounded-r-full bg-gradient-to-r from-spotify-green/70 to-spotify-green transition-[width] duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Now playing: artwork, title, artist */}
        <div className="flex min-w-0 flex-1 items-center gap-3 md:w-[27%] md:min-w-[210px] md:max-w-[340px] md:flex-none">
          {track ? (
            <>
              <button
                type="button"
                onClick={openNowPlaying}
                aria-label="Open Now Playing"
                title="Open Now Playing"
                className="group relative shrink-0 rounded-xl"
              >
                <Artwork item={track} className="h-[54px] w-[54px]" rounded="rounded-xl" />
                <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                  <ChevronUp size={20} className="text-white" aria-hidden="true" />
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openNowPlaying}
                    className="truncate text-left text-[14px] font-bold tracking-[-0.01em] text-white transition hover:text-spotify-green"
                    title={`${track.title} — open Now Playing`}
                  >
                    {track.title}
                  </button>
                  {previewMode ? (
                    <span
                      className="shrink-0 rounded-md border border-white/10 bg-white/[0.07] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white/65"
                      title="Spotify 30-second preview (full songs open in Spotify)"
                    >
                      Preview
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate text-[12px] text-spotify-muted">
                  {track.artistId ? (
                    <button
                      type="button"
                      onClick={() => navigate({ name: 'collection', kind: 'artist', id: track.artistId as string })}
                      className="max-w-full truncate text-left transition hover:text-white hover:underline"
                      title={track.artist}
                    >
                      {track.artist}
                    </button>
                  ) : (
                    track.artist
                  )}
                </div>
              </div>
              <IconButton
                label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                onClick={() => void toggleLike(track)}
                className={cn(liked && 'text-spotify-green hover:text-spotify-green')}
              >
                <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
              </IconButton>
            </>
          ) : (
            <>
              <div className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.04]">
                <Music2 size={22} className="text-white/30" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-bold text-white/85">Nothing playing</div>
                <div className="mt-0.5 truncate text-[12px] text-spotify-muted">Pick a song to start the music</div>
              </div>
            </>
          )}
        </div>

        {/* Transport and progress */}
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1">
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <IconButton
              label={isShuffled ? 'Turn shuffle off' : 'Turn shuffle on'}
              active={isShuffled}
              disabled={!track}
              onClick={toggleShuffle}
              className="relative hidden lg:inline-flex"
            >
              <Shuffle size={16} />
              {isShuffled ? <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify-green" /> : null}
            </IconButton>
            <IconButton label="Previous track" disabled={!track} onClick={() => previous()} size="md">
              <SkipBack size={19} fill="currentColor" />
            </IconButton>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause' : 'Play'}
              disabled={!track}
              onClick={togglePlay}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-black shadow-[0_6px_20px_rgba(0,0,0,0.4)] transition-all duration-200 hover:scale-105 hover:bg-spotify-green active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100 disabled:hover:bg-white"
            >
              {isLoading && !isPlaying ? (
                <Spinner size={19} className="text-black" />
              ) : isPlaying ? (
                <Pause size={19} fill="currentColor" />
              ) : (
                <Play size={19} fill="currentColor" className="translate-x-[1px]" />
              )}
            </button>
            <IconButton label="Next track" disabled={!track} onClick={() => next(false)} size="md">
              <SkipForward size={19} fill="currentColor" />
            </IconButton>
            <IconButton
              label={repeat === 'one' ? 'Repeat one track' : repeat === 'all' ? 'Repeat queue' : 'Repeat off'}
              active={repeat !== 'off'}
              disabled={!track}
              onClick={cycleRepeat}
              className="relative hidden lg:inline-flex"
            >
              {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
              {repeat !== 'off' ? <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify-green" /> : null}
            </IconButton>
          </div>

          {error && track ? (
            <div className="mt-0.5 flex max-w-full items-center gap-2 px-2 text-[11px] leading-tight text-amber-300/90" title={error}>
              <span className="truncate">{error}</span>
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
            <div className="flex w-full max-w-[560px] items-center gap-2.5">
              <span className="w-9 shrink-0 text-right text-[10.5px] tabular-nums text-spotify-muted">{formatTime(currentTimeMs)}</span>
              <input
                type="range"
                className="sq-range flex-1"
                aria-label="Seek"
                min={0}
                max={Math.max(1, effectiveDuration)}
                step={250}
                value={Math.min(currentTimeMs, Math.max(1, effectiveDuration))}
                disabled={!track || effectiveDuration <= 0}
                onChange={(event) => seek(Number(event.target.value))}
                style={{ '--fill': `${progress}%` } as CSSProperties}
              />
              <span className="w-9 shrink-0 text-[10.5px] tabular-nums text-spotify-muted">{formatTime(effectiveDuration)}</span>
            </div>
          )}
        </div>

        {/* Right controls */}
        <div className="hidden items-center justify-end gap-0.5 md:flex md:w-[27%] md:min-w-[190px] md:max-w-[340px]">
          <IconButton label="Expand player" onClick={openNowPlaying} disabled={!track}>
            <ChevronUp size={18} />
          </IconButton>
          <IconButton label={rightPanelOpen ? 'Hide lyrics panel' : 'Show lyrics panel'} active={rightPanelOpen} onClick={toggleRightPanel}>
            <MicVocal size={18} />
          </IconButton>
          <IconButton label="Queue" onClick={() => setQueueModalOpen(true)} disabled={queue.length === 0}>
            <ListMusic size={18} />
          </IconButton>
          {track?.externalUrl ? (
            <IconButton label={`Open in ${providerLabel(track.provider)}`} onClick={() => void handleOpenExternal()}>
              <ExternalLink size={16} />
            </IconButton>
          ) : null}
          <IconButton label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
            <VolumeIcon size={18} />
          </IconButton>
          <input
            type="range"
            className="sq-range w-[84px]"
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
    </footer>
  );
}
