import type { AudioProfile, LyricLine, Track } from '../types/music';

export type TrackMoodTag = 'Melancólico' | 'Energético' | 'Calmo' | 'Nostálgico' | 'Focado';

export interface CachedAudioAnalysis {
  bpm: number;
  energy: number; // 0..100
  brightness: number; // 0..100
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

const ANALYSIS_CACHE_KEY = 'sounder_audio_analysis_v1';
let memoryAnalysisCache: Record<string, CachedAudioAnalysis> | null = null;
const inFlightAnalysis = new Set<string>();

function loadAnalysisCache(): Record<string, CachedAudioAnalysis> {
  if (memoryAnalysisCache) return memoryAnalysisCache;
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
  'tears',
  'heartbreak',
  'broken',
  'miss',
  'miss you',
  'goodbye',
  'sorrow',
  'pain',
  'rain',
  'empty',
  'dark',
  'shadow',
  'fade',
  'ghost',
  'saudade',
  'triste',
  'solidão',
  'solidao',
  'lágrima',
  'lagrima',
  'chorar',
  'dor',
  'vazio',
  'adeus',
  'chuva',
  'noite',
  'melancol',
  'perdido',
  'lembrança',
];

const ENERGETIC_KEYWORDS = [
  'party',
  'dance',
  'fire',
  'burn',
  'run',
  'jump',
  'night out',
  'club',
  'electric',
  'power',
  'fast',
  'high',
  'sun',
  'shine',
  'festa',
  'dançar',
  'dancar',
  'fogo',
  'energia',
  'luz',
  'verão',
  'verao',
  'alegria',
  'ritmo',
  'batida',
  'pulso',
  'drive',
  'rush',
  'turbo',
];

function countKeywordHits(haystack: string, words: string[]): number {
  let hits = 0;
  for (const w of words) {
    if (haystack.includes(w)) hits += 1;
  }
  return hits;
}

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
  const g = (input.genre ?? '').toLowerCase();
  const titleLower = (input.title ?? '').toLowerCase();
  const lyricsSample = (input.lyrics ?? [])
    .slice(0, 28)
    .map((l) => l.text.toLowerCase())
    .join(' ');
  const textCorpus = `${titleLower} ${lyricsSample}`;

  let energy = 58;
  let valence = 56;
  let dance = 58;
  let melancholy = 32;
  let estBpm = input.bpm && input.bpm >= 45 && input.bpm <= 220 ? input.bpm : 108;

  // 1. Genre heuristics
  if (/emo|post-punk|goth|shoegaze|sad|doom|blues|slowcore|darkwave/.test(g)) {
    energy = 44;
    valence = 26;
    dance = 36;
    melancholy = 82;
    if (!input.bpm || input.bpm === 104 || input.bpm === 112) estBpm = 84;
  } else if (/dream pop|indie|alt|alternative|folk|acoustic|singer|ballad|mpb/.test(g)) {
    energy = 48;
    valence = 44;
    dance = 46;
    melancholy = 64;
    if (!input.bpm || input.bpm === 104 || input.bpm === 112) estBpm = 94;
  } else if (/ambient|lo-?fi|chill|classical|jazz|bossa|instrumental|soundtrack/.test(g)) {
    energy = 34;
    valence = 52;
    dance = 42;
    melancholy = 46;
    if (!input.bpm || input.bpm === 104 || input.bpm === 112) estBpm = 80;
  } else if (/edm|house|techno|trance|dance|electronic|eletr[oô]nica|synthpop|disco|funk|hip-?hop|trap|pop|reggaeton/.test(g)) {
    energy = 82;
    valence = 74;
    dance = 86;
    melancholy = 22;
    if (!input.bpm || input.bpm === 104 || input.bpm === 112) estBpm = 124;
  } else if (/rock|metal|punk|hardcore|grunge|ska/.test(g)) {
    energy = 84;
    valence = 52;
    dance = 56;
    melancholy = 42;
    if (!input.bpm || input.bpm === 104 || input.bpm === 112) estBpm = 132;
  } else if (/soul|r&b|sertanejo|samba|pagode|latin/.test(g)) {
    energy = 64;
    valence = 62;
    dance = 72;
    melancholy = 44;
    if (!input.bpm || input.bpm === 104 || input.bpm === 112) estBpm = 104;
  }

