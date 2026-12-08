import { Capacitor } from '@capacitor/core';
import {
  LOG_LEVEL,
  Purchases,
  type CustomerInfo,
  type PurchasesPackage,
} from '@revenuecat/purchases-capacitor';
import { PAYWALL_RESULT, RevenueCatUI } from '@revenuecat/purchases-capacitor-ui';
import { getNativeFirstInstallTime } from './nativeBridge';

/**
 * IMPORTANTE: Antes de publicar na Google Play Store, substitua esta chave
 * de teste pela chave de produção Android (`goog_...`) do painel RevenueCat.
 */
const REVENUECAT_API_KEY = 'test_tqiATZGPiFjDlqEJfyitOOjWESY';

export const ENTITLEMENT_ID = 'sounder_music_unlimited';
export const LIFETIME_PRODUCT_ID = 'lifetime';
export const TRIAL_DURATION_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * DAY_MS;

const CACHE_UNLIMITED_KEY = 'sounder_unlimited_cache_v1';
const CACHE_FIRST_INSTALL_KEY = 'sounder_first_install_ms_v1';
const CACHE_MAX_SEEN_KEY = 'sounder_max_seen_ms_v1';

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
  isUnlimited: boolean;
  hasFullAccess: boolean;
  trial: TrialStatus;
  lifetimePriceLabel: string | null;
}

export type PaywallOutcome = {
  purchasedOrRestored: boolean;
  usedFallback: boolean;
  cancelled?: boolean;
  errorMessage?: string;
};

let sdkConfigured = false;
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

