import {
  extractTrackArtists,
  getGenreGroupKey,
  normalizeGenreLabel,
  splitGenreNames,
} from '../audio/metadataParser';
import { slugifyId, toLocalDateKey } from '../data/musicData';
import type {
  AudioProfile,
  DerivedAlbum,
  DerivedArtist,
  DiaryEntry,
  ListeningEvent,
  TimelineFilter,
  Track,
} from '../types/music';

export interface DecadeBarItem {
  decadeKey: string;
  label: string;
  count: number;
  pct: number;
  isTop: boolean;
}

export interface TagCloudItem {
  genre: string;
  weight: number; // 0..1
  count: number;
  tier: 'primary' | 'secondary' | 'muted' | 'subtle';
}

export interface ImpressionLevel {
  score: number; // 0..100
  label: 'Alta' | 'Média' | 'Baixa';
  color: string;
}

export interface RecordedDayItem {
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  isToday: boolean;
  count: number;
}

export type StreakTrend = 'up' | 'same' | 'down';

export type StatsPeriodFilter = 'Hoje' | 'Ontem' | '7 dias' | '30 dias' | 'Desde o início';

export interface FullListeningStats {
  totalPlays: number;
  totalListenedMinutes: number;
  streakDays: number;
  streakTrend: StreakTrend;
  todayPlaysCount: number;
  previousDayPlaysCount: number;
  recordedDays: RecordedDayItem[];
  uniqueTracksPlayed: number;
  uniqueArtistsPlayed: number;
  uniqueAlbumsPlayed: number;
  uniqueGenresCount: number;

  // Quick Info
  avgRepeatsPerTrack: number;
  avgPlaysPerActiveDay: number;
  newTracksLast7d: number;
  newTracksLast30d: number;
  dominantMood: string;
  favoriteEra: string;
  obsessedTrack: Track | null;

  // Radar Musical
  radarProfile: AudioProfile;
  radarTraits: string[];
  radarInsight: string;

  // Coeficiente Musical (0..100 + 3 concentric rings)
  coefficientScore: number;
  coefficientRings: {
    tracksPct: number;
    albumsPct: number;
    artistsPct: number;
  };
  coefficientInsight: string;

  // Horário de Pico (24h real distribution)
  hourlyCounts: number[];
  peakHour: number | null;
  avgTracksPerDay: number;
  peakHourInsight: string;

  // Linha do Tempo (Seg..Dom by filter)
  timelineByFilter: Record<TimelineFilter, Array<{ day: string; value: number }>>;

  // Música por Década
  decadeBars: DecadeBarItem[];
  decadeInsight: string;

  // Rankings (Músicas, Artistas, Álbuns)
  topTracks: Track[];
  derivedAlbums: DerivedAlbum[];
  derivedArtists: DerivedArtist[];

  // Nuvem de Etiquetas
  tagCloud: TagCloudItem[];

  // Impressão Musical
  impressionAxes: {
    consistencia: number;
    taxaDescoberta: number;
    variacao: number;
    foco: number;
    taxaRepeticao: number;
  };
  impressionCards: {
    consistencia: ImpressionLevel;
    repeticao: ImpressionLevel;
    descoberta: ImpressionLevel;
    foco: ImpressionLevel;
  };
  impressionLeadText: string;
  impressionInsight: string;
}

const DECADE_BUCKETS: Array<{ key: string; label: string; min: number; max: number }> = [
  { key: '60s', label: 'Anos 60', min: 1960, max: 1969 },
  { key: '70s', label: 'Anos 70', min: 1970, max: 1979 },
  { key: '80s', label: 'Anos 80', min: 1980, max: 1989 },
  { key: '90s', label: 'Anos 90', min: 1990, max: 1999 },
  { key: '2000s', label: 'Anos 2000', min: 2000, max: 2009 },
  { key: '2010s', label: 'Anos 2010', min: 2010, max: 2019 },
  { key: '2020s', label: 'Anos 2020', min: 2020, max: 2029 },
];

const WEEKDAYS_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const PT_MONTHS_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

