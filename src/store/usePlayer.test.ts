import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../lib/types';
import { usePlayerStore } from './usePlayer';
import { useAppStore, type View } from './useAppStore';
import { useLyricsStore } from './useLyricsStore';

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

vi.mock('../lib/playbackEngine', () => ({ playbackEngine: engineMock }));

vi.mock('../lib/api', () => ({
  api: {
    recordPlay: vi.fn().mockResolvedValue(undefined),
    saveSettings: vi.fn().mockImplementation(async (settings: unknown) => settings),
  },
}));

function makeTrack(id: string, provider = 'local'): Track {
  return {
    id,
    provider,
    title: `Title ${id}`,
    artist: 'Artist',
    album: 'Album',
    albumId: null,
    artistId: null,
    durationMs: 180_000,
    artworkUrl: null,
    artworkPath: null,
    localPath: null,
    spotifyId: null,
    youtubeId: null,
    previewUrl: null,
    externalUrl: null,
    explicit: false,
    year: null,
    trackNo: null,
    addedAt: null,
  };
}

const A = makeTrack('a');
const B = makeTrack('b');
const C = makeTrack('c');

beforeEach(() => {
  vi.clearAllMocks();
  usePlayerStore.setState({
    queue: [],
    sourceQueue: [],
    currentIndex: 0,
    isPlaying: false,
    isLoading: false,
    currentTimeMs: 0,
    durationMs: 0,
    volume: 0.8,
    muted: false,
    isShuffled: false,
    repeat: 'off',
    error: null,
    previewMode: false,
    playRecorded: false,
  });
});

