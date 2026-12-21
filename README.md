# Square Desktop

A native Windows music player focused on synchronized lyrics. Square Desktop
combines a Spotify-style three-column dark interface with local file playback,
your own authorized Spotify library and YouTube Music search/browsing.

## Features

- **Lyrics first**: the highest-ranked public result is selected automatically
  (word-synced, then synced, then plain text; best match score first, with a
  public-search fallback and no source picker). Word-level and line-synced lyrics,
  auto-scroll, fullscreen lyrics, typography controls, translation (20 languages,
  optional auto-translate), manual lyrics search, LRC/TTML import, LRC export,
  timestamp editor and plain text fallback.
- **Local library**: add folders or individual files (MP3, FLAC, M4A/MP4, AAC,
  OGG, Opus, WAV, WebM). Reads tags, artwork, embedded lyrics and `.lrc` sidecar
  files. Builds albums, artists and searchable views.
- **Spotify**: connect with your own Client ID (Authorization Code + PKCE). Search
  and browse your library, import up to 50 recent liked songs, and play official
  30-second previews with an "Open in Spotify" action for full tracks.
- **YouTube Music**: search songs, albums, artists and playlists and play through
  the official embedded player. No stream extraction or proxies.
- **Player**: a beautiful, persistent mini-player dock with artwork, title,
  artist, play/pause, next, scrubbable progress, lyrics, queue and volume. Music
  keeps playing with the same queue, position and audio engine while you move
  between Home, Search, Library, Albums, Artists, Playlists, Lyrics and the
  expanded **Now Playing** screen (large artwork, shuffle, repeat, previous / play
  / next, scrubbable progress, lyrics pane and queue access). Unified queue for all
  providers, repeat off/all/one, queue editor and recently played history.
- **Liked songs and local playlists**: like songs from any provider and build
  local playlists mixing local, Spotify and YouTube Music tracks.
- **Search**: unified search across local files, Spotify and YouTube Music with
  provider badges, filters, per-provider errors and search history.
- **Desktop integration**: keyboard shortcuts, Windows media keys, persistent
  settings and a collapsible lyrics panel.
- **Design**: premium dark look with near-black and charcoal surfaces, frosted
  glass panels and mini-player dock, Figtree typography, high-quality artwork
  presentation with hover zoom, and smooth page and hover transitions.

## Requirements

- Windows 10/11 (x64) with Microsoft Edge WebView2
- For building: Node.js 24+, Rust stable (MSVC toolchain on Windows)

## Development

```bash
npm install
npm test          # frontend unit tests (Vitest)
npm run build     # TypeScript check + Vite production build
npm run tauri dev # run the desktop app (requires Rust + Tauri prerequisites)
```

For a production build with installer:

```bash
npm run tauri build
```

Artifacts:

- Portable executable: `src-tauri/target/release/square-desktop.exe`
- Installer: `src-tauri/target/release/bundle/nsis/Square Desktop_1.0.0_x64-setup.exe`

The GitHub Actions workflow `.github/workflows/build.yml` builds both on a Windows
runner and uploads them as the `square-desktop-windows-x64` artifact. See
[docs/BUILD.md](docs/BUILD.md) for details.

## Spotify setup

1. Create an app in the Spotify Developer Dashboard.
2. Add `http://127.0.0.1:8888/callback` as a Redirect URI.
3. Open **Settings → Connections** in Square Desktop, paste your Client ID and
   connect. Tokens are stored locally in the app database and are never exposed to
   the frontend.

Development-mode Spotify apps have limits (10 search results per type, playlist
items only for playlists you own or collaborate on, preview-only playback here).
See [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Data

Settings, library index, playlists, history and cached lyrics are stored in SQLite
at `%APPDATA%\com.squaredesktop.player\square-desktop.db`; cached cover art is in
the `artwork` folder beside it. Your audio files are never moved or modified.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Building and CI](docs/BUILD.md)
- [Known limitations](docs/LIMITATIONS.md)
- [Original Square source inspection](docs/SQUARE_SOURCE_INSPECTION.md)

## Credits

Lyrics and translation data are provided by AMLL TTML DB (api.amll.dev), lrc.red,
LRCLIB, Lyrics.ovh and MyMemory. Thanks to these projects and communities; respect
their terms and rate limits.
