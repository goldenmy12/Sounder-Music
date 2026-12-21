import { classifyTrackMoodAndProfile, type TrackMoodTag } from '../audio/moodAnalyzer';
import { toLocalDateKey } from '../data/musicData';
import type { ListeningEvent, Track } from '../types/music';

export type TimeSlot = 'madrugada' | 'manha' | 'tarde' | 'noite';

export type DynamicPlaylistCategory =
  | 'ritual'
  | 'favoritas'
  | 'descoberta'
  | 'nostalgia'
  | 'genero'
  | 'mood'
  | 'habito'
  | 'formato'
  | 'retrospectiva'
  | 'fallback';

export interface DynamicPlaylist {
  id: string;
  ruleId: string;
  title: string;
  reasonText: string;
  /** Optional substring inside reasonText to subtly highlight in bold */
  reasonHighlight?: string;
  trackIds: string[];
  coverTrackId: string;
  score: number;
  category: DynamicPlaylistCategory;
  iconKind: 'clock' | 'info' | 'compass' | 'heart' | 'disc';
  generatedAtIso: string;
  timeSlot: TimeSlot;
  dateKey: string;
}

export interface DynamicPlaylistRuleCandidate {
  id: string;
  ruleId: string;
  title: string;
  reasonText: string;
  reasonHighlight?: string;
  trackIds: string[];
  coverTrackId: string;
  score: number;
  category: DynamicPlaylistCategory;
  iconKind: 'clock' | 'info' | 'compass' | 'heart' | 'disc';
}

export interface DynamicPlaylistContext {
  tracks: Track[];
  events: ListeningEvent[];
  trackById: Map<string, Track>;
  now: Date;
  nowMs: number;
  dateKey: string;
  timeSlot: TimeSlot;
  weekdayIndex: number; // 0 = Sunday .. 6 = Saturday
  historySpanDays: number;
  seed: number;
  recent7dPlays: Map<string, number>;
  prev7dPlays: Map<string, number>;
  recent30dPlays: Map<string, number>;
  weekdayPlays: Map<string, number>;
  slotPlays: Map<string, number>;
  slotGenrePlays: Map<string, number>;
  eventCountByTrack: Map<string, number>;
  skipCountByTrack: Map<string, number>;
  lastPlayedMsByTrack: Map<string, number>;
}

export interface DynamicPlaylistRule {
  id: string;
  isFallback?: boolean;
  evaluate: (ctx: DynamicPlaylistContext) => DynamicPlaylistRuleCandidate | null;
}

const CACHE_STORAGE_KEY = 'sounder_dynamic_playlists_cache_v2';
const MIN_TRACKS_PER_PLAYLIST = 4;
const TARGET_PLAYLIST_TRACK_COUNT = 12;
const MIN_CARDS = 5;
const MAX_CARDS = 7;

const MS_DAY = 24 * 60 * 60 * 1000;

const WEEKDAY_CONFIG: Record<
  number,
  { title: string; pluralPt: string; highlight: string }
> = {
  0: { title: 'DOMINGO CALMO', pluralPt: 'os domingos', highlight: 'domingos' },
  1: { title: 'PLAYLIST DE SEGUNDA', pluralPt: 'as segundas', highlight: 'segundas' },
  2: { title: 'PLAYLIST DE TERÇA', pluralPt: 'as terças', highlight: 'terças' },
  3: { title: 'MEIO DE SEMANA', pluralPt: 'as quartas', highlight: 'quartas' },
  4: { title: 'QUINTA NO FONE', pluralPt: 'as quintas', highlight: 'quintas' },
  5: { title: 'SEXTOU', pluralPt: 'as sextas', highlight: 'sextas' },
  6: { title: 'SÁBADO DE SOM', pluralPt: 'os sábados', highlight: 'sábados' },
};

export function getCurrentTimeSlot(date: Date = new Date()): TimeSlot {
  const h = date.getHours();
  if (h >= 0 && h <= 5) return 'madrugada';
  if (h >= 6 && h <= 11) return 'manha';
  if (h >= 12 && h <= 17) return 'tarde';
  return 'noite';
}

function getSlotForHour(hour: number): TimeSlot {
  if (hour >= 0 && hour <= 5) return 'madrugada';
  if (hour >= 6 && hour <= 11) return 'manha';
  if (hour >= 12 && hour <= 17) return 'tarde';
  return 'noite';
}

function getTimeSlotLabelPt(slot: TimeSlot): string {
  switch (slot) {
    case 'madrugada':
      return 'na madrugada';
    case 'manha':
      return 'de manhã';
    case 'tarde':
      return 'à tarde';
    case 'noite':
      return 'à noite';
  }
}

