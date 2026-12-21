import { create } from 'zustand';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import type {
  AppSettings,
  HistoryEntry,
  LibraryOverview,
  Playlist,
  ProviderStatus,
  ScanResult,
  SearchHistoryEntry,
  SearchResults,
  SpotifyLibrary,
  SpotifyProfile,
  SpotifyStatus,
  Track,
} from '../lib/types';

export type View =
  | { name: 'home' }
  | { name: 'search'; query?: string }
  | { name: 'library' }
  | { name: 'liked' }
  | { name: 'playlists' }
  | { name: 'albums' }
  | { name: 'artists' }
  | { name: 'recent' }
  | { name: 'collection'; kind: 'album' | 'artist' | 'playlist'; id: string };

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmState extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

export type PlaylistModalState =
  | { mode: 'create' }
  | { mode: 'edit'; playlist: Playlist }
  | null;

export const DEFAULT_SETTINGS: AppSettings = {
  spotifyClientId: '',
  translationLanguage: 'en',
  autoTranslate: false,
  showTranslation: true,
  lyricsFontSize: 24,
  lyricsLineSpacing: 1.45,
  lyricsTranslationSize: 16,
  lyricsAlign: 'left',
  lyricsFontFamily: 'sans',
  lyricsAutoScroll: true,
  lyricsAutoFetch: true,
  wordHighlight: true,
  volume: 0.8,
  muted: false,
  rightPanelOpen: true,
};

interface AppState {
  initialized: boolean;
  initError: string | null;
  settings: AppSettings;

  library: LibraryOverview | null;
  libraryLoading: boolean;
  scanning: boolean;
  lastScan: ScanResult | null;

  likedTracks: Track[];
  likedIds: Record<string, true>;

  spotifyStatus: SpotifyStatus | null;
  spotifyConnecting: boolean;
  spotifyLibrary: SpotifyLibrary | null;
  spotifyLibraryLoading: boolean;
  spotifyLibraryError: string | null;
  providerStatus: ProviderStatus | null;

  playHistory: HistoryEntry[];
  searchHistory: SearchHistoryEntry[];

  searchQuery: string;
  searchResults: SearchResults | null;
  searchLoading: boolean;
  searchError: string | null;

  history: View[];
  historyIndex: number;
  collectionVersion: number;

  settingsOpen: boolean;
  queueModalOpen: boolean;
  nowPlayingOpen: boolean;
  playlistModal: PlaylistModalState;
  addToPlaylistTrack: Track | null;
  shortcutsOpen: boolean;

  toasts: Toast[];
  confirmState: ConfirmState | null;

