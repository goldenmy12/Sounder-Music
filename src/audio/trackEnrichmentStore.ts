/**
 * Offline-first Track Metadata & Danceability Enrichment Store.
 *
 * Enriches tracks with:
 *  - Real album release year (when missing from local audio tags)
 *  - Real primary genre (when missing or generic)
 *  - Real danceability score (0..100) via MusicBrainz + AcousticBrainz online APIs
 *  - Calibrated offline-safe fallback when offline or when AcousticBrainz lacks an entry
 *
 * Uses a singleton IndexedDB connection + in-memory cache + in-flight deduplication
 * so repeated lookups never block rendering or spam the network.
 */

import { optimizeCoverBlobToDataUrl } from './metadataParser';

export interface TrackEnrichmentRecord {
  cacheKey: string;
  year?: number;
  genre?: string;
  bpm?: number;
  danceability?: number; // 0..100
  danceabilitySource: 'acousticbrainz' | 'genre-calibrated';
  coverDataUrl?: string;
  coverSource?: 'itunes' | 'coverartarchive';
  fetchedAtIso: string;
}

const DB_NAME = 'sounder_track_enrichment_v1';
const DB_VERSION = 1;
const STORE_NAME = 'track_enrichment';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 60; // 60 days

let enrichmentDbPromise: Promise<IDBDatabase> | null = null;
const memoryCache = new Map<string, TrackEnrichmentRecord>();
const albumCoverCache = new Map<string, { dataUrl: string; source: 'itunes' | 'coverartarchive' }>();
const inFlightMap = new Map<string, Promise<TrackEnrichmentRecord | null>>();

export function normalizeEnrichmentKey(artist: string, title: string, album?: string): string {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const a = norm(artist || '');
  const t = norm(title || '');
  const alb = norm(album || '');
  return `${a}::${t}::${alb}`;
}

function openEnrichmentDb(): Promise<IDBDatabase> {
  if (enrichmentDbPromise) return enrichmentDbPromise;
  enrichmentDbPromise = new Promise((resolve, reject) => {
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
        enrichmentDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      enrichmentDbPromise = null;
      reject(req.error);
    };
  });
  return enrichmentDbPromise;
}

