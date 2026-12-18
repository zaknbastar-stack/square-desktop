import { ListMusic, Play, X } from 'lucide-react';
import { formatTime } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { usePlayerStore } from '../../store/usePlayer';
import { Artwork, btnSecondary, EmptyState, IconButton, Modal, ProviderBadge } from '../ui';

export function QueueModal() {
  const open = useAppStore((s) => s.queueModalOpen);
  const setOpen = useAppStore((s) => s.setQueueModalOpen);
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const jumpTo = usePlayerStore((s) => s.jumpTo);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearUpcoming = usePlayerStore((s) => s.clearUpcoming);

  const close = () => setOpen(false);
  const current = queue[currentIndex] ?? null;
  const upcoming = queue.slice(currentIndex + 1);
  const upcomingCount = Math.max(0, queue.length - currentIndex - 1);
  const totalMs = queue.reduce((sum, track) => sum + (track.durationMs || 0), 0);

  const handleJump = (index: number) => {
    jumpTo(index);
    close();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Queue"
      subtitle={queue.length > 0 ? `${queue.length} ${queue.length === 1 ? 'song' : 'songs'} · ${formatTime(totalMs)} total` : undefined}
      widthClass="max-w-xl"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={clearUpcoming} disabled={upcomingCount === 0}>
            Clear upcoming
          </button>
          <button type="button" className={btnSecondary} onClick={close}>
            Close
          </button>
        </>
      }
    >
      {!current ? (
        <EmptyState
          icon={<ListMusic size={24} />}
          title="Your queue is empty"
          description="Play a song, album or playlist and the play order will appear here."
          className="py-8"
        />
      ) : (
        <div className="space-y-5">
          <section>
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-spotify-muted">Now playing</div>
            <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.04] px-3 py-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center">
                {isPlaying ? (
                  <span className="flex items-end gap-[2px]">
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                  </span>
                ) : (
                  <Play size={14} className="text-spotify-green" fill="currentColor" />
                )}
              </span>
              <Artwork item={current} className="h-11 w-11" rounded="rounded" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-spotify-green" title={current.title}>
                  {current.title}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-spotify-muted">
                  <span className="truncate">{current.artist}</span>
                  <ProviderBadge provider={current.provider} />
                </div>
              </div>
              <span className="text-xs tabular-nums text-spotify-muted">{formatTime(current.durationMs)}</span>
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-spotify-muted">
              <span>Next up</span>
              <span className="font-semibold normal-case tracking-normal text-spotify-subdued">
                {upcoming.length} {upcoming.length === 1 ? 'song' : 'songs'}
              </span>
            </div>
            {upcoming.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-sm text-spotify-muted">
                Nothing else is queued. Turn on repeat or play another album or playlist to keep the music going.
              </p>
            ) : (
              <div className="scroll-thin max-h-[42vh] space-y-0.5 overflow-y-auto pr-1">
                {upcoming.map((track, offset) => {
                  const index = currentIndex + 1 + offset;
                  return (
                    <div key={`${track.id}-${index}`} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/[0.07]">
                      <button
                        type="button"
                        onClick={() => handleJump(index)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        title={`Play ${track.title}`}
                      >
                        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                          <Artwork item={track} className="h-10 w-10" rounded="rounded" />
                          <span className="absolute inset-0 flex items-center justify-center rounded bg-black/50 opacity-0 transition group-hover:opacity-100">
                            <Play size={15} fill="currentColor" className="text-white" />
                          </span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-white/90">{track.title}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-spotify-muted">
                            <span className="truncate">{track.artist}</span>
                            <ProviderBadge provider={track.provider} />
                          </span>
                        </span>
                      </button>
                      <span className="shrink-0 text-xs tabular-nums text-spotify-muted">{formatTime(track.durationMs)}</span>
                      <IconButton label={`Remove ${track.title} from queue`} size="xs" onClick={() => removeFromQueue(index)}>
                        <X size={15} />
                      </IconButton>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
