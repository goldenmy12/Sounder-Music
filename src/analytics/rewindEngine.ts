/**
 * Rewind: the yearly listening recap. Everything is derived from the local listening
 * events of one calendar year, so it works fully offline.
 */
import { splitGenreNames } from '../audio/metadataParser';
import { toLocalDateKey } from '../data/musicData';
import type { ListeningEvent, Track } from '../types/music';

export interface RewindTrackEntry {
  track: Track | null;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  plays: number;
  minutes: number;
}

export interface RewindArtistEntry {
  name: string;
  plays: number;
  minutes: number;
  coverUrl: string;
}

export interface RewindAlbumEntry {
  title: string;
  artist: string;
  coverUrl: string;
  plays: number;
  minutes: number;
}

export interface RewindGenreEntry {
  name: string;
  minutes: number;
  share: number;
}

export type RewindPersonality = 'devoted' | 'explorer' | 'nightOwl' | 'replay' | 'eclectic';

export interface RewindData {
  year: number;
  totalMinutes: number;
  totalPlays: number;
  activeDays: number;
  longestStreak: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  uniqueGenres: number;
  topTracks: RewindTrackEntry[];
  topArtists: RewindArtistEntry[];
  topAlbums: RewindAlbumEntry[];
  topGenres: RewindGenreEntry[];
  /** Minutes per local date key (YYYY-MM-DD). */
  dayMinutes: Record<string, number>;
  peakDay: { dateKey: string; minutes: number; topTrack: RewindTrackEntry | null } | null;
  hourMinutes: number[];
  peakHour: number;
  monthMinutes: number[];
  peakMonth: number;
  covers: string[];
  personality: RewindPersonality;
}

