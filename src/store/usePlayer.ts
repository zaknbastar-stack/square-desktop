import { create } from 'zustand';
import { api } from '../lib/api';
import { clamp } from '../lib/format';
import { playbackEngine } from '../lib/playbackEngine';
import type { Track } from '../lib/types';
import { useAppStore } from './useAppStore';

export type RepeatMode = 'off' | 'all' | 'one';

interface PlayerState {
  /** Active play order. */
  queue: Track[];
  /** Unshuffled order supplied when playback started. */
  sourceQueue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  isShuffled: boolean;
  repeat: RepeatMode;
  error: string | null;
  previewMode: boolean;
  playRecorded: boolean;

  playContext: (tracks: Track[], startIndex: number) => void;
  playShuffled: (tracks: Track[], startIndex: number) => void;
  playTrack: (track: Track, contextTracks?: Track[], index?: number) => void;
  togglePlay: () => void;
  next: (auto?: boolean) => void;
  previous: () => void;
  seek: (ms: number) => void;
  seekBy: (deltaMs: number) => void;
  jumpTo: (index: number) => void;
  removeFromQueue: (index: number) => void;
  clearUpcoming: () => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  applyAudioSettings: (settings: { volume: number; muted: boolean }) => void;
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildOrder(
  source: Track[],
  startTrack: Track | undefined,
  shuffle: boolean
): { queue: Track[]; currentIndex: number } {
  if (source.length === 0 || !startTrack) return { queue: source, currentIndex: 0 };
  const startIndex = Math.max(0, source.findIndex((t) => t.id === startTrack.id));
  if (!shuffle) return { queue: source, currentIndex: startIndex };
  const rest = source.filter((_, index) => index !== startIndex);
  return { queue: [startTrack, ...shuffled(rest)], currentIndex: 0 };
}

export const usePlayerStore = create<PlayerState>()((set, get) => {
  const startTrack = (track: Track) => {
    set({
      isLoading: true,
      isPlaying: false,
      error: null,
      currentTimeMs: 0,
      durationMs: track.provider === 'spotify' ? 0 : track.durationMs || 0,
      previewMode: track.provider === 'spotify',
      playRecorded: false,
    });
    playbackEngine.load(track);
  };

  const selectIndex = (index: number) => {
    const { queue } = get();
    if (queue.length === 0) return;
    const nextIndex = clamp(index, 0, queue.length - 1);
    set({ currentIndex: nextIndex });
    startTrack(queue[nextIndex]);
  };

  return {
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

    playContext: (tracks, startIndex) => {
      if (tracks.length === 0) return;
      const index = clamp(startIndex, 0, tracks.length - 1);
      const source = [...tracks];
      const start = source[index];
      const { queue, currentIndex } = buildOrder(source, start, get().isShuffled);
      set({ sourceQueue: source, queue, currentIndex });
      startTrack(queue[currentIndex]);
    },

    playShuffled: (tracks, startIndex) => {
      if (tracks.length === 0) return;
      const index = clamp(startIndex, 0, tracks.length - 1);
      const source = [...tracks];
      const start = source[index];
      const rest = source.filter((_, i) => i !== index);
      const queue = [start, ...shuffled(rest)];
      set({ isShuffled: true, sourceQueue: source, queue, currentIndex: 0 });
      startTrack(start);
    },

    playTrack: (track, contextTracks, index) => {
      if (contextTracks && contextTracks.length > 0) {
        let startIndex = typeof index === 'number' ? index : contextTracks.findIndex((t) => t.id === track.id);
        if (startIndex < 0) {
          startIndex = 0;
          get().playContext([track], 0);
          return;
        }
        get().playContext(contextTracks, startIndex);
      } else {
        get().playContext([track], 0);
      }
    },

    togglePlay: () => {
      const state = get();
      const track = state.queue[state.currentIndex];
      if (!track) return;
      const needsLoad = playbackEngine.currentTrackId !== track.id || Boolean(state.error);
      if (needsLoad) {
        startTrack(track);
        return;
      }
      if (state.isPlaying) {
        playbackEngine.pause();
        set({ isPlaying: false });
      } else {
        playbackEngine.play();
      }
    },

    next: (auto = false) => {
      const state = get();
      const length = state.queue.length;
      if (length === 0) return;
      if (state.repeat === 'one' && auto) {
        playbackEngine.seek(0);
        playbackEngine.play();
        set({ currentTimeMs: 0 });
        return;
      }
      if (state.currentIndex + 1 < length) {
        selectIndex(state.currentIndex + 1);
        return;
      }
      if (state.repeat === 'all') {
        selectIndex(0);
        return;
      }
      if (auto) {
        set({ isPlaying: false, isLoading: false });
        return;
      }
      if (length > 1) {
        selectIndex(0);
      } else {
        playbackEngine.seek(0);
        playbackEngine.play();
        set({ currentTimeMs: 0 });
      }
    },

    previous: () => {
      const state = get();
      if (state.queue.length === 0) return;
      if (state.currentTimeMs > 3000) {
        get().seek(0);
        return;
      }
      if (state.currentIndex > 0) {
        selectIndex(state.currentIndex - 1);
        return;
      }
      if (state.repeat === 'all' && state.queue.length > 1) {
        selectIndex(state.queue.length - 1);
        return;
      }
      get().seek(0);
    },

    seek: (ms) => {
      const state = get();
      const track = state.queue[state.currentIndex];
      if (!track) return;
      const total = state.durationMs > 0 ? state.durationMs : track.durationMs;
      const target = total > 0 ? clamp(ms, 0, total) : Math.max(0, ms);
      playbackEngine.seek(target);
      set({ currentTimeMs: target });
    },

    seekBy: (deltaMs) => {
      const state = get();
      const track = state.queue[state.currentIndex];
      if (!track) return;
      const total = state.durationMs > 0 ? state.durationMs : track.durationMs;
      const target = total > 0 ? clamp(state.currentTimeMs + deltaMs, 0, total) : Math.max(0, state.currentTimeMs + deltaMs);
      get().seek(target);
    },

    jumpTo: (index) => {
      if (index < 0 || index >= get().queue.length) return;
      selectIndex(index);
    },

    removeFromQueue: (index) => {
      const state = get();
      if (index < 0 || index >= state.queue.length) return;
      if (index === state.currentIndex) return;
      const queue = state.queue.filter((_, i) => i !== index);
      const removed = state.queue[index];
      const sourceQueue = state.sourceQueue.filter((t) => t.id !== removed.id);
      set({
        queue,
        sourceQueue: sourceQueue.length > 0 ? sourceQueue : queue,
        currentIndex: index < state.currentIndex ? state.currentIndex - 1 : state.currentIndex,
      });
    },

    clearUpcoming: () => {
      const state = get();
      if (state.queue.length === 0) return;
      const current = state.queue[state.currentIndex];
      if (!current) return;
      set({
        queue: state.queue.slice(0, state.currentIndex + 1),
        sourceQueue: state.sourceQueue.filter((t) => t.id === current.id),
      });
    },

    setVolume: (volume) => {
      const next = clamp(volume, 0, 1);
      const wasMuted = get().muted;
      set({ volume: next, muted: next === 0 ? wasMuted : false });
      playbackEngine.setVolume(next);
      if (wasMuted && next > 0) playbackEngine.setMuted(false);
      useAppStore.getState().updateSettings({ volume: next, muted: next === 0 ? wasMuted : false });
    },

    toggleMute: () => {
      const next = !get().muted;
      set({ muted: next });
      playbackEngine.setMuted(next);
      useAppStore.getState().updateSettings({ muted: next });
    },

    toggleShuffle: () => {
      const state = get();
      const nextShuffle = !state.isShuffled;
      const current = state.queue[state.currentIndex] ?? null;
      const source = state.sourceQueue.length > 0 ? state.sourceQueue : state.queue;
      if (source.length === 0) {
        set({ isShuffled: nextShuffle });
        return;
      }
      const { queue, currentIndex } = buildOrder(source, current ?? undefined, nextShuffle);
      set({ isShuffled: nextShuffle, queue, currentIndex });
    },

    cycleRepeat: () => {
      const order: RepeatMode[] = ['off', 'all', 'one'];
      const next = order[(order.indexOf(get().repeat) + 1) % order.length];
      set({ repeat: next });
    },

    applyAudioSettings: (settings) => {
      const volume = clamp(settings.volume, 0, 1);
      set({ volume, muted: settings.muted });
      playbackEngine.setVolume(volume);
      playbackEngine.setMuted(settings.muted);
    },
  };
});

// Connect engine callbacks to the store after both exist.
playbackEngine.setHandlers({
  onTime: (positionMs, durationMs) => {
    const state = usePlayerStore.getState();
    const updates: Partial<PlayerState> = { currentTimeMs: Math.max(0, positionMs) };
    if (durationMs > 0 && Math.abs(durationMs - state.durationMs) > 350) {
      updates.durationMs = durationMs;
    } else if (durationMs > 0 && state.durationMs === 0) {
      updates.durationMs = durationMs;
    }
    usePlayerStore.setState(updates);
  },
  onPlaying: () => {
    const state = usePlayerStore.getState();
    usePlayerStore.setState({ isPlaying: true, isLoading: false, error: null });
    const track = state.queue[state.currentIndex];
    if (track && !state.playRecorded) {
      usePlayerStore.setState({ playRecorded: true });
      void api.recordPlay(track).catch(() => {
        // Play history is nice-to-have; never interrupt playback for it.
      });
    }
  },
  onPaused: () => {
    usePlayerStore.setState({ isPlaying: false, isLoading: false });
  },
  onLoading: () => {
    usePlayerStore.setState({ isLoading: true });
  },
  onEnded: () => {
    usePlayerStore.getState().next(true);
  },
  onError: (message) => {
    usePlayerStore.setState({ error: message, isPlaying: false, isLoading: false });
  },
});

export function currentTrackOf(state: PlayerState): Track | null {
  return state.queue[state.currentIndex] ?? null;
}
