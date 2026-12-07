/**
 * Last.fm Scrobbler & Offline Queue Engine for Sounder Music
 * - Implements RFC 1321 MD5 in pure TypeScript for Last.fm api_sig signing
 * - Supports auth.getMobileSession, track.updateNowPlaying, and batched track.scrobble
 * - Persists offline scrobbles in localStorage with exact original Unix timestamps
 * - Automatically syncs when internet connectivity returns
 */

const LASTFM_ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';
const CONFIG_STORAGE_KEY = 'sounder_lastfm_config_v1';
const QUEUE_STORAGE_KEY = 'sounder_lastfm_queue_v1';
const MAX_QUEUE_SIZE = 2000;

export interface LastFmConfig {
  enabled: boolean;
  nowPlayingEnabled: boolean;
  username: string;
  sessionKey: string;
  apiKey: string;
  apiSecret: string;
  totalScrobbled: number;
  lastSyncIso?: string;
  lastError?: string;
}

export interface QueuedLastFmScrobble {
  id: string;
  artist: string;
  track: string;
  album?: string;
  durationSec?: number;
  timestamp: number; // Unix epoch seconds when playback started
  attempts: number;
}

const DEFAULT_CONFIG: LastFmConfig = {
  enabled: true,
  nowPlayingEnabled: true,
  username: '',
  sessionKey: '',
  apiKey: '',
  apiSecret: '',
  totalScrobbled: 0,
};

type StateListener = () => void;
const listeners = new Set<StateListener>();
let syncInFlight: Promise<{ synced: number; remaining: number; error?: string }> | null = null;
let autoSyncInitialized = false;

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeLastFmState(cb: StateListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// ---------------------------------------------------------------------------
// Pure-TS RFC 1321 MD5 (UTF-8 safe) for Last.fm api_sig
// ---------------------------------------------------------------------------
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
);

function leftRotate(x: number, c: number): number {
  return ((x << c) | (x >>> (32 - c))) >>> 0;
}

export function md5(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >>> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + leftRotate(F, MD5_S[i])) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);

  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function signLastFmParams(params: Record<string, string>, apiSecret: string): string {
  const keys = Object.keys(params)
    .filter((k) => k !== 'format' && k !== 'callback')
    .sort();
  let base = '';
  for (const k of keys) {
    base += `${k}${params[k]}`;
  }
  base += apiSecret;
  return md5(base);
}

async function postLastFm(
  params: Record<string, string>,
  apiSecret: string
): Promise<Record<string, unknown>> {
  const signed: Record<string, string> = {
    ...params,
    api_sig: signLastFmParams(params, apiSecret),
    format: 'json',
  };
  const body = new URLSearchParams(signed);
  const res = await fetch(LASTFM_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: body.toString(),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || data.error) {
    const msg =
      typeof data.message === 'string'
        ? data.message
        : `Last.fm HTTP ${res.status}`;
    const err = new Error(msg) as Error & { code?: number };
    err.code = typeof data.error === 'number' ? data.error : res.status;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------
export function loadLastFmConfig(): LastFmConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LastFmConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveLastFmConfig(patch: Partial<LastFmConfig>): LastFmConfig {
  const next: LastFmConfig = {
    ...loadLastFmConfig(),
    ...patch,
  };
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  notifyListeners();
  return next;
}

export function disconnectLastFm(): LastFmConfig {
  const next = saveLastFmConfig({
    sessionKey: '',
    username: '',
    lastError: undefined,
  });
  return next;
}

export function isLastFmConnected(cfg = loadLastFmConfig()): boolean {
  return Boolean(cfg.sessionKey && cfg.apiKey && cfg.apiSecret);
}

export function loadLastFmQueue(): QueuedLastFmScrobble[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedLastFmScrobble[]) : [];
  } catch {
    return [];
  }
}

function saveLastFmQueue(queue: QueuedLastFmScrobble[]): void {
  try {
    const trimmed =
      queue.length > MAX_QUEUE_SIZE ? queue.slice(queue.length - MAX_QUEUE_SIZE) : queue;
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
  notifyListeners();
}

// ---------------------------------------------------------------------------
// Auth, Now Playing & Scrobble Queue
// ---------------------------------------------------------------------------
export async function authenticateLastFmMobileSession(opts: {
  apiKey: string;
  apiSecret: string;
  username: string;
  password: string;
}): Promise<{ ok: boolean; username?: string; error?: string }> {
  const apiKey = opts.apiKey.trim();
  const apiSecret = opts.apiSecret.trim();
  const username = opts.username.trim();
  const password = opts.password;

  if (!apiKey || !apiSecret || !username || !password) {
    return { ok: false, error: 'Preencha API Key, API Secret, usuário e senha.' };
  }

  try {
    const data = await postLastFm(
      {
        method: 'auth.getMobileSession',
        api_key: apiKey,
        username,
        password,
      },
      apiSecret
    );
    const session = data.session as { name?: string; key?: string } | undefined;
    if (!session?.key) {
      return { ok: false, error: 'Sessão inválida retornada pelo Last.fm.' };
    }
    const resolvedName = session.name || username;
    saveLastFmConfig({
      apiKey,
      apiSecret,
      username: resolvedName,
      sessionKey: session.key,
      enabled: true,
      lastError: undefined,
    });
    // Flush any queued offline scrobbles right after connecting
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void syncLastFmQueue();
    }
    return { ok: true, username: resolvedName };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao autenticar no Last.fm';
    saveLastFmConfig({ lastError: msg });
    return { ok: false, error: msg };
  }
}

