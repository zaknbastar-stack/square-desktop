# Square Desktop Architecture

## Goals

Square Desktop is a native Windows music player. Spotify Desktop is the visual and
interaction reference: near-black window, charcoal glass panels, green accent,
dense track rows, left navigation, a persistent mini-player dock and an expanded
Now Playing screen. Lyrics are a first-class feature, not a side panel added at
the end.

## Stack

| Layer | Technology |
| --- | --- |
| UI | React 19, TypeScript, Tailwind CSS 3, Vite 8 |
| Desktop shell | Tauri 2 (WebView2 on Windows) |
| Backend | Rust (Tauri commands, reqwest, tokio) |
| Persistence | SQLite through `rusqlite` (bundled SQLite) |
| Local metadata | `lofty` (tags, duration, embedded artwork and lyrics) |
| Packaging | NSIS per-user installer and portable executable |

## Process layout

```
+---------------------------------------------------------------+
| WebView2 (React + TypeScript)                                 |
|  App                                                          |
|   LeftSidebar | Main view (TopBar + page) | LyricsPanel       |
|   PlayerBar (persistent mini-player, always mounted)          |
|   NowPlaying (expanded player, above shell, below mini-player)|
|   FullscreenLyrics and modals (overlays)                      |
|  Stores: useAppStore, usePlayer, useLyricsStore (Zustand)     |
|  playbackEngine: HTMLAudioElement + hidden YouTube iframe     |
+--------------------------- IPC (invoke / events) -------------+
| Rust backend (Tauri commands in commands.rs)                  |
|  db.rs        -> SQLite schema and helpers                    |
|  library.rs   -> folder scanning, tags, albums, artists       |
|  lyrics.rs    -> lookup chain, cache, overrides, translation  |
|  lrc.rs       -> LRC parse/format, TTML parse, sanitize       |
|  providers/   -> spotify.rs, youtube.rs                       |
|  settings.rs  -> persistent preferences                        |
|  media_keys.rs-> Windows low-level media-key hook             |
+---------------------------------------------------------------+
| %APPDATA%\com.squaredesktop.player\square-desktop.db         |
| %APPDATA%\com.squaredesktop.player\artwork\  (cached covers)  |
+---------------------------------------------------------------+
```

## Playback model

A track has one provider and a stable ID:

- `local:<first 32 hex chars of sha256(lowercase path)>`
- `spotify:<track-id>`
- `youtube:<video-id>`

Collections use `local-album:*`, `local-artist:*`, `playlist:*` (local),
`spotify:{album|artist|playlist}:*` and `youtube:{album|artist|playlist}:{browseId}`.

The frontend player store owns queue order, shuffle, repeat and UI state. A single
`playbackEngine` owns the real media objects:

- Local files and Spotify previews use one `HTMLAudioElement`. Local files are
  served through the Tauri asset protocol; preview URLs are HTTPS audio returned
  by the Spotify Web API.
- YouTube Music tracks use the official embedded player in a hidden iframe on
  `youtube-nocookie.com`, controlled with the iframe `postMessage` API. No stream
  URLs are extracted, proxied or downloaded.
- A track without playable audio (for example a Spotify track with no preview)
  reports a clear player error and offers "Open in Spotify". It is never shown as
  playing.

The engine reports time, play/pause state, duration and errors to the player
store. Play history is recorded when playback actually starts. Windows media keys
are captured by a Rust low-level keyboard hook and emitted to the frontend as the
`media-key` event (`playpause`, `next`, `previous`, `stop`).

The engine lives outside the React page tree and `PlayerBar` is mounted once by
`App`, outside the page switch. Navigating between Home, Search, Library, Likes,
Recently Played, Playlists, Albums, Artists, collections, lyrics and the Now
Playing screen never unmounts the engine or the player store, so the same session,
queue, position and audio engine continue without interruption.

## SQLite schema

| Table | Purpose |
| --- | --- |
| `settings` | Key/value JSON preferences (non-secret) |
| `secret_settings` | Spotify access/refresh tokens (never sent to the frontend) |
| `folders` | Library folders and individual files added by the user |
| `tracks` | Scanned local audio files, tags, artwork and folder root |
| `liked_tracks` | Unified liked songs (local, Spotify, YouTube Music) |
| `playlists` / `playlist_tracks` | Local playlists and ordered track snapshots |
| `play_history` | Tracks played, newest first |
| `search_history` | Recent searches (max 20) |
| `lyrics_cache` | Positive lyrics results, keyed by track ID |
| `lyrics_overrides` | Edited, imported or manually chosen lyrics |
| `translations` | Complete line translations per track and language |

Every command opens a fresh SQLite connection through `AppState::db()`.

## Lyrics system

### Data

