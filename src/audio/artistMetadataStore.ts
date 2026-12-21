const ARTIST_DB_NAME = 'sounder_music_artist_cache_v2';
const ARTIST_STORE_NAME = 'artists';

/** Credit for a photo from Wikimedia (shown on the artist page) */
export interface PhotoCredit {
  author: string;
  license: string;
  licenseUrl?: string;
  /** Page of the file, with the full details */
  pageUrl: string;
}

export interface CachedArtistProfile {
  artistKey: string;
  name: string;
  photoDataUrl: string | null;
  photoCredit?: PhotoCredit;
  biography: string | null;
  /** Wikipedia article the biography comes from */
  bioUrl?: string;
  source: string;
  fetchedAt: number;
  /** Last time Wikipedia answered for this artist, with or without a result */
  wikiCheckedAt?: number;
}

const WIKI_RECHECK_MS = 1000 * 60 * 60 * 24 * 30;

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

/** Older versions could keep a link instead of the picture; the app no longer contacts those services */
function withoutRemotePhoto(profile: CachedArtistProfile | null): CachedArtistProfile | null {
  if (!profile?.photoDataUrl || !/^https?:.*(deezer|dzcdn|theaudiodb)/i.test(profile.photoDataUrl)) return profile;
  return { ...profile, photoDataUrl: null };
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
        req.onsuccess = () => resolve(withoutRemotePhoto((req.result as CachedArtistProfile | undefined) ?? null));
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

interface WikiQueryPage {
  title?: string;
  description?: string;
  extract?: string;
  fullurl?: string;
  /** File name of the page's main picture */
  pageimage?: string;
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

/** "Ringo Sheena" and "Sheena Ringo" are the same person; "(cantor)" is not part of the name */
function nameWordsKey(name: string): string {
  return normalizeKey(name.replace(/\s*\([^)]*\)\s*$/, ''))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && w !== 'the')
    .sort()
    .join(' ');
}

function hasArtistHint(page: WikiQueryPage): boolean {
  const words = normalizeKey(`${page.description ?? ''} ${(page.extract ?? '').slice(0, 260)}`);
  return ARTIST_PAGE_HINTS.some((hint) => {
    // Short words only count whole: "dj" is not "Djavan", "pop" is not "population"
    const end = hint.length <= 4 ? '([^\\p{L}\\p{N}]|$)' : '';
    return new RegExp(`(^|[^\\p{L}\\p{N}])${normalizeKey(hint)}${end}`, 'u').test(words);
  });
}

