const ARTIST_DB_NAME = 'sounder_music_artist_cache_v2';
const ARTIST_STORE_NAME = 'artists';

export interface ArtistAppearanceItem {
  title: string;
  artist: string;
  year: string;
  coverUrl: string;
}

export interface CachedArtistProfile {
  artistKey: string;
  name: string;
  photoDataUrl: string | null;
  biography: string | null;
  appearsIn: ArtistAppearanceItem[];
  similarArtists?: string[];
  onlineTags?: string[];
  source: string;
  fetchedAt: number;
}

function normalizeKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function cleanPrimaryArtistName(rawName: string): string {
  return rawName
    .split(/\s+(?:feat\.?|ft\.?|featuring|with|com)\s+/i)[0]
    .split(/\s*[;,]\s*/)[0]
    .trim();
}

let artistDbPromise: Promise<IDBDatabase> | null = null;
const artistMemoryCache = new Map<string, CachedArtistProfile | null>();
const artistReadInFlight = new Map<string, Promise<CachedArtistProfile | null>>();

function openArtistDb(): Promise<IDBDatabase> {
  if (!artistDbPromise) {
    artistDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(ARTIST_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ARTIST_STORE_NAME)) {
          db.createObjectStore(ARTIST_STORE_NAME, { keyPath: 'artistKey' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          artistDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        artistDbPromise = null;
        reject(req.error);
      };
    });
  }
  return artistDbPromise;
}

export function getCachedArtistProfileSync(artistName: string): CachedArtistProfile | null {
  const key = normalizeKey(artistName);
  if (!key || !artistMemoryCache.has(key)) return null;
  return artistMemoryCache.get(key) ?? null;
}

export async function getCachedArtistProfile(
  artistName: string
): Promise<CachedArtistProfile | null> {
  const key = normalizeKey(artistName);
  if (!key) return null;
  if (artistMemoryCache.has(key)) {
    return artistMemoryCache.get(key) ?? null;
  }
  const existing = artistReadInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const db = await openArtistDb();
      const record = await new Promise<CachedArtistProfile | null>((resolve, reject) => {
        const tx = db.transaction(ARTIST_STORE_NAME, 'readonly');
        const req = tx.objectStore(ARTIST_STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as CachedArtistProfile | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
      artistMemoryCache.set(key, record);
      return record;
    } catch {
      return null;
    } finally {
      artistReadInFlight.delete(key);
    }
  })();

  artistReadInFlight.set(key, task);
  return task;
}

export async function saveCachedArtistProfile(profile: CachedArtistProfile): Promise<void> {
  const key = normalizeKey(profile.artistKey || profile.name);
  if (key) {
    artistMemoryCache.set(key, profile);
  }
  try {
    const db = await openArtistDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ARTIST_STORE_NAME, 'readwrite');
      tx.objectStore(ARTIST_STORE_NAME).put(profile);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful no-op if IndexedDB is unavailable
  }
}

/**
 * Downloads an image URL and converts it into a compressed offline JPEG DataURL
 * so the artist portrait stays available with zero internet connection.
 */
async function downloadImageAsOfflineDataUrl(
  url: string,
  maxDim = 1200
): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;

    try {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
        return canvas.toDataURL('image/jpeg', 0.94);
      }
      bitmap.close();
    } catch {
      // Fallback to raw FileReader DataURL
    }

    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Checks that a Wikimedia/remote image filename is actually a photograph of the person/group
 * and NOT an album cover, logo, vinyl, or SVG graphic.
 */
function isLikelyPersonOrBandPhotoUrl(url: string): boolean {
  const lower = decodeURIComponent(url).toLowerCase();
  if (lower.endsWith('.svg') || lower.includes('.svg/')) return false;
  const blockedWords = [
    'album',
    'cover',
    'capa',
    'logo',
    'wordmark',
    'single',
    'vinyl',
    'soundtrack',
    'discography',
    'flag_of',
    'signature',
    'autograph',
  ];
  return !blockedWords.some((w) => lower.includes(w));
}

