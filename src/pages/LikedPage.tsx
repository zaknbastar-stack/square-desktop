import { useEffect, useState } from 'react';
import { Heart, Play, Shuffle } from 'lucide-react';
import { cn } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';
import { TrackList } from '../components/TrackList';
import { btnPrimary, btnSecondary, EmptyState, Spinner } from '../components/ui';

export function LikedPage() {
  const likedTracks = useAppStore((s) => s.likedTracks);
  const refreshLiked = useAppStore((s) => s.refreshLiked);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const syncSpotifyLiked = useAppStore((s) => s.syncSpotifyLiked);
  const navigate = useAppStore((s) => s.navigate);
  const playContext = usePlayerStore((s) => s.playContext);
  const playShuffled = usePlayerStore((s) => s.playShuffled);

  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    void refreshLiked();
  }, [refreshLiked]);

  const connected = Boolean(spotifyStatus?.connected);
  const count = likedTracks.length;

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncSpotifyLiked();
    } catch {
      // Store shows the error toast.
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="px-6 pb-12 pt-2">
      {/* Header */}
      <section className="mb-6 rounded-2xl border border-white/[0.06] bg-[radial-gradient(120%_130%_at_0%_0%,rgba(124,58,237,0.30),rgba(79,70,229,0.10)_48%,rgba(255,255,255,0)_100%)] p-5">
        <div className="flex flex-wrap items-end gap-5">
          <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#4f46e5] via-[#7c3aed] to-[#c4b5fd] shadow-card">
            <Heart size={54} fill="white" className="text-white drop-shadow" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/70">Playlist</div>
            <h1 className="mt-1 text-[34px] font-extrabold leading-tight tracking-tight text-white md:text-[42px]">Liked Songs</h1>
            <p className="mt-2 text-sm text-white/70">
              You · {count} {count === 1 ? 'song' : 'songs'}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btnPrimary}
                disabled={count === 0}
                onClick={() => playContext(likedTracks, 0)}
              >
                <Play size={16} fill="currentColor" /> Play
              </button>
              <button
                type="button"
                className={btnSecondary}
                disabled={count === 0}
                onClick={() => playShuffled(likedTracks, 0)}
              >
                <Shuffle size={15} /> Shuffle
              </button>
              {connected ? (
                <button type="button" className={btnSecondary} onClick={() => void handleSync()} disabled={syncing}>
                  {syncing ? <Spinner size={15} /> : <Heart size={15} />}
                  {syncing ? 'Importing…' : 'Import Spotify likes'}
                </button>
              ) : (
                <button type="button" className={cn(btnSecondary, 'text-spotify-muted')} onClick={() => navigate({ name: 'search' })}>
                  Find songs to like
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {count === 0 ? (
        <EmptyState
          icon={<Heart size={26} />}
          title="Songs you like will appear here"
          description={
            connected
              ? 'Tap the heart on any song to save it here, or import your most recent Spotify liked songs.'
              : 'Tap the heart on any song in your library, search results or playlists to save it here.'
          }
        >
          <button type="button" className={btnPrimary} onClick={() => navigate({ name: 'search' })}>
            Find songs
          </button>
          {connected ? (
            <button type="button" className={btnSecondary} onClick={() => void handleSync()} disabled={syncing}>
              {syncing ? <Spinner size={15} /> : <Heart size={15} />}
              {syncing ? 'Importing…' : 'Import Spotify likes'}
            </button>
          ) : null}
        </EmptyState>
      ) : (
        <div className="rounded-xl bg-black/20 px-1 py-1.5">
          <TrackList tracks={likedTracks} contextTracks={likedTracks} />
        </div>
      )}
    </div>
  );
}
