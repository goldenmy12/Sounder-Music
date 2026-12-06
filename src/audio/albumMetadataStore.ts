const ALBUM_DB_NAME = 'sounder_music_album_cache_v1';
const ALBUM_STORE_NAME = 'albums';

export interface OfficialAlbumTrack {
  trackNumber: number;
  title: string;
  artist: string;
  durationSec?: number;
}

export interface CachedAlbumTracklist {
  albumKey: string;
  title: string;
  artist: string;
  officialTracks: OfficialAlbumTrack[];
  source: string;
  fetchedAt: number;
}

function normalizeStr(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips common remaster / feat / deluxe suffixes and leading track numbers
 * so fuzzy matching between local files and official album tracklists is accurate.
 */
function normalizeTrackTitleForMatch(raw: string): string {
  const withoutExt = raw.replace(/\.(mp3|flac|wav|m4a|ogg|opus|aac)$/i, '');
  const withoutPrefix = withoutExt.replace(/^\s*\d{1,2}\s*[-._)]\s*/, '');
  const withoutParens = withoutPrefix
    .replace(/\((?:feat\.?|ft\.?|remaster(?:ed)?|deluxe|bonus|explicit|clean|official|radio edit|live|acoustic|version|edit)[^)]*\)/gi, '')
    .replace(/\[(?:feat\.?|ft\.?|remaster(?:ed)?|deluxe|bonus|explicit|clean|official)[^\]]*\]/gi, '');
  const withoutFeatTail = withoutParens.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '');
  return normalizeStr(withoutFeatTail);
}

function buildAlbumKey(artist: string, albumTitle: string): string {
  return `${normalizeStr(artist)}::${normalizeStr(albumTitle)}`;
}

let albumDbPromise: Promise<IDBDatabase> | null = null;
const albumMemoryCache = new Map<string, CachedAlbumTracklist | null>();
const albumReadInFlight = new Map<string, Promise<CachedAlbumTracklist | null>>();

function openAlbumDb(): Promise<IDBDatabase> {
  if (!albumDbPromise) {
    albumDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(ALBUM_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ALBUM_STORE_NAME)) {
          db.createObjectStore(ALBUM_STORE_NAME, { keyPath: 'albumKey' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          albumDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        albumDbPromise = null;
        reject(req.error);
      };
    });
  }
  return albumDbPromise;
}

export function getCachedAlbumTracklistSync(
  artist: string,
  albumTitle: string
): CachedAlbumTracklist | null {
  const key = buildAlbumKey(artist, albumTitle);
  if (!key || key === '::' || !albumMemoryCache.has(key)) return null;
  return albumMemoryCache.get(key) ?? null;
}

export async function getCachedAlbumTracklist(
  artist: string,
  albumTitle: string
): Promise<CachedAlbumTracklist | null> {
  const key = buildAlbumKey(artist, albumTitle);
  if (!key || key === '::') return null;
  if (albumMemoryCache.has(key)) {
    return albumMemoryCache.get(key) ?? null;
  }
  const existing = albumReadInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const db = await openAlbumDb();
      const record = await new Promise<CachedAlbumTracklist | null>((resolve, reject) => {
        const tx = db.transaction(ALBUM_STORE_NAME, 'readonly');
        const req = tx.objectStore(ALBUM_STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as CachedAlbumTracklist | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
      albumMemoryCache.set(key, record);
      return record;
    } catch {
      return null;
    } finally {
      albumReadInFlight.delete(key);
    }
  })();

  albumReadInFlight.set(key, task);
  return task;
}

export async function saveCachedAlbumTracklist(record: CachedAlbumTracklist): Promise<void> {
  const key = record.albumKey || buildAlbumKey(record.artist, record.title);
  if (key && key !== '::') {
    albumMemoryCache.set(key, record);
  }
  try {
    const db = await openAlbumDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ALBUM_STORE_NAME, 'readwrite');
      tx.objectStore(ALBUM_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful no-op if IndexedDB is restricted
  }
}

