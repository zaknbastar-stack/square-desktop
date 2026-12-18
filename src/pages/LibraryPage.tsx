import { open } from '@tauri-apps/plugin-dialog';
import {
  Disc3,
  FileAudio,
  FolderOpen,
  FolderPlus,
  Heart,
  History,
  ListMusic,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { baseName, cn, errorMessage, formatCount, formatTime } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { AlbumCard, ArtistCard, SectionAction } from '../components/Cards';
import { TrackList } from '../components/TrackList';
import {
  btnPrimary,
  btnSecondary,
  EmptyState,
  ErrorBanner,
  IconButton,
  SectionHeader,
  Spinner,
} from '../components/ui';

const AUDIO_EXTENSIONS = ['mp3', 'flac', 'm4a', 'mp4', 'aac', 'ogg', 'opus', 'wav', 'webm'];

function looksLikeFile(path: string): boolean {
  return /\.(mp3|flac|m4a|mp4|aac|ogg|opus|wav|webm)$/i.test(path);
}

export function LibraryPage() {
  const library = useAppStore((s) => s.library);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const scanning = useAppStore((s) => s.scanning);
  const lastScan = useAppStore((s) => s.lastScan);
  const scanPaths = useAppStore((s) => s.scanPaths);
  const removeFolder = useAppStore((s) => s.removeFolder);
  const navigate = useAppStore((s) => s.navigate);
  const askConfirm = useAppStore((s) => s.askConfirm);
  const toast = useAppStore((s) => s.toast);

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

  const folders = library?.folders ?? [];
  const localTracks = library?.tracks ?? [];
  const localAlbums = library?.albums ?? [];
  const localArtists = library?.artists ?? [];
  const totalTracks = providerStatus?.localTracks ?? 0;

  const handleRemove = async (path: string) => {
    const ok = await askConfirm({
      title: 'Remove from library?',
      message: `"${baseName(path)}" will be removed from Square Desktop's library, along with its tracks in liked songs and playlists. The files on your disk are not deleted.`,
      confirmLabel: 'Remove from library',
      danger: true,
    });
    if (ok) await removeFolder(path);
  };

  const stats = [
    { label: 'Local tracks', value: totalTracks, icon: <Disc3 size={17} /> },
    { label: 'Albums', value: localAlbums.length, icon: <Disc3 size={17} /> },
    { label: 'Artists', value: localArtists.length, icon: <Users size={17} /> },
    { label: 'Playlists', value: library?.playlists.length ?? 0, icon: <ListMusic size={17} /> },
    { label: 'Liked songs', value: library?.likedCount ?? 0, icon: <Heart size={17} /> },
  ];

  const folderTrackCount = (path: string) => {
    if (!looksLikeFile(path)) return null;
    const exists = localTracks.some((t) => t.localPath === path);
    return exists ? 1 : 0;
  };

  return (
    <div className="px-6 pb-12 pt-2">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight text-white">Your Library</h1>
          <p className="mt-1 text-sm text-spotify-muted">
            Manage the folders Square Desktop scans and browse everything indexed from your disk.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} onClick={() => void pickFolder()} disabled={scanning}>
            {scanning ? <Spinner size={15} /> : <FolderPlus size={16} />}
            {scanning ? 'Scanning…' : 'Add folder'}
          </button>
          <button type="button" className={btnSecondary} onClick={() => void pickFiles()} disabled={scanning}>
            <FileAudio size={15} /> Add files
          </button>
          {folders.length > 0 ? (
            <button type="button" className={btnSecondary} onClick={() => void scanPaths(folders)} disabled={scanning}>
              {scanning ? <Spinner size={15} /> : <RefreshCw size={15} />}
              Rescan all
            </button>
          ) : null}
        </div>
      </div>

      {/* Stats */}
      <div className="stat-grid mb-6">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl border border-white/[0.06] bg-white/[0.035] px-4 py-3">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-spotify-muted">
              {stat.icon}
              {stat.label}
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-white">{formatCount(stat.value)}</div>
          </div>
        ))}
      </div>

      {/* Last scan summary */}
      {lastScan ? (
        <section className="mb-6 rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-spotify-muted">
            <span className="font-bold text-white">Last scan</span>
            <span>
              <span className="font-bold text-spotify-green">{lastScan.added}</span> added
            </span>
            <span>
              <span className="font-bold text-white">{lastScan.updated}</span> updated
            </span>
            <span>
              <span className="font-bold text-white">{lastScan.removed}</span> removed
            </span>
            <span>
              <span className="font-bold text-white">{lastScan.skipped}</span> unchanged
            </span>
            <span>
              <span className="font-bold text-white">{lastScan.total}</span> files seen
            </span>
          </div>
          {lastScan.errors.length > 0 ? (
            <div className="mt-3 rounded-lg border border-amber-300/15 bg-amber-400/[0.06] p-3">
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-200/90">
                Scan warnings ({lastScan.errors.length})
              </div>
              <ul className="scroll-thin max-h-36 space-y-1 overflow-y-auto pr-1 text-[11.5px] leading-relaxed text-amber-100/75">
                {lastScan.errors.map((warning, index) => (
                  <li key={index} className="break-words">
                    {warning}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Folders */}
      <section className="mb-8">
        <SectionHeader
          title="Music folders & files"
          subtitle={`${folders.length} ${folders.length === 1 ? 'location' : 'locations'} indexed · MP3, FLAC, M4A/MP4, AAC, OGG, Opus, WAV, WebM`}
        />
        {folders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 px-5 py-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] text-spotify-muted">
                  <FolderOpen size={19} />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">No folders added yet</div>
                  <div className="mt-0.5 text-xs text-spotify-muted">
                    Add a folder of music to index tags, artwork, embedded lyrics and nearby .lrc files.
                  </div>
                </div>
              </div>
              <button type="button" className={btnSecondary} onClick={() => void pickFolder()} disabled={scanning}>
                <FolderPlus size={15} /> Add folder
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {folders.map((path) => {
              const isFile = looksLikeFile(path);
              return (
                <div key={path} className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-4 py-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-spotify-muted">
                    {isFile ? <FileAudio size={18} /> : <FolderOpen size={18} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-white" title={path}>
                        {baseName(path)}
                      </span>
                      <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-spotify-muted">
                        {isFile ? 'File' : 'Folder'}
                      </span>
                      {isFile ? (
                        <span className="shrink-0 text-[10.5px] text-spotify-subdued">{folderTrackCount(path) === 0 ? 'missing' : 'indexed'}</span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] text-spotify-subdued" title={path}>
                      {path}
                    </div>
                  </div>
                  <IconButton label={`Rescan ${baseName(path)}`} onClick={() => void scanPaths([path])} disabled={scanning}>
                    {scanning ? <Spinner size={14} /> : <RefreshCw size={15} />}
                  </IconButton>
                  <IconButton label={`Remove ${baseName(path)} from library`} onClick={() => void handleRemove(path)} disabled={scanning}>
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently added */}
      <section className="mb-8">
        <SectionHeader
          title="Recently added"
          subtitle={localTracks.length > 0 ? 'Newest tracks in your local library' : undefined}
          action={
            localTracks.length > 0 ? (
              <SectionAction onClick={() => navigate({ name: 'albums' })}>Browse albums</SectionAction>
            ) : undefined
          }
        />
        {localTracks.length === 0 ? (
          <EmptyState
            icon={<FolderPlus size={24} />}
            title="Your local library is empty"
            description="Add a folder or a few audio files. Square Desktop reads tags, cover art and embedded lyrics, and detects .lrc files stored beside your audio files."
            className="rounded-xl border border-dashed border-white/10 py-8"
          >
            <button type="button" className={btnPrimary} onClick={() => void pickFolder()} disabled={scanning}>
              <FolderPlus size={16} /> Add music folder
            </button>
            <button type="button" className={btnSecondary} onClick={() => void pickFiles()} disabled={scanning}>
              <FileAudio size={15} /> Add files
            </button>
          </EmptyState>
        ) : (
          <div className="rounded-xl bg-black/20 px-1 py-1.5">
            <TrackList tracks={localTracks} contextTracks={localTracks} />
            {totalTracks > localTracks.length ? (
              <p className="px-3 py-2 text-[11px] text-spotify-subdued">
                Showing the {localTracks.length} most recently added of {totalTracks} local tracks. Browse albums and artists for
                the complete library.
              </p>
            ) : null}
          </div>
        )}
      </section>

      {localAlbums.length > 0 ? (
        <section className="mb-8">
          <SectionHeader
            title="Albums"
            action={<SectionAction onClick={() => navigate({ name: 'albums' })}>See all</SectionAction>}
          />
          <div className="card-grid">
            {localAlbums.slice(0, 5).map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </section>
      ) : null}

      {localArtists.length > 0 ? (
        <section>
          <SectionHeader
            title="Artists"
            action={<SectionAction onClick={() => navigate({ name: 'artists' })}>See all</SectionAction>}
          />
          <div className="card-grid">
            {localArtists.slice(0, 5).map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        </section>
      ) : null}

      {!lastScan && folders.length === 0 && localTracks.length === 0 ? (
        <div className="mt-4 flex items-center gap-2 text-xs text-spotify-subdued">
          <History size={13} /> Previously played tracks stay in Recently Played even if you remove a folder.
        </div>
      ) : null}
    </div>
  );
}