export async function updateLastFmNowPlaying(opts: {
  artist: string;
  track: string;
  album?: string;
  durationSec?: number;
}): Promise<void> {
  const cfg = loadLastFmConfig();
  if (!cfg.enabled || !cfg.nowPlayingEnabled || !isLastFmConnected(cfg)) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const artist = opts.artist.trim();
  const track = opts.track.trim();
  if (!artist || !track) return;

  const params: Record<string, string> = {
    method: 'track.updateNowPlaying',
    api_key: cfg.apiKey,
    sk: cfg.sessionKey,
    artist,
    track,
  };
  if (opts.album?.trim()) params.album = opts.album.trim();
  if (opts.durationSec && opts.durationSec > 0) {
    params.duration = String(Math.round(opts.durationSec));
  }

  try {
    await postLastFm(params, cfg.apiSecret);
  } catch {
    // Now Playing is ephemeral; ignore transient offline errors silently
  }
}

export function shouldScrobbleTrack(durationSec: number, listenedSec: number): boolean {
  if (durationSec > 0 && durationSec < 30) return false;
  if (listenedSec < 30) return false;
  if (listenedSec >= 240) return true;
  if (durationSec > 0 && listenedSec >= durationSec * 0.5) return true;
  return false;
}

export function enqueueLastFmScrobble(opts: {
  artist: string;
  track: string;
  album?: string;
  durationSec?: number;
  startedAtUnixSec?: number;
}): void {
  const cfg = loadLastFmConfig();
  if (!cfg.enabled || !isLastFmConnected(cfg)) return;

  const artist = opts.artist.trim();
  const track = opts.track.trim();
  if (!artist || !track) return;

  const timestamp =
    opts.startedAtUnixSec && opts.startedAtUnixSec > 0
      ? Math.floor(opts.startedAtUnixSec)
      : Math.floor(Date.now() / 1000);

  const item: QueuedLastFmScrobble = {
    id: `lfm-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    artist,
    track,
    album: opts.album?.trim() || undefined,
    durationSec:
      opts.durationSec && opts.durationSec > 0 ? Math.round(opts.durationSec) : undefined,
    timestamp,
    attempts: 0,
  };

  const queue = loadLastFmQueue();
  // Deduplicate if same track & timestamp within 15s
  const dup = queue.some(
    (q) =>
      q.artist.toLowerCase() === artist.toLowerCase() &&
      q.track.toLowerCase() === track.toLowerCase() &&
      Math.abs(q.timestamp - timestamp) <= 15
  );
  if (dup) return;

  queue.push(item);
  saveLastFmQueue(queue);

  if (typeof navigator === 'undefined' || navigator.onLine) {
    void syncLastFmQueue();
  }
}

export async function syncLastFmQueue(): Promise<{
  synced: number;
  remaining: number;
  error?: string;
}> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const cfg = loadLastFmConfig();
    const initialQueue = loadLastFmQueue();
    if (!cfg.enabled || !isLastFmConnected(cfg) || initialQueue.length === 0) {
      return { synced: 0, remaining: initialQueue.length };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { synced: 0, remaining: initialQueue.length };
    }

    // Sort chronologically (oldest first) as required by Last.fm batch scrobble
    let queue = [...initialQueue].sort((a, b) => a.timestamp - b.timestamp);
    let totalSynced = 0;

    while (queue.length > 0) {
      const batch = queue.slice(0, 50);
      const params: Record<string, string> = {
        method: 'track.scrobble',
        api_key: cfg.apiKey,
        sk: cfg.sessionKey,
      };

      batch.forEach((item, idx) => {
        params[`artist[${idx}]`] = item.artist;
        params[`track[${idx}]`] = item.track;
        params[`timestamp[${idx}]`] = String(item.timestamp);
        if (item.album) params[`album[${idx}]`] = item.album;
        if (item.durationSec && item.durationSec > 0) {
          params[`duration[${idx}]`] = String(item.durationSec);
        }
      });

      try {
        await postLastFm(params, cfg.apiSecret);
        queue = queue.slice(batch.length);
        totalSynced += batch.length;
        saveLastFmQueue(queue);
        saveLastFmConfig({
          totalScrobbled: loadLastFmConfig().totalScrobbled + batch.length,
          lastSyncIso: new Date().toISOString(),
          lastError: undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao sincronizar com Last.fm';
        const code = (err as { code?: number })?.code;
        // Error code 9 = Invalid session key -> stop retrying with invalid session
        if (code === 9 || code === 4 || code === 10) {
          saveLastFmConfig({ lastError: msg });
          return { synced: totalSynced, remaining: queue.length, error: msg };
        }
        // Increment attempts on batch items and keep them in offline queue
        const updatedBatch = batch.map((b) => ({ ...b, attempts: b.attempts + 1 }));
        queue = [...updatedBatch, ...queue.slice(batch.length)];
        saveLastFmQueue(queue);
        saveLastFmConfig({ lastError: msg });
        return { synced: totalSynced, remaining: queue.length, error: msg };
      }
    }

    return { synced: totalSynced, remaining: 0 };
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

export function initLastFmAutoSync(): () => void {
  if (autoSyncInitialized || typeof window === 'undefined') {
    return () => undefined;
  }
  autoSyncInitialized = true;

  const trySync = () => {
    if (!navigator.onLine) return;
    if (loadLastFmQueue().length === 0) return;
    void syncLastFmQueue();
  };

  window.addEventListener('online', trySync);
  const onVis = () => {
    if (document.visibilityState === 'visible') trySync();
  };
  document.addEventListener('visibilitychange', onVis);

  // Initial sync on startup if online and queue has pending offline scrobbles
  window.setTimeout(trySync, 2500);

  return () => {
    window.removeEventListener('online', trySync);
    document.removeEventListener('visibilitychange', onVis);
    autoSyncInitialized = false;
  };
}
