import type { LyricLine } from '../types/music';
import { normalizeLyricsKey } from './lyricsStore';

const TRANSLATION_STORAGE_KEY = 'sounder_lyrics_translations_v1';
const MAX_CACHED_TRANSLATIONS = 80;

interface CachedTranslationRecord {
  key: string;
  targetLang: 'pt' | 'en';
  lines: string[];
  updatedAtMs: number;
}

const memoryTranslationCache = new Map<string, string[]>();

function hashLyricsContent(lines: LyricLine[]): string {
  const joined = lines.map((l) => l.text).join('\n');
  let h = 2166136261;
  for (let i = 0; i < joined.length; i += 1) {
    h ^= joined.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${lines.length}-${(h >>> 0).toString(36)}`;
}

function buildTranslationCacheKey(
  artist: string,
  title: string,
  targetLang: 'pt' | 'en',
  lines: LyricLine[]
): string {
  return `${normalizeLyricsKey(artist, title)}::${targetLang}::${hashLyricsContent(lines)}`;
}

function readPersistedTranslations(): Record<string, CachedTranslationRecord> {
  try {
    const raw = window.localStorage.getItem(TRANSLATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedTranslationRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedTranslation(record: CachedTranslationRecord): void {
  memoryTranslationCache.set(record.key, record.lines);
  try {
    const all = readPersistedTranslations();
    all[record.key] = record;
    const keys = Object.keys(all);
    if (keys.length > MAX_CACHED_TRANSLATIONS) {
      keys.sort((a, b) => (all[a]?.updatedAtMs ?? 0) - (all[b]?.updatedAtMs ?? 0));
      const excess = keys.length - MAX_CACHED_TRANSLATIONS;
      for (let i = 0; i < excess; i += 1) {
        delete all[keys[i]];
      }
    }
    window.localStorage.setItem(TRANSLATION_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Keep memory cache even if storage quota is full
  }
}

export function getCachedLyricsTranslationSync(
  artist: string,
  title: string,
  targetLang: 'pt' | 'en',
  lines: LyricLine[]
): string[] | null {
  if (lines.length === 0) return null;
  const key = buildTranslationCacheKey(artist, title, targetLang, lines);
  const mem = memoryTranslationCache.get(key);
  if (mem && mem.length === lines.length) return mem;

  const all = readPersistedTranslations();
  const found = all[key];
  if (found && Array.isArray(found.lines) && found.lines.length === lines.length) {
    memoryTranslationCache.set(key, found.lines);
    return found.lines;
  }
  return null;
}

async function translateBatchViaGoogle(texts: string[], targetLang: 'pt' | 'en'): Promise<string[] | null> {
  const delimiter = '\n';
  const payload = texts.map((t) => t.replace(/\r?\n/g, ' ').trim() || ' ').join(delimiter);
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(payload)}`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const fullText = (data[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');
    const split = fullText.split('\n').map((s) => s.trim());
    if (split.length === texts.length) {
      return split;
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function translateSingleLineViaGoogle(text: string, targetLang: 'pt' | 'en'): Promise<string | null> {
  const clean = text.trim();
  if (!clean) return '';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(clean)}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const out = (data[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    return out || clean;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface LiveTranslateResult {
  ok: boolean;
  translatedLines: string[];
  reason?: 'offline' | 'error';
  fromCache?: boolean;
}

/**
 * Translates song lyrics line-by-line to the user's language (`pt` or `en`),
 * persisting results locally so the same track is never re-translated twice.
 */
export async function translateLyricsLive(
  artist: string,
  title: string,
  lines: LyricLine[],
  targetLang: 'pt' | 'en'
): Promise<LiveTranslateResult> {
  if (lines.length === 0) {
    return { ok: true, translatedLines: [], fromCache: true };
  }

  const cached = getCachedLyricsTranslationSync(artist, title, targetLang, lines);
  if (cached) {
    return { ok: true, translatedLines: cached, fromCache: true };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, translatedLines: [], reason: 'offline' };
  }

  const out: string[] = new Array(lines.length).fill('');
  const BATCH_SIZE = 14;

  for (let start = 0; start < lines.length; start += BATCH_SIZE) {
    const slice = lines.slice(start, start + BATCH_SIZE).map((l) => l.text);
    const batchRes = await translateBatchViaGoogle(slice, targetLang);
    if (batchRes) {
      for (let i = 0; i < batchRes.length; i += 1) {
        out[start + i] = batchRes[i];
      }
    } else {
      // Line-by-line fallback if delimiter alignment differed
      const settled = await Promise.all(
        slice.map((lineText) => translateSingleLineViaGoogle(lineText, targetLang))
      );
      if (settled.every((item) => item === null)) {
        return { ok: false, translatedLines: [], reason: 'error' };
      }
      for (let i = 0; i < settled.length; i += 1) {
        out[start + i] = settled[i] ?? slice[i];
      }
    }
  }

  const key = buildTranslationCacheKey(artist, title, targetLang, lines);
  writePersistedTranslation({
    key,
    targetLang,
    lines: out,
    updatedAtMs: Date.now(),
  });

  return { ok: true, translatedLines: out, fromCache: false };
}
