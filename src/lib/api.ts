import { invoke } from '@tauri-apps/api/core';
import type {
  AppSettings,
  CollectionDetail,
  HistoryEntry,
  LibraryOverview,
  LikedToggleResult,
  LyricsCandidate,
  LyricsDoc,
  LyricsFetchResult,
  Playlist,
  ProviderStatus,
  ScanResult,
  SearchHistoryEntry,
  SearchResults,
  SpotifyLibrary,
  SpotifyProfile,
  SpotifyStatus,
  Track,
  TranslationResult,
} from './types';

export const api = {
  // Settings
  getSettings: () => invoke<AppSettings>('get_settings'),
  saveSettings: (settings: AppSettings) => invoke<AppSettings>('save_settings', { settings }),

  // Library
  scanLibrary: (paths: string[]) => invoke<ScanResult>('scan_library', { paths }),
  getLibraryOverview: () => invoke<LibraryOverview>('get_library_overview'),
  removeLibraryFolder: (path: string) => invoke<number>('remove_library_folder', { path }),
  getFolders: () => invoke<string[]>('get_folders'),

  // History
  recordPlay: (track: Track) => invoke<void>('record_play', { track }),
  getPlayHistory: (limit?: number) => invoke<HistoryEntry[]>('get_play_history', { limit: limit ?? null }),
  clearPlayHistory: () => invoke<void>('clear_play_history'),
  getSearchHistory: () => invoke<SearchHistoryEntry[]>('get_search_history'),
  addSearchHistory: (query: string) => invoke<void>('add_search_history', { query }),
  removeSearchHistory: (query: string) => invoke<void>('remove_search_history', { query }),
  clearSearchHistory: () => invoke<void>('clear_search_history'),

  // Likes
  getLikedTracks: () => invoke<Track[]>('get_liked_tracks'),
  toggleLiked: (track: Track, liked: boolean) => invoke<LikedToggleResult>('toggle_liked', { track, liked }),
  syncSpotifyLiked: () => invoke<number>('sync_spotify_liked'),

  // Playlists
  getPlaylists: () => invoke<Playlist[]>('get_playlists'),
  createPlaylist: (name: string, description?: string) =>
    invoke<Playlist>('create_playlist', { name, description: description ?? null }),
  updatePlaylist: (id: string, name: string, description?: string) =>
    invoke<Playlist>('update_playlist', { id, name, description: description ?? null }),
  deletePlaylist: (id: string) => invoke<void>('delete_playlist', { id }),
  addTrackToPlaylist: (playlistId: string, track: Track) =>
    invoke<CollectionDetail>('add_track_to_playlist', { playlistId, track }),
  removeTrackFromPlaylist: (playlistId: string, trackId: string) =>
    invoke<CollectionDetail>('remove_track_from_playlist', { playlistId, trackId }),
  reorderPlaylistTracks: (playlistId: string, trackIds: string[]) =>
    invoke<void>('reorder_playlist_tracks', { playlistId, trackIds }),

  // Collections / search
  getCollection: (kind: string, id: string) => invoke<CollectionDetail>('get_collection', { kind, id }),
  searchAll: (query: string) => invoke<SearchResults>('search_all', { query }),
  searchYoutube: (query: string) => invoke<SearchResults>('search_youtube', { query }),

  // Spotify
  getSpotifyStatus: () => invoke<SpotifyStatus>('get_spotify_status'),
  connectSpotify: (clientId: string) => invoke<SpotifyProfile>('connect_spotify', { clientId }),
  disconnectSpotify: () => invoke<void>('disconnect_spotify'),
  getSpotifyRedirectUri: () => invoke<string>('get_spotify_redirect_uri'),
  searchSpotify: (query: string) => invoke<SearchResults>('search_spotify', { query }),
  getSpotifyLibrary: () => invoke<SpotifyLibrary>('get_spotify_library'),
  getProviderStatus: () => invoke<ProviderStatus>('get_provider_status'),

  // Lyrics
  getLyrics: (track: Track, force: boolean) => invoke<LyricsFetchResult>('get_lyrics', { track, force }),
  searchLyricsManual: (track: Track, query?: string) =>
    invoke<LyricsCandidate[]>('search_lyrics_manual', { track, query: query ?? null }),
  getLyricsCandidate: (candidateId: string) => invoke<LyricsDoc>('get_lyrics_candidate', { candidateId }),
  saveLyricsOverride: (trackKey: string, doc: LyricsDoc) =>
    invoke<LyricsDoc>('save_lyrics_override', { trackKey, doc }),
  resetLyricsOverride: (trackKey: string) => invoke<void>('reset_lyrics_override', { trackKey }),
  importLyricsFile: (path: string) => invoke<LyricsDoc>('import_lyrics_file', { path }),
  exportLyricsFile: (path: string, doc: LyricsDoc) => invoke<string>('export_lyrics_file', { path, doc }),
  translateLyrics: (trackKey: string, lines: string[], lang: string, force: boolean) =>
    invoke<TranslationResult>('translate_lyrics', { trackKey, lines, lang, force }),
};
