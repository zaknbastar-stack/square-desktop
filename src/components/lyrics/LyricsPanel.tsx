import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Ellipsis,
  Maximize2,
  MicVocal,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { originLabel } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { useLyricsStore } from '../../store/useLyricsStore';
import { usePlayerStore } from '../../store/usePlayer';
import { Artwork, IconButton, ProviderBadge, SyncBadge } from '../ui';
import { LyricsContent } from './LyricsContent';
import { LyricsStylePopover } from './LyricsStylePopover';
import { TranslationControls } from './TranslationControls';
import { useLyricsActions } from './useLyricsActions';

export function LyricsPanel() {
  const track = usePlayerStore((s) => s.queue[s.currentIndex] ?? null);
  const doc = useLyricsStore((s) => s.doc);
  const status = useLyricsStore((s) => s.status);
  const setFullscreen = useLyricsStore((s) => s.setFullscreen);
  const toggleRightPanel = useAppStore((s) => s.toggleRightPanel);

  const actions = useLyricsActions(track);
  const [menuOpen, setMenuOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    setStyleOpen(false);
  }, [track?.id]);

  const closeMenus = () => {
    setMenuOpen(false);
    setStyleOpen(false);
  };

  const hasLyrics = Boolean(doc && doc.lines.length > 0);
  const sourceInfo = doc ? `${doc.sourceLabel} · ${originLabel(doc.origin)}` : '';

  return (
    <aside className="glass-panel flex h-full w-[344px] shrink-0 flex-col overflow-hidden rounded-2xl">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 pb-1.5 pt-4">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-spotify-muted">
          <MicVocal size={14} />
          Lyrics
        </div>
        <div className="flex items-center gap-0.5">
          <IconButton label="Search lyrics manually" onClick={actions.search} disabled={!track}>
            <Search size={16} />
          </IconButton>
          <IconButton label="Edit lyrics and timestamps" onClick={actions.edit} disabled={!track || !doc}>
            <Pencil size={15} />
          </IconButton>
          <div className="relative">
            <IconButton label="More lyrics options" onClick={() => { setMenuOpen((v) => !v); setStyleOpen(false); }} disabled={!track}>
              <Ellipsis size={17} />
            </IconButton>
            {menuOpen ? (
              <>
                <div className="fixed inset-0 z-30" onClick={closeMenus} aria-hidden="true" />
                <div ref={menuRef} className="animate-scale-in absolute right-0 top-9 z-40 w-52 rounded-xl border border-white/[0.08] bg-[#171a1f]/95 p-1 shadow-popover backdrop-blur-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void actions.importFile();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-white/90 transition hover:bg-white/10"
                  >
                    <Upload size={14} /> Import .lrc or .ttml…
                  </button>
                  <button
                    type="button"
                    disabled={!hasLyrics}
                    onClick={() => {
                      setMenuOpen(false);
                      void actions.exportFile();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-white/90 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Download size={14} /> Export as .lrc
                  </button>
                  <div className="my-1 h-px bg-white/[0.07]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void actions.reset();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-amber-100/90 transition hover:bg-white/10"
                  >
                    <RotateCcw size={14} /> Reset to automatic lyrics
                  </button>
                </div>
              </>
            ) : null}
          </div>
          <IconButton label="Refresh lyrics" onClick={actions.refresh} disabled={!track || status === 'loading'}>
            <RefreshCw size={15} className={status === 'loading' ? 'animate-spin' : ''} />
          </IconButton>
          <IconButton label="Full screen lyrics" onClick={() => setFullscreen(true)} disabled={!track}>
            <Maximize2 size={15} />
          </IconButton>
          <IconButton label="Hide lyrics panel" onClick={toggleRightPanel}>
            <X size={17} />
          </IconButton>
        </div>
      </div>

      {/* Current track */}
      {track ? (
        <div className="flex items-center gap-3 px-4 pb-3 pt-2">
          <Artwork item={track} className="h-12 w-12" rounded="rounded-xl" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold leading-snug text-white" title={track.title}>
              {track.title}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-spotify-muted">
              <span className="truncate">{track.artist}</span>
              <ProviderBadge provider={track.provider} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Source and tools */}
      {track && doc ? (
        <div className="space-y-2 px-4 pb-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="max-w-[190px] truncate rounded-md border border-white/[0.06] bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-white/85"
              title={sourceInfo}
            >
              {doc.sourceLabel}
            </span>
            {doc.instrumental ? null : <SyncBadge synced={doc.synced} wordSynced={doc.wordSynced} />}
            <span className="truncate text-[10.5px] text-spotify-muted" title={sourceInfo}>
              {originLabel(doc.origin)}
            </span>
          </div>
          {!doc.instrumental ? (
            <div className="flex items-center gap-1.5">
              <TranslationControls className="min-w-0 flex-1" />
              <div className="relative shrink-0">
                <IconButton
                  label="Lyrics appearance"
                  active={styleOpen}
                  onClick={() => setStyleOpen((v) => !v)}
                >
                  <SlidersHorizontal size={15} />
                </IconButton>
                <LyricsStylePopover open={styleOpen} onClose={() => setStyleOpen(false)} />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-white/[0.05]">
        <LyricsContent variant="panel" />
      </div>
    </aside>
  );
}