/**
 * Deezer Artist Search via JSONP:
 * Dedicated artist/group endpoint that ALWAYS returns official artist/band portraits
 * (never album covers) and works directly from the browser without CORS errors.
 */
function fetchDeezerArtistInfo(
  artistName: string
): Promise<{ id: number | null; photoUrl: string | null }> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({ id: null, photoUrl: null });
      return;
    }

    const cbName = `__sounderDzCb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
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
        resolve({ id: null, photoUrl: null });
      }
    }, 5500);

    (window as unknown as Record<string, unknown>)[cbName] = (data: {
      data?: Array<{
        id?: number;
        name?: string;
        picture_xl?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();

      const rows = data?.data ?? [];
      if (rows.length === 0) {
        resolve({ id: null, photoUrl: null });
        return;
      }

      const normTarget = normalizeKey(artistName);
      const best =
        rows.find((r) => r.name && normalizeKey(r.name) === normTarget) ??
        rows.find((r) => r.name && normalizeKey(r.name).includes(normTarget)) ??
        rows[0];

      const id = typeof best?.id === 'number' && Number.isFinite(best.id) ? best.id : null;
      const rawPic = best?.picture_xl || best?.picture_big || best?.picture_medium || null;
      const validPic =
        rawPic && !rawPic.includes('/artist//') && !rawPic.includes('d41d8cd98f00b204e9800998ecf8427e')
          ? rawPic
          : null;
      resolve({ id, photoUrl: validPic });
    };

    script.src = `https://api.deezer.com/search/artist?q=${encodeURIComponent(
      artistName
    )}&limit=5&output=jsonp&callback=${cbName}`;
    script.async = true;
    script.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve({ id: null, photoUrl: null });
      }
    };
    document.head.appendChild(script);
  });
}

/**
 * Queries Deezer's official related-artists graph via JSONP (CORS-free, zero API key)
 * returning cohesive musically similar artists (e.g., Fiona Apple -> Mitski, Tori Amos, PJ Harvey, Björk...).
 */
function fetchDeezerRelatedArtists(deezerArtistId: number): Promise<string[]> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || !deezerArtistId) {
      resolve([]);
      return;
    }

    const cbName = `__sounderDzRel_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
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
        resolve([]);
      }
    }, 5500);

    (window as unknown as Record<string, unknown>)[cbName] = (data: {
      data?: Array<{ name?: string }>;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      const names: string[] = [];
      const seen = new Set<string>();
      for (const row of data?.data ?? []) {
        const clean = row?.name?.trim();
        if (!clean) continue;
        const k = normalizeKey(clean);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        names.push(clean);
      }
      resolve(names);
    };

    script.src = `https://api.deezer.com/artist/${deezerArtistId}/related?limit=45&output=jsonp&callback=${cbName}`;
    script.async = true;
    script.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve([]);
      }
    };
    document.head.appendChild(script);
  });
}

/**
 * Fetches community sub-genre tags for an artist from MusicBrainz (CORS-friendly)
 * to enrich offline-cached similarity matching across sub-genres.
 */
async function fetchMusicBrainzArtistTags(artistName: string): Promise<string[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const url = `https://musicbrainz.org/ws/2/artist?query=artist:${encodeURIComponent(
      `"${artistName}"`
    )}&limit=3&fmt=json`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      artists?: Array<{
        name?: string;
        tags?: Array<{ name?: string; count?: number }>;
      }>;
    };
    const normTarget = normalizeKey(artistName);
    const best =
      data.artists?.find((a) => a.name && normalizeKey(a.name) === normTarget) ??
      data.artists?.[0];
    if (!best?.tags?.length) return [];
    return [...best.tags]
      .filter((t) => Boolean(t.name?.trim()))
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 12)
      .map((t) => t.name!.trim().toLowerCase());
  } catch {
    return [];
  }
}

interface AudioDbArtist {
  strArtist?: string;
  strBiographyPT?: string | null;
  strBiographyEN?: string | null;
  strArtistThumb?: string | null;
  strArtistWideThumb?: string | null;
}

