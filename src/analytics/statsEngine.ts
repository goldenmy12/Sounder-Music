import {
  extractTrackArtists,
  getGenreGroupKey,
  normalizeGenreLabel,
  splitGenreNames,
} from '../audio/metadataParser';
import { classifyTrackMoodAndProfile, describeRadarProfile } from '../audio/moodAnalyzer';
import { slugifyId, toLocalDateKey } from '../data/musicData';
import type { AppLanguage } from '../i18n/translations';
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
  label: 'Alta' | 'Média' | 'Baixa' | 'High' | 'Medium' | 'Low';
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

const DECADE_BUCKETS: Array<{
  key: string;
  label: string;
  labelEn: string;
  min: number;
  max: number;
}> = [
  { key: '60s', label: 'Anos 60', labelEn: '1960s', min: 1960, max: 1969 },
  { key: '70s', label: 'Anos 70', labelEn: '1970s', min: 1970, max: 1979 },
  { key: '80s', label: 'Anos 80', labelEn: '1980s', min: 1980, max: 1989 },
  { key: '90s', label: 'Anos 90', labelEn: '1990s', min: 1990, max: 1999 },
  { key: '2000s', label: 'Anos 2000', labelEn: '2000s', min: 2000, max: 2009 },
  { key: '2010s', label: 'Anos 2010', labelEn: '2010s', min: 2010, max: 2019 },
  { key: '2020s', label: 'Anos 2020', labelEn: '2020s', min: 2020, max: 2029 },
];

const WEEKDAYS_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const WEEKDAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PT_MONTHS_SHORT = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];
const EN_MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function buildRecordedDays(
  events: ListeningEvent[],
  lang: AppLanguage = 'pt'
): RecordedDayItem[] {
  if (events.length === 0) return [];
  const todayKey = toLocalDateKey(new Date());
  const countsByDate = new Map<string, number>();

  events.forEach((ev) => {
    const dt = new Date(ev.playedAtIso);
    const key = toLocalDateKey(dt);
    if (key > todayKey) return;
    countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
  });

  const months = lang === 'en' ? EN_MONTHS_SHORT : PT_MONTHS_SHORT;

  return Array.from(countsByDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([dateKey, count]) => {
      const [yStr, mStr, dStr] = dateKey.split('-');
      const dayNum = String(Number(dStr));
      const monthIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
      const monthStr = months[monthIdx];
      const isToday = dateKey === todayKey;
      const yearSuffix = Number(yStr) !== new Date().getFullYear() ? ` ${yStr}` : '';
      return {
        dateKey,
        shortLabel: dayNum,
        fullLabel:
          lang === 'en'
            ? isToday
              ? `Today, ${monthStr} ${dayNum}`
              : `${monthStr} ${dayNum}${yearSuffix}`
            : isToday
              ? `Hoje, ${dayNum} de ${monthStr}`
              : `${dayNum} de ${monthStr}${yearSuffix}`,
        isToday,
        count,
      };
    });
}

function toLevel(score: number, primaryColor: string, lang: AppLanguage = 'pt'): ImpressionLevel {
  if (score >= 67) return { score, label: lang === 'en' ? 'High' : 'Alta', color: primaryColor };
  if (score >= 34) return { score, label: lang === 'en' ? 'Medium' : 'Média', color: '#5EE0B5' };
  return { score, label: lang === 'en' ? 'Low' : 'Baixa', color: '#E87564' };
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

/** Monday 00:00 (local time) of the week that contains `d`. */
export function startOfWeekMonday(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const jsDay = x.getDay(); // 0=Sun..6=Sat
  x.setDate(x.getDate() - (jsDay === 0 ? 6 : jsDay - 1));
  return x;
}

export function timelineWeekdayLabels(lang: AppLanguage = 'pt'): string[] {
  return lang === 'en' ? WEEKDAYS_EN : WEEKDAYS_PT;
}

/** Plays per weekday (Mon..Sun) inside the week that starts at `weekStart`. */
export function weekdayCountsForWeek(
  events: ListeningEvent[],
  weekStart: Date,
  lang: AppLanguage = 'pt'
): Array<{ day: string; value: number }> {
  const end = new Date(weekStart);
  end.setDate(end.getDate() + 7);
  const startMs = weekStart.getTime();
  const endMs = end.getTime();
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const ev of events) {
    const t = Date.parse(ev.playedAtIso);
    if (!(t >= startMs && t < endMs)) continue;
    const jsDay = new Date(t).getDay();
    counts[jsDay === 0 ? 6 : jsDay - 1] += 1;
  }
  return timelineWeekdayLabels(lang).map((day, idx) => ({ day, value: counts[idx] }));
}