function buildRecordedDays(events: ListeningEvent[]): RecordedDayItem[] {
  if (events.length === 0) return [];
  const todayKey = toLocalDateKey(new Date());
  const countsByDate = new Map<string, number>();

  events.forEach((ev) => {
    const dt = new Date(ev.playedAtIso);
    const key = toLocalDateKey(dt);
    // Never include future dates beyond today
    if (key > todayKey) return;
    countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
  });

  return Array.from(countsByDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([dateKey, count]) => {
      const [yStr, mStr, dStr] = dateKey.split('-');
      const dayNum = String(Number(dStr));
      const monthIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
      const monthStr = PT_MONTHS_SHORT[monthIdx];
      const isToday = dateKey === todayKey;
      const yearSuffix = Number(yStr) !== new Date().getFullYear() ? ` ${yStr}` : '';
      return {
        dateKey,
        shortLabel: dayNum,
        fullLabel: isToday
          ? `Hoje, ${dayNum} de ${monthStr}`
          : `${dayNum} de ${monthStr}${yearSuffix}`,
        isToday,
        count,
      };
    });
}

function toLevel(score: number, primaryColor: string): ImpressionLevel {
  if (score >= 67) return { score, label: 'Alta', color: primaryColor };
  if (score >= 34) return { score, label: 'Média', color: '#5EE0B5' };
  return { score, label: 'Baixa', color: '#E87564' };
}