async function fetchFromTheAudioDb(
  artistName: string
): Promise<{ photoUrl: string | null; biography: string | null } | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://www.theaudiodb.com/api/v1/json/2/search.php?s=${encodeURIComponent(artistName)}`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { artists?: AudioDbArtist[] | null };
    const hit = json.artists?.[0];
    if (!hit) return null;

    const bio =
      (hit.strBiographyPT && hit.strBiographyPT.trim()) ||
      (hit.strBiographyEN && hit.strBiographyEN.trim()) ||
      null;
    const photoUrl = hit.strArtistThumb || hit.strArtistWideThumb || null;
    return { photoUrl, biography: bio };
  } catch {
    return null;
  }
}

interface WikiQueryPage {
  title?: string;
  description?: string;
  extract?: string;
  original?: { source?: string };
  thumbnail?: { source?: string };
}

const NON_ARTIST_PAGE_HINTS = [
  'álbum',
  'album',
  'canção',
  'song',
  'single',
  'discografia',
  'discography',
  'ep de',
  'ep by',
  'turnê',
  'tour',
  'filme',
  'film',
  'trilha sonora',
  'soundtrack',
];

const ARTIST_PAGE_HINTS = [
  'cantor',
  'cantora',
  'banda',
  'grupo',
  'músic',
  'rapper',
  'compositor',
  'dupla',
  'dj',
  'produtor',
  'vocalista',
  'singer',
  'band',
  'musician',
  'group',
  'duo',
  'songwriter',
  'record producer',
  'rock',
  'pop',
  'hip hop',
  'jazz',
];

function scoreWikipediaArtistCandidate(page: WikiQueryPage, artistName: string): number {
  const titleNorm = normalizeKey(page.title ?? '');
  const targetNorm = normalizeKey(artistName);
  const descNorm = normalizeKey(`${page.description ?? ''} ${(page.extract ?? '').slice(0, 260)}`);

  // Hard reject album/song/discography pages so we NEVER grab an album cover
  if (NON_ARTIST_PAGE_HINTS.some((w) => titleNorm.includes(w) || normalizeKey(page.description ?? '').includes(w))) {
    return -100;
  }

  let score = 0;
  if (titleNorm === targetNorm) score += 50;
  else if (titleNorm.startsWith(targetNorm)) score += 30;
  else if (titleNorm.includes(targetNorm)) score += 15;

  if (ARTIST_PAGE_HINTS.some((w) => descNorm.includes(w))) score += 35;

  const img = page.original?.source || page.thumbnail?.source;
  if (img && isLikelyPersonOrBandPhotoUrl(img)) score += 20;

  return score;
}

