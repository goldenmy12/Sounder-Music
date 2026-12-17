import type { ListeningEvent, Track } from '../types/music';
import type { FullListeningStats } from './statsEngine';

const DAILY_MIX_STORAGE_KEY = 'sounder_daily_mix_v1';
export const DAILY_MIX_LOCK_MS = 24 * 60 * 60 * 1000; // 24 hours

interface PersistedDailyMix {
  trackIds: string[];
  generatedAtMs: number;
  reason: string;
}

export interface ResolvedDailyMix {
  tracks: Track[];
  generatedAtMs: number;
  nextRefreshAtMs: number;
  remainingMs: number;
  isLocked: boolean;
  reason: string;
}

function readPersistedMix(): PersistedDailyMix | null {
  try {
    const raw = window.localStorage.getItem(DAILY_MIX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDailyMix>;
    if (
      !Array.isArray(parsed.trackIds) ||
      parsed.trackIds.length === 0 ||
      typeof parsed.generatedAtMs !== 'number' ||
      !Number.isFinite(parsed.generatedAtMs)
    ) {
      return null;
    }
    return {
      trackIds: parsed.trackIds.filter((id): id is string => typeof id === 'string'),
      generatedAtMs: parsed.generatedAtMs,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason
          : 'Com base nas suas métricas reais',
    };
  } catch {
    return null;
  }
}

function writePersistedMix(mix: PersistedDailyMix): void {
  try {
    window.localStorage.setItem(DAILY_MIX_STORAGE_KEY, JSON.stringify(mix));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function circularHourDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 24;
  return Math.min(diff, 24 - diff);
}

/**
 * Generates a deterministic Daily Mix from real listening metrics:
 * - Recent plays (7d / 30d recency)
 * - Favorite artists (derivedArtists total plays)
 * - Liked tracks (heart affinity)
 * - Habitual listening hour affinity (events near current hour & peakHour)
 * - Top genres alignment (tagCloud)
 */
function computeMetricBasedMix(
  tracks: Track[],
  events: ListeningEvent[],
  stats: FullListeningStats,
  nowMs: number
): { trackIds: string[]; reason: string } {
  const targetSize = Math.min(4, tracks.length);
  if (targetSize === 0) {
    return { trackIds: [], reason: 'Com base na sua biblioteca pessoal' };
  }

  const nowDate = new Date(nowMs);
  const currentHour = nowDate.getHours();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  // 1. Recent & hour-matched event counts per track
  const recent7dByTrack = new Map<string, number>();
  const recent30dByTrack = new Map<string, number>();
  const hourAffinityByTrack = new Map<string, number>();
  const hourAffinityByGenre = new Map<string, number>();

  for (const ev of events) {
    const ts = Date.parse(ev.playedAtIso);
    if (!Number.isFinite(ts)) continue;
    const age = nowMs - ts;
    if (age >= 0 && age <= sevenDaysMs) {
      recent7dByTrack.set(ev.trackId, (recent7dByTrack.get(ev.trackId) ?? 0) + 1);
    }
    if (age >= 0 && age <= thirtyDaysMs) {
      recent30dByTrack.set(ev.trackId, (recent30dByTrack.get(ev.trackId) ?? 0) + 1);
    }

    const evHour = new Date(ts).getHours();
    const distNow = circularHourDistance(evHour, currentHour);
    const distPeak =
      stats.peakHour !== null ? circularHourDistance(evHour, stats.peakHour) : 99;
    if (distNow <= 2) {
      const weight = distNow === 0 ? 1.5 : 1.0;
      hourAffinityByTrack.set(ev.trackId, (hourAffinityByTrack.get(ev.trackId) ?? 0) + weight);
      if (ev.genre) {
        hourAffinityByGenre.set(ev.genre, (hourAffinityByGenre.get(ev.genre) ?? 0) + weight);
      }
    } else if (distPeak <= 1) {
      hourAffinityByTrack.set(ev.trackId, (hourAffinityByTrack.get(ev.trackId) ?? 0) + 0.55);
    }
  }

  // 2. Favorite artist rank weight (0..1)
  const maxArtistPlays = Math.max(1, ...stats.derivedArtists.map((a) => a.totalPlays));
  const artistAffinity = new Map<string, number>();
  for (const art of stats.derivedArtists) {
    artistAffinity.set(art.id, art.totalPlays / maxArtistPlays);
  }

  // 3. Top genre weight (0..1)
  const genreWeight = new Map<string, number>();
  for (const tag of stats.tagCloud) {
    genreWeight.set(tag.genre.toLowerCase(), tag.weight);
  }

  const maxTrackPlays = Math.max(1, ...tracks.map((t) => t.plays));

  // Deterministic day seed tie-breaker (changes only once per 24h day, never random on reload)
  const dayIndex = Math.floor(nowMs / DAILY_MIX_LOCK_MS);
  const deterministicTie = (id: string): number => {
    let h = dayIndex * 2654435761;
    for (let i = 0; i < id.length; i++) {
      h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    }
    return ((h >>> 0) % 1000) / 1000;
  };

  let hadRecentSignals = false;
  let hadHourSignals = false;
  let hadFavoriteSignals = false;

  const scored = tracks.map((track) => {
    const r7 = recent7dByTrack.get(track.id) ?? 0;
    const r30 = recent30dByTrack.get(track.id) ?? 0;
    const hAff = hourAffinityByTrack.get(track.id) ?? 0;
    const gHourAff = hourAffinityByGenre.get(track.genre) ?? 0;
    const artAff = artistAffinity.get(track.artistId) ?? 0;
    const gWeight = genreWeight.get((track.genre || '').toLowerCase()) ?? 0;
    const playsNorm = track.plays / maxTrackPlays;

    if (r7 > 0) hadRecentSignals = true;
    if (hAff > 0) hadHourSignals = true;
    if (track.liked || artAff > 0.4) hadFavoriteSignals = true;

    const score =
      Math.min(34, r7 * 9.5) +
      Math.min(18, r30 * 3.5) +
      playsNorm * 22 +
      (track.liked ? 24 : 0) +
      artAff * 18 +
      Math.min(18, hAff * 6.5) +
      Math.min(7, gHourAff * 1.4) +
      gWeight * 8 +
      deterministicTie(track.id) * 2.5;

    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // Pick diverse top tracks: prefer distinct artists when possible
  const uniqueArtistCount = new Set(tracks.map((t) => t.artistId)).size;
  const maxPerArtist = uniqueArtistCount >= targetSize ? 1 : 2;
  const artistPickedCount = new Map<string, number>();
  const picked: Track[] = [];

  for (const item of scored) {
    if (picked.length >= targetSize) break;
    const count = artistPickedCount.get(item.track.artistId) ?? 0;
    if (count < maxPerArtist) {
      picked.push(item.track);
      artistPickedCount.set(item.track.artistId, count + 1);
    }
  }

  // Fill remaining slots if strict diversity left gaps
  if (picked.length < targetSize) {
    const pickedIds = new Set(picked.map((t) => t.id));
    for (const item of scored) {
      if (picked.length >= targetSize) break;
      if (!pickedIds.has(item.track.id)) {
        picked.push(item.track);
        pickedIds.add(item.track.id);
      }
    }
  }

  let reason = 'Selecionado pela sua biblioteca local';
  if (hadRecentSignals && hadHourSignals) {
    reason = 'Mais ouvidas recentemente e afinidade do horário';
  } else if (hadRecentSignals && hadFavoriteSignals) {
    reason = 'Artistas favoritos e suas mais ouvidas da semana';
  } else if (hadHourSignals) {
    reason = 'Afinidade com seu horário habitual de escuta';
  } else if (hadFavoriteSignals) {
    reason = 'Baseado nas suas favoritas e artistas mais ouvidos';
  } else if (events.length > 0) {
    reason = 'Baseado no seu histórico real de reproduções';
  }

  return {
    trackIds: picked.map((t) => t.id),
    reason,
  };
}

export function clearPersistedDailyMix(): void {
  try {
    window.localStorage.removeItem(DAILY_MIX_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function resolveDailyMix(
  tracks: Track[],
  events: ListeningEvent[],
  stats: FullListeningStats,
  nowMs = Date.now(),
  refreshSalt = 0
): ResolvedDailyMix {
  if (tracks.length === 0) {
    return {
      tracks: [],
      generatedAtMs: nowMs,
      nextRefreshAtMs: nowMs + DAILY_MIX_LOCK_MS,
      remainingMs: DAILY_MIX_LOCK_MS,
      isLocked: false,
      reason: 'Com base na sua biblioteca pessoal',
    };
  }

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const persisted = refreshSalt > 0 ? null : readPersistedMix();
  const desiredCount = Math.min(4, tracks.length);

  if (persisted) {
    const elapsed = nowMs - persisted.generatedAtMs;
    const resolvedTracks = persisted.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));

    // Keep locked mix if still within 24h AND still valid against current library
    if (elapsed >= 0 && elapsed < DAILY_MIX_LOCK_MS && resolvedTracks.length >= desiredCount) {
      const nextRefreshAtMs = persisted.generatedAtMs + DAILY_MIX_LOCK_MS;
      return {
        tracks: resolvedTracks.slice(0, desiredCount),
        generatedAtMs: persisted.generatedAtMs,
        nextRefreshAtMs,
        remainingMs: Math.max(0, nextRefreshAtMs - nowMs),
        isLocked: true,
        reason: persisted.reason,
      };
    }
  }

  // Generate fresh metric-based mix and lock it for 24h
  const fresh = computeMetricBasedMix(tracks, events, stats, nowMs);
  let chosenIds = fresh.trackIds;
  if (refreshSalt > 0 && tracks.length > desiredCount) {
    const pool = [...tracks]
      .sort((a, b) => (b.plays + (b.liked ? 5 : 0)) - (a.plays + (a.liked ? 5 : 0)))
      .slice(0, Math.min(tracks.length, 16));
    const offset = (refreshSalt * desiredCount) % pool.length;
    const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];
    const picked: string[] = [];
    for (const t of rotated) {
      if (!picked.includes(t.id)) picked.push(t.id);
      if (picked.length >= desiredCount) break;
    }
    if (picked.length === desiredCount) chosenIds = picked;
  }

  writePersistedMix({
    trackIds: chosenIds,
    generatedAtMs: nowMs,
    reason: fresh.reason,
  });

  const resolvedFreshTracks = chosenIds
    .map((id) => trackById.get(id))
    .filter((t): t is Track => Boolean(t));

  return {
    tracks: resolvedFreshTracks,
    generatedAtMs: nowMs,
    nextRefreshAtMs: nowMs + DAILY_MIX_LOCK_MS,
    remainingMs: DAILY_MIX_LOCK_MS,
    isLocked: true,
    reason: fresh.reason,
  };
}

export function formatMixRemainingTime(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 1 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours >= 1) return `${hours}h`;
  return `${minutes} min`;
}
