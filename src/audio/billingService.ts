import { Capacitor } from '@capacitor/core';
import { getNativeDeviceId, getNativeFirstInstallTime } from './nativeBridge';

/**
 * CONFIGURAÇÃO EARLY ACCESS (itch.io):
 * Edite estas constantes com o link real do seu projeto e seu número/e-mail de contato.
 */
export const ITCH_STORE_URL = 'https://goldenmy12.itch.io/sounder-music';
export const CONTACT_BASE_URL = 'https://wa.me/SEUNUMERO'; // Ex: https://wa.me/5511999999999 ou mailto:seu-email@exemplo.com

/**
 * Salt secreto compartilhado com `scripts/generate-key.mjs`.
 * Mantenha idêntico nos dois arquivos.
 */
export const FOUNDER_SECRET_SALT = 'SOUNDER-FOUNDER-2026-KEY-SALT';

export const ENTITLEMENT_ID = 'sounder_music_unlimited';
export const TRIAL_DURATION_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * DAY_MS;

const CACHE_FIRST_INSTALL_KEY = 'sounder_first_install_ms_v1';
const CACHE_MAX_SEEN_KEY = 'sounder_max_seen_ms_v1';
const CACHE_WEB_DEVICE_ID_KEY = 'sounder_web_device_id_v1';
const CACHE_FOUNDER_LICENSE_KEY = 'sounder_founder_license_v1';

export interface TrialStatus {
  isInTrial: boolean;
  daysRemaining: number;
  daysElapsed: number;
  firstInstallMs: number;
  trialEndsMs: number;
  clockTampered: boolean;
}

export interface BillingState {
  initialized: boolean;
  isNative: boolean;
  deviceId: string;
  isUnlimited: boolean;
  hasFullAccess: boolean;
  trial: TrialStatus;
  activatedKey: string | null;
}

export type PaywallOutcome = {
  purchasedOrRestored: boolean;
  usedFallback: boolean;
};

let initPromise: Promise<BillingState> | null = null;
const listeners = new Set<(state: BillingState) => void>();

function readCachedNumber(key: string): number | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedNumber(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(Math.floor(value)));
  } catch {
    // ignore storage errors
  }
}

