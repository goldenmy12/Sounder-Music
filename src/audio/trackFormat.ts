import type { Track } from '../types/music';

/** File formats the library can filter by, in display order. */
export const LIBRARY_FORMATS = ['flac', 'wav', 'alac', 'mp3', 'm4a', 'ogg', 'opus', 'other'] as const;
export type LibraryFormat = (typeof LIBRARY_FORMATS)[number];

const FORMAT_LABELS: Record<LibraryFormat, string> = {
  flac: 'FLAC',
  wav: 'WAV',
  alac: 'ALAC',
  mp3: 'MP3',
  m4a: 'AAC / M4A',
  ogg: 'OGG',
  opus: 'OPUS',
  other: 'Outros',
};

export function libraryFormatLabel(format: LibraryFormat, lang: 'pt' | 'en' = 'pt'): string {
  if (format === 'other') return lang === 'en' ? 'Other' : 'Outros';
  return FORMAT_LABELS[format];
}

/** Normalized container/codec of a track, used by the library format filter. */
export function trackLibraryFormat(track: Pick<Track, 'formatLabel'>): LibraryFormat {
  const raw = (track.formatLabel || '').trim().toLowerCase().replace(/^\./, '');
  if (!raw) return 'other';
  if (raw.includes('flac')) return 'flac';
  if (raw.includes('alac')) return 'alac';
  if (raw.includes('wav') || raw.includes('pcm') || raw.includes('aif')) return 'wav';
  if (raw.includes('opus')) return 'opus';
  if (raw.includes('ogg') || raw.includes('vorbis') || raw === 'oga') return 'ogg';
  if (raw.includes('mp3') || raw.includes('mpeg')) return 'mp3';
  if (raw.includes('m4a') || raw.includes('aac') || raw.includes('mp4')) return 'm4a';
  return 'other';
}
