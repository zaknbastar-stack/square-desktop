import { open, save } from '@tauri-apps/plugin-dialog';
import { api } from '../../lib/api';
import { baseName, errorMessage } from '../../lib/format';
import type { Track } from '../../lib/types';
import { useAppStore } from '../../store/useAppStore';
import { useLyricsStore } from '../../store/useLyricsStore';

/** Shared lyrics actions used by the persistent panel, fullscreen view and modals. */
export function useLyricsActions(track: Track | null) {
  const doc = useLyricsStore((s) => s.doc);
  const openModal = useLyricsStore((s) => s.openModal);
  const retryLoad = useLyricsStore((s) => s.retryLoad);
  const resetOverride = useLyricsStore((s) => s.resetOverride);
  const saveOverride = useLyricsStore((s) => s.saveOverride);
  const toast = useAppStore((s) => s.toast);
  const askConfirm = useAppStore((s) => s.askConfirm);

  const importFile = async () => {
    if (!track) {
      toast('Play a song first, then import lyrics for it.', 'info');
      return;
    }
    try {
      const selected = await open({
        multiple: false,
        title: 'Import lyrics file',
        filters: [{ name: 'Lyrics files', extensions: ['lrc', 'ttml', 'xml', 'txt'] }],
      });
      if (typeof selected !== 'string') return;
      const parsed = await api.importLyricsFile(selected);
      await saveOverride(track.id, { ...parsed, origin: 'imported' }, `Lyrics imported from ${baseName(selected)}.`);
    } catch (error) {
      toast(`Could not import lyrics: ${errorMessage(error)}`, 'error');
    }
  };

  const exportFile = async () => {
    if (!track || !doc) return;
    try {
      const safeName = `${track.artist} - ${track.title}`
        .replace(/[\\/:*?"<>|]+/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120) || 'lyrics';
      const path = await save({
        title: 'Export lyrics as LRC',
        defaultPath: `${safeName}.lrc`,
        filters: [{ name: 'LRC lyrics', extensions: ['lrc'] }],
      });
      if (typeof path !== 'string' || !path) return;
      const written = await api.exportLyricsFile(path, doc);
      toast(`Lyrics exported to ${written}`, 'success');
    } catch (error) {
      toast(`Could not export lyrics: ${errorMessage(error)}`, 'error');
    }
  };

  const reset = async () => {
    if (!track) return;
    const ok = await askConfirm({
      title: 'Reset to automatic lyrics?',
      message: 'Your edits, imported file or manual match for this song will be removed, and Square Desktop will search the lyrics sources again.',
      confirmLabel: 'Reset lyrics',
      danger: true,
    });
    if (ok) await resetOverride(track);
  };

  const refresh = () => {
    if (track) void retryLoad(track);
  };

  return {
    importFile,
    exportFile,
    reset,
    refresh,
    search: () => openModal('search'),
    edit: () => openModal('edit'),
  };
}