function getOrCreateFallbackDeviceId(): string {
  try {
    const existing = localStorage.getItem(CACHE_WEB_DEVICE_ID_KEY);
    if (existing && /^SND-[0-9A-F]{4}-[0-9A-F]{4}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(4);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 4; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
    const formatted = `SND-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
    localStorage.setItem(CACHE_WEB_DEVICE_ID_KEY, formatted);
    return formatted;
  } catch {
    return 'SND-0000-0000';
  }
}

/** Pure-JS SHA-256 fallback when crypto.subtle is unavailable (e.g. non-HTTPS web dev) */
function sha256HexFallback(asciiInput: string): string {
  const bytes = new TextEncoder().encode(asciiInput);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('').toUpperCase();
}

export async function computeExpectedFounderKey(deviceId: string): Promise<string> {
  const payload = `${FOUNDER_SECRET_SALT}:${deviceId.trim().toUpperCase()}`;
  let hex = '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(payload);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    } catch {
      hex = sha256HexFallback(payload);
    }
  } else {
    hex = sha256HexFallback(payload);
  }
  return `PRO-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

function readStoredLicense(): { deviceId: string; key: string } | null {
  try {
    const raw = localStorage.getItem(CACHE_FOUNDER_LICENSE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { deviceId?: string; key?: string };
    if (typeof parsed?.deviceId === 'string' && typeof parsed?.key === 'string') {
      return {
        deviceId: parsed.deviceId.trim().toUpperCase(),
        key: parsed.key.trim().toUpperCase(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredLicense(deviceId: string, key: string): void {
  try {
    localStorage.setItem(
      CACHE_FOUNDER_LICENSE_KEY,
      JSON.stringify({
        deviceId: deviceId.trim().toUpperCase(),
        key: key.trim().toUpperCase(),
        activatedAt: Date.now(),
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function buildSendIdUrl(deviceId: string): string {
  const msg = `Olá! Acabei de adquirir a Licença Fundador do Sounder Music no itch.io. Meu ID do dispositivo é: ${deviceId}`;
  const encoded = encodeURIComponent(msg);
  if (CONTACT_BASE_URL.startsWith('mailto:')) {
    const sep = CONTACT_BASE_URL.includes('?') ? '&' : '?';
    return `${CONTACT_BASE_URL}${sep}subject=${encodeURIComponent(
      `Licença Fundador Sounder Music (${deviceId})`
    )}&body=${encoded}`;
  }
  const sep = CONTACT_BASE_URL.includes('?') ? '&' : '?';
  return `${CONTACT_BASE_URL}${sep}text=${encoded}`;
}

export async function resolveTrialStatus(): Promise<TrialStatus> {
  const realNow = Date.now();
  const prevMaxSeen = readCachedNumber(CACHE_MAX_SEEN_KEY) ?? realNow;
  const clockTampered = realNow + 60_000 < prevMaxSeen;
  const effectiveNow = Math.max(realNow, prevMaxSeen);
  writeCachedNumber(CACHE_MAX_SEEN_KEY, effectiveNow);

  let firstInstallMs = readCachedNumber(CACHE_FIRST_INSTALL_KEY);
  const nativeInstallMs = await getNativeFirstInstallTime();
  if (nativeInstallMs && nativeInstallMs > 0) {
    firstInstallMs = firstInstallMs ? Math.min(firstInstallMs, nativeInstallMs) : nativeInstallMs;
    writeCachedNumber(CACHE_FIRST_INSTALL_KEY, firstInstallMs);
  } else if (!firstInstallMs) {
    firstInstallMs = effectiveNow;
    writeCachedNumber(CACHE_FIRST_INSTALL_KEY, firstInstallMs);
  }

  const elapsedMs = Math.max(0, effectiveNow - firstInstallMs);
  const trialEndsMs = firstInstallMs + TRIAL_DURATION_MS;
  const remainingMs = Math.max(0, trialEndsMs - effectiveNow);
  const isInTrial = remainingMs > 0;
  const daysRemaining = isInTrial ? Math.max(1, Math.ceil(remainingMs / DAY_MS)) : 0;
  const daysElapsed = Math.floor(elapsedMs / DAY_MS);

  return {
    isInTrial,
    daysRemaining,
    daysElapsed,
    firstInstallMs,
    trialEndsMs,
    clockTampered,
  };
}

let currentState: BillingState = {
  initialized: false,
  isNative: Capacitor.isNativePlatform(),
  deviceId: 'SND-0000-0000',
  isUnlimited: false,
  hasFullAccess: true,
  trial: {
    isInTrial: true,
    daysRemaining: TRIAL_DURATION_DAYS,
    daysElapsed: 0,
    firstInstallMs: Date.now(),
    trialEndsMs: Date.now() + TRIAL_DURATION_MS,
    clockTampered: false,
  },
  activatedKey: null,
};

function emitState(patch: Partial<BillingState>): BillingState {
  const next: BillingState = {
    ...currentState,
    ...patch,
  };
  next.hasFullAccess = next.isUnlimited || next.trial.isInTrial;
  currentState = next;
  listeners.forEach((cb) => cb(currentState));
  return currentState;
}

export function getBillingState(): BillingState {
  return currentState;
}

export function subscribeBillingState(cb: (state: BillingState) => void): () => void {
  listeners.add(cb);
  cb(currentState);
  return () => {
    listeners.delete(cb);
  };
}

export async function initializeBilling(): Promise<BillingState> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const isNative = Capacitor.isNativePlatform();
    const trial = await resolveTrialStatus();
    const nativeId = await getNativeDeviceId();
    const deviceId = nativeId || getOrCreateFallbackDeviceId();

    let isUnlimited = false;
    let activatedKey: string | null = null;
    const stored = readStoredLicense();
    if (stored && stored.deviceId === deviceId) {
      const expected = await computeExpectedFounderKey(deviceId);
      if (stored.key === expected) {
        isUnlimited = true;
        activatedKey = stored.key;
      }
    }

    return emitState({
      initialized: true,
      isNative,
      deviceId,
      isUnlimited,
      trial,
      activatedKey,
    });
  })();

  return initPromise;
}

export async function presentPaywall(): Promise<PaywallOutcome> {
  return { purchasedOrRestored: false, usedFallback: true };
}

export async function activateFounderKey(rawKey: string): Promise<{
  ok: boolean;
  isUnlimited: boolean;
  message: string;
}> {
  const normalized = rawKey.trim().toUpperCase();
  if (!/^PRO-[0-9A-F]{4}-[0-9A-F]{4}$/.test(normalized)) {
    return {
      ok: false,
      isUnlimited: currentState.isUnlimited,
      message: 'Formato inválido. Use o padrão PRO-XXXX-XXXX.',
    };
  }

  const deviceId = currentState.deviceId;
  const expected = await computeExpectedFounderKey(deviceId);
  if (normalized !== expected) {
    return {
      ok: false,
      isUnlimited: currentState.isUnlimited,
      message: 'Chave não corresponde a este dispositivo. Confira o ID enviado.',
    };
  }

  writeStoredLicense(deviceId, normalized);
  emitState({
    isUnlimited: true,
    activatedKey: normalized,
  });

  return {
    ok: true,
    isUnlimited: true,
    message: 'Licença Fundador ativada! Sounder Unlimited desbloqueado.',
  };
}
