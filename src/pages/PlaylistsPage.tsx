import { useEffect } from 'react';
import { Plus, RefreshCw, Settings } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { PlaylistCard } from '../components/Cards';
import { btnPrimary, btnSecondary, EmptyState, ErrorBanner, SectionHeader, Spinner } from '../components/ui';

export function PlaylistsPage() {
  const library = useAppStore((s) => s.library);
  const refreshLibrary = useAppStore((s) => s.refreshLibrary);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const spotifyLibrary = useAppStore((s) => s.spotifyLibrary);
  const spotifyLibraryLoading = useAppStore((s) => s.spotifyLibraryLoading);
  const spotifyLibraryError = useAppStore((s) => s.spotifyLibraryError);
  const refreshSpotifyLibrary = useAppStore((s) => s.refreshSpotifyLibrary);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const openCreatePlaylist = useAppStore((s) => s.openCreatePlaylist);

  const connected = Boolean(spotifyStatus?.connected);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    if (connected && !spotifyLibrary && !spotifyLibraryLoading) {
      void refreshSpotifyLibrary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const localPlaylists = library?.playlists ?? [];
  const spotifyPlaylists = connected ? spotifyLibrary?.playlists ?? [] : [];

  return (
    <div className="px-6 pb-12 pt-2">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight text-white">Playlists</h1>
          <p className="mt-1 text-sm text-spotify-muted">Playlists you create in Square Desktop and playlists from your Spotify library.</p>
        </div>
        <button type="button" className={btnPrimary} onClick={openCreatePlaylist}>
          <Plus size={16} /> Create playlist
        </button>
      </div>

      <section className="mb-9">
        <SectionHeader title="Your playlists" subtitle="Saved locally on this computer" />
        {localPlaylists.length === 0 ? (
          <EmptyState
            icon={<Plus size={24} />}
            title="Create your first playlist"
            description="Mix songs from your local library, Spotify and YouTube Music in one place. It is easy to add songs with the + button."
            className="rounded-xl border border-dashed border-white/10 py-8"
          >
            <button type="button" className={btnPrimary} onClick={openCreatePlaylist}>
              <Plus size={16} /> Create playlist
            </button>
          </EmptyState>
        ) : (
          <div className="card-grid">
            {localPlaylists.map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionHeader
          title="Spotify playlists"
          subtitle={connected ? 'From your Spotify account' : undefined}
          action={
            connected ? (
              <button
                type="button"
                className={btnSecondary + ' px-3 py-1.5 text-xs'}
                onClick={() => void refreshSpotifyLibrary()}
                disabled={spotifyLibraryLoading}
              >
                {spotifyLibraryLoading ? <Spinner size={13} /> : <RefreshCw size={13} />}
                Refresh
              </button>
            ) : undefined
          }
        />
        {!connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-4">
            <p className="max-w-xl text-sm leading-relaxed text-spotify-muted">
              Connect your own Spotify app in Settings to browse and play your Spotify playlists here. Development-mode apps
              can read items for playlists you own or collaborate on.
            </p>
            <button type="button" className={btnSecondary} onClick={() => setSettingsOpen(true)}>
              <Settings size={15} /> Open Settings
            </button>
          </div>
        ) : spotifyLibraryError ? (
          <ErrorBanner message={spotifyLibraryError} onRetry={() => void refreshSpotifyLibrary()} />
        ) : spotifyLibraryLoading && !spotifyLibrary ? (
          <div className="flex items-center gap-2 text-sm text-spotify-muted">
            <Spinner size={15} /> Loading your Spotify playlists…
          </div>
        ) : spotifyPlaylists.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-spotify-muted">
            {spotifyLibrary?.warnings?.[0] ?? 'No playlists were found on your Spotify account.'}
          </p>
        ) : (
          <>
            {spotifyLibrary?.warnings && spotifyLibrary.warnings.length > 0 ? (
              <div className="mb-3 rounded-xl border border-amber-300/15 bg-amber-400/[0.06] px-4 py-2.5 text-xs leading-relaxed text-amber-100/80">
                {spotifyLibrary.warnings.join(' ')}
              </div>
            ) : null}
            <div className="card-grid">
              {spotifyPlaylists.slice(0, 30).map((playlist) => (
                <PlaylistCard key={playlist.id} playlist={playlist} />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
