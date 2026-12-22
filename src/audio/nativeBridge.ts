export interface NativeScannedTrack {
  uri: string;
  fileName: string;
  size: number;
  folderName: string;
  formatLabel: string;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  trackNumber?: number;
  durationSec?: number;
  sampleRateHz?: number;
  bitDepth?: number;
  channels?: number;
  bitrateKbps?: number;
  coverDataUrl?: string;
  /** Absolute path of the cover file the scanner wrote (one per album). */
  coverPath?: string;
  lrcText?: string;
}

export interface NativeAudioPipelineInfo {
  source: string;
  mode: string;
  fidelityScore: number;
  outputRoute: string;
  deviceName: string;
  format: string;
  bitDepth: number;
  sampleRateHz: number;
  outputSampleRateHz: number;
  bitrateKbps: number;
  pcmDataRateKbps: number;
  channels: string;
  channelCount: number;
  decoderName: string;
  isBitPerfect: boolean;
}

export interface NativePermissionStatus {
  /** 'prompt': Android can still ask. 'denied': only the system settings change it */
  audio: 'granted' | 'prompt' | 'denied';
  notifications: 'granted' | 'prompt' | 'denied';
}

interface SounderNativePluginApi {
  getPermissionStatus?: () => Promise<NativePermissionStatus>;
  requestNotifications?: () => Promise<NativePermissionStatus>;
  openAppSettings?: (opts: { page: 'app' | 'notifications' }) => Promise<void>;
  pickAndScanFolder: (opts?: {
    initialPath?: string;
  }) => Promise<{ cancelled?: boolean; started?: boolean; treeUri?: string }>;
  rescanSavedFolder?: () => Promise<{
    hasSavedFolder?: boolean;
    started?: boolean;
    treeUri?: string;
    directPath?: string;
  }>;
  scanForNewFiles?: (opts: { knownUris: string[] }) => Promise<{ started?: boolean; folders?: number }>;
  writeAudioTags?: (opts: WriteAudioTagsOptions) => Promise<WriteAudioTagsResult>;
  haptic?: (opts: { kind: string; ms?: number }) => Promise<void>;
  hasAllFilesAccess?: () => Promise<{ granted?: boolean; sdkInt?: number }>;
  requestAllFilesAccess?: () => Promise<{ granted?: boolean }>;
  scanDirectPath?: (opts: { path: string }) => Promise<{
    started?: boolean;
    needsAllFilesPermission?: boolean;
    notFound?: boolean;
    blockedByScopedStorage?: boolean;
    resolvedPath?: string;
    sdkInt?: number;
  }>;
  saveTextFile?: (opts: {
    filename: string;
    content: string;
    mimeType?: string;
  }) => Promise<{ saved?: boolean; cancelled?: boolean; filename?: string; uri?: string }>;
  shareImage?: (opts: {
    dataUrl: string;
    filename: string;
    title?: string;
    text?: string;
  }) => Promise<{ shared?: boolean }>;
  minimizeApp?: () => Promise<void>;
  prepareAudioUrl: (opts: {
    uri: string;
    trackId: string;
    formatLabel?: string;
    /** Excerpt (Rewind): cached apart, so it never evicts the files the player is using */
    preview?: boolean;
  }) => Promise<{ url: string; ext?: string }>;
  nativeAudioPlay?: (opts: {
    uri: string;
    startSec?: number;
    volume?: number;
    preferDirectPcm?: boolean;
    formatLabel?: string;
    trackId?: string;
  }) => Promise<{ started?: boolean }>;
  syncPlaybackQueue?: (opts: {
    tracks: Array<{
      id: string;
      uri: string;
      title: string;
      artist: string;
      album: string;
      formatLabel?: string;
      durationSec: number;
    }>;
    currentIndex: number;
    currentTrackId?: string;
    repeatOne: boolean;
    shuffle: boolean;
    preferDirectPcm: boolean;
  }) => Promise<void>;
  getNativePlaybackSnapshot?: () => Promise<{
    active?: boolean;
    isPlaying?: boolean;
    trackId?: string;
    queueIndex?: number;
    currentTime?: number;
    duration?: number;
    completedTrackIds?: string[];
    pendingWidgetAction?: string;
  }>;
  getAudioPipelineStatus?: (opts?: {
    uri?: string;
    formatLabel?: string;
    hiResDirectMode?: boolean;
  }) => Promise<NativeAudioPipelineInfo>;
  setNativeEqualizer?: (opts: {
    enabled: boolean;
    preampDb: number;
    freqs: number[];
    gainsDb: number[];
  }) => Promise<void>;
  setNativePlaybackOptions?: (opts: { gapless: boolean; crossfadeSec: number }) => Promise<void>;
  nativeAudioPause?: () => Promise<void>;
  nativeAudioResume?: () => Promise<void>;
  nativeAudioSeek?: (opts: { sec: number }) => Promise<void>;
  nativeAudioStop?: () => Promise<void>;
  nativeAudioSetVolume?: (opts: { volume: number }) => Promise<void>;
  updateMediaNotification: (opts: {
    title: string;
    artist: string;
    album: string;
    coverDataUrl?: string;
    isPlaying: boolean;
    durationSec?: number;
    positionSec?: number;
  }) => Promise<void>;
  requestAudioFocus?: () => Promise<{ granted?: boolean }>;
  abandonAudioFocus?: () => Promise<void>;
  getFirstInstallTime?: () => Promise<{ firstInstallTime?: number }>;
  extractHighResCover?: (opts: { uri: string }) => Promise<{ coverDataUrl?: string }>;
  storeCoverFile?: (opts: { dataUrl: string }) => Promise<{ path?: string }>;
  addListener: (
    eventName: string,
    cb: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

interface CapacitorAppPluginApi {
  minimizeApp?: () => Promise<void>;
  exitApp?: () => Promise<void>;
  addListener: (
    eventName: string,
    cb: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

function getCapacitorPlugins(): {
  SounderNative?: SounderNativePluginApi;
  App?: CapacitorAppPluginApi;
} | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: {
          SounderNative?: SounderNativePluginApi;
          App?: CapacitorAppPluginApi;
        };
      };
    }
  ).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins ?? null;
}

