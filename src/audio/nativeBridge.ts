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
  coverDataUrl?: string;
  lrcText?: string;
}

interface SounderNativePluginApi {
  pickAndScanFolder: () => Promise<{ cancelled?: boolean; started?: boolean; treeUri?: string }>;
  rescanSavedFolder?: () => Promise<{ hasSavedFolder?: boolean; started?: boolean; treeUri?: string }>;
  saveTextFile?: (opts: {
    filename: string;
    content: string;
    mimeType?: string;
  }) => Promise<{ saved?: boolean; cancelled?: boolean; filename?: string; uri?: string }>;
  minimizeApp?: () => Promise<void>;
  prepareAudioUrl: (opts: { uri: string; trackId: string }) => Promise<{ url: string }>;
  updateMediaNotification: (opts: {
    title: string;
    artist: string;
    album: string;
    coverDataUrl?: string;
    isPlaying: boolean;
  }) => Promise<void>;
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

export async function pickAndScanFolderNative(): Promise<{
  cancelled?: boolean;
  started?: boolean;
} | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin) return null;
  return await plugin.pickAndScanFolder();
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

export async function prepareNativeAudioUrl(uri: string, trackId: string): Promise<string | null> {
  const plugin = getSounderNativePlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.prepareAudioUrl({ uri, trackId });
    return res?.url ?? null;
  } catch {
    return null;
  }
}

export function updateNativeMediaNotification(opts: {
  title: string;
  artist: string;
  album: string;
  coverDataUrl?: string;
  isPlaying: boolean;
}): void {
  const plugin = getSounderNativePlugin();
  if (!plugin) return;
  void plugin.updateMediaNotification(opts).catch(() => undefined);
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