function computeStreakDays(events: ListeningEvent[]): number {
  if (events.length === 0) return 0;
  const activeDates = new Set(events.map((e) => toLocalDateKey(new Date(e.playedAtIso))));
  const cursor = new Date();
  let streak = 0;

  // Allow streak to start from today OR yesterday if user hasn't played yet today
  if (!activeDates.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDates.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function deriveAlbumsAndArtists(tracks: Track[]): {
  albums: DerivedAlbum[];
  artists: DerivedArtist[];
} {
  const albumMap = new Map<string, DerivedAlbum>();
  const artistMap = new Map<string, DerivedArtist>();

  tracks.forEach((t) => {
    const existingAlb = albumMap.get(t.albumId);
    if (!existingAlb) {
      albumMap.set(t.albumId, {
        id: t.albumId,
        title: t.album,
        artist: t.artist,
        artistId: t.artistId,
        year: t.releaseYear,
        coverUrl: t.coverUrl,
        trackIds: [t.id],
        totalPlays: t.plays,
        totalDurationSec: t.durationSec,
      });
    } else {
      existingAlb.trackIds.push(t.id);
      existingAlb.totalPlays += t.plays;
      existingAlb.totalDurationSec += t.durationSec;
      if (!existingAlb.coverUrl && t.coverUrl) existingAlb.coverUrl = t.coverUrl;
      if ((!existingAlb.year || existingAlb.year < 1900) && t.releaseYear >= 1900) {
        existingAlb.year = t.releaseYear;
      }
    }

    const participatingArtists = extractTrackArtists(t.artist, t.title);
    participatingArtists.forEach((artName) => {
      const artId = slugifyId('art', artName);
      const existingArt = artistMap.get(artId);
      if (!existingArt) {
        artistMap.set(artId, {
          id: artId,
          name: artName,
          avatarUrl: t.coverUrl,
          primaryGenre: t.genre,
          trackIds: [t.id],
          albumIds: [t.albumId],
          totalPlays: t.plays,
        });
      } else {
        if (!existingArt.trackIds.includes(t.id)) existingArt.trackIds.push(t.id);
        if (!existingArt.albumIds.includes(t.albumId)) existingArt.albumIds.push(t.albumId);
        existingArt.totalPlays += t.plays;
        if (!existingArt.avatarUrl && t.coverUrl) existingArt.avatarUrl = t.coverUrl;
      }
    });
  });

  const albums = Array.from(albumMap.values()).sort(
    (a, b) => b.totalPlays - a.totalPlays || b.trackIds.length - a.trackIds.length
  );
  const artists = Array.from(artistMap.values()).sort(
    (a, b) => b.totalPlays - a.totalPlays || b.trackIds.length - a.trackIds.length
  );
  return { albums, artists };
}

export function buildTimelineForEvents(
  events: ListeningEvent[]
): Record<TimelineFilter, Array<{ day: string; value: number }>> {
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  const countByWeekday = (subset: ListeningEvent[]) => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    subset.forEach((ev) => {
      const jsDay = new Date(ev.playedAtIso).getDay(); // 0=Sun..6=Sat
      const monIdx = jsDay === 0 ? 6 : jsDay - 1;
      counts[monIdx] += 1;
    });
    return WEEKDAYS_PT.map((day, idx) => ({ day, value: counts[idx] }));
  };

  const todayEvents = events.filter((e) => toLocalDateKey(new Date(e.playedAtIso)) === todayKey);
  const yesterdayEvents = events.filter(
    (e) => toLocalDateKey(new Date(e.playedAtIso)) === yesterdayKey
  );

  return {
    Hoje: countByWeekday(todayEvents),
    Ontem: countByWeekday(yesterdayEvents),
    Tudo: countByWeekday(events),
  };
}

function computeStreakTrend(events: ListeningEvent[]): {
  streakTrend: StreakTrend;
  todayPlaysCount: number;
  previousDayPlaysCount: number;
} {
  if (events.length === 0) {
    return { streakTrend: 'same', todayPlaysCount: 0, previousDayPlaysCount: 0 };
  }

  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  const countsByDate = new Map<string, number>();
  events.forEach((ev) => {
    const k = toLocalDateKey(new Date(ev.playedAtIso));
    countsByDate.set(k, (countsByDate.get(k) ?? 0) + 1);
  });

  const todayCount = countsByDate.get(todayKey) ?? 0;
  const yesterdayCount = countsByDate.get(yesterdayKey) ?? 0;

  let currentRef = todayCount;
  let prevRef = yesterdayCount;

  // If neither today nor yesterday has plays yet, compare the two most recent active days
  if (todayCount === 0 && yesterdayCount === 0) {
    const sortedKeys = Array.from(countsByDate.keys()).sort();
    if (sortedKeys.length >= 2) {
      currentRef = countsByDate.get(sortedKeys[sortedKeys.length - 1]) ?? 0;
      prevRef = countsByDate.get(sortedKeys[sortedKeys.length - 2]) ?? 0;
    } else if (sortedKeys.length === 1) {
      currentRef = countsByDate.get(sortedKeys[0]) ?? 0;
      prevRef = 0;
    }
  }

  const streakTrend: StreakTrend =
    currentRef > prevRef ? 'up' : currentRef < prevRef ? 'down' : 'same';
  return {
    streakTrend,
    todayPlaysCount: currentRef,
    previousDayPlaysCount: prevRef,
  };
}

export function filterEventsByStatsPeriod(
  events: ListeningEvent[],
  period: StatsPeriodFilter
): ListeningEvent[] {
  if (period === 'Desde o início') return events;
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  if (period === 'Hoje') {
    return events.filter((ev) => toLocalDateKey(new Date(ev.playedAtIso)) === todayKey);
  }
  if (period === 'Ontem') {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yesterday);
    return events.filter((ev) => toLocalDateKey(new Date(ev.playedAtIso)) === yesterdayKey);
  }
  const nowMs = now.getTime();
  const windowMs = (period === '7 dias' ? 7 : 30) * 24 * 60 * 60 * 1000;
  return events.filter((ev) => {
    const ts = Date.parse(ev.playedAtIso);
    return Number.isFinite(ts) && nowMs - ts >= 0 && nowMs - ts <= windowMs;
  });
}