async function readFromDb(cacheKey: string): Promise<TrackEnrichmentRecord | null> {
  const mem = memoryCache.get(cacheKey);
  if (mem) return mem;
  try {
    const db = await openEnrichmentDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(cacheKey);
      req.onsuccess = () => {
        const record = (req.result as TrackEnrichmentRecord | undefined) ?? null;
        if (record) memoryCache.set(cacheKey, record);
        resolve(record);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeToDb(record: TrackEnrichmentRecord): Promise<void> {
  memoryCache.set(record.cacheKey, record);
  try {
    const db = await openEnrichmentDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Keep memory cache even if IDB quota fails
  }
}

/**
 * Calibrated offline fallback danceability (0..100) based on real genre, BPM, and track duration.
 */
export function computeCalibratedDanceability(
  genre: string,
  bpm?: number,
  durationSec?: number
): number {
  const g = (genre || '').toLowerCase();
  let base = 56;

  if (/(dance|disco|house|edm|club|funk|baile|reggaeton|afrobeat|electro|techno|synthpop)/.test(g)) {
    base = 84;
  } else if (/(pop|hip[- ]?hop|rap|trap|r&b|rnb|soul|k-?pop|j-?pop|latin|samba|pagode|axé|forró|mpb|reggae|ska)/.test(g)) {
    base = 73;
  } else if (/(indie|rock|alt|punk|grunge|blues|country|jazz|bossa)/.test(g)) {
    base = 54;
  } else if (/(metal|hardcore|thrash|death|doom|industrial)/.test(g)) {
    base = 44;
  } else if (/(ambient|clássic|classic|orchestra|piano|instrumental|acoustic|folk|soundtrack|lo-?fi|drone)/.test(g)) {
    base = 34;
  }

  if (bpm && bpm >= 60 && bpm <= 200) {
    // Sweet spot for human dance groove is ~95-132 BPM
    const distFromSweetSpot = Math.abs(bpm - 116);
    const bpmAdj = Math.round(Math.max(-10, Math.min(10, 10 - distFromSweetSpot * 0.28)));
    base += bpmAdj;
  } else if (durationSec && durationSec > 0) {
    // Very long ambient/prog tracks (>7 min) tend to be less dance-oriented
    if (durationSec > 420) base -= 8;
    else if (durationSec >= 150 && durationSec <= 250) base += 3;
  }

  return Math.max(15, Math.min(96, Math.round(base)));
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5500): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function cleanQueryText(str: string): string {
  return str
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?|remaster(ed)?|deluxe|version|radio edit|explicit)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseValidYear(raw?: string | number | null): number | undefined {
  if (typeof raw === 'number') {
    return raw >= 1900 && raw <= 2035 ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const m = raw.match(/\b(19\d{2}|20[0-3]\d)\b/);
    if (m) {
      const y = Number(m[1]);
      if (y >= 1900 && y <= 2035) return y;
    }
  }
  return undefined;
}

interface ItunesResultItem {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
}

async function fetchImageBlobAsDataUrl(url: string, timeoutMs = 6500): Promise<string | undefined> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.size < 400) return undefined;
    const optimized = await optimizeCoverBlobToDataUrl(blob);
    return optimized || undefined;
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

async function queryItunesTrackMeta(
  artist: string,
  title: string,
  album?: string
): Promise<{ year?: number; genre?: string; artworkUrl?: string } | null> {
  const cleanArtist = cleanQueryText(artist);
  const cleanTitle = cleanQueryText(title);
  const cleanAlbum = cleanQueryText(album || '');
  if (!cleanTitle && !cleanAlbum) return null;
  const term =
    cleanArtist && cleanArtist.toLowerCase() !== 'artista desconhecido'
      ? `${cleanArtist} ${cleanTitle || cleanAlbum}`
      : cleanTitle || cleanAlbum;
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=5`;
  const data = await fetchJsonWithTimeout<{ results?: ItunesResultItem[] }>(url, 5000);
  const items = data?.results ?? [];
  if (items.length === 0) return null;

  const normTitle = cleanTitle.toLowerCase();
  const normArtist = cleanArtist.toLowerCase();

  // Prefer best match by title + artist
  const best =
    items.find((it) => {
      const t = (it.trackName ?? '').toLowerCase();
      const a = (it.artistName ?? '').toLowerCase();
      return (
        (t.includes(normTitle) || normTitle.includes(t)) &&
        (!normArtist ||
          normArtist === 'artista desconhecido' ||
          a.includes(normArtist) ||
          normArtist.includes(a))
      );
    }) ?? items[0];

  const year = parseValidYear(best.releaseDate);
  const genre = best.primaryGenreName?.trim() || undefined;
  const artworkUrl = best.artworkUrl100
    ? best.artworkUrl100.replace(/100x100bb/i, '1200x1200bb')
    : undefined;
  return year || genre || artworkUrl ? { year, genre, artworkUrl } : null;
}

interface MusicBrainzRecording {
  id?: string;
  title?: string;
  'first-release-date'?: string;
  tags?: Array<{ name?: string; count?: number }>;
  releases?: Array<{ id?: string; date?: string }>;
}

interface AcousticBrainzHighLevel {
  highlevel?: {
    danceability?: {
      all?: {
        danceable?: number;
      };
      probability?: number;
      value?: string;
    };
  };
}

interface AcousticBrainzLowLevel {
  rhythm?: {
    bpm?: number;
  };
}

async function queryMusicBrainzAndAcousticBrainz(
  artist: string,
  title: string
): Promise<{
  year?: number;
  genre?: string;
  danceability?: number;
  bpm?: number;
  releaseId?: string;
} | null> {
  const cleanTitle = cleanQueryText(title);
  const cleanArtist = cleanQueryText(artist);
  if (!cleanTitle) return null;

  const hasArtist = Boolean(cleanArtist && cleanArtist.toLowerCase() !== 'artista desconhecido');
  const query = hasArtist
    ? `recording:"${cleanTitle.replace(/"/g, '')}" AND artist:"${cleanArtist.replace(/"/g, '')}"`
    : `recording:"${cleanTitle.replace(/"/g, '')}"`;

  const mbUrl = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(query)}&fmt=json&limit=3`;
  const mbData = await fetchJsonWithTimeout<{ recordings?: MusicBrainzRecording[] }>(mbUrl, 5500);
  const recs = mbData?.recordings ?? [];
  if (recs.length === 0) return null;

  const primary = recs[0];
  let year = parseValidYear(primary['first-release-date']);
  let releaseId: string | undefined;
  if (primary.releases) {
    for (const rel of primary.releases) {
      if (!releaseId && rel.id) releaseId = rel.id;
      const y = parseValidYear(rel.date);
      if (y && (!year || y < year)) year = y;
    }
  }

  let genre: string | undefined;
  if (primary.tags && primary.tags.length > 0) {
    const topTag = [...primary.tags]
      .filter((t) => t.name && t.name.length >= 2 && t.name.length <= 28)
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0];
    if (topTag?.name) {
      genre = topTag.name.replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
  }

  let danceability: number | undefined;
  let bpm: number | undefined;

  // Try AcousticBrainz high-level danceability for up to 2 candidate MBIDs
  for (const rec of recs.slice(0, 2)) {
    if (!rec.id) continue;
    const abHigh = await fetchJsonWithTimeout<AcousticBrainzHighLevel>(
      `https://acousticbrainz.org/api/v1/${encodeURIComponent(rec.id)}/high-level`,
      4500
    );
    const danceProb = abHigh?.highlevel?.danceability?.all?.danceable;
    if (typeof danceProb === 'number' && Number.isFinite(danceProb)) {
      danceability = Math.max(8, Math.min(98, Math.round(danceProb * 100)));
    } else if (abHigh?.highlevel?.danceability?.value) {
      const prob = abHigh.highlevel.danceability.probability ?? 0.65;
      const isDance = abHigh.highlevel.danceability.value === 'danceable';
      danceability = Math.max(8, Math.min(98, Math.round((isDance ? prob : 1 - prob) * 100)));
    }

    if (danceability !== undefined) {
      // Optional low-level BPM lookup if AcousticBrainz had the track
      const abLow = await fetchJsonWithTimeout<AcousticBrainzLowLevel>(
        `https://acousticbrainz.org/api/v1/${encodeURIComponent(rec.id)}/low-level`,
        3500
      );
      const rawBpm = abLow?.rhythm?.bpm;
      if (typeof rawBpm === 'number' && rawBpm >= 50 && rawBpm <= 220) {
        bpm = Math.round(rawBpm);
      }
      break;
    }
  }

  return year || genre || danceability !== undefined || bpm !== undefined || releaseId
    ? { year, genre, danceability, bpm, releaseId }
    : null;
}