```ts
type LyricWord = { startMs: number; endMs: number; text: string }
type LyricLine = {
  startMs: number | null
  endMs: number | null
  text: string
  words: LyricWord[]
  translation?: string | null
  isBackground?: boolean
}
type LyricsDoc = {
  lines: LyricLine[]
  synced: boolean
  wordSynced: boolean
  instrumental: boolean
  source: string
  sourceLabel: string
  sourceUrl: string | null
  origin: "provider" | "imported" | "edited" | "local" | "embedded"
  updatedAt: number
}
```

### Lookup chain

1. User overrides (manual search match, import or edit) always win.
2. Local `.lrc` sidecar file beside a local audio file (always fresh).
3. Cached lyrics, including embedded lyrics tags saved during library scan.
4. Online providers, run in parallel:
   - **AMLL TTML DB** (`https://api.amll.dev`) by Spotify track ID, when the track
     has a Spotify ID. Word-level TTML.
   - **lrc.red**: search by title/artist via `/search.json`, fetch TTML for a
     matching ISRC via `/s/{ISRC}.ttml`. Word-level TTML.
   - **LRCLIB**: `/api/get` and `/api/search`, synced lyrics preferred over plain.
   - Results are scored on normalized title, primary-artist equality and duration
     (within 4 s bonus, 10 s maximum, threshold 130). Bracketed or dash qualifiers
     such as "(Remastered)" are ignored for title matching; tribute/covers by a
     different primary artist are rejected.
   - The highest-ranked result is selected automatically, without asking the user
     for a source: lyric quality first (word-synced > synchronized/instrumental >
     plain), then the match score, then provider order (AMLL, lrc.red, LRCLIB).
     AMLL's Spotify-ID lookup and LRCLIB's exact endpoint carry the top score.
5. **Public search fallback**: when no provider returned a strictly validated
   result, the same public catalogs are searched automatically and the best-scoring
   synced candidate is used. Users are never asked to choose a lyrics source.
6. **Lyrics.ovh** plain text is tried only when no validated or ranked candidate
   exists. If nothing suitable is available, the missing state offers manual
   search, file import and retry.

Only positive results are cached. Misses are not cached, so retries and manual
searches stay useful. A missing result shows an explanatory state, never generated
lyrics.

### Features

- Line-synced highlighting with automatic smooth scrolling; clicking a timed line
  seeks to it. Manual scrolling pauses auto-scroll and shows a "Jump to current
  line" button.
- Word-level karaoke fill where word timings exist.
- Full-screen lyrics with blurred cover backdrop, large type and transport.
- Typography controls: font size, line spacing, alignment, font family and
  translation size (persisted).
- Translation via MyMemory (`langpair=Autodetect|<lang>`) with HTML entity
  decoding, 20 target languages, 80-line / 480-character limits, and SQLite cache
  per track and language. Partial results are not cached. Optional auto-translate.
- Automatic selection of the highest-ranked public result, with a public-search
  fallback and no source picker.
- Manual lyrics search (lrc.red, AMLL TTML DB and LRCLIB), LRC/TTML import, LRC export (enhanced LRC with
  word tags when available), plain-text fallback, instrumental state.
- Timestamp editor: edit text and times, set a timestamp from current playback,
  add/delete rows, shift all timestamps, sort, validation, save as an override
  while preserving word timings of unchanged lines.

## Providers

### Local files

- Folders or individual files are added through the native Windows dialog.
- Supported extensions: mp3, flac, m4a, mp4, aac, ogg, opus, wav, webm.
- `walkdir` scans folders; `lofty` reads tags, duration, artwork and embedded
  lyrics. Covers are cached in the app data folder.
- Missing tags fall back to the file name and "Unknown Artist".
- Rescans skip unchanged files (mtime, ID, folder and artwork existence), update
  changed files and remove tracks only when the file is gone or no longer a
  supported audio file. A missing root that was previously indexed is removed
  from the library with a warning.

### Spotify

- Bring your own Client ID from the Spotify Developer Dashboard and register
  `http://127.0.0.1:8888/callback` as a redirect URI.
- Authorization Code with PKCE (no client secret, no cookie or session access).
  The browser is opened with `rundll32 url.dll,FileProtocolHandler`; a loopback
  listener on `127.0.0.1:8888` receives the callback and validates `state`.
- Scopes: `user-read-private user-read-email user-library-read
  user-library-modify playlist-read-private playlist-read-collaborative
  playlist-modify-public playlist-modify-private user-follow-read
  user-follow-modify user-read-recently-played`.
- Uses the post-February-2026 Web API for development-mode apps: search limit 10
  per type, playlist items from `GET /playlists/{id}/items` (only for owned or
  collaborative playlists), and save/remove via `PUT/DELETE /me/library` with
  `spotify:track:{id}` URIs. Saved tracks/albums, followed artists and recently
  played use `GET /me/tracks`, `/me/albums`, `/me/following`, `/me/player/recently-played`.