describe('usePlayerStore queue and transport', () => {
  it('plays a context from the chosen index', () => {
    usePlayerStore.getState().playContext([A, B, C], 1);
    const state = usePlayerStore.getState();
    expect(state.queue.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(state.currentIndex).toBe(1);
    expect(state.isLoading).toBe(true);
    expect(state.isPlaying).toBe(false);
    expect(engineMock.load).toHaveBeenCalledWith(B);
  });

  it('starts shuffled playback with the selected track first', () => {
    usePlayerStore.getState().playShuffled([A, B, C], 1);
    const state = usePlayerStore.getState();
    expect(state.isShuffled).toBe(true);
    expect(state.queue[0].id).toBe('b');
    expect(state.queue.map((t) => t.id).sort()).toEqual(['a', 'b', 'c']);
    expect(state.currentIndex).toBe(0);
    expect(engineMock.load).toHaveBeenCalledWith(B);
  });

  it('advances and wraps according to repeat mode', () => {
    usePlayerStore.getState().playContext([A, B, C], 0);

    usePlayerStore.getState().next(false);
    expect(usePlayerStore.getState().currentIndex).toBe(1);

    usePlayerStore.getState().jumpTo(2);
    usePlayerStore.getState().next(false);
    expect(usePlayerStore.getState().currentIndex).toBe(0);

    usePlayerStore.getState().cycleRepeat(); // all
    expect(usePlayerStore.getState().repeat).toBe('all');
    usePlayerStore.getState().jumpTo(2);
    usePlayerStore.getState().next(false);
    expect(usePlayerStore.getState().currentIndex).toBe(0);
  });

  it('stops at the end on automatic advance when repeat is off', () => {
    usePlayerStore.getState().playContext([A, B], 1);
    usePlayerStore.getState().next(true);
    const state = usePlayerStore.getState();
    expect(state.currentIndex).toBe(1);
    expect(state.isPlaying).toBe(false);
  });

  it('replays the current track on automatic advance in repeat-one mode', () => {
    usePlayerStore.getState().playContext([A, B], 0);
    usePlayerStore.getState().cycleRepeat();
    usePlayerStore.getState().cycleRepeat(); // one
    expect(usePlayerStore.getState().repeat).toBe('one');
    usePlayerStore.getState().next(true);
    expect(usePlayerStore.getState().currentIndex).toBe(0);
    expect(engineMock.seek).toHaveBeenCalledWith(0);
    expect(engineMock.play).toHaveBeenCalled();
  });

  it('restarts the track on previous after three seconds, otherwise moves back', () => {
    usePlayerStore.getState().playContext([A, B, C], 1);
    usePlayerStore.setState({ currentTimeMs: 5000 });
    usePlayerStore.getState().previous();
    expect(usePlayerStore.getState().currentIndex).toBe(1);
    expect(engineMock.seek).toHaveBeenCalledWith(0);

    usePlayerStore.getState().previous();
    expect(usePlayerStore.getState().currentIndex).toBe(0);
    expect(engineMock.load).toHaveBeenLastCalledWith(A);
  });

  it('removes queue entries without removing the current track', () => {
    usePlayerStore.getState().playContext([A, B, C], 1);
    usePlayerStore.getState().removeFromQueue(1);
    expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual(['a', 'b', 'c']);

    usePlayerStore.getState().removeFromQueue(0);
    let state = usePlayerStore.getState();
    expect(state.queue.map((t) => t.id)).toEqual(['b', 'c']);
    expect(state.currentIndex).toBe(0);

    usePlayerStore.getState().jumpTo(1);
    usePlayerStore.getState().clearUpcoming();
    state = usePlayerStore.getState();
    expect(state.queue.map((t) => t.id)).toEqual(['b', 'c']);
    expect(state.currentIndex).toBe(1);
  });

  it('keeps the current track while toggling shuffle', () => {
    usePlayerStore.getState().playContext([A, B, C], 1);
    usePlayerStore.getState().toggleShuffle();
    let state = usePlayerStore.getState();
    expect(state.isShuffled).toBe(true);
    expect(state.queue[state.currentIndex].id).toBe('b');
    expect(state.queue.map((t) => t.id).sort()).toEqual(['a', 'b', 'c']);

    usePlayerStore.getState().toggleShuffle();
    state = usePlayerStore.getState();
    expect(state.isShuffled).toBe(false);
    expect(state.queue.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(state.queue[state.currentIndex].id).toBe('b');
  });

  it('resumes or pauses the loaded track without reloading', () => {
    usePlayerStore.getState().playContext([A], 0);
    engineMock.play.mockClear();
    usePlayerStore.setState({ isPlaying: true });
    engineMock.currentTrackId = A.id;
    usePlayerStore.getState().togglePlay();
    expect(engineMock.pause).toHaveBeenCalled();
    expect(usePlayerStore.getState().isPlaying).toBe(false);

    usePlayerStore.getState().togglePlay();
    expect(engineMock.play).toHaveBeenCalled();
    expect(engineMock.load).toHaveBeenCalledTimes(1);
  });

  it('keeps the same playback session while navigating every view and opening lyrics', () => {
    usePlayerStore.getState().playContext([A, B, C], 1);
    usePlayerStore.setState({ isPlaying: true, currentTimeMs: 42_000 });
    engineMock.currentTrackId = B.id;
    engineMock.load.mockClear();
    engineMock.play.mockClear();
    engineMock.pause.mockClear();
    engineMock.seek.mockClear();

    const views: View[] = [
      { name: 'home' },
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
    ];
    for (const view of views) useAppStore.getState().navigate(view);

    // Opening the lyrics panel and the lyrics screen does not touch playback.
    useAppStore.getState().toggleRightPanel();
    useLyricsStore.getState().setFullscreen(true);
    useLyricsStore.getState().setFullscreen(false);

    const state = usePlayerStore.getState();
    expect(state.queue.map((track) => track.id)).toEqual(['a', 'b', 'c']);
    expect(state.currentIndex).toBe(1);
    expect(state.currentTimeMs).toBe(42_000);
    expect(state.isPlaying).toBe(true);
    expect(engineMock.load).not.toHaveBeenCalled();
    expect(engineMock.pause).not.toHaveBeenCalled();
    expect(engineMock.seek).not.toHaveBeenCalled();
  });

  it('applies and persists volume and mute settings', () => {
    usePlayerStore.getState().setVolume(0.4);
    expect(usePlayerStore.getState().volume).toBe(0.4);
    expect(engineMock.setVolume).toHaveBeenCalledWith(0.4);
    expect(useAppStore.getState().settings.volume).toBe(0.4);

    usePlayerStore.getState().toggleMute();
    expect(usePlayerStore.getState().muted).toBe(true);
    expect(engineMock.setMuted).toHaveBeenCalledWith(true);
    expect(useAppStore.getState().settings.muted).toBe(true);
  });
});