export interface TrackEnrichmentInput {
  title: string;
  artist: string;
  album?: string;
  genre?: string;
  releaseYear?: number;
  durationSec?: number;
  hasCover?: boolean;
}

export async function enrichTrackMetadataOfflineFirst(
  input: TrackEnrichmentInput,
  forceRefresh = false
): Promise<TrackEnrichmentRecord | null> {
  const cacheKey = normalizeEnrichmentKey(input.artist, input.title, input.album);
  const albumCoverKey = normalizeEnrichmentKey(input.artist, '', input.album || input.title);
  if (!input.title.trim()) return null;

  if (!forceRefresh) {
    const cached = await readFromDb(cacheKey);
    if (cached) {
      const age = Date.now() - new Date(cached.fetchedAtIso).getTime();
      const needsCoverFetch = input.hasCover === false && !cached.coverDataUrl;
      if (age < CACHE_TTL_MS && !needsCoverFetch) {
        if (cached.coverDataUrl && cached.coverSource) {
          albumCoverCache.set(albumCoverKey, {
            dataUrl: cached.coverDataUrl,
            source: cached.coverSource,
          });
        }
        return cached;
      }
    }
  }

  const existingPromise = inFlightMap.get(cacheKey);
  if (existingPromise) return existingPromise;

  const job = (async (): Promise<TrackEnrichmentRecord | null> => {
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (!isOnline) {
      const fallbackDance = computeCalibratedDanceability(
        input.genre || 'Alternativo',
        undefined,
        input.durationSec
      );
      const cachedAlbumCover = albumCoverCache.get(albumCoverKey);
      return {
        cacheKey,
        year: input.releaseYear && input.releaseYear >= 1900 ? input.releaseYear : undefined,
        genre: input.genre || undefined,
        danceability: fallbackDance,
        danceabilitySource: 'genre-calibrated',
        coverDataUrl: cachedAlbumCover?.dataUrl,
        coverSource: cachedAlbumCover?.source,
        fetchedAtIso: new Date().toISOString(),
      };
    }

    const [itunesRes, mbRes] = await Promise.all([
      queryItunesTrackMeta(input.artist, input.title, input.album),
      queryMusicBrainzAndAcousticBrainz(input.artist, input.title),
    ]);

    const resolvedYear =
      (input.releaseYear && input.releaseYear >= 1900 && input.releaseYear <= 2035
        ? input.releaseYear
        : undefined) ??
      itunesRes?.year ??
      mbRes?.year;

    const hasLocalGenre = Boolean(
      input.genre &&
        input.genre.trim() &&
        input.genre.trim().toLowerCase() !== 'alternativo' &&
        input.genre.trim().toLowerCase() !== 'unknown'
    );
    const resolvedGenre = hasLocalGenre
      ? input.genre!.trim()
      : itunesRes?.genre ?? mbRes?.genre ?? (input.genre?.trim() || undefined);

    const hasRealDanceability = typeof mbRes?.danceability === 'number';
    const resolvedDanceability = hasRealDanceability
      ? mbRes!.danceability!
      : computeCalibratedDanceability(
          resolvedGenre || input.genre || 'Alternativo',
          mbRes?.bpm,
          input.durationSec
        );

    // Fetch missing cover art (iTunes HD Artwork -> Cover Art Archive fallback) & optimize for offline cache
    let coverDataUrl: string | undefined;
    let coverSource: 'itunes' | 'coverartarchive' | undefined;
    if (input.hasCover === false) {
      const cachedAlbumCover = albumCoverCache.get(albumCoverKey);
      if (cachedAlbumCover) {
        coverDataUrl = cachedAlbumCover.dataUrl;
        coverSource = cachedAlbumCover.source;
      } else {
        if (itunesRes?.artworkUrl) {
          const dataUrl = await fetchImageBlobAsDataUrl(itunesRes.artworkUrl, 6000);
          if (dataUrl) {
            coverDataUrl = dataUrl;
            coverSource = 'itunes';
          }
        }
        if (!coverDataUrl && mbRes?.releaseId) {
          const caaUrl = `https://coverartarchive.org/release/${encodeURIComponent(mbRes.releaseId)}/front-500`;
          const dataUrl = await fetchImageBlobAsDataUrl(caaUrl, 6500);
          if (dataUrl) {
            coverDataUrl = dataUrl;
            coverSource = 'coverartarchive';
          }
        }
        if (coverDataUrl && coverSource) {
          albumCoverCache.set(albumCoverKey, { dataUrl: coverDataUrl, source: coverSource });
        }
      }
    }

    const record: TrackEnrichmentRecord = {
      cacheKey,
      year: resolvedYear,
      genre: resolvedGenre,
      bpm: mbRes?.bpm,
      danceability: resolvedDanceability,
      danceabilitySource: hasRealDanceability ? 'acousticbrainz' : 'genre-calibrated',
      coverDataUrl,
      coverSource,
      fetchedAtIso: new Date().toISOString(),
    };

    await writeToDb(record);
    return record;
  })();

  inFlightMap.set(cacheKey, job);
  try {
    return await job;
  } finally {
    inFlightMap.delete(cacheKey);
  }
}

