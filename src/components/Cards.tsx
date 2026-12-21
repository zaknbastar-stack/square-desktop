import type { ReactNode } from 'react';
import { Play } from 'lucide-react';
import type { Album, Artist, Playlist } from '../lib/types';
import { cn } from '../lib/format';
import { playCollection } from '../lib/playHelpers';
import { useAppStore } from '../store/useAppStore';
import { Artwork, ProviderBadge } from './ui';

interface MediaCardProps {
  title: string;
  subtitle: string;
  artwork: {
    artworkPath?: string | null;
    artworkUrl?: string | null;
    title?: string | null;
    name?: string | null;
  };
  provider?: string;
  round?: boolean;
  onOpen: () => void;
  onPlay?: () => void;
}

export function MediaCard({ title, subtitle, artwork, provider, round, onOpen, onPlay }: MediaCardProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      className="group relative cursor-pointer rounded-2xl border border-white/[0.05] bg-gradient-to-b from-white/[0.055] to-white/[0.02] p-3 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-white/[0.12] hover:from-white/[0.09] hover:to-white/[0.04] hover:shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
    >
      <div className="relative mb-3 overflow-hidden rounded-xl">
        <Artwork
          item={{ ...artwork, title: artwork.title ?? title }}
          className={cn('aspect-square w-full', round ? 'rounded-full' : 'rounded-xl')}
          rounded={round ? 'rounded-full' : 'rounded-xl'}
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/45 to-transparent opacity-70" aria-hidden="true" />
        {provider ? (
          <span className="absolute left-2 top-2 rounded-md border border-white/10 bg-black/55 px-1 py-0.5 backdrop-blur-md">
            <ProviderBadge provider={provider} />
          </span>
        ) : null}
        {onPlay ? (
          <button
            type="button"
            aria-label={`Play ${title}`}
            title={`Play ${title}`}
            onClick={(event) => {
              event.stopPropagation();
              onPlay();
            }}
            onKeyDown={(event) => event.stopPropagation()}
            className="absolute bottom-2.5 right-2.5 flex h-11 w-11 translate-y-2 items-center justify-center rounded-full bg-spotify-green text-black opacity-0 shadow-glow transition-all duration-300 hover:scale-105 focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100"
          >
            <Play size={19} fill="currentColor" className="translate-x-[1px]" />
          </button>
        ) : null}
      </div>
      <div className="truncate px-0.5 text-[14px] font-bold tracking-[-0.01em] text-white" title={title}>
        {title}
      </div>
      <div className="mt-1 line-clamp-2 px-0.5 text-xs leading-relaxed text-spotify-muted" title={subtitle}>
        {subtitle}
      </div>
    </div>
  );
}

export function AlbumCard({ album }: { album: Album }) {
  const navigate = useAppStore((s) => s.navigate);
  const subtitle = [album.artist, album.year].filter(Boolean).join(' · ') || 'Album';
  return (
    <MediaCard
      title={album.title}
      subtitle={subtitle}
      artwork={album}
      provider={album.provider}
      onOpen={() => navigate({ name: 'collection', kind: 'album', id: album.id })}
      onPlay={() => void playCollection('album', album.id)}
    />
  );
}

export function PlaylistCard({ playlist }: { playlist: Playlist }) {
  const navigate = useAppStore((s) => s.navigate);
  const subtitle = `${playlist.owner ?? 'You'} · ${playlist.trackCount} ${playlist.trackCount === 1 ? 'song' : 'songs'}`;
  return (
    <MediaCard
      title={playlist.name}
      subtitle={subtitle}
      artwork={{ ...playlist, title: playlist.name }}
      provider={playlist.provider}
      onOpen={() => navigate({ name: 'collection', kind: 'playlist', id: playlist.id })}
      onPlay={() => void playCollection('playlist', playlist.id)}
    />
  );
}

export function ArtistCard({ artist }: { artist: Artist }) {
  const navigate = useAppStore((s) => s.navigate);
  return (
    <MediaCard
      title={artist.name}
      subtitle={artist.subtitle ?? 'Artist'}
      artwork={{ artworkPath: artist.artworkPath, artworkUrl: artist.artworkUrl, name: artist.name }}
      provider={artist.provider}
      round
      onOpen={() => navigate({ name: 'collection', kind: 'artist', id: artist.id })}
      onPlay={() => void playCollection('artist', artist.id)}
    />
  );
}

export function SectionAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-spotify-muted transition hover:bg-white/5 hover:text-white"
    >
      {children}
    </button>
  );
}