  // 2. Title & Lyrics keyword signals
  const melHits = countKeywordHits(textCorpus, MELANCHOLY_KEYWORDS);
  const eneHits = countKeywordHits(textCorpus, ENERGETIC_KEYWORDS);

  if (melHits > 0) {
    melancholy = Math.min(96, melancholy + melHits * 14);
    valence = Math.max(12, valence - melHits * 11);
    energy = Math.max(18, energy - melHits * 6);
  }
  if (eneHits > 0) {
    energy = Math.min(96, energy + eneHits * 10);
    valence = Math.min(94, valence + eneHits * 9);
    dance = Math.min(96, dance + eneHits * 8);
    melancholy = Math.max(10, melancholy - eneHits * 8);
  }

  // 3. Decade nostalgia adjustment
  const yr = input.releaseYear ?? 0;
  const isOlderEra = yr >= 1950 && yr <= 2005;
  if (isOlderEra) {
    melancholy = Math.min(95, melancholy + 6);
  }

  // 4. Blend cached real audio slice analysis (if available)
  if (cached) {
    estBpm = cached.bpm;
    energy = Math.round(energy * 0.4 + cached.energy * 0.6);
    if (cached.bpm < 92 && cached.energy < 48) {
      melancholy = Math.min(96, melancholy + 14);
      valence = Math.max(16, valence - 10);
    } else if (cached.bpm >= 118 && cached.energy >= 64) {
      dance = Math.min(96, Math.round(dance * 0.5 + 45));
      valence = Math.min(95, valence + 8);
    }
  }

  // 5. Compute atmospheric / introspective depth (high for chill/ambient/acoustic/melancholic slow tracks)
  let atmosphere = Math.round(
    (100 - energy) * 0.56 +
      melancholy * 0.28 +
      (estBpm < 98 ? 18 : estBpm > 124 ? -12 : 4)
  );
  if (/ambient|lo-?fi|chill|shoegaze|dream pop|classical|acoustic|soundtrack|ballad|slowcore/.test(g)) {
    atmosphere = Math.min(96, atmosphere + 14);
  } else if (/edm|techno|punk|hardcore|metal|trap|reggaeton/.test(g)) {
    atmosphere = Math.max(14, atmosphere - 12);
  }
  atmosphere = Math.max(12, Math.min(96, atmosphere));

  // 6. Determine primary mood tag
  let moodTag: TrackMoodTag = 'Focado';
  if (melancholy >= 60 && valence <= 48) {
    moodTag = 'Melancólico';
  } else if (energy >= 70 && valence >= 55) {
    moodTag = 'Energético';
  } else if (energy <= 46 && melancholy < 60) {
    moodTag = 'Calmo';
  } else if (isOlderEra && melancholy >= 44) {
    moodTag = 'Nostálgico';
  }

  return {
    moodTag,
    estimatedBpm: Math.round(estBpm),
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
    const response = await fetch(audioUrl);
    if (!response.ok) return null;
    // Evita baixar/decodificar ficheiros grandes (lossless/hi-res) inteiros: custa CPU e RAM e trava a UI
    const MAX_ANALYSIS_BYTES = 12 * 1024 * 1024;
    const declaredLen = Number(response.headers.get('content-length') || 0);
    if (declaredLen > MAX_ANALYSIS_BYTES) return null;
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_ANALYSIS_BYTES) return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    try {
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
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

      for (let i = startIdx; i < startIdx + sliceLen; i++) {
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
      const energyPct = Math.min(98, Math.max(12, Math.round(rms * 310)));
      const zcrPerSec = zeroCrossings / Math.max(1, sliceLen / sampleRate);
      const brightnessPct = Math.min(98, Math.max(10, Math.round((zcrPerSec / 4500) * 100)));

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

      let estBpm = 108;
      if (peakIndices.length >= 4) {
        const intervalsSec: number[] = [];
        for (let i = 1; i < peakIndices.length; i++) {
          const dt = (peakIndices[i] - peakIndices[i - 1]) * 0.02;
          if (dt >= 0.3 && dt <= 1.2) intervalsSec.push(dt);
        }
        if (intervalsSec.length >= 3) {
          intervalsSec.sort((a, b) => a - b);
          const medianDt = intervalsSec[Math.floor(intervalsSec.length / 2)];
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
