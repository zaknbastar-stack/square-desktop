import { convertFileSrc } from '@tauri-apps/api/core';
import type { Track } from './types';

/**
 * Playback engine.
 *
 * - Local files and Spotify 30-second previews share one HTMLAudioElement.
 * - YouTube Music tracks play in a hidden, official youtube-nocookie.com
 *   iframe that is controlled with postMessage. No stream URLs are extracted.
 */

export interface EngineHandlers {
  onTime: (positionMs: number, durationMs: number) => void;
  onPlaying: () => void;
  onPaused: () => void;
  onLoading: () => void;
  onEnded: () => void;
  onError: (message: string) => void;
}

const YT_ORIGIN = 'https://www.youtube-nocookie.com';

function friendlyAudioError(track: Track | null, code: number | null): string {
  if (track?.provider === 'spotify') {
    return 'This Spotify preview could not be played. Open the track in Spotify instead.';
  }
  if (code === 4 || code === 3) {
    return 'This file could not be played. It may have moved, or its format is not supported by Windows.';
  }
  return 'Playback failed for this track.';
}

function youtubeError(code: number | null): string {
  switch (code) {
    case 2:
      return 'YouTube rejected this video id.';
    case 5:
      return 'YouTube could not play this track in the embedded player.';
    case 100:
      return 'This track is no longer available on YouTube Music.';
    case 101:
    case 150:
      return 'The owner of this track does not allow playback in embedded players. Open it on YouTube Music instead.';
    default:
      return 'YouTube Music playback failed. Open the track on YouTube Music instead.';
  }
}

export class PlaybackEngine {
  private audio: HTMLAudioElement;
  private handlers: EngineHandlers | null = null;
  private mode: 'none' | 'audio' | 'youtube' = 'none';
  private track: Track | null = null;
  private seq = 0;
  private errorReported = false;
  private ytFrame: HTMLIFrameElement | null = null;
  private ytWrapper: HTMLDivElement | null = null;
  private ytStateTimer: number | null = null;
  private ytReadyTimeout: number | null = null;
  private ytPlaying = false;
  private ytTimeMs = 0;
  private ytDurationMs = 0;

