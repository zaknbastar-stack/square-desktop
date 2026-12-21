import { useState, type ReactNode } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Disc3,
  FolderPlus,
  Heart,
  History,
  House,
  Library,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { useAppStore, type View } from '../store/useAppStore';
import { baseName, cn } from '../lib/format';
import { Artwork, IconButton, Spinner } from './ui';

type Filter = 'all' | 'playlists' | 'albums' | 'artists';

function BrandMark() {
  return (
    <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-gradient-to-br from-spotify-green to-[#14b857] shadow-[0_0_22px_rgba(30,215,96,0.32)] ring-1 ring-white/20">
      <span className="flex items-end gap-[2.5px]">
        <span className="h-2 w-[3px] rounded-sm bg-black" />
        <span className="h-4 w-[3px] rounded-sm bg-black" />
        <span className="h-3 w-[3px] rounded-sm bg-black" />
        <span className="h-[18px] w-[3px] rounded-sm bg-black" />
      </span>
    </div>
  );
}

function SidebarRow({
  active,
  onClick,
  artwork,
  title,
  subtitle,
}: {
  active?: boolean;
  onClick: () => void;
  artwork: ReactNode;
  title: string;
  subtitle?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-all duration-200',
        active ? 'bg-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]' : 'hover:bg-white/[0.055]'
      )}
    >
      {artwork}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[13.5px] font-semibold leading-snug', active ? 'text-white' : 'text-white/90')}>{title}</span>
        {subtitle ? <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-spotify-muted">{subtitle}</span> : null}
      </span>
    </button>
  );
}

function SectionLabel({ children, onSeeAll }: { children: ReactNode; onSeeAll?: () => void }) {
  return (
    <div className="mb-1 mt-4 flex items-center justify-between px-2">
      <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-spotify-subdued">{children}</span>
      {onSeeAll ? (
        <button type="button" onClick={onSeeAll} className="text-[11px] font-semibold text-spotify-muted transition hover:text-spotify-green">
          See all
        </button>
      ) : null}
    </div>
  );
}

