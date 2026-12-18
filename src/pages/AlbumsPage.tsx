import { useEffect } from 'react';
import { RefreshCw, Settings } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { AlbumCard } from '../components/Cards';
import { btnSecondary, ErrorBanner, SectionHeader, Spinner } from '../components/ui';

export function AlbumsPage() {
  const library = useAppStore((s) => s.library);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const spotifyLibrary = useAppStore((s) => s.spotifyLibrary);
  const spotifyLibraryLoading = useAppStore((s) => s.spotifyLibraryLoading);
  const spotifyLibraryError = useAppStore((s) => s.spotifyLibraryError);
  const refreshSpotifyLibrary = useAppStore((s) => s.refreshSpotifyLibrary);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const navigate = useAppStore((s) => s.navigate);

  const connected = Boolean(spotifyStatus?.connected);

  useEffect(() => {
    if (connected && !spotifyLibrary && !spotifyLibraryLoading) {
      void refreshSpotifyLibrary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const localAlbums = library?.albums ?? [];
  const spotifyAlbums = connected ? spotifyLibrary?.albums ?? [] : [];

  return (
    <div className="px-6 pb-12 pt-2">
      <div className="mb-5">
        <h1 className="text-[30px] font-extrabold tracking-tight text-white">Albums</h1>
        <p className="mt-1 text-sm text-spotify-muted">Albums found in your local folders and albums saved to your Spotify library.</p>
      </div>

      <section className="mb-9">
        <SectionHeader title="Local albums" subtitle={`${localAlbums.length} ${localAlbums.length === 1 ? 'album' : 'albums'} from your files`} />
        {localAlbums.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-white/10 px-4 py-5">
            <p className="text-sm text-spotify-muted">No local albums yet. Add a folder of tagged music files to get started.</p>
            <button type="button" className={btnSecondary} onClick={() => navigate({ name: 'library' })}>
              Go to Your Library
            </button>
          </div>
        ) : (
          <div className="card-grid">
            {localAlbums.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionHeader
          title="Saved on Spotify"
          subtitle={connected ? `${spotifyAlbums.length} saved ${spotifyAlbums.length === 1 ? 'album' : 'albums'}` : undefined}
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
              Connect Spotify in Settings to browse the albums saved in your Spotify library.
            </p>
            <button type="button" className={btnSecondary} onClick={() => setSettingsOpen(true)}>
              <Settings size={15} /> Open Settings
            </button>
          </div>
        ) : spotifyLibraryError ? (
          <ErrorBanner message={spotifyLibraryError} onRetry={() => void refreshSpotifyLibrary()} />
        ) : spotifyLibraryLoading && !spotifyLibrary ? (
          <div className="flex items-center gap-2 text-sm text-spotify-muted">
            <Spinner size={15} /> Loading your saved albums…
          </div>
        ) : spotifyAlbums.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-spotify-muted">
            No saved albums were found on your Spotify account.
          </p>
        ) : (
          <div className="card-grid">
            {spotifyAlbums.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
