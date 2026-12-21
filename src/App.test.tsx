import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LyricsDoc, Track } from './lib/types';
import { DEFAULT_SETTINGS, useAppStore, type View } from './store/useAppStore';
import { useLyricsStore } from './store/useLyricsStore';
import { usePlayerStore } from './store/usePlayer';

const engineMock = vi.hoisted(() => ({
  load: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
  seek: vi.fn(),
  setVolume: vi.fn(),
  setMuted: vi.fn(),
  setHandlers: vi.fn(),
  currentTrackId: null as string | null,
}));

vi.mock('./lib/playbackEngine', () => ({ playbackEngine: engineMock }));

const lyricsDoc: LyricsDoc = {
  lines: [
    {
      startMs: 0,
      endMs: 2000,
      text: 'Hello from the other side',
      words: [],
      translation: null,
      isBackground: false,
    },
  ],
  synced: true,
  wordSynced: false,
  instrumental: false,
  source: 'lrclib',
  sourceLabel: 'LRCLIB',
  sourceUrl: null,
  origin: 'provider',
  updatedAt: 1,
};

const apiMock = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  getLibraryOverview: vi.fn(),
  getLikedTracks: vi.fn(),
  getSearchHistory: vi.fn(),
  getPlayHistory: vi.fn(),
  getSpotifyStatus: vi.fn(),
  getProviderStatus: vi.fn(),
  getSpotifyLibrary: vi.fn(),
  getCollection: vi.fn(),
  getLyrics: vi.fn(),
  recordPlay: vi.fn(),
}));

vi.mock('./lib/api', () => ({ api: apiMock }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => undefined) }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));

import App from './App';

function makeTrack(id: string): Track {
  return {
    id,
    provider: 'local',
    title: `Title ${id}`,
    artist: 'Artist',
    album: 'Album',
    albumId: 'album-1',
    artistId: 'artist-1',
    durationMs: 180_000,
    artworkUrl: 'https://example.com/cover.jpg',
    artworkPath: null,
    localPath: null,
    spotifyId: null,
    youtubeId: null,
    previewUrl: null,
    externalUrl: null,
    explicit: false,
    year: null,
    trackNo: 1,
    addedAt: null,
  };
}

const trackA = makeTrack('a');
const trackB = makeTrack('b');

const emptyLibrary = {
  tracks: [],
  albums: [],
  artists: [],
  playlists: [],
  folders: [],
  likedCount: 0,
  historyCount: 0,
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(Element.prototype, 'scrollTo', {
    value: vi.fn(),
    writable: true,
    configurable: true,
  });
  engineMock.currentTrackId = trackA.id;

  apiMock.getLyrics.mockResolvedValue({ doc: lyricsDoc, status: 'ok', message: null, fromCache: false });
  apiMock.getLikedTracks.mockResolvedValue([]);
  apiMock.getPlayHistory.mockResolvedValue([]);
  apiMock.getSearchHistory.mockResolvedValue([]);
  apiMock.getLibraryOverview.mockResolvedValue(emptyLibrary);
  apiMock.saveSettings.mockImplementation(async (settings: unknown) => settings);
  apiMock.recordPlay.mockResolvedValue(undefined);
  apiMock.getCollection.mockResolvedValue({
    id: 'collection-1',
    kind: 'playlist',
    provider: 'local',
    title: 'Test Collection',
    subtitle: null,
    description: null,
    artworkUrl: null,
    artworkPath: null,
    tracks: [],
    albums: [],
    externalUrl: null,
    notice: null,
    editable: false,
  });

  useAppStore.setState({
    initialized: true,
    initError: null,
    settings: { ...DEFAULT_SETTINGS, rightPanelOpen: false },
    library: emptyLibrary,
    likedTracks: [],
    likedIds: {},
    spotifyStatus: { connected: false, profile: null, error: null },
    spotifyLibrary: null,
    spotifyLibraryError: null,
    spotifyLibraryLoading: false,
    spotifyConnecting: false,
    providerStatus: {
      spotify: { connected: false, profile: null, error: null },
      youtube: 'ready',
      localTracks: 0,
    },
    playHistory: [],
    searchHistory: [],
    searchQuery: '',
    searchResults: null,
    searchLoading: false,
    searchError: null,
    history: [{ name: 'home' }],
    historyIndex: 0,
    settingsOpen: false,
    queueModalOpen: false,
    nowPlayingOpen: false,
    playlistModal: null,
    addToPlaylistTrack: null,
    shortcutsOpen: false,
    toasts: [],
    confirmState: null,
  });

  useLyricsStore.setState({
    trackKey: null,
    doc: null,
    status: 'idle',
    message: null,
    fromCache: false,
    translation: null,
    translationLoading: false,
    translationError: null,
    modal: 'none',
    fullscreen: false,
    requestSeq: 0,
  });

  usePlayerStore.setState({
    queue: [trackA, trackB],
    sourceQueue: [trackA, trackB],
    currentIndex: 0,
    isPlaying: true,
    isLoading: false,
    currentTimeMs: 45_000,
    durationMs: 180_000,
    volume: 0.8,
    muted: false,
    isShuffled: false,
    repeat: 'off',
    error: null,
    previewMode: false,
    playRecorded: true,
  });
});

