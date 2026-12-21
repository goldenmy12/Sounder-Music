import { slugifyId } from '../data/musicData';
import type { LyricLine } from '../types/music';

export interface ParsedAudioMetadata {
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
  trackNumber?: number;
  bpm?: number;
  hasExplicitYear: boolean;
  hasExplicitGenre: boolean;
  durationSec: number;
  formatLabel: string;
  qualityLine: string;
  sampleRateHz?: number;
  bitDepth?: number;
  channels?: number;
  bitrateKbps?: number;
  coverDataUrl?: string;
  folderName?: string;
  lyrics: LyricLine[];
}

const ID3V1_GENRES: Record<number, string> = {
  0: 'Blues',
  1: 'Classic Rock',
  2: 'Country',
  3: 'Dance',
  4: 'Disco',
  5: 'Funk',
  6: 'Grunge',
  7: 'Hip-Hop',
  8: 'Jazz',
  9: 'Metal',
  10: 'New Age',
  11: 'Oldies',
  12: 'Alternativo',
  13: 'Pop',
  14: 'R&B',
  15: 'Rap',
  16: 'Reggae',
  17: 'Rock',
  18: 'Techno',
  19: 'Industrial',
  20: 'Alternative',
  21: 'Ska',
  22: 'Death Metal',
  23: 'Pranks',
  24: 'Soundtrack',
  25: 'Euro-Techno',
  26: 'Ambient',
  27: 'Trip-Hop',
  28: 'Vocal',
  29: 'Jazz+Funk',
  30: 'Fusion',
  31: 'Trance',
  32: 'Clássico',
  33: 'Instrumental',
  34: 'Acid',
  35: 'House',
  36: 'Game',
  37: 'Sound Clip',
  38: 'Gospel',
  39: 'Noise',
  40: 'Alt Rock',
  41: 'Bass',
  42: 'Soul',
  43: 'Punk',
  44: 'Space',
  45: 'Meditative',
  46: 'Instrumental Pop',
  47: 'Instrumental Rock',
  48: 'Ethnic',
  49: 'Gothic',
  50: 'Darkwave',
  51: 'Techno-Industrial',
  52: 'Eletrônica',
  53: 'Pop-Folk',
  54: 'Eurodance',
  55: 'Dream',
  56: 'Southern Rock',
  57: 'Comedy',
  58: 'Cult',
  59: 'Gangsta',
  60: 'Top 40',
  61: 'Christian Rap',
  62: 'Pop/Funk',
  63: 'Jungle',
  64: 'Native American',
  65: 'Cabaret',
  66: 'New Wave',
  67: 'Psychedelic',
  68: 'Rave',
  69: 'Showtunes',
  70: 'Trailer',
  71: 'Lo-Fi',
  72: 'Tribal',
  73: 'Acid Punk',
  74: 'Acid Jazz',
  75: 'Polka',
  76: 'Retro',
  77: 'Musical',
  78: 'Rock & Roll',
  79: 'Hard Rock',
  80: 'Folk',
  81: 'Folk-Rock',
  82: 'National Folk',
  83: 'Swing',
  84: 'Fast Fusion',
  85: 'Bebop',
  86: 'Latin',
  87: 'Revival',
  88: 'Celtic',
  89: 'Bluegrass',
  90: 'Avantgarde',
  91: 'Gothic Rock',
  92: 'Progressive Rock',
  93: 'Psychedelic Rock',
  94: 'Symphonic Rock',
  95: 'Slow Rock',
  96: 'Big Band',
  97: 'Chorus',
  98: 'Easy Listening',
  99: 'Acoustic',
  100: 'Humour',
  101: 'Speech',
  102: 'Chanson',
  103: 'Opera',
  104: 'Chamber Music',
  105: 'Sonata',
  106: 'Symphony',
  107: 'Booty Bass',
  108: 'Primus',
  109: 'Porn Groove',
  110: 'Satire',
  111: 'Slow Jam',
  112: 'Club',
  113: 'Tango',
  114: 'Samba',
  115: 'Folklore',
  116: 'Ballad',
  117: 'Power Ballad',
  118: 'Rhythmic Soul',
  119: 'Freestyle',
  120: 'Duet',
  121: 'Punk Rock',
  122: 'Drum Solo',
  123: 'A Cappella',
  124: 'Euro-House',
  125: 'Dance Hall',
  126: 'Goa',
  127: 'Drum & Bass',
  128: 'Club-House',
  129: 'Hardcore',
  130: 'Terror',
  131: 'Indie',
  132: 'BritPop',
  133: 'Negerpunk',
  134: 'Polsk Punk',
  135: 'Beat',
  136: 'Christian Gangsta',
  137: 'Heavy Metal',
  138: 'Black Metal',
  139: 'Crossover',
  140: 'Contemporary Christian',
  141: 'Christian Rock',
  142: 'Merengue',
  143: 'Salsa',
  144: 'Thrash Metal',
  145: 'Anime',
  146: 'J-Pop',
  147: 'Synthpop',
};

interface RawParsedTags {
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  genre?: string;
  year?: number;
  trackNumber?: number;
  bpm?: number;
  sampleRateHz?: number;
  bitDepth?: number;
  channels?: number;
  coverBlob?: Blob;
  rawLyricsText?: string;
  syncedLyrics?: LyricLine[];
}

function synchsafeToInt(b0: number, b1: number, b2: number, b3: number): number {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function uint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function uint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function uint24BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2]) >>> 0;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeEncodedBytes(payload: Uint8Array, encoding: number): string {
  if (payload.length === 0) return '';
  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(payload).replace(/\0+$/g, '').trim();
    }
    if (encoding === 1) {
      // UTF-16 with BOM
      if (payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(payload.subarray(2)).replace(/\0+$/g, '').trim();
      }
      if (payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(payload.subarray(2)).replace(/\0+$/g, '').trim();
      }
      return new TextDecoder('utf-16le').decode(payload).replace(/\0+$/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(payload).replace(/\0+$/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(payload).replace(/\0+$/g, '').trim();
  } catch {
    return new TextDecoder().decode(payload).replace(/\0+$/g, '').trim();
  }
}

function decodeTextFrame(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const decoded = decodeEncodedBytes(bytes.subarray(1), encoding);
  // ID3v2.4 may separate multiple artists/values with null bytes
  return decoded.replace(/\0+/g, ', ').replace(/(^,\s*|,\s*$)/g, '').trim();
}

function findStringTerminator(bytes: Uint8Array, start: number, encoding: number): number {
  const isUtf16 = encoding === 1 || encoding === 2;
  if (isUtf16) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return -1;
  }
  return bytes.indexOf(0, start);
}

function removeUnsynchronisation(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.length);
  let j = 0;
  for (let i = 0; i < bytes.length; i++) {
    out[j++] = bytes[i];
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i++;
    }
  }
  return out.subarray(0, j);
}

function extractYearFromTag(raw: string): number | undefined {
  const m = raw.match(/(19\d{2}|20[0-3]\d)/);
  if (!m) return undefined;
  const yr = Number(m[1]);
  return yr >= 1900 && yr <= 2035 ? yr : undefined;
}

function extractTrackNumberFromTag(raw: string): number | undefined {
  const first = raw.trim().split('/')[0]?.replace(/[^\d]/g, '') ?? '';
  if (!first) return undefined;
  const num = Number(first);
  return Number.isFinite(num) && num > 0 && num < 999 ? num : undefined;
}

