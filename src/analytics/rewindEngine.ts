/**
 * Rewind: the listening recap of a month or a year, told as stories. Built from the monthly
 * archive (rewindArchive.ts), so a full year counts even though the play history only keeps
 * the latest plays. Works fully offline.
 */
import { splitGenreNames } from '../audio/metadataParser';
import type { Track } from '../types/music';
import { getArchivedMonths, monthKeyOf, type RewindMonthArchive } from './rewindArchive';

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

/** A calendar year, or one month (0..11) of a year */
export type RewindPeriod = { kind: 'year'; year: number } | { kind: 'month'; year: number; month: number };

export interface RewindData {
  period: RewindPeriod;
  year: number;
  /** 0..11 for a monthly Rewind, null for the yearly one */
  month: number | null;
  /** True while the period is still going on (the yearly Rewind in December) */
  inProgress: boolean;
  totalMinutes: number;
  totalPlays: number;
  /** Minutes of the period before (previous month / previous year), when it was archived */
  previousMinutes: number | null;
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
  /** Yearly Rewind: the most played song of each month (null when the month had no plays) */
  monthTopTracks: Array<{ entry: RewindTrackEntry; plays: number } | null>;
  covers: string[];
  personality: RewindPersonality;
}

/** The year a Rewind opened today should cover: January still looks back at last year. */
export function currentRewindYear(now = new Date()): number {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

export function rewindPeriodId(period: RewindPeriod): string {
  return period.kind === 'year' ? `year-${period.year}` : `month-${monthKeyOf(period.year, period.month)}`;
}

function monthsOf(period: RewindPeriod): RewindMonthArchive[] {
  return period.kind === 'year'
    ? getArchivedMonths(period.year)
    : getArchivedMonths(period.year, period.month);
}

function previousPeriod(period: RewindPeriod): RewindPeriod {
  if (period.kind === 'year') return { kind: 'year', year: period.year - 1 };
  return period.month === 0
    ? { kind: 'month', year: period.year - 1, month: 11 }
    : { kind: 'month', year: period.year, month: period.month - 1 };
}

export interface RewindOffer {
  id: string;
  period: RewindPeriod;
  plays: number;
  inProgress: boolean;
}

/**
 * Rewinds ready to open today: the month that just ended (from the 1st of the next month) and,
 * from December 1st through January, the year. Each needs enough music to tell a story.
 */
export function availableRewinds(now = new Date()): RewindOffer[] {
  const out: RewindOffer[] = [];
  if (now.getMonth() === 11 || now.getMonth() === 0) {
    const year = currentRewindYear(now);
    const period: RewindPeriod = { kind: 'year', year };
    const plays = monthsOf(period).reduce((sum, m) => sum + m.plays, 0);
    if (plays >= 25) out.push({ id: rewindPeriodId(period), period, plays, inProgress: year === now.getFullYear() });
  }
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const monthPeriod: RewindPeriod = { kind: 'month', year: prev.getFullYear(), month: prev.getMonth() };
  const monthPlays = monthsOf(monthPeriod).reduce((sum, m) => sum + m.plays, 0);
  if (monthPlays >= 10) out.push({ id: rewindPeriodId(monthPeriod), period: monthPeriod, plays: monthPlays, inProgress: false });
  // December: the month that just ended comes first, the year "so far" after it.
  // January: the finished year is the big one, so it leads.
  return out.sort((a, b) => Number(a.inProgress) - Number(b.inProgress));
}

const UNKNOWN_ARTIST = /^(artista desconhecido|unknown artist|<unknown>|desconhecido|unknown|various artists|vários artistas)$/i;

export function computeRewind(tracks: Track[], period: RewindPeriod, now = new Date()): RewindData {
  const months = monthsOf(period);
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const byKey = new Map(tracks.map((t) => [`${t.title}\u0000${t.artist}`.toLowerCase(), t]));

  type Agg = RewindTrackEntry & { genre: string };
  const trackAgg = new Map<string, Agg>();
  const dayMinutes: Record<string, number> = {};
  const dayTrack = new Map<string, Map<string, number>>();
  const hourMinutes = new Array<number>(24).fill(0);
  const monthMinutes = new Array<number>(12).fill(0);
  const monthTop: Array<{ key: string; plays: number; minutes: number } | null> = new Array(12).fill(null);
  let totalMinutes = 0;
  let totalPlays = 0;

  for (const m of months) {
    const monthIdx = Number(m.key.slice(5, 7)) - 1;
    totalMinutes += m.minutes;
    totalPlays += m.plays;
    if (monthIdx >= 0 && monthIdx < 12) monthMinutes[monthIdx] += m.minutes;
    for (let h = 0; h < 24; h++) hourMinutes[h] += m.hours[h] ?? 0;
    for (const [dateKey, min] of Object.entries(m.days)) dayMinutes[dateKey] = (dayMinutes[dateKey] ?? 0) + min;

    // Songs of the month, merged by library track (names come from the library when known)
    const keyMap = new Map<string, string>();
    const monthAgg = new Map<string, { plays: number; minutes: number }>();
    for (const [key, a] of Object.entries(m.tracks)) {
      const track = byId.get(a.id || key) ?? byKey.get(`${a.title}\u0000${a.artist}`.toLowerCase()) ?? null;
      const aggKey = track?.id ?? key;
      keyMap.set(key, aggKey);
      const entry =
        trackAgg.get(aggKey) ??
        ({
          track,
          title: track?.title ?? a.title,
          artist: track?.artist ?? a.artist,
          album: track?.album ?? a.album,
          coverUrl: track?.coverUrl ?? '',
          plays: 0,
          minutes: 0,
          genre: track?.genre || a.genre,
        } as Agg);
      entry.plays += a.plays;
      entry.minutes += a.minutes;
      trackAgg.set(aggKey, entry);
      const mm = monthAgg.get(aggKey) ?? { plays: 0, minutes: 0 };
      mm.plays += a.plays;
      mm.minutes += a.minutes;
      monthAgg.set(aggKey, mm);
    }
    if (monthIdx >= 0 && monthIdx < 12) {
      monthAgg.forEach((v, key) => {
        const cur = monthTop[monthIdx];
        if (!cur || v.plays > cur.plays || (v.plays === cur.plays && v.minutes > cur.minutes)) {
          monthTop[monthIdx] = { key, plays: v.plays, minutes: v.minutes };
        }
      });
    }
    for (const [dateKey, perDay] of Object.entries(m.dayTracks)) {
      const merged = dayTrack.get(dateKey) ?? new Map<string, number>();
      for (const [key, min] of Object.entries(perDay)) {
        const aggKey = keyMap.get(key) ?? key;
        merged.set(aggKey, (merged.get(aggKey) ?? 0) + min);
      }
      dayTrack.set(dateKey, merged);
    }
  }

  // Artists, albums and genres from the songs
  const artistAgg = new Map<string, RewindArtistEntry & { coverMinutes: number }>();
  const albumAgg = new Map<string, RewindAlbumEntry>();
  const genreAgg = new Map<string, { name: string; minutes: number }>();
  for (const t of trackAgg.values()) {
    const artistKey = t.artist.trim().toLowerCase();
    if (artistKey && !UNKNOWN_ARTIST.test(artistKey)) {
      const a = artistAgg.get(artistKey) ?? { name: t.artist, plays: 0, minutes: 0, coverUrl: '', coverMinutes: 0 };
      a.plays += t.plays;
      a.minutes += t.minutes;
      // An artist's picture falls back to the cover of the song they were played most with
      if (t.coverUrl && t.minutes > a.coverMinutes) {
        a.coverUrl = t.coverUrl;
        a.coverMinutes = t.minutes;
      }
      artistAgg.set(artistKey, a);
    }
    if (t.album.trim()) {
      const albumKey = `${t.album}\u0000${t.track?.albumId ?? t.artist}`.toLowerCase();
      const al = albumAgg.get(albumKey) ?? { title: t.album, artist: t.artist, coverUrl: t.coverUrl, plays: 0, minutes: 0 };
      al.plays += t.plays;
      al.minutes += t.minutes;
      if (!al.coverUrl && t.coverUrl) al.coverUrl = t.coverUrl;
      albumAgg.set(albumKey, al);
    }
    const genres = splitGenreNames(t.genre || '');
    for (const g of genres.slice(0, 2)) {
      const gk = g.trim().toLowerCase();
      if (!gk) continue;
      const prevGenre = genreAgg.get(gk) ?? { name: g.trim(), minutes: 0 };
      prevGenre.minutes += t.minutes / Math.min(2, genres.length);
      genreAgg.set(gk, prevGenre);
    }
  }

  const byMinutes = <T extends { minutes: number; plays: number }>(a: T, b: T) =>
    b.minutes - a.minutes || b.plays - a.plays;
  // Songs rank by how often they were played (a long track should not win on length alone).
  const topTracksAll: RewindTrackEntry[] = [...trackAgg.values()]
    .sort((a, b) => b.plays - a.plays || b.minutes - a.minutes)
    .map(({ genre: _g, ...rest }) => rest);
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

  const monthTopTracks = monthTop.map((top) => {
    if (!top || period.kind !== 'year') return null;
    const agg = trackAgg.get(top.key);
    if (!agg) return null;
    const { genre: _g, ...entry } = agg;
    return { entry, plays: top.plays };
  });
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
    const bestAgg = best ? trackAgg.get(best) : undefined;
    peakDay.topTrack = bestAgg ? (({ genre: _g, ...rest }) => rest)(bestAgg) : null;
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

  const previous = monthsOf(previousPeriod(period));
  const previousMinutes = previous.length > 0 ? previous.reduce((sum, m) => sum + m.minutes, 0) : null;
  const inProgress =
    period.kind === 'year'
      ? period.year === now.getFullYear()
      : period.year === now.getFullYear() && period.month === now.getMonth();

  return {
    period,
    year: period.year,
    month: period.kind === 'month' ? period.month : null,
    inProgress,
    previousMinutes,
    monthTopTracks,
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