  private volume = 0.8;
  private muted = false;
  /** True while the engine is intentionally playing. */
  playing = false;
  currentTrackId: string | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.attachAudioEvents();
    window.addEventListener('message', this.handleWindowMessage);
  }

  setHandlers(handlers: EngineHandlers) {
    this.handlers = handlers;
  }

  private attachAudioEvents() {
    this.audio.addEventListener('loadedmetadata', () => {
      if (this.mode !== 'audio') return;
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : (this.track?.durationMs ?? 0);
      this.handlers?.onTime(this.audio.currentTime * 1000, duration);
    });
    this.audio.addEventListener('durationchange', () => {
      if (this.mode !== 'audio') return;
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : (this.track?.durationMs ?? 0);
      if (duration > 0) {
        this.handlers?.onTime(this.audio.currentTime * 1000, duration);
      }
    });
    this.audio.addEventListener('timeupdate', () => {
      if (this.mode !== 'audio') return;
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : (this.track?.durationMs ?? 0);
      this.handlers?.onTime(this.audio.currentTime * 1000, duration);
    });
    this.audio.addEventListener('play', () => {
      if (this.mode !== 'audio') return;
      this.playing = true;
      this.errorReported = false;
      this.handlers?.onPlaying();
    });
    this.audio.addEventListener('playing', () => {
      if (this.mode !== 'audio') return;
      this.playing = true;
      this.handlers?.onPlaying();
    });
    this.audio.addEventListener('pause', () => {
      if (this.mode !== 'audio') return;
      this.playing = false;
      if (!this.audio.ended) {
        this.handlers?.onPaused();
      }
    });
    this.audio.addEventListener('waiting', () => {
      if (this.mode !== 'audio') return;
      this.handlers?.onLoading();
    });
    this.audio.addEventListener('ended', () => {
      if (this.mode !== 'audio') return;
      this.playing = false;
      this.handlers?.onEnded();
    });
    this.audio.addEventListener('error', () => {
      if (this.mode !== 'audio' || !this.track) return;
      this.playing = false;
      const code = this.audio.error?.code ?? null;
      this.reportError(friendlyAudioError(this.track, code));
    });
  }

  private reportError(message: string) {
    if (this.errorReported) return;
    this.errorReported = true;
    this.playing = false;
    this.handlers?.onError(message);
  }

  private clearYouTube() {
    if (this.ytStateTimer != null) {
      window.clearInterval(this.ytStateTimer);
      this.ytStateTimer = null;
    }
    if (this.ytReadyTimeout != null) {
      window.clearTimeout(this.ytReadyTimeout);
      this.ytReadyTimeout = null;
    }
    if (this.ytWrapper) {
      this.ytWrapper.remove();
      this.ytWrapper = null;
    }
    this.ytFrame = null;
    this.ytPlaying = false;
  }

  private stopCurrent() {
    this.audio.pause();
    if (this.audio.src) {
      this.audio.removeAttribute('src');
      try {
        this.audio.load();
      } catch {
        // Ignore: some engines throw when load() is called without a source.
      }
    }
    this.clearYouTube();
    this.mode = 'none';
    this.playing = false;
    this.errorReported = false;
  }

  load(track: Track) {
    this.seq += 1;
    const seq = this.seq;
    this.stopCurrent();
    this.track = track;
    this.currentTrackId = track.id;
    this.errorReported = false;
    this.playing = false;
    this.handlers?.onLoading();

    if (track.provider === 'local') {
      if (!track.localPath) {
        this.reportError('This local track has no file path. Scan your library again.');
        return;
      }
      let src: string;
      try {
        src = convertFileSrc(track.localPath);
      } catch {
        this.reportError('Could not resolve the local file path.');
        return;
      }
      this.loadAudio(src, seq);
      return;
    }

    if (track.provider === 'spotify') {
      if (track.previewUrl) {
        this.loadAudio(track.previewUrl, seq);
      } else {
        this.reportError(
          'Spotify did not provide a 30-second preview for this track, so it cannot play inside Square Desktop. Use "Open in Spotify" to listen to the full song.'
        );
      }
      return;
    }

    if (track.provider === 'youtube') {
      if (!track.youtubeId) {
        this.reportError('This YouTube Music track is missing its video id.');
        return;
      }
      this.loadYouTube(track, track.youtubeId, seq);
      return;
    }

    this.reportError('This track type cannot be played.');
  }

  private loadAudio(src: string, seq: number) {
    this.mode = 'audio';
    this.audio.volume = this.volume;
    this.audio.muted = this.muted;
    this.errorReported = false;
    this.audio.src = src;
    try {
      this.audio.load();
    } catch {
      // Some engines throw on load(); play() below reports the real failure.
    }
    const promise = this.audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch((error: DOMException | Error) => {
        if (seq !== this.seq || this.errorReported) return;
        const name = (error as DOMException).name;
        if (name === 'AbortError') return;
        if (name === 'NotAllowedError') {
          // Autoplay was blocked (for example during automatic next). The user
          // can press Play; do not show it as a fatal error.
          this.playing = false;
          this.handlers?.onPaused();
          return;
        }
        if (name === 'NotSupportedError') {
          this.reportError(
            this.track?.provider === 'spotify'
              ? 'This Spotify preview format is not supported by the system.'
              : "This audio format is not supported by the system's media engine."
          );
          return;
        }
        this.reportError(friendlyAudioError(this.track, this.audio.error?.code ?? null));
      });
    }
  }

  private postYouTube(payload: Record<string, unknown>) {
    try {
      this.ytFrame?.contentWindow?.postMessage(JSON.stringify(payload), '*');
    } catch {
      // The iframe may already be gone.
    }
  }

  private sendYouTubeSetup() {
    this.postYouTube({ event: 'listening', id: 'square-desktop', channel: 'widget' });
    this.postYouTube({ event: 'command', func: 'addEventListener', args: ['onStateChange'], id: 'square-desktop', channel: 'widget' });
    this.postYouTube({ event: 'command', func: 'addEventListener', args: ['onError'], id: 'square-desktop', channel: 'widget' });
    this.postYouTube({ event: 'command', func: 'setVolume', args: [Math.round(this.volume * 100)] });
    this.postYouTube({ event: 'command', func: this.muted ? 'mute' : 'unMute', args: [] });
  }

  private loadYouTube(track: Track, videoId: string, seq: number) {
    this.mode = 'youtube';
    this.ytTimeMs = 0;
    this.ytDurationMs = track.durationMs || 0;
    this.ytPlaying = false;
    const origin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '';
    const params = new URLSearchParams({
      autoplay: '1',
      enablejsapi: '1',
      controls: '0',
      disablekb: '1',
      fs: '0',
      iv_load_policy: '3',
      modestbranding: '1',
      playsinline: '1',
      rel: '0',
    });
    if (origin.startsWith('http')) params.set('origin', origin);
    const src = `${YT_ORIGIN}/embed/${encodeURIComponent(videoId)}?${params.toString()}`;

    const wrapper = document.createElement('div');
    wrapper.id = 'square-yt-player';
    wrapper.setAttribute('aria-hidden', 'true');
    wrapper.style.cssText =
      'position:fixed;left:-10000px;top:0;width:320px;height:180px;overflow:hidden;pointer-events:none;opacity:0.01;';
    const iframe = document.createElement('iframe');
    iframe.width = '320';
    iframe.height = '180';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.title = 'YouTube Music player';
    iframe.tabIndex = -1;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.addEventListener('load', () => {
      if (seq !== this.seq) return;
      this.sendYouTubeSetup();
      this.postYouTube({ event: 'command', func: 'playVideo', args: [] });
    });
    iframe.src = src;
    wrapper.appendChild(iframe);
    document.body.appendChild(wrapper);
    this.ytWrapper = wrapper;
    this.ytFrame = iframe;

    // Some WebView2 builds fire load before our listener sees it, and the
    // widget needs a few moments before it accepts commands. Repeat the
    // handshake gently for a short while.
    this.ytStateTimer = window.setInterval(() => {
      if (seq !== this.seq || !this.ytFrame) return;
      this.sendYouTubeSetup();
      if (!this.ytPlaying) {
        this.postYouTube({ event: 'command', func: 'playVideo', args: [] });
      }
    }, 900);
    window.setTimeout(() => {
      if (this.ytStateTimer != null) {
        window.clearInterval(this.ytStateTimer);
        this.ytStateTimer = null;
      }
    }, 8000);

    this.ytReadyTimeout = window.setTimeout(() => {
      if (seq !== this.seq || this.ytPlaying) return;
      if (!this.errorReported) {
        this.reportError(
          'YouTube Music playback did not start. Check your internet connection, or open the track on YouTube Music.'
        );
      }
    }, 16000);
  }

  private handleYouTubeState(state: number) {
    if (state === 1) {
      const wasPlaying = this.ytPlaying;
      this.ytPlaying = true;
      this.playing = true;
      this.errorReported = false;
      if (this.ytReadyTimeout != null) {
        window.clearTimeout(this.ytReadyTimeout);
        this.ytReadyTimeout = null;
      }
      if (this.ytStateTimer != null) {
        window.clearInterval(this.ytStateTimer);
        this.ytStateTimer = null;
      }
      this.postYouTube({ event: 'command', func: 'setVolume', args: [Math.round(this.volume * 100)] });
      this.postYouTube({ event: 'command', func: this.muted ? 'mute' : 'unMute', args: [] });
      if (!wasPlaying) this.handlers?.onPlaying();
    } else if (state === 2) {
      this.ytPlaying = false;
      this.playing = false;
      this.handlers?.onPaused();
    } else if (state === 0) {
      this.ytPlaying = false;
      this.playing = false;
      this.handlers?.onEnded();
    } else if (state === 3) {
      this.handlers?.onLoading();
    } else if (state === 5) {
      this.handlers?.onLoading();
    }
  }

  private handleWindowMessage = (event: MessageEvent) => {
    if (!this.ytFrame || event.source !== this.ytFrame.contentWindow) return;
    if (typeof event.origin === 'string' && !event.origin.includes('youtube')) return;
    let data: unknown = event.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (!data || typeof data !== 'object') return;
    const message = data as Record<string, unknown>;
    const name = String(message.event ?? '');
    const info = message.info;

    if (name === 'onReady') {
      this.sendYouTubeSetup();
      this.postYouTube({ event: 'command', func: 'playVideo', args: [] });
      return;
    }
    if (name === 'onError') {
      const code = typeof info === 'number' ? info : null;
      this.reportError(youtubeError(code));
      return;
    }
    if (name === 'onStateChange') {
      const state = typeof info === 'number' ? info : typeof info === 'object' && info ? Number((info as Record<string, unknown>).playerState) : NaN;
      if (Number.isFinite(state)) this.handleYouTubeState(state);
      return;
    }
    if (name === 'infoDelivery' && info && typeof info === 'object') {
      const payload = info as Record<string, unknown>;
      if (typeof payload.playerState === 'number') {
        this.handleYouTubeState(payload.playerState);
      }
      if (typeof payload.currentTime === 'number' && Number.isFinite(payload.currentTime)) {
        this.ytTimeMs = Math.max(0, payload.currentTime * 1000);
      }
      if (typeof payload.duration === 'number' && Number.isFinite(payload.duration) && payload.duration > 0) {
        this.ytDurationMs = payload.duration * 1000;
      }
      const duration = this.ytDurationMs || this.track?.durationMs || 0;
      this.handlers?.onTime(this.ytTimeMs, duration);
    }
  };

  play() {
    if (this.mode === 'audio') {
      this.errorReported = false;
      const promise = this.audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch((error: DOMException | Error) => {
          if ((error as DOMException).name === 'NotAllowedError') {
            this.handlers?.onError('The system blocked playback. Press Play again to start the track.');
          } else if ((error as DOMException).name !== 'AbortError') {
            this.reportError(friendlyAudioError(this.track, this.audio.error?.code ?? null));
          }
        });
      }
    } else if (this.mode === 'youtube') {
      this.postYouTube({ event: 'command', func: 'playVideo', args: [] });
    }
  }

  pause() {
    if (this.mode === 'audio') {
      this.audio.pause();
    } else if (this.mode === 'youtube') {
      this.ytPlaying = false;
      this.postYouTube({ event: 'command', func: 'pauseVideo', args: [] });
    }
  }

  toggle() {
    if (this.mode === 'none') return;
    if (this.mode === 'audio') {
      if (this.audio.paused) this.play();
      else this.pause();
    } else if (this.ytPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  seek(positionMs: number) {
    const target = Math.max(0, positionMs);
    if (this.mode === 'audio') {
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : (this.track?.durationMs ?? 0);
      const clamped = duration > 0 ? Math.min(target, duration) : target;
      try {
        this.audio.currentTime = clamped / 1000;
      } catch {
        // Metadata may not be ready yet; ignore this seek.
        return;
      }
      this.handlers?.onTime(clamped, duration);
    } else if (this.mode === 'youtube') {
      this.ytTimeMs = target;
      const duration = this.ytDurationMs || this.track?.durationMs || 0;
      this.postYouTube({ event: 'command', func: 'seekTo', args: [target / 1000, true] });
      this.handlers?.onTime(target, duration);
    }
  }

  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.mode === 'audio') {
      this.audio.volume = this.volume;
    } else if (this.mode === 'youtube') {
      this.postYouTube({ event: 'command', func: 'setVolume', args: [Math.round(this.volume * 100)] });
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.mode === 'audio') {
      this.audio.muted = muted;
    } else if (this.mode === 'youtube') {
      this.postYouTube({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] });
    }
  }

  stop() {
    this.seq += 1;
    this.stopCurrent();
    this.track = null;
    this.currentTrackId = null;
  }
}

export const playbackEngine = new PlaybackEngine();
