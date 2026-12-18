import { create } from 'zustand';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import type { LyricsDoc, Track, TranslationCache } from '../lib/types';
import { useAppStore } from './useAppStore';

interface LyricsState {
  trackKey: string | null;
  doc: LyricsDoc | null;
  status: 'idle' | 'loading' | 'ok' | 'missing' | 'error';
  message: string | null;
  fromCache: boolean;
  translation: TranslationCache | null;
  translationLoading: boolean;
  translationError: string | null;
  modal: 'none' | 'search' | 'edit';
  fullscreen: boolean;
  requestSeq: number;

  loadForTrack: (track: Track, force?: boolean) => Promise<void>;
  retryLoad: (track: Track) => Promise<void>;
  saveOverride: (trackKey: string, doc: LyricsDoc, successMessage?: string) => Promise<LyricsDoc | null>;
  resetOverride: (track: Track) => Promise<void>;
  translate: (trackKey: string, doc: LyricsDoc, lang: string, force?: boolean) => Promise<void>;
  ensureTranslation: (track: Track, doc: LyricsDoc, lang: string, auto: boolean) => Promise<void>;
  clearTranslation: () => void;
  openModal: (modal: 'search' | 'edit') => void;
  closeModal: () => void;
  setFullscreen: (open: boolean) => void;
  resetAll: () => void;
}

export const useLyricsStore = create<LyricsState>()((set, get) => ({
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

  loadForTrack: async (track, force = false) => {
    const seq = ++get().requestSeq;
    const key = track.id;
    if (force) {
      set({
        trackKey: key,
        status: 'loading',
        message: null,
        translationError: null,
        translationLoading: false,
      });
    } else {
      set({
        trackKey: key,
        doc: null,
        status: 'loading',
        message: null,
        fromCache: false,
        translation: null,
        translationError: null,
        translationLoading: false,
      });
    }
    try {
      const result = await api.getLyrics(track, force);
      if (seq !== get().requestSeq) return;
      if (result.status === 'ok' && result.doc) {
        set({
          doc: result.doc,
          status: 'ok',
          message: result.message,
          fromCache: result.fromCache,
          translation: null,
          translationError: null,
          translationLoading: false,
        });
      } else if (result.status === 'missing') {
        set({
          doc: force ? get().doc : null,
          status: 'missing',
          message: result.message,
          fromCache: false,
          translation: null,
          translationError: null,
          translationLoading: false,
        });
      } else {
        set({
          doc: force ? get().doc : null,
          status: 'error',
          message: result.message,
          fromCache: false,
          translation: null,
          translationError: null,
          translationLoading: false,
        });
      }
    } catch (error) {
      if (seq !== get().requestSeq) return;
      set({
        status: 'error',
        message: errorMessage(error),
        doc: force ? get().doc : null,
        translation: null,
        translationError: null,
        translationLoading: false,
      });
    }
  },

  retryLoad: async (track) => {
    await get().loadForTrack(track, true);
  },

  saveOverride: async (trackKey, doc, successMessage = 'Lyrics saved.') => {
    try {
      const saved = await api.saveLyricsOverride(trackKey, doc);
      if (get().trackKey === trackKey) {
        set({
          doc: saved,
          status: 'ok',
          message: null,
          fromCache: false,
          translation: null,
          translationError: null,
          translationLoading: false,
        });
      }
      useAppStore.getState().toast(successMessage, 'success');
      return saved;
    } catch (error) {
      useAppStore.getState().toast(`Could not save lyrics: ${errorMessage(error)}`, 'error');
      return null;
    }
  },

  resetOverride: async (track) => {
    try {
      await api.resetLyricsOverride(track.id);
      useAppStore.getState().toast('Your override was removed. Fetching lyrics again…', 'info');
      await get().loadForTrack(track, true);
    } catch (error) {
      useAppStore.getState().toast(`Could not reset lyrics: ${errorMessage(error)}`, 'error');
    }
  },

  translate: async (trackKey, doc, lang, force = false) => {
    if (get().translationLoading) return;
    if (get().translation && get().translation?.lang !== lang) {
      set({ translation: null, translationError: null });
    }
    set({ translationLoading: true, translationError: null });
    try {
      const lines = doc.lines.map((line) => line.text);
      const result = await api.translateLyrics(trackKey, lines, lang, force);
      if (get().trackKey !== trackKey) return;
      set({
        translation: {
          lang: result.lang,
          lines: result.lines,
          partial: result.partial,
          warning: result.warning,
        },
        translationLoading: false,
        translationError: null,
      });
      // If the user changed the language while this request was in flight, fetch
      // the newly selected language instead of leaving the stale translation.
      const current = useAppStore.getState().settings;
      if (
        current.autoTranslate &&
        current.showTranslation &&
        current.translationLanguage !== lang &&
        get().trackKey === trackKey
      ) {
        void get().translate(trackKey, doc, current.translationLanguage, false);
      }
    } catch (error) {
      if (get().trackKey !== trackKey) return;
      set({ translationLoading: false, translationError: errorMessage(error) });
      const current = useAppStore.getState().settings;
      if (
        current.autoTranslate &&
        current.showTranslation &&
        current.translationLanguage !== lang &&
        get().trackKey === trackKey
      ) {
        void get().translate(trackKey, doc, current.translationLanguage, false);
      }
    }
  },

  ensureTranslation: async (track, doc, lang, auto) => {
    if (!auto) return;
    if (get().status !== 'ok' || get().trackKey !== track.id) return;
    if (!doc.synced && doc.lines.length === 0) return;
    if (doc.instrumental || doc.lines.every((line) => !line.text.trim())) return;
    if (get().translationLoading) return;
    const existing = get().translation;
    const error = get().translationError;
    if (existing && existing.lang === lang) return;
    if (error && existing === null) return; // Wait for an explicit Retry.
    await get().translate(track.id, doc, lang, false);
  },

  clearTranslation: () => set({ translation: null, translationError: null }),

  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: 'none' }),
  setFullscreen: (open) => set({ fullscreen: open }),

  resetAll: () =>
    set((state) => ({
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
      // Invalidate any in-flight lyrics request.
      requestSeq: state.requestSeq + 1,
    })),
}));