function readCachedUnlimited(): boolean {
  try {
    const raw = localStorage.getItem(CACHE_UNLIMITED_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { active?: boolean };
    return Boolean(parsed?.active);
  } catch {
    return false;
  }
}

function writeCachedUnlimited(active: boolean): void {
  try {
    localStorage.setItem(
      CACHE_UNLIMITED_KEY,
      JSON.stringify({ active, updatedAt: Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

function hasEntitlement(customerInfo: CustomerInfo | null | undefined): boolean {
  if (!customerInfo?.entitlements?.active) return false;
  return typeof customerInfo.entitlements.active[ENTITLEMENT_ID] !== 'undefined';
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
    // Always trust the earliest known install timestamp so reinstalling/clearing webview cache
    // or clock manipulation cannot extend the 14-day window.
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
  isUnlimited: readCachedUnlimited(),
  hasFullAccess: true,
  trial: {
    isInTrial: true,
    daysRemaining: TRIAL_DURATION_DAYS,
    daysElapsed: 0,
    firstInstallMs: Date.now(),
    trialEndsMs: Date.now() + TRIAL_DURATION_MS,
    clockTampered: false,
  },
  lifetimePriceLabel: null,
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

async function fetchLifetimePriceLabel(): Promise<string | null> {
  if (!Capacitor.isNativePlatform() || !sdkConfigured) return null;
  try {
    const offerings = await Purchases.getOfferings();
    const pkg = findLifetimePackage(offerings.current?.availablePackages ?? []);
    return pkg?.product?.priceString ?? null;
  } catch {
    return null;
  }
}

function findLifetimePackage(packages: PurchasesPackage[]): PurchasesPackage | undefined {
  return (
    packages.find((p) => p.identifier.toLowerCase() === '$rc_lifetime') ||
    packages.find((p) => p.identifier.toLowerCase().includes('lifetime')) ||
    packages.find((p) => p.product?.identifier === LIFETIME_PRODUCT_ID) ||
    packages[0]
  );
}

export async function initializeBilling(): Promise<BillingState> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const isNative = Capacitor.isNativePlatform();
    const trial = await resolveTrialStatus();
    let isUnlimited = readCachedUnlimited();
    let lifetimePriceLabel: string | null = null;

    if (isNative) {
      try {
        if (!sdkConfigured) {
          if (import.meta.env.DEV) {
            await Purchases.setLogLevel({ level: LOG_LEVEL.DEBUG });
          }
          await Purchases.configure({
            apiKey: REVENUECAT_API_KEY,
          });
          sdkConfigured = true;

          await Purchases.addCustomerInfoUpdateListener((customerInfo) => {
            const active = hasEntitlement(customerInfo);
            writeCachedUnlimited(active);
            emitState({ isUnlimited: active });
          });
        }

        isUnlimited = await checkUnlimitedAccess();
        lifetimePriceLabel = await fetchLifetimePriceLabel();
      } catch (err) {
        console.warn('[Billing] RevenueCat init fallback (offline/error):', err);
      }
    }

    return emitState({
      initialized: true,
      isNative,
      isUnlimited,
      trial,
      lifetimePriceLabel,
    });
  })();

  return initPromise;
}

export async function checkUnlimitedAccess(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !sdkConfigured) {
    return readCachedUnlimited();
  }
  try {
    const { customerInfo } = await Purchases.getCustomerInfo();
    const active = hasEntitlement(customerInfo);
    writeCachedUnlimited(active);
    emitState({ isUnlimited: active });
    return active;
  } catch (err) {
    console.warn('[Billing] getCustomerInfo failed, using offline cache:', err);
    return readCachedUnlimited();
  }
}

export async function presentPaywall(): Promise<PaywallOutcome> {
  if (!Capacitor.isNativePlatform() || !sdkConfigured) {
    return { purchasedOrRestored: false, usedFallback: true };
  }

  try {
    const { result } = await RevenueCatUI.presentPaywall();
    if (result === PAYWALL_RESULT.PURCHASED || result === PAYWALL_RESULT.RESTORED) {
      await checkUnlimitedAccess();
      return { purchasedOrRestored: true, usedFallback: false };
    }
    if (result === PAYWALL_RESULT.CANCELLED) {
      return { purchasedOrRestored: false, usedFallback: false, cancelled: true };
    }
    // NOT_PRESENTED or ERROR -> fallback modal
    return { purchasedOrRestored: false, usedFallback: true };
  } catch (err) {
    console.warn('[Billing] Native Paywall failed, opening fallback:', err);
    return { purchasedOrRestored: false, usedFallback: true };
  }
}

export async function purchaseLifetimeFallback(): Promise<{
  ok: boolean;
  isUnlimited: boolean;
  message: string;
}> {
  if (!Capacitor.isNativePlatform() || !sdkConfigured) {
    return {
      ok: false,
      isUnlimited: currentState.isUnlimited,
      message: 'Compras estão disponíveis apenas no aplicativo Android.',
    };
  }

  try {
    const offerings = await Purchases.getOfferings();
    const pkg = findLifetimePackage(offerings.current?.availablePackages ?? []);
    if (!pkg) {
      return {
        ok: false,
        isUnlimited: currentState.isUnlimited,
        message: 'Produto Vitalício (lifetime) indisponível no momento. Verifique sua conexão.',
      };
    }

    const { customerInfo } = await Purchases.purchasePackage({ aPackage: pkg });
    const active = hasEntitlement(customerInfo);
    writeCachedUnlimited(active);
    emitState({ isUnlimited: active });

    return {
      ok: active,
      isUnlimited: active,
      message: active
        ? 'Sounder Unlimited ativado com sucesso!'
        : 'Compra concluída, mas o entitlement ainda está sendo sincronizado.',
    };
  } catch (err: unknown) {
    const userCancelled =
      typeof err === 'object' &&
      err !== null &&
      'userCancelled' in err &&
      Boolean((err as { userCancelled?: boolean }).userCancelled);

    if (userCancelled) {
      return {
        ok: false,
        isUnlimited: currentState.isUnlimited,
        message: 'Compra cancelada.',
      };
    }
    return {
      ok: false,
      isUnlimited: currentState.isUnlimited,
      message: 'Não foi possível concluir a compra agora. Tente novamente mais tarde.',
    };
  }
}

export async function restorePurchases(): Promise<{
  ok: boolean;
  isUnlimited: boolean;
  message: string;
}> {
  if (!Capacitor.isNativePlatform() || !sdkConfigured) {
    return {
      ok: false,
      isUnlimited: currentState.isUnlimited,
      message: 'Restauração disponível apenas no app Android instalado.',
    };
  }

  try {
    const { customerInfo } = await Purchases.restorePurchases();
    const active = hasEntitlement(customerInfo);
    writeCachedUnlimited(active);
    emitState({ isUnlimited: active });

    return {
      ok: active,
      isUnlimited: active,
      message: active
        ? 'Compra restaurada! Sounder Unlimited está ativo.'
        : 'Nenhuma compra Sounder Unlimited encontrada nesta conta.',
    };
  } catch (err) {
    console.warn('[Billing] restorePurchases failed:', err);
    return {
      ok: false,
      isUnlimited: currentState.isUnlimited,
      message: 'Erro ao restaurar compras. Verifique sua conexão com a internet.',
    };
  }
}

export async function presentCustomerCenter(): Promise<{
  supported: boolean;
  message?: string;
}> {
  if (!Capacitor.isNativePlatform() || !sdkConfigured) {
    return {
      supported: false,
      message: 'Gerenciamento de compras disponível apenas no app Android.',
    };
  }

  try {
    await RevenueCatUI.presentCustomerCenter();
    await checkUnlimitedAccess();
    return { supported: true };
  } catch (err) {
    console.warn('[Billing] Customer Center unavailable:', err);
    return {
      supported: false,
      message:
        'Sua licença Sounder Unlimited (Vitalício) está ativa. Para suporte, entre em contato pelo e-mail de atendimento na Play Store.',
    };
  }
}