function getSounderNativePlugin(): SounderNativePluginApi | null {
  return getCapacitorPlugins()?.SounderNative ?? null;
}

export function isNativeAndroidApp(): boolean {
  return getSounderNativePlugin() !== null;
}

/** Touch feedback through the app's own Android code. False when not available. */
export function hapticNative(kind: string, ms = 0): boolean {
  const plugin = getSounderNativePlugin();
  if (!plugin?.haptic) return false;
  void plugin.haptic({ kind, ms }).catch(() => undefined);
  return true;
}

export async function pickAndScanFolderNative(initialPath?: string): Promise<{
  cancelled?: boolean;
  started?: boolean;
} | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin) return null;
  return await plugin.pickAndScanFolder(initialPath ? { initialPath } : undefined);
}

/** What Android granted. Null outside the Android app. */
export async function getPermissionStatusNative(): Promise<NativePermissionStatus | null> {
  try {
    return (await getSounderNativePlugin()?.getPermissionStatus?.()) ?? null;
  } catch {
    return null;
  }
}

/** Shows Android's question (13 and newer) and returns what is granted after it. */
export async function requestNotificationsNative(): Promise<NativePermissionStatus | null> {
  try {
    return (await getSounderNativePlugin()?.requestNotifications?.()) ?? null;
  } catch {
    return null;
  }
}

export async function openAppSettingsNative(page: 'app' | 'notifications'): Promise<void> {
  try {
    await getSounderNativePlugin()?.openAppSettings?.({ page });
  } catch {
    // The system settings could not open: nothing changes
  }
}

