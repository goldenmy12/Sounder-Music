import type { Track } from '../types/music';
import { fetchOnlineCoverAsDataUrl, searchOnlineTrackMetadata } from './trackEnrichmentStore';

/**
 * Automatic fix for songs whose files have no artist/title tags (the app then shows the file
 * name and "Artista desconhecido"). The file name is read as "Artist - Title", looked up online
 * and only a confident match is used: same title, and the same artist when the name had one.
 * Cover, year and genre gaps are handled by the regular enrichment (trackEnrichmentStore).
 */

const UNKNOWN_ARTISTS = new Set(['', 'artista desconhecido', 'unknown artist', 'unknown', '<unknown>', 'desconhecido']);
const TRIED_KEY = 'sounder_tag_autofix_tried_v1';

export function hasUnknownArtist(track: Pick<Track, 'artist'>): boolean {
  return UNKNOWN_ARTISTS.has((track.artist || '').trim().toLowerCase());
}

export function needsTagFix(track: Track): boolean {
  return hasUnknownArtist(track);
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\((feat|ft|with)[^)]*\)|\[(feat|ft|with)[^\]]*\]/g, '')
    .replace(/\b(feat|ft)\.? .*$/g, '')
    .replace(/\((official|lyric|audio|video|remaster|hd|hq|\d{2,3}\s*kbps|\d{3})[^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** "03 - Artist - Song (320)" -> { artist: 'Artist', title: 'Song' } */
export function guessFromFileTitle(raw: string): { artist?: string; title: string } {
  let s = raw
    .replace(/_/g, ' ')
    .replace(/\s*[([](?:\d{2,3}\s*(?:kbps)?|official[^)\]]*|lyrics?[^)\]]*|audio|video|hd|hq)[)\]]\s*/gi, ' ')
    .replace(/^\s*(?:cd\s*\d+\s*)?(?:track\s*)?\d{1,3}\s*[-.)]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = s.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    const artist = parts[0].trim();
    const title = parts.slice(1).join(' - ').trim();
    if (artist && title && !/^\d+$/.test(artist)) return { artist, title };
  }
  s = s.replace(/^\d{1,3}\s+/, '');
  return { title: s };
}

function loadTried(): Set<string> {
  try {
    const raw = localStorage.getItem(TRIED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function saveTried(set: Set<string>) {
  try {
    // Keep the most recent 3,000 keys
    const arr = [...set].slice(-3000);
    localStorage.setItem(TRIED_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export function triedKey(track: Track): string {
  return track.nativeUri ?? track.id;
}

export interface TagFix {
  title: string;
  artist: string;
  album: string;
  genre: string;
  releaseYear: number;
  coverUrl?: string;
}

/** Looks the song up online; null when no confident match. Marks the track as tried either way. */
export async function findTagFix(track: Track): Promise<TagFix | null> {
  const tried = loadTried();
  tried.add(triedKey(track));
  saveTried(tried);

  const guess = guessFromFileTitle(track.title);
  const wantTitle = normalize(guess.title);
  if (wantTitle.length < 2) return null;
  const wantArtist = guess.artist ? normalize(guess.artist) : '';
  const query = guess.artist ? `${guess.artist} ${guess.title}` : guess.title;
  let candidates;
  try {
    candidates = await searchOnlineTrackMetadata(query);
  } catch {
    return null;
  }
  const sameTitle = candidates.filter((c) => normalize(c.title) === wantTitle);
  let pick = null as (typeof candidates)[number] | null;
  if (wantArtist) {
    pick =
      sameTitle.find((c) => {
        const a = normalize(c.artist);
        return a === wantArtist || a.includes(wantArtist) || wantArtist.includes(a);
      }) ?? null;
  } else if (sameTitle.length > 0) {
    // No artist in the file name: only when every match agrees on the artist
    const artists = new Set(sameTitle.map((c) => normalize(c.artist)));
    if (artists.size === 1) pick = sameTitle[0];
  }
  if (!pick) return null;

  let coverUrl: string | undefined;
  if (!track.coverUrl && pick.coverFullUrl) {
    try {
      coverUrl = await fetchOnlineCoverAsDataUrl(pick.coverFullUrl);
    } catch {
      coverUrl = undefined;
    }
  }
  const genericGenre = !track.genre || ['alternativo', 'unknown', 'desconhecido'].includes(track.genre.toLowerCase());
  return {
    title: pick.title || guess.title,
    artist: pick.artist,
    album: pick.album || track.album,
    genre: genericGenre && pick.genre ? pick.genre : track.genre,
    releaseYear: track.releaseYear >= 1900 ? track.releaseYear : pick.year >= 1900 ? pick.year : track.releaseYear,
    coverUrl,
  };
}

/** Tracks still worth an automatic lookup (not tried before). */
export function tagFixCandidates(tracks: Track[], limit: number): Track[] {
  const tried = loadTried();
  return tracks.filter((t) => needsTagFix(t) && !tried.has(triedKey(t))).slice(0, limit);
}