/** The year a Rewind opened today should cover: January still looks back at last year. */
export function currentRewindYear(now = new Date()): number {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

const UNKNOWN_ARTIST = /^(artista desconhecido|unknown artist|<unknown>|desconhecido|unknown|various artists|vários artistas)$/i;

function listenedMinutes(ev: ListeningEvent): number {
  const sec = Number.isFinite(ev.listenedSec) && ev.listenedSec > 0 ? ev.listenedSec : 0;
  return sec / 60;
}

export function computeRewind(
  tracks: Track[],
  events: ListeningEvent[],
  year = currentRewindYear()
): RewindData {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const byKey = new Map(tracks.map((t) => [`${t.title}\u0000${t.artist}`.toLowerCase(), t]));
  const resolve = (ev: ListeningEvent): Track | null =>
    byId.get(ev.trackId) ?? byKey.get(`${ev.title}\u0000${ev.artist}`.toLowerCase()) ?? null;

  const yearEvents = events.filter((ev) => {
    const d = new Date(ev.playedAtIso);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === year && listenedMinutes(ev) > 0;
  });

  const trackAgg = new Map<string, RewindTrackEntry>();
  const artistAgg = new Map<string, RewindArtistEntry & { coverMinutes: number }>();
  const albumAgg = new Map<string, RewindAlbumEntry>();
  const genreAgg = new Map<string, { name: string; minutes: number }>();
  const dayMinutes: Record<string, number> = {};
  const dayTrack = new Map<string, Map<string, number>>();
  const hourMinutes = new Array<number>(24).fill(0);
  const monthMinutes = new Array<number>(12).fill(0);
  let totalMinutes = 0;

  for (const ev of yearEvents) {
    const min = listenedMinutes(ev);
    const track = resolve(ev);
    const d = new Date(ev.playedAtIso);
    const dateKey = toLocalDateKey(d);
    totalMinutes += min;
    dayMinutes[dateKey] = (dayMinutes[dateKey] ?? 0) + min;
    hourMinutes[d.getHours()] += min;
    monthMinutes[d.getMonth()] += min;

    const title = track?.title ?? ev.title;
    const artist = track?.artist ?? ev.artist;
    const album = track?.album ?? ev.album;
    const cover = track?.coverUrl ?? '';
    const trackKey = track?.id ?? `${title}\u0000${artist}`.toLowerCase();

    const t = trackAgg.get(trackKey) ?? { track, title, artist, album, coverUrl: cover, plays: 0, minutes: 0 };
    t.plays += 1;
    t.minutes += min;
    trackAgg.set(trackKey, t);

    const perDay = dayTrack.get(dateKey) ?? new Map<string, number>();
    perDay.set(trackKey, (perDay.get(trackKey) ?? 0) + min);
    dayTrack.set(dateKey, perDay);

    const artistKey = artist.trim().toLowerCase();
    if (artistKey && !UNKNOWN_ARTIST.test(artistKey)) {
      const a = artistAgg.get(artistKey) ?? { name: artist, plays: 0, minutes: 0, coverUrl: '', coverMinutes: 0 };
      a.plays += 1;
      a.minutes += min;
      artistAgg.set(artistKey, a);
    }

    const albumKey = `${album}\u0000${track?.albumId ?? artist}`.toLowerCase();
    if (album.trim()) {
      const al = albumAgg.get(albumKey) ?? { title: album, artist, coverUrl: cover, plays: 0, minutes: 0 };
      al.plays += 1;
      al.minutes += min;
      if (!al.coverUrl && cover) al.coverUrl = cover;
      albumAgg.set(albumKey, al);
    }

    const genres = splitGenreNames(track?.genre || ev.genre || '');
    for (const g of genres.slice(0, 2)) {
      const gk = g.trim().toLowerCase();
      const prevGenre = genreAgg.get(gk) ?? { name: g.trim(), minutes: 0 };
      prevGenre.minutes += min / Math.min(2, genres.length);
      genreAgg.set(gk, prevGenre);
    }
  }

  // An artist's picture falls back to the cover of the song they were played most with.
  for (const t of trackAgg.values()) {
    const a = artistAgg.get(t.artist.trim().toLowerCase());
    if (a && t.coverUrl && t.minutes > a.coverMinutes) {
      a.coverUrl = t.coverUrl;
      a.coverMinutes = t.minutes;
    }
  }

  const byMinutes = <T extends { minutes: number; plays: number }>(a: T, b: T) =>
    b.minutes - a.minutes || b.plays - a.plays;
  // Songs rank by how often they were played (a long track should not win on length alone).
  const topTracksAll = [...trackAgg.values()].sort((a, b) => b.plays - a.plays || b.minutes - a.minutes);
  const topArtists = [...artistAgg.values()]
    .sort(byMinutes)
    .slice(0, 5)
    .map(({ coverMinutes: _c, ...rest }) => rest);
  const topAlbums = [...albumAgg.values()].sort(byMinutes).slice(0, 5);
  const genreTotal = [...genreAgg.values()].reduce((s, v) => s + v.minutes, 0) || 1;
  const topGenres = [...genreAgg.values()]
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5)
    .map(({ name, minutes }) => ({ name, minutes, share: minutes / genreTotal }));

  let peakDay: RewindData['peakDay'] = null;
  for (const [dateKey, minutes] of Object.entries(dayMinutes)) {
    if (!peakDay || minutes > peakDay.minutes) peakDay = { dateKey, minutes, topTrack: null };
  }
  if (peakDay) {
    const perDay = dayTrack.get(peakDay.dateKey);
    let best: string | null = null;
    let bestMin = -1;
    perDay?.forEach((m, k) => {
      if (m > bestMin) {
        bestMin = m;
        best = k;
      }
    });
    peakDay.topTrack = best ? trackAgg.get(best) ?? null : null;
  }

  const activeKeys = Object.keys(dayMinutes).sort();
  let longestStreak = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const key of activeKeys) {
    const [y, m, d] = key.split('-').map(Number);
    const cur = new Date(y, m - 1, d);
    run = prev && Math.round((cur.getTime() - prev.getTime()) / 86400000) === 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    prev = cur;
  }

  const peakHour = hourMinutes.indexOf(Math.max(...hourMinutes));
  const peakMonth = monthMinutes.indexOf(Math.max(...monthMinutes));

  const covers: string[] = [];
  const seenCovers = new Set<string>();
  for (const entry of [...topAlbums, ...topTracksAll]) {
    if (entry.coverUrl && !seenCovers.has(entry.coverUrl)) {
      seenCovers.add(entry.coverUrl);
      covers.push(entry.coverUrl);
    }
    if (covers.length >= 12) break;
  }

  const totalPlays = yearEvents.length;
  const nightMinutes = [22, 23, 0, 1, 2, 3, 4].reduce((s, h) => s + hourMinutes[h], 0);
  const topArtistShare = topArtists[0] ? topArtists[0].minutes / (totalMinutes || 1) : 0;
  const topTrackShare = topTracksAll[0] ? topTracksAll[0].plays / (totalPlays || 1) : 0;
  let personality: RewindPersonality = 'eclectic';
  if (totalPlays >= 5) {
    if (nightMinutes / (totalMinutes || 1) > 0.35) personality = 'nightOwl';
    else if (topTrackShare >= 0.15) personality = 'replay';
    else if (topArtistShare >= 0.25) personality = 'devoted';
    else if (artistAgg.size / totalPlays > 0.35) personality = 'explorer';
  }

  return {
    year,
    totalMinutes,
    totalPlays,
    activeDays: activeKeys.length,
    longestStreak,
    uniqueTracks: trackAgg.size,
    uniqueArtists: artistAgg.size,
    uniqueAlbums: albumAgg.size,
    uniqueGenres: genreAgg.size,
    topTracks: topTracksAll.slice(0, 5),
    topArtists,
    topAlbums,
    topGenres,
    dayMinutes,
    peakDay,
    hourMinutes,
    peakHour: peakHour < 0 ? 0 : peakHour,
    monthMinutes,
    peakMonth: peakMonth < 0 ? 0 : peakMonth,
    covers,
    personality,
  };
}
