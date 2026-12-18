import type { AudioProfile, LyricLine, Track } from '../types/music';
import { splitGenreNames } from './metadataParser';
import { waitForUiQuiet, yieldToUi } from '../utils/uiActivity';

export type TrackMoodTag = 'Melancólico' | 'Energético' | 'Calmo' | 'Nostálgico' | 'Focado';

export interface CachedAudioAnalysis {
  bpm: number;
  energy: number; // 0..100 (loudness in dB + brightness)
  brightness: number; // 0..100
  /** 0..100: how regular the beat is (steady pulse = danceable) */
  pulse?: number;
  /** 0..100: loud/quiet contrast inside the slice (dynamic, cinematic songs score high) */
  dynamics?: number;
  analyzedAt: number;
}

export interface TrackMoodAssessment {
  moodTag: TrackMoodTag;
  estimatedBpm: number;
  melancholyScore: number; // 0..100
  energyScore: number; // 0..100
  valenceScore: number; // 0..100 (Alegria)
  danceScore: number; // 0..100
  atmosphereScore: number; // 0..100 (Calma / Atmosfera)
  audioProfile: AudioProfile;
}

const ANALYSIS_CACHE_KEY = 'sounder_audio_analysis_v3';
let memoryAnalysisCache: Record<string, CachedAudioAnalysis> | null = null;
const inFlightAnalysis = new Set<string>();