/**
 * Background / manual batch enricher with gentle throttling so UI stays at 60fps
 * and public APIs (MusicBrainz/Cover Art Archive/iTunes) are never rate-limited.
 */
export async function enrichTracksBatch(
  tracks: Array<TrackEnrichmentInput & { id: string }>,
  onEnriched: (trackId: string, record: TrackEnrichmentRecord) => void,
  maxPerBatch = 18,
  options?: {
    forceRefresh?: boolean;
    onProgress?: (done: number, total: number, updated: number) => void;
  }
): Promise<{ done: number; updated: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { done: 0, updated: 0 };
  }
  const slice = tracks.slice(0, maxPerBatch);
  const total = slice.length;
  let done = 0;
  let updated = 0;
  options?.onProgress?.(0, total, 0);

  for (const item of slice) {
    try {
      const rec = await enrichTrackMetadataOfflineFirst(item, Boolean(options?.forceRefresh));
      if (rec) {
        onEnriched(item.id, rec);
        if (rec.coverDataUrl || rec.year || rec.genre) {
          updated += 1;
        }
      }
    } catch {
      // Ignore single-track enrichment errors silently
    }
    done += 1;
    options?.onProgress?.(done, total, updated);
    // Polite spacing between MusicBrainz/iTunes requests (~360ms)
    await new Promise<void>((r) => window.setTimeout(r, 360));
  }

  return { done, updated };
}

