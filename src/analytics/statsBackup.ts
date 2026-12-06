import { isNativeAndroidApp, saveTextFileNative } from '../audio/nativeBridge';
import type {
  AppSettings,
  CompatibilityRecord,
  DiaryEntry,
  ListeningEvent,
  Track,
  UserPlaylist,
} from '../types/music';

export interface BackupTrackStat {
  id: string;
  title: string;
  artist: string;
  album: string;
  plays: number;
  liked: boolean;
  lastPlayedIso?: string;
  releaseYear?: number;
  genre?: string;
}

export interface SounderStatsBackup {
  app: 'Sounder Music';
  schemaVersion: 1;
  exportedAtIso: string;
  summary: {
    totalEvents: number;
    totalDiaryEntries: number;
    totalTracksWithStats: number;
    totalPlaylists: number;
  };
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
  compatibilityList: CompatibilityRecord[];
  trackStats: BackupTrackStat[];
  playlists: UserPlaylist[];
  settings?: Partial<
    Pick<AppSettings, 'playCountThresholdPct' | 'autoUpdate' | 'fadeSeconds' | 'replayGain' | 'theme'>
  >;
}

export interface StatsBackupPreview {
  exportedAtIso: string;
  totalEvents: number;
  totalDiaryEntries: number;
  totalTracksWithStats: number;
  totalPlaylists: number;
}

export type StatsBackupValidationResult =
  | { ok: true; backup: SounderStatsBackup; preview: StatsBackupPreview }
  | { ok: false; error: string };

const ALLOWED_MOODS = new Set<DiaryEntry['mood']>([
  'Nostálgico',
  'Calmo',
  'Energético',
  'Melancólico',
]);

