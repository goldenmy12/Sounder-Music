/**
 * Mood check-in: "how are you feeling?" + "what are you about to do?" → a playlist from the
 * user's own library, ordered as a small journey. Like the iso principle used in music
 * therapy, it starts close to how the person feels and moves, a little at a time, to where
 * they want to be (calmer, more motivated, focused...).
 */
import { classifyTrackMoodAndProfile } from '../audio/moodAnalyzer';
import { toLocalDateKey } from '../data/musicData';
import type { ListeningEvent, Track } from '../types/music';
import { getCurrentTimeSlot, type DynamicPlaylist } from './dynamicPlaylists';

export type MoodFeeling = 'animado' | 'feliz' | 'tranquilo' | 'cansado' | 'triste' | 'ansioso';
export type MoodActivity = 'estudar' | 'trabalhar' | 'limpar' | 'treinar' | 'relaxar' | 'dormir' | 'nada';

export const MOOD_FEELINGS: MoodFeeling[] = ['animado', 'feliz', 'tranquilo', 'cansado', 'triste', 'ansioso'];
export const MOOD_ACTIVITIES: MoodActivity[] = ['estudar', 'trabalhar', 'limpar', 'treinar', 'relaxar', 'dormir', 'nada'];

export const MOOD_PLAYLIST_RULE_ID = 'mood-checkin';
const STORAGE_KEY = 'sounder_mood_playlist_v1';

/** A point in the mood space, all 0..1: energy, valence (joy), calm */
interface MoodPoint {
  e: number;
  v: number;
  c: number;
}

/** Where each feeling sits: the playlist starts here */
const FEELING_POINT: Record<MoodFeeling, MoodPoint> = {
  animado: { e: 0.8, v: 0.72, c: 0.25 },
  feliz: { e: 0.62, v: 0.8, c: 0.4 },
  tranquilo: { e: 0.36, v: 0.62, c: 0.68 },
  cansado: { e: 0.3, v: 0.46, c: 0.62 },
  triste: { e: 0.3, v: 0.22, c: 0.55 },
  ansioso: { e: 0.62, v: 0.34, c: 0.3 },
};

interface ActivityGoal extends MoodPoint {
  /** Comfortable tempo range for the activity */
  bpm?: [number, number];
  /** Calm genres (+) or upbeat genres (+) fit better */
  genre?: 'calm' | 'upbeat';
  /** Known songs help (focus, cleaning): less to process, easy to sing along */
  familiar: number;
  /** Share of the playlist used to move from the feeling to the goal */
  ramp: number;
}

const ACTIVITY_GOAL: Record<Exclude<MoodActivity, 'nada'>, ActivityGoal> = {
  estudar: { e: 0.38, v: 0.56, c: 0.72, bpm: [60, 115], genre: 'calm', familiar: 1, ramp: 0.35 },
  trabalhar: { e: 0.5, v: 0.6, c: 0.55, bpm: [80, 125], familiar: 0.7, ramp: 0.35 },
  limpar: { e: 0.8, v: 0.82, c: 0.22, bpm: [100, 135], genre: 'upbeat', familiar: 1, ramp: 0.3 },
  treinar: { e: 0.92, v: 0.66, c: 0.12, bpm: [118, 170], genre: 'upbeat', familiar: 0.5, ramp: 0.25 },
  relaxar: { e: 0.26, v: 0.6, c: 0.82, bpm: [55, 105], genre: 'calm', familiar: 0.4, ramp: 0.6 },
  dormir: { e: 0.12, v: 0.48, c: 0.95, bpm: [45, 92], genre: 'calm', familiar: 0.3, ramp: 1 },
};

/** "Nothing specific": the goal is just to feel better (or to keep a good mood) */
const FEEL_BETTER_GOAL: Record<MoodFeeling, MoodPoint> = {
  animado: { e: 0.82, v: 0.76, c: 0.2 },
  feliz: { e: 0.64, v: 0.82, c: 0.38 },
  tranquilo: { e: 0.4, v: 0.64, c: 0.66 },
  cansado: { e: 0.56, v: 0.68, c: 0.45 },
  triste: { e: 0.62, v: 0.74, c: 0.38 },
  ansioso: { e: 0.3, v: 0.6, c: 0.78 },
};