async function fetchFromWikipediaStrictArtist(
  artistName: string,
  lang: 'pt' | 'en'
): Promise<{ photoUrl: string | null; biography: string | null } | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);

    const url =
      `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(artistName)}&gsrlimit=6` +
      `&prop=pageimages|description|extracts&piprop=thumbnail|original&pithumbsize=800` +
      `&exintro=1&explaintext=1&format=json&origin=*`;

    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;

    const json = (await res.json()) as {
      query?: { pages?: Record<string, WikiQueryPage> };
    };
    const pages = Object.values(json.query?.pages ?? {});
    if (pages.length === 0) return null;

    const ranked = pages
      .map((p) => ({ page: p, score: scoreWikipediaArtistCandidate(p, artistName) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    const best = ranked[0]?.page;
    if (!best) return null;

    const rawImg = best.thumbnail?.source || best.original?.source || null;
    const verifiedPhoto = rawImg && isLikelyPersonOrBandPhotoUrl(rawImg) ? rawImg : null;
    const biography = best.extract?.trim() || null;

    return { photoUrl: verifiedPhoto, biography };
  } catch {
    return null;
  }
}

interface ITunesAlbumResult {
  collectionName?: string;
  artistName?: string;
  releaseDate?: string;
  artworkUrl100?: string;
}

async function fetchAppearancesFromItunes(
  artistName: string,
  existingAlbumTitles: string[]
): Promise<ArtistAppearanceItem[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        artistName
      )}&entity=album&limit=10`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: ITunesAlbumResult[] };
    const existingNorm = new Set(existingAlbumTitles.map((t) => normalizeKey(t)));
    const seen = new Set<string>();
    const items: ArtistAppearanceItem[] = [];

    for (const row of data.results ?? []) {
      const title = row.collectionName?.trim();
      const albArtist = row.artistName?.trim() || artistName;
      if (!title) continue;
      const normTitle = normalizeKey(title);
      if (existingNorm.has(normTitle) || seen.has(normTitle)) continue;
      seen.add(normTitle);
      const rawArt = row.artworkUrl100
        ? row.artworkUrl100.replace('100x100bb', '400x400bb')
        : '';
      const offlineCover = rawArt ? await downloadImageAsOfflineDataUrl(rawArt, 320) : null;
      items.push({
        title,
        artist: albArtist,
        year: row.releaseDate ? row.releaseDate.slice(0, 4) : '',
        coverUrl: offlineCover || rawArt,
      });
      if (items.length >= 4) break;
    }

    return items;
  } catch {
    return [];
  }
}

/**
 * Offline-first artist profile resolver (STRICTLY person/group photos, never album covers):
 * 1. Returns IndexedDB cached portrait + biography immediately if already saved offline.
 * 2. Fetches official person/band portrait via Deezer Artist API (JSONP),
 *    Wikipedia (PT & EN) strictly filtered to artist/band articles, and TheAudioDB.
 * 3. Downloads CORS-accessible portraits (Wikimedia Commons / AudioDB / Deezer)
 *    as compressed local JPEG DataURLs into IndexedDB for 100% offline display.
 */
export async function resolveArtistProfileOfflineFirst(
  artistName: string,
  existingAlbumTitles: string[] = [],
  forceRefresh = false
): Promise<CachedArtistProfile | null> {
  const key = normalizeKey(artistName);
  if (!key || key === 'artista desconhecido') return null;

  const cached = await getCachedArtistProfile(artistName);
  const hasSimilarCached = Array.isArray(cached?.similarArtists);
  if (!forceRefresh && cached && cached.photoDataUrl && cached.biography && hasSimilarCached) {
    return cached;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return cached;
  }

  const queryName = cleanPrimaryArtistName(artistName) || artistName;

  // Fast path: photo + bio already cached offline, only fetch missing similarArtists + onlineTags
  if (!forceRefresh && cached && cached.photoDataUrl && cached.biography && !hasSimilarCached) {
    const [dzInfo, mbTags] = await Promise.all([
      fetchDeezerArtistInfo(queryName),
      fetchMusicBrainzArtistTags(queryName),
    ]);
    const similarArtists = dzInfo.id ? await fetchDeezerRelatedArtists(dzInfo.id) : [];
    const upgraded: CachedArtistProfile = {
      ...cached,
      similarArtists,
      onlineTags: mbTags.length > 0 ? mbTags : cached.onlineTags ?? [],
      fetchedAt: Date.now(),
    };
    await saveCachedArtistProfile(upgraded);
    return upgraded;
  }

  // Run all artist-portrait, biography & tag sources in parallel
  const [deezerInfo, wikiPt, wikiEn, audioDb, mbTags] = await Promise.all([
    fetchDeezerArtistInfo(queryName),
    fetchFromWikipediaStrictArtist(queryName, 'pt'),
    fetchFromWikipediaStrictArtist(queryName, 'en'),
    fetchFromTheAudioDb(queryName),
    fetchMusicBrainzArtistTags(queryName),
  ]);

  const deezerPhoto = deezerInfo.photoUrl;
  const similarArtistsPromise =
    !forceRefresh && cached?.similarArtists && cached.similarArtists.length > 0
      ? Promise.resolve(cached.similarArtists)
      : deezerInfo.id
        ? fetchDeezerRelatedArtists(deezerInfo.id)
        : Promise.resolve([]);

  const biography =
    wikiPt?.biography || audioDb?.biography || wikiEn?.biography || cached?.biography || null;

  // Build prioritized list of verified person/group portrait URLs (never album art)
  const candidateUrls: string[] = [];
  if (deezerPhoto) candidateUrls.push(deezerPhoto);
  if (wikiEn?.photoUrl) candidateUrls.push(wikiEn.photoUrl);
  if (wikiPt?.photoUrl) candidateUrls.push(wikiPt.photoUrl);
  if (audioDb?.photoUrl) candidateUrls.push(audioDb.photoUrl);

  // Try to download a candidate into a genuine offline base64 DataURL first
  let photoDataUrl: string | null = cached?.photoDataUrl?.startsWith('data:')
    ? cached.photoDataUrl
    : null;

  if (!photoDataUrl || forceRefresh) {
    photoDataUrl = null;
    for (const url of candidateUrls) {
      const offlineImg = await downloadImageAsOfflineDataUrl(url, 1200);
      if (offlineImg) {
        photoDataUrl = offlineImg;
        break;
      }
    }
    if (!photoDataUrl && candidateUrls.length > 0) {
      photoDataUrl = candidateUrls[0];
    }
    if (!photoDataUrl && cached?.photoDataUrl) {
      photoDataUrl = cached.photoDataUrl;
    }
  }

  const [appearsIn, similarArtists] = await Promise.all([
    cached?.appearsIn && cached.appearsIn.length > 0 && !forceRefresh
      ? Promise.resolve(cached.appearsIn)
      : fetchAppearancesFromItunes(queryName, existingAlbumTitles),
    similarArtistsPromise,
  ]);

  const source = deezerPhoto
    ? 'Deezer + Wikipedia'
    : wikiPt?.biography
      ? 'Wikipedia PT'
      : wikiEn
        ? 'Wikipedia'
        : audioDb
          ? 'TheAudioDB'
          : cached?.source || 'Biblioteca local';

  const profile: CachedArtistProfile = {
    artistKey: key,
    name: artistName,
    photoDataUrl,
    biography,
    appearsIn,
    similarArtists,
    onlineTags: mbTags.length > 0 ? mbTags : cached?.onlineTags ?? [],
    source,
    fetchedAt: Date.now(),
  };

  if (
    profile.photoDataUrl ||
    profile.biography ||
    profile.appearsIn.length > 0 ||
    (profile.similarArtists && profile.similarArtists.length > 0) ||
    (profile.onlineTags && profile.onlineTags.length > 0)
  ) {
    await saveCachedArtistProfile(profile);
  }

  return profile;
}

/**
 * Prefetches artist portraits and biographies in the background (concurrency 2)
 * right after importing songs so artist pages & avatars are ready offline.
 */
export async function prefetchArtistsMetadata(artistNames: string[]): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const unique = Array.from(
    new Set(
      artistNames
        .map((n) => n.trim())
        .filter((n) => n && normalizeKey(n) !== 'artista desconhecido')
    )
  ).slice(0, 30);

  if (unique.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      const idx = cursor++;
      const name = unique[idx];
      try {
        await resolveArtistProfileOfflineFirst(name, [], false);
      } catch {
        // Ignore individual network failures during background prefetch
      }
    }
  };

  await Promise.all([worker(), worker()]);
}

export interface OnlineArtistPhotoCandidate {
  id: string;
  name: string;
  imageUrl: string;
  source: 'deezer' | 'wikipedia' | 'audiodb';
}

function fetchDeezerArtistPhotoCandidates(query: string): Promise<OnlineArtistPhotoCandidate[]> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve([]);
      return;
    }

    const cbName = `__sounderDzList_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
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
        resolve([]);
      }
    }, 5500);

    (window as unknown as Record<string, unknown>)[cbName] = (data: {
      data?: Array<{
        id?: number;
        name?: string;
        picture_xl?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();

      const out: OnlineArtistPhotoCandidate[] = [];
      for (const row of data?.data ?? []) {
        const pic = row.picture_xl || row.picture_big || row.picture_medium || '';
        if (!pic || pic.includes('/artist//') || pic.includes('d41d8cd98f00b204e9800998ecf8427e')) {
          continue;
        }
        out.push({
          id: `dz-${row.id ?? out.length}`,
          name: (row.name || query).trim(),
          imageUrl: pic,
          source: 'deezer',
        });
      }
      resolve(out);
    };

    script.src = `https://api.deezer.com/search/artist?q=${encodeURIComponent(
      query
    )}&limit=10&output=jsonp&callback=${cbName}`;
    script.async = true;
    script.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve([]);
      }
    };
    document.head.appendChild(script);
  });
}