function jsonpRequest<T>(url: string, timeoutMs = 5500): Promise<T | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }

    const cbName = `__sounderAlbCb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      try {
        delete (window as unknown as Record<string, unknown>)[cbName];
      } catch {
        (window as unknown as Record<string, unknown>)[cbName] = undefined;
      }
      if (script.parentNode) script.parentNode.removeChild(script);
    };

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(null);
      }
    }, timeoutMs);

    (window as unknown as Record<string, unknown>)[cbName] = (data: T) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(data);
    };

    const sep = url.includes('?') ? '&' : '?';
    script.src = `${url}${sep}output=jsonp&callback=${cbName}`;
    script.async = true;
    script.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve(null);
      }
    };
    document.head.appendChild(script);
  });
}

async function fetchTracklistFromDeezer(
  artist: string,
  albumTitle: string
): Promise<OfficialAlbumTrack[] | null> {
  const cleanArtist = artist.split(/\s+(?:feat\.?|ft\.?|&)\s+/i)[0].trim();
  const query = `artist:"${cleanArtist}" album:"${albumTitle}"`;
  const searchData = await jsonpRequest<{
    data?: Array<{
      id?: number;
      title?: string;
      artist?: { name?: string };
    }>;
  }>(`https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=6`);

  let candidates = searchData?.data ?? [];
  if (candidates.length === 0) {
    const loose = await jsonpRequest<{
      data?: Array<{
        id?: number;
        title?: string;
        artist?: { name?: string };
      }>;
    }>(`https://api.deezer.com/search/album?q=${encodeURIComponent(`${cleanArtist} ${albumTitle}`)}&limit=6`);
    candidates = loose?.data ?? [];
  }

  if (candidates.length === 0) return null;

  const normAlbum = normalizeStr(albumTitle);
  const normArtist = normalizeStr(cleanArtist);

  const bestAlbum =
    candidates.find(
      (c) =>
        normalizeStr(c.title ?? '').includes(normAlbum) &&
        normalizeStr(c.artist?.name ?? '').includes(normArtist)
    ) ??
    candidates.find((c) => normalizeStr(c.title ?? '').includes(normAlbum)) ??
    candidates[0];

  if (!bestAlbum?.id) return null;

  const tracksData = await jsonpRequest<{
    data?: Array<{
      title?: string;
      title_short?: string;
      duration?: number;
      artist?: { name?: string };
    }>;
  }>(`https://api.deezer.com/album/${bestAlbum.id}/tracks?limit=100`);

  const rows = tracksData?.data ?? [];
  if (rows.length === 0) return null;

  return rows
    .filter((r) => Boolean(r.title))
    .map((r, idx) => ({
      trackNumber: idx + 1,
      title: (r.title_short || r.title || '').trim(),
      artist: r.artist?.name?.trim() || artist,
      durationSec: r.duration,
    }));
}