function isWorkPage(page: WikiQueryPage): boolean {
  const title = normalizeKey(page.title ?? '');
  const desc = normalizeKey(page.description ?? '');
  return NON_ARTIST_PAGE_HINTS.some((w) => {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${normalizeKey(w)}([^\\p{L}\\p{N}]|$)`, 'u');
    return re.test(title) || re.test(desc);
  });
}

/** `undefined` when Wikipedia could not be reached */
async function wikiQuery<T>(lang: 'pt' | 'en', params: Record<string, string>): Promise<T | undefined> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const qs = new URLSearchParams({ action: 'query', format: 'json', origin: '*', ...params });
    const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${qs.toString()}`, {
      signal: controller.signal,
      headers: { 'Api-User-Agent': 'SounderMusic/1.0' },
    });
    if (!res.ok) return undefined;
    return (await res.json()) as T;
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Pages about people or groups found for this name, best match first */
async function searchWikipediaArtists(name: string, lang: 'pt' | 'en'): Promise<WikiQueryPage[] | undefined> {
  const json = await wikiQuery<{ query?: { pages?: Record<string, WikiQueryPage & { index?: number }> } }>(lang, {
    generator: 'search',
    gsrsearch: name,
    gsrlimit: '6',
    prop: 'pageimages|description|extracts|info',
    inprop: 'url',
    piprop: 'thumbnail|name',
    pithumbsize: '800',
    // Only pictures with a free licence
    pilicense: 'free',
    exintro: '1',
    explaintext: '1',
  });
  if (!json) return undefined;
  return Object.values(json.query?.pages ?? {})
    .filter((p) => !isWorkPage(p) && hasArtistHint(p))
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
}

function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Free for commercial use. Portuguese Wikipedia also lists restricted files as free, so check by name */
const FREE_LICENSE = /^(cc0\b|cc[ -]by(-sa)?([ -]\d|$)|public domain|dom[ií]nio p[uú]blico|pd\b)/i;

/** Author and licence of the page's picture; without them the picture is not used */
async function fetchPhotoCredit(page: WikiQueryPage, lang: 'pt' | 'en'): Promise<PhotoCredit | null> {
  if (!page.pageimage) return null;
  type Meta = Record<string, { value?: string } | undefined>;
  const json = await wikiQuery<{
    query?: { pages?: Record<string, { imageinfo?: Array<{ descriptionurl?: string; extmetadata?: Meta }> }> };
  }>(lang, {
    titles: `File:${page.pageimage}`,
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
  });
  const info = Object.values(json?.query?.pages ?? {})[0]?.imageinfo?.[0];
  const license = htmlToText(info?.extmetadata?.LicenseShortName?.value ?? '');
  if (!info?.descriptionurl || !FREE_LICENSE.test(license)) return null;
  const licenseUrl = info.extmetadata?.LicenseUrl?.value;
  return {
    author: htmlToText(info.extmetadata?.Artist?.value ?? '').slice(0, 80) || 'Wikimedia Commons',
    license,
    licenseUrl: licenseUrl && /^https?:/.test(licenseUrl) ? licenseUrl : undefined,
    pageUrl: info.descriptionurl,
  };
}

function usablePhotoUrl(page?: WikiQueryPage): string | null {
  const url = page?.thumbnail?.source;
  return url && isLikelyPersonOrBandPhotoUrl(url) ? url : null;
}

/**
 * Artist photo and biography, offline first. What is saved on the device is used right away;
 * Wikipedia is asked once and again after a month. The page title has to be the artist's name:
 * no photo is better than someone else's.
 */
export async function resolveArtistProfileOfflineFirst(
  artistName: string,
  forceRefresh = false
): Promise<CachedArtistProfile | null> {
  const key = normalizeKey(artistName);
  if (!key || key === 'artista desconhecido') return null;

  const cached = await getCachedArtistProfile(artistName);
  if (!forceRefresh && cached?.wikiCheckedAt && Date.now() - cached.wikiCheckedAt < WIKI_RECHECK_MS) {
    return cached;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return cached;

  const queryName = cleanPrimaryArtistName(artistName) || artistName;
  const wanted = nameWordsKey(queryName);
  const [ptPages, enPages] = await Promise.all([
    searchWikipediaArtists(queryName, 'pt'),
    searchWikipediaArtists(queryName, 'en'),
  ]);
  if (!ptPages || !enPages) return cached;
  const pt = ptPages.find((p) => nameWordsKey(p.title ?? '') === wanted);
  const en = enPages.find((p) => nameWordsKey(p.title ?? '') === wanted);

  const bioPage = [pt, en].find((p) => p?.extract?.trim() && p.fullurl);

  // A photo the person chose, or one already saved, stays. Wikipedia photos saved by older
  // versions have no credit, so those are fetched again.
  let photoDataUrl = cached?.photoDataUrl ?? null;
  let photoCredit = cached?.photoCredit;
  const keepPhoto =
    Boolean(photoDataUrl) &&
    (cached?.source === 'manual' ||
      (!forceRefresh && (Boolean(photoCredit) || !cached?.source.startsWith('Wikipedia'))));
  if (!keepPhoto) {
    for (const [page, lang] of [
      [en, 'en'],
      [pt, 'pt'],
    ] as const) {
      const url = usablePhotoUrl(page);
      if (!page || !url) continue;
      const credit = await fetchPhotoCredit(page, lang);
      const picture = credit ? await downloadImageAsOfflineDataUrl(url, 1200) : null;
      if (!credit || !picture) continue;
      photoDataUrl = picture;
      photoCredit = credit;
      break;
    }
  }

  // The person may have picked a photo while this was downloading
  const latest = getCachedArtistProfileSync(artistName);
  if (latest?.source === 'manual' && latest !== cached) {
    photoDataUrl = latest.photoDataUrl;
    photoCredit = latest.photoCredit;
  }

  const profile: CachedArtistProfile = {
    artistKey: key,
    name: artistName,
    photoDataUrl,
    photoCredit,
    biography: bioPage?.extract?.trim() ?? null,
    bioUrl: bioPage?.fullurl,
    source: latest?.source === 'manual' ? 'manual' : photoCredit ? 'Wikimedia' : cached?.source || 'Biblioteca local',
    fetchedAt: Date.now(),
    wikiCheckedAt: Date.now(),
  };
  await saveCachedArtistProfile(profile);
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
        await resolveArtistProfileOfflineFirst(name);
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
  credit: PhotoCredit;
}

/** Free photos from Wikipedia pages for the person to choose from */
export async function searchOnlineArtistPhotos(
  query: string
): Promise<OnlineArtistPhotoCandidate[]> {
  const clean = cleanPrimaryArtistName(query);
  if (!clean) return [];
  const [en, pt] = await Promise.all([
    searchWikipediaArtists(clean, 'en'),
    searchWikipediaArtists(clean, 'pt'),
  ]);
  if (!en && !pt) throw new Error('offline');

  const seen = new Set<string>();
  const pages: Array<{ page: WikiQueryPage; lang: 'pt' | 'en'; url: string }> = [];
  for (const [list, lang] of [
    [en ?? [], 'en'],
    [pt ?? [], 'pt'],
  ] as const) {
    for (const page of list) {
      const url = usablePhotoUrl(page);
      if (!url || !page.pageimage || seen.has(page.pageimage)) continue;
      seen.add(page.pageimage);
      pages.push({ page, lang, url });
    }
  }
  const found = await Promise.all(
    pages.slice(0, 9).map(async ({ page, lang, url }) => {
      const credit = await fetchPhotoCredit(page, lang);
      return credit ? { id: `${lang}-${page.pageimage}`, name: page.title ?? clean, imageUrl: url, credit } : null;
    })
  );
  return found.filter((c): c is OnlineArtistPhotoCandidate => c !== null);
}

/**
 * Saves a user-selected local or online portrait for an artist, caches it offline
 * as a DataURL when possible, and notifies all mounted ArtistPortrait instances.
 */
export async function saveCustomArtistPhoto(
  artistName: string,
  photoSourceOrDataUrl: string,
  photoCredit?: PhotoCredit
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
    photoCredit,
    biography: existing?.biography ?? null,
    bioUrl: existing?.bioUrl,
    wikiCheckedAt: existing?.wikiCheckedAt,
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
      photoCredit,
      biography: primaryExisting?.biography ?? null,
      bioUrl: primaryExisting?.bioUrl,
      wikiCheckedAt: primaryExisting?.wikiCheckedAt,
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

