import { ArrowDown, ArrowUp, Clock3, Heart, Play, Plus, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';
import type { Track } from '../lib/types';
import { cn, formatTime } from '../lib/format';
import { Artwork, IconButton, ProviderBadge } from './ui';

export interface TrackListProps {
  tracks: Track[];
  /** Queue order used when a row starts playback. Defaults to `tracks`. */
  contextTracks?: Track[];
  onRemove?: (track: Track, index: number) => void;
  onMove?: (index: number, direction: -1 | 1) => void;
  emptyMessage?: string;
  showHeader?: boolean;
  onTrackPlay?: () => void;
}

export function TrackList({
  tracks,
  contextTracks,
  onRemove,
  onMove,
  emptyMessage = 'No songs here yet.',
  showHeader = true,
  onTrackPlay,
}: TrackListProps) {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const likedIds = useAppStore((s) => s.likedIds);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const openAddToPlaylist = useAppStore((s) => s.openAddToPlaylist);
  const navigate = useAppStore((s) => s.navigate);

  const currentTrack = queue[currentIndex] ?? null;
  const context = contextTracks && contextTracks.length > 0 ? contextTracks : tracks;

  if (tracks.length === 0) {
    return <div className="rounded-xl border border-dashed border-white/10 px-6 py-10 text-center text-sm text-spotify-muted">{emptyMessage}</div>;
  }

  return (
    <div>
      {showHeader ? (
        <div className="track-grid mb-1 border-b border-white/[0.06] px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-spotify-muted">
          <div className="text-center">#</div>
          <div>Title</div>
          <div className="track-col-album track-head-album">Album</div>
          <div className="flex justify-end pr-1">
            <Clock3 size={14} aria-label="Duration" />
          </div>
          <div aria-hidden="true" />
        </div>
      ) : null}

      <div className="flex flex-col">
        {tracks.map((track, index) => {
          const isCurrent = currentTrack?.id === track.id;
          const liked = Boolean(likedIds[track.id]);
          const playThis = () => {
            if (isCurrent) {
              togglePlay();
            } else {
              const contextIndex = context.findIndex((t) => t.id === track.id);
              playContext(context, contextIndex >= 0 ? contextIndex : index);
              onTrackPlay?.();
            }
          };
          return (
            <div
              key={`${track.id}-${index}`}
              className={cn(
                'track-grid group rounded-md px-2 py-1.5 transition-colors hover:bg-white/[0.07]',
                isCurrent && 'bg-white/[0.05]'
              )}
            >
              <button
                type="button"
                onClick={playThis}
                aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                title={isCurrent && isPlaying ? 'Pause' : 'Play'}
                className="flex h-7 w-7 items-center justify-center rounded-full text-sm tabular-nums text-spotify-muted transition hover:text-white"
              >
                {isCurrent ? (
                  isPlaying ? (
                    <span className="flex items-end justify-center gap-[2px]" aria-hidden="true">
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                    </span>
                  ) : (
                    <Play size={14} fill="currentColor" className="text-spotify-green" />
                  )
                ) : (
                  <>
                    <span className="group-hover:hidden">{index + 1}</span>
                    <Play size={14} fill="currentColor" className="hidden group-hover:block group-hover:text-white" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={playThis}
                className="flex min-w-0 items-center gap-3 text-left"
                title={`${track.title} — ${track.artist}`}
              >
                <Artwork item={track} className="h-10 w-10" rounded="rounded" />
                <div className="min-w-0 flex-1">
                  <div className={cn('truncate text-[14.5px] font-semibold leading-snug', isCurrent ? 'text-spotify-green' : 'text-white')}>
                    {track.title}
                  </div>
                  <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-spotify-muted">
                    {track.explicit ? (
                      <span className="shrink-0 rounded-[3px] bg-white/15 px-1 text-[9px] font-bold leading-4 text-white/80" title="Explicit">
                        E
                      </span>
                    ) : null}
                    <span className="truncate">{track.artist}</span>
                    <span className="text-white/20">•</span>
                    <ProviderBadge provider={track.provider} />
                  </div>
                </div>
              </button>

              <div className="track-col-album min-w-0 truncate text-[13px] text-spotify-muted">
                {track.album ? (
                  track.albumId ? (
                    <button
                      type="button"
                      onClick={() => navigate({ name: 'collection', kind: 'album', id: track.albumId as string })}
                      className="max-w-full truncate text-left transition hover:text-white hover:underline"
                      title={`Open album: ${track.album}`}
                    >
                      {track.album}
                    </button>
                  ) : (
                    <span title={track.album}>{track.album}</span>
                  )
                ) : (
                  <span className="text-white/25">—</span>
                )}
              </div>

              <div className="pr-1 text-right text-[13px] tabular-nums text-spotify-muted">
                {formatTime(track.durationMs)}
              </div>

              <div className="flex items-center justify-end gap-0.5">
                <IconButton
                  label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  size="xs"
                  onClick={() => void toggleLike(track)}
                  className={cn(liked ? 'text-spotify-green hover:text-spotify-green' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:opacity-100')}
                >
                  <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
                </IconButton>
                {onMove ? (
                  <>
                    <IconButton label="Move up" size="xs" disabled={index === 0} onClick={() => onMove(index, -1)}>
                      <ArrowUp size={15} />
                    </IconButton>
                    <IconButton label="Move down" size="xs" disabled={index === tracks.length - 1} onClick={() => onMove(index, 1)}>
                      <ArrowDown size={15} />
                    </IconButton>
                  </>
                ) : null}
                {onRemove ? (
                  <IconButton label="Remove from playlist" size="xs" onClick={() => onRemove(track, index)}>
                    <X size={16} />
                  </IconButton>
                ) : (
                  <IconButton
                    label="Add to playlist"
                    size="xs"
                    onClick={() => openAddToPlaylist(track)}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:opacity-100"
                  >
                    <Plus size={16} />
                  </IconButton>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