export function LeftSidebar() {
  const navigate = useAppStore((s) => s.navigate);
  const view = useAppStore((s) => s.history[s.historyIndex]) as View;
  const library = useAppStore((s) => s.library);
  const libraryLoading = useAppStore((s) => s.libraryLoading);
  const scanning = useAppStore((s) => s.scanning);
  const scanPaths = useAppStore((s) => s.scanPaths);
  const spotifyLibrary = useAppStore((s) => s.spotifyLibrary);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const openCreatePlaylist = useAppStore((s) => s.openCreatePlaylist);
  const toast = useAppStore((s) => s.toast);

  const [filter, setFilter] = useState<Filter>('all');

  const addFolder = async () => {
    try {
      const selected = await open({ directory: true, multiple: false, title: 'Choose a music folder' });
      if (typeof selected === 'string') {
        await scanPaths([selected]);
      }
    } catch (error) {
      toast(`Could not open the folder picker: ${String(error)}`, 'error');
    }
  };

  const playlists = [
    ...(library?.playlists ?? []).map((p) => ({ ...p, source: 'local' as const })),
    ...((spotifyStatus?.connected ? spotifyLibrary?.playlists ?? [] : []).map((p) => ({ ...p, source: 'spotify' as const }))),
  ];
  const albums = [
    ...(library?.albums ?? []).map((a) => ({ ...a, source: 'local' as const })),
    ...((spotifyStatus?.connected ? spotifyLibrary?.albums ?? [] : []).map((a) => ({ ...a, source: 'spotify' as const }))),
  ];
  const artists = [
    ...(library?.artists ?? []).map((a) => ({ ...a, source: 'local' as const })),
    ...((spotifyStatus?.connected ? spotifyLibrary?.artists ?? [] : []).map((a) => ({ ...a, source: 'spotify' as const }))),
  ];

  const filters: Array<{ id: Filter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'playlists', label: 'Playlists' },
    { id: 'albums', label: 'Albums' },
    { id: 'artists', label: 'Artists' },
  ];

  const isView = (name: View['name']) => view.name === name;

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col gap-2.5">
      {/* Navigation */}
      <div className="glass-panel rounded-2xl px-3 pb-3 pt-4">
        <div className="mb-3 flex items-center gap-3 px-2">
          <BrandMark />
          <div className="min-w-0">
            <div className="text-[17px] font-extrabold leading-none tracking-tight text-white">Square</div>
            <div className="mt-1 text-[9.5px] font-bold uppercase tracking-[0.2em] text-spotify-muted">Desktop</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => navigate({ name: 'home' })}
            className={cn(
              'group relative flex h-11 items-center gap-3.5 rounded-xl px-3.5 text-[14.5px] font-semibold tracking-[-0.01em] transition-all duration-200',
              isView('home') ? 'bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]' : 'text-spotify-muted hover:bg-white/[0.05] hover:text-white'
            )}
          >
            {isView('home') ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-spotify-green" /> : null}
            <House size={19} />
            Home
          </button>
          <button
            type="button"
            onClick={() => navigate({ name: 'search' })}
            className={cn(
              'group relative flex h-11 items-center gap-3.5 rounded-xl px-3.5 text-[14.5px] font-semibold tracking-[-0.01em] transition-all duration-200',
              isView('search') ? 'bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]' : 'text-spotify-muted hover:bg-white/[0.05] hover:text-white'
            )}
          >
            {isView('search') ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-spotify-green" /> : null}
            <Search size={19} />
            Search
          </button>
        </nav>
      </div>

      {/* Library */}
      <div className="glass-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between px-3 pb-1 pt-3">
          <button
            type="button"
            onClick={() => navigate({ name: 'library' })}
            className={cn(
              'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[15px] font-bold transition-colors',
              isView('library') ? 'text-white' : 'text-spotify-muted hover:text-white'
            )}
          >
            <Library size={19} />
            Your Library
            {libraryLoading ? <Spinner size={12} className="text-spotify-muted" /> : null}
          </button>
          <div className="flex items-center gap-0.5">
            <IconButton label="Create playlist" size="xs" onClick={openCreatePlaylist}>
              <Plus size={18} />
            </IconButton>
            <IconButton label={scanning ? 'Scanning folders…' : 'Add a music folder'} size="xs" onClick={() => void addFolder()} disabled={scanning}>
              {scanning ? <Spinner size={14} /> : <FolderPlus size={17} />}
            </IconButton>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 px-4 pb-2 pt-1">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn(
                'rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-all duration-200',
                filter === item.id ? 'bg-white text-black shadow-[0_2px_12px_rgba(255,255,255,0.18)]' : 'bg-white/[0.05] text-spotify-muted hover:bg-white/[0.09] hover:text-white'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {(filter === 'all' || filter === 'playlists') && (
            <>
              <SidebarRow
                active={isView('liked')}
                onClick={() => navigate({ name: 'liked' })}
                title="Liked Songs"
                subtitle={`Playlist · ${library?.likedCount ?? 0} ${(library?.likedCount ?? 0) === 1 ? 'song' : 'songs'}`}
                artwork={
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#4f46e5] via-[#7c3aed] to-[#c4b5fd]">
                    <Heart size={18} fill="white" className="text-white" />
                  </span>
                }
              />
              <SidebarRow
                active={isView('recent')}
                onClick={() => navigate({ name: 'recent' })}
                title="Recently Played"
                subtitle={`${library?.historyCount ?? 0} ${(library?.historyCount ?? 0) === 1 ? 'play' : 'plays'}`}
                artwork={
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#0f766e] via-[#14b8a6] to-[#99f6e4]">
                    <History size={18} className="text-white" />
                  </span>
                }
              />
            </>
          )}

          {library && library.folders.length > 0 && filter === 'all' ? (
            <SidebarRow
              active={false}
              onClick={() => navigate({ name: 'library' })}
              title="Local Files"
              subtitle={`${library.folders.length} ${library.folders.length === 1 ? 'folder' : 'folders'} · ${library.folders.map((f) => baseName(f)).slice(0, 2).join(', ')}${library.folders.length > 2 ? '…' : ''}`}
              artwork={
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#374151] to-[#111827]">
                  <Disc3 size={18} className="text-white/85" />
                </span>
              }
            />
          ) : null}

          {(filter === 'all' || filter === 'playlists') && (
            <>
              <SectionLabel onSeeAll={() => navigate({ name: 'playlists' })}>Playlists</SectionLabel>
              {playlists.length === 0 ? (
                <div className="px-2 py-2 text-xs leading-relaxed text-spotify-muted">
                  No playlists yet.{' '}
                  <button type="button" onClick={openCreatePlaylist} className="font-semibold text-white underline underline-offset-2 hover:text-spotify-green">
                    Create one
                  </button>
                </div>
              ) : (
                playlists.slice(0, filter === 'playlists' ? 30 : 10).map((playlist) => (
                  <SidebarRow
                    key={`${playlist.source}-${playlist.id}`}
                    active={view.name === 'collection' && view.kind === 'playlist' && view.id === playlist.id}
                    onClick={() => navigate({ name: 'collection', kind: 'playlist', id: playlist.id })}
                    title={playlist.name}
                    subtitle={`${playlist.source === 'spotify' ? 'Spotify' : 'Playlist'} · ${playlist.owner ?? 'You'}${playlist.trackCount ? ` · ${playlist.trackCount} songs` : ''}`}
                    artwork={<Artwork item={{ ...playlist, title: playlist.name }} className="h-11 w-11" rounded="rounded-md" />}
                  />
                ))
              )}
              {playlists.length > 10 && filter === 'all' ? (
                <button type="button" onClick={() => navigate({ name: 'playlists' })} className="mt-1 px-2 text-xs font-semibold text-spotify-muted hover:text-white">
                  Show all {playlists.length} playlists
                </button>
              ) : null}
            </>
          )}

          {(filter === 'all' || filter === 'albums') && (
            <>
              <SectionLabel onSeeAll={() => navigate({ name: 'albums' })}>Albums</SectionLabel>
              {albums.length === 0 ? (
                <div className="px-2 py-2 text-xs leading-relaxed text-spotify-muted">Albums from your local files appear here.</div>
              ) : (
                albums.slice(0, filter === 'albums' ? 30 : 8).map((album) => (
                  <SidebarRow
                    key={`${album.source}-${album.id}`}
                    active={view.name === 'collection' && view.kind === 'album' && view.id === album.id}
                    onClick={() => navigate({ name: 'collection', kind: 'album', id: album.id })}
                    title={album.title}
                    subtitle={`${album.source === 'spotify' ? 'Spotify' : 'Album'} · ${album.artist}`}
                    artwork={<Artwork item={album} className="h-11 w-11" rounded="rounded-md" />}
                  />
                ))
              )}
            </>
          )}

          {(filter === 'all' || filter === 'artists') && (
            <>
              <SectionLabel onSeeAll={() => navigate({ name: 'artists' })}>Artists</SectionLabel>
              {artists.length === 0 ? (
                <div className="px-2 py-2 text-xs leading-relaxed text-spotify-muted">Artists from your library appear here.</div>
              ) : (
                artists.slice(0, filter === 'artists' ? 30 : 8).map((artist) => (
                  <SidebarRow
                    key={`${artist.source}-${artist.id}`}
                    active={view.name === 'collection' && view.kind === 'artist' && view.id === artist.id}
                    onClick={() => navigate({ name: 'collection', kind: 'artist', id: artist.id })}
                    title={artist.name}
                    subtitle={`${artist.source === 'spotify' ? 'Spotify' : 'Artist'}${artist.subtitle ? ` · ${artist.subtitle}` : ''}`}
                    artwork={<Artwork item={{ artworkPath: artist.artworkPath, artworkUrl: artist.artworkUrl, name: artist.name }} className="h-11 w-11" rounded="rounded-full" />}
                  />
                ))
              )}
            </>
          )}

          {library && library.folders.length === 0 && !libraryLoading && (library.albums.length ?? 0) === 0 ? (
            <div className="mx-2 mt-4 rounded-lg border border-dashed border-white/10 p-3">
              <p className="text-xs leading-relaxed text-spotify-muted">Your library is empty. Add a folder of audio files to start building it.</p>
              <button type="button" onClick={() => void addFolder()} className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-black transition hover:bg-white/90">
                <FolderPlus size={14} /> Add folder
              </button>
            </div>
          ) : null}

          <div className="mt-3 flex items-center gap-2 border-t border-white/[0.05] px-2 pt-3 text-[10.5px] text-spotify-subdued">
            <Users size={12} />
            <span>{spotifyStatus?.connected ? 'Spotify library synced' : 'Local + YouTube Music always on'}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