export interface OnlineMetadataCandidate {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
  coverThumbUrl?: string;
  coverFullUrl?: string;
  source: 'itunes' | 'musicbrainz';
}

/**
 * Interactive online metadata search for the manual Tag Editor.
 * Queries iTunes Search API first (fast, CORS-friendly, high-res 600x600 artwork + genre + year),
 * with MusicBrainz as a secondary fallback.
 */
export async function searchOnlineTrackMetadata(
  query: string
): Promise<OnlineMetadataCandidate[]> {
  const clean = query.trim();
  if (!clean) return [];

  const results: OnlineMetadataCandidate[] = [];

  // 1. iTunes Search API (fast, rich album art + exact genre/year)
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&media=music&entity=song&limit=10`,
      { signal: ctrl.signal }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          primaryGenreName?: string;
          releaseDate?: string;
          artworkUrl100?: string;
        }>;
      };
      for (const item of json.results ?? []) {
        if (!item.trackName || !item.artistName) continue;
        const yr = item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : 0;
        const thumb = item.artworkUrl100 || '';
        const full = thumb ? thumb.replace(/100x100bb/i, '1200x1200bb') : undefined;
        results.push({
          id: `it-${item.trackId ?? results.length}`,
          title: item.trackName.trim(),
          artist: item.artistName.trim(),
          album: (item.collectionName || 'Single').trim(),
          genre: (item.primaryGenreName || 'Alternativo').trim(),
          year: Number.isFinite(yr) && yr >= 1900 && yr <= 2035 ? yr : 0,
          coverThumbUrl: thumb || undefined,
          coverFullUrl: full,
          source: 'itunes',
        });
      }
    }
  } catch {
    // Fall through to MusicBrainz fallback
  }

  if (results.length > 0) return results;

  // 2. MusicBrainz fallback
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(
      `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(clean)}&fmt=json&limit=8`,
      {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        recordings?: Array<{
          id?: string;
          title?: string;
          'first-release-date'?: string;
          'artist-credit'?: Array<{ name?: string; joinphrase?: string }>;
          releases?: Array<{ id?: string; title?: string; date?: string }>;
          tags?: Array<{ name?: string; count?: number }>;
        }>;
      };
      for (const rec of json.recordings ?? []) {
        if (!rec.title) continue;
        const artistName =
          (rec['artist-credit'] ?? [])
            .map((a) => `${a.name ?? ''}${a.joinphrase ?? ''}`)
            .join('')
            .trim() || 'Artista desconhecido';
        const rel = rec.releases?.[0];
        const dateStr = rec['first-release-date'] || rel?.date || '';
        const yr = dateStr ? Number(dateStr.slice(0, 4)) : 0;
        const topTag = [...(rec.tags ?? [])].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0]?.name;
        const coverUrl = rel?.id
          ? `https://coverartarchive.org/release/${rel.id}/front-500`
          : undefined;
        results.push({
          id: `mb-${rec.id ?? results.length}`,
          title: rec.title.trim(),
          artist: artistName,
          album: (rel?.title || 'Single').trim(),
          genre: topTag ? topTag.trim() : 'Alternativo',
          year: Number.isFinite(yr) && yr >= 1900 && yr <= 2035 ? yr : 0,
          coverThumbUrl: coverUrl,
          coverFullUrl: coverUrl,
          source: 'musicbrainz',
        });
      }
    }
  } catch {
    // Offline or network blocked
  }

  return results;
}

