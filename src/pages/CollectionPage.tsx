import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  ExternalLink,
  Info,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { artworkSrc } from '../lib/artwork';
import { cn, errorMessage, formatTime, providerLabel } from '../lib/format';
import type { CollectionDetail, Track } from '../lib/types';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';
import { AlbumCard } from '../components/Cards';
import { TrackList } from '../components/TrackList';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  EmptyState,
  ErrorBanner,
  ProviderBadge,
  SectionHeader,
  Spinner,
} from '../components/ui';

export function CollectionPage({ kind, id }: { kind: 'album' | 'artist' | 'playlist'; id: string }) {
  const [detail, setDetail] = useState<CollectionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const detailRef = useRef<CollectionDetail | null>(null);
  const requestSeq = useRef(0);

  const version = useAppStore((s) => s.collectionVersion);
  const navigate = useAppStore((s) => s.navigate);
  const refreshLibrary = useAppStore((s) => s.refreshLibrary);
  const bumpCollectionVersion = useAppStore((s) => s.bumpCollectionVersion);
  const openEditPlaylist = useAppStore((s) => s.openEditPlaylist);
  const askConfirm = useAppStore((s) => s.askConfirm);
  const toast = useAppStore((s) => s.toast);

  const playContext = usePlayerStore((s) => s.playContext);
  const playShuffled = usePlayerStore((s) => s.playShuffled);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.getCollection(kind, id);
      if (seq !== requestSeq.current) return;
      detailRef.current = result;
      setDetail(result);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      const message = errorMessage(err);
      setError(message);
      if (!detailRef.current || /not found/i.test(message)) {
        detailRef.current = null;
        setDetail(null);
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [kind, id]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const handleOpenExternal = async (url: string) => {
    try {
      await openUrl(url);
    } catch (err) {
      toast(`Could not open the link: ${errorMessage(err)}`, 'error');
    }
  };

  const handleDeletePlaylist = async () => {
    if (!detail) return;
    const ok = await askConfirm({
      title: `Delete "${detail.title}"?`,
      message: 'This permanently deletes the playlist from Square Desktop. The songs themselves and your other playlists are not changed.',
      confirmLabel: 'Delete playlist',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deletePlaylist(detail.id);
      await refreshLibrary();
      toast(`Playlist "${detail.title}" deleted.`, 'success');
      navigate({ name: 'playlists' });
    } catch (err) {
      toast(`Could not delete the playlist: ${errorMessage(err)}`, 'error');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const current = detailRef.current;
    if (!current || !current.editable) return;
    const target = index + direction;
    if (target < 0 || target >= current.tracks.length) return;
    const previous = current;
    const tracks = [...current.tracks];
    [tracks[index], tracks[target]] = [tracks[target], tracks[index]];
    const optimistic = { ...current, tracks };
    detailRef.current = optimistic;
    setDetail(optimistic);
    try {
      await api.reorderPlaylistTracks(current.id, tracks.map((t) => t.id));
    } catch (err) {
      detailRef.current = previous;
      setDetail(previous);
      toast(`Could not reorder the playlist: ${errorMessage(err)}`, 'error');
    }
  };

  const handleRemove = async (track: Track) => {
    const current = detailRef.current;
    if (!current) return;
    try {
      const updated = await api.removeTrackFromPlaylist(current.id, track.id);
      detailRef.current = updated;
      setDetail(updated);
      await refreshLibrary();
      toast(`Removed "${track.title}" from the playlist.`, 'info');
    } catch (err) {
      toast(`Could not remove the song: ${errorMessage(err)}`, 'error');
    }
  };

  // Initial loading skeleton
  if (loading && !detail) {
    return (
      <div className="px-6 pb-12 pt-2" aria-busy="true">
        <div className="flex flex-wrap items-end gap-5 rounded-2xl border border-white/[0.05] bg-white/[0.02] p-5">
          <div className="skeleton h-40 w-40 rounded-xl md:h-44 md:w-44" />
          <div className="min-w-[200px] flex-1 space-y-3">
            <div className="skeleton h-3 w-16" />
            <div className="skeleton h-10 w-2/3" />
            <div className="skeleton h-4 w-1/2" />
            <div className="flex gap-2 pt-2">
              <div className="skeleton h-10 w-24 rounded-full" />
              <div className="skeleton h-10 w-28 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3, 4, 5, 6].map((index) => (
            <div key={index} className="flex items-center gap-3 px-2 py-2">
              <div className="skeleton h-10 w-10 rounded" />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-4 w-1/3" />
                <div className="skeleton h-3 w-1/4" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Error with nothing to show
  if (!detail) {
    return (
      <div className="px-6 pb-12 pt-2">
        <ErrorBanner message={error ?? 'This page could not be loaded.'} onRetry={() => void load()} />
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} onClick={() => navigate({ name: 'home' })}>
            Back to Home
          </button>
          <button type="button" className={btnSecondary} onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const tracks = detail.tracks;
  const albums = detail.albums;
  const isArtist = detail.kind === 'artist';
  const editable = detail.editable && detail.kind === 'playlist';
  const hasTracks = tracks.length > 0;
  const totalMs = tracks.reduce((sum, track) => sum + (track.durationMs || 0), 0);
  const kindLabel = detail.kind === 'artist' ? 'Artist' : detail.kind === 'album' ? 'Album' : 'Playlist';
  const externalLabel = detail.provider === 'spotify' ? 'Open in Spotify' : detail.provider === 'youtube' ? 'Open on YouTube Music' : 'Open externally';

  const handleEdit = () => {
    openEditPlaylist({
      id: detail.id,
      provider: detail.provider,
      name: detail.title,
      description: detail.description,
      owner: 'You',
      trackCount: tracks.length,
      artworkUrl: detail.artworkUrl,
      artworkPath: detail.artworkPath,
      externalUrl: detail.externalUrl,
      updatedAt: null,
    });
  };

  return (
    <div className="px-6 pb-12 pt-2">
      {/* Header */}
      <section className="mb-5 rounded-2xl border border-white/[0.06] bg-[radial-gradient(120%_130%_at_0%_0%,rgba(255,255,255,0.10),rgba(255,255,255,0.02)_45%,rgba(255,255,255,0)_100%)] p-5">
        <div className="flex flex-wrap items-end gap-5">
          <div className="relative">
            <div
              className={cn(
                'flex h-40 w-40 shrink-0 items-center justify-center overflow-hidden bg-white/[0.06] shadow-card md:h-44 md:w-44',
                isArtist ? 'rounded-full' : 'rounded-xl'
              )}
            >
              {detail.artworkPath || detail.artworkUrl ? (
                <HeaderArtwork detail={detail} round={isArtist} />
              ) : (
                <span className="text-5xl font-black text-white/25">{detail.title.slice(0, 1).toUpperCase()}</span>
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/70">{kindLabel}</span>
              <ProviderBadge provider={detail.provider} />
              {loading ? <Spinner size={13} className="text-spotify-muted" /> : null}
            </div>
            <h1 className="mt-1 break-words text-[30px] font-extrabold leading-tight tracking-tight text-white md:text-[42px]">
              {detail.title}
            </h1>
            {detail.subtitle ? <p className="mt-2 text-sm text-white/70">{detail.subtitle}</p> : null}
            {!isArtist && hasTracks ? (
              <p className="mt-1 text-xs text-spotify-muted">
                {tracks.length} {tracks.length === 1 ? 'song' : 'songs'} · {formatTime(totalMs)}
                {detail.provider === 'spotify' ? ' · Spotify playback uses 30-second previews where available' : ''}
              </p>
            ) : null}
            {detail.description ? (
              <p className="mt-2 line-clamp-3 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-spotify-muted">
                {detail.description}
              </p>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={btnPrimary} disabled={!hasTracks} onClick={() => playContext(tracks, 0)}>
                <Play size={16} fill="currentColor" /> Play
              </button>
              <button type="button" className={btnSecondary} disabled={!hasTracks} onClick={() => playShuffled(tracks, 0)}>
                <Shuffle size={15} /> Shuffle
              </button>
              {editable ? (
                <button type="button" className={btnSecondary} onClick={() => navigate({ name: 'search' })}>
                  <Plus size={15} /> Add songs
                </button>
              ) : null}
              {detail.externalUrl ? (
                <button type="button" className={btnSecondary} onClick={() => void handleOpenExternal(detail.externalUrl as string)}>
                  <ExternalLink size={15} /> {externalLabel}
                </button>
              ) : null}
              {editable ? (
                <>
                  <button type="button" className={btnSecondary} onClick={handleEdit}>
                    <Pencil size={14} /> Edit
                  </button>
                  <button type="button" className={cn(btnDanger, 'py-2')} onClick={() => void handleDeletePlaylist()}>
                    <Trash2 size={15} /> Delete
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {error ? <ErrorBanner className="mb-4" message={error} onRetry={() => void load()} /> : null}

      {detail.notice ? (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-300/20 bg-amber-400/[0.07] px-4 py-3.5 text-sm leading-relaxed text-amber-50/90">
          <Info size={18} className="mt-0.5 shrink-0 text-amber-200" />
          <div className="min-w-0 flex-1">
            <div className="break-words">{detail.notice}</div>
            {detail.externalUrl ? (
              <button
                type="button"
                onClick={() => void handleOpenExternal(detail.externalUrl as string)}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/20"
              >
                <ExternalLink size={13} /> {externalLabel}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {isArtist ? (
        <>
          <section className="mb-9">
            <SectionHeader
              title="Songs"
              subtitle={
                detail.provider === 'local'
                  ? 'Songs by this artist in your local library'
                  : detail.provider === 'spotify'
                    ? 'Top songs on Spotify'
                    : 'Top songs on YouTube Music'
              }
            />
            {hasTracks ? (
              <div className="rounded-xl bg-black/20 px-1 py-1.5">
                <TrackList tracks={tracks} contextTracks={tracks} />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-spotify-muted">
                No songs are available for this artist right now.
                {detail.externalUrl ? (
                  <div className="mt-3">
                    <button type="button" className={btnSecondary} onClick={() => void handleOpenExternal(detail.externalUrl as string)}>
                      <ExternalLink size={15} /> {externalLabel}
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {albums.length > 0 ? (
            <section>
              <SectionHeader title="Albums & singles" />
              <div className="card-grid">
                {albums.map((album) => (
                  <AlbumCard key={album.id} album={album} />
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : hasTracks ? (
        <div className="rounded-xl bg-black/20 px-1 py-1.5">
          <TrackList
            tracks={tracks}
            contextTracks={tracks}
            onRemove={editable ? handleRemove : undefined}
            onMove={editable ? handleMove : undefined}
          />
        </div>
      ) : (
        <EmptyState
          icon={editable ? <Search size={24} /> : <Info size={24} />}
          title={editable ? 'This playlist is empty' : detail.notice ? 'Songs are not available here' : 'No songs to show'}
          description={
            editable
              ? 'Search for songs and use the + button on any song to add it, or play a song and choose “Add to playlist”.'
              : detail.notice
                ? `Use “${externalLabel}” above to listen to this ${detail.kind} in ${providerLabel(detail.provider)}.`
                : `No playable songs were returned for this ${detail.kind}.`
          }
          className="rounded-xl border border-dashed border-white/10 py-9"
        >
          {editable ? (
            <button type="button" className={btnPrimary} onClick={() => navigate({ name: 'search' })}>
              <Search size={16} /> Find songs to add
            </button>
          ) : null}
          {detail.externalUrl ? (
            <button type="button" className={btnSecondary} onClick={() => void handleOpenExternal(detail.externalUrl as string)}>
              <ExternalLink size={15} /> {externalLabel}
            </button>
          ) : null}
        </EmptyState>
      )}
    </div>
  );
}

function HeaderArtwork({ detail, round }: { detail: CollectionDetail; round: boolean }) {
  const src = artworkSrc({ artworkPath: detail.artworkPath, artworkUrl: detail.artworkUrl });
  if (!src) return null;
  return (
    <img
      src={src}
      alt={detail.title}
      className={cn('h-full w-full object-cover', round ? 'rounded-full' : 'rounded-xl')}
      draggable={false}
    />
  );
}