export async function requestAllFilesAccessNative(): Promise<boolean> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.requestAllFilesAccess) return false;
  try {
    const res = await plugin.requestAllFilesAccess();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function scanDirectPathNative(path: string): Promise<{
  started?: boolean;
  needsAllFilesPermission?: boolean;
  notFound?: boolean;
  blockedByScopedStorage?: boolean;
  resolvedPath?: string;
  sdkInt?: number;
} | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.scanDirectPath) return null;
  return await plugin.scanDirectPath({ path });
}

export async function rescanSavedFolderNative(): Promise<{
  hasSavedFolder?: boolean;
  started?: boolean;
} | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.rescanSavedFolder) return null;
  try {
    return await plugin.rescanSavedFolder();
  } catch {
    return null;
  }
}

export interface WriteAudioTagsOptions {
  uri: string;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  /** data:image/jpeg|png;base64,... (only then is the cover written) */
  coverDataUrl?: string;
}

export interface WriteAudioTagsResult {
  written?: boolean;
  format?: string;
  inPlace?: boolean;
  /** The folder was granted read-only: pick it again to allow writing */
  needsWriteAccess?: boolean;
  /** Not FLAC/MP3 (e.g. M4A, OGG, OPUS): the edit stays in the app only */
  unsupported?: boolean;
  error?: string;
}

/** Saves tags into the audio file (FLAC / MP3). Null when not running natively. */
export async function writeAudioTagsNative(opts: WriteAudioTagsOptions): Promise<WriteAudioTagsResult | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.writeAudioTags) return null;
  return await plugin.writeAudioTags(opts);
}

/** Background scan of every granted folder for files not in knownUris (results come as quiet folderScan events). */
export async function scanForNewFilesNative(knownUris: string[]): Promise<{ started?: boolean; folders?: number } | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.scanForNewFiles) return null;
  try {
    return await plugin.scanForNewFiles({ knownUris });
  } catch {
    return null;
  }
}

export async function saveTextFileNative(
  filename: string,
  content: string,
  mimeType = 'application/json'
): Promise<{ saved: boolean; cancelled?: boolean; filename: string; uri?: string } | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.saveTextFile) return null;
  const res = await plugin.saveTextFile({ filename, content, mimeType });
  return {
    saved: Boolean(res?.saved),
    cancelled: Boolean(res?.cancelled),
    filename: res?.filename || filename,
    uri: res?.uri,
  };
}

export async function shareImageNative(opts: {
  dataUrl: string;
  filename: string;
  title?: string;
  text?: string;
}): Promise<boolean> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.shareImage) return false;
  try {
    const res = await plugin.shareImage(opts);
    return Boolean(res?.shared);
  } catch {
    return false;
  }
}

export function minimizeNativeApp(): void {
  const plugins = getCapacitorPlugins();
  if (!plugins) return;
  if (plugins.SounderNative?.minimizeApp) {
    void plugins.SounderNative.minimizeApp().catch(() => undefined);
    return;
  }
  if (plugins.App?.minimizeApp) {
    void plugins.App.minimizeApp().catch(() => undefined);
    return;
  }
  if (plugins.App?.exitApp) {
    void plugins.App.exitApp().catch(() => undefined);
  }
}

export async function prepareNativeAudioUrl(
  uri: string,
  trackId: string,
  formatLabel?: string,
  preview = false
): Promise<string | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.prepareAudioUrl({ uri, trackId, formatLabel, preview });
    return res?.url ?? null;
  } catch {
    return null;
  }
}

export async function nativeAudioPlay(
  uri: string,
  startSec = 0,
  volume = 1,
  opts?: { preferDirectPcm?: boolean; formatLabel?: string; trackId?: string }
): Promise<boolean> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.nativeAudioPlay) return false;
  try {
    const res = await plugin.nativeAudioPlay({
      uri,
      startSec,
      volume,
      preferDirectPcm: opts?.preferDirectPcm ?? true,
      formatLabel: opts?.formatLabel,
      trackId: opts?.trackId,
    });
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

export function syncNativePlaybackQueue(opts: {
  tracks: Array<{
    id: string;
    uri: string;
    title: string;
    artist: string;
    album: string;
    formatLabel?: string;
    durationSec: number;
  }>;
  currentIndex: number;
  currentTrackId?: string;
  repeatOne: boolean;
  shuffle: boolean;
  preferDirectPcm: boolean;
}): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.syncPlaybackQueue) return;
  void plugin.syncPlaybackQueue(opts).catch(() => undefined);
}