/**
 * Interactive online artist portrait search (Deezer + TheAudioDB + Wikipedia).
 */
export async function searchOnlineArtistPhotos(
  query: string
): Promise<OnlineArtistPhotoCandidate[]> {
  const clean = cleanPrimaryArtistName(query);
  if (!clean) return [];

  const [dzRes, adbRes, wikiPtRes, wikiEnRes] = await Promise.allSettled([
    fetchDeezerArtistPhotoCandidates(clean),
    fetchFromTheAudioDb(clean),
    fetchFromWikipediaStrictArtist(clean, 'pt'),
    fetchFromWikipediaStrictArtist(clean, 'en'),
  ]);

  const candidates: OnlineArtistPhotoCandidate[] = [];
  const seen = new Set<string>();
  const pushUnique = (item: OnlineArtistPhotoCandidate) => {
    if (!item.imageUrl || seen.has(item.imageUrl)) return;
    seen.add(item.imageUrl);
    candidates.push(item);
  };

  if (dzRes.status === 'fulfilled') {
    for (const c of dzRes.value) pushUnique(c);
  }
  if (adbRes.status === 'fulfilled' && adbRes.value?.photoUrl) {
    pushUnique({
      id: 'adb-0',
      name: clean,
      imageUrl: adbRes.value.photoUrl,
      source: 'audiodb',
    });
  }
  if (wikiEnRes.status === 'fulfilled' && wikiEnRes.value?.photoUrl) {
    pushUnique({
      id: 'wiki-en',
      name: clean,
      imageUrl: wikiEnRes.value.photoUrl,
      source: 'wikipedia',
    });
  }
  if (wikiPtRes.status === 'fulfilled' && wikiPtRes.value?.photoUrl) {
    pushUnique({
      id: 'wiki-pt',
      name: clean,
      imageUrl: wikiPtRes.value.photoUrl,
      source: 'wikipedia',
    });
  }

  return candidates.slice(0, 12);
}

