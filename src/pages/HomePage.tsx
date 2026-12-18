import type { ReactNode } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  FolderPlus,
  Heart,
  History,
  Library,
  MicVocal,
  Music2,
  Search,
  Settings,
  Sparkles,
} from 'lucide-react';
import { errorMessage, greeting } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';
import { AlbumCard, MediaCard, PlaylistCard, SectionAction } from '../components/Cards';
import { TrackList } from '../components/TrackList';
import { btnPrimary, btnSecondary, ErrorBanner, SectionHeader, Spinner } from '../components/ui';

const AUDIO_EXTENSIONS = ['mp3', 'flac', 'm4a', 'mp4', 'aac', 'ogg', 'opus', 'wav', 'webm'];

function QuickTile({
  label,
  onClick,
  art,
}: {
  label: string;
  onClick: () => void;
  art: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-[60px] w-full items-center gap-0 overflow-hidden rounded-lg bg-white/[0.07] pr-4 text-left transition-colors hover:bg-white/[0.14]"
    >
      <span className="flex h-[60px] w-[60px] shrink-0 items-center justify-center">{art}</span>
      <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-white">{label}</span>
    </button>
  );
}

export function HomePage() {
  const library = useAppStore((s) => s.library);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const spotifyLibrary = useAppStore((s) => s.spotifyLibrary);
  const spotifyLibraryError = useAppStore((s) => s.spotifyLibraryError);
  const spotifyLibraryLoading = useAppStore((s) => s.spotifyLibraryLoading);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const scanning = useAppStore((s) => s.scanning);
  const scanPaths = useAppStore((s) => s.scanPaths);
  const navigate = useAppStore((s) => s.navigate);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const refreshSpotifyLibrary = useAppStore((s) => s.refreshSpotifyLibrary);
  const toast = useAppStore((s) => s.toast);
  const playContext = usePlayerStore((s) => s.playContext);

  const pickFolder = async () => {
    try {
      const selected = await open({ directory: true, multiple: false, title: 'Choose a music folder' });
      if (typeof selected === 'string') await scanPaths([selected]);
    } catch (error) {
      toast(`Could not open the folder picker: ${errorMessage(error)}`, 'error');
    }
  };

  const pickFiles = async () => {
    try {
      const selected = await open({
        multiple: true,
        title: 'Choose audio files',
        filters: [{ name: 'Audio files', extensions: AUDIO_EXTENSIONS }],
      });
      const paths = Array.isArray(selected) ? selected : typeof selected === 'string' ? [selected] : [];
      if (paths.length > 0) await scanPaths(paths);
    } catch (error) {
      toast(`Could not open the file picker: ${errorMessage(error)}`, 'error');
    }
  };

  const localTracks = library?.tracks ?? [];
  const localPlaylists = library?.playlists ?? [];
  const localAlbums = library?.albums ?? [];
  const connected = Boolean(spotifyStatus?.connected);
  const spotifyPlaylists = connected ? spotifyLibrary?.playlists ?? [] : [];
  const combinedPlaylists = [...localPlaylists, ...spotifyPlaylists];
  const hasLocal = (providerStatus?.localTracks ?? localTracks.length) > 0 || localAlbums.length > 0;
  const spotifyRecent = connected ? spotifyLibrary?.recentlyPlayed ?? [] : [];
  const spotifyAlbums = connected ? spotifyLibrary?.albums ?? [] : [];
  const recentSlice = localTracks.slice(0, 5);

  return (
    <div className="px-6 pb-12 pt-2">
      {/* Hero */}
      <section className="mb-6 rounded-2xl border border-white/[0.06] bg-[radial-gradient(120%_130%_at_0%_0%,rgba(30,215,96,0.20),rgba(255,255,255,0.025)_52%,rgba(255,255,255,0)_100%)] px-6 py-6">
        <div className="max-w-2xl">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-spotify-green/90">Square Desktop</div>
          <h1 className="text-balance text-[30px] font-extrabold leading-tight tracking-tight text-white md:text-[34px]">
            {greeting()}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-spotify-muted">
            Your local files, authorized Spotify library and YouTube Music in one player — with synchronized lyrics,
            word-by-word highlighting and translation as a first-class feature.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="button" className={btnPrimary} onClick={() => void pickFolder()} disabled={scanning}>
              {scanning ? <Spinner size={16} /> : <FolderPlus size={16} />}
              {scanning ? 'Scanning…' : 'Add music folder'}
            </button>
            <button type="button" className={btnSecondary} onClick={() => void pickFiles()} disabled={scanning}>
              <Music2 size={15} /> Add audio files
            </button>
            <button type="button" className={btnSecondary} onClick={() => navigate({ name: 'search' })}>
              <Search size={15} /> Search everything
            </button>
            {!connected ? (
              <button type="button" className={btnSecondary} onClick={() => setSettingsOpen(true)}>
                <Settings size={15} /> Connect Spotify
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Quick tiles */}
      <div className="quick-grid mb-8">
        <QuickTile
          label="Liked Songs"
          onClick={() => navigate({ name: 'liked' })}
          art={
            <span className="flex h-[60px] w-[60px] items-center justify-center bg-gradient-to-br from-[#4f46e5] via-[#7c3aed] to-[#c4b5fd]">
              <Heart size={22} fill="white" className="text-white" />
            </span>
          }
        />
        <QuickTile
          label="Recently Played"
          onClick={() => navigate({ name: 'recent' })}
          art={
            <span className="flex h-[60px] w-[60px] items-center justify-center bg-gradient-to-br from-[#0f766e] via-[#14b8a6] to-[#99f6e4]">
              <History size={22} className="text-white" />
            </span>
          }
        />
        <QuickTile
          label="Local Library"
          onClick={() => navigate({ name: 'library' })}
          art={
            <span className="flex h-[60px] w-[60px] items-center justify-center bg-gradient-to-br from-[#374151] to-[#111827]">
              <Library size={22} className="text-white/90" />
            </span>
          }
        />
        <QuickTile
          label="Search all providers"
          onClick={() => navigate({ name: 'search' })}
          art={
            <span className="flex h-[60px] w-[60px] items-center justify-center bg-gradient-to-br from-[#b91c1c] to-[#450a0a]">
              <Search size={22} className="text-white/90" />
            </span>
          }
        />
      </div>

      {spotifyLibraryError ? (
        <ErrorBanner
          className="mb-6"
          message={`Spotify library could not be refreshed: ${spotifyLibraryError}`}
          onRetry={() => void refreshSpotifyLibrary()}
        />
      ) : null}
      {spotifyLibrary?.warnings && spotifyLibrary.warnings.length > 0 ? (
        <div className="mb-6 rounded-xl border border-amber-300/15 bg-amber-400/[0.06] px-4 py-3 text-xs leading-relaxed text-amber-100/80">
          {spotifyLibrary.warnings.join(' ')}
        </div>
      ) : null}

      {!hasLocal && !connected && localPlaylists.length === 0 ? (
        <section className="mb-8">
          <SectionHeader title="Everything in one place" subtitle="Three ways to build your library" />
          <div className="card-grid">
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-spotify-green/15 text-spotify-green">
                <MicVocal size={20} />
              </div>
              <h3 className="text-sm font-bold text-white">Lyrics first</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-spotify-muted">
                Word-level TTML lyrics, auto-scroll, translation, manual search, timestamp editing and LRC import/export.
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-sky-400/15 text-sky-300">
                <FolderPlus size={20} />
              </div>
              <h3 className="text-sm font-bold text-white">Your local files</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-spotify-muted">
                Scan folders of MP3, FLAC, M4A, OGG and more. Tags, artwork, embedded lyrics and nearby .lrc files are read
                automatically.
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff3b5c]/15 text-[#ff869a]">
                <Sparkles size={20} />
              </div>
              <h3 className="text-sm font-bold text-white">Spotify & YouTube Music</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-spotify-muted">
                Search YouTube Music instantly. Connect your own Spotify app to search and browse your library, with
                official 30-second previews where available.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {recentSlice.length > 0 ? (
        <section className="mb-8">
          <SectionHeader
            title="Recently added"
            subtitle={`${localTracks.length >= 24 ? 'Newest tracks' : `${localTracks.length} ${localTracks.length === 1 ? 'track' : 'tracks'}`} from your local folders`}
            action={<SectionAction onClick={() => navigate({ name: 'library' })}>See library</SectionAction>}
          />
          <div className="card-grid">
            {recentSlice.map((track, index) => (
              <MediaCard
                key={track.id}
                title={track.title}
                subtitle={`${track.artist}${track.album ? ` · ${track.album}` : ''}`}
                artwork={track}
                provider={track.provider}
                onOpen={() =>
                  track.albumId
                    ? navigate({ name: 'collection', kind: 'album', id: track.albumId })
                    : navigate({ name: 'library' })
                }
                onPlay={() => playContext(recentSlice, index)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {combinedPlaylists.length > 0 ? (
        <section className="mb-8">
          <SectionHeader
            title="Your playlists"
            action={<SectionAction onClick={() => navigate({ name: 'playlists' })}>See all</SectionAction>}
          />
          <div className="card-grid">
            {combinedPlaylists.slice(0, 5).map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        </section>
      ) : null}

      {localAlbums.length > 0 ? (
        <section className="mb-8">
          <SectionHeader
            title="Albums in your library"
            action={<SectionAction onClick={() => navigate({ name: 'albums' })}>See all</SectionAction>}
          />
          <div className="card-grid">
            {localAlbums.slice(0, 5).map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </section>
      ) : null}

      {spotifyRecent.length > 0 ? (
        <section className="mb-8">
          <SectionHeader title="Recently played on Spotify" subtitle="From your Spotify account" />
          <div className="rounded-xl bg-black/20 px-2 py-2">
            <TrackList tracks={spotifyRecent} contextTracks={spotifyRecent} />
          </div>
        </section>
      ) : null}

      {spotifyAlbums.length > 0 ? (
        <section className="mb-8">
          <SectionHeader
            title="Saved albums on Spotify"
            subtitle={spotifyLibraryLoading ? 'Refreshing…' : 'From your Spotify library'}
            action={<SectionAction onClick={() => navigate({ name: 'albums' })}>See all</SectionAction>}
          />
          <div className="card-grid">
            {spotifyAlbums.slice(0, 5).map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white">Tip: lyrics follow every song</h3>
            <p className="mt-1 text-xs leading-relaxed text-spotify-muted">
              Open full-screen lyrics with <kbd className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px]">F</kbd>,
              search another provider manually, or import an .lrc file. Press{' '}
              <kbd className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px]">?</kbd> for all shortcuts.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
