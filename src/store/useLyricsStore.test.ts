import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LyricsDoc, Track } from '../lib/types';
import { useLyricsStore } from './useLyricsStore';

const apiMock = vi.hoisted(() => ({
  getLyrics: vi.fn(),
  saveSettings: vi.fn(),
}));

vi.mock('../lib/api', () => ({ api: apiMock }));

const track: Track = {
  id: 'track-1',
  provider: 'local',
  title: 'Hello',
  artist: 'Adele',
  album: '25',
  albumId: null,
  artistId: null,
  durationMs: 295_502,
  artworkUrl: null,
  artworkPath: null,
  localPath: null,
  spotifyId: null,
  youtubeId: null,
  previewUrl: null,
  externalUrl: null,
  explicit: false,
  year: null,
  trackNo: null,
  addedAt: null,
};

const doc: LyricsDoc = {
  lines: [
    {
      startMs: 0,
      endMs: 4000,
      text: 'Hello, it is me',
      words: [],
      translation: null,
      isBackground: false,
    },
  ],
  synced: true,
  wordSynced: false,
  instrumental: false,
  source: 'lrclib',
  sourceLabel: 'LRCLIB',
  sourceUrl: null,
  origin: 'provider',
  updatedAt: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  useLyricsStore.setState({
    trackKey: null,
    doc: null,
    status: 'idle',
    message: null,
    fromCache: false,
    translation: null,
    translationLoading: false,
    translationError: null,
    modal: 'none',
    fullscreen: false,
    requestSeq: 0,
  });
});

describe('automatic lyrics selection', () => {
  it('uses the top-ranked public result without asking which source to use', async () => {
    apiMock.getLyrics.mockResolvedValue({ doc, status: 'ok', message: null, fromCache: false });

    await useLyricsStore.getState().loadForTrack(track);

    expect(apiMock.getLyrics).toHaveBeenCalledTimes(1);
    expect(apiMock.getLyrics).toHaveBeenCalledWith(track, false);
    const state = useLyricsStore.getState();
    expect(state.status).toBe('ok');
    expect(state.doc?.sourceLabel).toBe('LRCLIB');
    expect(state.doc?.synced).toBe(true);
    // No source picker or search dialog is opened automatically.
    expect(state.modal).toBe('none');
    expect(state.trackKey).toBe(track.id);
  });

  it('keeps the missing fallback state and opens no dialog when nothing matches', async () => {
    apiMock.getLyrics.mockResolvedValue({
      doc: null,
      status: 'missing',
      message: 'No lyrics were found for this track.',
      fromCache: false,
    });

    await useLyricsStore.getState().loadForTrack(track);

    const state = useLyricsStore.getState();
    expect(state.status).toBe('missing');
    expect(state.doc).toBeNull();
    expect(state.message).toContain('No lyrics were found');
    expect(state.modal).toBe('none');
  });

  it('ignores a stale response when the track changed during the request', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    apiMock.getLyrics.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );
    apiMock.getLyrics.mockResolvedValueOnce({ doc, status: 'ok', message: null, fromCache: false });

    const first = useLyricsStore.getState().loadForTrack(track);
    await useLyricsStore.getState().loadForTrack({ ...track, id: 'track-2' });
    resolveFirst({ doc: null, status: 'missing', message: 'No lyrics', fromCache: false });
    await first;

    const state = useLyricsStore.getState();
    expect(state.trackKey).toBe('track-2');
    expect(state.status).toBe('ok');
    expect(state.doc?.sourceLabel).toBe('LRCLIB');
  });
});
