import type { EqualizerState, SynthRecipe, Track } from '../types/music';
import {
  addNativePluginListener,
  getAudioPipelineStatusNative,
  isNativeAndroidApp,
  nativeAudioPause,
  nativeAudioPlay,
  nativeAudioResume,
  nativeAudioSeek,
  nativeAudioSetVolume,
  nativeAudioStop,
  setNativeEqualizer,
  setNativePlaybackOptions,
  type NativeAudioPipelineInfo,
} from './nativeBridge';

const EQ_BAND_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

/** Log-spaced points where the WebAudio EQ curve is sampled for the native (DynamicsProcessing) EQ. */
const NATIVE_EQ_POINTS: number[] = Array.from({ length: 24 }, (_, i) =>
  Math.round(25 * Math.pow(16000 / 25, i / 23))
);

/**
 * Magnitude response (dB) of the exact WebAudio EQ chain (same filter types, Q and gains), so
 * lossless tracks played by the native engine sound the same as the WebView path.
 */
function computeEqCurveDb(state: EqualizerState): number[] {
  const freqs = new Float32Array(NATIVE_EQ_POINTS);
  const total = new Float64Array(freqs.length);
  try {
    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    const ctx = new OfflineCtx(1, 1, 48000);
    const mag = new Float32Array(freqs.length);
    const phase = new Float32Array(freqs.length);
    const addFilter = (type: BiquadFilterType, freq: number, gainDb: number, q?: number) => {
      if (Math.abs(gainDb) < 0.01) return;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.gain.value = gainDb;
      if (q !== undefined) filter.Q.value = q;
      filter.getFrequencyResponse(freqs, mag, phase);
      for (let i = 0; i < freqs.length; i++) total[i] += 20 * Math.log10(Math.max(1e-6, mag[i]));
    };
    EQ_BAND_FREQUENCIES.forEach((freq, idx) => {
      const type: BiquadFilterType =
        idx === 0 ? 'lowshelf' : idx === EQ_BAND_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      addFilter(type, freq, state.bands[idx] ?? 0, 1.15);
    });
    addFilter('lowshelf', 85, (state.bassBoost / 100) * 10);
    addFilter('highshelf', 10000, (state.trebleBoost / 100) * 8);
  } catch {
    // Without OfflineAudioContext the curve stays flat
  }
  return Array.from(total, (v) => Math.round(v * 100) / 100);
}

