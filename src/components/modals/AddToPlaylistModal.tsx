import { useEffect, useState, type FormEvent } from 'react';
import { ListMusic, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { Artwork, btnPrimary, btnSecondary, ErrorBanner, inputClass, Modal, Spinner } from '../ui';

export function AddToPlaylistModal() {
  const track = useAppStore((s) => s.addToPlaylistTrack);
  const closeAddToPlaylist = useAppStore((s) => s.closeAddToPlaylist);
  const library = useAppStore((s) => s.library);
  const refreshLibrary = useAppStore((s) => s.refreshLibrary);
  const bumpCollectionVersion = useAppStore((s) => s.bumpCollectionVersion);
  const toast = useAppStore((s) => s.toast);

  const [error, setError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (track) {
      setError(null);
      setNewName('');
      setAddingId(null);
      setCreating(false);
    }
  }, [track]);

  const playlists = library?.playlists ?? [];

  const addExisting = async (playlistId: string, playlistName: string) => {
    if (!track) return;
    setAddingId(playlistId);
    setError(null);
    try {
      await api.addTrackToPlaylist(playlistId, track);
      await refreshLibrary();
      bumpCollectionVersion();
      toast(`Added to "${playlistName}".`, 'success');
      closeAddToPlaylist();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAddingId(null);
    }
  };

  const createAndAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!track) return;
    const name = newName.trim();
    if (!name) {
      setError('Enter a name for the new playlist.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await api.createPlaylist(name, undefined);
      await api.addTrackToPlaylist(created.id, track);
      await refreshLibrary();
      bumpCollectionVersion();
      toast(`Created "${created.name}" and added the song.`, 'success');
      closeAddToPlaylist();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const busy = creating || addingId !== null;

  return (
    <Modal
      open={Boolean(track)}
      onClose={closeAddToPlaylist}
      title="Add to playlist"
      subtitle={track ? `${track.title} — ${track.artist}` : undefined}
      widthClass="max-w-lg"
      footer={
        <button type="button" className={btnSecondary} onClick={closeAddToPlaylist} disabled={creating}>
          Close
        </button>
      }
    >
      {error ? <ErrorBanner className="mb-4" message={error} /> : null}
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-spotify-muted">Your playlists</div>
      {playlists.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-white/10 px-4 py-6 text-center">
          <ListMusic size={22} className="mb-2 text-spotify-muted" />
          <p className="text-sm text-spotify-muted">You have no playlists yet. Create one below.</p>
        </div>
      ) : (
        <div className="scroll-thin max-h-64 space-y-1 overflow-y-auto pr-1">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              disabled={busy}
              onClick={() => void addExisting(playlist.id, playlist.name)}
              className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Artwork item={{ ...playlist, title: playlist.name }} className="h-10 w-10" rounded="rounded-md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-white">{playlist.name}</div>
                <div className="truncate text-xs text-spotify-muted">
                  Playlist · {playlist.trackCount} {playlist.trackCount === 1 ? 'song' : 'songs'}
                </div>
              </div>
              {addingId === playlist.id ? <Spinner size={16} className="text-spotify-green" /> : <Plus size={17} className="text-spotify-muted" />}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={createAndAdd} className="mt-5 border-t border-white/[0.07] pt-4">
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-spotify-muted">New playlist</div>
        <div className="flex gap-2">
          <input
            className={inputClass}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="Playlist name"
            maxLength={120}
            disabled={creating}
          />
          <button type="submit" className={`${btnPrimary} shrink-0 px-4 py-2`} disabled={busy || !newName.trim()}>
            {creating ? <Spinner size={15} /> : <Plus size={15} />}
            {creating ? 'Creating…' : 'Create & add'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