function seededNoise(str: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function hashString(str: string): number {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function pickBestCoverTrackId(trackIds: string[], trackById: Map<string, Track>): string {
  for (const id of trackIds) {
    const t = trackById.get(id);
    if (t && t.coverUrl) return t.id;
  }
  return trackIds[0] ?? '';
}

function isLosslessTrack(track: Track): boolean {
  const fmt = (track.formatLabel || '').toLowerCase();
  const ql = (track.qualityLine || '').toLowerCase();
  return (
    /flac|alac|wav|aiff|dsd|pcm/.test(fmt) ||
    /flac|alac|wav|lossless|24-?bit/.test(ql)
  );
}

function isCalmGenre(genre: string): boolean {
  return /jazz|blues|ambient|lo-?fi|clássic|classic|mpb|folk|acoustic|acústic|bossa|soul|chill|indie|piano|instrumental/i.test(
    genre
  );
}

function isUpbeatGenre(genre: string): boolean {
  return /rock|metal|punk|eletr|electronic|dance|house|techno|pop|hip-?hop|rap|funk|disco|drum|kuduro|afrobeat|reggaeton|trap/i.test(
    genre
  );
}

function getSkipRate(track: Track, ctx: DynamicPlaylistContext): number {
  const skips = (track.skipCount ?? 0) + (ctx.skipCountByTrack.get(track.id) ?? 0);
  const plays = Math.max(track.plays, ctx.eventCountByTrack.get(track.id) ?? 0);
  if (plays + skips === 0) return 0;
  return skips / (plays + skips);
}

function buildContext(
  tracks: Track[],
  events: ListeningEvent[],
  now: Date,
  refreshSeed: number
): DynamicPlaylistContext {
  const nowMs = now.getTime();
  const dateKey = toLocalDateKey(now);
  const timeSlot = getCurrentTimeSlot(now);
  const weekdayIndex = now.getDay();
  const trackById = new Map(tracks.map((t) => [t.id, t]));

  const recent7dPlays = new Map<string, number>();
  const prev7dPlays = new Map<string, number>();
  const recent30dPlays = new Map<string, number>();
  const weekdayPlays = new Map<string, number>();
  const slotPlays = new Map<string, number>();
  const slotGenrePlays = new Map<string, number>();
  const eventCountByTrack = new Map<string, number>();
  const skipCountByTrack = new Map<string, number>();
  const lastPlayedMsByTrack = new Map<string, number>();

  let earliestEventMs = nowMs;

  tracks.forEach((t) => {
    if (t.lastPlayedIso) {
      const ms = new Date(t.lastPlayedIso).getTime();
      if (Number.isFinite(ms)) {
        lastPlayedMsByTrack.set(t.id, ms);
        if (ms < earliestEventMs) earliestEventMs = ms;
      }
    }
  });

  events.forEach((ev) => {
    const dt = new Date(ev.playedAtIso);
    const ms = dt.getTime();
    if (!Number.isFinite(ms)) return;
    if (ms < earliestEventMs) earliestEventMs = ms;

    if (ev.skipped) {
      skipCountByTrack.set(ev.trackId, (skipCountByTrack.get(ev.trackId) ?? 0) + 1);
      return;
    }

    eventCountByTrack.set(ev.trackId, (eventCountByTrack.get(ev.trackId) ?? 0) + 1);
    const prevLast = lastPlayedMsByTrack.get(ev.trackId) ?? 0;
    if (ms > prevLast) lastPlayedMsByTrack.set(ev.trackId, ms);

    const ageMs = nowMs - ms;
    if (ageMs <= 7 * MS_DAY) {
      recent7dPlays.set(ev.trackId, (recent7dPlays.get(ev.trackId) ?? 0) + 1);
    } else if (ageMs <= 14 * MS_DAY) {
      prev7dPlays.set(ev.trackId, (prev7dPlays.get(ev.trackId) ?? 0) + 1);
    }
    if (ageMs <= 30 * MS_DAY) {
      recent30dPlays.set(ev.trackId, (recent30dPlays.get(ev.trackId) ?? 0) + 1);
    }

    if (dt.getDay() === weekdayIndex) {
      weekdayPlays.set(ev.trackId, (weekdayPlays.get(ev.trackId) ?? 0) + 1);
    }

    if (getSlotForHour(dt.getHours()) === timeSlot) {
      slotPlays.set(ev.trackId, (slotPlays.get(ev.trackId) ?? 0) + 1);
      const liveGenre = trackById.get(ev.trackId)?.genre || ev.genre || 'Alternativo';
      slotGenrePlays.set(liveGenre, (slotGenrePlays.get(liveGenre) ?? 0) + 1);
    }
  });

  const historySpanDays = Math.max(0, Math.floor((nowMs - earliestEventMs) / MS_DAY));
  const seed = hashString(`${dateKey}:${timeSlot}`) + refreshSeed * 7919;

  return {
    tracks,
    events,
    trackById,
    now,
    nowMs,
    dateKey,
    timeSlot,
    weekdayIndex,
    historySpanDays,
    seed,
    recent7dPlays,
    prev7dPlays,
    recent30dPlays,
    weekdayPlays,
    slotPlays,
    slotGenrePlays,
    eventCountByTrack,
    skipCountByTrack,
    lastPlayedMsByTrack,
  };
}

function finalizeCandidate(
  ruleId: string,
  title: string,
  reasonText: string,
  orderedTracks: Track[],
  score: number,
  category: DynamicPlaylistCategory,
  iconKind: DynamicPlaylistRuleCandidate['iconKind'],
  ctx: DynamicPlaylistContext,
  reasonHighlight?: string
): DynamicPlaylistRuleCandidate | null {
  const uniqueIds = Array.from(new Set(orderedTracks.map((t) => t.id))).slice(
    0,
    TARGET_PLAYLIST_TRACK_COUNT
  );
  if (uniqueIds.length < MIN_TRACKS_PER_PLAYLIST) return null;

  return {
    id: `dyn-${ruleId}-${ctx.dateKey}-${ctx.timeSlot}`,
    ruleId,
    title,
    reasonText,
    reasonHighlight,
    trackIds: uniqueIds,
    coverTrackId: pickBestCoverTrackId(uniqueIds, ctx.trackById),
    score,
    category,
    iconKind,
  };
}

/* ============================================================================
 * EXTENSIBLE RULE REGISTRY (5 Mandatory + 16 Smart Contextual + 3 Fallbacks)
 * ============================================================================ */

const DYNAMIC_PLAYLIST_RULES: DynamicPlaylistRule[] = [
  // --------------------------------------------------------------------------
  // 1. MANDATORY: Playlist do Dia da Semana
  // --------------------------------------------------------------------------
  {
    id: 'weekday-ritual',
    evaluate: (ctx) => {
      const wd = WEEKDAY_CONFIG[ctx.weekdayIndex] ?? WEEKDAY_CONFIG[1];
      const matched = ctx.tracks
        .filter((t) => (ctx.weekdayPlays.get(t.id) ?? 0) > 0)
        .sort((a, b) => {
          const diff = (ctx.weekdayPlays.get(b.id) ?? 0) - (ctx.weekdayPlays.get(a.id) ?? 0);
          return diff !== 0 ? diff : b.plays - a.plays;
        });

      if (matched.length < MIN_TRACKS_PER_PLAYLIST) return null;

      const reason =
        ctx.weekdayIndex === 1
          ? `Porque você sempre começa ${wd.pluralPt} com estas músicas`
          : ctx.weekdayIndex === 5
            ? `Porque você sempre abre ${wd.pluralPt} com estas músicas`
            : ctx.weekdayIndex === 0 || ctx.weekdayIndex === 6
              ? `Porque você costuma ouvir estas músicas aos ${wd.highlight}`
              : `Porque você costuma ouvir estas músicas nas ${wd.highlight}`;

      return finalizeCandidate(
        'weekday-ritual',
        wd.title,
        reason,
        matched,
        96,
        'ritual',
        'clock',
        ctx,
        wd.highlight
      );
    },
  },

  // --------------------------------------------------------------------------
  // 2. MANDATORY: Músicas que Você Ama (favoritadas + alta frequência + baixos skips)
  // --------------------------------------------------------------------------
  {
    id: 'loved-favorites',
    evaluate: (ctx) => {
      const scored = ctx.tracks
        .map((t) => {
          const recentPlays = ctx.recent30dPlays.get(t.id) ?? 0;
          const skipRate = getSkipRate(t, ctx);
          const likedRecently =
            t.liked &&
            t.likedAtIso &&
            ctx.nowMs - new Date(t.likedAtIso).getTime() <= 21 * MS_DAY;
          const base =
            (t.liked ? 32 : 0) +
            (likedRecently ? 24 : 0) +
            Math.min(28, t.plays * 3.5) +
            recentPlays * 4 -
            skipRate * 35;
          return { track: t, score: base, likedRecently };
        })
        .filter((item) => item.track.liked || (item.track.plays >= 2 && getSkipRate(item.track, ctx) < 0.25))
        .sort((a, b) => b.score - a.score);

      const likedCount = scored.filter((s) => s.track.liked).length;
      if (scored.length < MIN_TRACKS_PER_PLAYLIST || (likedCount === 0 && ctx.events.length < 4)) {
        return null;
      }

      const hasRecentLikes = scored.some((s) => s.likedRecently);
      const reason = hasRecentLikes
        ? 'Porque você favoritou nos últimos dias e quase nunca pula'
        : likedCount >= 2
          ? 'Suas favoritas com maior frequência e quase nenhum pulo'
          : 'As faixas que você mais repete sem pular nos últimos dias';

      return finalizeCandidate(
        'loved-favorites',
        'MÚSICAS QUE VOCÊ AMA',
        reason,
        scored.map((s) => s.track),
        likedCount >= 2 ? 95 : 86,
        'favoritas',
        'heart',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 3. MANDATORY: Explore Mais Sua Biblioteca (não tocadas ou pouquíssimo tocadas)
  // --------------------------------------------------------------------------
  {
    id: 'explore-library',
    evaluate: (ctx) => {
      const neverPlayed = ctx.tracks.filter((t) => t.plays === 0);
      const barelyPlayed = ctx.tracks.filter((t) => t.plays === 1);
      const pool = neverPlayed.length >= MIN_TRACKS_PER_PLAYLIST
        ? neverPlayed
        : [...neverPlayed, ...barelyPlayed];

      if (pool.length < MIN_TRACKS_PER_PLAYLIST) return null;

      const ordered = [...pool].sort(
        (a, b) =>
          a.plays - b.plays ||
          seededNoise(a.id, ctx.seed + 17) - seededNoise(b.id, ctx.seed + 17)
      );

      const reason =
        neverPlayed.length >= MIN_TRACKS_PER_PLAYLIST
          ? `Músicas que estão na sua biblioteca, mas você ainda não ouviu (${neverPlayed.length})`
          : 'Faixas da sua biblioteca local que ainda foram tocadas pouquíssimas vezes';

      return finalizeCandidate(
        'explore-library',
        'EXPLORE MAIS SUA BIBLIOTECA',
        reason,
        ordered,
        neverPlayed.length >= 6 ? 90 : 80,
        'descoberta',
        'info',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 4. MANDATORY: Tá Lembrando Dessas? (>2 meses sem ouvir, ou >30d se histórico curto)
  // --------------------------------------------------------------------------
  {
    id: 'remember-these',
    evaluate: (ctx) => {
      const thresholdDays = ctx.historySpanDays >= 60 ? 60 : 30;
      const thresholdMs = thresholdDays * MS_DAY;

      const dormant = ctx.tracks
        .filter((t) => {
          if (t.plays < 1) return false;
          const lastMs = ctx.lastPlayedMsByTrack.get(t.id);
          if (!lastMs) return false;
          return ctx.nowMs - lastMs >= thresholdMs;
        })
        .sort((a, b) => {
          const scoreA = a.plays * 4 + (ctx.nowMs - (ctx.lastPlayedMsByTrack.get(a.id) ?? 0)) / (15 * MS_DAY);
          const scoreB = b.plays * 4 + (ctx.nowMs - (ctx.lastPlayedMsByTrack.get(b.id) ?? 0)) / (15 * MS_DAY);
          return scoreB - scoreA;
        });

      if (dormant.length < MIN_TRACKS_PER_PLAYLIST) return null;

      const oldestMs = Math.min(
        ...dormant.map((t) => ctx.lastPlayedMsByTrack.get(t.id) ?? ctx.nowMs)
      );
      const monthsAgo = Math.max(1, Math.floor((ctx.nowMs - oldestMs) / (30 * MS_DAY)));
      const reason =
        thresholdDays >= 60
          ? `Porque você não ouve essas músicas há mais de ${Math.max(2, monthsAgo)} meses`
          : 'Porque você gostava dessas faixas, mas não toca há mais de 30 dias';

      return finalizeCandidate(
        'remember-these',
        'TÁ LEMBRANDO DESSAS?',
        reason,
        dormant,
        92,
        'nostalgia',
        'clock',
        ctx,
        thresholdDays >= 60 ? `mais de ${Math.max(2, monthsAgo)} meses` : 'mais de 30 dias'
      );
    },
  },

  // --------------------------------------------------------------------------
  // 5. MANDATORY: Hora do [Gênero] (gênero mais escutado na faixa de horário atual)
  // --------------------------------------------------------------------------
  {
    id: 'genre-time-slot',
    evaluate: (ctx) => {
      const sortedSlotGenres = Array.from(ctx.slotGenrePlays.entries()).sort((a, b) => b[1] - a[1]);
      let chosenGenre: string | null = null;
      let fromHistory = false;

      for (const [genre] of sortedSlotGenres) {
        const count = ctx.tracks.filter(
          (t) => t.genre.toLowerCase() === genre.toLowerCase()
        ).length;
        if (count >= MIN_TRACKS_PER_PLAYLIST) {
          chosenGenre = genre;
          fromHistory = true;
          break;
        }
      }

      if (!chosenGenre) {
        // Fallback to largest genre in library matching slot vibe
        const genreGroups = new Map<string, Track[]>();
        ctx.tracks.forEach((t) => {
          const g = (t.genre || 'Alternativo').trim();
          const list = genreGroups.get(g) ?? [];
          list.push(t);
          genreGroups.set(g, list);
        });
        const eligible = Array.from(genreGroups.entries())
          .filter(([, list]) => list.length >= MIN_TRACKS_PER_PLAYLIST)
          .sort((a, b) => b[1].length - a[1].length);
        if (eligible.length > 0) {
          chosenGenre = eligible[0][0];
        }
      }

      if (!chosenGenre) return null;

      const genreTracks = ctx.tracks
        .filter((t) => t.genre.toLowerCase() === chosenGenre!.toLowerCase())
        .sort((a, b) => {
          const slotDiff = (ctx.slotPlays.get(b.id) ?? 0) - (ctx.slotPlays.get(a.id) ?? 0);
          return (
            slotDiff ||
            b.plays - a.plays ||
            seededNoise(a.id, ctx.seed + 31) - seededNoise(b.id, ctx.seed + 31)
          );
        });

      const upperGenre = chosenGenre.toUpperCase();
      const isFeminineGenre = /^(eletr|mpb|clássic|classic|bossa|música|musica|opera|ópera|salsa|cumbia|bachata|kizomba|semba)/i.test(
        chosenGenre.trim()
      );
      const title =
        ctx.timeSlot === 'noite'
          ? `NOITE DE ${upperGenre}`
          : ctx.timeSlot === 'madrugada'
            ? `MADRUGADA DE ${upperGenre}`
            : ctx.timeSlot === 'manha'
              ? `MANHÃ DE ${upperGenre}`
              : isFeminineGenre
                ? `HORA DA ${upperGenre}`
                : `HORA DO ${upperGenre}`;

      const reason = fromHistory
        ? `Porque na maioria das vezes você ouve ${chosenGenre} ${getTimeSlotLabelPt(ctx.timeSlot)}`
        : `Seleção de ${chosenGenre} preparada para ouvir ${getTimeSlotLabelPt(ctx.timeSlot)}`;

      return finalizeCandidate(
        'genre-time-slot',
        title,
        reason,
        genreTracks,
        fromHistory ? 93 : 78,
        'genero',
        'clock',
        ctx,
        chosenGenre
      );
    },
  },

  // --------------------------------------------------------------------------
  // 6. MOOD / HORÁRIO: Madrugada Silenciosa
  // --------------------------------------------------------------------------
  {
    id: 'late-night-calm',
    evaluate: (ctx) => {
      const calm = ctx.tracks
        .filter((t) => t.audioProfile.energia <= 60 || isCalmGenre(t.genre))
        .sort((a, b) => {
          const scoreA = (100 - a.audioProfile.energia) + (ctx.slotPlays.get(a.id) ?? 0) * 14;
          const scoreB = (100 - b.audioProfile.energia) + (ctx.slotPlays.get(b.id) ?? 0) * 14;
          return scoreB - scoreA;
        });

      if (calm.length < MIN_TRACKS_PER_PLAYLIST) return null;
      const isNightWindow = ctx.timeSlot === 'madrugada' || ctx.timeSlot === 'noite';
      const score = ctx.timeSlot === 'madrugada' ? 91 : isNightWindow ? 79 : 54;

      return finalizeCandidate(
        'late-night-calm',
        'MADRUGADA SILENCIOSA',
        'Faixas calmas e atmosféricas para desacelerar no fim do dia',
        calm,
        score,
        'mood',
        'clock',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 7. MOOD / HORÁRIO: Energia da Manhã
  // --------------------------------------------------------------------------
  {
    id: 'morning-energy',
    evaluate: (ctx) => {
      const upbeat = ctx.tracks
        .filter((t) => t.audioProfile.energia >= 60 || (t.audioProfile.humor ?? t.audioProfile.alegria) >= 70 || isUpbeatGenre(t.genre))
        .sort((a, b) => {
          const sA = a.audioProfile.energia * 0.5 + (a.audioProfile.humor ?? a.audioProfile.alegria) * 0.5 + (ctx.slotPlays.get(a.id) ?? 0) * 10;
          const sB = b.audioProfile.energia * 0.5 + (b.audioProfile.humor ?? b.audioProfile.alegria) * 0.5 + (ctx.slotPlays.get(b.id) ?? 0) * 10;
          return sB - sA;
        });

      if (upbeat.length < MIN_TRACKS_PER_PLAYLIST) return null;
      const score = ctx.timeSlot === 'manha' ? 90 : ctx.timeSlot === 'tarde' ? 62 : 46;

      return finalizeCandidate(
        'morning-energy',
        'ENERGIA DA MANHÃ',
        'Seleção vibrante para dar ritmo ao começo do seu dia',
        upbeat,
        score,
        'mood',
        'compass',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 8. MOOD / HORÁRIO: Fim de Tarde
  // --------------------------------------------------------------------------
  {
    id: 'late-afternoon',
    evaluate: (ctx) => {
      const warm = ctx.tracks
        .filter((t) => t.audioProfile.energia >= 42 && t.audioProfile.energia <= 78)
        .sort((a, b) => {
          const sA = (a.audioProfile.humor ?? a.audioProfile.alegria) * 0.6 + a.audioProfile.dancabilidade * 0.4 + seededNoise(a.id, ctx.seed + 59) * 12;
          const sB = (b.audioProfile.humor ?? b.audioProfile.alegria) * 0.6 + b.audioProfile.dancabilidade * 0.4 + seededNoise(b.id, ctx.seed + 59) * 12;
          return sB - sA;
        });

      if (warm.length < MIN_TRACKS_PER_PLAYLIST) return null;
      const h = ctx.now.getHours();
      const score = h >= 15 && h <= 19 ? 88 : ctx.timeSlot === 'tarde' ? 76 : 50;

      return finalizeCandidate(
        'late-afternoon',
        'FIM DE TARDE',
        'Clima equilibrado e envolvente para embalar o pôr do sol',
        warm,
        score,
        'mood',
        'clock',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 9. MOOD / ENERGIA: Ritmo Acelerado
  // --------------------------------------------------------------------------
  {
    id: 'fast-pace',
    evaluate: (ctx) => {
      const high = ctx.tracks
        .filter((t) => t.audioProfile.energia >= 70 || t.audioProfile.dancabilidade >= 72 || isUpbeatGenre(t.genre))
        .sort(
          (a, b) =>
            b.audioProfile.energia +
            b.audioProfile.dancabilidade -
            (a.audioProfile.energia + a.audioProfile.dancabilidade)
        );

      if (high.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'fast-pace',
        'RITMO ACELERADO',
        'Faixas com batida intensa e alta energia da sua coleção',
        high,
        ctx.timeSlot === 'tarde' || ctx.timeSlot === 'manha' ? 77 : 66,
        'mood',
        'compass',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 10. MOOD / ENERGIA: Foco Sem Pressa
  // --------------------------------------------------------------------------
  {
    id: 'unhurried-focus',
    evaluate: (ctx) => {
      const focused = ctx.tracks
        .filter((t) => t.durationSec >= 210 && (t.audioProfile.energia <= 66 || isCalmGenre(t.genre)))
        .sort((a, b) => b.durationSec - a.durationSec);

      if (focused.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'unhurried-focus',
        'FOCO SEM PRESSA',
        'Músicas mais longas e constantes para concentrar sem distrações',
        focused,
        ctx.timeSlot === 'manha' || ctx.timeSlot === 'tarde' ? 74 : 64,
        'mood',
        'info',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // MOOD: the color of the last days (what you have been feeling, in songs)
  // --------------------------------------------------------------------------
  {
    id: 'recent-mood',
    evaluate: (ctx) => {
      const since = ctx.nowMs - 4 * MS_DAY;
      const moodOf = new Map<string, ReturnType<typeof classifyTrackMoodAndProfile>>();
      const assess = (t: Track) => {
        let a = moodOf.get(t.id);
        if (!a) {
          a = classifyTrackMoodAndProfile({
            id: t.id,
            title: t.title,
            artist: t.artist,
            genre: t.genre,
            releaseYear: t.releaseYear,
            bpm: t.bpm,
            lyrics: t.lyrics,
          });
          moodOf.set(t.id, a);
        }
        return a;
      };
      const weights = new Map<TrackMoodTag, number>();
      let counted = 0;
      for (const ev of ctx.events) {
        if (ev.skipped) continue;
        const ts = Date.parse(ev.playedAtIso);
        if (!Number.isFinite(ts) || ts < since) continue;
        const t = ctx.trackById.get(ev.trackId);
        if (!t) continue;
        const tag = assess(t).moodTag;
        if (tag === 'Focado') continue;
        weights.set(tag, (weights.get(tag) ?? 0) + 1);
        counted++;
      }
      if (counted < 5) return null;
      const [topTag, topWeight] = [...weights.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
      if (!topTag || !topWeight || topWeight / counted < 0.38) return null;

      const COPY: Record<Exclude<TrackMoodTag, 'Focado'>, { title: string; text: string; hl: string }> = {
        Melancólico: {
          title: 'PARA DIAS NUBLADOS',
          text: 'Você anda numa fase mais melancólica. Separei músicas que entendem esse momento',
          hl: 'melancólica',
        },
        Energético: {
          title: 'NA MESMA ENERGIA',
          text: 'Seus últimos dias foram de muita energia. Aqui vai mais combustível',
          hl: 'muita energia',
        },
        Calmo: {
          title: 'NA MESMA SINTONIA',
          text: 'Você tem escutado coisas mais calmas. Separei outras no mesmo clima',
          hl: 'mais calmas',
        },
        Nostálgico: {
          title: 'VOLTA NO TEMPO',
          text: 'Você anda num clima nostálgico. Separei mais músicas que lembram outros tempos',
          hl: 'nostálgico',
        },
      };
      const copy = COPY[topTag as Exclude<TrackMoodTag, 'Focado'>];
      if (!copy) return null;

      const matching = ctx.tracks
        .filter((t) => assess(t).moodTag === topTag && getSkipRate(t, ctx) < 0.5)
        .map((t) => {
          // Songs from the same color, mixing ones you know with ones you have not heard lately
          const recentPlays = ctx.recent7dPlays.get(t.id) ?? 0;
          const known = Math.min(18, Math.log2(1 + (ctx.eventCountByTrack.get(t.id) ?? t.plays)) * 6);
          const score = known - (recentPlays > 2 ? 10 : 0) + seededNoise(t.id, ctx.seed + 71) * 16;
          return { t, score };
        })
        .sort((a, b) => b.score - a.score)
        .map((x) => x.t);
      if (matching.length < MIN_TRACKS_PER_PLAYLIST) return null;

      return finalizeCandidate(
        'recent-mood',
        copy.title,
        copy.text,
        matching,
        86,
        'mood',
        'heart',
        ctx,
        copy.hl
      );
    },
  },

  // --------------------------------------------------------------------------
  // 11. DESCOBERTA: Novas na Biblioteca
  // --------------------------------------------------------------------------
  {
    id: 'new-in-library',
    evaluate: (ctx) => {
      const recentAdded = ctx.tracks
        .filter((t) => {
          const ms = new Date(t.addedAtIso).getTime();
          return Number.isFinite(ms) && ctx.nowMs - ms <= 21 * MS_DAY;
        })
        .sort((a, b) => new Date(b.addedAtIso).getTime() - new Date(a.addedAtIso).getTime());

      if (recentAdded.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'new-in-library',
        'NOVAS NA BIBLIOTECA',
        'As músicas que chegaram mais recentemente ao seu dispositivo',
        recentAdded,
        82,
        'descoberta',
        'compass',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 12. HÁBITO: Em Alta Essa Semana (salto recente de reproduções)
  // --------------------------------------------------------------------------
  {
    id: 'trending-week',
    evaluate: (ctx) => {
      const rising = ctx.tracks
        .map((t) => {
          const w1 = ctx.recent7dPlays.get(t.id) ?? 0;
          const w2 = ctx.prev7dPlays.get(t.id) ?? 0;
          return { track: t, w1, delta: w1 - w2 };
        })
        .filter((x) => x.w1 > 0)
        .sort((a, b) => b.delta - a.delta || b.w1 - a.w1);

      if (rising.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'trending-week',
        'EM ALTA ESSA SEMANA',
        'Faixas que ganharam força nos seus fones nos últimos 7 dias',
        rising.map((r) => r.track),
        89,
        'habito',
        'compass',
        ctx,
        'últimos 7 dias'
      );
    },
  },

  // --------------------------------------------------------------------------
  // 13. HÁBITO: Quase Favoritas (muito ouvidas, mas ainda sem favoritar)
  // --------------------------------------------------------------------------
  {
    id: 'almost-favorites',
    evaluate: (ctx) => {
      const candidates = ctx.tracks
        .filter((t) => !t.liked && t.plays >= 2 && getSkipRate(t, ctx) <= 0.25)
        .sort((a, b) => b.plays - a.plays);

      if (candidates.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'almost-favorites',
        'QUASE FAVORITAS',
        'Músicas que você ouve bastante, mas ainda não marcou com coração',
        candidates,
        85,
        'habito',
        'heart',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 14. HÁBITO: Sem Pular (taxa baixíssima de skips)
  // --------------------------------------------------------------------------
  {
    id: 'no-skips',
    evaluate: (ctx) => {
      const loyal = ctx.tracks
        .filter((t) => t.plays >= 2 && getSkipRate(t, ctx) <= 0.1)
        .sort((a, b) => b.plays - a.plays);

      if (loyal.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'no-skips',
        'SEM PULAR',
        'Faixas que você sempre escuta até o final, com zero pulos',
        loyal,
        81,
        'habito',
        'info',
        ctx,
        'zero pulos'
      );
    },
  },

  // --------------------------------------------------------------------------
  // 15. FORMATO: Sessão Lossless (FLAC / ALAC / WAV)
  // --------------------------------------------------------------------------
  {
    id: 'lossless-session',
    evaluate: (ctx) => {
      const lossless = ctx.tracks
        .filter(isLosslessTrack)
        .sort(
          (a, b) =>
            b.plays - a.plays ||
            seededNoise(a.id, ctx.seed + 71) - seededNoise(b.id, ctx.seed + 71)
        );

      if (lossless.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'lossless-session',
        'SESSÃO LOSSLESS',
        `Som sem perdas: apenas faixas em alta fidelidade (FLAC/WAV) da sua coleção`,
        lossless,
        84,
        'formato',
        'disc',
        ctx,
        'alta fidelidade'
      );
    },
  },

  // --------------------------------------------------------------------------
  // 16. ESTRUTURA: Curtas e Diretas (< 3 min)
  // --------------------------------------------------------------------------
  {
    id: 'short-and-sweet',
    evaluate: (ctx) => {
      const shorts = ctx.tracks
        .filter((t) => t.durationSec > 45 && t.durationSec <= 185)
        .sort(
          (a, b) =>
            b.plays - a.plays ||
            seededNoise(a.id, ctx.seed + 83) - seededNoise(b.id, ctx.seed + 83)
        );

      if (shorts.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'short-and-sweet',
        'CURTAS E DIRETAS',
        'Faixas rápidas de até 3 minutos para ouvir sem enrolação',
        shorts,
        70,
        'formato',
        'clock',
        ctx,
        'até 3 minutos'
      );
    },
  },

  // --------------------------------------------------------------------------
  // 17. ESTRUTURA: Jornadas Longas (>= 4m30)
  // --------------------------------------------------------------------------
  {
    id: 'long-journeys',
    evaluate: (ctx) => {
      const longs = ctx.tracks
        .filter((t) => t.durationSec >= 270)
        .sort((a, b) => b.durationSec - a.durationSec);

      if (longs.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'long-journeys',
        'JORNADAS LONGAS',
        'Músicas extensas da sua biblioteca para mergulhar sem pressa',
        longs,
        72,
        'formato',
        'disc',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // 18. HÁBITO / DESCOBERTA: Mistura Inesperada (2 gêneros/artistas mais alternados)
  // --------------------------------------------------------------------------
  {
    id: 'unexpected-mix',
    evaluate: (ctx) => {
      // Find the pair of genres most frequently alternating in consecutive listening events
      const pairCounts = new Map<string, { g1: string; g2: string; count: number }>();
      for (let i = 0; i < ctx.events.length - 1; i++) {
        const a = ctx.trackById.get(ctx.events[i].trackId)?.genre || ctx.events[i].genre;
        const b = ctx.trackById.get(ctx.events[i + 1].trackId)?.genre || ctx.events[i + 1].genre;
        if (!a || !b || a.toLowerCase() === b.toLowerCase()) continue;
        const [g1, g2] = a.localeCompare(b) <= 0 ? [a, b] : [b, a];
        const key = `${g1.toLowerCase()}||${g2.toLowerCase()}`;
        const prev = pairCounts.get(key);
        if (prev) prev.count += 1;
        else pairCounts.set(key, { g1, g2, count: 1 });
      }

      let pair = Array.from(pairCounts.values()).sort((a, b) => b.count - a.count)[0];
      if (!pair) {
        const genres = Array.from(new Set(ctx.tracks.map((t) => t.genre).filter(Boolean)));
        if (genres.length < 2) return null;
        pair = { g1: genres[0], g2: genres[1], count: 0 };
      }

      const pool1 = ctx.tracks.filter((t) => t.genre.toLowerCase() === pair.g1.toLowerCase());
      const pool2 = ctx.tracks.filter((t) => t.genre.toLowerCase() === pair.g2.toLowerCase());
      if (pool1.length < 2 || pool2.length < 2) return null;

      // Interleave both genres
      const interleaved: Track[] = [];
      const maxLen = Math.max(pool1.length, pool2.length);
      for (let i = 0; i < maxLen; i++) {
        if (pool1[i]) interleaved.push(pool1[i]);
        if (pool2[i]) interleaved.push(pool2[i]);
      }

      return finalizeCandidate(
        'unexpected-mix',
        'MISTURA INESPERADA',
        pair.count > 0
          ? `Porque você vive alternando entre ${pair.g1} e ${pair.g2} nas suas sessões`
          : `Um encontro entre ${pair.g1} e ${pair.g2} direto da sua biblioteca`,
        interleaved,
        pair.count >= 2 ? 83 : 67,
        'descoberta',
        'compass',
        ctx,
        `${pair.g1} e ${pair.g2}`
      );
    },
  },

  // --------------------------------------------------------------------------
  // 19. RETROSPECTIVA: Mais Ouvidas do Mês
  // --------------------------------------------------------------------------
  {
    id: 'top-of-month',
    evaluate: (ctx) => {
      const monthTop = ctx.tracks
        .filter((t) => (ctx.recent30dPlays.get(t.id) ?? 0) > 0)
        .sort(
          (a, b) =>
            (ctx.recent30dPlays.get(b.id) ?? 0) - (ctx.recent30dPlays.get(a.id) ?? 0) ||
            b.plays - a.plays
        );

      if (monthTop.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'top-of-month',
        'MAIS OUVIDAS DO MÊS',
        'As faixas que comandaram seus fones nos últimos 30 dias',
        monthTop,
        84,
        'retrospectiva',
        'clock',
        ctx,
        'últimos 30 dias'
      );
    },
  },

  // --------------------------------------------------------------------------
  // 20. RETROSPECTIVA: Tops do Seu Artista
  // --------------------------------------------------------------------------
  {
    id: 'artist-spotlight',
    evaluate: (ctx) => {
      const artistBuckets = new Map<string, { name: string; tracks: Track[]; plays: number }>();
      ctx.tracks.forEach((t) => {
        const entry = artistBuckets.get(t.artistId) ?? { name: t.artist, tracks: [], plays: 0 };
        entry.tracks.push(t);
        entry.plays += t.plays;
        artistBuckets.set(t.artistId, entry);
      });

      const eligible = Array.from(artistBuckets.values())
        .filter((a) => a.tracks.length >= MIN_TRACKS_PER_PLAYLIST)
        .sort((a, b) => b.plays - a.plays || b.tracks.length - a.tracks.length);

      if (eligible.length === 0) return null;
      // Rotate among top 3 eligible artists by day/seed so it stays fresh
      const pick = eligible[ctx.seed % Math.min(3, eligible.length)];
      const ordered = [...pick.tracks].sort((a, b) => b.plays - a.plays);

      return finalizeCandidate(
        'artist-spotlight',
        `TOPS DE ${pick.name.toUpperCase()}`,
        pick.plays > 0
          ? `Porque ${pick.name} é um dos nomes mais presentes na sua rotação`
          : `Um mergulho especial nas faixas de ${pick.name} na sua biblioteca`,
        ordered,
        pick.plays >= 4 ? 83 : 68,
        'retrospectiva',
        'disc',
        ctx,
        pick.name
      );
    },
  },

  // --------------------------------------------------------------------------
  // 21. RETROSPECTIVA / DESCOBERTA: Lado B da Biblioteca
  // --------------------------------------------------------------------------
  {
    id: 'library-b-sides',
    evaluate: (ctx) => {
      // Find albums that have plays, then surface their least-played tracks
      const albumMap = new Map<string, Track[]>();
      ctx.tracks.forEach((t) => {
        const arr = albumMap.get(t.albumId) ?? [];
        arr.push(t);
        albumMap.set(t.albumId, arr);
      });

      const bSides: Track[] = [];
      albumMap.forEach((albTracks) => {
        if (albTracks.length < 3) return;
        const maxPlays = Math.max(...albTracks.map((t) => t.plays));
        if (maxPlays < 2) return;
        const hidden = albTracks
          .filter((t) => t.plays <= Math.max(1, Math.floor(maxPlays * 0.35)))
          .sort((a, b) => a.plays - b.plays);
        bSides.push(...hidden.slice(0, 2));
      });

      if (bSides.length < MIN_TRACKS_PER_PLAYLIST) return null;
      return finalizeCandidate(
        'library-b-sides',
        'LADO B DA BIBLIOTECA',
        'Faixas menos tocadas de álbuns que você já adora ouvir',
        bSides,
        79,
        'descoberta',
        'disc',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // FALLBACK 1: Recém-adicionadas (biblioteca nova sem histórico)
  // --------------------------------------------------------------------------
  {
    id: 'fallback-recent',
    isFallback: true,
    evaluate: (ctx) => {
      const newest = [...ctx.tracks].sort(
        (a, b) => new Date(b.addedAtIso).getTime() - new Date(a.addedAtIso).getTime()
      );
      return finalizeCandidate(
        'fallback-recent',
        'RECÉM-ADICIONADAS',
        'As faixas importadas mais recentemente para começar a ouvir agora',
        newest,
        40,
        'fallback',
        'compass',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // FALLBACK 2: Descobrir Aleatório (ordem aleatória espalhando artistas)
  // --------------------------------------------------------------------------
  {
    id: 'fallback-shuffle',
    isFallback: true,
    evaluate: (ctx) => {
      const shuffled = [...ctx.tracks].sort(
        (a, b) => seededNoise(a.id, ctx.seed + 101) - seededNoise(b.id, ctx.seed + 101)
      );
      return finalizeCandidate(
        'fallback-shuffle',
        'DESCOBRIR ALEATÓRIO',
        'Uma mistura variada da sua biblioteca offline selecionada para hoje',
        shuffled,
        36,
        'fallback',
        'compass',
        ctx
      );
    },
  },

  // --------------------------------------------------------------------------
  // FALLBACK 3: Seus Álbuns (uma faixa destaque por álbum)
  // --------------------------------------------------------------------------
  {
    id: 'fallback-albums',
    isFallback: true,
    evaluate: (ctx) => {
      const seenAlbum = new Set<string>();
      const highlights: Track[] = [];
      const sorted = [...ctx.tracks].sort(
        (a, b) => b.plays - a.plays || seededNoise(a.id, ctx.seed + 131) - seededNoise(b.id, ctx.seed + 131)
      );
      for (const t of sorted) {
        if (!seenAlbum.has(t.albumId)) {
          seenAlbum.add(t.albumId);
          highlights.push(t);
        }
      }
      if (highlights.length < MIN_TRACKS_PER_PLAYLIST) {
        for (const t of sorted) {
          if (!highlights.some((h) => h.id === t.id)) highlights.push(t);
          if (highlights.length >= TARGET_PLAYLIST_TRACK_COUNT) break;
        }
      }
      return finalizeCandidate(
        'fallback-albums',
        'SEUS ÁLBUNS',
        'Um passeio pelos álbuns guardados no seu dispositivo',
        highlights,
        32,
        'fallback',
        'disc',
        ctx
      );
    },
  },
];

/**
 * Generates 5 to 7 diverse, relevant dynamic playlists for the current moment
 * using strictly local listening stats and library metadata.
 */
export function generateDynamicPlaylists(
  tracks: Track[],
  events: ListeningEvent[],
  options?: { now?: Date; refreshSeed?: number }
): DynamicPlaylist[] {
  if (tracks.length < MIN_TRACKS_PER_PLAYLIST) return [];

  const now = options?.now ?? new Date();
  const refreshSeed = options?.refreshSeed ?? 0;
  const ctx = buildContext(tracks, events, now, refreshSeed);

  const primaryCandidates: DynamicPlaylistRuleCandidate[] = [];
  const fallbackCandidates: DynamicPlaylistRuleCandidate[] = [];

  for (const rule of DYNAMIC_PLAYLIST_RULES) {
    const candidate = rule.evaluate(ctx);
    if (!candidate) continue;
    // Slight deterministic daily jitter so secondary playlists rotate naturally across days/refreshes
    const jitter = seededNoise(rule.id, ctx.seed) * 4.5;
    candidate.score += jitter;
    if (rule.isFallback) fallbackCandidates.push(candidate);
    else primaryCandidates.push(candidate);
  }

  primaryCandidates.sort((a, b) => b.score - a.score);
  fallbackCandidates.sort((a, b) => b.score - a.score);

  const combinedPool = [...primaryCandidates, ...fallbackCandidates];
  const selected: DynamicPlaylist[] = [];
  const usedTrackFrequency = new Map<string, number>();
  const usedCoverKeys = new Set<string>();
  const targetCount = Math.min(MAX_CARDS, Math.max(MIN_CARDS, primaryCandidates.length));
  const generatedAtIso = now.toISOString();

  // Greedy diversity selection: reduce track overlap and prevent duplicate featured covers
  const remaining = [...combinedPool];

  while (selected.length < targetCount && remaining.length > 0) {
    let bestIdx = 0;
    let bestAdjustedScore = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const overlapCount = cand.trackIds.filter((id) => (usedTrackFrequency.get(id) ?? 0) > 0).length;
      const overlapRatio = overlapCount / Math.max(1, cand.trackIds.length);
      // Penalize heavy track overlap so side-by-side cards stay fresh & varied
      const adjusted = cand.score - overlapRatio * 26;
      if (adjusted > bestAdjustedScore) {
        bestAdjustedScore = adjusted;
        bestIdx = i;
      }
    }

    const picked = remaining.splice(bestIdx, 1)[0];
    if (!picked) break;

    // Reorder picked trackIds slightly to surface tracks not yet featured on previous cards first
    const reorderedIds = [...picked.trackIds].sort((a, b) => {
      const freqDiff = (usedTrackFrequency.get(a) ?? 0) - (usedTrackFrequency.get(b) ?? 0);
      return freqDiff;
    });

    // Guarantee distinct cover artwork whenever an alternative cover exists in the playlist
    let chosenCoverTrackId = picked.coverTrackId;
    const initialCoverTrack = ctx.trackById.get(chosenCoverTrackId);
    const initialCoverKey = initialCoverTrack?.coverUrl || initialCoverTrack?.albumId || chosenCoverTrackId;

    if (usedCoverKeys.has(initialCoverKey)) {
      const altId = reorderedIds.find((id) => {
        const t = ctx.trackById.get(id);
        if (!t || !t.coverUrl) return false;
        const key = t.coverUrl || t.albumId;
        return !usedCoverKeys.has(key);
      });
      if (altId) {
        chosenCoverTrackId = altId;
      } else {
        const anyAlt = reorderedIds.find((id) => {
          const t = ctx.trackById.get(id);
          const key = t?.coverUrl || t?.albumId || id;
          return !usedCoverKeys.has(key);
        });
        if (anyAlt) chosenCoverTrackId = anyAlt;
      }
    }

    const finalCoverTrack = ctx.trackById.get(chosenCoverTrackId);
    const finalCoverKey = finalCoverTrack?.coverUrl || finalCoverTrack?.albumId || chosenCoverTrackId;
    usedCoverKeys.add(finalCoverKey);

    reorderedIds.forEach((id) => {
      usedTrackFrequency.set(id, (usedTrackFrequency.get(id) ?? 0) + 1);
    });

    selected.push({
      ...picked,
      trackIds: reorderedIds,
      coverTrackId: chosenCoverTrackId,
      generatedAtIso,
      timeSlot: ctx.timeSlot,
      dateKey: ctx.dateKey,
    });
  }

  return selected;
}

interface DynamicPlaylistCachePayload {
  cacheKey: string;
  playlists: DynamicPlaylist[];
}

function buildLibrarySignature(tracks: Track[], events: ListeningEvent[]): string {
  const likedCount = tracks.reduce((s, t) => s + (t.liked ? 1 : 0), 0);
  const latestEventId = events[0]?.id ?? 'none';
  return `${tracks.length}:${likedCount}:${events.length}:${latestEventId}`;
}

export function getDynamicPlaylistsCacheKey(
  tracks: Track[],
  events: ListeningEvent[],
  now: Date = new Date(),
  refreshSeed = 0
): string {
  const dateKey = toLocalDateKey(now);
  const slot = getCurrentTimeSlot(now);
  const sig = buildLibrarySignature(tracks, events);
  return `${dateKey}|${slot}|${refreshSeed}|${sig}`;
}

export function loadCachedDynamicPlaylists(cacheKey: string): DynamicPlaylist[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DynamicPlaylistCachePayload;
    if (parsed.cacheKey === cacheKey && Array.isArray(parsed.playlists)) {
      return parsed.playlists;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedDynamicPlaylists(cacheKey: string, playlists: DynamicPlaylist[]): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: DynamicPlaylistCachePayload = { cacheKey, playlists };
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDynamicPlaylistsWithCache(
  tracks: Track[],
  events: ListeningEvent[],
  options?: { now?: Date; refreshSeed?: number; forceRefresh?: boolean }
): DynamicPlaylist[] {
  if (tracks.length < MIN_TRACKS_PER_PLAYLIST) return [];
  const now = options?.now ?? new Date();
  const refreshSeed = options?.refreshSeed ?? 0;
  const cacheKey = getDynamicPlaylistsCacheKey(tracks, events, now, refreshSeed);

  if (!options?.forceRefresh) {
    const cached = loadCachedDynamicPlaylists(cacheKey);
    if (cached && cached.length > 0) {
      return cached;
    }
  }

  const fresh = generateDynamicPlaylists(tracks, events, { now, refreshSeed });
  if (fresh.length > 0) {
    saveCachedDynamicPlaylists(cacheKey, fresh);
  }
  return fresh;
}

/**
 * Formats 3 to 4 real track titles separated by commas ending with "e outros".
 */
export function buildTrackPreviewSubtitle(tracks: Track[]): string {
  if (tracks.length === 0) return '';
  const shown = tracks.slice(0, tracks.length > 4 ? 4 : 3).map((t) => t.title.trim());
  return `${shown.join(', ')} e outros`;
}
