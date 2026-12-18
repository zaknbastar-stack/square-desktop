import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Clock, Search, Settings, X } from 'lucide-react';
import { cn, formatCount } from '../lib/format';
import type { Provider } from '../lib/types';
import { useAppStore } from '../store/useAppStore';
import { AlbumCard, ArtistCard, PlaylistCard } from '../components/Cards';
import { TrackList } from '../components/TrackList';
import { btnPrimary, btnSecondary, EmptyState, ErrorBanner, IconButton, SectionHeader, Spinner } from '../components/ui';

type ProviderFilter = 'all' | 'local' | 'spotify' | 'youtube';

const FILTERS: Array<{ id: ProviderFilter; label: string; dot: string }> = [
  { id: 'all', label: 'All', dot: 'bg-white' },
  { id: 'local', label: 'Local', dot: 'bg-white/50' },
  { id: 'spotify', label: 'Spotify', dot: 'bg-spotify-green' },
  { id: 'youtube', label: 'YouTube Music', dot: 'bg-[#ff3b5c]' },
];

export function SearchPage() {
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const runSearch = useAppStore((s) => s.runSearch);
  const submitSearch = useAppStore((s) => s.submitSearch);
  const results = useAppStore((s) => s.searchResults);
  const loading = useAppStore((s) => s.searchLoading);
  const searchError = useAppStore((s) => s.searchError);
  const searchHistory = useAppStore((s) => s.searchHistory);
  const removeSearchHistory = useAppStore((s) => s.removeSearchHistory);
  const clearSearchHistory = useAppStore((s) => s.clearSearchHistory);
  const pushSearchHistory = useAppStore((s) => s.pushSearchHistory);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const navigate = useAppStore((s) => s.navigate);

  const [filter, setFilter] = useState<ProviderFilter>('all');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced search while typing.
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      void runSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      void runSearch(searchQuery);
    }, 420);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const connected = Boolean(spotifyStatus?.connected);

  const filtered = useMemo(() => {
    if (!results) return null;
    const match = (provider: Provider) => filter === 'all' || provider === filter;
    return {
      tracks: results.tracks.filter((t) => match(t.provider)),
      albums: results.albums.filter((a) => match(a.provider)),
      artists: results.artists.filter((a) => match(a.provider)),
      playlists: results.playlists.filter((p) => match(p.provider)),
    };
  }, [results, filter]);

  const counts = useMemo(() => {
    const base: Record<ProviderFilter, number> = { all: 0, local: 0, spotify: 0, youtube: 0 };
    if (!results) return base;
    for (const list of [results.tracks, results.albums, results.artists, results.playlists]) {
      for (const item of list) {
        base.all += 1;
        if (item.provider === 'local') base.local += 1;
        else if (item.provider === 'spotify') base.spotify += 1;
        else if (item.provider === 'youtube') base.youtube += 1;
      }
    }
    return base;
  }, [results]);

  const visibleErrors = useMemo(() => {
    if (!results) return [];
    return results.errors.filter((error) => filter === 'all' || error.provider === filter);
  }, [results, filter]);

  const totalVisible = filtered
    ? filtered.tracks.length + filtered.albums.length + filtered.artists.length + filtered.playlists.length
    : 0;
  const hasQuery = trimmedQuery.length > 0;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!hasQuery) return;
    void submitSearch(searchQuery);
  };

  const applyHistory = (query: string) => {
    setSearchQuery(query);
    void submitSearch(query);
    inputRef.current?.focus();
  };

  const localCount = providerStatus?.localTracks ?? 0;

  return (
    <div className="px-6 pb-12 pt-2">
      {/* Search input */}
      <form onSubmit={handleSubmit} className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-spotify-muted" />
          <input
            id="search-input"
            ref={inputRef}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="What do you want to listen to?"
            aria-label="Search songs, albums, artists and playlists"
            className="h-12 w-full rounded-full border border-transparent bg-white/[0.08] pl-12 pr-24 text-[15px] text-white placeholder:text-spotify-muted transition hover:bg-white/[0.11] focus:border-white/25 focus:bg-white/[0.12] focus:outline-none"
            spellCheck={false}
            autoComplete="off"
          />
          <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {loading ? <Spinner size={16} className="mr-1 text-spotify-muted" /> : null}
            {searchQuery ? (
              <IconButton
                label="Clear search"
                size="xs"
                onClick={() => {
                  setSearchQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X size={16} />
              </IconButton>
            ) : null}
          </div>
        </div>
        <button type="submit" className={cn(btnPrimary, 'h-12 px-6')} disabled={!hasQuery}>
          Search
        </button>
      </form>

      {/* Search history / intro when the field is empty */}
      {!hasQuery ? (
        <div className="space-y-7">
          {searchHistory.length > 0 ? (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Clock size={15} className="text-spotify-muted" /> Recent searches
                </h2>
                <button
                  type="button"
                  onClick={() => void clearSearchHistory()}
                  className="rounded-full px-3 py-1 text-xs font-semibold text-spotify-muted transition hover:bg-white/5 hover:text-white"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((entry) => (
                  <span
                    key={entry.query}
                    className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] py-1 pl-3.5 pr-1 text-sm text-white/90 transition hover:bg-white/[0.12]"
                  >
                    <button type="button" onClick={() => applyHistory(entry.query)} className="max-w-[280px] truncate">
                      {entry.query}
                    </button>
                    <IconButton label={`Remove "${entry.query}" from search history`} size="xs" onClick={() => void removeSearchHistory(entry.query)}>
                      <X size={13} />
                    </IconButton>
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          <section>
            <SectionHeader
              title="Search everything at once"
              subtitle="Results from your local library, Spotify and YouTube Music appear together with provider badges."
            />
            <div className="card-grid">
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-white/60" />
                  <span className="text-sm font-bold text-white">Local library</span>
                </div>
                <p className="text-xs leading-relaxed text-spotify-muted">
                  {localCount} {localCount === 1 ? 'track' : 'tracks'} indexed. Searches titles, artists, albums, playlists and
                  local files.
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-spotify-green" />
                  <span className="text-sm font-bold text-white">Spotify</span>
                </div>
                <p className="text-xs leading-relaxed text-spotify-muted">
                  {connected
                    ? 'Searches tracks, albums, artists and playlists from your Spotify account (10 items per type).'
                    : 'Connect your own Spotify Client ID to search Spotify alongside the other providers.'}
                </p>
                {!connected ? (
                  <button type="button" onClick={() => setSettingsOpen(true)} className={cn(btnSecondary, 'mt-3 px-3 py-1.5 text-xs')}>
                    <Settings size={13} /> Open Settings
                  </button>
                ) : null}
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#ff3b5c]" />
                  <span className="text-sm font-bold text-white">YouTube Music</span>
                </div>
                <p className="text-xs leading-relaxed text-spotify-muted">
                  Public YouTube Music search. Songs play through the official embedded player; albums, artists and playlists
                  open as browsable pages.
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <>
          {/* Provider filter */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                    filter === item.id ? 'bg-white text-black' : 'bg-white/[0.07] text-spotify-muted hover:text-white'
                  )}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', filter === item.id ? 'bg-black/70' : item.dot)} />
                  {item.label}
                  {results ? <span className="tabular-nums opacity-60">{formatCount(counts[item.id])}</span> : null}
                </button>
              ))}
            </div>
            {results && !loading ? (
              <span className="text-xs text-spotify-muted">
                {totalVisible} {totalVisible === 1 ? 'result' : 'results'} for “{trimmedQuery}”
              </span>
            ) : null}
          </div>

          {searchError ? (
            <ErrorBanner
              className="mb-5"
              message={searchError}
              onRetry={() => void runSearch(searchQuery)}
            />
          ) : null}

          {visibleErrors.length > 0 ? (
            <div className="mb-5 space-y-2">
              {visibleErrors.map((error, index) =>
                error.provider === 'spotify' && !connected ? (
                  <div
                    key={`${error.provider}-${index}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 py-3 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2.5 text-spotify-muted">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-spotify-green/60" />
                      <span className="min-w-0 leading-relaxed">{error.message}</span>
                    </div>
                    <button type="button" className={cn(btnSecondary, 'shrink-0 px-3 py-1.5 text-xs')} onClick={() => setSettingsOpen(true)}>
                      <Settings size={13} /> Open Settings
                    </button>
                  </div>
                ) : (
                  <ErrorBanner key={`${error.provider}-${index}`} message={error.message} />
                )
              )}
            </div>
          ) : null}

          {loading && !results ? (
            <div className="space-y-3" aria-busy="true">
              <div className="flex items-center gap-2 text-xs font-semibold text-spotify-muted">
                <Spinner size={14} /> Searching local files, Spotify and YouTube Music…
              </div>
              {[0, 1, 2, 3, 4].map((index) => (
                <div key={index} className="flex items-center gap-3 rounded-lg px-2 py-2">
                  <div className="skeleton h-10 w-10 rounded" />
                  <div className="flex-1 space-y-2">
                    <div className="skeleton h-4 w-1/3" />
                    <div className="skeleton h-3 w-1/4" />
                  </div>
                  <div className="skeleton h-3 w-10" />
                </div>
              ))}
            </div>
          ) : null}

          {filtered && results && !(loading && !results) ? (
            <div className={cn('space-y-8 transition-opacity', loading && 'opacity-60')}>
              {totalVisible === 0 && !searchError ? (
                <EmptyState
                  icon={<Search size={24} />}
                  title={`No results for “${trimmedQuery}”`}
                  description={
                    visibleErrors.length > 0
                      ? 'Some providers could not be searched. Check the messages above, or try a different provider.'
                      : 'Check the spelling, or try a different song, album, artist or playlist name.'
                  }
                />
              ) : null}

              {filtered.tracks.length > 0 ? (
                <section>
                  <SectionHeader title="Songs" />
                  <div className="rounded-xl bg-black/20 px-1 py-1.5">
                    <TrackList
                      tracks={filtered.tracks}
                      contextTracks={filtered.tracks}
                      onTrackPlay={() => void pushSearchHistory(searchQuery)}
                    />
                  </div>
                </section>
              ) : null}

              {filtered.albums.length > 0 ? (
                <section>
                  <SectionHeader title="Albums" />
                  <div className="card-grid">
                    {filtered.albums.map((album) => (
                      <AlbumCard key={album.id} album={album} />
                    ))}
                  </div>
                </section>
              ) : null}

              {filtered.artists.length > 0 ? (
                <section>
                  <SectionHeader title="Artists" />
                  <div className="card-grid">
                    {filtered.artists.map((artist) => (
                      <ArtistCard key={artist.id} artist={artist} />
                    ))}
                  </div>
                </section>
              ) : null}

              {filtered.playlists.length > 0 ? (
                <section>
                  <SectionHeader title="Playlists" />
                  <div className="card-grid">
                    {filtered.playlists.map((playlist) => (
                      <PlaylistCard key={playlist.id} playlist={playlist} />
                    ))}
                  </div>
                </section>
              ) : null}

              {totalVisible > 0 ? (
                <p className="pt-1 text-[11px] leading-relaxed text-spotify-subdued">
                  Songs from local files, Spotify previews and YouTube Music play in the same queue. Press Enter after typing to
                  save a search to your history. Need a different playlist? Open{' '}
                  <button type="button" className="font-semibold text-white underline underline-offset-2" onClick={() => navigate({ name: 'playlists' })}>
                    Your playlists
                  </button>
                  .
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