const CANONICAL_GENRE_ACRONYMS: Record<string, string> = {
  'r&b': 'R&B',
  'rnb': 'R&B',
  'mpb': 'MPB',
  'edm': 'EDM',
  'idm': 'IDM',
  'ost': 'OST',
  'dnb': 'DnB',
  'k-pop': 'K-Pop',
  'j-pop': 'J-Pop',
  'c-pop': 'C-Pop',
  'lo-fi': 'Lo-Fi',
  'lofi': 'Lo-Fi',
  'hip-hop': 'Hip-Hop',
  'hip hop': 'Hip-Hop',
  'trip-hop': 'Trip-Hop',
  'post-rock': 'Post-Rock',
  'post-punk': 'Post-Punk',
  'synth-pop': 'Synth-Pop',
  'dream-pop': 'Dream-Pop',
  'alt-rock': 'Alt-Rock',
  'nu-metal': 'Nu-Metal',
  'nu-jazz': 'Nu-Jazz',
};

/**
 * Case-insensitive grouping key for genres (e.g. "Post-Rock", "Post-rock", "post rock"
 * all share the same key so tiny capitalization/spacing differences never split a genre).
 */
export function getGenreGroupKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
}

/**
 * Normalizes a genre string into consistent Title Case while preserving well-known
 * musical acronyms & hyphenated styles (Post-Rock, Hip-Hop, R&B, MPB, Lo-Fi, etc.).
 */