export const DEFAULT_EQUALIZER_STATE: EqualizerState = {
  enabled: false,
  presetId: 'flat',
  bands: [0, 0, 0, 0, 0],
  bassBoost: 0,
  trebleBoost: 0,
  preampDb: 0,
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

type EngineEvent = 'timeupdate' | 'ended' | 'playstate' | 'trackadvanced' | 'pipeline';
type EngineListener = () => void;

interface AudioDeck {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  track: Track | null;
  loadToken: number;
}

export interface SeamlessTransitionInfo {
  outgoing: Track | null;
  incoming: Track;
  type: 'gapless' | 'crossfade';
}

class SounderAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private preampNode: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private bassBoostFilter: BiquadFilterNode | null = null;
  private trebleBoostFilter: BiquadFilterNode | null = null;
  private eqState: EqualizerState = { ...DEFAULT_EQUALIZER_STATE };
  private analyser: AnalyserNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayWet: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Dual-deck HTMLAudioElement support for Gapless Playback & Crossfade
  private decks: [AudioDeck, AudioDeck] | null = null;
  private activeDeckIndex: 0 | 1 = 0;
  private stallWatchdogTimer: number | null = null;
  private crossfadeCleanupTimer: number | null = null;
  private transitionInProgress = false;
  private pendingPreloadTrack: Track | null = null;
  private lastAdvancedTransition: SeamlessTransitionInfo | null = null;
  private htmlLoadToken = 0;

  // Configurable Gapless, Crossfade & Hi-Res Direct PCM settings
  private crossfadeSeconds = 0;
  private gaplessEnabled = true;
  private hiResDirectMode = true;

  // Native Android Direct PCM / MediaPlayer state
  private nativeFallbackActive = false;
  private nativeListenersWired = false;
  private nativePipelineInfo: NativeAudioPipelineInfo | null = null;

  private currentTrack: Track | null = null;
  private playing = false;
  private volume = 1;
  private currentTime = 0;
  private duration = 200;

  // Step sequencer state for synthesized tracks
  private schedulerTimer: number | null = null;
  private progressTimer: number | null = null;
  private stepIndex = 0;
  private nextStepTime = 0;
  private lastTickPerf = 0;

  private listeners: Record<EngineEvent, Set<EngineListener>> = {
    timeupdate: new Set(),
    ended: new Set(),
    playstate: new Set(),
    trackadvanced: new Set(),
    pipeline: new Set(),
  };

  public subscribe(event: EngineEvent, cb: EngineListener): () => void {
    this.listeners[event].add(cb);
    return () => {
      this.listeners[event].delete(cb);
    };
  }

  private emit(event: EngineEvent): void {
    this.listeners[event].forEach((cb) => cb());
  }

  public setCrossfadeSeconds(seconds: number): void {
    this.crossfadeSeconds = Math.max(0, Math.min(12, Math.round(seconds)));
    this.pushNativePlaybackOptions();
  }

  public setGaplessEnabled(enabled: boolean): void {
    this.gaplessEnabled = enabled;
    this.pushNativePlaybackOptions();
  }

  private pushNativePlaybackOptions(): void {
    if (!isNativeAndroidApp()) return;
    setNativePlaybackOptions({ gapless: this.gaplessEnabled, crossfadeSec: this.crossfadeSeconds });
  }

  private pushNativeEqualizer(): void {
    if (!isNativeAndroidApp()) return;
    const enabled = this.eqState.enabled;
    setNativeEqualizer({
      enabled,
      preampDb: enabled ? this.eqState.preampDb : 0,
      freqs: NATIVE_EQ_POINTS,
      gainsDb: enabled ? computeEqCurveDb(this.eqState) : NATIVE_EQ_POINTS.map(() => 0),
    });
  }

  public getLastAdvancedTransition(): SeamlessTransitionInfo | null {
    return this.lastAdvancedTransition;
  }

  private getActiveDeck(): AudioDeck | null {
    return this.decks ? this.decks[this.activeDeckIndex] : null;
  }

  private getStandbyDeck(): AudioDeck | null {
    return this.decks ? this.decks[this.activeDeckIndex === 0 ? 1 : 0] : null;
  }

  private ensureDecks(): [AudioDeck, AudioDeck] {
    const ctx = this.ensureContext();
    if (!this.decks) {
      const createDeck = (): AudioDeck => {
        const audio = new Audio();
        audio.crossOrigin = 'anonymous';
        audio.preload = 'auto';
        const source = ctx.createMediaElementSource(audio);
        const gain = ctx.createGain();
        gain.gain.value = 1;
        source.connect(gain);
        gain.connect(this.masterGain!);
        return { audio, source, gain, track: null, loadToken: 0 };
      };
      this.decks = [createDeck(), createDeck()];
      this.decks[1].gain.gain.value = 0;
      this.activeDeckIndex = 0;
    }
    return this.decks;
  }

  private clearCrossfadeCleanup(): void {
    if (this.crossfadeCleanupTimer !== null) {
      window.clearTimeout(this.crossfadeCleanupTimer);
      this.crossfadeCleanupTimer = null;
    }
    this.transitionInProgress = false;
  }

  private clearDeckHandlers(deck: AudioDeck): void {
    deck.audio.onended = null;
    deck.audio.ontimeupdate = null;
    deck.audio.onloadedmetadata = null;
    deck.audio.onerror = null;
  }

  /**
   * Pre-buffers the next track in the standby audio deck so Gapless Playback
   * and Crossfade transitions execute instantaneously with zero silence gap.
   */
  public preloadNextTrack(track: Track | null): void {
    this.pendingPreloadTrack = track;
    if (!track || !track.localObjectUrl) {
      if (!this.transitionInProgress && this.decks) {
        const standby = this.getStandbyDeck();
        if (standby && standby.track) {
          this.clearDeckHandlers(standby);
          standby.audio.pause();
          standby.track = null;
        }
      }
      return;
    }
    if (track.id === this.currentTrack?.id) return;
    if (this.transitionInProgress) {
      // Will preload automatically as soon as current crossfade finishes fading out
      return;
    }
    // Only spin up decks if AudioContext already exists (after first user gesture)
    if (!this.ctx || !this.decks) return;

    const standby = this.getStandbyDeck();
    if (!standby) return;
    if (standby.track?.id === track.id && standby.audio.src === track.localObjectUrl) {
      return;
    }

    this.clearDeckHandlers(standby);
    standby.audio.pause();
    standby.track = track;
    standby.loadToken = ++this.htmlLoadToken;
    const now = this.ctx.currentTime;
    standby.gain.gain.cancelScheduledValues(now);
    standby.gain.gain.setValueAtTime(0, now);
    standby.audio.src = track.localObjectUrl;
    standby.audio.preload = 'auto';
    standby.audio.load();
  }

  private wireActiveDeckHandlers(deck: AudioDeck, loadToken: number, pendingStartSec: number): void {
    deck.audio.onloadedmetadata = () => {
      if (loadToken !== deck.loadToken || deck !== this.getActiveDeck()) return;
      if (Number.isFinite(deck.audio.duration) && deck.audio.duration > 0) {
        this.duration = deck.audio.duration;
      }
      if (pendingStartSec > 0.2) {
        try {
          deck.audio.currentTime = pendingStartSec;
        } catch {
          // Ignore seek before ready
        }
      }
      this.emit('timeupdate');
    };

    deck.audio.ontimeupdate = () => {
      if (loadToken !== deck.loadToken || deck !== this.getActiveDeck() || this.nativeFallbackActive) {
        return;
      }
      this.currentTime = deck.audio.currentTime;
      if (this.currentTime >= 0.05) {
        this.clearStallWatchdog();
      }
      this.emit('timeupdate');

      // Check Gapless or Crossfade trigger window near end of track
      if (this.playing && !this.transitionInProgress) {
        const dur = deck.audio.duration;
        if (Number.isFinite(dur) && dur > 3) {
          const remaining = dur - deck.audio.currentTime;
          const standby = this.getStandbyDeck();
          const standbyReady =
            Boolean(standby?.track?.localObjectUrl) &&
            standby!.audio.readyState >= 2 &&
            standby!.track!.id !== this.currentTrack?.id;

          if (standbyReady) {
            if (this.crossfadeSeconds > 0 && dur > this.crossfadeSeconds + 4) {
              if (remaining <= this.crossfadeSeconds && remaining > 0.08) {
                this.triggerSeamlessTransition(Math.min(this.crossfadeSeconds, remaining), 'crossfade');
                return;
              }
            } else if (this.crossfadeSeconds === 0 && this.gaplessEnabled) {
              if (remaining <= 0.14 && remaining > 0) {
                this.triggerSeamlessTransition(0.03, 'gapless');
                return;
              }
            }
          }
        }
      }
    };

    deck.audio.onerror = () => {
      if (loadToken !== deck.loadToken || deck !== this.getActiveDeck()) return;
      if (this.currentTrack?.nativeUri && isNativeAndroidApp()) {
        this.activateNativeFallback(this.currentTime);
      } else {
        this.playing = false;
        this.emit('playstate');
      }
    };

    deck.audio.onended = () => {
      if (loadToken !== deck.loadToken || deck !== this.getActiveDeck() || this.nativeFallbackActive) {
        return;
      }
      // Last-chance Gapless handoff if timeupdate didn't fire inside the 140ms window
      const standby = this.getStandbyDeck();
      if (
        this.gaplessEnabled &&
        !this.transitionInProgress &&
        standby?.track?.localObjectUrl &&
        standby.audio.readyState >= 2 &&
        standby.track.id !== this.currentTrack?.id
      ) {
        this.triggerSeamlessTransition(0.015, 'gapless');
        return;
      }
      this.playing = false;
      this.emit('playstate');
      this.emit('ended');
    };
  }

  private triggerSeamlessTransition(fadeDurationSec: number, type: 'gapless' | 'crossfade'): void {
    if (!this.ctx || !this.decks || this.transitionInProgress) return;
    const outgoingIndex = this.activeDeckIndex;
    const incomingIndex: 0 | 1 = outgoingIndex === 0 ? 1 : 0;
    const outgoing = this.decks[outgoingIndex];
    const incoming = this.decks[incomingIndex];
    const incomingTrack = incoming.track;
    if (!incomingTrack) return;

    this.transitionInProgress = true;
    this.clearStallWatchdog();
    this.clearDeckHandlers(outgoing);

    const prevTrack = this.currentTrack;
    const now = this.ctx.currentTime;
    const fadeSec = Math.max(0.015, fadeDurationSec);

    // Equal-power-like smooth ramp: outgoing fades down while incoming fades up
    outgoing.gain.gain.cancelScheduledValues(now);
    outgoing.gain.gain.setValueAtTime(Math.max(0.0001, outgoing.gain.gain.value), now);
    outgoing.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);

    incoming.gain.gain.cancelScheduledValues(now);
    if (type === 'gapless') {
      incoming.gain.gain.setValueAtTime(0.0001, now);
      incoming.gain.gain.linearRampToValueAtTime(1, now + fadeSec);
    } else {
      incoming.gain.gain.setValueAtTime(0.0001, now);
      incoming.gain.gain.exponentialRampToValueAtTime(1, now + fadeSec);
    }

    try {
      incoming.audio.currentTime = 0;
    } catch {
      // Ignore if already at 0
    }

    const nextLoadToken = ++this.htmlLoadToken;
    incoming.loadToken = nextLoadToken;
    this.activeDeckIndex = incomingIndex;
    this.currentTrack = incomingTrack;
    this.currentTime = 0;
    this.duration =
      Number.isFinite(incoming.audio.duration) && incoming.audio.duration > 0
        ? incoming.audio.duration
        : Math.max(1, incomingTrack.durationSec);
    this.playing = true;

    this.wireActiveDeckHandlers(incoming, nextLoadToken, 0);

    const playPromise = incoming.audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      void playPromise.catch(() => {
        if (incoming.loadToken !== nextLoadToken || this.nativeFallbackActive) return;
        if (incomingTrack.nativeUri && isNativeAndroidApp()) {
          this.activateNativeFallback(0);
        } else {
          this.playing = false;
          this.emit('playstate');
        }
      });
    }

    this.lastAdvancedTransition = {
      outgoing: prevTrack,
      incoming: incomingTrack,
      type,
    };
    this.emit('trackadvanced');
    this.emit('playstate');
    this.emit('timeupdate');

    // Clean up outgoing deck once fade finishes, then honor any queued preload
    if (this.crossfadeCleanupTimer !== null) {
      window.clearTimeout(this.crossfadeCleanupTimer);
    }
    this.crossfadeCleanupTimer = window.setTimeout(() => {
      this.crossfadeCleanupTimer = null;
      this.transitionInProgress = false;
      outgoing.audio.pause();
      try {
        outgoing.audio.currentTime = 0;
      } catch {
        // Ignore reset error
      }
      outgoing.track = null;
      if (this.ctx) {
        const t = this.ctx.currentTime;
        outgoing.gain.gain.cancelScheduledValues(t);
        outgoing.gain.gain.setValueAtTime(0, t);
      }
      if (
        this.pendingPreloadTrack &&
        this.pendingPreloadTrack.id !== this.currentTrack?.id
      ) {
        this.preloadNextTrack(this.pendingPreloadTrack);
      }
    }, Math.round(fadeSec * 1000) + 90);
  }

  private ensureNativeListeners(): void {
    if (this.nativeListenersWired || !isNativeAndroidApp()) return;
    this.nativeListenersWired = true;

    // While the page is hidden, progress only updates the stored time: the listeners (React state,
    // bars, play counting) run once when the page shows again instead of for every queued event.
    let hiddenTimePending = false;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && hiddenTimePending) {
        hiddenTimePending = false;
        if (this.nativeFallbackActive) this.emit('timeupdate');
      }
    });

    addNativePluginListener('nativeAudioTime', (data) => {
      if (!this.nativeFallbackActive) return;
      const t = Number(data.currentTime ?? 0);
      const d = Number(data.duration ?? 0);
      if (Number.isFinite(t) && t >= 0) {
        this.currentTime = t;
      }
      if (Number.isFinite(d) && d > 0) {
        this.duration = d;
      }
      if (document.visibilityState === 'hidden') {
        hiddenTimePending = true;
        return;
      }
      this.emit('timeupdate');
    });

    addNativePluginListener('nativeAudioEnded', () => {
      if (!this.nativeFallbackActive) return;
      this.nativeFallbackActive = false;
      this.playing = false;
      this.emit('playstate');
      this.emit('ended');
    });

    addNativePluginListener('nativeAudioError', () => {
      if (!this.nativeFallbackActive) return;
      this.nativeFallbackActive = false;
      this.playing = false;
      this.emit('playstate');
    });

    addNativePluginListener('audioPipelineChanged', (data) => {
      this.nativePipelineInfo = {
        source: String(data.source ?? 'Local File'),
        mode: String(data.mode ?? 'Direct PCM'),
        fidelityScore: Number(data.fidelityScore ?? 100),
        outputRoute: String(data.outputRoute ?? 'Direct PCM'),
        deviceName: String(data.deviceName ?? 'Device DAC'),
        format: String(data.format ?? 'FLAC'),
        bitDepth: Number(data.bitDepth ?? 16),
        sampleRateHz: Number(data.sampleRateHz ?? 44100),
        outputSampleRateHz: Number(data.outputSampleRateHz ?? data.sampleRateHz ?? 44100),
        bitrateKbps: Number(data.bitrateKbps ?? 0),
        pcmDataRateKbps: Number(data.pcmDataRateKbps ?? 1411),
        channels: String(data.channels ?? 'Stereo'),
        channelCount: Number(data.channelCount ?? 2),
        decoderName: String(data.decoderName ?? 'android.media.AudioTrack'),
        isBitPerfect: Boolean(data.isBitPerfect ?? true),
      };
      this.emit('pipeline');
    });
  }

  public syncExternalNativeTrack(
    track: Track,
    isPlaying: boolean,
    currentTime = 0,
    durationSec?: number
  ): void {
    this.stopSequencer();
    this.teardownHtmlAudio();
    this.ensureNativeListeners();
    this.currentTrack = track;
    this.nativeFallbackActive = true;
    this.playing = isPlaying;
    this.currentTime = Math.max(0, currentTime);
    this.duration = Math.max(1, durationSec && durationSec > 0 ? durationSec : track.durationSec);
    this.emit('timeupdate');
    this.emit('playstate');
    this.emit('pipeline');
  }

  public syncExternalNativePlayState(isPlaying: boolean): void {
    if (!this.nativeFallbackActive && isPlaying && this.currentTrack?.nativeUri && isNativeAndroidApp()) {
      this.ensureNativeListeners();
      this.nativeFallbackActive = true;
    }
    this.playing = isPlaying;
    this.emit('playstate');
  }

  private clearStallWatchdog(): void {
    if (this.stallWatchdogTimer !== null) {
      window.clearTimeout(this.stallWatchdogTimer);
      this.stallWatchdogTimer = null;
    }
  }

  public isTrackHiResOrLossless(track: Track | null): boolean {
    if (!track) return false;
    const fmt = (track.formatLabel || '').toLowerCase();
    return (
      fmt === 'flac' ||
      fmt === 'wav' ||
      fmt === 'alac' ||
      fmt === 'aiff' ||
      (track.bitDepth ?? 16) >= 24 ||
      (track.sampleRateHz ?? 0) > 48000
    );
  }

  private shouldUseNativeDirectPcm(track: Track | null): boolean {
    if (!track?.nativeUri || !isNativeAndroidApp()) return false;
    // Always use native Android engine (Direct PCM or MediaPlayer) when 5-band WebAudio EQ is off
    // or track is Hi-Res/Lossless so background & screen-off playback never stalls in WebView.
    return !this.eqState.enabled || this.isTrackHiResOrLossless(track);
  }

  private activateNativeFallback(startSec: number, preferDirectPcm = this.hiResDirectMode): void {
    const track = this.currentTrack;
    if (!track?.nativeUri || !isNativeAndroidApp()) return;
    if (this.nativeFallbackActive) return;

    this.clearStallWatchdog();
    this.teardownHtmlAudio();
    this.ensureNativeListeners();
    this.nativeFallbackActive = true;
    this.playing = true;
    this.emit('playstate');
    this.emit('pipeline');

    void nativeAudioPlay(track.nativeUri, startSec, this.volume, {
      preferDirectPcm,
      formatLabel: track.formatLabel,
      trackId: track.id,
    }).then((started) => {
      if (!started && this.currentTrack?.id === track.id && this.nativeFallbackActive) {
        this.nativeFallbackActive = false;
        this.playing = false;
        this.emit('playstate');
      } else if (started && this.currentTrack?.id === track.id) {
        void this.refreshNativePipelineStatus();
      }
    });
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      // Real 5-band Equalizer + Preamp + Bass/Treble shelf chain
      this.preampNode = this.ctx.createGain();
      this.preampNode.gain.value = 1;

      this.eqFilters = EQ_BAND_FREQUENCIES.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type =
          idx === 0
            ? 'lowshelf'
            : idx === EQ_BAND_FREQUENCIES.length - 1
              ? 'highshelf'
              : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.15;
        filter.gain.value = 0;
        return filter;
      });

      this.bassBoostFilter = this.ctx.createBiquadFilter();
      this.bassBoostFilter.type = 'lowshelf';
      this.bassBoostFilter.frequency.value = 85;
      this.bassBoostFilter.gain.value = 0;

      this.trebleBoostFilter = this.ctx.createBiquadFilter();
      this.trebleBoostFilter.type = 'highshelf';
      this.trebleBoostFilter.frequency.value = 10000;
      this.trebleBoostFilter.gain.value = 0;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;

      // Subtle stereo-style echo bus for studio warmth
      this.delayNode = this.ctx.createDelay(1.0);
      this.delayNode.delayTime.value = 0.32;
      this.delayFeedback = this.ctx.createGain();
      this.delayFeedback.gain.value = 0.28;
      this.delayWet = this.ctx.createGain();
      this.delayWet.gain.value = 0.22;

      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 1800;

      this.delayNode.connect(delayFilter);
      delayFilter.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      delayFilter.connect(this.delayWet);
      this.delayWet.connect(this.masterGain);

      // Connect audio chain: masterGain -> preamp -> eq[0..4] -> bassBoost -> trebleBoost -> analyser -> destination
      let node: AudioNode = this.masterGain;
      node.connect(this.preampNode);
      node = this.preampNode;
      for (const f of this.eqFilters) {
        node.connect(f);
        node = f;
      }
      node.connect(this.bassBoostFilter);
      this.bassBoostFilter.connect(this.trebleBoostFilter);
      this.trebleBoostFilter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.applyEqualizerNodes();

      // Generate soft white noise buffer for snare & hi-hat percussion
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.5);
      this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  private teardownHtmlAudio(): void {
    this.clearStallWatchdog();
    this.clearCrossfadeCleanup();
    if (this.decks) {
      for (const deck of this.decks) {
        this.clearDeckHandlers(deck);
        deck.audio.pause();
        deck.track = null;
      }
    }
  }

  private stopSequencer(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  public loadTrack(track: Track, autoPlay = false): void {
    const wasSame = this.currentTrack?.id === track.id;
    const wasPlaying = this.playing;

    // Fast path: if the user skipped manually to the exact track already preloaded in standby deck!
    if (
      !wasSame &&
      track.localObjectUrl &&
      this.decks &&
      !this.nativeFallbackActive &&
      !this.transitionInProgress
    ) {
      const standby = this.getStandbyDeck();
      if (standby && standby.track?.id === track.id && standby.audio.readyState >= 2) {
        this.stopSequencer();
        const manualFade = autoPlay && wasPlaying && this.crossfadeSeconds > 0
          ? Math.min(0.45, this.crossfadeSeconds * 0.15)
          : 0.015;
        if (autoPlay) {
          this.triggerSeamlessTransition(manualFade, this.crossfadeSeconds > 0 ? 'crossfade' : 'gapless');
          return;
        }
      }
    }

    this.stopSequencer();
    this.teardownHtmlAudio();
    if (this.nativeFallbackActive) {
      this.nativeFallbackActive = false;
      nativeAudioStop();
    }

    const loadToken = ++this.htmlLoadToken;
    this.currentTrack = track;
    this.duration = Math.max(1, track.durationSec);
    this.nativePipelineInfo = null;
    if (!wasSame) {
      this.currentTime = 0;
      this.stepIndex = 0;
    }

    const preferNativeDirect = this.shouldUseNativeDirectPcm(track);

    if (!preferNativeDirect && track.localObjectUrl) {
      const ctx = this.ensureContext();
      const decks = this.ensureDecks();
      const activeDeck = decks[this.activeDeckIndex];
      const standbyDeck = decks[this.activeDeckIndex === 0 ? 1 : 0];

      const now = ctx.currentTime;
      standbyDeck.gain.gain.cancelScheduledValues(now);
      standbyDeck.gain.gain.setValueAtTime(0, now);

      activeDeck.gain.gain.cancelScheduledValues(now);
      if (autoPlay && this.crossfadeSeconds > 0) {
        // Gentle anti-pop fade-in on manual start when crossfade is active
        activeDeck.gain.gain.setValueAtTime(0.001, now);
        activeDeck.gain.gain.linearRampToValueAtTime(1, now + 0.18);
      } else {
        activeDeck.gain.gain.setValueAtTime(1, now);
      }

      activeDeck.track = track;
      activeDeck.loadToken = loadToken;
      activeDeck.audio.src = track.localObjectUrl;
      activeDeck.audio.load();

      this.wireActiveDeckHandlers(activeDeck, loadToken, this.currentTime);
    } else if (track.nativeUri && isNativeAndroidApp()) {
      // Hi-Res Direct PCM path or native fallback: skip WebView <audio> buffer/resampler
      this.ensureNativeListeners();
    }

    this.playing = false;
    this.emit('timeupdate');
    this.emit('playstate');
    this.emit('pipeline');

    if (autoPlay) {
      this.play();
    }
  }

  public play(): void {
    if (!this.currentTrack) return;

    // 1. Already running in native Android Direct PCM / MediaPlayer mode
    if (this.nativeFallbackActive) {
      this.playing = true;
      nativeAudioResume();
      this.emit('playstate');
      return;
    }

    // 2. Native Hi-Res Direct PCM mode or missing cached WebView URL -> play directly via native AudioTrack / MediaExtractor
    if (
      this.shouldUseNativeDirectPcm(this.currentTrack) ||
      (!this.currentTrack.localObjectUrl && this.currentTrack.nativeUri && isNativeAndroidApp())
    ) {
      this.activateNativeFallback(this.currentTime, this.hiResDirectMode);
      return;
    }

    const ctx = this.ensureContext();
    const activeDeck = this.getActiveDeck();

    if (this.currentTrack.localObjectUrl && activeDeck) {
      const loadToken = activeDeck.loadToken;
      const startSec = this.currentTime;
      const audio = activeDeck.audio;
      const now = ctx.currentTime;
      if (!this.transitionInProgress) {
        activeDeck.gain.gain.cancelScheduledValues(now);
        activeDeck.gain.gain.setValueAtTime(1, now);
      }
      this.playing = true;
      this.emit('playstate');

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {
          if (loadToken !== activeDeck.loadToken || this.nativeFallbackActive) return;
          if (this.currentTrack?.nativeUri && isNativeAndroidApp()) {
            this.activateNativeFallback(startSec);
          } else {
            this.playing = false;
            this.emit('playstate');
          }
        });
      }

      // Watchdog: if Chromium WebView silently stalls at 0:00 on a 24-bit/high-res FLAC,
      // seamlessly fall back to Android's native MediaPlayer directly from content:// URI.
      if (this.currentTrack.nativeUri && isNativeAndroidApp()) {
        this.clearStallWatchdog();
        const baselineTime = audio.currentTime;
        this.stallWatchdogTimer = window.setTimeout(() => {
          this.stallWatchdogTimer = null;
          if (
            loadToken !== activeDeck.loadToken ||
            !this.playing ||
            this.nativeFallbackActive
          ) {
            return;
          }
          const advanced = audio.currentTime - baselineTime;
          if (advanced < 0.05 && (audio.readyState < 3 || audio.paused || audio.currentTime < 0.05)) {
            this.activateNativeFallback(startSec);
          }
        }, 2500);
      }
      return;
    }

    if (this.playing) return;
    this.playing = true;
    this.nextStepTime = ctx.currentTime + 0.04;
    this.lastTickPerf = performance.now();

    // Lookahead musical scheduler (25ms interval, 100ms lookahead)
    this.schedulerTimer = window.setInterval(() => {
      if (!this.ctx || !this.currentTrack?.synthRecipe || !this.playing) return;
      const recipe = this.currentTrack.synthRecipe;
      const sixteenthDur = 60 / this.currentTrack.bpm / 4;

      while (this.nextStepTime < this.ctx.currentTime + 0.12) {
        const swingOffset = this.stepIndex % 2 === 1 ? sixteenthDur * recipe.swing : 0;
        this.scheduleStep(recipe, this.stepIndex, this.nextStepTime + swingOffset, sixteenthDur);
        this.nextStepTime += sixteenthDur;
        this.stepIndex = (this.stepIndex + 1) % 64;
      }
    }, 25);

    // Smooth UI clock ticker
    this.progressTimer = window.setInterval(() => {
      if (!this.playing) return;
      const now = performance.now();
      const dt = (now - this.lastTickPerf) / 1000;
      this.lastTickPerf = now;
      this.currentTime += dt;

      if (this.currentTime >= this.duration) {
        this.currentTime = this.duration;
        this.pause();
        this.emit('timeupdate');
        this.emit('ended');
        return;
      }

      this.emit('timeupdate');
    }, 100);

    this.emit('playstate');
  }

  public pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.clearStallWatchdog();
    this.clearCrossfadeCleanup();
    this.stopSequencer();
    if (this.nativeFallbackActive) {
      nativeAudioPause();
    } else if (this.decks) {
      const active = this.getActiveDeck();
      const standby = this.getStandbyDeck();
      active?.audio.pause();
      if (standby && !standby.audio.paused) {
        standby.audio.pause();
        standby.track = null;
      }
      if (this.ctx && active) {
        const now = this.ctx.currentTime;
        active.gain.gain.cancelScheduledValues(now);
        active.gain.gain.setValueAtTime(1, now);
      }
    }
    this.emit('playstate');
  }

  public toggle(): void {
    if (this.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  public seek(seconds: number): void {
    const clamped = Math.max(0, Math.min(this.duration, seconds));
    this.currentTime = clamped;
    const activeDeck = this.getActiveDeck();
    if (this.nativeFallbackActive) {
      nativeAudioSeek(clamped);
    } else if (this.currentTrack?.localObjectUrl && activeDeck) {
      try {
        activeDeck.audio.currentTime = clamped;
      } catch {
        // Ignore seek while metadata is still loading
      }
    } else if (this.currentTrack) {
      const sixteenthDur = 60 / this.currentTrack.bpm / 4;
      this.stepIndex = Math.floor(clamped / sixteenthDur) % 64;
    }
    this.emit('timeupdate');
  }

  public setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
    if (this.nativeFallbackActive) {
      nativeAudioSetVolume(this.volume);
    }
  }

  public setEqualizer(state: EqualizerState): void {
    this.eqState = {
      ...state,
      bands: [...state.bands] as [number, number, number, number, number],
    };
    this.applyEqualizerNodes();
    this.pushNativeEqualizer();
    this.emit('pipeline');
    if (this.nativeFallbackActive) void this.refreshNativePipelineStatus();
  }

  public setHiResDirectMode(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.hiResDirectMode === next) return;
    this.hiResDirectMode = next;
    this.nativePipelineInfo = null;
    if (this.currentTrack?.nativeUri && isNativeAndroidApp()) {
      const wasPlaying = this.playing;
      const resumeAt = this.getCurrentTime();
      if (next && !this.nativeFallbackActive && this.shouldUseNativeDirectPcm(this.currentTrack)) {
        if (wasPlaying) {
          this.activateNativeFallback(resumeAt, true);
        } else {
          this.teardownHtmlAudio();
        }
      } else if (!next && this.nativeFallbackActive && this.currentTrack.localObjectUrl) {
        const track = this.currentTrack;
        this.nativeFallbackActive = false;
        nativeAudioStop();
        this.loadTrack(track, wasPlaying);
        this.seek(resumeAt);
      }
    }
    this.emit('pipeline');
  }

  public isHiResDirectMode(): boolean {
    return this.hiResDirectMode;
  }

  public async refreshNativePipelineStatus(): Promise<NativeAudioPipelineInfo | null> {
    if (!isNativeAndroidApp()) return this.getAudioPipelineSnapshot();
    const res = await getAudioPipelineStatusNative({
      uri: this.currentTrack?.nativeUri,
      formatLabel: this.currentTrack?.formatLabel,
      hiResDirectMode: this.hiResDirectMode,
    });
    if (res) {
      this.nativePipelineInfo = res;
      this.emit('pipeline');
      return res;
    }
    return this.getAudioPipelineSnapshot();
  }

  public getAudioPipelineSnapshot(): NativeAudioPipelineInfo | null {
    const track = this.currentTrack;
    if (!track) return null;

    if (this.nativePipelineInfo) {
      return this.nativePipelineInfo;
    }

    const fmt = (track.formatLabel || 'AUDIO').toUpperCase();
    const bitDepth = track.bitDepth ?? (fmt === 'FLAC' || fmt === 'WAV' ? 16 : 16);
    const sampleRateHz = track.sampleRateHz ?? 44100;
    const channelCount = track.channels ?? 2;
    const channels = channelCount === 1 ? 'Mono' : channelCount === 2 ? 'Stereo' : `${channelCount} ch`;
    const pcmDataRateKbps = Math.round((sampleRateHz * bitDepth * channelCount) / 1000);
    const bitrateKbps = track.bitrateKbps ?? (fmt === 'FLAC' || fmt === 'WAV' ? pcmDataRateKbps : 320);

    if (isNativeAndroidApp() && this.nativeFallbackActive) {
      return {
        source: 'Local File',
        mode: this.hiResDirectMode ? 'Direct PCM' : 'Native MediaPlayer',
        fidelityScore: this.hiResDirectMode ? 90 : 86,
        outputRoute: 'Direct AudioTrack',
        deviceName: 'Android Native Audio DAC',
        format: fmt,
        bitDepth,
        sampleRateHz,
        outputSampleRateHz: sampleRateHz,
        bitrateKbps,
        pcmDataRateKbps,
        channels,
        channelCount,
        decoderName: fmt === 'FLAC' ? 'c2.android.flac.decoder' : `android.media.MediaCodec (${fmt})`,
        // Only the native engine knows whether the route is really bit-perfect (USB, Android 14+)
        isBitPerfect: false,
      };
    }

    const ctxRate = this.ctx?.sampleRate ?? 48000;
    const rateMatches = sampleRateHz === ctxRate;
    const eqActive = this.eqState.enabled;
    const score = eqActive ? 84 : rateMatches && (fmt === 'FLAC' || fmt === 'WAV') ? 96 : 86;

    return {
      source: track.nativeUri || track.localObjectUrl ? 'Local File' : 'Synth Audio Engine',
      mode: eqActive ? 'WebAudio DSP' : 'WebAudio Standard',
      fidelityScore: score,
      outputRoute: isNativeAndroidApp() ? 'Android WebView Mixer' : 'WebAudio AudioContext',
      deviceName: isNativeAndroidApp() ? 'Android System Mixer' : 'Browser Audio Output',
      format: fmt,
      bitDepth,
      sampleRateHz,
      outputSampleRateHz: ctxRate,
      bitrateKbps,
      pcmDataRateKbps,
      channels,
      channelCount,
      decoderName: eqActive ? 'WebAudio BiquadFilter + Gain DSP' : 'Chromium HTMLAudioElement Decoder',
      isBitPerfect: false,
    };
  }

  private applyEqualizerNodes(): void {
    if (!this.ctx || !this.preampNode || this.eqFilters.length === 0) return;
    const now = this.ctx.currentTime;
    const active = this.eqState.enabled;

    const preampLinear = active ? Math.pow(10, this.eqState.preampDb / 20) : 1;
    this.preampNode.gain.setTargetAtTime(preampLinear, now, 0.025);

    this.eqFilters.forEach((filter, idx) => {
      const targetGain = active ? this.eqState.bands[idx] ?? 0 : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.025);
    });

    if (this.bassBoostFilter) {
      const bassDb = active ? (this.eqState.bassBoost / 100) * 10 : 0;
      this.bassBoostFilter.gain.setTargetAtTime(bassDb, now, 0.025);
    }

    if (this.trebleBoostFilter) {
      const trebleDb = active ? (this.eqState.trebleBoost / 100) * 8 : 0;
      this.trebleBoostFilter.gain.setTargetAtTime(trebleDb, now, 0.025);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getCurrentTime(): number {
    const activeDeck = this.getActiveDeck();
    if (this.currentTrack?.localObjectUrl && activeDeck && !this.nativeFallbackActive) {
      const t = activeDeck.audio.currentTime;
      if (Number.isFinite(t)) return t;
    } else if (this.playing && this.lastTickPerf > 0 && !this.nativeFallbackActive) {
      const elapsed = Math.max(0, (performance.now() - this.lastTickPerf) / 1000);
      return Math.min(this.duration, this.currentTime + elapsed);
    }
    return this.currentTime;
  }

  /**
   * High-precision live playback timestamp intended for requestAnimationFrame loops
   * (progress scrubbers, mini-player bar, and word-by-word lyrics).
   */
  public getPreciseCurrentTime(): number {
    const activeDeck = this.getActiveDeck();
    if (this.currentTrack?.localObjectUrl && activeDeck && !this.nativeFallbackActive) {
      const t = activeDeck.audio.currentTime;
      if (Number.isFinite(t)) {
        return Math.max(0, Math.min(this.duration, t));
      }
    }
    if (this.playing && this.lastTickPerf > 0) {
      const extra = Math.max(0, (performance.now() - this.lastTickPerf) / 1000);
      return Math.max(0, Math.min(this.duration, this.currentTime + extra));
    }
    return this.currentTime;
  }

  public getDuration(): number {
    return this.duration;
  }

  public getFrequencyData(target: Uint8Array): boolean {
    if (!this.analyser || !this.playing) {
      target.fill(0);
      return false;
    }
    this.analyser.getByteFrequencyData(target as Uint8Array<ArrayBuffer>);
    return true;
  }

  // --- Web Audio Musical Instruments ---

  private scheduleStep(
    recipe: SynthRecipe,
    step64: number,
    time: number,
    stepDur: number
  ): void {
    const bar = Math.floor(step64 / 16) % recipe.chords.length;
    const step16 = step64 % 16;
    const chord = recipe.chords[bar];
    const bassNote = recipe.bass[bar];

    // 1. Lush Electric Piano / Pad Chords
    if (step16 === 0) {
      this.playChord(chord, time, stepDur * 14, recipe);
    } else if ((recipe.style === 'mpb' || recipe.style === 'nujazz') && (step16 === 6 || step16 === 12)) {
      this.playChord(chord, time, stepDur * 3.2, recipe, 0.52);
    } else if (recipe.style === 'house' && (step16 === 3 || step16 === 10)) {
      this.playChord(chord, time, stepDur * 2.2, recipe, 0.58);
    }

    // 2. Bassline
    if (step16 === 0) {
      this.playBass(bassNote, time, stepDur * (recipe.style === 'ambient' ? 14 : 6.5), recipe);
    } else if (recipe.style === 'house' && (step16 === 6 || step16 === 10 || step16 === 14)) {
      this.playBass(bassNote + (step16 === 14 ? 7 : 0), time, stepDur * 2.1, recipe);
    } else if (recipe.style === 'synthwave' && step16 % 2 === 0) {
      this.playBass(bassNote + (step16 === 12 ? 12 : 0), time, stepDur * 1.5, recipe);
    } else if ((recipe.style === 'lofi' || recipe.style === 'mpb' || recipe.style === 'nujazz') && step16 === 10) {
      this.playBass(bassNote + 5, time, stepDur * 4.5, recipe);
    }

    // 3. Expressive Melody / Arpeggio
    const melNote = recipe.melody[step16];
    if (melNote !== null) {
      // Vary slightly across bars for organic musicality
      const transpose = bar === 2 ? 2 : bar === 3 ? -2 : 0;
      this.playLead(melNote + transpose, time, stepDur * (recipe.style === 'ambient' ? 7 : 2.6), recipe);
    }

    // 4. Percussion Groove
    if (recipe.style !== 'ambient') {
      const isKick =
        recipe.style === 'house'
          ? step16 % 4 === 0
          : recipe.style === 'synthwave'
            ? step16 === 0 || step16 === 8 || step16 === 10
            : step16 === 0 || step16 === 10;

      const isSnare =
        recipe.style === 'house' || recipe.style === 'synthwave'
          ? step16 === 4 || step16 === 12
          : step16 === 4 || step16 === 12 || (recipe.style === 'mpb' && step16 === 14);

      const isHat =
        recipe.style === 'house'
          ? step16 % 2 === 0
          : step16 % 2 === 0 || (recipe.style === 'nujazz' && step16 % 4 === 3);

      if (isKick) this.playKick(time, recipe.style === 'house' ? 0.42 : 0.3);
      if (isSnare) this.playSnare(time, recipe.style === 'lofi' || recipe.style === 'mpb' ? 0.14 : 0.2);
      if (isHat) this.playHiHat(time, step16 % 4 === 2 ? 0.08 : 0.045);
    }
  }

  private playChord(
    notes: number[],
    time: number,
    duration: number,
    recipe: SynthRecipe,
    velocityScale = 1
  ): void {
    if (!this.ctx || !this.masterGain || !this.delayNode) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(recipe.cutoffHz, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, recipe.cutoffHz * 0.45), time + duration);

    const env = this.ctx.createGain();
    const peak = (0.14 / Math.max(1, notes.length * 0.55)) * velocityScale;
    const attack = recipe.style === 'ambient' ? 0.35 : 0.025;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    filter.connect(env);
    env.connect(this.masterGain);
    env.connect(this.delayNode);

    const waveType: OscillatorType =
      recipe.style === 'synthwave'
        ? 'sawtooth'
        : recipe.style === 'ambient'
          ? 'sine'
          : 'triangle';

    notes.forEach((midi, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = waveType;
      osc.frequency.setValueAtTime(midiToFreq(midi), time);
      osc.detune.setValueAtTime((idx - 1.5) * 4, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.05);
    });
  }

  private playBass(midi: number, time: number, duration: number, recipe: SynthRecipe): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = recipe.style === 'synthwave' || recipe.style === 'house' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(recipe.style === 'synthwave' ? 620 : 340, time);
    filter.frequency.exponentialRampToValueAtTime(140, time + duration);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.24, time + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + duration + 0.04);
  }

  private playLead(midi: number, time: number, duration: number, recipe: SynthRecipe): void {
    if (!this.ctx || !this.masterGain || !this.delayNode) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = recipe.style === 'synthwave' ? 'square' : 'sine';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(recipe.cutoffHz * 1.25, time);

    const peak = recipe.style === 'ambient' ? 0.09 : 0.11;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + (recipe.style === 'ambient' ? 0.18 : 0.015));
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    env.connect(this.delayNode);

    osc.start(time);
    osc.stop(time + duration + 0.05);
  }

  private playKick(time: number, gainAmount: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);

    env.gain.setValueAtTime(gainAmount, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);

    osc.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + 0.26);
  }

  private playSnare(time: number, gainAmount: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, time);
    filter.Q.value = 0.8;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gainAmount, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    src.start(time);
    src.stop(time + 0.16);
  }

  private playHiHat(time: number, gainAmount: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6800, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gainAmount, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    src.start(time);
    src.stop(time + 0.055);
  }
}

export const soundEngine = new SounderAudioEngine();