const CALM_GENRE = /jazz|blues|ambient|lo-?fi|clássic|classic|mpb|folk|acoustic|acústic|bossa|soul|chill|piano|instrumental|new age|soundtrack|trilha/i;
const UPBEAT_GENRE = /rock|metal|punk|eletr|electronic|dance|house|techno|pop|hip-?hop|rap|funk|disco|drum|kuduro|afrobeat|reggaeton|trap|edm/i;

interface TrackFeatures extends MoodPoint {
  bpm: number;
}

function hashNoise(str: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface MoodChoice {
  feeling: MoodFeeling;
  activity: MoodActivity;
}

interface MoodCopy {
  title: string;
  message: string;
  highlight?: string;
}

/** Title and the warm sentence that goes with the playlist */
export function moodPlaylistCopy({ feeling, activity }: MoodChoice, isEn: boolean): MoodCopy {
  const openerPt: Record<MoodFeeling, string> = {
    animado: 'Que energia boa!',
    feliz: 'Que bom que você está bem!',
    tranquilo: 'Dia tranquilo é bom demais.',
    cansado: 'Dia puxado, né?',
    triste: 'Sinto muito que hoje esteja pesado.',
    ansioso: 'Respira fundo, um passo de cada vez.',
  };
  const openerEn: Record<MoodFeeling, string> = {
    animado: 'Love that energy!',
    feliz: 'Glad you are doing well!',
    tranquilo: 'A calm day is a good day.',
    cansado: 'Long day, huh?',
    triste: "I'm sorry today feels heavy.",
    ansioso: 'Breathe in. One step at a time.',
  };
  const heavy = feeling === 'triste' || feeling === 'ansioso' || feeling === 'cansado';

  if (activity === 'nada') {
    const pt: Record<MoodFeeling, [string, string, string]> = {
      animado: ['ENERGIA LÁ EM CIMA', 'Só as que mantêm você no alto.', 'no alto'],
      feliz: ['DIA BOM', 'Separei músicas para esse sorriso durar.', 'sorriso durar'],
      tranquilo: ['PAZ PARA AGORA', 'Músicas para manter essa calma por perto.', 'calma'],
      cansado: ['UM GÁS PARA HOJE', 'Começa leve e vai subindo devagar, para te dar um gás.', 'te dar um gás'],
      triste: ['PARA TE LEVANTAR', 'Começa no seu ritmo e ganha luz aos poucos, para te ajudar a se sentir mais motivado.', 'mais motivado'],
      ansioso: ['RESPIRA FUNDO', 'Começa no seu ritmo e vai desacelerando, para acalmar a cabeça.', 'acalmar a cabeça'],
    };
    const en: Record<MoodFeeling, [string, string, string]> = {
      animado: ['ENERGY UP HIGH', 'Only the ones that keep you up there.', 'up there'],
      feliz: ['GOOD DAY', 'Songs to make that smile last.', 'smile last'],
      tranquilo: ['PEACE FOR NOW', 'Songs to keep that calm close.', 'calm'],
      cansado: ['A LITTLE BOOST', 'Starts light and slowly lifts you up.', 'lifts you up'],
      triste: ['TO LIFT YOU UP', 'Starts where you are and slowly brightens, to help you feel more motivated.', 'more motivated'],
      ansioso: ['BREATHE', 'Starts where you are and slowly winds down, to quiet your mind.', 'quiet your mind'],
    };
    const [title, body, highlight] = (isEn ? en : pt)[feeling];
    return {
      title,
      message: `${(isEn ? openerEn : openerPt)[feeling]} ${body}`,
      highlight,
    };
  }

  const pt: Record<Exclude<MoodActivity, 'nada'>, [string, string, string]> = {
    estudar: ['FOCO NOS ESTUDOS', 'Montei uma trilha constante, sem sustos, para você focar nos estudos.', 'focar nos estudos'],
    trabalhar: ['RITMO DE TRABALHO', 'Separei músicas firmes, que ajudam a render sem distrair.', 'render'],
    limpar: ['FAXINA COM SOM', 'Aqui está uma playlist animada para a limpeza render e passar rápido.', 'limpeza'],
    treinar: ['HORA DO TREINO', 'Separei as mais intensas da sua coleção para o seu treino.', 'treino'],
    relaxar: ['PARA DESACELERAR', 'Escolhi músicas leves para você desacelerar.', 'desacelerar'],
    dormir: ['HORA DE DORMIR', 'Começa suave e vai ficando ainda mais calma, para você pegar no sono.', 'pegar no sono'],
  };
  const en: Record<Exclude<MoodActivity, 'nada'>, [string, string, string]> = {
    estudar: ['STUDY FOCUS', 'A steady soundtrack, no surprises, so you can focus on studying.', 'focus on studying'],
    trabalhar: ['WORK RHYTHM', 'Solid songs that help you get things done without distraction.', 'get things done'],
    limpar: ['CLEANING SOUNDS', 'An upbeat playlist to make the cleaning go fast.', 'cleaning'],
    treinar: ['WORKOUT TIME', 'The most intense songs in your collection, for your workout.', 'workout'],
    relaxar: ['SLOW DOWN', 'Light songs to help you slow down.', 'slow down'],
    dormir: ['TIME TO SLEEP', 'Starts soft and gets even calmer, to help you fall asleep.', 'fall asleep'],
  };
  const [title, body, highlight] = (isEn ? en : pt)[activity];
  const journey =
    heavy && activity !== 'dormir' && activity !== 'relaxar'
      ? isEn
        ? ' It starts at your pace.'
        : ' Começa no seu ritmo.'
      : '';
  return {
    title,
    message: `${(isEn ? openerEn : openerPt)[feeling]} ${body}${journey}`,
    highlight,
  };
}

function featuresOf(t: Track): TrackFeatures {
  const a = classifyTrackMoodAndProfile({
    id: t.id,
    title: t.title,
    artist: t.artist,
    genre: t.genre,
    releaseYear: t.releaseYear,
    bpm: t.bpm,
    lyrics: t.lyrics,
  });
  return {
    e: a.energyScore / 100,
    v: a.valenceScore / 100,
    c: a.atmosphereScore / 100,
    bpm: a.estimatedBpm,
  };
}

/**
 * Builds the playlist. `seed` changes the mix ("Outra versão") without changing the idea.
 * Returns null when the library is too small to make a journey.
 */
export function buildMoodPlaylist(
  tracks: Track[],
  events: ListeningEvent[],
  choice: MoodChoice,
  options: { isEn: boolean; seed?: number; now?: Date }
): DynamicPlaylist | null {
  const playable = tracks.filter((t) => t.durationSec >= 45);
  if (playable.length < 6) return null;
  const now = options.now ?? new Date();
  const seed = options.seed ?? 0;
  const nowMs = now.getTime();

  // How much each song is "yours" (plays, recent plays, skips)
  const plays = new Map<string, number>();
  const recent = new Map<string, number>();
  const skips = new Map<string, number>();
  for (const ev of events) {
    if (ev.skipped) {
      skips.set(ev.trackId, (skips.get(ev.trackId) ?? 0) + 1);
      continue;
    }
    plays.set(ev.trackId, (plays.get(ev.trackId) ?? 0) + 1);
    const ts = Date.parse(ev.playedAtIso);
    // Played in the last 2 hours: probably what was on just now, keep it for later in the list
    if (Number.isFinite(ts) && nowMs - ts < 2 * 3600_000) recent.set(ev.trackId, 1);
  }

  const start = FEELING_POINT[choice.feeling];
  const goal = choice.activity === 'nada' ? null : ACTIVITY_GOAL[choice.activity];
  const end: MoodPoint = goal ?? FEEL_BETTER_GOAL[choice.feeling];
  const ramp = goal ? goal.ramp : 0.85;
  const familiarWeight = goal ? goal.familiar : 0.6;

  const size = Math.max(6, Math.min(20, Math.round(playable.length * 0.5)));
  const pool = playable.map((t) => {
    const f = featuresOf(t);
    const p = Math.max(t.plays ?? 0, plays.get(t.id) ?? 0);
    const sk = (t.skipCount ?? 0) + (skips.get(t.id) ?? 0);
    const skipRate = p + sk > 0 ? sk / (p + sk) : 0;
    let bonus = 0;
    // Familiar songs fit focus and chores; liked songs always count a little
    bonus += Math.min(0.12, Math.log2(1 + p) * 0.03) * familiarWeight;
    if (t.liked) bonus += 0.04;
    if (goal?.genre === 'calm' && CALM_GENRE.test(t.genre)) bonus += 0.06;
    if (goal?.genre === 'upbeat' && UPBEAT_GENRE.test(t.genre)) bonus += 0.06;
    if (goal?.genre === 'calm' && UPBEAT_GENRE.test(t.genre) && !CALM_GENRE.test(t.genre)) bonus -= 0.05;
    if (goal?.bpm) {
      const [lo, hi] = goal.bpm;
      const off = f.bpm < lo ? lo - f.bpm : f.bpm > hi ? f.bpm - hi : 0;
      bonus -= Math.min(0.12, off * 0.004);
    }
    // Sleep and focus don't want very short or very loud-ending songs; sleep likes longer ones
    if (choice.activity === 'dormir' && t.durationSec >= 240) bonus += 0.03;
    bonus -= skipRate * 0.14;
    if (recent.has(t.id)) bonus -= 0.05;
    return { t, f, bonus, noise: hashNoise(t.id, seed * 7919 + 13) };
  });

  const used = new Set<string>();
  const ordered: Track[] = [];
  for (let i = 0; i < size; i++) {
    const progress = size <= 1 ? 1 : Math.min(1, i / Math.max(1, (size - 1) * ramp));
    const k = easeInOut(progress);
    const target: MoodPoint = {
      e: lerp(start.e, end.e, k),
      v: lerp(start.v, end.v, k),
      c: lerp(start.c, end.c, k),
    };
    const prev = ordered[ordered.length - 1];
    const prev2 = ordered[ordered.length - 2];
    let best: (typeof pool)[number] | null = null;
    let bestScore = -Infinity;
    for (const cand of pool) {
      if (used.has(cand.t.id)) continue;
      const de = cand.f.e - target.e;
      const dv = cand.f.v - target.v;
      const dc = cand.f.c - target.c;
      const dist = Math.sqrt(de * de * 1.25 + dv * dv + dc * dc * 0.45);
      let score = -dist + cand.bonus + cand.noise * 0.08;
      // Variety: avoid the same artist back to back, and the same album twice in a row
      if (prev && cand.t.artist === prev.artist) score -= 0.12;
      if (prev2 && cand.t.artist === prev2.artist) score -= 0.05;
      if (prev && cand.t.albumId && cand.t.albumId === prev.albumId) score -= 0.04;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    if (!best) break;
    used.add(best.t.id);
    ordered.push(best.t);
  }
  if (ordered.length < 4) return null;

  const copy = moodPlaylistCopy(choice, options.isEn);
  const cover = ordered.find((t) => t.coverUrl) ?? ordered[0];
  const dateKey = toLocalDateKey(now);
  return {
    id: `mood-${choice.feeling}-${choice.activity}-${dateKey}-${seed}`,
    ruleId: MOOD_PLAYLIST_RULE_ID,
    title: copy.title,
    reasonText: copy.message,
    reasonHighlight: copy.highlight,
    trackIds: ordered.map((t) => t.id),
    coverTrackId: cover.id,
    score: 100,
    category: 'mood',
    iconKind: 'heart',
    generatedAtIso: now.toISOString(),
    timeSlot: getCurrentTimeSlot(now),
    dateKey,
  };
}

interface StoredMoodPlaylist {
  playlist: DynamicPlaylist;
  choice: MoodChoice;
}

/** Today's check-in playlist (a mood belongs to the day it was felt) */
export function loadMoodPlaylist(now = new Date()): StoredMoodPlaylist | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMoodPlaylist;
    if (!parsed?.playlist?.trackIds?.length) return null;
    if (parsed.playlist.dateKey !== toLocalDateKey(now)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveMoodPlaylist(value: StoredMoodPlaylist | null): void {
  try {
    if (!value) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // only a convenience: the playlist can be made again
  }
}
