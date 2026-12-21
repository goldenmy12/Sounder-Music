/**
 * Offline-first Lyrics API & Cache Store (LRCLIB + lyrics.ovh fallback + IndexedDB).
 *
 * - Finds real synchronized `.lrc` files (and plain lyrics fallback) via LRCLIB public API.
 * - Stores the raw `.lrc` text + parsed lines in IndexedDB (`sounder_lyrics_v1`) so
 *   downloaded or imported lyrics run 100% offline on every future play.
 * - Persists per-track lyrics playback speed & time offset (`sounder_lyrics_sync_v1`)
 *   so users can fine-tune unsynchronized lyrics and keep their calibration offline.
 */

import type { LyricLine } from '../types/music';
import { hasLrcTimestamps, parseLyricsTextToLines } from './metadataParser';

export interface CachedLyricsRecord {
  cacheKey: string;
  artist: string;
  title: string;
  album?: string;
  rawLrc: string;
  lines: LyricLine[];
  synced: boolean;
  source: 'lrclib' | 'lyricsovh' | 'local' | 'manual';
  notFound?: boolean;
  fetchedAtIso: string;
}

export interface LyricsCandidate {
  id: string;
  trackName: string;
  artistName: string;
  albumName?: string;
  durationSec?: number;
  synced: boolean;
  rawLrc: string;
  source: 'lrclib' | 'lyricsovh';
}

export interface LyricsSyncSettings {
  speed: number; // 0.70 .. 1.30 (1.00 = normal)
  offsetSec: number; // -15.0 .. +15.0 (0 = no shift)
}

const DB_NAME = 'sounder_lyrics_v1';
const DB_VERSION = 1;
const STORE_NAME = 'lyrics_cache';
const SYNC_STORAGE_KEY = 'sounder_lyrics_sync_v1';
const NOT_FOUND_TTL_MS = 1000 * 60 * 60 * 24 * 7; // retry missing tracks after 7 days

let lyricsDbPromise: Promise<IDBDatabase> | null = null;
const memoryCache = new Map<string, CachedLyricsRecord>();
const inFlightMap = new Map<string, Promise<CachedLyricsRecord | null>>();

