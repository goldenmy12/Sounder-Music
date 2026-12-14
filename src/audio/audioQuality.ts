import type { Track } from '../types/music';

export interface AudioQualityInfo {
  isLossless: boolean;
  isHiRes: boolean;
  codec: string;
  bitDepth: number;
  sampleRateHz: number;
  bitrateKbps: number;
  sampleRateLabel: string;
  bitrateLabel: string;
  technicalSummary: string;
}

const LOSSLESS_CODECS = new Set([
  'FLAC',
  'ALAC',
  'WAV',
  'WAVE',
  'AIFF',
  'AIF',
  'PCM',
  'APE',
  'WV',
  'WAVPACK',
  'DSD',
  'DSF',
  'DFF',
]);

const LOSSY_CODECS = new Set([
  'MP3',
  'AAC',
  'OGG',
  'OPUS',
  'WMA',
  'MP2',
  'M4B',
  'WEBM',
]);

export function formatSampleRateKhz(hz: number): string {
  if (!hz || hz <= 0) return '44.1 kHz';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${Number(khz.toFixed(1))} kHz`;
}

export function analyzeTrackAudioQuality(track: Track): AudioQualityInfo {
  const codec = (track.formatLabel || 'AUDIO').trim().toUpperCase();
  const qLineUpper = (track.qualityLine || '').toUpperCase();
  const bitDepth = track.bitDepth ?? (codec === 'FLAC' || codec === 'WAV' || codec === 'ALAC' || codec === 'AIFF' ? 24 : 16);
  const sampleRateHz = track.sampleRateHz ?? 44100;
  const channels = track.channels ?? 2;

  let bitrateKbps = track.bitrateKbps ?? 0;
  if (bitrateKbps <= 0 && qLineUpper) {
    const kbpsMatch = qLineUpper.match(/(\d{2,5})\s*KBPS/i);
    if (kbpsMatch) bitrateKbps = Number(kbpsMatch[1]) || 0;
  }

  const isLossless =
    LOSSLESS_CODECS.has(codec) ||
    qLineUpper.includes('LOSSLESS') ||
    (codec === 'M4A' && (bitrateKbps >= 600 || bitDepth >= 24)) ||
    (!LOSSY_CODECS.has(codec) && codec !== 'M4A' && bitDepth >= 16 && bitrateKbps >= 650);

  if (bitrateKbps <= 0 && isLossless) {
    bitrateKbps = Math.round((sampleRateHz * bitDepth * channels) / 1000);
  }

  const isHiRes = isLossless && (bitDepth >= 24 || sampleRateHz > 48000);
  const sampleRateLabel = formatSampleRateKhz(sampleRateHz);
  const bitrateLabel = bitrateKbps > 0 ? `${bitrateKbps} kbps` : 'VBR';

  const technicalSummary = isLossless
    ? `${codec} · ${bitDepth}-bit · ${sampleRateLabel} · ${bitrateLabel}`
    : `${codec} · ${sampleRateLabel} · ${bitrateLabel}`;

  return {
    isLossless,
    isHiRes,
    codec,
    bitDepth,
    sampleRateHz,
    bitrateKbps,
    sampleRateLabel,
    bitrateLabel,
    technicalSummary,
  };
}
