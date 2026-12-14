import { loadAudioBlob } from './libraryStore';
import { prepareNativeAudioUrl } from './nativeBridge';
import { predecodeCoverUrl } from '../components/CoverArt';
import type { Track } from '../types/music';

export interface LookaheadCacheEntry {
  trackId: string;
  audioUrl: string | null;
  durationSec: number;
  coverUrl: string;
  coverDecoded: boolean;
  title: string;
  artist: string;
  album: string;
  genre: string;
  formatLabel: string;
  lastUsed: number;
}

const MAX_LOOKAHEAD_ENTRIES = 24;
const LOOKAHEAD_TRACK_COUNT = 3;

const lookaheadLru = new Map<string, LookaheadCacheEntry>();
const inFlightResolutions = new Map<string, Promise<string | null>>();

function touchLru(key: string, entry: LookaheadCacheEntry): LookaheadCacheEntry {
  entry.lastUsed = Date.now();
  lookaheadLru.delete(key);
  lookaheadLru.set(key, entry);
  while (lookaheadLru.size > MAX_LOOKAHEAD_ENTRIES) {
    const oldestKey = lookaheadLru.keys().next().value;
    if (oldestKey === undefined) break;
    lookaheadLru.delete(oldestKey);
  }
  return entry;
}

export function getLookaheadEntry(trackId: string): LookaheadCacheEntry | null {
  if (!trackId) return null;
  const entry = lookaheadLru.get(trackId);
  if (!entry) return null;
  return touchLru(trackId, entry);
}

export function getLookaheadAudioUrl(trackId: string): string | null {
  const entry = getLookaheadEntry(trackId);
  return entry?.audioUrl ?? null;
}

export function seedLookaheadEntry(track: Track, audioUrl?: string | null): void {
  const existing = lookaheadLru.get(track.id);
  const resolvedUrl =
    audioUrl ??
    existing?.audioUrl ??
    (track.nativeUri && track.localObjectUrl?.endsWith('.audio')
      ? null
      : track.localObjectUrl ?? null);

  touchLru(track.id, {
    trackId: track.id,
    audioUrl: resolvedUrl,
    durationSec: track.durationSec,
    coverUrl: track.coverUrl,
    coverDecoded: existing?.coverDecoded ?? false,
    title: track.title,
    artist: track.artist,
    album: track.album,
    genre: track.genre,
    formatLabel: track.formatLabel,
    lastUsed: Date.now(),
  });
}

export function evictLookaheadEntry(trackId: string): void {
  lookaheadLru.delete(trackId);
}

function scheduleIdlePreload(cb: () => void, timeoutMs = 450): () => void {
  const win = window as unknown as {
    requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(cb, { timeout: timeoutMs });
    return () => win.cancelIdleCallback?.(id);
  }
  const timer = window.setTimeout(cb, 120);
  return () => window.clearTimeout(timer);
}

async function resolveTrackAudioUrlCached(
  track: Track,
  isNativeAndroid: boolean
): Promise<string | null> {
  const cached = getLookaheadAudioUrl(track.id);
  if (cached) return cached;

  const isStaleLegacy = Boolean(
    track.nativeUri && track.localObjectUrl?.endsWith('.audio')
  );
  if (track.localObjectUrl && !isStaleLegacy) {
    seedLookaheadEntry(track, track.localObjectUrl);
    return track.localObjectUrl;
  }

  const pending = inFlightResolutions.get(track.id);
  if (pending) return pending;

  const work = (async (): Promise<string | null> => {
    try {
      if (track.nativeUri && isNativeAndroid) {
        const url = await prepareNativeAudioUrl(
          track.nativeUri,
          track.id,
          track.formatLabel
        );
        if (url) {
          seedLookaheadEntry(track, url);
          return url;
        }
        return null;
      }

      const blob = await loadAudioBlob(track.id);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      seedLookaheadEntry(track, url);
      return url;
    } catch {
      return null;
    } finally {
      inFlightResolutions.delete(track.id);
    }
  })();

  inFlightResolutions.set(track.id, work);
  return work;
}

export interface ScheduleLookaheadOptions {
  isNativeAndroid: boolean;
  shouldPreloadAudio: boolean;
  onAudioUrlResolved?: (trackId: string, url: string) => void;
  onImmediateNextReady?: (track: Track) => void;
}

/**
 * Schedules idle background preloading of cover bitmaps, metadata, duration,
 * and audio URLs/blobs for the next 3 tracks in the queue into the in-memory LRU cache.
 */
export function scheduleQueueLookahead(
  queue: Track[],
  currentTrackId: string,
  options: ScheduleLookaheadOptions
): () => void {
  if (!currentTrackId || queue.length <= 1) {
    return () => undefined;
  }

  const idx = queue.findIndex((t) => t.id === currentTrackId);
  if (idx === -1) return () => undefined;

  const targets: Track[] = [];
  const seenIds = new Set<string>([currentTrackId]);
  const limit = Math.min(LOOKAHEAD_TRACK_COUNT, queue.length - 1);

  for (let offset = 1; offset <= limit; offset += 1) {
    const candidate = queue[(idx + offset) % queue.length];
    if (candidate && !seenIds.has(candidate.id)) {
      seenIds.add(candidate.id);
      targets.push(candidate);
    }
  }

  if (targets.length === 0) return () => undefined;

  let cancelled = false;
  let cancelStepIdle: (() => void) | null = null;

  const processNext = (cursor: number) => {
    if (cancelled || cursor >= targets.length) return;

    const target = targets[cursor];
    // Store track metadata + duration immediately into the LRU cache
    seedLookaheadEntry(target);

    const runStep = async () => {
      if (cancelled) return;

      // 1. Pre-decode album artwork bitmap off-thread / off-frame
      if (target.coverUrl) {
        const decoded = await predecodeCoverUrl(target.coverUrl);
        if (cancelled) return;
        const entry = lookaheadLru.get(target.id);
        if (entry) entry.coverDecoded = decoded;
      }

      // 2. Preload audio URL / IndexedDB blob into LRU cache so Next is instant
      if (options.shouldPreloadAudio) {
        const url = await resolveTrackAudioUrlCached(target, options.isNativeAndroid);
        if (cancelled) return;
        if (url) {
          if (target.localObjectUrl !== url) {
            options.onAudioUrlResolved?.(target.id, url);
          }
          if (cursor === 0) {
            const hydrated: Track =
              target.localObjectUrl === url ? target : { ...target, localObjectUrl: url };
            options.onImmediateNextReady?.(hydrated);
          }
        }
      }

      if (!cancelled && cursor + 1 < targets.length) {
        cancelStepIdle = scheduleIdlePreload(() => processNext(cursor + 1), 650);
      }
    };

    void runStep();
  };

  cancelStepIdle = scheduleIdlePreload(() => processNext(0), 500);

  return () => {
    cancelled = true;
    cancelStepIdle?.();
    cancelStepIdle = null;
  };
}
