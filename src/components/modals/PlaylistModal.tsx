import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/format';
import { useAppStore } from '../../store/useAppStore';
import { btnPrimary, btnSecondary, ErrorBanner, Field, inputClass, Modal } from '../ui';

export function PlaylistModal() {
  const modal = useAppStore((s) => s.playlistModal);
  const closePlaylistModal = useAppStore((s) => s.closePlaylistModal);
  const refreshLibrary = useAppStore((s) => s.refreshLibrary);
  const bumpCollectionVersion = useAppStore((s) => s.bumpCollectionVersion);
  const navigate = useAppStore((s) => s.navigate);
  const toast = useAppStore((s) => s.toast);

  const open = modal !== null;
  const editing = modal?.mode === 'edit' ? modal.playlist : null;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modal) return;
    setName(modal.mode === 'edit' ? modal.playlist.name : '');
    setDescription(modal.mode === 'edit' ? modal.playlist.description ?? '' : '');
    setError(null);
    setSaving(false);
  }, [modal]);

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!modal) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a playlist name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (modal.mode === 'create') {
        const created = await api.createPlaylist(trimmed, description.trim() || undefined);
        await refreshLibrary();
        toast(`Playlist "${created.name}" created.`, 'success');
        closePlaylistModal();
        navigate({ name: 'collection', kind: 'playlist', id: created.id });
      } else {
        const updated = await api.updatePlaylist(modal.playlist.id, trimmed, description.trim() || undefined);
        await refreshLibrary();
        bumpCollectionVersion();
        toast(`Playlist "${updated.name}" updated.`, 'success');
        closePlaylistModal();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={closePlaylistModal}
      title={editing ? 'Edit playlist details' : 'Create playlist'}
      widthClass="max-w-lg"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={closePlaylistModal} disabled={saving}>
            Cancel
          </button>
          <button type="submit" form="playlist-modal-form" className={btnPrimary} disabled={saving || !name.trim()}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Create playlist'}
          </button>
        </>
      }
    >
      <form id="playlist-modal-form" className="space-y-4" onSubmit={handleSubmit}>
        {error ? <ErrorBanner message={error} /> : null}
        <Field label="Name">
          <input
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="My playlist"
            maxLength={120}
            autoFocus
          />
        </Field>
        <Field label="Description (optional)">
          <textarea
            className={`${inputClass} min-h-[96px] resize-y`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What is this playlist about?"
            maxLength={600}
          />
        </Field>
        <p className="text-xs leading-relaxed text-spotify-muted">
          Local playlists can hold songs from your local library, Spotify and YouTube Music.
        </p>
      </form>
    </Modal>
  );
}