/**
 * Saves a user-selected local or online portrait for an artist, caches it offline
 * as a DataURL when possible, and notifies all mounted ArtistPortrait instances.
 */
export async function saveCustomArtistPhoto(
  artistName: string,
  photoSourceOrDataUrl: string
): Promise<CachedArtistProfile | null> {
  const clean = artistName.trim();
  const key = normalizeKey(clean);
  if (!key || !photoSourceOrDataUrl) return null;

  let finalUrl = photoSourceOrDataUrl;
  if (!photoSourceOrDataUrl.startsWith('data:image/')) {
    const offline = await downloadImageAsOfflineDataUrl(photoSourceOrDataUrl, 720);
    if (offline) finalUrl = offline;
  }

  const existing = await getCachedArtistProfile(clean);
  const updated: CachedArtistProfile = {
    artistKey: key,
    name: existing?.name || clean,
    photoDataUrl: finalUrl,
    biography: existing?.biography ?? null,
    appearsIn: existing?.appearsIn ?? [],
    source: 'manual',
    fetchedAt: Date.now(),
  };

  await saveCachedArtistProfile(updated);

  // Also update cleaned primary artist key if artistName had featuring/collaborators
  const primary = cleanPrimaryArtistName(clean);
  const primaryKey = normalizeKey(primary);
  if (primaryKey && primaryKey !== key) {
    const primaryExisting = await getCachedArtistProfile(primary);
    await saveCachedArtistProfile({
      artistKey: primaryKey,
      name: primaryExisting?.name || primary,
      photoDataUrl: finalUrl,
      biography: primaryExisting?.biography ?? updated.biography,
      appearsIn: primaryExisting?.appearsIn ?? updated.appearsIn,
      source: 'manual',
      fetchedAt: Date.now(),
    });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('sounder-artist-profile-updated', {
        detail: { artistName: clean, photoDataUrl: finalUrl },
      })
    );
  }

  return updated;
}

