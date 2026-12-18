export type Provider = 'local' | 'spotify' | 'youtube' | string;

export interface Track {
  id: string;
  provider: Provider;
  title: string;
  artist: string;
  album: string;
  albumId: string | null;
  artistId: string | null;
  durationMs: number;
  artworkUrl: string | null;
  artworkPath: string | null;
  localPath: string | null;
  spotifyId: string | null;
  youtubeId: string | null;
  previewUrl: string | null;
  externalUrl: string | null;
  explicit: boolean;
  year: string | null;
  trackNo: number | null;
  addedAt: number | null;
}

export interface Album {
  id: string;
  provider: Provider;
  title: string;
  artist: string;
  artistId: string | null;
  artworkUrl: string | null;
  artworkPath: string | null;
  year: string | null;
  trackCount: number;
  externalUrl: string | null;
  addedAt: number | null;
}

export interface Artist {
  id: string;
  provider: Provider;
  name: string;
  subtitle: string | null;
  artworkUrl: string | null;
  artworkPath: string | null;
  externalUrl: string | null;
}

export interface Playlist {
  id: string;
  provider: Provider;
  name: string;
  description: string | null;
  owner: string | null;
  trackCount: number;
  artworkUrl: string | null;
  artworkPath: string | null;
  externalUrl: string | null;
  updatedAt: number | null;
}

export interface CollectionDetail {
  id: string;
  kind: 'album' | 'artist' | 'playlist' | string;
  provider: Provider;
  title: string;
  subtitle: string | null;
  description: string | null;
  artworkUrl: string | null;
  artworkPath: string | null;
  tracks: Track[];
  albums: Album[];
  externalUrl: string | null;
  notice: string | null;
  editable: boolean;
}

export interface SearchError {
  provider: Provider;
  message: string;
}

export interface SearchResults {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  errors: SearchError[];
}

export interface HistoryEntry {
  id: number;
  track: Track;
  playedAt: number;
}

export interface SearchHistoryEntry {
  query: string;
  searchedAt: number;
}

export interface LikedToggleResult {
  liked: boolean;
  warning: string | null;
}

export interface SpotifyProfile {
  id: string;
  displayName: string;
  imageUrl: string | null;
}

export interface SpotifyLibrary {
  playlists: Playlist[];
  albums: Album[];
  artists: Artist[];
  recentlyPlayed: Track[];
  warnings: string[];
}

export interface SpotifyStatus {
  connected: boolean;
  profile: SpotifyProfile | null;
  error: string | null;
}

export interface ProviderStatus {
  spotify: SpotifyStatus;
  youtube: string;
  localTracks: number;
}

export interface LibraryOverview {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  folders: string[];
  likedCount: number;
  historyCount: number;
}

export interface ScanResult {
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  total: number;
  errors: string[];
}

export interface LyricWord {
  startMs: number;
  endMs: number;
  text: string;
}

export interface LyricLine {
  startMs: number | null;
  endMs: number | null;
  text: string;
  words: LyricWord[];
  translation: string | null;
  isBackground: boolean;
}

export interface LyricsDoc {
  lines: LyricLine[];
  synced: boolean;
  wordSynced: boolean;
  instrumental: boolean;
  source: string;
  sourceLabel: string;
  sourceUrl: string | null;
  origin: string;
  updatedAt: number;
}

export interface LyricsFetchResult {
  doc: LyricsDoc | null;
  status: 'ok' | 'missing' | 'error' | string;
  message: string | null;
  fromCache: boolean;
}

export interface LyricsCandidate {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  synced: boolean;
  source: string;
}

export interface TranslationResult {
  lang: string;
  lines: string[];
  partial: boolean;
  warning: string | null;
}

export interface AppSettings {
  spotifyClientId: string;
  translationLanguage: string;
  autoTranslate: boolean;
  showTranslation: boolean;
  lyricsFontSize: number;
  lyricsLineSpacing: number;
  lyricsTranslationSize: number;
  lyricsAlign: 'left' | 'center' | string;
  lyricsFontFamily: 'sans' | 'serif' | string;
  lyricsAutoScroll: boolean;
  lyricsAutoFetch: boolean;
  wordHighlight: boolean;
  volume: number;
  muted: boolean;
  rightPanelOpen: boolean;
}

export type TranslationCache = {
  lang: string;
  lines: string[];
  partial: boolean;
  warning: string | null;
};