async function renderApp() {
  await act(async () => {
    render(<App />);
    await Promise.resolve();
  });
}

describe('persistent mini-player and playback', () => {
  it('keeps the mini-player visible and leaves the playback session untouched on every page', async () => {
    await renderApp();

    const views: View[] = [
      { name: 'search' },
      { name: 'library' },
      { name: 'liked' },
      { name: 'recent' },
      { name: 'playlists' },
      { name: 'albums' },
      { name: 'artists' },
      { name: 'collection', kind: 'album', id: 'album-1' },
      { name: 'collection', kind: 'artist', id: 'artist-1' },
      { name: 'collection', kind: 'playlist', id: 'playlist-1' },
      { name: 'home' },
    ];

    for (const view of views) {
      await act(async () => {
        useAppStore.getState().navigate(view);
        await Promise.resolve();
      });
      const mini = screen.getByTestId('mini-player');
      expect(mini).toBeInTheDocument();
      expect(within(mini).getByText('Title a')).toBeInTheDocument();
      expect(within(mini).getByText('Artist')).toBeInTheDocument();
      expect(within(mini).getByLabelText('Pause')).toBeInTheDocument();
      expect(within(mini).getByLabelText('Next track')).toBeInTheDocument();
      expect(within(mini).getByLabelText('Seek')).toBeInTheDocument();

      const player = usePlayerStore.getState();
      expect(player.queue.map((track) => track.id)).toEqual(['a', 'b']);
      expect(player.currentIndex).toBe(0);
      expect(player.currentTimeMs).toBe(45_000);
      expect(player.isPlaying).toBe(true);
    }

    expect(engineMock.load).not.toHaveBeenCalled();
    expect(engineMock.pause).not.toHaveBeenCalled();
    expect(engineMock.seek).not.toHaveBeenCalled();
  });

  it('controls playback from the mini-player dock', async () => {
    await renderApp();
    const mini = screen.getByTestId('mini-player');

    fireEvent.click(within(mini).getByLabelText('Pause'));
    expect(engineMock.pause).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().isPlaying).toBe(false);

    fireEvent.click(within(mini).getByLabelText('Play'));
    expect(engineMock.play).toHaveBeenCalledTimes(1);

    fireEvent.click(within(mini).getByLabelText('Next track'));
    expect(usePlayerStore.getState().currentIndex).toBe(1);
    expect(engineMock.load).toHaveBeenLastCalledWith(trackB);
  });
});

describe('expanded Now Playing screen', () => {
  it('shows artwork, transport, lyrics, queue, shuffle, repeat and a scrubbable progress bar', async () => {
    await renderApp();

    fireEvent.click(screen.getByLabelText('Open Now Playing'));
    const nowPlaying = await screen.findByTestId('now-playing');

    expect(nowPlaying).toBeInTheDocument();
    // The mini-player stays mounted below the expanded screen.
    expect(screen.getByTestId('mini-player')).toBeInTheDocument();
    expect(within(nowPlaying).getByRole('heading', { level: 1, name: 'Title a' })).toBeInTheDocument();
    expect(within(nowPlaying).getByText('Artist')).toBeInTheDocument();
    expect(within(nowPlaying).getByAltText('Title a album artwork')).toBeInTheDocument();
    expect(within(nowPlaying).getByLabelText('Pause')).toBeInTheDocument();
    expect(within(nowPlaying).getByLabelText('Previous track')).toBeInTheDocument();
    expect(within(nowPlaying).getByLabelText('Next track')).toBeInTheDocument();

    // Scrubbable progress bar.
    const seek = within(nowPlaying).getByLabelText('Seek');
    fireEvent.change(seek, { target: { value: '90000' } });
    expect(usePlayerStore.getState().currentTimeMs).toBe(90_000);
    expect(engineMock.seek).toHaveBeenCalledWith(90_000);

    // Shuffle and repeat.
    fireEvent.click(within(nowPlaying).getByLabelText('Turn shuffle on'));
    expect(usePlayerStore.getState().isShuffled).toBe(true);
    fireEvent.click(within(nowPlaying).getByLabelText('Repeat off'));
    expect(usePlayerStore.getState().repeat).toBe('all');

    // Lyrics access: opens the lyrics pane with the automatically selected result.
    fireEvent.click(within(nowPlaying).getByLabelText('Show lyrics pane'));
    const pane = await screen.findByTestId('now-playing-lyrics');
    expect(await within(pane).findByText('Hello from the other side')).toBeInTheDocument();
    expect(within(pane).getByText(/LRCLIB/)).toBeInTheDocument();
    expect(useLyricsStore.getState().modal).toBe('none');

    // Queue access.
    fireEvent.click(within(nowPlaying).getByLabelText('Open queue'));
    const queueDialog = await screen.findByRole('dialog', { name: 'Queue' });
    expect(useAppStore.getState().queueModalOpen).toBe(true);
    fireEvent.click(within(queueDialog).getByRole('button', { name: 'Close' }));
    expect(useAppStore.getState().queueModalOpen).toBe(false);

    // Escape closes the expanded player and keeps the music session.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useAppStore.getState().nowPlayingOpen).toBe(false);
    expect(screen.queryByTestId('now-playing')).not.toBeInTheDocument();
    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(usePlayerStore.getState().queue.map((track) => track.id)).toEqual(['a', 'b']);
  });
});