async function fetchTracklistFromItunes(
  artist: string,
  albumTitle: string
): Promise<OfficialAlbumTrack[] | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);
    const searchRes = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        `${artist} ${albumTitle}`
      )}&entity=album&limit=6`,
      { signal: controller.signal }
    );
    if (!searchRes.ok) {
      window.clearTimeout(timer);
      return null;
    }

    const searchJson = (await searchRes.json()) as {
      results?: Array<{
        collectionId?: number;
        collectionName?: string;
        artistName?: string;
      }>;
    };
    const results = searchJson.results ?? [];
    if (results.length === 0) {
      window.clearTimeout(timer);
      return null;
    }

    const normAlbum = normalizeStr(albumTitle);
    const normArtist = normalizeStr(artist);
    const match =
      results.find(
        (r) =>
          normalizeStr(r.collectionName ?? '').includes(normAlbum) &&
          normalizeStr(r.artistName ?? '').includes(normArtist)
      ) ??
      results.find((r) => normalizeStr(r.collectionName ?? '').includes(normAlbum)) ??
      results[0];

    if (!match?.collectionId) {
      window.clearTimeout(timer);
      return null;
    }

    const lookupRes = await fetch(
      `https://itunes.apple.com/lookup?id=${match.collectionId}&entity=song&limit=100`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!lookupRes.ok) return null;

    const lookupJson = (await lookupRes.json()) as {
      results?: Array<{
        wrapperType?: string;
        trackNumber?: number;
        trackName?: string;
        artistName?: string;
        trackTimeMillis?: number;
      }>;
    };

    const songs = (lookupJson.results ?? []).filter(
      (r) => r.wrapperType === 'track' && Boolean(r.trackName)
    );
    if (songs.length === 0) return null;

    return songs.map((s, idx) => ({
      trackNumber: s.trackNumber ?? idx + 1,
      title: (s.trackName ?? '').trim(),
      artist: s.artistName?.trim() || artist,
      durationSec: s.trackTimeMillis ? Math.round(s.trackTimeMillis / 1000) : undefined,
    }));
  } catch {
    return null;
  }
}

/**
 * Offline-first official album tracklist resolver:
 * 1. Immediately returns cached official tracklist from IndexedDB (works 100% offline).
 * 2. When online & uncached (or forced refresh), fetches official tracklist from Deezer JSONP
 *    (fallback iTunes Lookup) and saves permanently into IndexedDB for offline access.
 */
export async function resolveAlbumTracklistOfflineFirst(
  artist: string,
  albumTitle: string,
  forceRefresh = false
): Promise<CachedAlbumTracklist | null> {
  const normAlbum = normalizeStr(albumTitle);
  if (!normAlbum || normAlbum === 'singles' || normAlbum === 'desconhecido') return null;

  if (!forceRefresh) {
    const cached = await getCachedAlbumTracklist(artist, albumTitle);
    if (cached && cached.officialTracks.length > 0) {
      return cached;
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return await getCachedAlbumTracklist(artist, albumTitle);
  }

  let officialTracks = await fetchTracklistFromDeezer(artist, albumTitle);
  let source = 'Deezer';

  if (!officialTracks || officialTracks.length === 0) {
    officialTracks = await fetchTracklistFromItunes(artist, albumTitle);
    source = 'iTunes';
  }

  if (!officialTracks || officialTracks.length === 0) {
    return await getCachedAlbumTracklist(artist, albumTitle);
  }

  const record: CachedAlbumTracklist = {
    albumKey: buildAlbumKey(artist, albumTitle),
    title: albumTitle,
    artist,
    officialTracks,
    source,
    fetchedAt: Date.now(),
  };

  await saveCachedAlbumTracklist(record);
  return record;
}

/**
 * Computes which official album tracks are missing from the user's local library.
 * Runs 100% offline against the cached official tracklist.
 */
export function computeMissingAlbumTracks(
  officialTracks: OfficialAlbumTrack[],
  localTrackTitles: string[]
): OfficialAlbumTrack[] {
  if (officialTracks.length === 0) return [];
  const localNorms = localTrackTitles
    .map((t) => normalizeTrackTitleForMatch(t))
    .filter(Boolean);

  return officialTracks.filter((official) => {
    const offNorm = normalizeTrackTitleForMatch(official.title);
    if (!offNorm) return false;

    return !localNorms.some((loc) => {
      if (loc === offNorm) return true;
      // Handle minor typos/articles like "birds of feather" vs "birds of a feather"
      const locCompact = loc.replace(/\b(a|the|an|o|os|as|de|da|do)\b/g, '').replace(/\s+/g, '');
      const offCompact = offNorm
        .replace(/\b(a|the|an|o|os|as|de|da|do)\b/g, '')
        .replace(/\s+/g, '');
      if (locCompact && offCompact && (locCompact === offCompact || locCompact.includes(offCompact) || offCompact.includes(locCompact))) {
        return true;
      }
      return false;
    });
  });
}
