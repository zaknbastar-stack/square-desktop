import { api } from './api';
import { errorMessage } from './format';
import { useAppStore } from '../store/useAppStore';
import { usePlayerStore } from '../store/usePlayer';

/** Loads a collection and starts playback from its first track. */
export async function playCollection(
  kind: 'album' | 'artist' | 'playlist',
  id: string,
  shuffle = false
): Promise<void> {
  try {
    const detail = await api.getCollection(kind, id);
    if (detail.tracks.length === 0) {
      const message = detail.notice ?? `No playable songs were found in this ${kind}.`;
      useAppStore.getState().toast(message, 'info');
      return;
    }
    if (shuffle) {
      usePlayerStore.getState().playShuffled(detail.tracks, 0);
    } else {
      usePlayerStore.getState().playContext(detail.tracks, 0);
    }
  } catch (error) {
    useAppStore.getState().toast(`Could not start playback: ${errorMessage(error)}`, 'error');
  }
}
