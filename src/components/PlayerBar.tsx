import type { CSSProperties } from 'react';
import {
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
    <footer className="relative z-20 flex h-[84px] shrink-0 items-center gap-3 border-t border-white/[0.08] bg-black px-4">
      {/* Now playing */}
      <div className="flex w-[26%] min-w-[190px] max-w-[320px] items-center gap-3">
        {track ? (
          <>
            <Artwork item={track} className="h-14 w-14" rounded="rounded-md" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {track.albumId ? (
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'collection', kind: 'album', id: track.albumId as string })}
                    className="truncate text-left text-sm font-bold text-white transition hover:underline"
                    title={track.title}
                  >
                    {track.title}
                  </button>
                ) : (
                  <span className="truncate text-sm font-bold text-white" title={track.title}>
                    {track.title}
                  </span>
                )}
                {previewMode ? (
                  <span
                    className="shrink-0 rounded-[4px] bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white/70"
                    title="Spotify 30-second preview (full songs open in Spotify)"
                  >
                    Preview
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 truncate text-xs text-spotify-muted">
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
              <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
            </IconButton>
          </>
        ) : (
          <>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-white/[0.06]">
              <Music2 size={22} className="text-white/30" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white/80">Nothing playing</div>
              <div className="truncate text-xs text-spotify-muted">Pick a song to get started</div>
            </div>
          </>
        )}
      </div>

      {/* Transport and progress */}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center">
        <div className="flex items-center gap-2 sm:gap-3">
          <IconButton
            label={isShuffled ? 'Turn shuffle off' : 'Turn shuffle on'}
            active={isShuffled}
            disabled={!track}
            onClick={toggleShuffle}
            className="relative"
          >
            <Shuffle size={17} />
            {isShuffled ? <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify-green" /> : null}
          </IconButton>
          <IconButton label="Previous track" disabled={!track} onClick={() => previous()} size="md">
            <SkipBack size={20} fill="currentColor" />
          </IconButton>
          <button
            type="button"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause' : 'Play'}
            disabled={!track}
            onClick={togglePlay}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black transition hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
          >
            {isLoading && !isPlaying ? (
              <Spinner size={18} className="text-black" />
            ) : isPlaying ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" className="translate-x-[1px]" />
            )}
          </button>
          <IconButton label="Next track" disabled={!track} onClick={() => next(false)} size="md">
            <SkipForward size={20} fill="currentColor" />
          </IconButton>
          <IconButton
            label={repeat === 'one' ? 'Repeat one track' : repeat === 'all' ? 'Repeat queue' : 'Repeat off'}
            active={repeat !== 'off'}
            disabled={!track}
            onClick={cycleRepeat}
            className="relative"
          >
            {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
            {repeat !== 'off' ? <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify-green" /> : null}
          </IconButton>
        </div>

        {error && track ? (
          <div className="mt-1 flex max-w-full items-center gap-2 px-2 text-[11px] leading-tight text-amber-300/90" title={error}>
            <span className="truncate">{error}</span>
            {track.externalUrl ? (
              <button type="button" onClick={() => void handleOpenExternal()} className="shrink-0 font-bold text-white underline underline-offset-2 hover:text-spotify-green">
                Open in {providerLabel(track.provider)}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-1 flex w-full max-w-[600px] items-center gap-2">
            <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-spotify-muted">{formatTime(currentTimeMs)}</span>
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
            <span className="w-10 shrink-0 text-[11px] tabular-nums text-spotify-muted">{formatTime(effectiveDuration)}</span>
          </div>
        )}
      </div>

      {/* Right controls */}
      <div className="flex w-[26%] min-w-[190px] max-w-[320px] items-center justify-end gap-0.5">
        <IconButton label={rightPanelOpen ? 'Hide lyrics panel' : 'Show lyrics panel'} active={rightPanelOpen} onClick={toggleRightPanel}>
          <MicVocal size={18} />
        </IconButton>
        <IconButton label="Queue" onClick={() => setQueueModalOpen(true)} disabled={queue.length === 0}>
          <ListMusic size={18} />
        </IconButton>
        {track?.externalUrl ? (
          <IconButton label={`Open in ${providerLabel(track.provider)}`} onClick={() => void handleOpenExternal()}>
            <ExternalLink size={17} />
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
    </footer>
  );
}