function loadAnalysisCache(): Record<string, CachedAudioAnalysis> {
  if (memoryAnalysisCache) return memoryAnalysisCache;
  try {
    // Older analysis formats are re-measured; drop them so they do not sit in storage
    localStorage.removeItem('sounder_audio_analysis_v1');
    localStorage.removeItem('sounder_audio_analysis_v2');
  } catch {
    // ignore storage errors
  }
  try {
    const raw = localStorage.getItem(ANALYSIS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, CachedAudioAnalysis>;
      if (parsed && typeof parsed === 'object') {
        memoryAnalysisCache = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  memoryAnalysisCache = {};
  return memoryAnalysisCache;
}

function saveAnalysisEntry(trackId: string, entry: CachedAudioAnalysis): void {
  const cache = loadAnalysisCache();
  cache[trackId] = entry;
  // Cap at 600 entries to keep localStorage lightweight
  const keys = Object.keys(cache);
  if (keys.length > 600) {
    keys
      .sort((a, b) => (cache[a]?.analyzedAt ?? 0) - (cache[b]?.analyzedAt ?? 0))
      .slice(0, keys.length - 550)
      .forEach((k) => {
        delete cache[k];
      });
  }
  try {
    localStorage.setItem(ANALYSIS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sounder-audio-analysis-updated', { detail: { trackId } }));
  }
}

export function getCachedAudioAnalysis(trackId: string): CachedAudioAnalysis | null {
  if (!trackId) return null;
  const cache = loadAnalysisCache();
  return cache[trackId] ?? null;
}

const MELANCHOLY_KEYWORDS = [
  'sad',
  'lonely',
  'alone',
  'cry',
  'crying',
  'tears',
  'heartbreak',
  'broken',
  'goodbye',
  'sorrow',
  'pain',
  'empty',
  'ghost',
  'grief',
  'hurt',
  'die',
  'dying',
  'saudade',
  'triste',
  'tristeza',
  'solidão',
  'solidao',
  'lágrima',
  'lagrima',
  'lágrimas',
  'chorar',
  'choro',
  'dor',
  'vazio',
  'adeus',
  'perdido',
  'sozinho',
  'sozinha',
];

const ENERGETIC_KEYWORDS = [
  'party',
  'dance',
  'dancing',
  'fire',
  'jump',
  'club',
  'electric',
  'power',
  'wild',
  'shine',
  'happy',
  'festa',
  'dançar',
  'dancar',
  'dança',
  'fogo',
  'energia',
  'alegria',
  'feliz',
  'ritmo',
  'batida',
  'pular',
];

/**
 * Whole-word matching (Unicode letters), so "dor" no longer matches "adore" and "pain" not
 * "painting". Every keyword is a single word, so splitting the text into words and looking them
 * up in a Set gives the same result as one regex per keyword, at a fraction of the cost.
 */
const MELANCHOLY_SET = new Set(MELANCHOLY_KEYWORDS);
const ENERGETIC_SET = new Set(ENERGETIC_KEYWORDS);

/** Distinct keywords found, capped at 3 (callers never use more). */
function countKeywordHits(words: string[], keywords: Set<string>): number {
  const found = new Set<string>();
  for (const w of words) {
    if (keywords.has(w)) {
      found.add(w);
      if (found.size >= 3) break;
    }
  }
  return found.size;
}

/** Stats recompute the whole library on every analysis update, so results are memoized by text. */
const keywordHitCache = new Map<string, { mel: number; ene: number }>();
function keywordHits(text: string): { mel: number; ene: number } {
  const hit = keywordHitCache.get(text);
  if (hit) return hit;
  const words = text.split(/[^\p{L}]+/u).filter(Boolean);
  const res = { mel: countKeywordHits(words, MELANCHOLY_SET), ene: countKeywordHits(words, ENERGETIC_SET) };
  if (keywordHitCache.size > 6000) keywordHitCache.clear();
  keywordHitCache.set(text, res);
  return res;
}
interface GenreProfile {
  re: RegExp;
  e: number; // energy
  v: number; // valence (joy)
  d: number; // danceability
  m: number; // melancholy
  a: number; // atmosphere
  bpm: number;
}

/**
 * Genre priors, most specific first ("dream pop" before "pop", "indie rock" before "rock").
 * They are only a starting point: real audio analysis, lyrics and titles move each track away.
 */
const GENRE_PROFILES: GenreProfile[] = [
  { re: /shoegaze|dream ?pop/, e: 46, v: 44, d: 38, m: 62, a: 82, bpm: 96 },
  { re: /slowcore|sadcore|\bemo\b/, e: 42, v: 28, d: 30, m: 84, a: 66, bpm: 84 },
  { re: /post ?rock/, e: 52, v: 40, d: 26, m: 62, a: 84, bpm: 100 },
  { re: /post ?punk|goth|darkwave|cold ?wave/, e: 66, v: 34, d: 56, m: 68, a: 58, bpm: 128 },
  { re: /trip ?hop/, e: 42, v: 38, d: 56, m: 64, a: 78, bpm: 92 },
  { re: /synth ?pop|electropop|hyperpop/, e: 72, v: 70, d: 78, m: 30, a: 40, bpm: 120 },
  { re: /k ?pop|j ?pop|dance ?pop|bubblegum/, e: 76, v: 80, d: 80, m: 22, a: 30, bpm: 122 },
  { re: /drum ?(and|&|n) ?bass|d&b|dnb|jungle|breakbeat/, e: 88, v: 58, d: 74, m: 30, a: 34, bpm: 172 },
  { re: /house|techno|trance|edm|club|uk garage|2 ?step/, e: 84, v: 66, d: 88, m: 24, a: 38, bpm: 126 },
  { re: /disco|funk|boogie/, e: 76, v: 82, d: 88, m: 18, a: 30, bpm: 118 },
  { re: /trap|drill/, e: 76, v: 46, d: 74, m: 40, a: 36, bpm: 140 },
  { re: /hip ?hop|\brap\b/, e: 70, v: 56, d: 78, m: 36, a: 34, bpm: 94 },
  { re: /r&b|rnb|soul/, e: 56, v: 60, d: 70, m: 44, a: 52, bpm: 96 },
  { re: /reggaeton|latin|dancehall|afrobeat|baile/, e: 80, v: 78, d: 90, m: 18, a: 28, bpm: 100 },
  { re: /samba|pagode|axe|forro/, e: 76, v: 84, d: 86, m: 22, a: 28, bpm: 104 },
  { re: /sertanejo/, e: 64, v: 62, d: 66, m: 48, a: 36, bpm: 110 },
  { re: /bossa|mpb/, e: 40, v: 58, d: 54, m: 52, a: 66, bpm: 100 },
  { re: /metal|hardcore|grind/, e: 94, v: 38, d: 42, m: 46, a: 26, bpm: 150 },
  { re: /punk|grunge|garage/, e: 88, v: 54, d: 56, m: 40, a: 24, bpm: 160 },
  { re: /indie rock|alt(ernative)? rock|alt rock/, e: 70, v: 50, d: 52, m: 46, a: 44, bpm: 122 },
  { re: /indie pop|bedroom pop/, e: 58, v: 62, d: 62, m: 40, a: 52, bpm: 112 },
  { re: /folk|acoustic|singer ?songwriter|country|americana/, e: 40, v: 52, d: 42, m: 54, a: 64, bpm: 100 },
  { re: /blues/, e: 48, v: 40, d: 50, m: 64, a: 56, bpm: 92 },
  { re: /jazz|swing/, e: 46, v: 62, d: 56, m: 40, a: 64, bpm: 116 },
  { re: /classical|classica|orchestr|piano|instrumental|soundtrack|score|\bost\b/, e: 32, v: 48, d: 24, m: 52, a: 84, bpm: 90 },
  { re: /ambient|new age|drone|lo ?fi|chill/, e: 24, v: 50, d: 34, m: 44, a: 90, bpm: 84 },
  { re: /gospel|worship/, e: 56, v: 72, d: 52, m: 36, a: 58, bpm: 100 },
  { re: /reggae|\bska\b/, e: 58, v: 76, d: 78, m: 24, a: 46, bpm: 90 },
  { re: /rock/, e: 76, v: 54, d: 50, m: 40, a: 36, bpm: 124 },
  { re: /indie|alternativ|\balt\b/, e: 58, v: 48, d: 50, m: 48, a: 54, bpm: 114 },
  { re: /pop/, e: 66, v: 70, d: 72, m: 30, a: 36, bpm: 116 },
  { re: /electronic|eletronic|electro|dance/, e: 76, v: 62, d: 80, m: 28, a: 46, bpm: 124 },
];

const NEUTRAL_PROFILE: Omit<GenreProfile, 're'> = { e: 56, v: 54, d: 54, m: 40, a: 50, bpm: 112 };

/**
 * BPM values the old importer wrote from the genre guess (not read from the file). They look
 * like real tempos but only echo the genre, so they must not count as a measured tempo.
 */
const GUESSED_BPM_VALUES = new Set([80, 84, 94, 104, 108, 112, 124, 132]);

const genrePriorCache = new Map<string, Omit<GenreProfile, 're'>>();
function genrePrior(rawGenre: string): Omit<GenreProfile, 're'> {
  const hit = genrePriorCache.get(rawGenre);
  if (hit) return hit;
  const res = computeGenrePrior(rawGenre);
  if (genrePriorCache.size > 2000) genrePriorCache.clear();
  genrePriorCache.set(rawGenre, res);
  return res;
}

function computeGenrePrior(rawGenre: string): Omit<GenreProfile, 're'> {
  const tokens = splitGenreNames(rawGenre || '')
    .map((g) => g.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-_]+/g, ' '))
    // The importer's "no genre" placeholder carries no information
    .filter((g) => g && g !== 'alternativo');
  const matched = tokens
    .map((tok) => GENRE_PROFILES.find((p) => p.re.test(tok)))
    .filter((p): p is GenreProfile => Boolean(p));
  if (matched.length === 0) return NEUTRAL_PROFILE;
  // "Pop / Rock / Alternative" is the average of the three, not whichever regex matched first
  const avg = (k: keyof Omit<GenreProfile, 're'>) => matched.reduce((s, p) => s + p[k], 0) / matched.length;
  return { e: avg('e'), v: avg('v'), d: avg('d'), m: avg('m'), a: avg('a'), bpm: avg('bpm') };
}

const clamp = (n: number, lo = 6, hi = 96) => Math.max(lo, Math.min(hi, n));

export function classifyTrackMoodAndProfile(input: {
  id?: string;
  title?: string;
  artist?: string;
  genre?: string;
  releaseYear?: number;
  bpm?: number;
  lyrics?: LyricLine[];
}): TrackMoodAssessment {
  const cached = input.id ? getCachedAudioAnalysis(input.id) : null;
  const prior = genrePrior(input.genre ?? '');

  let energy = prior.e;
  let valence = prior.v;
  let dance = prior.d;
  let melancholy = prior.m;
  let atmosphere = prior.a;

  // 1. Tempo: measured (audio analysis) > tag from the file > genre guess
  const taggedBpm =
    input.bpm && input.bpm >= 45 && input.bpm <= 220 && !GUESSED_BPM_VALUES.has(Math.round(input.bpm))
      ? input.bpm
      : null;
  const measuredBpm = cached && (cached.pulse ?? 50) >= 25 ? cached.bpm : null;
  const bpm = measuredBpm ?? taggedBpm ?? prior.bpm;
  const hasRealTempo = measuredBpm !== null || taggedBpm !== null;
  if (hasRealTempo) {
    // Faster songs read as more energetic/danceable, slow ones as heavier
    const tempoShift = clamp((bpm - prior.bpm) * 0.35, -14, 14);
    energy += tempoShift * 0.8;
    dance += 14 - Math.min(28, Math.abs(bpm - 118) * 0.45);
    melancholy -= tempoShift * 0.5;
  }

  // 2. Real audio of this track (loudness, brightness, pulse, dynamics) weighs more than the genre
  if (cached) {
    const b = cached.brightness;
    const pulse = cached.pulse ?? 50;
    const dyn = cached.dynamics ?? 50;
    const audioEnergy = cached.energy;
    const audioValence = clamp(52 + (b - 50) * 0.45 + (bpm - 112) * 0.22 + (audioEnergy - 55) * 0.2);
    const audioDance = clamp(pulse * 0.6 + (100 - Math.min(100, Math.abs(bpm - 120) * 1.6)) * 0.4);
    const audioMelancholy = clamp(
      48 - (audioEnergy - 55) * 0.45 - (b - 50) * 0.35 - (bpm - 112) * 0.18 + (dyn - 50) * 0.15
    );
    const audioAtmosphere = clamp((100 - audioEnergy) * 0.5 + dyn * 0.3 + (100 - pulse) * 0.2);
    energy = energy * 0.3 + audioEnergy * 0.7;
    valence = valence * 0.5 + audioValence * 0.5;
    dance = dance * 0.4 + audioDance * 0.6;
    melancholy = melancholy * 0.45 + audioMelancholy * 0.55;
    atmosphere = atmosphere * 0.4 + audioAtmosphere * 0.6;
  }

  // 3. Title & lyrics (whole words only)
  const lyricsSample = (input.lyrics ?? [])
    .slice(0, 40)
    .map((l) => l.text)
    .join(' ');
  const textCorpus = `${input.title ?? ''} ${lyricsSample}`.toLowerCase();
  const { mel: melHits, ene: eneHits } = keywordHits(textCorpus);
  melancholy += melHits * 8 - eneHits * 5;
  valence += eneHits * 7 - melHits * 7;
  energy += eneHits * 5 - melHits * 3;
  dance += eneHits * 4;

  // 4. Older releases lean a little nostalgic
  const yr = input.releaseYear ?? 0;
  const isOlderEra = yr >= 1950 && yr <= 2005;
  if (isOlderEra) melancholy += 4;

  // 5. Atmosphere also follows the final energy/tempo
  atmosphere = atmosphere * 0.6 + ((100 - energy) * 0.6 + melancholy * 0.2 + (bpm < 96 ? 14 : bpm > 128 ? -8 : 4)) * 0.4;

  energy = clamp(energy);
  valence = clamp(valence);
  dance = clamp(dance);
  melancholy = clamp(melancholy);
  atmosphere = clamp(atmosphere);

  // 6. Mood tag: the strongest color wins; nothing clearly dominant reads as "Focado"
  const scores: Array<[TrackMoodTag, number]> = [
    ['Melancólico', melancholy * 0.65 + (100 - valence) * 0.35],
    ['Energético', energy * 0.55 + dance * 0.25 + valence * 0.2],
    ['Calmo', (100 - energy) * 0.6 + atmosphere * 0.4],
    ['Nostálgico', isOlderEra ? melancholy * 0.45 + atmosphere * 0.3 + 18 : 0],
  ];
  scores.sort((x, y) => y[1] - x[1]);
  const moodTag: TrackMoodTag = scores[0][1] >= 55 ? scores[0][0] : 'Focado';

  return {
    moodTag,
    estimatedBpm: Math.round(bpm),
    melancholyScore: Math.round(melancholy),
    energyScore: Math.round(energy),
    valenceScore: Math.round(valence),
    danceScore: Math.round(dance),
    atmosphereScore: Math.round(atmosphere),
    audioProfile: {
      energia: Math.round(energy),
      alegria: Math.round(valence),
      melancolia: Math.round(melancholy),
      dancabilidade: Math.round(dance),
      atmosfera: Math.round(atmosphere),
    },
  };
}

/**
 * Lightweight on-demand audio slice analyzer:
 * Decodes up to 12s from the middle of a playable audio URL to extract
 * RMS energy, spectral brightness, and estimated onset BPM.
 */
export async function analyzeTrackAudioSlice(
  trackId: string,
  audioUrl: string
): Promise<CachedAudioAnalysis | null> {
  if (!trackId || !audioUrl) return null;
  const existing = getCachedAudioAnalysis(trackId);
  if (existing) return existing;
  if (inFlightAnalysis.has(trackId)) return null;
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;

  inFlightAnalysis.add(trackId);
  try {
    // Never compete with a gesture or the player morph for the main thread
    await waitForUiQuiet();
    const response = await fetch(audioUrl);
    if (!response.ok) return null;
    // Hi-res FLAC/WAV files can be 50MB+: decode only the first 16MB (about a minute even at
    // 24-bit/96kHz). MP3, FLAC and WAV all decode fine from a head slice, and memory stays bounded.
    const fileBlob = await response.blob();
    const HEAD_BYTES = 16 * 1024 * 1024;
    const arrayBuffer = await (fileBlob.size > HEAD_BYTES ? fileBlob.slice(0, HEAD_BYTES) : fileBlob).arrayBuffer();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    try {
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      await yieldToUi();
      const sampleRate = audioBuffer.sampleRate;
      const channel = audioBuffer.getChannelData(0);
      const totalSamples = channel.length;

      // Analyze up to 12 seconds around the middle of the track
      const sliceLen = Math.min(totalSamples, Math.floor(sampleRate * 12));
      const startIdx = Math.max(0, Math.floor((totalSamples - sliceLen) / 2));

      let sumSq = 0;
      let zeroCrossings = 0;
      let prevSample = channel[startIdx] ?? 0;

      // Downsample energy into ~20ms windows for onset/BPM detection
      const windowSize = Math.max(256, Math.floor(sampleRate * 0.02));
      const energies: number[] = [];
      let winSq = 0;
      let winCount = 0;

      // Processed in ~4ms chunks so the loop never blocks a frame on slow phones
      let chunkStart = performance.now();
      for (let i = startIdx; i < startIdx + sliceLen; i++) {
        if ((i & 0x3fff) === 0 && performance.now() - chunkStart > 4) {
          await yieldToUi();
          chunkStart = performance.now();
        }
        const s = channel[i];
        sumSq += s * s;
        if ((s >= 0 && prevSample < 0) || (s < 0 && prevSample >= 0)) {
          zeroCrossings += 1;
        }
        prevSample = s;

        winSq += s * s;
        winCount += 1;
        if (winCount >= windowSize) {
          energies.push(Math.sqrt(winSq / winCount));
          winSq = 0;
          winCount = 0;
        }
      }

      const rms = Math.sqrt(sumSq / Math.max(1, sliceLen));
      const zcrPerSec = zeroCrossings / Math.max(1, sliceLen / sampleRate);
      const brightnessPct = Math.min(98, Math.max(4, Math.round((zcrPerSec / 4500) * 100)));
      // Loudness in dB (-30 dBFS quiet .. -8 dBFS loud master) blended with brightness. The old
      // linear rms*310 saturated at the top for nearly every modern release.
      const loudnessDb = 20 * Math.log10(Math.max(1e-5, rms));
      const loudnessPct = Math.max(0, Math.min(100, ((loudnessDb + 30) / 22) * 100));
      const energyPct = Math.min(98, Math.max(4, Math.round(loudnessPct * 0.72 + brightnessPct * 0.28)));

      // Peak-interval BPM estimation from 20ms energy envelope
      let avgEnv = 0;
      for (const e of energies) avgEnv += e;
      avgEnv /= Math.max(1, energies.length);

      const threshold = avgEnv * 1.32;
      const peakIndices: number[] = [];
      const minGapWindows = Math.floor(0.28 / 0.02); // max ~214 BPM
      let lastPeak = -minGapWindows;

      for (let i = 1; i < energies.length - 1; i++) {
        if (
          energies[i] > threshold &&
          energies[i] > energies[i - 1] &&
          energies[i] >= energies[i + 1] &&
          i - lastPeak >= minGapWindows
        ) {
          peakIndices.push(i);
          lastPeak = i;
        }
      }

      // Dynamics: spread of the 20ms envelope (quiet verses vs loud choruses)
      let envVar = 0;
      for (const e of energies) envVar += (e - avgEnv) ** 2;
      const envCv = Math.sqrt(envVar / Math.max(1, energies.length)) / Math.max(1e-6, avgEnv);
      const dynamicsPct = Math.max(0, Math.min(100, Math.round(envCv * 120)));

      let estBpm = 108;
      let pulsePct = 0;
      if (peakIndices.length >= 4) {
        const intervalsSec: number[] = [];
        for (let i = 1; i < peakIndices.length; i++) {
          const dt = (peakIndices[i] - peakIndices[i - 1]) * 0.02;
          if (dt >= 0.3 && dt <= 1.2) intervalsSec.push(dt);
        }
        if (intervalsSec.length >= 3) {
          intervalsSec.sort((a, b) => a - b);
          const medianDt = intervalsSec[Math.floor(intervalsSec.length / 2)];
          // Pulse: share of beat gaps that land on the grid (1x, 2x, 3x the median gap: the peak
          // picker skips beats, so multiples still mean a steady pulse)
          const onGrid = intervalsSec.filter((dt) => {
            const r = dt / medianDt;
            const k = Math.max(1, Math.round(r));
            return Math.abs(r - k) / k <= 0.12;
          }).length;
          pulsePct = Math.round((onGrid / intervalsSec.length) * 100);
          let bpm = Math.round(60 / medianDt);
          while (bpm < 68) bpm *= 2;
          while (bpm > 168) bpm = Math.round(bpm / 2);
          estBpm = bpm;
        }
      }

      const result: CachedAudioAnalysis = {
        bpm: estBpm,
        energy: energyPct,
        brightness: brightnessPct,
        pulse: pulsePct,
        dynamics: dynamicsPct,
        analyzedAt: Date.now(),
      };
      saveAnalysisEntry(trackId, result);
      return result;
    } finally {
      void ctx.close().catch(() => undefined);
    }
  } catch {
    return null;
  } finally {
    inFlightAnalysis.delete(trackId);
  }
}

export function summarizeTracksAudioProfile(tracks: Track[]): {
  avgBpm: number | null;
  dominantMood: TrackMoodTag;
  avgEnergy: number;
  avgValence: number;
  avgDance: number;
  avgMelancholy: number;
  avgAtmosphere: number;
  melancholySharePct: number;
  radarProfile: AudioProfile;
} {
  if (tracks.length === 0) {
    return {
      avgBpm: null,
      dominantMood: 'Focado',
      avgEnergy: 0,
      avgValence: 0,
      avgDance: 0,
      avgMelancholy: 0,
      avgAtmosphere: 0,
      melancholySharePct: 0,
      radarProfile: {
        energia: 0,
        alegria: 0,
        melancolia: 0,
        dancabilidade: 0,
        atmosfera: 0,
      },
    };
  }

  let bpmSum = 0;
  let weightSum = 0;
  let energySum = 0;
  let valenceSum = 0;
  let danceSum = 0;
  let melancholySum = 0;
  let atmosphereSum = 0;
  let melancholyWeight = 0;
  const moodCounts = new Map<TrackMoodTag, number>();

  for (const t of tracks) {
    const w = Math.max(1, t.plays);
    const assessment = classifyTrackMoodAndProfile(t);
    bpmSum += assessment.estimatedBpm * w;
    energySum += assessment.energyScore * w;
    valenceSum += assessment.valenceScore * w;
    danceSum += assessment.danceScore * w;
    melancholySum += assessment.melancholyScore * w;
    atmosphereSum += assessment.atmosphereScore * w;
    weightSum += w;
    if (assessment.moodTag === 'Melancólico' || assessment.melancholyScore >= 58) {
      melancholyWeight += w;
    }
    moodCounts.set(assessment.moodTag, (moodCounts.get(assessment.moodTag) ?? 0) + w);
  }

  const dominantMood =
    Array.from(moodCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Focado';

  const avgEnergy = weightSum > 0 ? Math.round(energySum / weightSum) : 55;
  const avgValence = weightSum > 0 ? Math.round(valenceSum / weightSum) : 55;
  const avgDance = weightSum > 0 ? Math.round(danceSum / weightSum) : 55;
  const avgMelancholy = weightSum > 0 ? Math.round(melancholySum / weightSum) : 35;
  const avgAtmosphere = weightSum > 0 ? Math.round(atmosphereSum / weightSum) : 50;

  return {
    avgBpm: weightSum > 0 ? Math.round(bpmSum / weightSum) : null,
    dominantMood,
    avgEnergy,
    avgValence,
    avgDance,
    avgMelancholy,
    avgAtmosphere,
    melancholySharePct: weightSum > 0 ? Math.round((melancholyWeight / weightSum) * 100) : 0,
    radarProfile: {
      energia: avgEnergy,
      alegria: avgValence,
      melancolia: avgMelancholy,
      dancabilidade: avgDance,
      atmosfera: avgAtmosphere,
    },
  };
}

const RADAR_AXES: Array<{
  key: keyof Pick<AudioProfile, 'energia' | 'alegria' | 'melancolia' | 'dancabilidade' | 'atmosfera'>;
  pt: string;
  en: string;
  hiPt: string;
  hiEn: string;
  loPt: string;
  loEn: string;
}> = [
  { key: 'energia', pt: 'energia', en: 'energy', hiPt: 'Intenso', hiEn: 'Intense', loPt: 'Contido', loEn: 'Restrained' },
  { key: 'alegria', pt: 'alegria', en: 'joy', hiPt: 'Luminoso', hiEn: 'Bright', loPt: 'Sombrio', loEn: 'Dark' },
  { key: 'melancolia', pt: 'melancolia', en: 'melancholy', hiPt: 'Melancólico', hiEn: 'Melancholic', loPt: 'Leve', loEn: 'Light-hearted' },
  { key: 'dancabilidade', pt: 'dançabilidade', en: 'danceability', hiPt: 'Pulsante', hiEn: 'Groovy', loPt: 'Pouco dançante', loEn: 'Not for dancing' },
  { key: 'atmosfera', pt: 'atmosfera', en: 'atmosphere', hiPt: 'Atmosférico', hiEn: 'Atmospheric', loPt: 'Direto', loEn: 'Upfront' },
];

/**
 * Describes a radar profile by what stands out in it (two strongest axes, weakest axis)
 * instead of fixed thresholds, which labeled almost every averaged profile "Balanced".
 */
export function describeRadarProfile(
  profile: AudioProfile,
  isEn = false
): { traits: string[]; summary: string; balanced: boolean } {
  const ranked = RADAR_AXES.map((axis) => ({ axis, value: Math.round(profile[axis.key] ?? 0) })).sort(
    (a, b) => b.value - a.value
  );
  // Only call an axis "high" or "low" when it really stands out from a middle value
  const HIGH = 56;
  const LOW = 46;
  const highs = ranked.filter((r) => r.value >= HIGH).slice(0, 2);
  const weakest = ranked[ranked.length - 1];
  const low = weakest.value <= LOW && !highs.includes(weakest) ? weakest : null;
  const balanced = highs.length === 0 && !low;
  if (balanced) {
    return {
      traits: [isEn ? 'Balanced' : 'Equilibrado'],
      summary: isEn ? 'an even profile where no axis stands out' : 'um perfil equilibrado, sem eixo que se destaque',
      balanced,
    };
  }
  const traits = [
    ...highs.map((r) => (isEn ? r.axis.hiEn : r.axis.hiPt)),
    ...(low ? [isEn ? low.axis.loEn : low.axis.loPt] : []),
  ];
  const highPart = highs.map((r) => `${isEn ? r.axis.en : r.axis.pt} (${r.value})`).join(isEn ? ' and ' : ' e ');
  const lowPart = low ? `${isEn ? 'little' : 'pouca'} ${isEn ? low.axis.en : low.axis.pt} (${low.value})` : '';
  const summary = [highPart ? `${isEn ? 'more' : 'mais'} ${highPart}` : '', lowPart].filter(Boolean).join(', ');  return { traits, summary, balanced };
}