function cleanQueryText(str: string): string {
  return (str || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|remaster(ed)?|deluxe|version|radio edit|explicit|official|audio|video|hd|hq)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeLyricsKey(artist: string, title: string): string {
  const norm = (s: string) =>
    (s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${norm(artist)}::${norm(title)}`;
}

/* ============================================================================
 * PER-TRACK SPEED & OFFSET SETTINGS (LOCALSTORAGE)
 * ============================================================================ */
function readAllSyncSettings(): Record<string, LyricsSyncSettings> {
  try {
    const raw = window.localStorage.getItem(SYNC_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LyricsSyncSettings>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getLyricsSyncSettings(artist: string, title: string): LyricsSyncSettings {
  const key = normalizeLyricsKey(artist, title);
  const all = readAllSyncSettings();
  const found = all[key];
  if (!found) return { speed: 1, offsetSec: 0 };
  const speed =
    typeof found.speed === 'number' && Number.isFinite(found.speed)
      ? Math.max(0.7, Math.min(1.3, Math.round(found.speed * 100) / 100))
      : 1;
  const offsetSec =
    typeof found.offsetSec === 'number' && Number.isFinite(found.offsetSec)
      ? Math.max(-15, Math.min(15, Math.round(found.offsetSec * 10) / 10))
      : 0;
  return { speed, offsetSec };
}

export function saveLyricsSyncSettings(
  artist: string,
  title: string,
  settings: LyricsSyncSettings
): void {
  try {
    const key = normalizeLyricsKey(artist, title);
    const all = readAllSyncSettings();
    const speed = Math.max(0.7, Math.min(1.3, Math.round(settings.speed * 100) / 100));
    const offsetSec = Math.max(-15, Math.min(15, Math.round(settings.offsetSec * 10) / 10));
    if (speed === 1 && offsetSec === 0) {
      delete all[key];
    } else {
      all[key] = { speed, offsetSec };
    }
    window.localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota issues
  }
}

/* ============================================================================
 * INDEXEDDB OFFLINE CACHE
 * ============================================================================ */
function openLyricsDb(): Promise<IDBDatabase> {
  if (lyricsDbPromise) return lyricsDbPromise;
  lyricsDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        lyricsDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      lyricsDbPromise = null;
      reject(req.error);
    };
  });
  return lyricsDbPromise;
}

async function readLyricsFromDb(cacheKey: string): Promise<CachedLyricsRecord | null> {
  const mem = memoryCache.get(cacheKey);
  if (mem) return mem;
  try {
    const db = await openLyricsDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(cacheKey);
      req.onsuccess = () => {
        const record = (req.result as CachedLyricsRecord | undefined) ?? null;
        if (record) memoryCache.set(cacheKey, record);
        resolve(record);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeLyricsToDb(record: CachedLyricsRecord): Promise<void> {
  memoryCache.set(record.cacheKey, record);
  try {
    const db = await openLyricsDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Keep memory cache even if IndexedDB fails
  }
}

export async function getCachedLyrics(
  artist: string,
  title: string
): Promise<CachedLyricsRecord | null> {
  const key = normalizeLyricsKey(artist, title);
  return readLyricsFromDb(key);
}

export async function saveLyricsToOfflineCache(
  artist: string,
  title: string,
  album: string | undefined,
  rawLrc: string,
  durationSec: number,
  source: CachedLyricsRecord['source']
): Promise<CachedLyricsRecord> {
  const cacheKey = normalizeLyricsKey(artist, title);
  const synced = hasLrcTimestamps(rawLrc);
  const lines = parseLyricsTextToLines(rawLrc, durationSec);
  const record: CachedLyricsRecord = {
    cacheKey,
    artist,
    title,
    album,
    rawLrc,
    lines,
    synced,
    source,
    notFound: lines.length === 0,
    fetchedAtIso: new Date().toISOString(),
  };
  await writeLyricsToDb(record);
  return record;
}

export function formatLinesToLrc(lines: LyricLine[]): string {
  return lines
    .map((line) => {
      const mins = Math.floor(line.timeSec / 60);
      const secs = Math.floor(line.timeSec % 60);
      const hundredths = Math.round((line.timeSec - Math.floor(line.timeSec)) * 100);
      const mm = String(mins).padStart(2, '0');
      const ss = String(secs).padStart(2, '0');
      const xx = String(Math.min(99, Math.max(0, hundredths))).padStart(2, '0');
      return `[${mm}:${ss}.${xx}] ${line.text}`;
    })
    .join('\n');
}

/* ============================================================================
 * ONLINE LYRICS API (LRCLIB + LYRICS.OVH FALLBACK)
 * ============================================================================ */
interface LrcLibItem {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6500): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function lrcItemToCandidate(item: LrcLibItem, fallbackIdx: number): LyricsCandidate | null {
  const syncedRaw = (item.syncedLyrics || '').trim();
  const plainRaw = (item.plainLyrics || '').trim();
  const rawLrc = syncedRaw || plainRaw;
  if (!rawLrc) return null;
  return {
    id: `lrclib-${item.id ?? fallbackIdx}`,
    trackName: item.trackName || 'Sem título',
    artistName: item.artistName || 'Artista desconhecido',
    albumName: item.albumName || undefined,
    durationSec: typeof item.duration === 'number' ? Math.round(item.duration) : undefined,
    synced: Boolean(syncedRaw && hasLrcTimestamps(syncedRaw)),
    rawLrc,
    source: 'lrclib',
  };
}

function scoreCandidate(
  candidate: LyricsCandidate,
  targetArtist: string,
  targetTitle: string,
  targetDurationSec?: number
): number {
  let score = 0;
  if (candidate.synced) score += 45;

  const normArtist = cleanQueryText(targetArtist).toLowerCase();
  const normTitle = cleanQueryText(targetTitle).toLowerCase();
  const candArtist = cleanQueryText(candidate.artistName).toLowerCase();
  const candTitle = cleanQueryText(candidate.trackName).toLowerCase();

  if (normTitle && candTitle === normTitle) score += 35;
  else if (normTitle && (candTitle.includes(normTitle) || normTitle.includes(candTitle))) score += 20;

  if (normArtist && normArtist !== 'artista desconhecido') {
    if (candArtist === normArtist) score += 30;
    else if (candArtist.includes(normArtist) || normArtist.includes(candArtist)) score += 16;
  }

  if (targetDurationSec && targetDurationSec > 10 && candidate.durationSec) {
    const diff = Math.abs(candidate.durationSec - targetDurationSec);
    if (diff <= 3) score += 25;
    else if (diff <= 8) score += 15;
    else if (diff <= 15) score += 6;
    else if (diff > 45) score -= 18;
  }

  return score;
}

export async function searchOnlineLyricsCandidates(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LyricsCandidate[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return [];
  }

  const cleanArtist = cleanQueryText(artist);
  const cleanTitle = cleanQueryText(title);
  const isUnknownArtist = !cleanArtist || cleanArtist.toLowerCase() === 'artista desconhecido';
  if (!cleanTitle && isUnknownArtist) return [];

  const params = new URLSearchParams();
  if (cleanTitle) params.set('track_name', cleanTitle);
  if (!isUnknownArtist) params.set('artist_name', cleanArtist);

  let results = await fetchJsonWithTimeout<LrcLibItem[]>(
    `https://lrclib.net/api/search?${params.toString()}`,
    7000
  );

  // Broad fallback query if structured search returned nothing
  if ((!results || results.length === 0) && cleanTitle) {
    const q = isUnknownArtist ? cleanTitle : `${cleanArtist} ${cleanTitle}`;
    results = await fetchJsonWithTimeout<LrcLibItem[]>(
      `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`,
      7000
    );
  }

  const candidates: LyricsCandidate[] = [];
  const seen = new Set<string>();

  if (Array.isArray(results)) {
    results.forEach((item, idx) => {
      const cand = lrcItemToCandidate(item, idx);
      if (!cand) return;
      const dedupeKey = `${cand.synced ? 'S' : 'P'}-${cand.durationSec ?? 0}-${cand.rawLrc.slice(0, 60)}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      candidates.push(cand);
    });
  }

  // Secondary fallback: lyrics.ovh (plain text lyrics) when LRCLIB has no matches
  if (candidates.length === 0 && !isUnknownArtist && cleanTitle) {
    const ovh = await fetchJsonWithTimeout<{ lyrics?: string }>(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`,
      5500
    );
    const plain = ovh?.lyrics?.trim();
    if (plain && plain.length > 20) {
      candidates.push({
        id: 'lyricsovh-0',
        trackName: cleanTitle,
        artistName: cleanArtist,
        durationSec: durationSec ? Math.round(durationSec) : undefined,
        synced: false,
        rawLrc: plain,
        source: 'lyricsovh',
      });
    }
  }

  return candidates.sort(
    (a, b) =>
      scoreCandidate(b, artist, title, durationSec) -
      scoreCandidate(a, artist, title, durationSec)
  );
}

/**
 * Offline-first lyrics resolver:
 * 1. Returns locally cached IndexedDB lyrics immediately (works 100% offline).
 * 2. When online and uncached (or forceRefresh=true), queries LRCLIB `/api/get` then `/api/search`
 *    (and lyrics.ovh fallback), caches the `.lrc` locally in IndexedDB, and returns the parsed lines.
 */
export async function fetchAndCacheLyrics(
  track: {
    artist: string;
    title: string;
    album?: string;
    durationSec: number;
  },
  options?: { forceRefresh?: boolean }
): Promise<CachedLyricsRecord | null> {
  const cacheKey = normalizeLyricsKey(track.artist, track.title);
  if (!track.title.trim()) return null;

  if (!options?.forceRefresh) {
    const cached = await readLyricsFromDb(cacheKey);
    if (cached) {
      if (!cached.notFound && cached.lines.length > 0) {
        return cached;
      }
      if (cached.notFound) {
        const ageMs = Date.now() - new Date(cached.fetchedAtIso).getTime();
        if (Number.isFinite(ageMs) && ageMs < NOT_FOUND_TTL_MS) {
          return null;
        }
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const existingPromise = inFlightMap.get(cacheKey);
  if (existingPromise && !options?.forceRefresh) {
    return existingPromise;
  }

  const promise = (async (): Promise<CachedLyricsRecord | null> => {
    try {
      const cleanArtist = cleanQueryText(track.artist);
      const cleanTitle = cleanQueryText(track.title);
      const cleanAlbum = cleanQueryText(track.album || '');
      const isUnknownArtist = !cleanArtist || cleanArtist.toLowerCase() === 'artista desconhecido';

      // Step 1: Try LRCLIB exact match `/api/get` (fast and accurate for `.lrc`)
      if (!isUnknownArtist && cleanTitle) {
        const params = new URLSearchParams({
          track_name: cleanTitle,
          artist_name: cleanArtist,
        });
        if (cleanAlbum && cleanAlbum.toLowerCase() !== 'biblioteca local') {
          params.set('album_name', cleanAlbum);
        }
        if (track.durationSec > 10) {
          params.set('duration', String(Math.round(track.durationSec)));
        }

        const exact = await fetchJsonWithTimeout<LrcLibItem>(
          `https://lrclib.net/api/get?${params.toString()}`,
          5500
        );
        if (exact && !exact.instrumental) {
          const candidate = lrcItemToCandidate(exact, 0);
          if (candidate && candidate.synced) {
            return await saveLyricsToOfflineCache(
              track.artist,
              track.title,
              track.album,
              candidate.rawLrc,
              track.durationSec,
              'lrclib'
            );
          }
          // If exact match only had plain lyrics, still check `/api/search` to see if a synced LRC exists
          if (candidate) {
            const searchCandidates = await searchOnlineLyricsCandidates(
              track.artist,
              track.title,
              track.durationSec
            );
            const bestSynced = searchCandidates.find((c) => c.synced);
            const chosen = bestSynced ?? candidate;
            return await saveLyricsToOfflineCache(
              track.artist,
              track.title,
              track.album,
              chosen.rawLrc,
              track.durationSec,
              chosen.source
            );
          }
        }
      }

      // Step 2: Ranked search on LRCLIB + lyrics.ovh fallback
      const candidates = await searchOnlineLyricsCandidates(
        track.artist,
        track.title,
        track.durationSec
      );
      if (candidates.length > 0) {
        const best = candidates[0];
        return await saveLyricsToOfflineCache(
          track.artist,
          track.title,
          track.album,
          best.rawLrc,
          track.durationSec,
          best.source
        );
      }

      // Store negative cache entry so we don't repeatedly query missing local instrumentals
      const notFoundRecord: CachedLyricsRecord = {
        cacheKey,
        artist: track.artist,
        title: track.title,
        album: track.album,
        rawLrc: '',
        lines: [],
        synced: false,
        source: 'lrclib',
        notFound: true,
        fetchedAtIso: new Date().toISOString(),
      };
      await writeLyricsToDb(notFoundRecord);
      return null;
    } finally {
      inFlightMap.delete(cacheKey);
    }
  })();

  inFlightMap.set(cacheKey, promise);
  return promise;
}
