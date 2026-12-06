import type { EqualizerState, SynthRecipe, Track } from '../types/music';
import {
  addNativePluginListener,
  isNativeAndroidApp,
  nativeAudioPause,
  nativeAudioPlay,
  nativeAudioResume,
  nativeAudioSeek,
  nativeAudioSetVolume,
  nativeAudioStop,
} from './nativeBridge';

const EQ_BAND_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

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

type EngineEvent = 'timeupdate' | 'ended' | 'playstate';
type EngineListener = () => void;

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

  // Local file HTMLAudioElement support
  private htmlAudio: HTMLAudioElement | null = null;
  private htmlSource: MediaElementAudioSourceNode | null = null;
  private stallWatchdogTimer: number | null = null;
  private htmlLoadToken = 0;

  // Native Android MediaPlayer fallback state (for 24-bit FLAC / codecs unsupported by WebView <audio>)
  private nativeFallbackActive = false;
  private nativeListenersWired = false;

  private currentTrack: Track | null = null;
  private playing = false;
  private volume = 0.72;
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

  private ensureNativeListeners(): void {
    if (this.nativeListenersWired || !isNativeAndroidApp()) return;
    this.nativeListenersWired = true;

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
      this.emit('timeupdate');
    });

    addNativePluginListener('nativeAudioEnded', () => {
      if (!this.nativeFallbackActive) return;
      this.playing = false;
      this.emit('playstate');
      this.emit('ended');
    });

    addNativePluginListener('nativeAudioError', () => {
      if (!this.nativeFallbackActive) return;
      this.playing = false;
      this.emit('playstate');
    });
  }

  private clearStallWatchdog(): void {
    if (this.stallWatchdogTimer !== null) {
      window.clearTimeout(this.stallWatchdogTimer);
      this.stallWatchdogTimer = null;
    }
  }

  private activateNativeFallback(startSec: number): void {
    const track = this.currentTrack;
    if (!track?.nativeUri || !isNativeAndroidApp()) return;
    if (this.nativeFallbackActive) return;

    this.clearStallWatchdog();
    this.teardownHtmlAudio();
    this.ensureNativeListeners();
    this.nativeFallbackActive = true;
    this.playing = true;
    this.emit('playstate');

    void nativeAudioPlay(track.nativeUri, startSec, this.volume).then((started) => {
      if (!started && this.currentTrack?.id === track.id && this.nativeFallbackActive) {
        this.nativeFallbackActive = false;
        this.playing = false;
        this.emit('playstate');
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
    if (this.htmlAudio) {
      this.htmlAudio.pause();
      this.htmlAudio.onended = null;
      this.htmlAudio.ontimeupdate = null;
      this.htmlAudio.onloadedmetadata = null;
      this.htmlAudio.onerror = null;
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
    this.stopSequencer();
    this.teardownHtmlAudio();
    if (this.nativeFallbackActive) {
      this.nativeFallbackActive = false;
      nativeAudioStop();
    }

    this.htmlLoadToken++;
    const loadToken = this.htmlLoadToken;
    this.currentTrack = track;
    this.duration = Math.max(1, track.durationSec);
    if (!wasSame) {
      this.currentTime = 0;
      this.stepIndex = 0;
    }

    if (track.localObjectUrl) {
      const ctx = this.ensureContext();
      if (!this.htmlAudio) {
        this.htmlAudio = new Audio();
        this.htmlAudio.crossOrigin = 'anonymous';
        this.htmlAudio.preload = 'auto';
        this.htmlSource = ctx.createMediaElementSource(this.htmlAudio);
        this.htmlSource.connect(this.masterGain!);
      }
      this.htmlAudio.src = track.localObjectUrl;
      this.htmlAudio.load();

      const pendingStartSec = this.currentTime;
      this.htmlAudio.onloadedmetadata = () => {
        if (loadToken !== this.htmlLoadToken || !this.htmlAudio) return;
        if (Number.isFinite(this.htmlAudio.duration) && this.htmlAudio.duration > 0) {
          this.duration = this.htmlAudio.duration;
        }
        if (pendingStartSec > 0.2) {
          try {
            this.htmlAudio.currentTime = pendingStartSec;
          } catch {
            // Ignore seek before ready
          }
        }
        this.emit('timeupdate');
      };
      this.htmlAudio.ontimeupdate = () => {
        if (loadToken !== this.htmlLoadToken || !this.htmlAudio || this.nativeFallbackActive) return;
        this.currentTime = this.htmlAudio.currentTime;
        if (this.currentTime >= 0.05) {
          this.clearStallWatchdog();
        }
        this.emit('timeupdate');
      };
      this.htmlAudio.onerror = () => {
        if (loadToken !== this.htmlLoadToken) return;
        if (this.currentTrack?.nativeUri && isNativeAndroidApp()) {
          this.activateNativeFallback(this.currentTime);
        } else {
          this.playing = false;
          this.emit('playstate');
        }
      };
      this.htmlAudio.onended = () => {
        if (loadToken !== this.htmlLoadToken || this.nativeFallbackActive) return;
        this.playing = false;
        this.emit('playstate');
        this.emit('ended');
      };
    } else if (track.nativeUri && isNativeAndroidApp()) {
      // Cache preparation skipped or failed (e.g. huge FLAC with low space): play directly via native MediaPlayer
      this.ensureNativeListeners();
    }

    this.playing = false;
    this.emit('timeupdate');
    this.emit('playstate');

    if (autoPlay) {
      this.play();
    }
  }

  public play(): void {
    if (!this.currentTrack) return;

    // 1. Already running in native Android MediaPlayer fallback mode
    if (this.nativeFallbackActive) {
      this.playing = true;
      nativeAudioResume();
      this.emit('playstate');
      return;
    }

    // 2. Native track without cached localObjectUrl -> play directly via Android MediaPlayer
    if (!this.currentTrack.localObjectUrl && this.currentTrack.nativeUri && isNativeAndroidApp()) {
      this.activateNativeFallback(this.currentTime);
      return;
    }

    const ctx = this.ensureContext();

    if (this.currentTrack.localObjectUrl && this.htmlAudio) {
      const loadToken = this.htmlLoadToken;
      const startSec = this.currentTime;
      const audio = this.htmlAudio;
      this.playing = true;
      this.emit('playstate');

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {
          if (loadToken !== this.htmlLoadToken || this.nativeFallbackActive) return;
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
            loadToken !== this.htmlLoadToken ||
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
    this.stopSequencer();
    if (this.nativeFallbackActive) {
      nativeAudioPause();
    } else if (this.htmlAudio) {
      this.htmlAudio.pause();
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
    if (this.nativeFallbackActive) {
      nativeAudioSeek(clamped);
    } else if (this.currentTrack?.localObjectUrl && this.htmlAudio) {
      try {
        this.htmlAudio.currentTime = clamped;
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
    if (this.currentTrack?.localObjectUrl && this.htmlAudio) {
      const t = this.htmlAudio.currentTime;
      if (Number.isFinite(t)) return t;
    } else if (this.playing && this.lastTickPerf > 0) {
      const elapsed = Math.max(0, (performance.now() - this.lastTickPerf) / 1000);
      return Math.min(this.duration, this.currentTime + elapsed);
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
