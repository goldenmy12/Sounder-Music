import { Capacitor } from '@capacitor/core';
import {
  PRODUCT_CATEGORY,
  PURCHASES_ERROR_CODE,
  Purchases,
  type CustomerInfo,
  type PurchasesPackage,
} from '@revenuecat/purchases-capacitor';
import { getNativeFirstInstallTime } from './nativeBridge';

/**
 * Sounder Unlimited: a one-time purchase through Google Play, handled by RevenueCat.
 *
 * Keys here are RevenueCat's *public* SDK keys, made to ship inside the app. The Test Store key
 * sells nothing (purchases are simulated) and only works in debug builds: a release build started
 * with it is closed by the SDK. The store build gets the real `goog_...` key from the
 * VITE_REVENUECAT_ANDROID_KEY variable, and release-aab.yml refuses to run without it.
 */
const TEST_STORE_KEY = 'test_tqiATZGPiFjDlqEJfyitOOjWESY';
const API_KEY = import.meta.env.VITE_REVENUECAT_ANDROID_KEY || TEST_STORE_KEY;

/** Must match the entitlement and product created in the RevenueCat dashboard */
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
  /** Price as the store shows it to this person, or null while unknown */
  lifetimePriceLabel: string | null;
}

/** What happened; the screen turns it into words */
export type BillingOutcome =
  | 'active'
  | 'cancelled'
  | 'pending'
  | 'offline'
  | 'unavailable'
  | 'nothing-to-restore'
  | 'not-supported'
  | 'failed';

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

/** Last answer from the store, so what was bought keeps working offline */
function readCachedUnlimited(): boolean {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_UNLIMITED_KEY) ?? 'null') as { active?: boolean } | null;
    return parsed?.active === true;
  } catch {
    return false;
  }
}

function applyCustomerInfo(info: CustomerInfo): boolean {
  const active = info.entitlements.active[ENTITLEMENT_ID] !== undefined;
  try {
    localStorage.setItem(CACHE_UNLIMITED_KEY, JSON.stringify({ active, updatedAt: Date.now() }));
  } catch {
    // ignore storage errors
  }
  emitState({ isUnlimited: active });
  return active;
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

export async function initializeBilling(): Promise<BillingState> {
  initPromise ??= (async () => {
    const trial = await resolveTrialStatus();
    emitState({ initialized: true, trial });
    if (!currentState.isNative) return currentState;
    try {
      await Purchases.configure({ apiKey: API_KEY });
      sdkConfigured = true;
      await Purchases.addCustomerInfoUpdateListener(applyCustomerInfo);
      const { customerInfo } = await Purchases.getCustomerInfo();
      applyCustomerInfo(customerInfo);
    } catch (err) {
      // Offline: the cached answer stays
      console.warn('[Billing] RevenueCat unavailable for now:', err);
    }
    return currentState;
  })();
  return initPromise;
}

async function findLifetimePackage(): Promise<PurchasesPackage | null> {
  const { current } = await Purchases.getOfferings();
  if (!current) return null;
  // Never fall back to "whatever is there": this screen promises a single payment
  return (
    current.lifetime ??
    current.availablePackages.find(
      (p) =>
        p.product.productCategory !== PRODUCT_CATEGORY.SUBSCRIPTION &&
        (p.product.identifier === LIFETIME_PRODUCT_ID || p.identifier.toLowerCase().includes('lifetime'))
    ) ??
    null
  );
}

/** Asked for when the purchase screen opens, so it also works after starting offline */
export async function refreshLifetimePrice(): Promise<void> {
  await initializeBilling();
  if (!sdkConfigured) return;
  try {
    const pkg = await findLifetimePackage();
    if (pkg) emitState({ lifetimePriceLabel: pkg.product.priceString });
  } catch {
    // The button just shows no price
  }
}

function outcomeOf(err: unknown): BillingOutcome {
  const { code, userCancelled } = (err ?? {}) as { code?: string; userCancelled?: boolean };
  if (userCancelled || code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
  switch (code) {
    case PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR:
      return 'pending';
    case PURCHASES_ERROR_CODE.NETWORK_ERROR:
    case PURCHASES_ERROR_CODE.OFFLINE_CONNECTION_ERROR:
      return 'offline';
    case PURCHASES_ERROR_CODE.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR:
    case PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR:
    case PURCHASES_ERROR_CODE.CONFIGURATION_ERROR:
      return 'unavailable';
    default:
      console.warn('[Billing] store error:', err);
      return 'failed';
  }
}

export async function purchaseLifetime(): Promise<BillingOutcome> {
  if (!currentState.isNative) return 'not-supported';
  await initializeBilling();
  if (!sdkConfigured) return 'unavailable';
  try {
    const pkg = await findLifetimePackage();
    if (!pkg) return 'unavailable';
    const { customerInfo } = await Purchases.purchasePackage({ aPackage: pkg });
    return applyCustomerInfo(customerInfo) ? 'active' : 'pending';
  } catch (err) {
    // Bought before (another phone, a reinstall): bring it back instead of complaining
    if ((err as { code?: string })?.code === PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR) {
      return restorePurchases();
    }
    return outcomeOf(err);
  }
}

export async function restorePurchases(): Promise<BillingOutcome> {
  if (!currentState.isNative) return 'not-supported';
  await initializeBilling();
  if (!sdkConfigured) return 'unavailable';
  try {
    const { customerInfo } = await Purchases.restorePurchases();
    return applyCustomerInfo(customerInfo) ? 'active' : 'nothing-to-restore';
  } catch (err) {
    return outcomeOf(err);
  }
}