export interface NativePlaybackSnapshot {
  active: boolean;
  isPlaying: boolean;
  trackId: string;
  queueIndex: number;
  currentTime: number;
  duration: number;
  completedTrackIds: string[];
  pendingWidgetAction: string;
}

export async function getNativePlaybackSnapshot(): Promise<NativePlaybackSnapshot | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.getNativePlaybackSnapshot) return null;
  try {
    const res = await plugin.getNativePlaybackSnapshot();
    if (!res) return null;
    return {
      active: Boolean(res.active),
      isPlaying: Boolean(res.isPlaying),
      trackId: typeof res.trackId === 'string' ? res.trackId : '',
      queueIndex: typeof res.queueIndex === 'number' ? res.queueIndex : -1,
      currentTime: typeof res.currentTime === 'number' ? res.currentTime : 0,
      duration: typeof res.duration === 'number' ? res.duration : 0,
      completedTrackIds: Array.isArray(res.completedTrackIds)
        ? res.completedTrackIds.map(String)
        : [],
      pendingWidgetAction: typeof res.pendingWidgetAction === 'string' ? res.pendingWidgetAction : '',
    };
  } catch {
    return null;
  }
}

export async function getAudioPipelineStatusNative(opts?: {
  uri?: string;
  formatLabel?: string;
  hiResDirectMode?: boolean;
}): Promise<NativeAudioPipelineInfo | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.getAudioPipelineStatus) return null;
  try {
    return await plugin.getAudioPipelineStatus(opts);
  } catch {
    return null;
  }
}

export function nativeAudioPause(): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.nativeAudioPause) return;
  void plugin.nativeAudioPause().catch(() => undefined);
}

export function nativeAudioResume(): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.nativeAudioResume) return;
  void plugin.nativeAudioResume().catch(() => undefined);
}

export function nativeAudioSeek(sec: number): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.nativeAudioSeek) return;
  void plugin.nativeAudioSeek({ sec }).catch(() => undefined);
}

export function nativeAudioStop(): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.nativeAudioStop) return;
  void plugin.nativeAudioStop().catch(() => undefined);
}

export function setNativeEqualizer(opts: {
  enabled: boolean;
  preampDb: number;
  freqs: number[];
  gainsDb: number[];
}): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.setNativeEqualizer) return;
  void plugin.setNativeEqualizer(opts).catch(() => undefined);
}

export function setNativePlaybackOptions(opts: { gapless: boolean; crossfadeSec: number }): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.setNativePlaybackOptions) return;
  void plugin.setNativePlaybackOptions(opts).catch(() => undefined);
}

export function nativeAudioSetVolume(volume: number): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.nativeAudioSetVolume) return;
  void plugin.nativeAudioSetVolume({ volume }).catch(() => undefined);
}

export function updateNativeMediaNotification(opts: {
  title: string;
  artist: string;
  album: string;
  coverDataUrl?: string;
  isPlaying: boolean;
  durationSec?: number;
  positionSec?: number;
}): void {
  const plugin = getSounderNativePlugin();
  if (!plugin) return;
  void plugin.updateMediaNotification(opts).catch(() => undefined);
}

export async function requestAudioFocusNative(): Promise<boolean> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.requestAudioFocus) return true;
  try {
    const res = await plugin.requestAudioFocus();
    return Boolean(res?.granted);
  } catch {
    return true;
  }
}

export function abandonAudioFocusNative(): void {
  const plugin = getSounderNativePlugin();
  if (!plugin?.abandonAudioFocus) return;
  void plugin.abandonAudioFocus().catch(() => undefined);
}

