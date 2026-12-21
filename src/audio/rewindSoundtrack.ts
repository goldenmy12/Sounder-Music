/**
 * The Rewind's soundtrack: excerpts of the person's own songs, crossfading as the chapters go by.
 *
 * It has its own two audio elements on purpose. Nothing here goes through the sound engine, so an
 * excerpt never counts as a play, never touches the queue and never moves the player's position.
 */
import type { Track } from '../types/music';
import { loadAudioBlob } from './libraryStore';
import { isNativeAndroidApp, prepareNativeAudioUrl } from './nativeBridge';

const VOLUME = 0.8;
const FADE_MS = 900;
/** Fast scrolling passes over chapters: only the one it settles on gets to play */
const SETTLE_MS = 380;
/** A file the WebView can't decode never advances; the next candidate takes over */
const STALL_MS = 3200;

interface Deck {
  audio: HTMLAudioElement;
  fadeTimer: number | null;
}

export class RewindSoundtrack {
  private decks: Deck[] = [0, 1].map(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = 0;
    return { audio, fadeTimer: null };
  });
  private active = 0;
  private token = 0;
  private settleTimer: number | null = null;
  private current: Track | null = null;
  private wanted: Track[] = [];
  private muted: boolean;
  private hidden = false;
  private disposed = false;
  private blobUrls = new Map<string, string>();
  private unplayable = new Set<string>();

  constructor(
    muted: boolean,
    private onChange: (track: Track | null) => void
  ) {
    this.muted = muted;
  }

  /** Asks for the first of these songs that can play. Repeating the current one changes nothing. */
  request(candidates: Track[], immediate = false): void {
    if (this.disposed || candidates.length === 0) return;
    this.wanted = candidates;
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer);
    this.settleTimer = null;
    if (this.muted || this.hidden) return;
    this.settleTimer = window.setTimeout(
      () => {
        this.settleTimer = null;
        void this.start(candidates);
      },
      immediate ? 0 : SETTLE_MS
    );
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.silence();
    else if (this.wanted.length > 0) this.request(this.wanted, true);
  }

  /** The app went to the background (or came back) */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) this.silence();
    else if (!this.muted && this.wanted.length > 0) this.request(this.wanted, true);
  }

  dispose(): void {
    this.disposed = true;
    this.token += 1;
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer);
    for (const deck of this.decks) {
      if (deck.fadeTimer !== null) window.clearInterval(deck.fadeTimer);
      deck.audio.pause();
      deck.audio.removeAttribute('src');
      deck.audio.load();
    }
    this.blobUrls.forEach((url) => URL.revokeObjectURL(url));
    this.blobUrls.clear();
  }

  private silence(): void {
    this.token += 1;
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer);
    this.settleTimer = null;
    this.decks.forEach((deck) => this.fade(deck, 0, 260));
    this.current = null;
    this.onChange(null);
  }

  private async start(candidates: Track[]): Promise<void> {
    const playable = candidates.filter((t) => !this.unplayable.has(t.id));
    if (playable.length === 0) return;
    if (this.current && this.current.id === playable[0].id) return;
    const token = ++this.token;
    for (const track of playable.slice(0, 4)) {
      const url = await this.resolveUrl(track);
      if (token !== this.token) return;
      if (!url) {
        this.unplayable.add(track.id);
        continue;
      }
      const ok = await this.playOn(this.decks[1 - this.active], track, url);
      if (token !== this.token) return;
      if (ok) {
        this.fade(this.decks[this.active], 0);
        this.active = 1 - this.active;
        this.fade(this.decks[this.active], VOLUME);
        this.current = track;
        this.onChange(track);
        return;
      }
      this.unplayable.add(track.id);
    }
  }

  private async resolveUrl(track: Track): Promise<string | null> {
    if (track.nativeUri && isNativeAndroidApp()) {
      return prepareNativeAudioUrl(track.nativeUri, track.id, track.formatLabel, true);
    }
    const known = this.blobUrls.get(track.id);
    if (known) return known;
    const blob = await loadAudioBlob(track.id);
    if (!blob || this.disposed) return null;
    const url = URL.createObjectURL(blob);
    this.blobUrls.set(track.id, url);
    return url;
  }

  /** Loads and starts a deck in silence; resolves once sound is really moving (or false). */
  private playOn(deck: Deck, track: Track, url: string): Promise<boolean> {
    const { audio } = deck;
    if (deck.fadeTimer !== null) window.clearInterval(deck.fadeTimer);
    deck.fadeTimer = null;
    audio.pause();
    audio.volume = 0;
    // Past the intro, where the song is already itself
    const at = Math.max(0, Math.min((track.durationSec || 0) * 0.32, 95));
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        audio.onerror = null;
        audio.ontimeupdate = null;
        if (!ok) audio.pause();
        resolve(ok);
      };
      const timer = window.setTimeout(() => finish(false), STALL_MS);
      audio.onloadedmetadata = () => {
        if (at > 0 && Number.isFinite(audio.duration) && at < audio.duration - 10) audio.currentTime = at;
      };
      audio.onended = () => {
        audio.currentTime = at < audio.duration - 10 ? at : 0;
        void audio.play().catch(() => undefined);
      };
      audio.onerror = () => finish(false);
      audio.ontimeupdate = () => {
        if (audio.currentTime > 0 && !audio.paused && audio.readyState >= 3) finish(true);
      };
      audio.src = url;
      audio.play().catch(() => finish(false));
    });
  }

  private fade(deck: Deck, to: number, ms = FADE_MS): void {
    if (deck.fadeTimer !== null) window.clearInterval(deck.fadeTimer);
    const from = deck.audio.volume;
    const startedAt = performance.now();
    deck.fadeTimer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - startedAt) / ms);
      deck.audio.volume = Math.max(0, Math.min(1, from + (to - from) * t));
      if (t < 1) return;
      if (deck.fadeTimer !== null) window.clearInterval(deck.fadeTimer);
      deck.fadeTimer = null;
      if (to === 0) deck.audio.pause();
    }, 40);
  }
}
