/**
 * Rewind: the listening recap of a month or a year, told as one long tape. Built from the monthly
 * archive (rewindArchive.ts), so a full year counts even though the play history only keeps
 * the latest plays. Works fully offline.
 */
import { splitGenreNames } from '../audio/metadataParser';
import { classifyTrackMoodAndProfile, type TrackMoodTag } from '../audio/moodAnalyzer';
import type { Track } from '../types/music';
import { DAY_PARTS, getArchivedMonths, monthKeyOf, type DayPart, type RewindMonthArchive } from './rewindArchive';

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

export interface RewindMoodEntry {
  mood: TrackMoodTag;
  /** 0..1 of the listened time */
  share: number;
  /** The most played song of that mood */
  song: RewindTrackEntry | null;
}

export interface RewindDayPart {
  part: DayPart;
  minutes: number;
  /** The songs that belong to these hours, the most typical first */
  songs: RewindTrackEntry[];
  mood: TrackMoodTag | null;
}

/** 0..100 each */
export interface RewindRadar {
  energia: number;
  alegria: number;
  melancolia: number;
  dancabilidade: number;
  atmosfera: number;
}

/** 0..100 each */
export interface RewindTraits {
  consistencia: number;
  repeticao: number;
  exploracao: number;
  diversidade: number;
  imersao: number;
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
  /** Every mood heard, the predominant first */
  moods: RewindMoodEntry[];
  radar: RewindRadar;
  /** Only the parts of the day with music, in order from midnight */
  dayParts: RewindDayPart[];
  /** Listened time per decade ("1990" → share), oldest first */
  decades: Array<{ decade: number; share: number }>;
  traits: RewindTraits;
  /** Same musical coefficient as in Stats (how much of the library was heard), for the period. 0..100 */
  coefficient: number;
  /** Songs that were not part of the listening before, or null when there is too little to compare */
  discoveries: {
    artists: number;
    albums: number;
    songs: number;
    topArtist: RewindArtistEntry | null;
    topSongs: RewindTrackEntry[];
  } | null;
  /** The most played song of the most played artist */
  topArtistSong: RewindTrackEntry | null;
  /** Library songs of the period, most played first (the tape you can listen to at the end) */
  mixtape: Track[];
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

export interface PastRewind {
  id: string;
  period: RewindPeriod;
  minutes: number;
  inProgress: boolean;
  /** Most played song, to find a cover for it */
  topSong: { id: string; title: string; artist: string } | null;
}

/** Every Rewind the record can still tell, newest first (a year comes before its months). */
export function allRewinds(now = new Date()): PastRewind[] {
  const out: PastRewind[] = [];
  const add = (period: RewindPeriod, minimum: number, inProgress: boolean) => {
    const months = monthsOf(period);
    if (months.reduce((sum, m) => sum + m.plays, 0) < minimum) return;
    const plays = new Map<string, { plays: number; song: PastRewind['topSong'] }>();
    for (const m of months) {
      for (const [key, t] of Object.entries(m.tracks)) {
        const entry = plays.get(key) ?? { plays: 0, song: { id: t.id || key, title: t.title, artist: t.artist } };
        entry.plays += t.plays;
        plays.set(key, entry);
      }
    }
    out.push({
      id: rewindPeriodId(period),
      period,
      minutes: months.reduce((sum, m) => sum + m.minutes, 0),
      inProgress,
      topSong: [...plays.values()].sort((a, b) => b.plays - a.plays)[0]?.song ?? null,
    });
  };
  const thisYear = now.getFullYear();
  for (let year = thisYear; year >= thisYear - 3; year--) {
    // The current year only becomes a Rewind in December
    if (year < thisYear || now.getMonth() === 11) add({ kind: 'year', year }, 25, year === thisYear);
    for (let month = year === thisYear ? now.getMonth() - 1 : 11; month >= 0; month--) {
      add({ kind: 'month', year, month }, 10, false);
    }
  }
  return out;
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
  const partTrack: Record<DayPart, Map<string, number>> = {
    dawn: new Map(),
    morning: new Map(),
    afternoon: new Map(),
    night: new Map(),
  };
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
    for (const part of DAY_PARTS) {
      for (const [key, min] of Object.entries(m.parts?.[part] ?? {})) {
        const aggKey = keyMap.get(key) ?? key;
        partTrack[part].set(aggKey, (partTrack[part].get(aggKey) ?? 0) + min);
      }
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
    // "Alternativo" is what the importer writes when the file has no genre
    const genres = splitGenreNames(t.genre || '').filter((g) => g.trim().toLowerCase() !== 'alternativo');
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

  const entryOf = (key: string): RewindTrackEntry | null => {
    const agg = trackAgg.get(key);
    if (!agg) return null;
    const { genre: _g, ...entry } = agg;
    return entry;
  };

  // Moods and the shape of the sound, weighted by the time each song was heard
  const moodOf = new Map<string, TrackMoodTag>();
  const moodAgg = new Map<TrackMoodTag, { minutes: number; best: string; bestPlays: number }>();
  const radarSum: RewindRadar = { energia: 0, alegria: 0, melancolia: 0, dancabilidade: 0, atmosfera: 0 };
  const decadeAgg = new Map<number, number>();
  let profiled = 0;
  let dated = 0;
  trackAgg.forEach((t, key) => {
    const res = classifyTrackMoodAndProfile(t.track ?? { title: t.title, artist: t.artist, genre: t.genre });
    moodOf.set(key, res.moodTag);
    const m = moodAgg.get(res.moodTag) ?? { minutes: 0, best: key, bestPlays: 0 };
    m.minutes += t.minutes;
    if (t.plays > m.bestPlays) {
      m.best = key;
      m.bestPlays = t.plays;
    }
    moodAgg.set(res.moodTag, m);
    profiled += t.minutes;
    (Object.keys(radarSum) as Array<keyof RewindRadar>).forEach((k) => {
      radarSum[k] += (res.audioProfile[k] ?? 0) * t.minutes;
    });
    const year = t.track?.releaseYear ?? 0;
    if (year >= 1900 && year <= now.getFullYear() + 1) {
      const decade = Math.floor(year / 10) * 10;
      decadeAgg.set(decade, (decadeAgg.get(decade) ?? 0) + t.minutes);
      dated += t.minutes;
    }
  });
  const moods: RewindMoodEntry[] = [...moodAgg.entries()]
    .sort((a, b) => b[1].minutes - a[1].minutes)
    .map(([mood, m]) => ({ mood, share: m.minutes / (profiled || 1), song: entryOf(m.best) }));
  const radar = Object.fromEntries(
    Object.entries(radarSum).map(([k, v]) => [k, Math.round(v / (profiled || 1))])
  ) as unknown as RewindRadar;
  const decades = [...decadeAgg.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([decade, minutes]) => ({ decade, share: minutes / (dated || 1) }));

  // What played in each part of the day. A song counts more where it is typical of those hours,
  // so an all-day favorite doesn't take every part.
  const dayParts: RewindDayPart[] = [];
  const usedSongs = new Set<string>();
  for (const part of DAY_PARTS) {
    const from = DAY_PARTS.indexOf(part) * 6;
    const minutes = hourMinutes.slice(from, from + 6).reduce((sum, v) => sum + v, 0);
    const heard = [...partTrack[part].entries()].filter(([key]) => trackAgg.has(key));
    if (minutes < 1 || heard.length === 0) continue;
    const ranked = heard
      .map(([key, min]) => ({ key, score: min * (0.4 + 0.6 * Math.min(1, min / (trackAgg.get(key)!.minutes || 1))) }))
      .sort((a, b) => Number(usedSongs.has(a.key)) - Number(usedSongs.has(b.key)) || b.score - a.score)
      .slice(0, 3);
    ranked.forEach((s) => usedSongs.add(s.key));
    const partMoods = new Map<TrackMoodTag, number>();
    for (const [key, min] of heard) {
      const mood = moodOf.get(key)!;
      partMoods.set(mood, (partMoods.get(mood) ?? 0) + min);
    }
    dayParts.push({
      part,
      minutes,
      songs: ranked.map((s) => entryOf(s.key)).filter((e): e is RewindTrackEntry => Boolean(e)),
      mood: [...partMoods.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    });
  }

  // Discoveries: first heard inside the period. Without earlier months to compare with, the first
  // days of the record are the starting point, not a discovery.
  const firstKey = monthKeyOf(period.year, period.kind === 'month' ? period.month : 0);
  const earlier = [...getArchivedMonths(period.year - 1), ...getArchivedMonths(period.year)].filter((m) => m.key < firstKey);
  const lower = (v: string) => v.trim().toLowerCase();
  const knownSongs = new Set<string>();
  const knownArtists = new Set<string>();
  const knownAlbums = new Set<string>();
  const learn = (title: string, artist: string, album: string) => {
    knownSongs.add(`${lower(title)}\u0000${lower(artist)}`);
    knownArtists.add(lower(artist));
    knownAlbums.add(`${lower(album)}\u0000${lower(artist)}`);
  };
  for (const m of earlier) for (const a of Object.values(m.tracks)) learn(a.title, a.artist, a.album);
  let comparable = earlier.length > 0;
  if (!comparable) {
    const days = [...dayTrack.keys()].sort();
    comparable = days.length >= 6;
    for (const day of days.slice(0, 3)) {
      dayTrack.get(day)?.forEach((_min, key) => {
        const t = trackAgg.get(key);
        if (t) learn(t.title, t.artist, t.album);
      });
    }
  }
  let discoveries: RewindData['discoveries'] = null;
  if (comparable) {
    const newSongs = topTracksAll.filter((t) => !knownSongs.has(`${lower(t.title)}\u0000${lower(t.artist)}`));
    const newArtists = [...artistAgg.entries()].filter(([key]) => !knownArtists.has(key)).sort((a, b) => byMinutes(a[1], b[1]));
    const newAlbums = new Set(
      newSongs
        .filter((t) => t.album.trim())
        .map((t) => `${lower(t.album)}\u0000${lower(t.artist)}`)
        .filter((key) => !knownAlbums.has(key))
    );
    if (newSongs.length > 0) {
      const top = newArtists[0]?.[1];
      discoveries = {
        songs: newSongs.length,
        artists: newArtists.length,
        albums: newAlbums.size,
        topArtist: top ? { name: top.name, plays: top.plays, minutes: top.minutes, coverUrl: top.coverUrl } : null,
        topSongs: newSongs.slice(0, 6),
      };
    }
  }

  // How the listening behaves, from the period only
  const pct = (v: number) => Math.max(0, Math.min(100, Math.round(v * 100)));
  const spanDays =
    activeKeys.length > 0
      ? Math.round((new Date(`${activeKeys[activeKeys.length - 1]}T12:00`).getTime() - new Date(`${activeKeys[0]}T12:00`).getTime()) / 86400000) + 1
      : 1;
  const genreShares = [...genreAgg.values()].map((g) => g.minutes / genreTotal).filter((v) => v > 0);
  const entropy = genreShares.reduce((sum, v) => sum - v * Math.log2(v), 0);
  let expected = 0;
  let heardOfKnown = 0;
  trackAgg.forEach((t) => {
    if (!t.track?.durationSec) return;
    expected += (t.track.durationSec / 60) * t.plays;
    heardOfKnown += t.minutes;
  });
  const traits: RewindTraits = {
    consistencia: pct(activeKeys.length / Math.max(7, spanDays)),
    repeticao: pct(totalPlays > 0 ? 1 - trackAgg.size / totalPlays : 0),
    exploracao: pct(totalPlays > 0 ? Math.min(1, (artistAgg.size / totalPlays) * 2.2) : 0),
    diversidade: pct(entropy / Math.log2(12)),
    imersao: pct(expected > 0 ? heardOfKnown / expected : 0),
  };

  const libArtists = new Set(tracks.map((t) => lower(t.artist))).size;
  const libAlbums = new Set(tracks.map((t) => t.albumId || lower(t.album))).size;
  const part = (heard: number, total: number) => (total > 0 ? Math.min(1, heard / total) : 0);
  const coefficient = pct(
    part(trackAgg.size, tracks.length) * 0.4 + part(albumAgg.size, libAlbums) * 0.3 + part(artistAgg.size, libArtists) * 0.3
  );

  const topArtistKey = topArtists[0] ? lower(topArtists[0].name) : '';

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
    moods,
    radar,
    dayParts,
    decades,
    traits,
    coefficient,
    discoveries,
    topArtistSong: topTracksAll.find((t) => lower(t.artist) === topArtistKey) ?? null,
    mixtape: topTracksAll.map((t) => t.track).filter((t): t is Track => Boolean(t)).slice(0, 25),
  };
}
