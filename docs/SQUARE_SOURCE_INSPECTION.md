# Square Android Source Inspection

Date: 2026-12-17

This document records what was inspected in the existing Square Android project
before Square Desktop was written. The Android project was used as a reference
only. Square Desktop is a separate code base.

## Source and backup

| Item | Value |
| --- | --- |
| Inspected source | `drive-integration/work/Square-master/` (working copy of Square v2.13.4) |
| Pristine archive | `square-desktop/backup/Square-master-original.zip` |
| Archive SHA-256 | `cb2ec30db380595dd917df887d2dbc535fbbb87d507adfa1e891b35337aa98eb` |
| Package | `dev.lelonio.square` |
| Version | 2.13.4 (versionCode 86) |
| Licence | GPL-3.0-or-later |
| Platform | Android 8.0+ (minSdk 26, targetSdk 35, compileSdk 37) |
| Language / UI | Kotlin, Jetpack Compose, Media3 |
| Size | 348 Kotlin files under `app/src/main`, 20 unit test files under `app/src/test` |

The original archive was copied without changes. Its SHA-256 matches the
download recorded in `drive-integration/INTEGRATION_PLAN.md`.

## High-level architecture

```
Compose screens (ui/)
        |
        v
MainViewModel + repositories
        |
        v
MusicBackend  (backend/MusicBackend.kt)
   |                              |
   v                              v
SpotifyBackend                 YouTubeBackend
   |                              |
   +-- Spotify Web API (HTTPS)    +-- NewPipeExtractor
   +-- OAuth PKCE (auth/)         +-- vendored InnerTube (innertube/)
   +-- native core (JNI)          +-- signed-in streams
   |     libsquarecore.so             (YouTube account)
   v                              v
Media3 Player implementations (playback/, backend/spotify/, backend/youtube/)
        |
        v
PlaybackService (MediaLibraryService, MediaSession, notification, Android Auto)
```

### 1. Backend seam (`backend/`)

- `MusicBackend.kt` defines `BackendId { SPOTIFY, YOUTUBE_MUSIC }`, `BackendAuthState`,
  and the `MusicBackend` interface.
- The interface covers authentication state, search, home shelves, saved albums and
  artists, playlist details and edits, following, lyrics, and player creation.
- `SquareApplication.activeBackend` returns the selected backend from
  `PreferencesStore`. Screens depend on the interface, not on a provider.
- Methods a provider cannot support return an empty value or throw
  `UnsupportedOperationException`, so one UI stays usable on both providers.

### 2. Spotify provider (`backend/SpotifyBackend.kt`, `data/`, `auth/`, `native/`)

- Sign-in uses OAuth Authorization Code with PKCE in `auth/SpotifyOAuth.kt`.
- `auth/TokenStore.kt` serialises token refreshes so parallel requests cannot
  invalidate a rotated refresh token.
- Catalogue reads use the native Rust core through `nativecore/NativeBridge.kt`
  where an access point exists, and the Spotify Web API (`data/SpotifyApi.kt`,
  `data/Catalog.kt`) for search, library and playlist edits.
- Playback uses the Rust `librespot` core through `playback/LibrespotPlayer.kt`
  (Media3 `SimpleBasePlayer`) with an official Web Playback SDK fallback
  (`playback/websdk/`).
- The native core lives in `native/src/` (Rust, JNI). The Android build uses
  `cargo-ndk` and Bungee (`native-dsp/`) for audio processing.
- Lyrics are resolved by `backend/lyrics/LyricsLibrary.kt` from many sources
  (LRC files, AMLL, lrc.red, Apple/lossless, BetterLyrics, LyricsPlus, NetEase,
  Lyrica, KuGou, LRCLIB, Spotify, Lyrics.ovh). It ranks word-synced results above
  line-synced results and caches answers.

### 3. YouTube Music provider (`backend/youtube/`, `innertube/`)

- `YouTubeBackend.kt` implements `MusicBackend` with NewPipeExtractor for public
  catalogue and stream URLs, and the vendored `innertube/` module for signed-in
  library data.
- Playback uses Media3 ExoPlayer (`YouTubePlayerFactory.kt`, `SkipFadePlayer.kt`)
  with PlayerChallenges, SponsorBlock, stream resolution and video mode.
- The YouTube Music file set was left untouched by the earlier Android
  integration work and is only read as reference here.

### 4. Playback (`playback/`)

- `PlaybackService.kt` owns the active player and publishes a Media3
  `MediaSession`.
- `PlayQueue.kt`, `PlayNextPlayer.kt`, `SleepTimer.kt`, `AudioFocusController.kt`,
  `Equalizer.kt`, `AudioEffects.kt`, `BungeeAudioProcessor.kt` and
  `PlayerReverb.kt` handle queueing, audio focus, effects and playback control.
- `LyricLineTicker.kt` reads the current line a few times a second and sends it
  to the notification / car surface.

### 5. Lyrics model (`data/Catalog.kt`, `ui/player/`)

- `LyricLine` stores `startTimeMs`, optional `endTimeMs`, optional per-word
  timings, an optional translation, background vocal lines and a duet flag.
- `Lyrics` stores the lines, a `synced` flag, a source name and credit.
- `ui/player/LyricsView.kt` supports line highlighting, karaoke word fill,
  translation, a lyrics delay, an options sheet and full-screen lyrics.
- `ui/player/LyricsOptions.kt`, `TranslationToggle.kt`, `LyricCard.kt` and
  `ClassicLyricsView.kt` implement typography, translation, sharing and styling.
- `backend/lyrics/Ttml.kt` parses Apple-style TTML word timing, background
  vocals and embedded translations.
- `backend/lyrics/Translate.kt` translates lines on request.

### 6. Other modules

- `ui/`: Compose screens, glass components, player sheets and themes.
- `download/`: downloads and download extras (lyrics beside downloaded tracks).
- `auth/EngineCredentials.kt`, `WebApiAccount.kt`, `LoginKeepAlive.kt`: account setup.
- `widget/`: home-screen widgets.
- `update/`: APK updater.
- `diagnostics/`: bug report helpers.

## Design decisions carried into Square Desktop

The desktop app keeps the good ideas from Square and does not copy Android code:

1. One `Provider` seam (in the Rust backend) for search and collection browsing.
2. Separate provider modules: local library, Spotify, YouTube Music.
3. A multi-source lyrics chain with word-level timestamps preferred over
   line-level timestamps, and plain lyrics as the last resort.
4. On-demand translation, cached per track and language.
5. Legitimate OAuth PKCE with the user's own Spotify Client ID. No cookie
   extraction, account leasing, hard-coded client credentials or stream proxies.
6. YouTube Music search and browsing use the public web client endpoints, and
   playback uses YouTube's official embedded player. No stream extraction.
7. Spotify audio in the desktop app is limited to the official preview URLs
   returned by the Web API. Full tracks open in Spotify. This is an honest limit
   of a desktop WebView app and is shown in the UI.

## Android modules intentionally not ported

- Jetpack Compose UI, Android services, Media3 sessions, Android Auto and widgets.
- The Rust/JNI librespot core and the Bungee DSP library (Android native builds).
- Square's private access-point catalogue calls.
- The Spotify Premium requirements of Square's mobile player.
- Any code from `SpotifyPremium.apk` (see `drive-integration/INTEGRATION_PLAN.md`).
