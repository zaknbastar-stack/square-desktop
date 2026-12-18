import { useEffect } from 'react';
import { Clock3, Heart, History, Play, Plus, Shuffle, Trash2 } from 'lucide-react';
import { cn, formatTime, relativeTime } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';
import { Artwork, btnPrimary, btnSecondary, EmptyState, IconButton, ProviderBadge } from '../components/ui';

export function RecentPage() {
  const history = useAppStore((s) => s.playHistory);
  const refreshPlayHistory = useAppStore((s) => s.refreshPlayHistory);
  const clearPlayHistory = useAppStore((s) => s.clearPlayHistory);
  const likedIds = useAppStore((s) => s.likedIds);
  const toggleLike = useAppStore((s) => s.toggleLike);
  const openAddToPlaylist = useAppStore((s) => s.openAddToPlaylist);
  const navigate = useAppStore((s) => s.navigate);

  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const playShuffled = usePlayerStore((s) => s.playShuffled);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  useEffect(() => {
    void refreshPlayHistory();
  }, [refreshPlayHistory]);

  const tracks = history.map((entry) => entry.track);
  const currentTrack = queue[currentIndex] ?? null;

  return (
    <div className="px-6 pb-12 pt-2">
      <section className="mb-6 rounded-2xl border border-white/[0.06] bg-[radial-gradient(120%_130%_at_0%_0%,rgba(20,184,166,0.24),rgba(15,118,110,0.08)_48%,rgba(255,255,255,0)_100%)] p-5">
        <div className="flex flex-wrap items-end gap-5">
          <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0f766e] via-[#14b8a6] to-[#99f6e4] shadow-card">
            <History size={50} className="text-white drop-shadow" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/70">History</div>
            <h1 className="mt-1 text-[32px] font-extrabold leading-tight tracking-tight text-white md:text-[40px]">Recently Played</h1>
            <p className="mt-2 text-sm text-white/70">
              {history.length} {history.length === 1 ? 'entry' : 'entries'} · saved on this computer
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={btnPrimary} disabled={history.length === 0} onClick={() => playContext(tracks, 0)}>
                <Play size={16} fill="currentColor" /> Play all
              </button>
              <button type="button" className={btnSecondary} disabled={history.length === 0} onClick={() => playShuffled(tracks, 0)}>
                <Shuffle size={15} /> Shuffle
              </button>
              {history.length > 0 ? (
                <button type="button" className={btnSecondary} onClick={() => void clearPlayHistory()}>
                  <Trash2 size={15} /> Clear history
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {history.length === 0 ? (
        <EmptyState
          icon={<History size={26} />}
          title="Nothing played yet"
          description="Tracks start appearing here as soon as playback begins. Only songs played in Square Desktop are recorded."
        >
          <button type="button" className={btnPrimary} onClick={() => navigate({ name: 'search' })}>
            Find something to play
          </button>
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl bg-black/20 px-2 py-2">
          <div className="mb-1 flex items-center gap-3 border-b border-white/[0.06] px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-spotify-muted">
            <span className="w-7 text-center">#</span>
            <span className="flex-1">Title</span>
            <span className="hidden items-center gap-1 sm:flex">
              <Clock3 size={12} /> Played
            </span>
            <span className="w-24 text-right">Actions</span>
          </div>
          <div className="scroll-thin">
            {history.map((entry, index) => {
              const { track } = entry;
              const isCurrent = currentTrack?.id === track.id;
              const liked = Boolean(likedIds[track.id]);
              const playThis = () => {
                if (isCurrent) togglePlay();
                else playContext(tracks, index);
              };
              return (
                <div
                  key={entry.id}
                  className={cn(
                    'group flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-white/[0.06]',
                    isCurrent && 'bg-white/[0.05]'
                  )}
                >
                  <button
                    type="button"
                    onClick={playThis}
                    aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-sm tabular-nums text-spotify-muted transition hover:text-white"
                  >
                    {isCurrent && isPlaying ? (
                      <span className="flex items-end gap-[2px]" aria-hidden="true">
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                      </span>
                    ) : isCurrent ? (
                      <Play size={14} fill="currentColor" className="text-spotify-green" />
                    ) : (
                      <span className="group-hover:hidden">{index + 1}</span>
                    )}
                    {!isCurrent ? (
                      <Play size={14} fill="currentColor" className="hidden text-white group-hover:block" />
                    ) : null}
                  </button>
                  <button type="button" onClick={playThis} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <Artwork item={track} className="h-10 w-10" rounded="rounded" />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[14.5px] font-semibold leading-snug', isCurrent ? 'text-spotify-green' : 'text-white')}>
                        {track.title}
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-spotify-muted">
                        <span className="truncate">{track.artist}</span>
                        <ProviderBadge provider={track.provider} />
                      </span>
                    </span>
                  </button>
                  <span className="hidden w-24 shrink-0 text-right text-xs tabular-nums text-spotify-muted sm:block" title={new Date(entry.playedAt).toLocaleString()}>
                    {relativeTime(entry.playedAt)}
                  </span>
                  <span className="w-10 shrink-0 text-right text-xs tabular-nums text-spotify-muted">{formatTime(track.durationMs)}</span>
                  <div className="flex w-[68px] shrink-0 items-center justify-end gap-0.5">
                    <IconButton
                      label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                      size="xs"
                      onClick={() => void toggleLike(track)}
                      className={cn(liked ? 'text-spotify-green hover:text-spotify-green' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
                    >
                      <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
                    </IconButton>
                    <IconButton
                      label="Add to playlist"
                      size="xs"
                      onClick={() => openAddToPlaylist(track)}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Plus size={16} />
                    </IconButton>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
