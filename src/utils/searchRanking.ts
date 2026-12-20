import type { DerivedAlbum, Track } from '../types/music';

/**
 * Search ranking: how well a result matches what was typed, plus how much the listener plays it.
 * Typing "Last" puts the most played song whose title starts with "Last" first.
 */

/** Lowercase without accents, so "musica" finds "Música". */
export function foldSearchText(s: string): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function isWordChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 97 && code <= 122) || code > 127;
}

/** 4 = exact, 3 = starts with, 2 = a word starts with, 1 = contains, 0 = no match */
export function matchRank(text: string, q: string): number {
  if (!text || !q) return 0;
  if (text === q) return 4;
  if (text.startsWith(q)) return 3;
  let idx = text.indexOf(q);
  if (idx < 0) return 0;
  while (idx >= 0) {
    if (!isWordChar(text.charCodeAt(idx - 1))) return 2;
    idx = text.indexOf(q, idx + 1);
  }
  return 1;
}

// Points per match rank, by field: a title match beats an artist one, which beats an album one
const TITLE = [0, 40, 80, 100, 120];
const ARTIST = [0, 26, 44, 52, 62];
const ALBUM = [0, 14, 22, 28, 34];
const GENRE = [0, 6, 8, 10, 12];
/** Artist and album results are matched on their own name */
const ENTITY = [0, 40, 80, 100, 120];

export interface IndexedSearchTrack {
  track: Track;
  title: string;
  artist: string;
  album: string;
  genre: string;
}

export function indexTrackForSearch(track: Track): IndexedSearchTrack {
  return {
    track,
    title: foldSearchText(track.title),
    artist: foldSearchText(track.artist),
    album: foldSearchText(track.album),
    genre: foldSearchText(track.genre),
  };
}

export function searchTokens(q: string): string[] {
  return q.split(/\s+/).filter(Boolean);
}

/** How much the listener likes a track: plays (log scale), liked, played this week. 0..55 */
export function trackAffinity(track: Track, nowMs: number): number {
  const plays = Math.max(0, track.plays || 0);
  let s = Math.min(42, Math.log2(1 + plays) * 8);
  if (track.liked) s += 6;
  if (track.lastPlayedIso) {
    const days = (nowMs - Date.parse(track.lastPlayedIso)) / 86_400_000;
    if (days >= 0 && days < 7) s += 7 * (1 - days / 7);
  }
  return s;
}

/** Affinity of a group of songs (artist, album) from their total plays. 0..45 */
export function groupAffinity(totalPlays: number): number {
  return Math.min(45, Math.log2(1 + Math.max(0, totalPlays)) * 7);
}

function fieldScore(entry: IndexedSearchTrack, q: string): number {
  return Math.max(
    TITLE[matchRank(entry.title, q)],
    ARTIST[matchRank(entry.artist, q)],
    ALBUM[matchRank(entry.album, q)],
    GENRE[matchRank(entry.genre, q)]
  );
}

/** Match score of a track for a folded query (0 = no match). */
export function trackMatchScore(entry: IndexedSearchTrack, q: string, tokens: string[]): number {
  const phrase = fieldScore(entry, q);
  if (phrase > 0 || tokens.length < 2) return phrase;
  // Words spread over fields ("radiohead creep"): every word has to match somewhere
  let sum = 0;
  for (const tok of tokens) {
    const s = fieldScore(entry, tok);
    if (s === 0) return 0;
    sum += s;
  }
  return (sum / tokens.length) * 0.85;
}

export function entityMatchScore(name: string, q: string): number {
  return ENTITY[matchRank(name, q)];
}

export interface ScoredTrack {
  track: Track;
  score: number;
}

export function rankTracks(indexed: IndexedSearchTrack[], q: string, nowMs: number): ScoredTrack[] {
  const tokens = searchTokens(q);
  const out: ScoredTrack[] = [];
  for (let i = 0; i < indexed.length; i++) {
    const match = trackMatchScore(indexed[i], q, tokens);
    if (match <= 0) continue;
    out.push({ track: indexed[i].track, score: match + trackAffinity(indexed[i].track, nowMs) });
  }
  out.sort((a, b) => b.score - a.score || (b.track.plays || 0) - (a.track.plays || 0));
  return out;
}

export interface ScoredAlbum {
  album: DerivedAlbum;
  score: number;
}

export function rankAlbums(albums: DerivedAlbum[], q: string): ScoredAlbum[] {
  const out: ScoredAlbum[] = [];
  for (const album of albums) {
    const match = Math.max(
      ENTITY[matchRank(foldSearchText(album.title), q)],
      ARTIST[matchRank(foldSearchText(album.artist), q)]
    );
    if (match <= 0) continue;
    out.push({ album, score: match + groupAffinity(album.totalPlays) });
  }
  out.sort((a, b) => b.score - a.score || b.album.totalPlays - a.album.totalPlays);
  return out;
}