export function computeFullStats(
  tracks: Track[],
  events: ListeningEvent[],
  diaryEntries: DiaryEntry[]
): FullListeningStats {
  const { albums: derivedAlbums, artists: derivedArtists } = deriveAlbumsAndArtists(tracks);
  const totalPlays = events.length;
  const totalListenedMinutes = Math.round(
    events.reduce((sum, e) => sum + e.listenedSec, 0) / 60
  );
  const streakDays = computeStreakDays(events);
  const { streakTrend, todayPlaysCount, previousDayPlaysCount } = computeStreakTrend(events);
  const recordedDays = buildRecordedDays(events);

  const playedTrackIds = new Set(events.map((e) => e.trackId));
  const playedArtistNames = new Set<string>();
  events.forEach((e) => {
    extractTrackArtists(e.artist, e.title).forEach((name) => {
      playedArtistNames.add(slugifyId('art', name));
    });
  });
  const playedAlbumNames = new Set(events.map((e) => e.album));

  const uniqueTracksPlayed = playedTrackIds.size;
  const uniqueArtistsPlayed = playedArtistNames.size;
  const uniqueAlbumsPlayed = playedAlbumNames.size;
  const uniqueGenreKeys = new Set<string>();
  tracks.forEach((t) => {
    const parts = splitGenreNames(t.genre || '');
    if (parts.length > 0) {
      parts.forEach((g) => uniqueGenreKeys.add(getGenreGroupKey(g)));
    } else {
      const k = getGenreGroupKey(t.genre || '');
      if (k) uniqueGenreKeys.add(k);
    }
  });
  const uniqueGenresCount = uniqueGenreKeys.size;

  // Active listening days
  const activeDateKeys = new Set(events.map((e) => toLocalDateKey(new Date(e.playedAtIso))));
  const activeDaysCount = Math.max(1, activeDateKeys.size);

  const avgRepeatsPerTrack =
    uniqueTracksPlayed > 0 ? Number((totalPlays / uniqueTracksPlayed).toFixed(1)) : 0;
  const avgPlaysPerActiveDay =
    totalPlays > 0 ? Math.round(totalPlays / activeDaysCount) : 0;

  // Discovery counts (first time a track appeared in events within 7d / 30d)
  const firstPlayByTrack = new Map<string, number>();
  events.forEach((ev) => {
    const ts = new Date(ev.playedAtIso).getTime();
    const prev = firstPlayByTrack.get(ev.trackId);
    if (prev === undefined || ts < prev) firstPlayByTrack.set(ev.trackId, ts);
  });
  const nowMs = Date.now();
  const ms7d = 7 * 24 * 60 * 60 * 1000;
  const ms30d = 30 * 24 * 60 * 60 * 1000;
  let newTracksLast7d = 0;
  let newTracksLast30d = 0;
  firstPlayByTrack.forEach((firstTs) => {
    if (nowMs - firstTs <= ms7d) newTracksLast7d += 1;
    if (nowMs - firstTs <= ms30d) newTracksLast30d += 1;
  });

  // Top tracks ordered by real plays
  const topTracks = [...tracks].sort((a, b) => b.plays - a.plays);
  const obsessedTrack = topTracks.find((t) => t.plays > 0) ?? null;

  // 24h Hourly distribution from real listening timestamps
  const hourlyCounts = new Array<number>(24).fill(0);
  events.forEach((ev) => {
    const h = new Date(ev.playedAtIso).getHours();
    if (h >= 0 && h < 24) hourlyCounts[h] += 1;
  });
  const maxHourCount = Math.max(...hourlyCounts);
  const peakHour = maxHourCount > 0 ? hourlyCounts.indexOf(maxHourCount) : null;

  // Decade bars computed from played events (using live track releaseYear) or imported catalog if 0 plays yet
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const mapYearToDecadeKey = (rawYear: number): string | null => {
    const y = Number(rawYear);
    if (!Number.isFinite(y) || y < 1900 || y > 2099) return null;
    if (y < 1970) return '60s';
    if (y >= 2020) return '2020s';
    const bucket = DECADE_BUCKETS.find((b) => y >= b.min && y <= b.max);
    return bucket ? bucket.key : null;
  };

  const eventYears = events
    .map((e) => {
      const liveTrack = trackById.get(e.trackId);
      return liveTrack?.releaseYear ?? e.year;
    })
    .filter((y) => mapYearToDecadeKey(y) !== null);

  const catalogYears = tracks
    .map((t) => t.releaseYear)
    .filter((y) => mapYearToDecadeKey(y) !== null);

  const decadeSourceYears: number[] = eventYears.length > 0 ? eventYears : catalogYears;

  const decadeCounts = new Map<string, number>();
  decadeSourceYears.forEach((y) => {
    const key = mapYearToDecadeKey(y);
    if (key) decadeCounts.set(key, (decadeCounts.get(key) ?? 0) + 1);
  });

  const rawDecades = DECADE_BUCKETS.map((bucket) => ({
    decadeKey: bucket.key,
    label: bucket.label,
    count: decadeCounts.get(bucket.key) ?? 0,
  }));
  const maxDecadeCount = Math.max(...rawDecades.map((d) => d.count), 0);
  const decadeBars: DecadeBarItem[] = rawDecades.map((d) => ({
    ...d,
    pct: maxDecadeCount > 0 ? Math.round((d.count / maxDecadeCount) * 100) : 0,
    isTop: maxDecadeCount > 0 && d.count === maxDecadeCount,
  }));
  const topDecade = decadeBars.find((d) => d.isTop) ?? null;
  const activeDecadesCount = decadeBars.filter((d) => d.count > 0).length;
  const favoriteEra = topDecade ? topDecade.label : 'Sem era';

  // Dominant Mood (uses diary entries if present, else inferred from peak hour + repeat depth)
  let dominantMood = 'Aguardando';
  if (diaryEntries.length > 0) {
    const moodFreq = new Map<string, number>();
    diaryEntries.forEach((d) => moodFreq.set(d.mood, (moodFreq.get(d.mood) ?? 0) + 1));
    dominantMood = Array.from(moodFreq.entries()).sort((a, b) => b[1] - a[1])[0][0];
  } else if (totalPlays > 0) {
    if (peakHour !== null && (peakHour >= 20 || peakHour <= 4)) dominantMood = 'Noturno';
    else if (avgRepeatsPerTrack >= 2.5) dominantMood = 'Introspectivo';
    else if (uniqueArtistsPlayed >= 4) dominantMood = 'Explorador';
    else dominantMood = 'Focado';
  }

  // Real Radar Musical (0..100 each axis)
  const repeatScore =
    totalPlays === 0
      ? 0
      : Math.min(100, Math.round(((avgRepeatsPerTrack - 1) / 3.5) * 100 + 25));
  const discoveryScore =
    totalPlays === 0
      ? 0
      : Math.min(100, Math.round((uniqueTracksPlayed / Math.max(1, totalPlays)) * 100));
  const moodWarmthScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            45 +
              (diaryEntries.filter((d) => d.mood === 'Energético' || d.mood === 'Calmo').length *
                12) +
              (uniqueGenresCount * 6)
          )
        );
  const energyScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            events.reduce((sum, ev) => {
              const t = tracks.find((tr) => tr.id === ev.trackId);
              return sum + (t?.audioProfile.energia ?? 62);
            }, 0) / totalPlays
          )
        );
  const danceScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            events.reduce((sum, ev) => {
              const t = tracks.find((tr) => tr.id === ev.trackId);
              return sum + (t?.audioProfile.dancabilidade ?? 58);
            }, 0) / totalPlays
          )
        );

  const radarProfile: AudioProfile = {
    repeticao: repeatScore,
    humor: moodWarmthScore,
    energia: energyScore,
    dancabilidade: danceScore,
    descoberta: discoveryScore,
  };

  // Dynamic Radar Traits
  const radarTraits: string[] = [];
  if (totalPlays === 0) {
    radarTraits.push('Sem dados ainda', 'Importe faixas');
  } else {
    radarTraits.push(dominantMood);
    if (peakHour !== null && (peakHour >= 19 || peakHour <= 4)) radarTraits.push('Noturno');
    else if (peakHour !== null && peakHour >= 6 && peakHour <= 11) radarTraits.push('Matinal');
    else radarTraits.push('Vespertino');

    if (repeatScore >= 65) radarTraits.push('Fiel ao loop');
    else if (discoveryScore >= 70) radarTraits.push('Curioso');
    else radarTraits.push('Consistente');
  }

  // Coeficiente Musical (real weighted score + 3 rings)
  const libTrackCount = Math.max(1, tracks.length);
  const libAlbumCount = Math.max(1, derivedAlbums.length);
  const libArtistCount = Math.max(1, derivedArtists.length);

  const tracksRingPct =
    tracks.length === 0 ? 0 : Math.min(100, Math.round((uniqueTracksPlayed / libTrackCount) * 100));
  const albumsRingPct =
    derivedAlbums.length === 0
      ? 0
      : Math.min(100, Math.round((uniqueAlbumsPlayed / libAlbumCount) * 100));
  const artistsRingPct =
    derivedArtists.length === 0
      ? 0
      : Math.min(100, Math.round((uniqueArtistsPlayed / libArtistCount) * 100));

  const coefficientScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(tracksRingPct * 0.4 + albumsRingPct * 0.3 + artistsRingPct * 0.3)
        );

  // Tag Cloud (weighted by plays, falling back to library composition if tracks imported but not played yet)
  const genreBuckets = new Map<string, { label: string; count: number }>();
  const addGenreCount = (rawGenre: string | undefined) => {
    const parts = splitGenreNames(rawGenre || '');
    const list = parts.length > 0 ? parts : [normalizeGenreLabel(rawGenre || '') || 'Alternativo'];
    for (const label of list) {
      const key = getGenreGroupKey(label) || 'alternativo';
      const existing = genreBuckets.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        genreBuckets.set(key, { label, count: 1 });
      }
    }
  };
  if (events.length > 0) {
    events.forEach((ev) => addGenreCount(ev.genre));
  } else {
    tracks.forEach((t) => addGenreCount(t.genre));
  }
  const sortedGenres = Array.from(genreBuckets.values()).sort((a, b) => b.count - a.count);
  const topGenreCount = sortedGenres[0]?.count ?? 1;
  const tagCloud: TagCloudItem[] = sortedGenres.slice(0, 18).map(({ label: genre, count }, idx) => {
    const weight = count / topGenreCount;
    const tier =
      idx < 3 || weight >= 0.72
        ? 'primary'
        : idx < 7 || weight >= 0.42
          ? 'secondary'
          : idx < 12
            ? 'muted'
            : 'subtle';
    return { genre, weight, count, tier };
  });

  // Impressão Musical (real behavioral metrics)
  const consistenciaScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(streakDays * 14 + Math.min(40, totalPlays * 4)));
  const variacaoScore =
    totalPlays === 0
      ? 0
      : Math.min(100, Math.round((uniqueArtistsPlayed / Math.max(1, totalPlays)) * 115));
  const topTrackShare =
    obsessedTrack && totalPlays > 0 ? obsessedTrack.plays / totalPlays : 0;
  const focoScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(topTrackShare * 110 + (1 - variacaoScore / 100) * 30));

  const impressionAxes = {
    consistencia: consistenciaScore,
    taxaDescoberta: discoveryScore,
    variacao: variacaoScore,
    foco: focoScore,
    taxaRepeticao: repeatScore,
  };

  const impressionCards = {
    consistencia: toLevel(consistenciaScore, '#7C6CF6'),
    repeticao: toLevel(repeatScore, '#5EE0B5'),
    descoberta: toLevel(discoveryScore, '#5EE0B5'),
    foco: toLevel(focoScore, '#7C6CF6'),
  };

  // =========================================================================
  // CREATIVE, DYNAMIC, CONTEXT-AWARE INSIGHTS GENERATOR
  // =========================================================================

  // 1. Radar Musical Insight
  let radarInsight =
    'Radar em espera: importe suas faixas e dê o primeiro play — seu perfil ganha forma a cada música escutada.';
  if (totalPlays > 0) {
    if (repeatScore >= 72 && discoveryScore < 45) {
      radarInsight = `Retorno afetivo: você volta às mesmas faixas como quem relê um capítulo favorito${
        obsessedTrack ? ` — "${obsessedTrack.title}" já virou ponto de retorno seguro.` : '.'
      }`;
    } else if (discoveryScore >= 75 && uniqueArtistsPlayed >= 3) {
      radarInsight =
        'Curiosidade à flor da pele: você quase não repete faixas e está sempre abrindo novos caminhos sonoros.';
    } else if (repeatScore >= 50 && discoveryScore >= 50) {
      radarInsight =
        'Equilíbrio raro: você explora bastante, mas mantém uma identidade clara entre novidade e apego.';
    } else if (energyScore >= 72) {
      radarInsight =
        'Seu radar pulsa alto: batidas intensas e clima acelerado dominam o centro da sua rotação.';
    } else {
      radarInsight =
        'Escuta contemplativa e sem pressa: você prefere atmosfera densa a barulho passageiro.';
    }
  }

  // 2. Coeficiente Musical Insight
  let coefficientInsight =
    'Catálogo em repouso: os três anéis medem quanto da sua biblioteca já ganhou vida entre faixas, álbuns e artistas.';
  if (totalPlays > 0) {
    if (coefficientScore >= 80) {
      coefficientInsight = `Imersão quase total: você já percorreu ${uniqueTracksPlayed} de ${tracks.length} faixas — quase nada fica encostado na estante.`;
    } else if (artistsRingPct >= tracksRingPct + 15) {
      coefficientInsight = `Passeio amplo pelo catálogo: ${uniqueArtistsPlayed} ${
        uniqueArtistsPlayed === 1 ? 'artista' : 'artistas'
      } já passaram pelos seus fones, mas ainda há lados B esperando descoberta.`;
    } else if (uniqueAlbumsPlayed <= 2 && totalPlays >= 4) {
      coefficientInsight =
        'Mergulho profundo: você se dedica a poucos discos de cada vez — sinal de quem saboreia um álbum inteiro antes de virar a página.';
    } else {
      coefficientInsight = `Aquecimento sonoro: com ${uniqueTracksPlayed} ${
        uniqueTracksPlayed === 1 ? 'faixa' : 'faixas'
      } e ${uniqueAlbumsPlayed} ${
        uniqueAlbumsPlayed === 1 ? 'álbum' : 'álbuns'
      } ativos, sua biblioteca está ganhando ritmo.`;
    }
  }

  // 3. Horário de Pico Insight
  let peakHourInsight =
    'Relógio polar pronto: assim que você ouvir algumas músicas, ele revela em que horas do dia sua trilha ganha força.';
  if (peakHour !== null) {
    const hFmt = `${String(peakHour).padStart(2, '0')}h`;
    if (peakHour >= 0 && peakHour <= 5) {
      peakHourInsight = `Madrugada sonora: seu pico às ${hFmt} entrega sessões silenciosas quando o resto do mundo já desligou.`;
    } else if (peakHour >= 6 && peakHour <= 11) {
      peakHourInsight = `Café e fones de ouvido: às ${hFmt} você já está calibrando o humor do dia com música.`;
    } else if (peakHour >= 12 && peakHour <= 17) {
      peakHourInsight = `Ritmo de tarde produtiva: seu ápice às ${hFmt} transforma a metade do dia no seu palco principal.`;
    } else {
      peakHourInsight = `Ritual noturno confirmado: às ${hFmt} o volume sobe e sua escuta atinge o ponto mais intenso do dia.`;
    }
  }

  // 4. Música por Década Insight
  let decadeInsight =
    'Linha do tempo musical: o ano das suas faixas importadas organiza sua viagem sonora década por década.';
  if (topDecade) {
    if (activeDecadesCount >= 3) {
      decadeInsight = `Viajante do tempo: sua estante atravessa ${activeDecadesCount} décadas, com coração batendo mais forte nos ${topDecade.label}.`;
    } else if (topDecade.decadeKey === '60s' || topDecade.decadeKey === '70s') {
      decadeInsight = `Alma vintage: os ${topDecade.label} ditam a textura orgânica da sua biblioteca atual.`;
    } else if (topDecade.decadeKey === '80s') {
      decadeInsight =
        'Memória afetiva dos Anos 80: sintetizadores e guitarras com reverb comandam a sua rotação.';
    } else if (topDecade.decadeKey === '90s') {
      decadeInsight =
        'Nostalgia crua dos Anos 90: esta década mora de aluguel grátis nos seus fones em alta definição.';
    } else if (topDecade.decadeKey === '2000s' || topDecade.decadeKey === '2010s') {
      decadeInsight = `Clássicos recentes: os ${topDecade.label} formam a espinha dorsal do seu repertório com identidade própria.`;
    } else {
      decadeInsight =
        'Sintonizado no agora: os Anos 2020 lideram suas reproduções com lançamentos frescos e produção contemporânea.';
    }
  }

  // 5. Impressão Musical Lead + Insight
  let impressionLeadText =
    'Ouça algumas faixas para revelar sua assinatura comportamental no radar.';
  let impressionInsight =
    'Assinatura comportamental: a Impressão Musical cruza consistência, foco, variação e repetição para traduzir o seu jeito único de escutar.';

  if (totalPlays > 0) {
    if (
      impressionCards.consistencia.label === 'Alta' &&
      impressionCards.foco.label === 'Alta'
    ) {
      impressionLeadText = 'Consistência firme com foco quase cirúrgico.';
      impressionInsight =
        'Consistência firme com foco cirúrgico: quando uma música conquista espaço na sua semana, ela vira ritual diário.';
    } else if (impressionCards.descoberta.label === 'Alta') {
      impressionLeadText = 'Exploração aberta com sede constante por novas faixas.';
      impressionInsight =
        'Exploração aberta e sede por novidade: alta taxa de descoberta sem medo de mudar de clima no meio da sessão.';
    } else if (impressionCards.repeticao.label === 'Alta') {
      impressionLeadText = 'Apego sincero às faixas que definem o seu momento.';
      impressionInsight =
        'Apego sincero às faixas do momento: o botão de repetir trabalha dobrado para extrair cada detalhe de poucas músicas.';
    } else {
      impressionLeadText = 'Exploras bastante, mas manténs uma identidade clara.';
      impressionInsight = `Identidade em equilíbrio: consistência ${impressionCards.consistencia.label.toLowerCase()} e descoberta ${impressionCards.descoberta.label.toLowerCase()} caminhando juntas na sua escuta.`;
    }
  }

  return {
    totalPlays,
    totalListenedMinutes,
    streakDays,
    streakTrend,
    todayPlaysCount,
    previousDayPlaysCount,
    recordedDays,
    uniqueTracksPlayed,
    uniqueArtistsPlayed,
    uniqueAlbumsPlayed,
    uniqueGenresCount,
    avgRepeatsPerTrack,
    avgPlaysPerActiveDay,
    newTracksLast7d,
    newTracksLast30d,
    dominantMood,
    favoriteEra,
    obsessedTrack,
    radarProfile,
    radarTraits,
    radarInsight,
    coefficientScore,
    coefficientRings: {
      tracksPct: tracksRingPct,
      albumsPct: albumsRingPct,
      artistsPct: artistsRingPct,
    },
    coefficientInsight,
    hourlyCounts,
    peakHour,
    avgTracksPerDay: avgPlaysPerActiveDay,
    peakHourInsight,
    timelineByFilter: buildTimelineForEvents(events),
    decadeBars,
    decadeInsight,
    topTracks,
    derivedAlbums,
    derivedArtists,
    tagCloud,
    impressionAxes,
    impressionCards,
    impressionLeadText,
    impressionInsight,
  };
}