export function normalizeTrackMatchKey(title: string, artist: string): string {
  const clean = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${clean(artist)}::${clean(title)}`;
}

export function createStatsBackupPayload(input: {
  tracks: Track[];
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
  compatibilityList: CompatibilityRecord[];
  playlists: UserPlaylist[];
  settings: AppSettings;
}): SounderStatsBackup {
  const trackStats: BackupTrackStat[] = input.tracks
    .filter((t) => t.plays > 0 || t.liked || Boolean(t.lastPlayedIso))
    .map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album,
      plays: Math.max(0, Math.round(t.plays)),
      liked: Boolean(t.liked),
      lastPlayedIso: t.lastPlayedIso,
      releaseYear: t.releaseYear >= 1900 ? t.releaseYear : undefined,
      genre: t.genre,
    }));

  return {
    app: 'Sounder Music',
    schemaVersion: 1,
    exportedAtIso: new Date().toISOString(),
    summary: {
      totalEvents: input.events.length,
      totalDiaryEntries: input.diaryEntries.length,
      totalTracksWithStats: trackStats.length,
      totalPlaylists: input.playlists.length,
    },
    events: input.events,
    diaryEntries: input.diaryEntries,
    compatibilityList: input.compatibilityList,
    trackStats,
    playlists: input.playlists,
    settings: {
      playCountThresholdPct: input.settings.playCountThresholdPct ?? 90,
      autoUpdate: input.settings.autoUpdate,
      fadeSeconds: input.settings.fadeSeconds,
      replayGain: input.settings.replayGain,
      theme: input.settings.theme,
    },
  };
}

export interface StatsBackupExportResult {
  saved: boolean;
  cancelled?: boolean;
  filename: string;
}

export async function triggerStatsBackupDownload(
  payload: SounderStatsBackup
): Promise<StatsBackupExportResult> {
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `sounder-stats-backup-${datePart}.json`;
  const json = JSON.stringify(payload, null, 2);

  // On Android APK (Capacitor WebView), <a download="blob:..."> is ignored by WebView.
  // Use native Android ACTION_CREATE_DOCUMENT SAF saver so the JSON file is written directly to storage.
  if (isNativeAndroidApp()) {
    const nativeRes = await saveTextFileNative(filename, json, 'application/json');
    if (nativeRes) {
      return {
        saved: nativeRes.saved,
        cancelled: nativeRes.cancelled,
        filename: nativeRes.filename || filename,
      };
    }
  }

  // Browser / PWA fallback
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { saved: true, filename };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length < 8) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

export function validateStatsBackupJson(rawText: string): StatsBackupValidationResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'O arquivo selecionado está vazio.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'Arquivo JSON inválido ou corrompido. Selecione um backup exportado pelo Sounder Music.',
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Estrutura de backup inválida: o arquivo deve conter um objeto JSON.' };
  }

  if (parsed.app !== 'Sounder Music') {
    return {
      ok: false,
      error: 'Este arquivo não foi reconhecido como um backup do Sounder Music.',
    };
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: `Versão de backup não suportada (${String(parsed.schemaVersion ?? 'desconhecida')}).`,
    };
  }

  if (!Array.isArray(parsed.events)) {
    return { ok: false, error: 'Campo obrigatório "events" ausente ou inválido no backup.' };
  }

  const sanitizedEvents: ListeningEvent[] = [];
  for (let i = 0; i < parsed.events.length; i++) {
    const item = parsed.events[i];
    if (!isRecord(item)) {
      return { ok: false, error: `Evento de reprodução #${i + 1} corrompido no backup.` };
    }
    if (
      typeof item.id !== 'string' ||
      typeof item.trackId !== 'string' ||
      typeof item.title !== 'string' ||
      typeof item.artist !== 'string' ||
      !isValidIsoDate(item.playedAtIso)
    ) {
      return {
        ok: false,
        error: `Evento de reprodução #${i + 1} possui campos obrigatórios inválidos.`,
      };
    }
    const dur = Number(item.durationSec);
    if (!Number.isFinite(dur) || dur < 0) {
      return { ok: false, error: `Duração inválida no evento #${i + 1}.` };
    }
    const listenedRaw = item.listenedSec !== undefined ? Number(item.listenedSec) : dur;
    const listened = Number.isFinite(listenedRaw) && listenedRaw >= 0 ? Math.round(listenedRaw) : Math.round(dur);
    const yr = Number(item.year ?? 0);
    sanitizedEvents.push({
      id: item.id,
      trackId: item.trackId,
      title: item.title,
      artist: item.artist,
      album: typeof item.album === 'string' ? item.album : 'Single',
      genre: typeof item.genre === 'string' && item.genre.trim() ? item.genre : 'Alternativo',
      year: Number.isFinite(yr) && yr >= 1900 && yr <= 2035 ? Math.round(yr) : 0,
      playedAtIso: item.playedAtIso,
      durationSec: Math.round(dur),
      listenedSec: listened,
    });
  }

  if (parsed.diaryEntries !== undefined && !Array.isArray(parsed.diaryEntries)) {
    return { ok: false, error: 'Campo "diaryEntries" inválido no arquivo de backup.' };
  }
  const sanitizedDiary: DiaryEntry[] = [];
  for (const item of Array.isArray(parsed.diaryEntries) ? parsed.diaryEntries : []) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.note !== 'string') {
      return { ok: false, error: 'Uma ou mais notas do Diário Musical estão corrompidas.' };
    }
    const rawMood = item.mood as DiaryEntry['mood'];
    sanitizedDiary.push({
      id: item.id,
      trackId: typeof item.trackId === 'string' ? item.trackId : '',
      trackTitle: typeof item.trackTitle === 'string' ? item.trackTitle : 'Nota',
      timestampLabel: typeof item.timestampLabel === 'string' ? item.timestampLabel : '0:00',
      createdAtLabel: typeof item.createdAtLabel === 'string' ? item.createdAtLabel : 'Restaurado',
      mood: ALLOWED_MOODS.has(rawMood) ? rawMood : 'Nostálgico',
      note: item.note,
      privateOnly: item.privateOnly !== false,
    });
  }

  if (parsed.trackStats !== undefined && !Array.isArray(parsed.trackStats)) {
    return { ok: false, error: 'Campo "trackStats" inválido no arquivo de backup.' };
  }
  const sanitizedTrackStats: BackupTrackStat[] = [];
  for (const item of Array.isArray(parsed.trackStats) ? parsed.trackStats : []) {
    if (!isRecord(item) || typeof item.title !== 'string' || typeof item.artist !== 'string') {
      return { ok: false, error: 'Dados de contagem de faixas ("trackStats") corrompidos.' };
    }
    const plays = Number(item.plays ?? 0);
    if (!Number.isFinite(plays) || plays < 0) {
      return { ok: false, error: 'Contagem de reproduções inválida em "trackStats".' };
    }
    const yr = item.releaseYear !== undefined ? Number(item.releaseYear) : undefined;
    sanitizedTrackStats.push({
      id: typeof item.id === 'string' ? item.id : '',
      title: item.title,
      artist: item.artist,
      album: typeof item.album === 'string' ? item.album : '',
      plays: Math.round(plays),
      liked: Boolean(item.liked),
      lastPlayedIso: isValidIsoDate(item.lastPlayedIso) ? item.lastPlayedIso : undefined,
      releaseYear: yr !== undefined && Number.isFinite(yr) && yr >= 1900 && yr <= 2035 ? Math.round(yr) : undefined,
      genre: typeof item.genre === 'string' ? item.genre : undefined,
    });
  }

  if (parsed.compatibilityList !== undefined && !Array.isArray(parsed.compatibilityList)) {
    return { ok: false, error: 'Campo "compatibilityList" inválido no arquivo de backup.' };
  }
  const sanitizedCompat: CompatibilityRecord[] = [];
  for (const item of Array.isArray(parsed.compatibilityList) ? parsed.compatibilityList : []) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.peerName !== 'string' ||
      typeof item.scorePct !== 'number'
    ) {
      continue;
    }
    const rawCats = Array.isArray(item.categories) ? item.categories : [];
    const categories: CompatibilityRecord['categories'] = [];
    for (const c of rawCats) {
      if (isRecord(c) && typeof c.label === 'string' && typeof c.pct === 'number') {
        categories.push({
          label: c.label,
          pct: Math.min(100, Math.max(0, Math.round(c.pct))),
          color: typeof c.color === 'string' ? c.color : '#7C6CF6',
        });
      }
    }
    sanitizedCompat.push({
      id: item.id,
      userInitial: typeof item.userInitial === 'string' && item.userInitial ? item.userInitial : 'V',
      peerInitial:
        typeof item.peerInitial === 'string' && item.peerInitial
          ? item.peerInitial
          : item.peerName.charAt(0).toUpperCase(),
      label: typeof item.label === 'string' ? item.label : `Você & ${item.peerName}`,
      peerName: item.peerName,
      methodLabel: typeof item.methodLabel === 'string' ? item.methodLabel : 'Backup',
      scorePct: Math.min(100, Math.max(0, Math.round(item.scorePct))),
      verdict: typeof item.verdict === 'string' ? item.verdict : 'Sintonia restaurada',
      categories,
      sharedTags: Array.isArray(item.sharedTags)
        ? item.sharedTags.filter((x): x is string => typeof x === 'string')
        : [],
      insights: Array.isArray(item.insights)
        ? item.insights.filter((x): x is string => typeof x === 'string')
        : [],
    });
  }

  if (parsed.playlists !== undefined && !Array.isArray(parsed.playlists)) {
    return { ok: false, error: 'Campo "playlists" inválido no arquivo de backup.' };
  }
  const sanitizedPlaylists: UserPlaylist[] = [];
  for (const item of Array.isArray(parsed.playlists) ? parsed.playlists : []) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
      continue;
    }
    sanitizedPlaylists.push({
      id: item.id,
      name: item.name,
      description: typeof item.description === 'string' ? item.description : undefined,
      createdAtLabel:
        typeof item.createdAtLabel === 'string' && item.createdAtLabel
          ? item.createdAtLabel
          : 'Restaurada',
      trackIds: Array.isArray(item.trackIds)
        ? item.trackIds.filter((x): x is string => typeof x === 'string')
        : [],
    });
  }

  let sanitizedSettings: SounderStatsBackup['settings'];
  if (isRecord(parsed.settings)) {
    const rawPct = Number(parsed.settings.playCountThresholdPct);
    const rawFade = parsed.settings.fadeSeconds;
    const validFade: 0 | 2 | 4 | 6 | 8 | undefined =
      rawFade === 0 || rawFade === 2 || rawFade === 4 || rawFade === 6 || rawFade === 8
        ? rawFade
        : rawFade === 3
          ? 4
          : undefined;
    sanitizedSettings = {
      playCountThresholdPct:
        Number.isFinite(rawPct) && rawPct >= 30 && rawPct <= 100 ? Math.round(rawPct) : undefined,
      autoUpdate:
        typeof parsed.settings.autoUpdate === 'boolean' ? parsed.settings.autoUpdate : undefined,
      fadeSeconds: validFade,
      replayGain:
        typeof parsed.settings.replayGain === 'boolean' ? parsed.settings.replayGain : undefined,
      theme:
        parsed.settings.theme === 'dark' || parsed.settings.theme === 'light'
          ? parsed.settings.theme
          : undefined,
    };
  }

  const exportedAtIso = isValidIsoDate(parsed.exportedAtIso)
    ? parsed.exportedAtIso
    : new Date().toISOString();

  const backup: SounderStatsBackup = {
    app: 'Sounder Music',
    schemaVersion: 1,
    exportedAtIso,
    summary: {
      totalEvents: sanitizedEvents.length,
      totalDiaryEntries: sanitizedDiary.length,
      totalTracksWithStats: sanitizedTrackStats.length,
      totalPlaylists: sanitizedPlaylists.length,
    },
    events: sanitizedEvents.sort((a, b) => Date.parse(b.playedAtIso) - Date.parse(a.playedAtIso)),
    diaryEntries: sanitizedDiary,
    compatibilityList: sanitizedCompat,
    trackStats: sanitizedTrackStats,
    playlists: sanitizedPlaylists,
    settings: sanitizedSettings,
  };

  return {
    ok: true,
    backup,
    preview: {
      exportedAtIso,
      totalEvents: backup.events.length,
      totalDiaryEntries: backup.diaryEntries.length,
      totalTracksWithStats: backup.trackStats.length,
      totalPlaylists: backup.playlists.length,
    },
  };
}