export function buildTimelineForEvents(
  events: ListeningEvent[],
  lang: AppLanguage = 'pt'
): Record<TimelineFilter, Array<{ day: string; value: number }>> {
  const weekdays = timelineWeekdayLabels(lang);
  const thisWeek = startOfWeekMonday(new Date());
  const lastWeek = new Date(thisWeek);
  lastWeek.setDate(lastWeek.getDate() - 7);

  const allCounts = [0, 0, 0, 0, 0, 0, 0];
  for (const ev of events) {
    const jsDay = new Date(ev.playedAtIso).getDay(); // 0=Sun..6=Sat
    if (Number.isNaN(jsDay)) continue;
    allCounts[jsDay === 0 ? 6 : jsDay - 1] += 1;
  }

  return {
    Semana: weekdayCountsForWeek(events, thisWeek, lang),
    SemanaPassada: weekdayCountsForWeek(events, lastWeek, lang),
    Tudo: weekdays.map((day, idx) => ({ day, value: allCounts[idx] })),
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
  diaryEntries: DiaryEntry[],
  lang: AppLanguage = 'pt'
): FullListeningStats {
  const isEn = lang === 'en';
  const { albums: derivedAlbums, artists: derivedArtists } = deriveAlbumsAndArtists(tracks);
  const totalPlays = events.length;
  const totalListenedMinutes = Math.round(
    events.reduce((sum, e) => sum + e.listenedSec, 0) / 60
  );
  const streakDays = computeStreakDays(events);
  const { streakTrend, todayPlaysCount, previousDayPlaysCount } = computeStreakTrend(events);
  const recordedDays = buildRecordedDays(events, lang);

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
  const realActiveDaysCount = activeDateKeys.size;
  const isCalibrating = totalPlays > 0 && (totalPlays < 40 || realActiveDaysCount < 5);

  const avgRepeatsPerTrack =
    uniqueTracksPlayed > 0 ? Number((totalPlays / uniqueTracksPlayed).toFixed(1)) : 0;
  const avgPlaysPerActiveDay =
    totalPlays > 0 ? Math.round(totalPlays / activeDaysCount) : 0;

  // 1. Separate Initial Library from Real Discoveries using persisted initialScanDate
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const INITIAL_SCAN_STORAGE_KEY = 'sounder_initial_scan_date_v1';
  let initialScanDateMs = Date.now();
  try {
    const rawScan = typeof localStorage !== 'undefined' ? localStorage.getItem(INITIAL_SCAN_STORAGE_KEY) : null;
    const parsedScan = rawScan ? Number(rawScan) : NaN;
    if (Number.isFinite(parsedScan) && parsedScan > 0) {
      initialScanDateMs = parsedScan;
    } else if (tracks.length > 0) {
      let earliest = Date.now();
      for (const t of tracks) {
        if (t.addedAtIso) {
          const ts = Date.parse(t.addedAtIso);
          if (Number.isFinite(ts) && ts < earliest) earliest = ts;
        }
      }
      initialScanDateMs = earliest;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(INITIAL_SCAN_STORAGE_KEY, String(initialScanDateMs));
      }
    }
  } catch {
    // Ignore restricted storage
  }

  const isInitialCatalogTrack = (track: Track | undefined): boolean => {
    if (!track || !track.addedAtIso) return true;
    const addedMs = Date.parse(track.addedAtIso);
    if (!Number.isFinite(addedMs)) return true;
    return addedMs <= initialScanDateMs + 60_000;
  };

  // Track artist play counts to detect habitual vs. genuinely new artists after calibration
  const artistTotalPlaysMap = new Map<string, number>();
  events.forEach((ev) => {
    const primary = (extractTrackArtists(ev.artist, ev.title)[0] || ev.artist).toLowerCase();
    artistTotalPlaysMap.set(primary, (artistTotalPlaysMap.get(primary) ?? 0) + 1);
  });

  // Discovery counts (only tracks added AFTER initialScanDate + 60s, or new artists after calibration)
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
  let realDiscoveryPlays = 0;

  firstPlayByTrack.forEach((firstTs, trackId) => {
    const t = trackById.get(trackId);
    const addedAfterInitial = !isInitialCatalogTrack(t);
    const primaryArt = t ? (extractTrackArtists(t.artist, t.title)[0] || t.artist).toLowerCase() : '';
    const artistCount = primaryArt ? (artistTotalPlaysMap.get(primaryArt) ?? 0) : 0;
    const isNewArtistAfterCalibration = !isCalibrating && artistCount > 0 && artistCount <= 2;

    if (addedAfterInitial || isNewArtistAfterCalibration) {
      realDiscoveryPlays += 1;
      if (nowMs - firstTs <= ms7d) newTracksLast7d += 1;
      if (nowMs - firstTs <= ms30d) newTracksLast30d += 1;
    }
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
    label: isEn ? bucket.labelEn : bucket.label,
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
  const favoriteEra = topDecade ? topDecade.label : isEn ? 'No era' : 'Sem era';

  // Dominant Mood (uses diary entries if present, else inferred from peak hour + repeat depth)
  const translateMood = (raw: string): string => {
    if (!isEn) return raw;
    const map: Record<string, string> = {
      Nostálgico: 'Nostalgic',
      Calmo: 'Calm',
      Melancólico: 'Melancholic',
      Energético: 'Energetic',
      Noturno: 'Nocturnal',
      Introspectivo: 'Introspective',
      Explorador: 'Explorer',
      Focado: 'Focused',
      Calibrando: 'Calibrating',
      Aguardando: 'Waiting',
    };
    return map[raw] ?? raw;
  };

  // Hybrid mood & audio profile aggregation across listening events
  const moodWeights = new Map<string, number>();
  const addMood = (mood: string, w: number) => moodWeights.set(mood, (moodWeights.get(mood) ?? 0) + w);
  let sumEnergy = 0;
  let sumValence = 0;
  let sumDance = 0;
  let sumMelancholy = 0;
  let sumAtmosphere = 0;
  let sumBpm = 0;
  let totalCompleted = 0;
  let totalSkipped = 0;
  let totalExpectedSec = 0;
  let totalListenedFromEvents = 0;
  if (totalPlays > 0) {
    // One assessment per track (it is the same for every play of that track)
    const assessmentByTrack = new Map<string, ReturnType<typeof classifyTrackMoodAndProfile>>();
    for (const ev of events) {
      const t = trackById.get(ev.trackId);
      let assessment = assessmentByTrack.get(ev.trackId);
      if (!assessment) {
        assessment = classifyTrackMoodAndProfile({
          id: ev.trackId,
          title: t?.title ?? ev.title,
          artist: t?.artist ?? ev.artist,
          genre: t?.genre ?? ev.genre,
          releaseYear: t?.releaseYear ?? ev.year,
          bpm: t?.bpm,
          lyrics: t?.lyrics,
        });
        assessmentByTrack.set(ev.trackId, assessment);
      }
      // "Focado" is the no-clear-color tag: it counts less so real colors can surface
      addMood(assessment.moodTag, assessment.moodTag === 'Focado' ? 0.6 : 1);
      sumEnergy += assessment.energyScore;
      sumValence += assessment.valenceScore;
      sumDance += assessment.danceScore;
      sumMelancholy += assessment.melancholyScore;
      sumAtmosphere += assessment.atmosphereScore;
      sumBpm += assessment.estimatedBpm;
      totalListenedFromEvents += Math.max(0, ev.listenedSec);
      totalExpectedSec += Math.max(60, t?.durationSec ?? 210);
    }
    tracks.forEach((t) => {
      totalCompleted += t.completedPlays ?? 0;
      totalSkipped += t.skipCount ?? 0;
    });
  }
  const avgBpmVal = totalPlays > 0 ? Math.round(sumBpm / totalPlays) : 0;

  // Diary moods are what the user said they felt: each entry weighs like several plays
  const diaryWeight = Math.max(2, totalPlays * 0.08);
  diaryEntries.forEach((d) => addMood(d.mood, diaryWeight));

  // Dominant mood = the strongest share of the mix. When no color clearly leads (or only
  // "Focado" does), describe the listening behavior instead.
  let dominantMoodRaw = 'Aguardando';
  const rankedMoods = Array.from(moodWeights.entries()).sort((a, b) => b[1] - a[1]);
  if (rankedMoods.length > 0) {
    const totalWeight = rankedMoods.reduce((s, [, w]) => s + w, 0);
    const [topMood, topWeight] = rankedMoods[0];
    const nightPlays = hourlyCounts.reduce((s, c, h) => (h >= 21 || h <= 4 ? s + c : s), 0);
    const clearLead = topMood !== 'Focado' && topWeight / totalWeight >= 0.38;
    if (clearLead) {
      dominantMoodRaw = topMood;
    } else if (totalPlays >= 6 && nightPlays / totalPlays >= 0.5) {
      dominantMoodRaw = 'Noturno';
    } else if (avgRepeatsPerTrack >= 2.3) {
      dominantMoodRaw = 'Introspectivo';
    } else if (realDiscoveryPlays >= 4 && uniqueArtistsPlayed >= 4) {
      dominantMoodRaw = 'Explorador';
    } else {
      dominantMoodRaw = topMood;
    }
  }  const dominantMood = translateMood(dominantMoodRaw);

  // Real Sonic & Emotional Radar Musical (0..100 each axis)
  const energyScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(sumEnergy / totalPlays));
  const joyScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(sumValence / totalPlays));
  const melancholyScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(sumMelancholy / totalPlays));
  const danceScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(sumDance / totalPlays));
  const atmosphereScore =
    totalPlays === 0 ? 0 : Math.min(100, Math.round(sumAtmosphere / totalPlays));

  const radarProfile: AudioProfile = {
    energia: energyScore,
    alegria: joyScore,
    melancolia: melancholyScore,
    dancabilidade: danceScore,
    atmosfera: atmosphereScore,
  };

  // Dynamic Sonic Radar Traits
  const radarTraits: string[] = [];
  if (totalPlays === 0) {
    radarTraits.push(
      isEn ? 'No data yet' : 'Sem dados ainda',
      isEn ? 'Import tracks' : 'Importe faixas'
    );
  } else {
    // Mood first (same as the mood card), then what stands out in this profile
    radarTraits.push(dominantMood);
    const standout = describeRadarProfile(radarProfile, isEn).traits.find(
      (trait) => trait.toLowerCase() !== dominantMood.toLowerCase()
    );
    if (standout) radarTraits.push(standout);

    if (peakHour !== null && (peakHour >= 19 || peakHour <= 4)) {
      radarTraits.push(isEn ? 'Night owl' : 'Noturno');
    } else if (peakHour !== null && peakHour >= 6 && peakHour <= 11) {
      radarTraits.push(isEn ? 'Morning' : 'Matinal');
    } else if (danceScore >= 68) {
      radarTraits.push(isEn ? 'Groovy' : 'Dançante');
    } else {
      radarTraits.push(isEn ? 'Afternoon' : 'Vespertino');
    }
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
  const tagCloud: TagCloudItem[] = sortedGenres.slice(0, 36).map(({ label: genre, count }, idx) => {
    const weight = count / topGenreCount;
    const tier =
      idx < 3 || weight >= 0.72
        ? 'primary'
        : idx < 9 || weight >= 0.42
          ? 'secondary'
          : idx < 18 || weight >= 0.2
            ? 'muted'
            : 'subtle';
    return { genre, weight, count, tier };
  });

  // Impressão Musical (pure behavioral listening signature: Consistência, Exploração, Diversidade, Imersão, Repetição)
  const repeatEventsCount = Math.max(0, totalPlays - uniqueTracksPlayed);
  const repeatScore =
    totalPlays === 0
      ? 0
      : Math.min(100, Math.round((repeatEventsCount / Math.max(1, totalPlays)) * 125));

  const uniqueRatio = totalPlays > 0 ? uniqueTracksPlayed / totalPlays : 0;
  const catalogSpread =
    tracks.length > 0 ? uniqueTracksPlayed / Math.max(1, Math.min(tracks.length, 40)) : 0;
  const discoveryScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            uniqueRatio * 62 +
              Math.min(1, catalogSpread) * 23 +
              Math.min(15, realDiscoveryPlays * 2.5)
          )
        );

  const consistenciaScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            Math.min(50, realActiveDaysCount * 10) +
              Math.min(35, streakDays * 9) +
              Math.min(15, totalPlays * 0.4)
          )
        );

  const catalogGenresCount = Math.max(2, new Set(tracks.map((t) => normalizeGenreLabel(t.genre))).size);
  const playedGenreCount = genreBuckets.size;
  const artistSpread =
    uniqueArtistsPlayed / Math.max(2, Math.min(12, derivedArtists.length || uniqueArtistsPlayed || 4));
  const variacaoScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(
            Math.min(1, artistSpread) * 55 +
              Math.min(1, playedGenreCount / Math.min(6, catalogGenresCount)) * 45
          )
        );

  const trackedDecisions = totalCompleted + totalSkipped;
  const completionRate =
    trackedDecisions > 0
      ? totalCompleted / trackedDecisions
      : Math.min(1, totalListenedFromEvents / Math.max(1, totalExpectedSec));
  const avgSecPerPlay = totalPlays > 0 ? totalListenedFromEvents / totalPlays : 0;
  const focoScore =
    totalPlays === 0
      ? 0
      : Math.min(
          100,
          Math.round(completionRate * 68 + Math.min(32, (avgSecPerPlay / 180) * 32))
        );

  const impressionAxes = {
    consistencia: consistenciaScore,
    taxaDescoberta: discoveryScore,
    variacao: variacaoScore,
    foco: focoScore,
    taxaRepeticao: repeatScore,
  };

  const impressionCards = {
    consistencia: toLevel(consistenciaScore, '#E4E4E7', lang),
    repeticao: toLevel(repeatScore, '#5EE0B5', lang),
    descoberta: toLevel(discoveryScore, '#5EE0B5', lang),
    foco: toLevel(focoScore, '#E4E4E7', lang),
  };

  // =========================================================================
  // CREATIVE, DYNAMIC, CONTEXT-AWARE INSIGHTS GENERATOR (PT / EN)
  // =========================================================================

  // 1. Radar Musical Insight (Sonic & Emotional)
  let radarInsight = isEn
    ? 'Radar standing by: import your tracks and press play — your sonic profile takes shape with every song.'
    : 'Radar em espera: importe suas faixas e dê o primeiro play — seu perfil sonoro ganha forma a cada música.';
  if (totalPlays > 0) {
    if (melancholyScore >= 58 && melancholyScore > joyScore + 8) {
      radarInsight = isEn
        ? 'Melancholic signature: introspective weight and rich emotional atmosphere lead what you listen to most.'
        : 'Assinatura melancólica: faixas introspectivas e atmosfera emotiva dominam o centro do seu radar.';
    } else if (joyScore >= 64 && joyScore > melancholyScore + 10) {
      radarInsight = isEn
        ? 'Bright & uplifting radar: positive, energetic grooves shape your main listening rotation.'
        : 'Radar luminoso e alegre: batidas positivas e clima vibrante dão o tom da sua rotação.';
    } else if (energyScore >= 72) {
      radarInsight = isEn
        ? 'High-pulse radar: driving beats and intense energy dominate the center of your rotation.'
        : 'Seu radar pulsa alto: batidas intensas e energia elevada dominam o centro da sua escuta.';
    } else if (atmosphereScore >= 62) {
      radarInsight = isEn
        ? 'Unhurried, atmospheric listening: you favor rich texture and calm depth over passing noise.'
        : 'Escuta atmosférica e sem pressa: você prefere profundidade e textura sonora a barulho passageiro.';
    } else {
      radarInsight = isEn
        ? 'Balanced sonic palette: your listening blends bright energy with moments of deeper reflection.'
        : 'Paleta sonora em equilíbrio: sua escuta alterna entre energia vibrante e faixas mais reflexivas.';
    }
  }

  // 2. Coeficiente Musical Insight
  let coefficientInsight = isEn
    ? 'Catalog at rest: the three rings measure how much of your library has come alive across songs, albums, and artists.'
    : 'Catálogo em repouso: os três anéis medem quanto da sua biblioteca já ganhou vida entre faixas, álbuns e artistas.';
  if (totalPlays > 0) {
    if (coefficientScore >= 80) {
      coefficientInsight = isEn
        ? `Near-total immersion: you’ve played ${uniqueTracksPlayed} of ${tracks.length} songs — almost nothing sits idle on the shelf.`
        : `Imersão quase total: você já percorreu ${uniqueTracksPlayed} de ${tracks.length} faixas — quase nada fica encostado na estante.`;
    } else if (artistsRingPct >= tracksRingPct + 15) {
      coefficientInsight = isEn
        ? `Wide catalog tour: ${uniqueArtistsPlayed} ${
            uniqueArtistsPlayed === 1 ? 'artist has' : 'artists have'
          } passed through your headphones, with deep cuts still waiting.`
        : `Passeio amplo pelo catálogo: ${uniqueArtistsPlayed} ${
            uniqueArtistsPlayed === 1 ? 'artista' : 'artistas'
          } já passaram pelos seus fones, mas ainda há lados B esperando descoberta.`;
    } else if (uniqueAlbumsPlayed <= 2 && totalPlays >= 4) {
      coefficientInsight = isEn
        ? 'Deep dive: you focus on a few records at a time — the sign of someone who savors full albums.'
        : 'Mergulho profundo: você se dedica a poucos discos de cada vez — sinal de quem saboreia um álbum inteiro antes de virar a página.';
    } else {
      coefficientInsight = isEn
        ? `Warming up: with ${uniqueTracksPlayed} ${
            uniqueTracksPlayed === 1 ? 'track' : 'tracks'
          } and ${uniqueAlbumsPlayed} ${
            uniqueAlbumsPlayed === 1 ? 'album' : 'albums'
          } active, your library is finding its groove.`
        : `Aquecimento sonoro: com ${uniqueTracksPlayed} ${
            uniqueTracksPlayed === 1 ? 'faixa' : 'faixas'
          } e ${uniqueAlbumsPlayed} ${
            uniqueAlbumsPlayed === 1 ? 'álbum' : 'álbuns'
          } ativos, sua biblioteca está ganhando ritmo.`;
    }
  }

  // 3. Horário de Pico Insight (mood-aware)
  let peakHourInsight = isEn
    ? 'Polar clock ready: once you listen to a few songs, it reveals which hours of the day your soundtrack peaks.'
    : 'Relógio polar pronto: assim que você ouvir algumas músicas, ele revela em que horas do dia sua trilha ganha força.';
  if (peakHour !== null) {
    const hFmt = `${String(peakHour).padStart(2, '0')}h`;
    const peakEvents = events.filter((ev) => new Date(ev.playedAtIso).getHours() === peakHour);
    const peakMelCount = peakEvents.filter((ev) => {
      const t = trackById.get(ev.trackId);
      const m = classifyTrackMoodAndProfile({
        id: ev.trackId,
        title: t?.title ?? ev.title,
        artist: t?.artist ?? ev.artist,
        genre: t?.genre ?? ev.genre,
        releaseYear: t?.releaseYear ?? ev.year,
        bpm: t?.bpm,
        lyrics: t?.lyrics,
      });
      return m.moodTag === 'Melancólico' || m.melancholyScore >= 58;
    }).length;
    const peakMelShare = peakEvents.length > 0 ? peakMelCount / peakEvents.length : 0;

    if (peakHour >= 0 && peakHour <= 5) {
      peakHourInsight =
        peakMelShare >= 0.4
          ? isEn
            ? `Your late nights around ${hFmt} are deeply introspective — melancholic tracks lead your nocturnal sessions.`
            : `Suas madrugadas por volta das ${hFmt} são sempre introspectivas, guiadas por músicas de pegada mais melancólica.`
          : isEn
            ? `Late-night soundtrack: peaking at ${hFmt} reveals quiet, introspective sessions while the world sleeps.`
            : `Madrugada sonora: seu pico às ${hFmt} entrega sessões silenciosas e introspectivas quando o mundo desliga.`;
    } else if (peakMelShare >= 0.4) {
      peakHourInsight = isEn
        ? `At your peak hour (${hFmt}), melancholic and atmospheric tracks dominate your queue.`
        : `No seu horário de pico (${hFmt}), você costuma ouvir muita música melancólica e atmosférica.`;
    } else if (peakHour >= 6 && peakHour <= 11) {
      peakHourInsight = isEn
        ? `Coffee and headphones: by ${hFmt} you’re already tuning the mood of your day (${avgBpmVal || 105} BPM avg).`
        : `Café e fones de ouvido: às ${hFmt} você já está calibrando o humor do dia (~${avgBpmVal || 105} BPM médios).`;
    } else if (peakHour >= 12 && peakHour <= 17) {
      peakHourInsight = isEn
        ? `Productive afternoon flow: peaking at ${hFmt} turns midday into your main stage.`
        : `Ritmo de tarde produtiva: seu ápice às ${hFmt} transforma a metade do dia no seu palco principal.`;
    } else {
      peakHourInsight = isEn
        ? `Night ritual confirmed: at ${hFmt} the volume rises and your listening hits its daily peak.`
        : `Ritual noturno confirmado: às ${hFmt} o volume sobe e sua escuta atinge o ponto mais intenso do dia.`;
    }
  }

  // 4. Música por Década Insight (includes top songs from top decade)
  let decadeInsight = isEn
    ? 'Musical timeline: release years from your tracks map your sonic journey decade by decade.'
    : 'Linha do tempo musical: o ano das suas faixas importadas organiza sua viagem sonora década por década.';
  if (topDecade) {
    const topDecadeNum = parseInt(topDecade.decadeKey.replace(/\D/g, ''), 10);
    const decadeLeaders = Number.isFinite(topDecadeNum)
      ? tracks
          .filter(
            (t) =>
              t.releaseYear >= topDecadeNum &&
              t.releaseYear < topDecadeNum + 10 &&
              t.plays > 0
          )
          .sort((a, b) => b.plays - a.plays)
          .slice(0, 2)
      : [];
    const songsSuffix =
      decadeLeaders.length > 0
        ? isEn
          ? ` Top picks: ${decadeLeaders.map((t) => `"${t.title}"`).join(' & ')}.`
          : ` Mais ouvidas dessa época: ${decadeLeaders.map((t) => `"${t.title}"`).join(' e ')}.`
        : '';

    if (activeDecadesCount >= 3) {
      decadeInsight = isEn
        ? `Time traveler: your library spans ${activeDecadesCount} decades, led by the ${topDecade.label}.${songsSuffix}`
        : `Viajante do tempo: sua estante atravessa ${activeDecadesCount} décadas, liderada pelos ${topDecade.label}.${songsSuffix}`;
    } else if (topDecade.decadeKey === '60s' || topDecade.decadeKey === '70s') {
      decadeInsight = isEn
        ? `Vintage soul: the ${topDecade.label} shape the organic texture of your current library.${songsSuffix}`
        : `Alma vintage: os ${topDecade.label} ditam a textura orgânica da sua biblioteca atual.${songsSuffix}`;
    } else if (topDecade.decadeKey === '80s') {
      decadeInsight = isEn
        ? `1980s nostalgia: shimmering synths and reverb-drenched guitars lead your rotation.${songsSuffix}`
        : `Memória afetiva dos Anos 80: sintetizadores e guitarras com reverb comandam a sua rotação.${songsSuffix}`;
    } else if (topDecade.decadeKey === '90s') {
      decadeInsight = isEn
        ? `Raw 1990s nostalgia: this decade lives rent-free in your headphones in high definition.${songsSuffix}`
        : `Nostalgia crua dos Anos 90: esta década mora de aluguel grátis nos seus fones em alta definição.${songsSuffix}`;
    } else if (topDecade.decadeKey === '2000s' || topDecade.decadeKey === '2010s') {
      decadeInsight = isEn
        ? `Modern classics: the ${topDecade.label} form the backbone of your collection with unmistakable identity.${songsSuffix}`
        : `Clássicos recentes: os ${topDecade.label} formam a espinha dorsal do seu repertório com identidade própria.${songsSuffix}`;
    } else {
      decadeInsight = isEn
        ? `Tuned to the present: the 2020s lead your plays with fresh releases and modern production.${songsSuffix}`
        : `Sintonizado no agora: os Anos 2020 lideram suas reproduções com lançamentos frescos e produção contemporânea.${songsSuffix}`;
    }
  }

  // 5. Impressão Musical Lead + Insight
  let impressionLeadText = isEn
    ? 'Play a few tracks to uncover your behavioral listening signature.'
    : 'Ouça algumas faixas para revelar sua assinatura comportamental no radar.';
  let impressionInsight = isEn
    ? 'Behavioral signature: Musical Impression blends consistency, exploration, diversity, immersion, and replay rate into your listening profile.'
    : 'Assinatura comportamental: a Impressão Musical cruza consistência, exploração, diversidade, imersão e repetição para traduzir seu jeito único de escutar.';

  if (totalPlays > 0) {
    if (totalPlays < 5) {
      impressionLeadText = isEn
        ? 'Initial listening rhythm taking shape.'
        : 'Ritmo inicial ganhando forma na sua biblioteca.';
      impressionInsight = isEn
        ? `Early behavioral reading based on ${totalPlays} plays across ${realActiveDaysCount} day(s) — every full session refines your fingerprint.`
        : `Leitura comportamental inicial com ${totalPlays} reproduções em ${realActiveDaysCount} dia(s) — cada sessão completa refina sua impressão digital.`;
    } else if (consistenciaScore >= 67 && focoScore >= 67) {
      impressionLeadText = isEn
        ? 'Steady consistency with deep track immersion.'
        : 'Consistência firme com imersão profunda.';
      impressionInsight = isEn
        ? 'Steady consistency with deep immersion: you rarely skip halfway and turn favorite songs into daily rituals.'
        : 'Consistência firme e alta imersão: você raramente pula faixas no meio e transforma suas músicas em ritual diário.';
    } else if (discoveryScore >= 65 && variacaoScore >= 60) {
      impressionLeadText = isEn
        ? 'Open exploration across diverse artists and genres.'
        : 'Exploração aberta por vários artistas e gêneros.';
      impressionInsight = isEn
        ? 'High exploration and diversity: you actively tour different artists, albums, and genres instead of looping one sound.'
        : 'Alta exploração e diversidade: você passeia por múltiplos artistas e gêneros sem medo de mudar de clima.';
    } else if (repeatScore >= 60) {
      impressionLeadText = isEn
        ? 'Strong loyalty to the tracks defining your moment.'
        : 'Apego sincero às faixas que definem o seu momento.';
      impressionInsight = isEn
        ? 'True devotion to your favorite tracks: your replay rate climbs as you savor every detail on repeat.'
        : 'Fidelidade às faixas do momento: sua taxa de repetição sobe enquanto você aproveita cada detalhe no repeat.';
    } else {
      impressionLeadText = isEn
        ? 'Balanced rhythm between discovery, diversity, and focus.'
        : 'Equilíbrio claro entre exploração, diversidade e imersão.';
      impressionInsight = isEn
        ? `Balanced behavioral profile: ${impressionCards.consistencia.label.toLowerCase()} consistency paired with ${impressionCards.descoberta.label.toLowerCase()} exploration.`
        : `Identidade em equilíbrio: consistência ${impressionCards.consistencia.label.toLowerCase()} e exploração ${impressionCards.descoberta.label.toLowerCase()} caminhando juntas.`;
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
    timelineByFilter: buildTimelineForEvents(events, lang),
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
  period: StatsPeriodFilter,
  lang: AppLanguage = 'pt'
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

  const computed = computeFullStats(scopedTracks, scopedEvents, diaryEntries, lang);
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