export function addNativePluginListener(
  eventName: string,
  cb: (data: Record<string, unknown>) => void
): () => void {
  const plugin = getSounderNativePlugin();
  if (!plugin) return () => undefined;

  let handle: { remove: () => void | Promise<void> } | null = null;
  let removed = false;

  const maybePromise = plugin.addListener(eventName, cb);
  if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
    void (maybePromise as Promise<{ remove: () => Promise<void> }>).then((h) => {
      if (removed) {
        void h.remove();
      } else {
        handle = h;
      }
    });
  } else if (maybePromise) {
    handle = maybePromise as { remove: () => void };
  }

  return () => {
    removed = true;
    if (handle) {
      void handle.remove();
    }
  };
}

/**
 * Intercepts Android hardware/gesture back button via Capacitor App plugin
 * and/or SounderNativePlugin OnBackPressedCallback with debounce deduplication.
 */
export function addNativeBackButtonListener(cb: () => void): () => void {
  const plugins = getCapacitorPlugins();
  if (!plugins) return () => undefined;

  let lastFiredAt = 0;
  const invokeDeduped = () => {
    const now = Date.now();
    if (now - lastFiredAt < 120) return;
    lastFiredAt = now;
    cb();
  };

  const cleanups: Array<() => void> = [];

  if (plugins.SounderNative) {
    cleanups.push(addNativePluginListener('hardwareBack', invokeDeduped));
  }

  if (plugins.App?.addListener) {
    let handle: { remove: () => void | Promise<void> } | null = null;
    let removed = false;
    const maybePromise = plugins.App.addListener('backButton', invokeDeduped);
    if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
      void (maybePromise as Promise<{ remove: () => Promise<void> }>).then((h) => {
        if (removed) {
          void h.remove();
        } else {
          handle = h;
        }
      });
    } else if (maybePromise) {
      handle = maybePromise as { remove: () => void };
    }
    cleanups.push(() => {
      removed = true;
      if (handle) void handle.remove();
    });
  }

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

export async function getNativeFirstInstallTime(): Promise<number | null> {
  const plugins = getCapacitorPlugins();
  if (!plugins?.SounderNative?.getFirstInstallTime) return null;
  try {
    const res = await plugins.SounderNative.getFirstInstallTime();
    if (typeof res?.firstInstallTime === 'number' && Number.isFinite(res.firstInstallTime) && res.firstInstallTime > 0) {
      return res.firstInstallTime;
    }
    return null;
  } catch {
    return null;
  }
}

export async function extractNativeHighResCover(uri: string): Promise<string | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.extractHighResCover || !uri) return null;
  try {
    const res = await plugin.extractHighResCover({ uri });
    if (typeof res?.coverDataUrl === 'string' && res.coverDataUrl.startsWith('data:image')) {
      return res.coverDataUrl;
    }
    return null;
  } catch {
    return null;
  }
}

/** WebView URL for a cover file written by the native scanner. */
export function nativeCoverFileUrl(path: string): string {
  const cap = (window as unknown as { Capacitor?: { convertFileSrc?: (p: string) => string } }).Capacitor;
  return cap?.convertFileSrc ? cap.convertFileSrc(path) : `file://${path}`;
}

/** True for covers still stored inline as base64 (libraries imported before covers became files). */
export function isInlineCover(url: string | undefined): boolean {
  return Boolean(url && url.startsWith('data:image'));
}

/** Writes an inline base64 cover to a file in app storage; returns its WebView URL. */
export async function storeCoverFileNative(dataUrl: string): Promise<string | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin?.storeCoverFile) return null;
  try {
    const res = await plugin.storeCoverFile({ dataUrl });
    return res?.path ? nativeCoverFileUrl(res.path) : null;
  } catch {
    return null;
  }
}

export function canStoreCoverFiles(): boolean {
  return Boolean(getSounderNativePlugin()?.storeCoverFile);
}