export function normalizeGenreLabel(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (CANONICAL_GENRE_ACRONYMS[lower]) {
    return CANONICAL_GENRE_ACRONYMS[lower];
  }
  const hyphenized = lower.replace(/\s*-\s*/g, '-');
  if (CANONICAL_GENRE_ACRONYMS[hyphenized]) {
    return CANONICAL_GENRE_ACRONYMS[hyphenized];
  }
  // Title-case each word separated by spaces, hyphens, or slashes
  return cleaned
    .toLowerCase()
    .replace(/(^|[\s\-/])([a-zà-öø-ÿ])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`)
    .slice(0, 32);
}

const genreSplitCache = new Map<string, string[]>();

/**
 * Splits a multi-genre metadata tag separated by `/`, `;`, `,`, `|`, `\` or NUL
 * (e.g. "Pop/Rock", "Indie; Post-Rock", "Hip-Hop, Rap") into deduplicated,
 * case-normalized individual genre labels (preserving compound names like "R&B").
 */
export function splitGenreNames(raw: string): string[] {
  const input = (raw || '').trim();
  if (!input) return [];

  const cached = genreSplitCache.get(input);
  if (cached) return cached;

  // Protect R&B / D&B / Drum & Bass before splitting on '&'
  const protectedInput = input
    .replace(/\bR\s*&\s*B\b/gi, '__SOUNDER_RNB__')
    .replace(/\bD\s*&\s*B\b/gi, '__SOUNDER_DNB__')
    .replace(/\bDrum\s*&\s*Bass\b/gi, '__SOUNDER_DRUMBASS__');

  const tokens = protectedInput
    .split(/[;/,|\\\0&]+/)
    .map((part) =>
      part
        .replace(/__SOUNDER_RNB__/g, 'R&B')
        .replace(/__SOUNDER_DNB__/g, 'D&B')
        .replace(/__SOUNDER_DRUMBASS__/g, 'Drum & Bass')
        .trim()
    )
    .filter(Boolean);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const token of tokens) {
    let resolved = token;
    const parenMatch = token.match(/^\((\d+)\)(.*)$/);
    if (parenMatch) {
      const rest = parenMatch[2].trim();
      if (rest && !/^\(\d+\)$/.test(rest)) {
        resolved = rest;
      } else {
        resolved = ID3V1_GENRES[Number(parenMatch[1])] ?? '';
      }
    } else if (/^\d{1,3}$/.test(token)) {
      resolved = ID3V1_GENRES[Number(token)] ?? '';
    }

    const lower = resolved.trim().toLowerCase();
    if (!lower || lower === 'unknown' || lower === 'other' || lower === 'none' || lower === 'genre') {
      continue;
    }

    const label = normalizeGenreLabel(resolved);
    const key = getGenreGroupKey(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }

  if (genreSplitCache.size > 1200) genreSplitCache.clear();
  genreSplitCache.set(input, result);
  return result;
}

/**
 * Checks whether a track's genre string contains a given normalized genre key
 * (supports multi-genre strings like "Pop/Rock" matching both "pop" and "rock").
 */
export function trackHasGenreKey(rawGenre: string | undefined, targetGenreKey: string): boolean {
  if (!targetGenreKey) return false;
  const genres = splitGenreNames(rawGenre || '');
  if (genres.length === 0) {
    return getGenreGroupKey(rawGenre || '') === targetGenreKey;
  }
  return genres.some((g) => getGenreGroupKey(g) === targetGenreKey);
}

export function cleanGenreString(raw: string): string {
  const parts = splitGenreNames(raw);
  if (parts.length === 0) return '';
  return parts.join(' / ').slice(0, 64);
}

function detectImageMime(bytes: Uint8Array, hintedMime?: string): string {
  if (bytes.length >= 4) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes.length >= 12 &&
      readAscii(bytes, 8, 4) === 'WEBP'
    ) {
      return 'image/webp';
    }
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  }
  if (hintedMime) {
    const m = hintedMime.toLowerCase().trim();
    if (m === 'jpg' || m === 'jpeg' || m === 'image/jpg') return 'image/jpeg';
    if (m === 'png') return 'image/png';
    if (m.includes('/')) return m;
    return `image/${m}`;
  }
  return 'image/jpeg';
}

function locateImageMagicOffset(bytes: Uint8Array, startFrom: number): number {
  const limit = Math.min(bytes.length - 4, startFrom + 256);
  for (let i = Math.max(0, startFrom); i < limit; i++) {
    // JPEG FF D8 FF
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) return i;
    // PNG 89 50 4E 47
    if (bytes[i] === 0x89 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x4e && bytes[i + 3] === 0x47) {
      return i;
    }
    // WEBP RIFF....WEBP
    if (
      bytes[i] === 0x52 &&
      bytes[i + 1] === 0x49 &&
      bytes[i + 2] === 0x46 &&
      bytes[i + 3] === 0x46 &&
      i + 12 <= bytes.length &&
      readAscii(bytes, i + 8, 4) === 'WEBP'
    ) {
      return i;
    }
  }
  return -1;
}

function extractApicBlob(bytes: Uint8Array, isId3v22 = false): Blob | undefined {
  if (bytes.length < 16) return undefined;
  const encoding = bytes[0];
  let idx = 1;
  let mime = '';

  if (isId3v22) {
    mime = readAscii(bytes, idx, 3).trim();
    idx += 3;
  } else {
    const mimeEnd = bytes.indexOf(0, idx);
    if (mimeEnd === -1) return undefined;
    mime = readAscii(bytes, idx, mimeEnd - idx).trim();
    idx = mimeEnd + 1;
  }

  // Skip picture type byte
  idx += 1;

  // Skip description
  const descEnd = findStringTerminator(bytes, idx, encoding);
  if (descEnd !== -1) {
    idx = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  } else {
    const fallbackMagic = locateImageMagicOffset(bytes, idx);
    if (fallbackMagic === -1) return undefined;
    idx = fallbackMagic;
  }

  if (idx >= bytes.length) return undefined;
  let imgBytes = bytes.subarray(idx);

  // Verify magic bytes if tagger left padding zeros after description
  const magicRel = locateImageMagicOffset(imgBytes, 0);
  if (magicRel > 0 && magicRel <= 32) {
    imgBytes = imgBytes.subarray(magicRel);
  }

  if (imgBytes.length < 64) return undefined;
  const resolvedMime = detectImageMime(imgBytes, mime);
  return new Blob([imgBytes.slice()], { type: resolvedMime });
}

function extractUsltText(bytes: Uint8Array): string {
  // Format: [encoding:1][language:3][short content desc (terminated)][lyrics text]
  if (bytes.length < 5) return '';
  const encoding = bytes[0];
  const descStart = 4;
  const descEnd = findStringTerminator(bytes, descStart, encoding);
  if (descEnd === -1) return '';
  const textStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  if (textStart >= bytes.length) return '';
  return decodeEncodedBytes(bytes.subarray(textStart), encoding);
}

function extractSyltLyrics(bytes: Uint8Array): LyricLine[] {
  // Format: [encoding:1][lang:3][timestampFormat:1][contentType:1][desc terminated][entries...]
  if (bytes.length < 10) return [];
  const encoding = bytes[0];
  const tsFormat = bytes[4]; // 2 = milliseconds
  const descStart = 6;
  const descEnd = findStringTerminator(bytes, descStart, encoding);
  if (descEnd === -1) return [];

  let offset = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  const termLen = encoding === 1 || encoding === 2 ? 2 : 1;
  const lines: LyricLine[] = [];

  while (offset < bytes.length - 4) {
    const textEnd = findStringTerminator(bytes, offset, encoding);
    if (textEnd === -1 || textEnd + termLen + 4 > bytes.length) break;
    const text = decodeEncodedBytes(bytes.subarray(offset, textEnd), encoding)
      .replace(/\r?\n/g, ' ')
      .trim();
    const tsOffset = textEnd + termLen;
    const rawTs = uint32BE(bytes, tsOffset);
    offset = tsOffset + 4;

    if (text) {
      const timeSec = tsFormat === 2 ? Math.round((rawTs / 1000) * 10) / 10 : Math.round(rawTs / 38);
      lines.push({ timeSec, text });
    }
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

function extractTxxxFrame(bytes: Uint8Array): { desc: string; value: string } | null {
  if (bytes.length < 3) return null;
  const encoding = bytes[0];
  const descEnd = findStringTerminator(bytes, 1, encoding);
  if (descEnd === -1) return null;
  const desc = decodeEncodedBytes(bytes.subarray(1, descEnd), encoding);
  const valStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
  const value = decodeEncodedBytes(bytes.subarray(valStart), encoding);
  return { desc, value };
}

/* ============================================================================
 * LRC & PLAIN LYRICS PARSER
 * ============================================================================ */
export function hasLrcTimestamps(rawText: string): boolean {
  return /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(rawText);
}

function parseTimestampTokens(minsStr: string, secsStr: string, fracStr?: string): number {
  const mins = Number(minsStr);
  const secs = Number(secsStr);
  const frac = fracStr ? Number(fracStr) / Math.pow(10, fracStr.length) : 0;
  return Math.round((mins * 60 + secs + frac) * 100) / 100;
}

function parseEnhancedWordsFromRaw(rawContent: string, lineStartSec: number): {
  cleanText: string;
  words?: import('../types/music').LyricWord[];
} {
  const wordTagRegex = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
  if (!wordTagRegex.test(rawContent)) {
    return { cleanText: rawContent.trim() };
  }
  wordTagRegex.lastIndex = 0;

  const words: import('../types/music').LyricWord[] = [];
  let cursor = 0;
  let currentWordTime = lineStartSec;
  let match: RegExpExecArray | null;
  let hasTag = false;

  while ((match = wordTagRegex.exec(rawContent)) !== null) {
    const before = rawContent.slice(cursor, match.index).trim();
    if (before) {
      for (const token of before.split(/\s+/)) {
        if (token) words.push({ timeSec: currentWordTime, text: token });
      }
    }
    hasTag = true;
    currentWordTime = parseTimestampTokens(match[1], match[2], match[3]);
    cursor = match.index + match[0].length;
  }

  const tail = rawContent.slice(cursor).trim();
  if (tail) {
    for (const token of tail.split(/\s+/)) {
      if (token) words.push({ timeSec: currentWordTime, text: token });
    }
  }

  const cleanText = rawContent.replace(wordTagRegex, '').replace(/\s+/g, ' ').trim();
  if (!hasTag || words.length === 0) {
    return { cleanText };
  }

  for (let i = 0; i < words.length - 1; i += 1) {
    const nextTs = words[i + 1].timeSec;
    if (nextTs > words[i].timeSec) {
      words[i].endSec = nextTs;
    } else {
      words[i].endSec = Math.round((words[i].timeSec + 0.38) * 100) / 100;
    }
  }

  return { cleanText, words };
}

export function parseLyricsTextToLines(rawText: string, durationSec: number): LyricLine[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const lrcRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const timedLines: LyricLine[] = [];

  for (const rawLine of normalized.split('\n')) {
    const matches = [...rawLine.matchAll(lrcRegex)];
    if (matches.length === 0) continue;
    const rawContent = rawLine.replace(lrcRegex, '').trim();
    if (!rawContent) continue;

    for (const m of matches) {
      const timeSec = parseTimestampTokens(m[1], m[2], m[3]);
      const [mainPart, inlineTrans] = rawContent.split(/\s+\/\/\s+/);
      const parsed = parseEnhancedWordsFromRaw(mainPart, timeSec);
      if (!parsed.cleanText) continue;
      timedLines.push({
        timeSec,
        text: parsed.cleanText,
        ...(inlineTrans?.trim() ? { translation: inlineTrans.trim() } : {}),
        ...(parsed.words ? { words: parsed.words } : {}),
      });
    }
  }

  if (timedLines.length > 0) {
    // Merge consecutive bilingual lines that share the same timestamp
    const merged: LyricLine[] = [];
    for (const entry of timedLines) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        Math.abs(prev.timeSec - entry.timeSec) < 0.08 &&
        !prev.translation &&
        !entry.words
      ) {
        prev.translation = entry.text;
      } else {
        merged.push(entry);
      }
    }

    const sorted = merged.sort((a, b) => a.timeSec - b.timeSec);
    for (let i = 0; i < sorted.length; i += 1) {
      const words = sorted[i].words;
      if (words && words.length > 0) {
        const lastWord = words[words.length - 1];
        const nextLineStart = sorted[i + 1]?.timeSec;
        if (lastWord.endSec === undefined) {
          lastWord.endSec =
            nextLineStart && nextLineStart > lastWord.timeSec
              ? Math.min(nextLineStart, Math.round((lastWord.timeSec + 1.2) * 100) / 100)
              : Math.round((lastWord.timeSec + 0.75) * 100) / 100;
        }
      }
    }
    return sorted;
  }

  // Plain unsynchronized lyrics — distribute evenly across track duration
  const plainLines = normalized
    .split('\n')
    .map((line) => line.replace(/^\[[a-z]{2,}:[^\]]*\]$/i, '').trim())
    .filter(Boolean);

  if (plainLines.length === 0) return [];
  const safeDur = Math.max(20, durationSec);
  const usableDur = Math.max(10, safeDur - 6);
  const step = usableDur / plainLines.length;

  return plainLines.map((text, idx) => {
    const [mainPart, inlineTrans] = text.split(/\s+\/\/\s+/);
    return {
      timeSec: Math.round(idx * step),
      text: mainPart.trim(),
      ...(inlineTrans?.trim() ? { translation: inlineTrans.trim() } : {}),
    };
  });
}

/* ============================================================================
 * 1. MP3: ID3v2 (v2.2 / v2.3 / v2.4) + ID3v1 FALLBACK
 * ============================================================================ */
async function parseId3(file: File): Promise<RawParsedTags> {
  const headBuf = await file.slice(0, 10).arrayBuffer();
  const head = new Uint8Array(headBuf);
  const result: RawParsedTags = {};

  if (head.length === 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
    const version = head[3]; // 2, 3, or 4
    const globalFlags = head[5];
    const tagSize = synchsafeToInt(head[6], head[7], head[8], head[9]);
    // Read up to 6MB of ID3v2 header so large embedded album covers are never truncated
    const readSize = Math.min(file.size, 10 + Math.min(tagSize, 6 * 1024 * 1024));
    const fullBuf = await file.slice(0, readSize).arrayBuffer();
    let body = new Uint8Array(fullBuf).subarray(10);

    const hasGlobalUnsync = (globalFlags & 0x80) !== 0;
    const hasExtendedHeader = (globalFlags & 0x40) !== 0;

    if (hasGlobalUnsync && version <= 3) {
      body = removeUnsynchronisation(body);
    }

    let offset = 0;
    if (hasExtendedHeader && body.length >= 4) {
      const extSize =
        version === 4
          ? synchsafeToInt(body[0], body[1], body[2], body[3])
          : uint32BE(body, 0) + 4;
      offset += Math.min(body.length, extSize);
    }

    const headerSize = version === 2 ? 6 : 10;

    while (offset + headerSize <= body.length) {
      if (body[offset] === 0) break; // Padding reached

      const frameId = readAscii(body, offset, version === 2 ? 3 : 4);
      if (
        (version === 2 && !/^[A-Z0-9]{3}$/.test(frameId)) ||
        (version >= 3 && !/^[A-Z0-9]{4}$/.test(frameId))
      ) {
        break;
      }

      let frameSize = 0;
      let frameFlags2 = 0;
      if (version === 2) {
        frameSize = uint24BE(body, offset + 3);
      } else if (version === 4) {
        frameSize = synchsafeToInt(
          body[offset + 4],
          body[offset + 5],
          body[offset + 6],
          body[offset + 7]
        );
        frameFlags2 = body[offset + 9];
      } else {
        frameSize = uint32BE(body, offset + 4);
        frameFlags2 = body[offset + 9];
      }

      offset += headerSize;
      if (frameSize <= 0 || offset + frameSize > body.length) break;

      let frameBytes = body.subarray(offset, offset + frameSize);
      offset += frameSize;

      // ID3v2.4 per-frame flags: data length indicator (0x01) + unsync (0x02)
      if (version === 4) {
        if ((frameFlags2 & 0x01) !== 0 && frameBytes.length > 4) {
          frameBytes = frameBytes.subarray(4);
        }
        if ((frameFlags2 & 0x02) !== 0 || hasGlobalUnsync) {
          frameBytes = removeUnsynchronisation(frameBytes);
        }
      }

      if (frameId === 'TIT2' || frameId === 'TT2') {
        result.title = decodeTextFrame(frameBytes) || result.title;
      } else if (frameId === 'TPE1' || frameId === 'TP1') {
        result.artist = decodeTextFrame(frameBytes) || result.artist;
      } else if (frameId === 'TPE2' || frameId === 'TP2') {
        result.albumArtist = decodeTextFrame(frameBytes) || result.albumArtist;
      } else if (frameId === 'TALB' || frameId === 'TAL') {
        result.album = decodeTextFrame(frameBytes) || result.album;
      } else if (frameId === 'TCON' || frameId === 'TCO') {
        const g = cleanGenreString(decodeTextFrame(frameBytes));
        if (g) result.genre = g;
      } else if (
        frameId === 'TYER' ||
        frameId === 'TDRC' ||
        frameId === 'TYE' ||
        frameId === 'TDOR' ||
        frameId === 'TORY' ||
        frameId === 'TDRL' ||
        frameId === 'TRDA'
      ) {
        const yr = extractYearFromTag(decodeTextFrame(frameBytes));
        if (yr && (!result.year || frameId === 'TDRC' || frameId === 'TYER' || frameId === 'TDOR')) {
          result.year = yr;
        }
      } else if (frameId === 'TRCK' || frameId === 'TRK') {
        const tn = extractTrackNumberFromTag(decodeTextFrame(frameBytes));
        if (tn) result.trackNumber = tn;
      } else if (frameId === 'TBPM' || frameId === 'TBP') {
        const parsedBpm = parseInt(decodeTextFrame(frameBytes).trim(), 10);
        if (Number.isFinite(parsedBpm) && parsedBpm >= 35 && parsedBpm <= 250) {
          result.bpm = parsedBpm;
        }
      } else if ((frameId === 'APIC' || frameId === 'PIC') && !result.coverBlob) {
        result.coverBlob = extractApicBlob(frameBytes, frameId === 'PIC');
      } else if (frameId === 'SYLT' && !result.syncedLyrics?.length) {
        const sylt = extractSyltLyrics(frameBytes);
        if (sylt.length > 0) result.syncedLyrics = sylt;
      } else if ((frameId === 'USLT' || frameId === 'ULT') && !result.rawLyricsText) {
        const text = extractUsltText(frameBytes);
        if (text) result.rawLyricsText = text;
      } else if (frameId === 'TXXX') {
        const txxx = extractTxxxFrame(frameBytes);
        if (txxx && txxx.value) {
          if (/lyric/i.test(txxx.desc) && !result.rawLyricsText) {
            result.rawLyricsText = txxx.value;
          } else if (
            !result.year &&
            /^(year|date|originalyear|originaldate|releasedate|original\s*release)/i.test(txxx.desc)
          ) {
            const yr = extractYearFromTag(txxx.value);
            if (yr) result.year = yr;
          } else if (!result.genre && /^genre$/i.test(txxx.desc)) {
            const g = cleanGenreString(txxx.value);
            if (g) result.genre = g;
          }
        }
      }
    }
  }

  // ID3v1 fallback (last 128 bytes of MP3) if any basic tag is still missing
  if (
    file.size >= 128 &&
    (!result.title || !result.artist || !result.album || !result.year || !result.genre || !result.trackNumber)
  ) {
    const tailBuf = await file.slice(file.size - 128).arrayBuffer();
    const tail = new Uint8Array(tailBuf);
    if (readAscii(tail, 0, 3) === 'TAG') {
      const dec = new TextDecoder('iso-8859-1');
      const v1Title = dec.decode(tail.subarray(3, 33)).replace(/\0+$/g, '').trim();
      const v1Artist = dec.decode(tail.subarray(33, 63)).replace(/\0+$/g, '').trim();
      const v1Album = dec.decode(tail.subarray(63, 93)).replace(/\0+$/g, '').trim();
      const v1Year = dec.decode(tail.subarray(93, 97)).replace(/\0+$/g, '').trim();
      const v1GenreCode = tail[127];

      if (!result.title && v1Title) result.title = v1Title;
      if (!result.artist && v1Artist) result.artist = v1Artist;
      if (!result.album && v1Album) result.album = v1Album;
      if (!result.year && /^(19|20)\d{2}$/.test(v1Year)) result.year = Number(v1Year);
      if (!result.genre && ID3V1_GENRES[v1GenreCode]) result.genre = ID3V1_GENRES[v1GenreCode];
      // ID3v1.1 track number stored at byte 126 when byte 125 is 0
      if (!result.trackNumber && tail[125] === 0 && tail[126] > 0 && tail[126] < 200) {
        result.trackNumber = tail[126];
      }
    }
  }

  return result;
}

/* ============================================================================
 * 2. FLAC: VORBIS COMMENTS + PICTURE BLOCK
 * ============================================================================ */
function parseFlacPictureBlock(block: Uint8Array): Blob | undefined {
  if (block.length < 32) return undefined;
  let off = 4; // skip picture type
  const mimeLen = uint32BE(block, off);
  off += 4;
  if (off + mimeLen + 4 > block.length) return undefined;
  const mime = readAscii(block, off, mimeLen);
  off += mimeLen;

  const descLen = uint32BE(block, off);
  off += 4 + descLen;
  off += 16; // width, height, depth, indexed colors
  if (off + 4 > block.length) return undefined;

  const dataLen = uint32BE(block, off);
  off += 4;
  if (dataLen < 64 || off + dataLen > block.length) return undefined;
  const imgBytes = block.subarray(off, off + dataLen);
  return new Blob([imgBytes.slice()], { type: detectImageMime(imgBytes, mime) });
}

function parseVorbisCommentBlock(block: Uint8Array, result: RawParsedTags): void {
  if (block.length < 8) return;
  let off = 0;
  const vendorLen = uint32LE(block, off);
  off += 4 + vendorLen;
  if (off + 4 > block.length) return;

  const count = uint32LE(block, off);
  off += 4;
  const utf8 = new TextDecoder('utf-8');

  for (let i = 0; i < count && off + 4 <= block.length; i++) {
    const len = uint32LE(block, off);
    off += 4;
    if (off + len > block.length) break;
    const entry = utf8.decode(block.subarray(off, off + len));
    off += len;

    const eq = entry.indexOf('=');
    if (eq === -1) continue;
    const key = entry.slice(0, eq).toUpperCase().trim();
    const val = entry.slice(eq + 1).trim();
    if (!val) continue;

    if (key === 'TITLE' && !result.title) result.title = val;
    else if (key === 'ARTIST' && !result.artist) result.artist = val;
    else if (key === 'ALBUMARTIST' && !result.albumArtist) result.albumArtist = val;
    else if (key === 'ALBUM' && !result.album) result.album = val;
    else if (key === 'GENRE' && !result.genre) {
      const g = cleanGenreString(val);
      if (g) result.genre = g;
    } else if (
      (key === 'DATE' ||
        key === 'YEAR' ||
        key === 'ORIGINALDATE' ||
        key === 'ORIGINALYEAR' ||
        key === 'RELEASEDATE' ||
        key === 'TDRC') &&
      !result.year
    ) {
      const yr = extractYearFromTag(val);
      if (yr) result.year = yr;
    } else if ((key === 'TRACKNUMBER' || key === 'TRACK') && !result.trackNumber) {
      const tn = extractTrackNumberFromTag(val);
      if (tn) result.trackNumber = tn;
    } else if ((key === 'BPM' || key === 'TEMPO') && !result.bpm) {
      const parsedBpm = parseInt(val, 10);
      if (Number.isFinite(parsedBpm) && parsedBpm >= 35 && parsedBpm <= 250) {
        result.bpm = parsedBpm;
      }
    } else if (
      (key === 'LYRICS' || key === 'SYNCEDLYRICS' || key === 'UNSYNCEDLYRICS') &&
      !result.rawLyricsText
    ) {
      result.rawLyricsText = val;
    } else if (key === 'METADATA_BLOCK_PICTURE' && !result.coverBlob) {
      try {
        const bin = atob(val);
        const bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        result.coverBlob = parseFlacPictureBlock(bytes);
      } catch {
        // Ignore malformed base64 picture
      }
    }
  }
}

async function parseFlac(file: File): Promise<RawParsedTags> {
  const readSize = Math.min(file.size, 6 * 1024 * 1024);
  const bytes = new Uint8Array(await file.slice(0, readSize).arrayBuffer());
  const result: RawParsedTags = {};

  if (bytes.length < 8 || readAscii(bytes, 0, 4) !== 'fLaC') return result;

  let offset = 4;
  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = uint24BE(bytes, offset + 1);
    offset += 4;
    if (offset + blockLen > bytes.length) break;

    const blockData = bytes.subarray(offset, offset + blockLen);
    offset += blockLen;

    if (blockType === 0 && blockData.length >= 18) {
      const sr =
        (blockData[10] << 12) |
        (blockData[11] << 4) |
        ((blockData[12] >> 4) & 0x0f);
      const ch = ((blockData[12] >> 1) & 0x07) + 1;
      const bps =
        (((blockData[12] & 0x01) << 4) | ((blockData[13] >> 4) & 0x0f)) + 1;
      if (sr >= 8000 && sr <= 384000) result.sampleRateHz = sr;
      if (ch >= 1 && ch <= 8) result.channels = ch;
      if (bps >= 8 && bps <= 32) result.bitDepth = bps;
    } else if (blockType === 4) {
      parseVorbisCommentBlock(blockData, result);
    } else if (blockType === 6 && !result.coverBlob) {
      result.coverBlob = parseFlacPictureBlock(blockData);
    }

    if (isLast) break;
  }

  return result;
}

async function parseWav(file: File): Promise<RawParsedTags> {
  const bytes = new Uint8Array(await file.slice(0, Math.min(file.size, 8192)).arrayBuffer());
  const result: RawParsedTags = {};
  if (bytes.length < 36 || readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    return result;
  }
  let off = 12;
  while (off + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, off, 4);
    const chunkSize = uint32LE(bytes, off + 4);
    off += 8;
    if (chunkId === 'fmt ' && off + 16 <= bytes.length) {
      const ch = bytes[off + 2] | (bytes[off + 3] << 8);
      const sr = uint32LE(bytes, off + 4);
      const bps = bytes[off + 14] | (bytes[off + 15] << 8);
      if (sr >= 8000 && sr <= 384000) result.sampleRateHz = sr;
      if (ch >= 1 && ch <= 8) result.channels = ch;
      if (bps >= 8 && bps <= 32) result.bitDepth = bps;
      break;
    }
    off += chunkSize + (chunkSize & 1);
  }
  return result;
}

/* ============================================================================
 * 3. MP4 / M4A / AAC: iTunes ilst ATOMS (©nam, ©ART, ©alb, ©lyr, covr...)
 * ============================================================================ */
function parseMp4Ilst(bytes: Uint8Array, start: number, end: number, result: RawParsedTags): void {
  const utf8 = new TextDecoder('utf-8');
  let off = start;

  while (off + 8 <= end) {
    const size = uint32BE(bytes, off);
    if (size < 8 || off + size > end) break;
    const atomType = readAscii(bytes, off + 4, 4);
    const atomEnd = off + size;

    // Look for child 'data' atom inside this ilst item
    let inner = off + 8;
    while (inner + 16 <= atomEnd) {
      const childSize = uint32BE(bytes, inner);
      if (childSize < 16 || inner + childSize > atomEnd) break;
      const childType = readAscii(bytes, inner + 4, 4);

      if (childType === 'data') {
        const dataFlag = uint32BE(bytes, inner + 8) & 0x00ffffff;
        const payload = bytes.subarray(inner + 16, inner + childSize);

        if (atomType === 'covr' && !result.coverBlob && payload.length >= 64) {
          const hinted = dataFlag === 14 ? 'image/png' : 'image/jpeg';
          result.coverBlob = new Blob([payload.slice()], { type: detectImageMime(payload, hinted) });
        } else if (atomType === 'gnre' && payload.length >= 2 && !result.genre) {
          const genreIdx = ((payload[0] << 8) | payload[1]) - 1;
          if (ID3V1_GENRES[genreIdx]) result.genre = ID3V1_GENRES[genreIdx];
        } else if (atomType === 'trkn' && payload.length >= 4 && !result.trackNumber) {
          const trackNum = (payload[2] << 8) | payload[3];
          if (trackNum > 0 && trackNum < 999) result.trackNumber = trackNum;
        } else if (dataFlag === 1 || dataFlag === 0 || atomType === '\u00a9day') {
          const text = utf8.decode(payload).replace(/\0/g, '').trim();
          if (text) {
            if (atomType === '\u00a9nam') result.title = text;
            else if (atomType === '\u00a9ART') result.artist = text;
            else if (atomType === 'aART') result.albumArtist = text;
            else if (atomType === '\u00a9alb') result.album = text;
            else if (atomType === '\u00a9gen') {
              const g = cleanGenreString(text);
              if (g) result.genre = g;
            } else if (atomType === '\u00a9day') {
              const yr = extractYearFromTag(text);
              if (yr) result.year = yr;
            } else if (atomType === '\u00a9lyr') {
              result.rawLyricsText = text;
            }
          }
        }
      }
      inner += childSize;
    }

    off = atomEnd;
  }
}

function walkMp4Boxes(bytes: Uint8Array, start: number, end: number, result: RawParsedTags): void {
  let off = start;
  while (off + 8 <= end) {
    let size = uint32BE(bytes, off);
    const boxType = readAscii(bytes, off + 4, 4);
    let headerLen = 8;

    if (size === 1 && off + 16 <= end) {
      // 64-bit extended size (low 32 bits sufficient for browser audio files)
      size = uint32BE(bytes, off + 12);
      headerLen = 16;
    } else if (size === 0) {
      size = end - off;
    }

    if (size < headerLen || off + size > end) break;
    const contentStart = off + headerLen;
    const boxEnd = off + size;

    if (boxType === 'moov' || boxType === 'udta') {
      walkMp4Boxes(bytes, contentStart, boxEnd, result);
    } else if (boxType === 'meta') {
      // 'meta' is a FullBox (4 bytes version + flags before child boxes)
      walkMp4Boxes(bytes, contentStart + 4, boxEnd, result);
    } else if (boxType === 'ilst') {
      parseMp4Ilst(bytes, contentStart, boxEnd, result);
    }

    off = boxEnd;
  }
}

async function parseMp4(file: File): Promise<RawParsedTags> {
  const result: RawParsedTags = {};
  // Read full file if <= 12MB (moov atom in M4A can live at the end of the file!)
  if (file.size <= 12 * 1024 * 1024) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    walkMp4Boxes(bytes, 0, bytes.length, result);
    return result;
  }

  // For very large M4A files, check first 4MB and last 4MB
  const head = new Uint8Array(await file.slice(0, 4 * 1024 * 1024).arrayBuffer());
  walkMp4Boxes(head, 0, head.length, result);
  if (!result.title && !result.coverBlob) {
    const tail = new Uint8Array(await file.slice(file.size - 4 * 1024 * 1024).arrayBuffer());
    walkMp4Boxes(tail, 0, tail.length, result);
  }
  return result;
}

/* ============================================================================
 * 4. OGG / OPUS: VORBIS COMMENTS + METADATA_BLOCK_PICTURE
 * ============================================================================ */
async function parseOgg(file: File): Promise<RawParsedTags> {
  const result: RawParsedTags = {};
  const bytes = new Uint8Array(await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer());
  if (bytes.length < 32 || readAscii(bytes, 0, 4) !== 'OggS') return result;

  // Locate Vorbis (\x03vorbis) or Opus (OpusTags) comment header
  for (let i = 0; i < bytes.length - 16; i++) {
    if (
      bytes[i] === 0x03 &&
      bytes[i + 1] === 0x76 &&
      bytes[i + 2] === 0x6f &&
      bytes[i + 3] === 0x72 &&
      bytes[i + 4] === 0x62 &&
      bytes[i + 5] === 0x69 &&
      bytes[i + 6] === 0x73
    ) {
      parseVorbisCommentBlock(bytes.subarray(i + 7), result);
      break;
    }
    if (readAscii(bytes, i, 8) === 'OpusTags') {
      parseVorbisCommentBlock(bytes.subarray(i + 8), result);
      break;
    }
  }
  return result;
}

/* ============================================================================
 * COVER IMAGE OPTIMIZER (keeps embedded covers crisp & safe for localStorage)
 * ============================================================================ */
const coverResizeCache = new Map<string, string>();

async function getBlobFingerprint(blob: Blob): Promise<string> {
  const slice = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  let hex = '';
  for (let i = 0; i < slice.length; i++) {
    hex += slice[i].toString(16).padStart(2, '0');
  }
  return `${blob.size}:${blob.type}:${hex}`;
}

export async function optimizeCoverBlobToDataUrl(blob: Blob): Promise<string | undefined> {
  try {
    const cacheKey = await getBlobFingerprint(blob);
    const cached = coverResizeCache.get(cacheKey);
    if (cached) return cached;

    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('invalid-cover-image'));
        el.src = objectUrl;
      });

      const maxDim = 1400;
      const natMax = Math.max(img.naturalWidth || 0, img.naturalHeight || 0);
      const isDirectMime =
        blob.type === 'image/jpeg' || blob.type === 'image/png' || blob.type === 'image/webp';

      // Preserve untouched original cover bytes at maximum quality whenever <= 1400px and <= 1.4MB
      if (isDirectMime && natMax > 0 && natMax <= maxDim && blob.size <= 1_400_000) {
        const directUrl = await new Promise<string | undefined>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
          reader.onerror = () => resolve(undefined);
          reader.readAsDataURL(blob);
        });
        if (directUrl) {
          if (coverResizeCache.size > 120) {
            const firstKey = coverResizeCache.keys().next().value;
            if (firstKey) coverResizeCache.delete(firstKey);
          }
          coverResizeCache.set(cacheKey, directUrl);
          return directUrl;
        }
      }

      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || maxDim) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || maxDim) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
        if (coverResizeCache.size > 120) {
          const firstKey = coverResizeCache.keys().next().value;
          if (firstKey) coverResizeCache.delete(firstKey);
        }
        coverResizeCache.set(cacheKey, dataUrl);
        return dataUrl;
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fallback to raw DataURL if canvas decode fails
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const cleanup = (sec: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(sec) && sec > 0 ? Math.round(sec) : 180);
    };
    const timer = window.setTimeout(() => cleanup(180), 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => cleanup(audio.duration);
    audio.onerror = () => cleanup(180);
    audio.src = url;
  });
}

/** Name of a file without tags: "03 - Artist_-_Song (320)" -> artist "Artist", title "Song" */
export function splitArtistFromName(raw: string): { artist?: string; title: string } {
  const clean = raw
    .replace(/_/g, ' ')
    .replace(/\s*[([](?:\d{2,3}\s*(?:kbps)?|official[^)\]]*|lyrics?[^)\]]*|audio|video|hd|hq)[)\]]\s*/gi, ' ')
    .replace(/^\s*(?:cd\s*\d+\s*)?(?:track\s*)?\d{1,3}\s*[-.)]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const [first, ...rest] = clean.split(/\s+[-–—]\s+/);
  const artist = first.trim();
  const title = rest.join(' - ').trim();
  // "1975 - Song": a lone number is more likely a track number or a year
  if (artist && title && !/^\d+$/.test(artist)) return { artist, title };
  return { title: clean || raw.trim() };
}

function parseFilenameAndPathFallback(file: File): {
  artist: string;
  album?: string;
  title: string;
  year?: number;
  trackNumber?: number;
} {
  const withoutExt = file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
  const trackNumMatch = withoutExt.match(/^0?(\d{1,3})\s*[-.)]\s*/);
  const trackNumber = trackNumMatch ? Number(trackNumMatch[1]) : undefined;
  const cleaned = withoutExt.replace(/^\d{1,3}\s*[-.)]\s*/, '').trim();

  // Check folder structure when user imports a directory (e.g. Artist/Album (2014)/01 - Song.mp3)
  const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
  const pathParts = relPath.split('/').filter(Boolean);
  const folderAlbum = pathParts.length >= 2 ? pathParts[pathParts.length - 2] : undefined;
  const folderArtist = pathParts.length >= 3 ? pathParts[pathParts.length - 3] : undefined;

  const yearMatch =
    withoutExt.match(/\b(19[5-9]\d|20[0-3]\d)\b/) ??
    folderAlbum?.match(/\b(19[5-9]\d|20[0-3]\d)\b/);
  const parsedYear = yearMatch ? Number(yearMatch[1]) : undefined;

  if (cleaned.includes(' - ')) {
    const [rawArtist, ...rest] = cleaned.split(' - ');
    return {
      artist: rawArtist.trim() || folderArtist || 'Artista desconhecido',
      album: folderAlbum,
      title: rest.join(' - ').trim() || cleaned,
      year: parsedYear,
      trackNumber: trackNumber && trackNumber > 0 && trackNumber < 999 ? trackNumber : undefined,
    };
  }

  return {
    artist: folderArtist || 'Artista desconhecido',
    album: folderAlbum,
    title: cleaned || 'Faixa sem título',
    year: parsedYear,
    trackNumber: trackNumber && trackNumber > 0 && trackNumber < 999 ? trackNumber : undefined,
  };
}

export async function parseAudioFile(
  file: File,
  sidecarLrcText?: string
): Promise<ParsedAudioMetadata> {
  const ext = (file.name.split('.').pop() || 'mp3').toLowerCase();
  const magicBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const magic4 = readAscii(magicBytes, 0, 4);
  const magicFtyp = readAscii(magicBytes, 4, 4);

  const tagsPromise = (async (): Promise<RawParsedTags> => {
    try {
      if (magic4 === 'fLaC' || ext === 'flac') return await parseFlac(file);
      if (magic4 === 'RIFF' || ext === 'wav') return await parseWav(file);
      if (magicFtyp === 'ftyp' || ext === 'm4a' || ext === 'mp4' || ext === 'aac') {
        return await parseMp4(file);
      }
      if (magic4 === 'OggS' || ext === 'ogg' || ext === 'opus') return await parseOgg(file);
      return await parseId3(file);
    } catch {
      return {};
    }
  })();

  const [tags, durationSec] = await Promise.all([tagsPromise, readAudioDuration(file)]);
  const fallback = parseFilenameAndPathFallback(file);

  const coverDataUrl = tags.coverBlob
    ? await optimizeCoverBlobToDataUrl(tags.coverBlob)
    : undefined;

  // Priority for lyrics: sidecar .lrc -> ID3 SYLT -> embedded USLT/LYRICS/©lyr
  let lyrics: LyricLine[] = [];
  if (sidecarLrcText && sidecarLrcText.trim()) {
    lyrics = parseLyricsTextToLines(sidecarLrcText, durationSec);
  } else if (tags.syncedLyrics && tags.syncedLyrics.length > 0) {
    lyrics = tags.syncedLyrics;
  } else if (tags.rawLyricsText) {
    lyrics = parseLyricsTextToLines(tags.rawLyricsText, durationSec);
  }

  const formatLabel = ['mp3', 'flac', 'wav', 'm4a', 'ogg', 'aac', 'opus'].includes(ext)
    ? ext
    : 'mp3';
  const estKbps = Math.max(
    64,
    Math.min(9600, Math.round((file.size * 8) / Math.max(1, durationSec) / 1000))
  );
  const sampleRateHz =
    tags.sampleRateHz ?? (formatLabel === 'flac' || formatLabel === 'wav' ? 48000 : 44100);
  const bitDepth =
    tags.bitDepth ?? (formatLabel === 'flac' || formatLabel === 'wav' ? 16 : 16);
  const channels = tags.channels ?? 2;
  const srFormatted = `${(sampleRateHz / 1000).toFixed(1)}kHz`;
  const isHiResSpec = bitDepth >= 24 || sampleRateHz > 48000;
  const qualityLine = isHiResSpec
    ? `${bitDepth}-bit | ${srFormatted} | ${estKbps}kbps | ${formatLabel.toUpperCase()}`
    : `${srFormatted} | ${estKbps}kbps | ${formatLabel.toUpperCase()}`;

  const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
  const relSegments = relPath.split('/').filter(Boolean);
  const folderName =
    relSegments.length >= 2 ? relSegments[relSegments.length - 2] : undefined;

  const resolvedYear = tags.year ?? fallback.year ?? 0;
  const hasExplicitYear = resolvedYear >= 1900 && resolvedYear <= 2035;
  const hasExplicitGenre = Boolean(tags.genre && tags.genre.trim().length > 0);

  return {
    title: tags.title || fallback.title,
    artist: tags.artist || tags.albumArtist || fallback.artist,
    album: tags.album || fallback.album || 'Single / Biblioteca Local',
    genre: tags.genre || 'Alternativo',
    year: resolvedYear,
    trackNumber: tags.trackNumber ?? fallback.trackNumber,
    bpm: tags.bpm,
    hasExplicitYear,
    hasExplicitGenre,
    durationSec,
    formatLabel,
    qualityLine,
    sampleRateHz,
    bitDepth,
    channels,
    bitrateKbps: estKbps,
    coverDataUrl,
    folderName,
    lyrics,
  };
}

/* ============================================================================
 * MULTI-ARTIST SPLITTING & COLLABORATION DETECTION
 * ============================================================================ */

const PRESERVED_ARTIST_ENTITIES: string[] = [
  'Tyler, The Creator',
  'Earth, Wind & Fire',
  'Crosby, Stills, Nash & Young',
  'Crosby, Stills & Nash',
  'Emerson, Lake & Palmer',
  'Peter, Paul & Mary',
  'Simon & Garfunkel',
  'AC/DC',
  'Florence + The Machine',
  'Florence & The Machine',
  'Mumford & Sons',
  'Hall & Oates',
  'Daryl Hall & John Oates',
  'Kool & The Gang',
  'Sly & The Family Stone',
  'Bob Marley & The Wailers',
  'Tom Petty & The Heartbreakers',
  'Nick Cave & The Bad Seeds',
  'Prince & The Revolution',
  'Huey Lewis & The News',
  'Siouxsie & The Banshees',
  'Echo & The Bunnymen',
  'Marina & The Diamonds',
  'Gladys Knight & The Pips',
  'The Mamas & The Papas',
  'Brooks & Dunn',
  'Dan + Shay',
  'Above & Beyond',
  'Chase & Status',
  'Belle & Sebastian',
  'Tegan & Sara',
  'Ike & Tina Turner',
  'Sonny & Cher',
  'Captain & Tennille',
  'Ashford & Simpson',
  'Chitãozinho & Xororó',
  'Zezé Di Camargo & Luciano',
  'Jorge & Mateus',
  'Henrique & Juliano',
  'Bruno & Marrone',
  'Matheus & Kauan',
  'Sandy & Junior',
  'Maiara & Maraisa',
  'Simone & Simaria',
  'Zé Neto & Cristiano',
  'Victor & Leo',
  'Israel & Rodolffo',
  'Fernando & Sorocaba',
  'Marcos & Belutti',
  'João Bosco & Vinícius',
  'Guilherme & Benuto',
  'Hugo & Guilherme',
  'Diego & Victor Hugo',
  'Rionegro & Solimões',
  'Milionário & José Rico',
  'Leandro & Leonardo',
  'Tonico & Tinoco',
  'César Menotti & Fabiano',
  'Edson & Hudson',
  'Gian & Giovani',
  'Gino & Geno',
  'Claudinho & Buchecha',
  'Pepê & Neném',
  'Anavitória',
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Single precompiled regex for all preserved bands/duos (built ONCE at module load, never per-call)
const PRESERVED_ARTIST_REGEX = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${PRESERVED_ARTIST_ENTITIES.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`,
  'giu'
);

const BAND_WITH_ARTICLE_REGEX =
  /([\p{L}\p{N}][\p{L}\p{N}.'\-\s]{1,30}?)\s+[&+]\s+((?:The|Os|As|Les|Los|Las)\s+[\p{L}\p{N}][\p{L}\p{N}.'\-\s]{1,30})/giu;

const ARTIST_MAY_HAVE_COLLAB_REGEX =
  /[,;/&+×]|\s(?:feat\.?|ft\.?|featuring|part\.?|participa[çc][ãa]o|with|com|vs\.?|versus|x)\s|[([].*(?:feat|ft|part|com)/iu;

const TITLE_MAY_HAVE_FEAT_REGEX = /(?:feat\.?|ft\.?|featuring|part\.?|participa[çc][ãa]o)\s+/iu;

const artistSplitCache = new Map<string, string[]>();
const trackArtistsCache = new Map<string, string[]>();

function normalizeArtistDedupKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Splits a raw artist credit string into individual artists while preserving
 * well-known bands/duos containing "&", "+", ",", or "/" (e.g. "Tyler, The Creator",
 * "Jorge & Mateus", "Bob Marley & The Wailers", "AC/DC").
 * Heavily optimized with O(1) fast-path + precompiled regex + memoization cache.
 */
export function splitArtistNames(rawArtist: string): string[] {
  const input = (rawArtist || '').replace(/\s+/g, ' ').trim();
  if (!input) return ['Artista desconhecido'];

  const cached = artistSplitCache.get(input);
  if (cached) return cached;

  // Fast-path: ~85% of solo artists contain no collaboration delimiter at all
  if (!ARTIST_MAY_HAVE_COLLAB_REGEX.test(input)) {
    const single = [input];
    if (artistSplitCache.size > 2000) artistSplitCache.clear();
    artistSplitCache.set(input, single);
    return single;
  }

  // Step 1: Temporarily mask known multi-word bands/duos with ONE precompiled regex pass
  const placeholders = new Map<string, string>();
  let working = input.replace(PRESERVED_ARTIST_REGEX, (match) => {
    const token = `__SB_${placeholders.size}__`;
    placeholders.set(token, match.trim());
    return token;
  });

  // Also protect generic band patterns like "X & The Y" / "X + The Y" / "X & Os Y"
  working = working.replace(BAND_WITH_ARTICLE_REGEX, (match) => {
    const token = `__SBT_${placeholders.size}__`;
    placeholders.set(token, match.trim());
    return token;
  });

  // Step 2: Unwrap parenthesized/bracketed feature clauses like "(feat. SZA)" -> "; SZA"
  working = working.replace(
    /[([](?:\s*)(?:feat\.?|ft\.?|featuring|part\.?|participa[çc][ãa]o|with|com)\s+([^\])]+)[)\]]/giu,
    '; $1'
  );

  // Step 3: Split on explicit collaboration keywords & separators
  const rawParts = working
    .split(
      /\s+(?:feat\.?|ft\.?|featuring|part\.?|participa[çc][ãa]o|with|vs\.?|versus)\s+|[,;]+|\s*\/\s*|\s*&\s*|\s+\+\s+|\s+[x×]\s+/iu
    )
    .map((part) => {
      let restored = part.trim();
      if (placeholders.size > 0) {
        placeholders.forEach((orig, token) => {
          if (restored.includes(token)) {
            restored = restored.replaceAll(token, orig);
          }
        });
      }
      return restored
        .replace(/^[(\[\-–—\s]+/, '')
        .replace(/[)\]\-–—\s]+$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    })
    .filter((part) => part.length > 0 && part !== '&' && part !== '+' && part !== '/');

  // Step 4: Deduplicate case-insensitively while preserving order
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const name of rawParts) {
    const key = normalizeArtistDedupKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(name);
  }

  const result = unique.length > 0 ? unique : [input];
  if (artistSplitCache.size > 2000) artistSplitCache.clear();
  artistSplitCache.set(input, result);
  return result;
}

/**
 * Extracts all artists participating on a track from BOTH `track.artist`
 * AND any featured credits embedded inside `track.title` (e.g. "Song (feat. Artist B)").
 */
export function extractTrackArtists(rawArtist: string, trackTitle?: string): string[] {
  if (!trackTitle || !TITLE_MAY_HAVE_FEAT_REGEX.test(trackTitle)) {
    return splitArtistNames(rawArtist);
  }

  const cacheKey = `${rawArtist}|||${trackTitle}`;
  const cached = trackArtistsCache.get(cacheKey);
  if (cached) return cached;

  const base = splitArtistNames(rawArtist);
  const extraMatches: string[] = [];
  const featRegex =
    /(?:[([](?:\s*)|\s+)(?:feat\.?|ft\.?|featuring|part\.?|participa[çc][ãa]o)\s+([^)\]\n]+)(?:[)\]]|$)/giu;
  let m: RegExpExecArray | null;
  while ((m = featRegex.exec(trackTitle)) !== null) {
    const captured = m[1]?.trim();
    if (captured) extraMatches.push(captured);
  }

  if (extraMatches.length === 0) {
    if (trackArtistsCache.size > 2000) trackArtistsCache.clear();
    trackArtistsCache.set(cacheKey, base);
    return base;
  }

  const seen = new Set(base.map(normalizeArtistDedupKey));
  const combined = [...base];
  for (const chunk of extraMatches) {
    for (const guest of splitArtistNames(chunk)) {
      const key = normalizeArtistDedupKey(guest);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      combined.push(guest);
    }
  }
  if (trackArtistsCache.size > 2000) trackArtistsCache.clear();
  trackArtistsCache.set(cacheKey, combined);
  return combined;
}

/**
 * Checks whether a track belongs to (or features) a given artistId.
 */
export function trackBelongsToArtist(
  track: { artist: string; artistId?: string; title?: string },
  artistId: string
): boolean {
  if (track.artistId && track.artistId === artistId) return true;
  const names = extractTrackArtists(track.artist, track.title);
  return names.some((name) => slugifyId('art', name) === artistId);
}

