import { ChevronLeft, ChevronRight, Keyboard, Settings } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { cn } from '../lib/format';
import { IconButton } from './ui';

export function TopBar() {
  const historyIndex = useAppStore((s) => s.historyIndex);
  const historyLength = useAppStore((s) => s.history.length);
  const back = useAppStore((s) => s.back);
  const forward = useAppStore((s) => s.forward);
  const navigate = useAppStore((s) => s.navigate);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setShortcutsOpen = useAppStore((s) => s.setShortcutsOpen);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);

  const spotifyConnected = Boolean(spotifyStatus?.connected);
  const localCount = providerStatus?.localTracks ?? 0;

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 bg-[#121212]/80 px-5 backdrop-blur">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label="Go back"
          title="Go back"
          disabled={historyIndex <= 0}
          onClick={back}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/80 disabled:cursor-not-allowed disabled:text-white/25 disabled:hover:bg-black/50"
        >
          <ChevronLeft size={20} />
        </button>
        <button
          type="button"
          aria-label="Go forward"
          title="Go forward"
          disabled={historyIndex >= historyLength - 1}
          onClick={forward}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/80 disabled:cursor-not-allowed disabled:text-white/25 disabled:hover:bg-black/50"
        >
          <ChevronRight size={20} />
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="mr-1 hidden items-center gap-1.5 xl:flex">
          <button
            type="button"
            onClick={() => navigate({ name: 'library' })}
            className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-black/40 px-3 py-1.5 text-[11px] font-semibold text-spotify-muted transition hover:border-white/20 hover:text-white"
            title="Open your local library"
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', localCount > 0 ? 'bg-spotify-green' : 'bg-white/25')} />
            Local · {localCount}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-black/40 px-3 py-1.5 text-[11px] font-semibold text-spotify-muted transition hover:border-white/20 hover:text-white"
            title={spotifyConnected ? `Connected as ${spotifyStatus?.profile?.displayName ?? 'Spotify user'}` : 'Connect Spotify in Settings'}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', spotifyConnected ? 'bg-spotify-green' : 'bg-white/25')} />
            {spotifyConnected ? 'Spotify connected' : 'Spotify not connected'}
          </button>
          <button
            type="button"
            onClick={() => navigate({ name: 'search' })}
            className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-black/40 px-3 py-1.5 text-[11px] font-semibold text-spotify-muted transition hover:border-white/20 hover:text-white"
            title="Search YouTube Music"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#ff3b5c]" />
            YouTube Music ready
          </button>
        </div>
        <IconButton label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>
          <Keyboard size={18} />
        </IconButton>
        <IconButton label="Settings" onClick={() => setSettingsOpen(true)} size="md" className="bg-black/40 hover:bg-black/70">
          <Settings size={19} />
        </IconButton>
      </div>
    </header>
  );
}