/**
 * Downloads an online artwork URL and compresses it into a persistent offline Data URL.
 */
export async function fetchOnlineCoverAsDataUrl(url: string): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!blob || blob.size < 256) return undefined;
    return await optimizeCoverBlobToDataUrl(blob);
  } catch {
    return undefined;
  }
}

export interface OnlineAlbumCoverCandidate {
  id: string;
  title: string;
  artist: string;
  year: string;
  thumbUrl: string;
  fullUrl: string;
  source: 'itunes' | 'musicbrainz';
}

/**
 * Interactive online album cover search for AlbumDetailScreen.
 * Queries iTunes Albums API first (high-res 600x600) with MusicBrainz CoverArtArchive fallback.
 */
export async function searchOnlineAlbumCovers(
  query: string
): Promise<OnlineAlbumCoverCandidate[]> {
  const clean = query.trim();
  if (!clean) return [];

  const results: OnlineAlbumCoverCandidate[] = [];
  const seen = new Set<string>();

  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&media=music&entity=album&limit=12`,
      { signal: ctrl.signal }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{
          collectionId?: number;
          collectionName?: string;
          artistName?: string;
          releaseDate?: string;
          artworkUrl100?: string;
        }>;
      };
      for (const item of json.results ?? []) {
        const thumb = item.artworkUrl100 || '';
        if (!thumb) continue;
        const full = thumb.replace(/100x100bb/i, '1200x1200bb');
        if (seen.has(full)) continue;
        seen.add(full);
        results.push({
          id: `it-alb-${item.collectionId ?? results.length}`,
          title: (item.collectionName || clean).trim(),
          artist: (item.artistName || '').trim(),
          year: item.releaseDate ? item.releaseDate.slice(0, 4) : '',
          thumbUrl: thumb,
          fullUrl: full,
          source: 'itunes',
        });
      }
    }
  } catch {
    // Ignore transient network failures
  }

  if (results.length < 4) {
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch(
        `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(clean)}&fmt=json&limit=6`,
        { signal: ctrl.signal, headers: { Accept: 'application/json' } }
      );
      window.clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as {
          releases?: Array<{
            id?: string;
            title?: string;
            date?: string;
            'cover-art-archive'?: { front?: boolean };
            'artist-credit'?: Array<{ name?: string }>;
          }>;
        };
        for (const rel of json.releases ?? []) {
          if (!rel.id || !rel['cover-art-archive']?.front) continue;
          const full = `https://coverartarchive.org/release/${rel.id}/front-500`;
          if (seen.has(full)) continue;
          seen.add(full);
          results.push({
            id: `mb-alb-${rel.id}`,
            title: (rel.title || clean).trim(),
            artist: rel['artist-credit']?.[0]?.name?.trim() || '',
            year: rel.date ? rel.date.slice(0, 4) : '',
            thumbUrl: `https://coverartarchive.org/release/${rel.id}/front-250`,
            fullUrl: full,
            source: 'musicbrainz',
          });
        }
      }
    } catch {
      // Ignore transient fallback failures
    }
  }

  return results.slice(0, 12);
}


