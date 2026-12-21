import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { AlertCircle, FolderPlus, Loader2 } from 'lucide-react';
import { useAppStore, type View } from './store/useAppStore';
import { usePlayerStore } from './store/usePlayer';
import { useLyricsStore } from './store/useLyricsStore';
import { LeftSidebar } from './components/LeftSidebar';
import { TopBar } from './components/TopBar';
import { PlayerBar } from './components/PlayerBar';
import { NowPlaying } from './components/NowPlaying';
import { LyricsPanel } from './components/lyrics/LyricsPanel';
import { FullscreenLyrics } from './components/lyrics/FullscreenLyrics';
import { LyricsSearchModal } from './components/lyrics/LyricsSearchModal';
import { LyricsEditorModal } from './components/lyrics/LyricsEditorModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { PlaylistModal } from './components/modals/PlaylistModal';
import { AddToPlaylistModal } from './components/modals/AddToPlaylistModal';
import { QueueModal } from './components/modals/QueueModal';
import { ConfirmDialog, ShortcutsModal, ToastViewport } from './components/modals/Overlays';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { LibraryPage } from './pages/LibraryPage';
import { LikedPage } from './pages/LikedPage';
import { RecentPage } from './pages/RecentPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { AlbumsPage } from './pages/AlbumsPage';
import { ArtistsPage } from './pages/ArtistsPage';
import { CollectionPage } from './pages/CollectionPage';
import { btnPrimary } from './components/ui';

