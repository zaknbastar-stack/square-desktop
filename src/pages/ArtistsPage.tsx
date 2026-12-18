import { useEffect } from 'react';
import { RefreshCw, Settings } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ArtistCard } from '../components/Cards';
import { btnSecondary, ErrorBanner, SectionHeader, Spinner } from '../components/ui';

export function ArtistsPage() {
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

  const localArtists = library?.artists ?? [];
  const spotifyArtists = connected ? spotifyLibrary?.artists ?? [] : [];

  return (
    <div className="px-6 pb-12 pt-2">
      <div className="mb-5">
        <h1 className="text-[30px] font-extrabold tracking-tight text-white">Artists</h1>
        <p className="mt-1 text-sm text-spotify-muted">Artists in your local library and artists you follow on Spotify.</p>
      </div>

      <section className="mb-9">
        <SectionHeader title="Local artists" subtitle={`${localArtists.length} ${localArtists.length === 1 ? 'artist' : 'artists'} from your files`} />
        {localArtists.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-white/10 px-4 py-5">
            <p className="text-sm text-spotify-muted">No local artists yet. Scan a folder of music to see artists here.</p>
            <button type="button" className={btnSecondary} onClick={() => navigate({ name: 'library' })}>
              Go to Your Library
            </button>
          </div>
        ) : (
          <div className="card-grid">
            {localArtists.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionHeader
          title="Followed on Spotify"
          subtitle={connected ? `${spotifyArtists.length} followed ${spotifyArtists.length === 1 ? 'artist' : 'artists'}` : undefined}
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
              Connect Spotify in Settings to browse the artists you follow on Spotify.
            </p>
            <button type="button" className={btnSecondary} onClick={() => setSettingsOpen(true)}>
              <Settings size={15} /> Open Settings
            </button>
          </div>
        ) : spotifyLibraryError ? (
          <ErrorBanner message={spotifyLibraryError} onRetry={() => void refreshSpotifyLibrary()} />
        ) : spotifyLibraryLoading && !spotifyLibrary ? (
          <div className="flex items-center gap-2 text-sm text-spotify-muted">
            <Spinner size={15} /> Loading followed artists…
          </div>
        ) : spotifyArtists.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-spotify-muted">
            You do not follow any artists on Spotify yet.
          </p>
        ) : (
          <div className="card-grid">
            {spotifyArtists.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
