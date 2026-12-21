# Known Limitations

## Spotify

- Square Desktop uses **your own** Spotify Client ID in development mode; no
  credentials are embedded in the app.
- Search returns at most 10 items per type (tracks, albums, artists, playlists).
- Playlist items are only readable for playlists owned by the signed-in user or
  playlists where the user is a collaborator. Other playlists show a clear notice
  with an "Open in Spotify" action.
- Full-length Spotify playback is not provided. Tracks with `preview_url` play a
  30-second official preview; tracks without one show "Open in Spotify".
- Saving/removing liked tracks uses `PUT/DELETE /me/library`. Importing liked songs
  reads the 50 most recent saved tracks.
- Development-mode apps can hit 403/429 restrictions; these appear as readable
  messages.
- Spotify may change its Web API. Endpoints were verified against the February 2026
  API changes at development time.

## YouTube Music

- Uses the public `WEB_REMIX` InnerTube endpoints; these are not a stable public API
  and can change without notice.
- Playback uses the official embedded player. Ads, regional blocks, age gates and
  embedding restrictions are controlled by YouTube and reported as player errors.
- No YouTube account sign-in, library access or stream extraction.

## Lyrics and translation

- AMLL is matched by Spotify track ID only (tracks that have a Spotify ID).
- Automatic matching is intentionally strict (title, primary artist equality,
  duration within 10 seconds) to avoid wrong or cover lyrics. Validated results
  are ranked automatically: word-synced, then synced/instrumental, then plain text;
  ties use the match score and then provider order (AMLL, lrc.red, LRCLIB).
- When no provider validates a result, the app automatically searches the public
  catalogs and uses the best-scoring synced match. No source picker is shown. If
  nothing suitable is found, the missing state offers manual search, import and
  retry.
- lrc.red, LRCLIB, Lyrics.ovh, AMLL and MyMemory are third-party services with their
  own availability and rate limits. Timeouts and failures are shown as messages.
- Only positive lyrics results are cached. Manual search queries lrc.red, AMLL TTML
  DB and LRCLIB and lets the user pick any match.
- MyMemory translations are limited to 80 lines per track, 480 characters per line
  and public API rate limits; partial results are reported and not cached.
- Embedded line translations from providers are parsed but translation display in
  the app comes from the translation cache.
- LRC import/round-trip is centisecond-precision.

## Local library

- Supported formats: MP3, FLAC, M4A, MP4, AAC, OGG, Opus, WAV, WebM. Other formats
  (for example WMA or APE) are ignored.
- Network/UNC paths are supported, but if a network share is offline during a scan
  its files are treated as missing and removed from the local index (liked songs
  and playlist entries for them are removed too).
- Rescanning a missing root removes its tracks from the library.

## Platform and packaging

- Windows only (media keys use a low-level Windows hook; OAuth browser launch uses
  `rundll32 url.dll,FileProtocolHandler`).
- Builds are unsigned, so Windows SmartScreen may warn on first launch. Smart App
  Control on strict machines may block the executables until allowed by the user.
- No cloud sync. Settings and data stay on this computer.

## Verification status

- Frontend: `tsc --noEmit`, `vite build` and 29 Vitest tests pass locally. The
  tests cover the player queue and transport, the playback session staying
  untouched while navigating every view, the mini-player staying mounted on every
  page, the Now Playing screen (artwork, transport, scrubbing, shuffle, repeat,
  lyrics pane, queue, Escape) and automatic lyrics selection without a source
  picker.
- Rust: source is formatted (`cargo fmt --check` passes). Full compilation and
  `cargo test` (including the online-rank and public-candidate ranking tests) are
  run by the GitHub Actions Windows workflow. Local `cargo check` is not possible
  on the original machine because the GNU toolchain lacks `gcc.exe`/`dlltool.exe`.
- The desktop UI has not been manually reviewed in a running Tauri window in this
  environment; layout and visual polish should be checked on first run.