/**
 * Computes a complete FullListeningStats view scoped to any global StatsPeriodFilter
 * ('Hoje', 'Ontem', '7 dias', '30 dias', or 'Desde o início') while preserving the
 * real all-time streak & day comparison indicator.
 */
export function computePeriodStats(
  tracks: Track[],
  allEvents: ListeningEvent[],
  diaryEntries: DiaryEntry[],
  allTimeStats: FullListeningStats,
  period: StatsPeriodFilter
): { stats: FullListeningStats; scopedEvents: ListeningEvent[] } {
  if (period === 'Desde o início') {
    return { stats: allTimeStats, scopedEvents: allEvents };
  }

  const scopedEvents = filterEventsByStatsPeriod(allEvents, period);
  const playsByTrack = new Map<string, number>();
  scopedEvents.forEach((ev) => {
    playsByTrack.set(ev.trackId, (playsByTrack.get(ev.trackId) ?? 0) + 1);
  });

  const scopedTracks: Track[] = tracks.map((t) => ({
    ...t,
    plays: playsByTrack.get(t.id) ?? 0,
  }));

  const computed = computeFullStats(scopedTracks, scopedEvents, diaryEntries);
  return {
    scopedEvents,
    stats: {
      ...computed,
      streakDays: allTimeStats.streakDays,
      streakTrend: allTimeStats.streakTrend,
      todayPlaysCount: allTimeStats.todayPlaysCount,
      previousDayPlaysCount: allTimeStats.previousDayPlaysCount,
      recordedDays: allTimeStats.recordedDays,
      timelineByFilter: allTimeStats.timelineByFilter,
    },
  };
}