- Token refreshes are serialized in the backend so parallel requests cannot race
  on rotated refresh tokens.
- Playback uses official 30-second preview URLs when Spotify returns them, labelled
  as previews, with "Open in Spotify" for full playback.
- Spotify failures (not connected, expired session, 403/429 limits) appear as
  readable messages without hiding local or YouTube Music results.

### YouTube Music

- Search and browsing use the public YouTube Music web client (`WEB_REMIX`,
  `youtubei/v1/search` and `youtubei/v1/browse`); renderers are decoded
  recursively into the unified Track/Album/Artist/Playlist models.
- Playback uses the official embedded player in a hidden iframe. Ads, regional
  blocks and embedding restrictions are controlled by YouTube and shown as player
  errors. No sign-in, stream extraction or proxies.

## Frontend structure

```
src/
  lib/          api wrappers, playback engine, artwork, shortcuts, format helpers
  store/        useAppStore (navigation, library, search, modals), usePlayer,
                useLyricsStore
  components/   ui, TopBar, LeftSidebar, PlayerBar (mini-player), NowPlaying,
                TrackList, Cards
    lyrics/     LyricsPanel, FullscreenLyrics, LyricsContent, LyricsView,
                LyricsStylePopover, TranslationControls, search/edit modals
    modals/     SettingsModal, PlaylistModal, AddToPlaylistModal, QueueModal,
                ShortcutsModal, ConfirmDialog, ToastViewport
  pages/        HomePage, SearchPage, LibraryPage, LikedPage, RecentPage,
                PlaylistsPage, AlbumsPage, ArtistsPage, CollectionPage
```

Navigation history (back/forward) lives in `useAppStore`. `App.tsx` initializes
state, applies audio settings, loads lyrics for the current track, triggers
auto-translation, handles keyboard shortcuts (Space, Shift+Arrow, Arrow seek, M, S,
R, L, F, `/`, Ctrl+K, Ctrl+, `?`, Esc) and listens for `media-key` events. The
right lyrics panel is persistent and collapsible; fullscreen lyrics is an overlay;
modals layer above it.

The persistent mini-player (`PlayerBar.tsx`) shows artwork, title, artist,
play/pause, previous/next, a scrubbable progress bar and quick access to lyrics,
queue, volume and the expanded player. It sits in the `app-shell` layout below the
page area and stays mounted across every navigation. The expanded player
(`NowPlaying.tsx`, opened from the mini-player artwork or expand button, or closed
with Esc) covers the shell above the dock and provides large artwork, shuffle,
repeat, previous/play/next, a scrubbable progress bar, volume, an in-screen lyrics
pane and the queue dialog. The dock remains visible below it, and both screens use
the same player, lyrics and app stores as the rest of the app.

The visual system is defined in `styles.css` (`app-shell`, `glass-panel`,
`mini-dock`, `glass-chip`, `page-enter`) with Tailwind tokens in
`tailwind.config.js`: near-black and charcoal surfaces, subtle frosted glass,
Figtree typography, artwork zoom on hover and short page transitions.

## Error handling

- Commands return `Result<T, String>` with readable messages.
- The UI shows toasts for failed actions, inline error banners with Retry for failed
  loads, and loading skeletons.
- A provider failure never hides other providers' results.
- Lists and panels use empty states with next actions; there is no demo data.

## Security

- Spotify tokens live in `secret_settings` in local SQLite and are never returned
  to the frontend. The frontend never receives the refresh token.
- The OAuth listener binds only to `127.0.0.1`, validates `state`, and accepts the
  callback once; the flow times out after 180 seconds.
- External links open through the Tauri opener plugin; the CSP restricts scripts to
  the app bundle, frames to YouTube, and network/media sources to HTTPS plus the
  local asset protocol. A relaxed `devCsp` allows Vite HMR only in development.
- No shell commands run from frontend input.

## Build and packaging

`npm run tauri build` produces:

- `src-tauri/target/release/square-desktop.exe` - portable executable that embeds
  the frontend.
- `src-tauri/target/release/bundle/nsis/Square Desktop_1.0.0_x64-setup.exe` -
  per-user NSIS installer.

The workflow in `.github/workflows/build.yml` runs the tests and build on a Windows
runner and uploads both files as `square-desktop-windows-x64`. Microsoft Edge
WebView2 is required at runtime (included with Windows 11 and installed by the
NSIS installer when missing).

## Credits

Lyrics and metadata come from their respective communities: AMLL TTML DB
(api.amll.dev), lrc.red (word-level TTML), LRCLIB, Lyrics.ovh and MyMemory
translation. Please respect each provider's terms and rate limits.