  init: () => Promise<void>;
  retryInit: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => void;
  refreshLibrary: () => Promise<void>;
  refreshLiked: () => Promise<void>;
  refreshSpotifyStatus: () => Promise<SpotifyStatus | null>;
  refreshSpotifyLibrary: () => Promise<void>;
  refreshProviderStatus: () => Promise<void>;
  refreshPlayHistory: () => Promise<void>;
  refreshSearchHistory: () => Promise<void>;
  scanPaths: (paths: string[]) => Promise<ScanResult | null>;
  removeFolder: (path: string) => Promise<void>;
  toggleLike: (track: Track) => Promise<void>;
  syncSpotifyLiked: () => Promise<void>;
  connectSpotify: (clientId: string) => Promise<SpotifyProfile>;
  disconnectSpotify: () => Promise<void>;
  clearPlayHistory: () => Promise<void>;
  pushSearchHistory: (query: string) => Promise<void>;
  removeSearchHistory: (query: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;
  setSearchQuery: (query: string) => void;
  runSearch: (query: string) => Promise<void>;
  submitSearch: (query: string) => Promise<void>;

  navigate: (view: View) => void;
  back: () => void;
  forward: () => void;
  bumpCollectionVersion: () => void;

  setSettingsOpen: (open: boolean) => void;
  setQueueModalOpen: (open: boolean) => void;
  openNowPlaying: () => void;
  closeNowPlaying: () => void;
  toggleNowPlaying: () => void;
  setShortcutsOpen: (open: boolean) => void;
  openCreatePlaylist: () => void;
  openEditPlaylist: (playlist: Playlist) => void;
  closePlaylistModal: () => void;
  openAddToPlaylist: (track: Track) => void;
  closeAddToPlaylist: () => void;

  toast: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
  askConfirm: (options: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (value: boolean) => void;
  toggleRightPanel: () => void;
}

let settingsTimer: number | null = null;
let settingsSeq = 0;
let searchSeq = 0;
let toastCounter = 0;
let initPromise: Promise<void> | null = null;

function upsertLibraryPlaylist(library: LibraryOverview | null, playlist: Playlist): LibraryOverview | null {
  if (!library) return library;
  const exists = library.playlists.some((p) => p.id === playlist.id);
  const playlists = exists
    ? library.playlists.map((p) => (p.id === playlist.id ? playlist : p))
    : [playlist, ...library.playlists];
  return { ...library, playlists };
}

export const useAppStore = create<AppState>()((set, get) => ({
  initialized: false,
  initError: null,
  settings: DEFAULT_SETTINGS,

  library: null,
  libraryLoading: false,
  scanning: false,
  lastScan: null,

  likedTracks: [],
  likedIds: {},

  spotifyStatus: null,
  spotifyConnecting: false,
  spotifyLibrary: null,
  spotifyLibraryLoading: false,
  spotifyLibraryError: null,
  providerStatus: null,

  playHistory: [],
  searchHistory: [],

  searchQuery: '',
  searchResults: null,
  searchLoading: false,
  searchError: null,

  history: [{ name: 'home' }],
  historyIndex: 0,
  collectionVersion: 0,

  settingsOpen: false,
  queueModalOpen: false,
  nowPlayingOpen: false,
  playlistModal: null,
  addToPlaylistTrack: null,
  shortcutsOpen: false,

  toasts: [],
  confirmState: null,

  init: async () => {
    if (get().initialized) return;
    if (initPromise) return initPromise;
    set({ initError: null });
    initPromise = (async () => {
      try {
        const [settings, library, liked, searchHistory, playHistory, spotifyStatus] = await Promise.all([
          api.getSettings(),
          api.getLibraryOverview(),
          api.getLikedTracks(),
          api.getSearchHistory(),
          api.getPlayHistory(300),
          api.getSpotifyStatus().catch(() => ({ connected: false, profile: null, error: null }) as SpotifyStatus),
        ]);
        set({
          settings,
          library,
          likedTracks: liked,
          likedIds: Object.fromEntries(liked.map((t) => [t.id, true as const])),
          searchHistory,
          playHistory,
          spotifyStatus,
          initialized: true,
        });
        void get().refreshProviderStatus();
        if (spotifyStatus.connected) {
          void get().refreshSpotifyLibrary();
        }
      } catch (error) {
        set({ initError: errorMessage(error), initialized: false });
      } finally {
        initPromise = null;
      }
    })();
    return initPromise;
  },

  retryInit: async () => {
    set({ initialized: false, initError: null });
    await get().init();
  },

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch };
    const seq = ++settingsSeq;
    set({ settings: next });
    if (settingsTimer != null) window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(async () => {
      settingsTimer = null;
      try {
        const saved = await api.saveSettings(get().settings);
        if (seq === settingsSeq) {
          set({ settings: saved });
        }
      } catch (error) {
        get().toast(`Could not save settings: ${errorMessage(error)}`, 'error');
      }
    }, 300);
  },

  refreshLibrary: async () => {
    set({ libraryLoading: true });
    try {
      const library = await api.getLibraryOverview();
      set({ library });
    } catch (error) {
      get().toast(`Could not load your library: ${errorMessage(error)}`, 'error');
    } finally {
      set({ libraryLoading: false });
    }
  },

  refreshLiked: async () => {
    try {
      const liked = await api.getLikedTracks();
      set({ likedTracks: liked, likedIds: Object.fromEntries(liked.map((t) => [t.id, true as const])) });
    } catch (error) {
      get().toast(`Could not load liked songs: ${errorMessage(error)}`, 'error');
    }
  },

  refreshSpotifyStatus: async () => {
    try {
      const status = await api.getSpotifyStatus();
      set({ spotifyStatus: status });
      if (!status.connected) set({ spotifyLibrary: null });
      return status;
    } catch (error) {
      return { connected: false, profile: null, error: errorMessage(error) } as SpotifyStatus;
    }
  },

  refreshSpotifyLibrary: async () => {
    if (!get().spotifyStatus?.connected) {
      set({ spotifyLibrary: null, spotifyLibraryError: null });
      return;
    }
    set({ spotifyLibraryLoading: true, spotifyLibraryError: null });
    try {
      const library = await api.getSpotifyLibrary();
      set({ spotifyLibrary: library });
    } catch (error) {
      set({ spotifyLibraryError: errorMessage(error) });
    } finally {
      set({ spotifyLibraryLoading: false });
    }
  },

  refreshProviderStatus: async () => {
    try {
      const providerStatus = await api.getProviderStatus();
      set({ providerStatus, spotifyStatus: providerStatus.spotify });
    } catch {
      // Provider status is informational only.
    }
  },

  refreshPlayHistory: async () => {
    try {
      const playHistory = await api.getPlayHistory(300);
      set({ playHistory });
    } catch (error) {
      get().toast(`Could not load recently played: ${errorMessage(error)}`, 'error');
    }
  },

  refreshSearchHistory: async () => {
    try {
      const searchHistory = await api.getSearchHistory();
      set({ searchHistory });
    } catch {
      // Not critical.
    }
  },

  scanPaths: async (paths) => {
    if (paths.length === 0) return null;
    set({ scanning: true });
    try {
      const result = await api.scanLibrary(paths);
      set({ lastScan: result });
      await get().refreshLibrary();
      void get().refreshProviderStatus();
      const parts = [`${result.added} added`, `${result.updated} updated`, `${result.removed} removed`];
      if (result.skipped > 0) parts.push(`${result.skipped} unchanged`);
      const kind: ToastKind = result.errors.length > 0 ? 'warning' : 'success';
      get().toast(`Library scan finished: ${parts.join(', ')}.${result.errors.length ? ` ${result.errors.length} warning(s).` : ''}`, kind);
      return result;
    } catch (error) {
      get().toast(`Library scan failed: ${errorMessage(error)}`, 'error');
      return null;
    } finally {
      set({ scanning: false });
    }
  },

  removeFolder: async (path) => {
    try {
      const removed = await api.removeLibraryFolder(path);
      await get().refreshLibrary();
      void get().refreshProviderStatus();
      get().toast(`Removed the folder and ${removed} ${removed === 1 ? 'track' : 'tracks'} from your library.`, 'success');
    } catch (error) {
      get().toast(`Could not remove the folder: ${errorMessage(error)}`, 'error');
    }
  },

  toggleLike: async (track) => {
    const wasLiked = Boolean(get().likedIds[track.id]);
    const nextLiked = !wasLiked;
    const prevIds = { ...get().likedIds };
    const prevTracks = get().likedTracks;
    const likedIds = { ...prevIds };
    if (nextLiked) likedIds[track.id] = true;
    else delete likedIds[track.id];
    const likedTracks = nextLiked
      ? [track, ...prevTracks.filter((t) => t.id !== track.id)]
      : prevTracks.filter((t) => t.id !== track.id);
    set({ likedIds, likedTracks });
    try {
      const result = await api.toggleLiked(track, nextLiked);
      if (result.warning) get().toast(result.warning, 'warning');
    } catch (error) {
      set({ likedIds: prevIds, likedTracks: prevTracks });
      get().toast(`Could not update liked songs: ${errorMessage(error)}`, 'error');
    }
  },

  syncSpotifyLiked: async () => {
    try {
      const added = await api.syncSpotifyLiked();
      await get().refreshLiked();
      get().toast(
        added > 0
          ? `Imported ${added} liked ${added === 1 ? 'song' : 'songs'} from Spotify (up to 50 most recent).`
          : 'Your 50 most recent Spotify liked songs are already in your library.',
        'success'
      );
    } catch (error) {
      get().toast(`Could not sync Spotify liked songs: ${errorMessage(error)}`, 'error');
      throw error;
    }
  },

  connectSpotify: async (clientId) => {
    set({ spotifyConnecting: true });
    try {
      const profile = await api.connectSpotify(clientId.trim());
      const status: SpotifyStatus = { connected: true, profile, error: null };
      set({ spotifyStatus: status, spotifyConnecting: false });
      void get().refreshProviderStatus();
      void get().refreshSpotifyLibrary();
      get().toast(`Spotify connected as ${profile.displayName}.`, 'success');
      return profile;
    } catch (error) {
      set({ spotifyConnecting: false });
      void get().refreshSpotifyStatus();
      throw error;
    }
  },

  disconnectSpotify: async () => {
    try {
      await api.disconnectSpotify();
      set({
        spotifyStatus: { connected: false, profile: null, error: null },
        spotifyLibrary: null,
        spotifyLibraryError: null,
      });
      void get().refreshProviderStatus();
      get().toast('Spotify disconnected and stored tokens were removed.', 'success');
    } catch (error) {
      get().toast(`Could not disconnect Spotify: ${errorMessage(error)}`, 'error');
    }
  },

  clearPlayHistory: async () => {
    const ok = await get().askConfirm({
      title: 'Clear play history?',
      message: 'This removes every entry from Recently Played. Your playlists and liked songs are not changed.',
      confirmLabel: 'Clear history',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.clearPlayHistory();
      set({ playHistory: [] });
      void get().refreshLibrary();
      get().toast('Play history cleared.', 'success');
    } catch (error) {
      get().toast(`Could not clear history: ${errorMessage(error)}`, 'error');
    }
  },

  pushSearchHistory: async (query) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const existing = get().searchHistory.filter((h) => h.query !== trimmed);
    const next: SearchHistoryEntry[] = [{ query: trimmed, searchedAt: Date.now() }, ...existing].slice(0, 20);
    set({ searchHistory: next });
    try {
      await api.addSearchHistory(trimmed);
    } catch {
      // History persistence is not critical.
    }
  },

  removeSearchHistory: async (query) => {
    const prev = get().searchHistory;
    set({ searchHistory: prev.filter((h) => h.query !== query) });
    try {
      await api.removeSearchHistory(query);
    } catch {
      set({ searchHistory: prev });
    }
  },

  clearSearchHistory: async () => {
    const prev = get().searchHistory;
    set({ searchHistory: [] });
    try {
      await api.clearSearchHistory();
    } catch (error) {
      set({ searchHistory: prev });
      get().toast(`Could not clear search history: ${errorMessage(error)}`, 'error');
    }
  },

  setSearchQuery: (query) => set({ searchQuery: query }),

  runSearch: async (query) => {
    const trimmed = query.trim();
    const seq = ++searchSeq;
    if (!trimmed) {
      set({ searchResults: null, searchLoading: false, searchError: null });
      return;
    }
    set({ searchLoading: true, searchError: null });
    try {
      const results = await api.searchAll(trimmed);
      if (seq !== searchSeq) return;
      set({ searchResults: results, searchLoading: false });
    } catch (error) {
      if (seq !== searchSeq) return;
      set({ searchResults: null, searchLoading: false, searchError: errorMessage(error) });
    }
  },

  submitSearch: async (query) => {
    const trimmed = query.trim();
    set({ searchQuery: trimmed });
    if (!trimmed) {
      set({ searchResults: null, searchLoading: false, searchError: null });
      return;
    }
    void get().pushSearchHistory(trimmed);
    await get().runSearch(trimmed);
  },

  navigate: (view) => {
    const { history, historyIndex } = get();
    const current = history[historyIndex];
    if (JSON.stringify(current) === JSON.stringify(view)) return;
    const next = history.slice(0, historyIndex + 1);
    next.push(view);
    set({ history: next, historyIndex: next.length - 1, queueModalOpen: false });
  },

  back: () => {
    const { historyIndex } = get();
    if (historyIndex > 0) set({ historyIndex: historyIndex - 1 });
  },

  forward: () => {
    const { history, historyIndex } = get();
    if (historyIndex < history.length - 1) set({ historyIndex: historyIndex + 1 });
  },

  bumpCollectionVersion: () => set({ collectionVersion: get().collectionVersion + 1 }),

  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setQueueModalOpen: (open) => set({ queueModalOpen: open }),
  openNowPlaying: () => set({ nowPlayingOpen: true }),
  closeNowPlaying: () => set({ nowPlayingOpen: false }),
  toggleNowPlaying: () => set({ nowPlayingOpen: !get().nowPlayingOpen }),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  openCreatePlaylist: () => set({ playlistModal: { mode: 'create' } }),
  openEditPlaylist: (playlist) => set({ playlistModal: { mode: 'edit', playlist } }),
  closePlaylistModal: () => set({ playlistModal: null }),
  openAddToPlaylist: (track) => set({ addToPlaylistTrack: track }),
  closeAddToPlaylist: () => set({ addToPlaylistTrack: null }),

  toast: (message, kind = 'info') => {
    const id = ++toastCounter;
    set({ toasts: [...get().toasts.slice(-3), { id, message, kind }] });
    window.setTimeout(() => {
      get().dismissToast(id);
    }, kind === 'error' || kind === 'warning' ? 6500 : 4200);
  },

  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  askConfirm: (options) =>
    new Promise<boolean>((resolve) => {
      set({ confirmState: { ...options, resolve } });
    }),

  resolveConfirm: (value) => {
    const pending = get().confirmState;
    if (pending) pending.resolve(value);
    set({ confirmState: null });
  },

  toggleRightPanel: () => {
    const open = !get().settings.rightPanelOpen;
    get().updateSettings({ rightPanelOpen: open });
  },
}));

/** Used by playlist modals after mutations so the sidebar stays in sync. */
export function patchLibraryPlaylist(playlist: Playlist) {
  const library = useAppStore.getState().library;
  useAppStore.setState({ library: upsertLibraryPlaylist(library, playlist) });
}