function renderPage(view: View) {
  switch (view.name) {
    case 'home':
      return <HomePage />;
    case 'search':
      return <SearchPage />;
    case 'library':
      return <LibraryPage />;
    case 'liked':
      return <LikedPage />;
    case 'recent':
      return <RecentPage />;
    case 'playlists':
      return <PlaylistsPage />;
    case 'albums':
      return <AlbumsPage />;
    case 'artists':
      return <ArtistsPage />;
    case 'collection':
      return <CollectionPage key={`${view.kind}:${view.id}`} kind={view.kind} id={view.id} />;
    default:
      return <HomePage />;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color'].includes(type);
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

function focusSearch() {
  const app = useAppStore.getState();
  if (app.history[app.historyIndex]?.name !== 'search') {
    app.navigate({ name: 'search' });
  }
  window.setTimeout(() => {
    const input = document.getElementById('search-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.select();
    }
  }, 60);
}

export default function App() {
  const initialized = useAppStore((s) => s.initialized);
  const initError = useAppStore((s) => s.initError);
  const init = useAppStore((s) => s.init);
  const retryInit = useAppStore((s) => s.retryInit);
  const settings = useAppStore((s) => s.settings);
  const view = useAppStore((s) => s.history[s.historyIndex] ?? ({ name: 'home' } as View));
  const historyIndex = useAppStore((s) => s.historyIndex);
  const nowPlayingOpen = useAppStore((s) => s.nowPlayingOpen);

  const currentTrackId = usePlayerStore((s) => s.queue[s.currentIndex]?.id ?? null);
  const lyricsStatus = useLyricsStore((s) => s.status);
  const lyricsTrackKey = useLyricsStore((s) => s.trackKey);
  const lyricsDoc = useLyricsStore((s) => s.doc);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Load initial data once.
  useEffect(() => {
    void init();
  }, [init]);

  // Apply persisted volume and mute values to the playback engine.
  useEffect(() => {
    if (!initialized) return;
    usePlayerStore.getState().applyAudioSettings({ volume: settings.volume, muted: settings.muted });
  }, [initialized, settings.volume, settings.muted]);

  // Reset page scroll when navigation changes.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [historyIndex]);

  // Load lyrics for the current track (unless auto-fetch is disabled).
  useEffect(() => {
    const lyrics = useLyricsStore.getState();
    if (!currentTrackId) {
      if (lyrics.trackKey !== null || lyrics.status !== 'idle') lyrics.resetAll();
      return;
    }
    const player = usePlayerStore.getState();
    const track = player.queue[player.currentIndex];
    if (!track || track.id !== currentTrackId) return;

    const autoFetch = useAppStore.getState().settings.lyricsAutoFetch;
    if (!autoFetch) {
      // Invalidate any in-flight lyrics request before switching to the idle state.
      useLyricsStore.setState({
        requestSeq: lyrics.requestSeq + 1,
        trackKey: track.id,
        doc: null,
        status: 'idle',
        message: null,
        fromCache: false,
        translation: null,
        translationLoading: false,
        translationError: null,
      });
      return;
    }
    if (lyrics.trackKey === track.id && lyrics.status !== 'idle') return;
    void lyrics.loadForTrack(track);
  }, [currentTrackId, settings.lyricsAutoFetch]);

  // Automatic translation when enabled.
  useEffect(() => {
    if (!initialized || !settings.autoTranslate || !settings.showTranslation) return;
    if (!currentTrackId || lyricsTrackKey !== currentTrackId || lyricsStatus !== 'ok' || !lyricsDoc) return;
    const player = usePlayerStore.getState();
    const track = player.queue[player.currentIndex];
    if (!track || track.id !== currentTrackId) return;
    void useLyricsStore.getState().ensureTranslation(track, lyricsDoc, settings.translationLanguage, true);
  }, [
    initialized,
    settings.autoTranslate,
    settings.showTranslation,
    settings.translationLanguage,
    currentTrackId,
    lyricsTrackKey,
    lyricsStatus,
    lyricsDoc,
  ]);

  // Windows media keys (Play/Pause, Next, Previous, Stop) emitted by the Rust hook.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen<string>('media-key', (event) => {
      const player = usePlayerStore.getState();
      switch (event.payload) {
        case 'playpause':
          if (player.queue.length > 0) player.togglePlay();
          break;
        case 'next':
          player.next(false);
          break;
        case 'previous':
          player.previous();
          break;
        case 'stop':
          if (player.isPlaying) player.togglePlay();
          if (player.queue.length > 0) player.seek(0);
          break;
        default:
          break;
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        // Event bridge is only available inside the Tauri runtime.
      });
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  // Global keyboard shortcuts.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const key = event.key;
      const lower = key.toLowerCase();
      const ctrlOrMeta = event.ctrlKey || event.metaKey;
      const app = useAppStore.getState();
      const lyrics = useLyricsStore.getState();
      const player = usePlayerStore.getState();
      const modalOpen =
        app.settingsOpen ||
        app.queueModalOpen ||
        app.playlistModal !== null ||
        app.addToPlaylistTrack !== null ||
        app.shortcutsOpen ||
        app.confirmState !== null ||
        lyrics.modal !== 'none';

      // Navigation shortcuts that also work while typing outside dialogs.
      if (ctrlOrMeta && lower === 'k') {
        if (modalOpen) return;
        event.preventDefault();
        focusSearch();
        return;
      }
      if (ctrlOrMeta && key === ',') {
        event.preventDefault();
        if (!modalOpen) app.setSettingsOpen(true);
        return;
      }
      if (event.altKey) return;

      // Do not hijack keys while the user types in a field.
      if (isTypingTarget(event.target)) return;
      if (ctrlOrMeta) return;
      if (modalOpen) return;

      const hasTrack = player.queue.length > 0;
      const repeatable = key === 'ArrowRight' || key === 'ArrowLeft';
      if (event.repeat && !repeatable) return;

      switch (key) {
        case ' ':
          event.preventDefault();
          if (hasTrack) player.togglePlay();
          break;
        case 'ArrowRight':
          event.preventDefault();
          if (event.shiftKey) player.next(false);
          else if (hasTrack) player.seekBy(5000);
          break;
        case 'ArrowLeft':
          event.preventDefault();
          if (event.shiftKey) player.previous();
          else if (hasTrack) player.seekBy(-5000);
          break;
        case 'Escape':
          if (lyrics.fullscreen) {
            event.preventDefault();
            lyrics.setFullscreen(false);
          } else if (app.nowPlayingOpen) {
            event.preventDefault();
            app.closeNowPlaying();
          }
          break;
        case '?':
          event.preventDefault();
          app.setShortcutsOpen(true);
          break;
        case '/':
          event.preventDefault();
          focusSearch();
          break;
        default:
          break;
      }

      if (key === ' ' || key === '?' || key === '/') return;

      switch (lower) {
        case 'm':
          player.toggleMute();
          break;
        case 's':
          player.toggleShuffle();
          break;
        case 'r':
          player.cycleRepeat();
          break;
        case 'l':
          app.toggleRightPanel();
          break;
        case 'f':
          if (lyrics.fullscreen) {
            lyrics.setFullscreen(false);
          } else if (hasTrack) {
            lyrics.setFullscreen(true);
          } else {
            app.toast('Play a song first to open full-screen lyrics.', 'info');
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!initialized) {
    return (
      <div className="app-shell flex h-screen w-screen flex-col items-center justify-center px-6 text-white">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-spotify-green shadow-[0_0_40px_rgba(30,215,96,0.3)]">
          <span className="flex items-end gap-[3px]">
            <span className="h-2.5 w-[4px] rounded-sm bg-black" />
            <span className="h-5 w-[4px] rounded-sm bg-black" />
            <span className="h-4 w-[4px] rounded-sm bg-black" />
            <span className="h-6 w-[4px] rounded-sm bg-black" />
          </span>
        </div>
        {initError ? (
          <div className="w-full max-w-md rounded-2xl border border-red-400/20 bg-red-500/10 p-5 text-center">
            <AlertCircle size={22} className="mx-auto mb-2 text-red-300" />
            <h1 className="text-base font-bold">Square Desktop could not start</h1>
            <p className="mt-2 break-words text-sm leading-relaxed text-red-100/85">{initError}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button type="button" className={btnPrimary} onClick={() => void retryInit()}>
                Try again
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 text-sm text-spotify-muted">
            <Loader2 size={16} className="animate-spin" />
            Loading your library…
          </div>
        )}
        <div className="mt-6 flex items-center gap-2 text-[11px] text-spotify-subdued">
          <FolderPlus size={12} /> Local files · Spotify · YouTube Music · Synchronized lyrics
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell relative flex h-screen w-screen flex-col overflow-hidden text-white">
      <div className="relative z-10 flex min-h-0 flex-1 gap-2.5 p-2.5 pb-1.5">
        <LeftSidebar />
        <main className="glass-panel relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
          <TopBar />
          <div ref={scrollRef} className="page-scroll scroll-thin min-h-0 flex-1 overflow-y-auto">
            <div key={JSON.stringify(view)} className="page-enter min-h-full">
              {renderPage(view)}
            </div>
          </div>
        </main>
        {settings.rightPanelOpen ? <LyricsPanel /> : null}
      </div>

      {/* Persistent mini-player: stays mounted on every page */}
      <PlayerBar />

      {/* Expanded Now Playing screen: opens above the shell, below the mini-player */}
      {nowPlayingOpen ? <NowPlaying /> : null}

      {/* Overlays and dialogs */}
      <FullscreenLyrics />
      <LyricsSearchModal />
      <LyricsEditorModal />
      <SettingsModal />
      <PlaylistModal />
      <AddToPlaylistModal />
      <QueueModal />
      <ShortcutsModal />
      <ConfirmDialog />
      <ToastViewport />
    </div>
  );
}
