import { settingsResume } from './components/settings/settingsResume';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { dropRepeatedFiles, fileKey } from './audio/fileIdentity';
import { trackLibraryFormat } from './audio/trackFormat';
import { applyPlayerAppearance, playerAppearanceFromSettings } from './utils/playerAppearance';
import { configureTagFileWriter, flushTagFileWrites, queueTagFileWrite } from './audio/tagFileWriter';
import { findTagFix, tagFixCandidates } from './audio/tagAutoFix';
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, MotionConfig, motion, useIsPresent, type PanInfo } from 'motion/react';
import {
  createStatsBackupPayload,
  normalizeTrackMatchKey,
  triggerStatsBackupDownload,
  type SounderStatsBackup,
} from './analytics/statsBackup';
import { computeFullStats, type FullListeningStats } from './analytics/statsEngine';
import { prefetchArtistsMetadata } from './audio/artistMetadataStore';
import {
  evictLookaheadEntry,
  getLookaheadAudioUrl,
  scheduleQueueLookahead,
  seedLookaheadEntry,
} from './audio/queueLookaheadCache';
import { useCoverAmbientPalette } from './audio/coverPalette';
import {
  getBillingState,
  initializeBilling,
  subscribeBillingState,
  type BillingState,
} from './audio/billingService';
import { UnlimitedPaywallModal } from './components/UnlimitedPaywallModal';
import {
  deleteAudioBlob,
  loadAudioBlob,
  loadLibraryStateFromDb,
  saveAudioBlob,
  saveLibraryStateToDb,
} from './audio/libraryStore';
import { ProblemScreen } from './components/ProblemScreen';
import {
  abandonAudioFocusNative,
  addNativeBackButtonListener,
  addNativePluginListener,
  extractNativeHighResCover,
  getNativePlaybackSnapshot,
  isNativeAndroidApp,
  minimizeNativeApp,
  pickAndScanFolderNative,
  prepareNativeAudioUrl,
  requestAudioFocusNative,
  rescanSavedFolderNative,
  scanForNewFilesNative,
  syncNativePlaybackQueue,
  updateNativeMediaNotification,
  type NativeScannedTrack,
  nativeCoverFileUrl,
  isInlineCover,
  storeCoverFileNative,
  canStoreCoverFiles,
} from './audio/nativeBridge';
import {
  fetchAndCacheLyrics,
  saveLyricsToOfflineCache,
  type CachedLyricsRecord,
} from './audio/lyricsStore';
import {
  cleanGenreString,
  normalizeGenreLabel,
  parseAudioFile,
  parseLyricsTextToLines,
} from './audio/metadataParser';
import {
  analyzeTrackAudioSlice,
  classifyTrackMoodAndProfile,
} from './audio/moodAnalyzer';
import { startBackgroundAudioAnalysis } from './audio/backgroundAnalysis';
import { isUiBusy, waitForUiQuiet } from './utils/uiActivity';
import { handleSleepTimerTrackEnded } from './audio/sleepTimerStore';
import { DEFAULT_EQUALIZER_STATE, soundEngine } from './audio/soundEngine';
import {
  enrichTrackMetadataOfflineFirst,
  enrichTracksBatch,
  type TrackEnrichmentRecord,
} from './audio/trackEnrichmentStore';
import {
  applyManualOverrideIfPresent,
  getOverrideKeyForTrack,
  loadAllManualTagOverrides,
  saveManualTagOverride,
} from './audio/tagOverridesStore';
import { AmbientCoverBackdrop } from './components/AmbientCoverBackdrop';
import {
  SheetDepthProvider,
  ToastBanner,
  useSheetDepthCount,
  type ToastState,
} from './components/AnimatedOverlays';
import { AppSplashOverlay } from './components/AppSplashOverlay';
import { CoverArt } from './components/CoverArt';
import { FastScrollbar } from './components/FastScrollbar';
import { MarqueeText } from './components/MarqueeText';
import { MiniPlayerSwipeCard } from './components/MiniPlayerSwipeCard';
import { startsInHorizontalScroller } from './utils/gestures';
import {
  DockPlayerTint,
  MiniPlayerMorphCollapse,
  PlayerMorphLayer,
  setPendingPlayerMorphVelocity,
} from './components/PlayerMorphLayer';
import {
  PlayerMorphIsland,
  type PlayerIslandMode,
} from './components/PlayerMorphIsland';
import {
  dismissWhatsNewForCurrentRelease,
  shouldShowWhatsNewOnLaunch,
  WHATS_NEW_DISMISSED_KEY,
  WhatsNewModal,
} from './components/WhatsNewModal';
import {
  pickAccentForString,
  slugifyId,
  toLocalDateKey,
} from './data/musicData';
import { dispatchBackHandler } from './hooks/useBackHandler';
import { createI18nValue, I18nContext } from './i18n/translations';
import {
  AlbumDetailScreen,
  ArtistDetailScreen,
  TrackStatsScreen,
} from './screens/DetailStatsScreens';
import { HomeScreen } from './screens/HomeScreen';
import { markRewindSeen } from './components/RewindPill';
import { RewindTape } from './components/rewind/RewindTape';
import { MoodCheckInSheet } from './components/MoodCheckInSheet';
import { loadMoodPlaylist, saveMoodPlaylist, type MoodChoice } from './services/moodPlaylist';
import { rewindPeriodId, type RewindPeriod } from './analytics/rewindEngine';
import {
  archivePlay,
  backfillRewindArchive,
  flushRewindArchive,
  rebuildRewindArchive,
} from './analytics/rewindArchive';
import { LibraryScreen, SearchScreen } from './screens/LibraryAndSearchScreens';
import { PlayerScreen } from './screens/PlayerAndLyricsScreens';
import {
  PlaylistDetailScreen,
  SmartPlaylistDetailScreen,
} from './screens/PlaylistDetailScreen';
import { StatsOverviewScreen } from './screens/StatsOverviewScreen';
import {
  getCurrentTimeSlot,
  getDynamicPlaylistsWithCache,
  type DynamicPlaylist,
} from './services/dynamicPlaylists';
import type {
  AppScreen,
  AppSettings,
  DiaryEntry,
  EqualizerState,
  ListeningEvent,
  StatsSectionTab,
  Track,
  UserPlaylist,
} from './types/music';
import { isHapticsEnabled, setHapticsEnabled, triggerHaptic } from './utils/haptics';
import { springSheet, springSnappy } from './utils/motion';

type RootTabKey = 'home' | 'library' | 'stats-overview' | 'search';

/**
 * Hides its content as soon as the parent starts its exit animation. The mini-player cover sits
 * on its own GPU layer, and the Android WebView did not clip it while the row collapsed, so it
 * stayed floating above the dock (e.g. when opening Settings).
 */
const DUPLICATE_SCAN_URIS_KEY = 'sounder_scan_duplicate_uris_v1';
function loadDuplicateScanUris(): string[] {
  try {
    const raw = localStorage.getItem(DUPLICATE_SCAN_URIS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}
function rememberDuplicateScanUri(uri: string) {
  const list = loadDuplicateScanUris();
  if (list.includes(uri)) return;
  list.push(uri);
  try {
    localStorage.setItem(DUPLICATE_SCAN_URIS_KEY, JSON.stringify(list.slice(-5000)));
  } catch {
    // ignore storage errors
  }
}

function HideWhileExiting({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return <div style={present ? undefined : { visibility: 'hidden' }}>{children}</div>;
}

function isRootTabType(type: AppScreen['type']): type is RootTabKey {
  return (
    type === 'home' ||
    type === 'library' ||
    type === 'stats-overview' ||
    type === 'search'
  );
}

/** Schedules non-urgent work on idle main thread frames so animations & tab switches stay at 60fps */
function scheduleIdleWork(task: () => void, timeoutMs = 800): () => void {
  const win = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(task, { timeout: timeoutMs });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(task, Math.min(120, timeoutMs));
  return () => window.clearTimeout(timer);
}

const PT_COLLATOR = new Intl.Collator('pt-BR');

function sameTrackIgnoringUrl(a: Track, b: Track): boolean {
  const ak = Object.keys(a) as (keyof Track)[];
  const bk = Object.keys(b) as (keyof Track)[];
  let aCount = 0;
  for (const k of ak) {
    if (k === 'localObjectUrl') continue;
    aCount++;
    if (a[k] !== b[k]) return false;
  }
  let bCount = 0;
  for (const k of bk) {
    if (k !== 'localObjectUrl') bCount++;
  }
  return aCount === bCount;
}

function useStableTracks(raw: Track[]): Track[] {
  const ref = useRef<Track[]>(raw);
  const stable = useMemo(() => {
    const prev = ref.current;
    if (prev === raw) return prev;
    if (prev.length !== raw.length) return raw;
    let changed = false;
    const out = raw.map((t, i) => {
      const p = prev[i];
      if (p === t) return p;
      if (p.id === t.id && sameTrackIgnoringUrl(p, t)) return p;
      changed = true;
      return t;
    });
    return changed ? out : prev;
  }, [raw]);
  ref.current = stable;
  return stable;
}

const MemoHomeScreen = memo(HomeScreen);
const MemoLibraryScreen = memo(LibraryScreen);
const MemoSearchScreen = memo(SearchScreen);
function lazyScreen<C extends ComponentType<any>>(
  loader: () => Promise<{ default: C }>
): C {
  const L = lazy(loader as () => Promise<{ default: ComponentType<any> }>);
  const Wrapped = (props: any) => (
    <Suspense fallback={null}>
      <L {...props} />
    </Suspense>
  );
  return Wrapped as unknown as C;
}
const EqualizerScreen = lazyScreen(() =>
  import('./screens/EqualizerScreen').then((m) => ({ default: m.EqualizerScreen }))
);
const OnboardingScreen = lazyScreen(() =>
  import('./screens/OnboardingScreen').then((m) => ({ default: m.OnboardingScreen }))
);
const ProfileScreen = lazyScreen(() =>
  import('./screens/ProfileCompatSettingsScreens').then((m) => ({ default: m.ProfileScreen }))
);
const SettingsScreen = lazyScreen(() =>
  import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen }))
);
const MemoStatsOverviewScreen = memo(StatsOverviewScreen);

/** Zero-re-render mini-player progress bar driven via DOM ref + rAF + GPU scale3d */
const MiniPlayerProgressBar = memo(function MiniPlayerProgressBar({
  trackId,
  trackDuration,
  isPlaying,
}: {
  trackId: string;
  trackDuration: number;
  isPlaying: boolean;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const updateBar = () => {
      const el = barRef.current;
      if (!el) return;
      const t = soundEngine.getPreciseCurrentTime();
      const dur = Math.max(1, soundEngine.getDuration() || trackDuration);
      const ratio = Math.min(1, Math.max(0.02, t / dur));
      el.style.transform = `scale3d(${ratio}, 1, 1)`;
    };

    updateBar();
    const unsubTime = soundEngine.subscribe('timeupdate', updateBar);

    if (isPlaying) {
      const tick = () => {
        updateBar();
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      unsubTime();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trackId, trackDuration, isPlaying]);

  return (
    <div className="w-full h-[5px] rounded-full bg-white/[0.18] overflow-hidden">
      <div
        ref={barRef}
        className="mini-player-bar w-full h-full origin-left rounded-full will-change-transform"
        style={{ transform: 'scale3d(0.02, 1, 1)' }}
      />
    </div>
  );
});

const STORAGE_KEY = 'sounder_android_library_v2';
const LAST_PLAYBACK_KEY = 'sounder_last_playback_v1';

interface LastPlaybackSnapshot {
  trackId: string;
  positionSec: number;
  queueIds?: string[] | null;
}

function loadLastPlayback(): LastPlaybackSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LAST_PLAYBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastPlaybackSnapshot;
    if (!parsed || typeof parsed.trackId !== 'string' || !parsed.trackId) return null;
    return {
      trackId: parsed.trackId,
      positionSec: Number.isFinite(Number(parsed.positionSec)) ? Math.max(0, Number(parsed.positionSec)) : 0,
      queueIds: Array.isArray(parsed.queueIds) ? parsed.queueIds : null,
    };
  } catch {
    return null;
  }
}

function saveLastPlayback(snap: LastPlaybackSnapshot): void {
  try {
    window.localStorage.setItem(LAST_PLAYBACK_KEY, JSON.stringify(snap));
  } catch {
    // Ignore storage quota errors
  }
}

interface SavedLibraryState {
  tracks: Omit<Track, 'localObjectUrl'>[];
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
  playlists?: UserPlaylist[];
  profileBannerUrl?: string | null;
  hasCompletedOnboarding?: boolean;
  equalizer?: EqualizerState;
  settings: AppSettings;
  lastTrackId?: string | null;
  lastPositionSec?: number;
  lastQueueIds?: string[] | null;
}

function loadSavedLibrary(): SavedLibraryState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedLibraryState;
  } catch {
    return null;
  }
}

/** Exact Sounder art direction control bar icons: Início, Biblioteca, Stats, Pesquisa, Play/Pause, Next */
function HomeNavIcon({ active }: { active: boolean }) {
  const fill = active ? 'var(--nav-active)' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M10.8 3.7C11.52 3.12 12.48 3.12 13.2 3.7L19.45 8.7C20.06 9.19 20.4 9.93 20.4 10.71V18.3C20.4 19.68 19.28 20.8 17.9 20.8H15C14.45 20.8 14 20.35 14 19.8V16.2C14 15.1 13.1 14.2 12 14.2C10.9 14.2 10 15.1 10 16.2V19.8C10 20.35 9.55 20.8 9 20.8H6.1C4.72 20.8 3.6 19.68 3.6 18.3V10.71C3.6 9.93 3.94 9.19 4.55 8.7L10.8 3.7Z"
        fill={fill}
        className="transition-colors duration-150"
      />
    </svg>
  );
}

function LibraryHeartGridIcon({ active }: { active: boolean }) {
  const fill = active ? 'var(--nav-active)' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id="sounder-lib-tray-mask">
          <rect width="24" height="24" fill="white" />
          <rect x="9.1" y="16.4" width="5.8" height="1.8" rx="0.9" fill="black" />
        </mask>
      </defs>
      <rect
        x="7.6"
        y="3.3"
        width="8.8"
        height="1.75"
        rx="0.875"
        fill={fill}
        className="transition-colors duration-150"
      />
      <rect
        x="5.7"
        y="6.15"
        width="12.6"
        height="1.9"
        rx="0.95"
        fill={fill}
        className="transition-colors duration-150"
      />
      <path
        d="M4.2 10.65C4.2 9.74 4.94 9 5.85 9H18.15C19.06 9 19.8 9.74 19.8 10.65L19.05 17.55C18.88 19.16 17.52 20.4 15.9 20.4H8.1C6.48 20.4 5.12 19.16 4.95 17.55L4.2 10.65Z"
        fill={fill}
        mask="url(#sounder-lib-tray-mask)"
        className="transition-colors duration-150"
      />
    </svg>
  );
}

function StatsCardNavIcon({ active }: { active: boolean }) {
  const fill = active ? 'var(--nav-active)' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <mask id="sounder-stats-pulse-mask">
          <rect width="24" height="24" fill="white" />
          <path
            d="M7 14.3L10.1 10.9L13.1 13.4L17 9.1"
            stroke="black"
            strokeWidth="2.15"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </mask>
      </defs>
      <rect
        x="3.4"
        y="3.4"
        width="17.2"
        height="17.2"
        rx="5.2"
        fill={fill}
        mask="url(#sounder-stats-pulse-mask)"
        className="transition-colors duration-150"
      />
    </svg>
  );
}

function SearchNavIcon({ active }: { active: boolean }) {
  const stroke = active ? 'var(--nav-active)' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle
        cx="10.8"
        cy="10.8"
        r="6.2"
        stroke={stroke}
        strokeWidth="2.65"
        className="transition-colors duration-150"
      />
      <path
        d="M15.6 15.6L20.1 20.1"
        stroke={stroke}
        strokeWidth="2.65"
        strokeLinecap="round"
        className="transition-colors duration-150"
      />
    </svg>
  );
}

function ControlPlayIcon({ isPlaying }: { isPlaying: boolean }) {
  if (isPlaying) {
    return (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="5" y="4.2" width="5" height="15.6" rx="2" fill="currentColor" />
        <rect x="14" y="4.2" width="5" height="15.6" rx="2" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.4 4.45C5.22 3.74 3.72 4.59 3.72 5.97V18.03C3.72 19.41 5.22 20.26 6.4 19.55L16.38 13.52C17.52 12.83 17.52 11.17 16.38 10.48L6.4 4.45Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ControlNextIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 24" fill="none" aria-hidden="true">
      <path
        d="M4.2 6.08C3.22 5.49 2 6.2 2 7.34V16.66C2 17.8 3.22 18.51 4.2 17.92L11.88 13.26C12.81 12.69 12.81 11.31 11.88 10.74L4.2 6.08Z"
        fill="currentColor"
      />
      <path
        d="M14.6 6.08C13.62 5.49 12.4 6.2 12.4 7.34V16.66C12.4 17.8 13.62 18.51 14.6 17.92L22.28 13.26C23.21 12.69 23.21 11.31 22.28 10.74L14.6 6.08Z"
        fill="currentColor"
      />
    </svg>
  );
}

function estimateAudioProfileForGenre(genre: string, _durationSec: number): Track['audioProfile'] {
  const g = genre.toLowerCase();
  const isHighEnergy = /rock|metal|punk|eletr|dance|house|techno|rap|hip-hop|funk/.test(g);
  const isDance = /pop|dance|funk|disco|house|hip-hop|r&b|city pop|samba/.test(g);
  const isMelancholic = /emo|blues|sad|goth|shoegaze|post-punk|slowcore|ballad|mpb/.test(g);
  const isCalm = /jazz|blues|clássic|classic|ambient|lo-fi|indie|mpb|folk|gospel/.test(g);

  return {
    energia: isHighEnergy ? 82 : isCalm ? 44 : 64,
    alegria: isMelancholic ? 34 : isDance ? 76 : isCalm ? 54 : 62,
    melancolia: isMelancholic ? 78 : isDance ? 24 : isCalm ? 54 : 36,
    dancabilidade: isDance ? 80 : isHighEnergy ? 62 : 48,
    atmosfera: isCalm || isMelancholic ? 74 : isHighEnergy ? 32 : 52,
  };
}

function isTrackFolderBlacklisted(
  folderName: string | undefined,
  ignoredFolders: string[] | undefined
): boolean {
  if (!ignoredFolders || ignoredFolders.length === 0) return false;
  const resolved = (folderName?.trim() || 'Biblioteca Local').toLowerCase();
  const segments = resolved.split(/[\\/]+/).filter(Boolean);
  return ignoredFolders.some((rawRule) => {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) return false;
    if (resolved === rule) return true;
    if (segments.some((seg) => seg === rule)) return true;
    return resolved.includes(rule);
  });
}

function normalizeFadeSeconds(raw: unknown): 0 | 2 | 4 | 6 | 8 {
  if (raw === 0 || raw === 2 || raw === 4 || raw === 6 || raw === 8) return raw;
  if (raw === 3) return 4;
  return 0;
}

export default function App() {
  return (
    <SheetDepthProvider>
      <AppShell />
    </SheetDepthProvider>
  );
}

function AppShell() {
  const activeSheetCount = useSheetDepthCount();
  const saved = useMemo(() => loadSavedLibrary(), []);

  // Zero fake preloaded songs — starts cleanly with user's persisted library (or empty)
  const [rawTracks, setTracks] = useState<Track[]>(() => saved?.tracks ?? []);
  // Referência estável: mudanças só em `localObjectUrl` (resolver URL/pré-carregar) NÃO
  // recriam o array — evita reordenar a biblioteca, recalcular stats, regravar o DB, etc.
  const tracks = useStableTracks(rawTracks);
  const [events, setEvents] = useState<ListeningEvent[]>(() => saved?.events ?? []);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>(
    () => saved?.diaryEntries ?? []
  );
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() => saved?.playlists ?? []);
  const [profileBannerUrl, setProfileBannerUrl] = useState<string | null>(
    () => saved?.profileBannerUrl ?? null
  );
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(true);
  const [settings, setSettings] = useState<AppSettings>(() => {
    let persistedLang: 'pt' | 'en' | undefined;
    let persistedTheme: 'dark' | 'light' | undefined;
    try {
      const l = window.localStorage.getItem('sounder_pref_language');
      if (l === 'pt' || l === 'en') persistedLang = l;
      const t = window.localStorage.getItem('sounder_pref_theme');
      if (t === 'dark' || t === 'light') persistedTheme = t;
    } catch {
      // ignore
    }
    return {
      foldersCount: saved?.settings?.foldersCount ?? 0,
      autoUpdate: saved?.settings?.autoUpdate ?? true,
      fadeSeconds: normalizeFadeSeconds(saved?.settings?.fadeSeconds),
      gaplessPlayback: saved?.settings?.gaplessPlayback ?? true,
      hiResDirectMode: saved?.settings?.hiResDirectMode ?? true,
      autoPlayOnBluetoothConnect: saved?.settings?.autoPlayOnBluetoothConnect ?? false,
      replayGain: saved?.settings?.replayGain ?? true,
      theme: persistedTheme ?? saved?.settings?.theme ?? 'dark',
      hapticsEnabled: saved?.settings?.hapticsEnabled ?? isHapticsEnabled(),
      language: persistedLang ?? saved?.settings?.language ?? 'en',
      playCountThresholdPct: saved?.settings?.playCountThresholdPct ?? 90,
      ignoredFolders: saved?.settings?.ignoredFolders ?? [],
      minTrackDurationSec: saved?.settings?.minTrackDurationSec ?? 0,
    };
  });
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const [eqState, setEqState] = useState<EqualizerState>(
    () => saved?.equalizer ?? DEFAULT_EQUALIZER_STATE
  );
  const [showLaunchSplash, setShowLaunchSplash] = useState<boolean>(true);
  const showLaunchSplashRef = useRef(true);
  showLaunchSplashRef.current = showLaunchSplash;
  const [showWhatsNew, setShowWhatsNew] = useState<boolean>(false);
  const [billing, setBilling] = useState<BillingState>(() => getBillingState());
  const [paywallOpen, setPaywallOpen] = useState<boolean>(false);
  const [isDraggingIsland, setIsDraggingIsland] = useState<boolean>(false);

  // Toast feedback banner (for saved dynamic house playlists & quick actions)
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((next: Omit<ToastState, 'id'>, durationMs = 3400) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ ...next, id: Date.now() });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Keep haptics utility synchronized with persisted settings
  useEffect(() => {
    if (settings.hapticsEnabled !== undefined) {
      setHapticsEnabled(settings.hapticsEnabled);
    }
  }, [settings.hapticsEnabled]);

  useEffect(() => {
    const unsub = subscribeBillingState(setBilling);
    void initializeBilling();
    return unsub;
  }, []);

  const handleOpenPaywall = useCallback(() => setPaywallOpen(true), []);

  const activeTheme = settings.theme ?? 'dark';
  const activeLanguage = settings.language ?? 'en';
  const languageRef = useRef(activeLanguage);
  languageRef.current = activeLanguage;
  const i18nValue = useMemo(() => createI18nValue(activeLanguage), [activeLanguage]);

  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme;
    document.documentElement.lang = activeLanguage === 'en' ? 'en' : 'pt-BR';
    try {
      window.localStorage.setItem('sounder_pref_theme', activeTheme);
      window.localStorage.setItem('sounder_pref_language', activeLanguage);
    } catch {
      // ignore
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', activeTheme === 'light' ? '#F4F5FA' : '#0A0A0E');
    }
  }, [activeTheme, activeLanguage]);

  const [importingProgress, setImportingProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const importingProgressRef = useRef(importingProgress);
  importingProgressRef.current = importingProgress;
  const [fetchingLyricsTrackId, setFetchingLyricsTrackId] = useState<string | null>(null);
  const [queueToast, setQueueToast] = useState<string | null>(null);
  const queueToastTimerRef = useRef<number | null>(null);

  // Android Navigation Stack (opens directly on Home after launch splash)
  const [navStack, setNavStack] = useState<AppScreen[]>(() => [{ type: 'home' }]);
  const currentScreen = navStack[navStack.length - 1];
  // The player is an overlay: everything else renders the screen underneath it
  const baseScreen: AppScreen =
    currentScreen.type === 'player'
      ? [...navStack].reverse().find((s) => s.type !== 'player') ?? { type: 'home' }
      : currentScreen;
  const currentScreenRef = useRef<AppScreen>(currentScreen);
  currentScreenRef.current = currentScreen;
  const navStackRef = useRef<AppScreen[]>(navStack);
  navStackRef.current = navStack;

  // Preserves Search tab's inner detail stack (e.g. opened artist/album) across tab switches
  const searchSavedStackRef = useRef<AppScreen[] | null>(null);
  const searchSavedDetailScrollRef = useRef<number>(0);
  const restoringSearchDetailRef = useRef<boolean>(false);

  // Keep-alive mount registry for the 4 root tabs (lazily mounted on first visit, never destroyed)
  const [visitedRootTabs, setVisitedRootTabs] = useState<Record<RootTabKey, boolean>>(() => ({
    home: true,
    library: false,
    'stats-overview': false,
    search: false,
  }));

  // Deep-link sync payloads for kept-alive root tabs
  const [libraryTabReq, setLibraryTabReq] = useState<{
    id: number;
    initialTab?: 'Músicas' | 'Álbuns' | 'Artistas' | 'Pastas' | 'Playlist' | 'Gêneros';
    genreFilter?: string;
  }>({ id: 0 });
  const [statsTabReq, setStatsTabReq] = useState<{
    id: number;
    initialTab?: StatsSectionTab;
    initialDateKey?: string;
  }>({ id: 0 });
  const [searchTabReq, setSearchTabReq] = useState<{
    id: number;
    initialQuery?: string;
  }>({ id: 0 });

  // Independent scroll containers & saved scroll positions for each keep-alive root tab + detail overlay
  const viewportSwipeRef = useRef<HTMLDivElement | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const libraryFastScrollRef = useRef<HTMLDivElement | null>(null);
  const tabScrollRefs = useRef<Record<RootTabKey, HTMLDivElement | null>>({
    home: null,
    library: null,
    'stats-overview': null,
    search: null,
  });
  // Remembers a tab's scroll offset at most once per frame, read inside rAF: reading scrollTop
  // in every scroll event forced a synchronous layout while reveals/animations were pending.
  const pendingTabScrollRef = useRef<Map<RootTabKey, HTMLElement>>(new Map());
  const tabScrollRafRef = useRef(0);
  const rememberTabScroll = useCallback((key: RootTabKey, el: HTMLElement) => {
    pendingTabScrollRef.current.set(key, el);
    if (tabScrollRafRef.current) return;
    tabScrollRafRef.current = requestAnimationFrame(() => {
      tabScrollRafRef.current = 0;
      pendingTabScrollRef.current.forEach((node, k) => {
        // A tab switched away from in the meantime is display:none (scrollTop 0): keep its value
        if (currentScreenRef.current.type === k) tabScrollPositions.current[k] = node.scrollTop;
      });
      pendingTabScrollRef.current.clear();
    });
  }, []);
  const tabScrollPositions = useRef<Record<RootTabKey, number>>({
    home: 0,
    library: 0,
    'stats-overview': 0,
    search: 0,
  });

  // 100% GPU directional slide state when switching between keep-alive root tabs
  const lastActiveRootTabRef = useRef<RootTabKey>('home');
  // Which tab slides in/out, derived in the same render that switches tabs. It used to be set
  // from a layout effect, which forced a second synchronous render of the whole App (~40ms on
  // slow phones) on every switch, plus a third one 230ms later to clear it. The finished
  // animation classes can simply stay until the next switch (fill-mode both = final state).
  const tabTransitionRef = useRef<{
    entering: RootTabKey | null;
    exiting: RootTabKey | null;
    dir: 1 | -1;
    forScreen: AppScreen | null;
  }>({ entering: null, exiting: null, dir: 1, forScreen: null });
  if (isRootTabType(baseScreen.type) && tabTransitionRef.current.forScreen !== baseScreen) {
    const key = baseScreen.type;
    const prevTab = lastActiveRootTabRef.current;
    if (prevTab !== key) {
      const order: Record<RootTabKey, number> = { home: 0, library: 1, 'stats-overview': 2, search: 3 };
      tabTransitionRef.current = {
        entering: key,
        exiting: prevTab,
        dir: order[key] > order[prevTab] ? 1 : -1,
        forScreen: baseScreen,
      };
      lastActiveRootTabRef.current = key;
    } else {
      tabTransitionRef.current = { ...tabTransitionRef.current, forScreen: baseScreen };
    }
  }
  const tabTransition = tabTransitionRef.current;

  // Mark root tab as visited once activated so it stays mounted in keep-alive
  useEffect(() => {
    if (isRootTabType(currentScreen.type)) {
      const key = currentScreen.type;
      setVisitedRootTabs((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    }
  }, [currentScreen.type]);

  // Synchronously restore saved scrollTop before browser paint & trigger directional GPU tab slide
  useLayoutEffect(() => {
    if (isRootTabType(baseScreen.type)) {
      const key = baseScreen.type;
      // Parked tabs keep their layout and scroll offset (see .root-tab-parked), so this is
      // normally a no-op; only write when it differs, a write would force a layout.
      const el = tabScrollRefs.current[key];
      const savedTop = tabScrollPositions.current[key];
      if (el && savedTop > 0 && Math.abs(el.scrollTop - savedTop) > 1) {
        el.scrollTop = savedTop;
      }
    } else if (detailScrollRef.current) {
      if (restoringSearchDetailRef.current) {
        restoringSearchDetailRef.current = false;
        detailScrollRef.current.scrollTop = searchSavedDetailScrollRef.current;
      } else {
        detailScrollRef.current.scrollTop = 0;
      }
    }
  }, [baseScreen]);

  // When a tab's exit slide ends, move it off screen right away (no React render needed): an
  // invisible exited tab still counts as on screen, so its looping animations would keep running.
  // React rewrites the className on the next switch anyway.
  const parkExitedRootTab = useCallback((e: React.AnimationEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (e.target !== el) return;
    if (el.classList.contains('tab-exit-to-left') || el.classList.contains('tab-exit-to-right')) {
      el.classList.remove('tab-exit-to-left', 'tab-exit-to-right', 'block');
      el.classList.add('root-tab-parked');
    }
  }, []);
  const getRootTabClass = (key: RootTabKey): string => {
    const base = 'screen-scroll absolute inset-0 overflow-y-auto no-scrollbar pt-[env(safe-area-inset-top,0px)]';
    if (baseScreen.type === key) {
      if (tabTransition.entering === key) {
        return `${base} block z-10 ${
          tabTransition.dir === 1 ? 'tab-enter-from-right' : 'tab-enter-from-left'
        }`;
      }
      return `${base} block z-10`;
    }
    if (tabTransition.exiting === key && isRootTabType(baseScreen.type)) {
      return `${base} block z-0 ${
        tabTransition.dir === 1 ? 'tab-exit-to-left' : 'tab-exit-to-right'
      }`;
    }
    // Not display:none: that threw away the tab's styles and layout, so every switch rebuilt
    // the whole tab (~150ms on slow phones). Parked tabs stay rendered, moved out of the
    // viewport: nothing is painted and no touch can reach them.
    return `${base} root-tab-parked`;
  };

  // Hidden file & folder import inputs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const initialLastPlaybackRef = useRef<LastPlaybackSnapshot | null>(loadLastPlayback());
  const pendingRestoreSeekRef = useRef<{ trackId: string; sec: number } | null>(
    initialLastPlaybackRef.current && initialLastPlaybackRef.current.positionSec > 1
      ? {
          trackId: initialLastPlaybackRef.current.trackId,
          sec: initialLastPlaybackRef.current.positionSec,
        }
      : null
  );

  // Playback state (restores last played track if still in library)
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(() => {
    const lastId = initialLastPlaybackRef.current?.trackId;
    if (lastId && saved?.tracks?.some((t) => t.id === lastId)) {
      return lastId;
    }
    return lastId ?? saved?.tracks?.[0]?.id ?? null;
  });
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [duration, setDuration] = useState<number>(0);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeatOne, setRepeatOne] = useState<boolean>(false);
  const repeatOneRef = useRef<boolean>(false);
  repeatOneRef.current = repeatOne;
  const [playbackQueueIds, setPlaybackQueueIds] = useState<string[] | null>(
    () => initialLastPlaybackRef.current?.queueIds ?? null
  );
  const [playerIslandMode, setPlayerIslandMode] = useState<PlayerIslandMode>(null);
  const [contextMenuTrackId, setContextMenuTrackId] = useState<string | null>(null);
  const [rewindPeriod, setRewindPeriod] = useState<RewindPeriod | null>(null);
  const openRewind = useCallback((period: RewindPeriod) => {
    markRewindSeen(rewindPeriodId(period));
    setRewindPeriod(period);
  }, []);

  const playerIslandModeRef = useRef<PlayerIslandMode>(playerIslandMode);
  playerIslandModeRef.current = playerIslandMode;
  const contextMenuTrackIdRef = useRef<string | null>(contextMenuTrackId);
  contextMenuTrackIdRef.current = contextMenuTrackId;

  const availableFolders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tracks) {
      const name = t.folderName?.trim() || 'Biblioteca Local';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
  }, [tracks]);

  const visibleTracks = useMemo(() => {
    const ignored = settings.ignoredFolders ?? [];
    const minDur = settings.minTrackDurationSec ?? 0;
    const excludedFormats = new Set(settings.excludedFormats ?? []);
    if (ignored.length === 0 && minDur <= 0 && excludedFormats.size === 0) return tracks;
    return tracks.filter((t) => {
      if (ignored.length > 0 && isTrackFolderBlacklisted(t.folderName, ignored)) {
        return false;
      }
      if (excludedFormats.size > 0 && excludedFormats.has(trackLibraryFormat(t))) {
        return false;
      }
      if (minDur > 0 && t.durationSec > 0 && t.durationSec < minDur) {
        return false;
      }
      return true;
    });
  }, [tracks, settings.ignoredFolders, settings.minTrackDurationSec, settings.excludedFormats]);

  const hiddenByFilterCount = Math.max(0, tracks.length - visibleTracks.length);

  const contextMenuTrack = useMemo(
    () => (contextMenuTrackId ? tracks.find((t) => t.id === contextMenuTrackId) ?? null : null),
    [tracks, contextMenuTrackId]
  );

  const currentTrackBase = useMemo(
    () =>
      visibleTracks.find((t) => t.id === currentTrackId) ??
      tracks.find((t) => t.id === currentTrackId) ??
      visibleTracks[0] ??
      tracks[0] ??
      null,
    [visibleTracks, tracks, currentTrackId]
  );
  const currentTrackRawUrl = useMemo(
    () =>
      currentTrackBase
        ? rawTracks.find((t) => t.id === currentTrackBase.id)?.localObjectUrl
        : undefined,
    [rawTracks, currentTrackBase]
  );
  const currentTrack = useMemo(
    () =>
      currentTrackBase && currentTrackRawUrl !== currentTrackBase.localObjectUrl
        ? { ...currentTrackBase, localObjectUrl: currentTrackRawUrl }
        : currentTrackBase,
    [currentTrackBase, currentTrackRawUrl]
  );

  // Active playback queue: follows the displayed list order (defaults to Músicas A-Z order)
  const activeQueue = useMemo(() => {
    const defaultSorted = [...visibleTracks].sort((a, b) => PT_COLLATOR.compare(a.title, b.title));
    if (!playbackQueueIds || playbackQueueIds.length === 0) {
      return defaultSorted;
    }
    const byId = new Map(visibleTracks.map((t) => [t.id, t]));
    const resolved = playbackQueueIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
    return resolved.length > 0 ? resolved : defaultSorted;
  }, [visibleTracks, playbackQueueIds]);

  const [analysisTick, setAnalysisTick] = useState(0);
  useEffect(() => {
    // Background analysis finishes a track every few seconds; recomputing all stats for each
    // one stalled the main thread (~200ms) mid-gesture. Batch updates and wait for a quiet UI.
    let timer: number | null = null;
    let cancelled = false;
    const onUpdated = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        void waitForUiQuiet(1500, 60000).then(() => {
          timer = null;
          if (!cancelled) setAnalysisTick((n) => n + 1);
        });
      }, 12000);
    };
    window.addEventListener('sounder-audio-analysis-updated', onUpdated);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('sounder-audio-analysis-updated', onUpdated);
    };
  }, []);

  const [dayRolloverKey, setDayRolloverKey] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  });
  useEffect(() => {
    const syncDay = () => {
      const now = new Date();
      const next = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
      setDayRolloverKey((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncDay, 60_000);
    document.addEventListener('visibilitychange', syncDay);
    window.addEventListener('focus', syncDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncDay);
      window.removeEventListener('focus', syncDay);
    };
  }, []);

  // Instant Cold Start: for small libraries compute synchronously; for large (3,000+) libraries
  // render the initial UI/queue immediately on frame 1 and hydrate stats right after first paint.
  const shouldDeferInitialStatsRef = useRef<boolean>(
    visibleTracks.length > 250 || events.length > 400
  );
  const [stats, setStats] = useState<FullListeningStats>(() =>
    shouldDeferInitialStatsRef.current
      ? computeFullStats([], [], [], activeLanguage)
      : computeFullStats(visibleTracks, events, diaryEntries, activeLanguage)
  );
  const isFirstStatsEffectRef = useRef(true);
  const prevLangRef = useRef(activeLanguage);
  useEffect(() => {
    if (isFirstStatsEffectRef.current) {
      isFirstStatsEffectRef.current = false;
      if (!shouldDeferInitialStatsRef.current) {
        return;
      }
      let cancelIdle: (() => void) | null = null;
      const raf = window.requestAnimationFrame(() => {
        cancelIdle = scheduleIdleWork(() => {
          const nextStats = computeFullStats(visibleTracks, events, diaryEntries, activeLanguage);
          startTransition(() => {
            setStats(nextStats);
          });
        }, 180);
      });
      return () => {
        window.cancelAnimationFrame(raf);
        cancelIdle?.();
      };
    }
    if (prevLangRef.current !== activeLanguage) {
      prevLangRef.current = activeLanguage;
      setStats(computeFullStats(visibleTracks, events, diaryEntries, activeLanguage));
      return;
    }
    // A full stats pass takes 100ms+ on slow phones: never start it mid-gesture or mid-morph
    let cancelIdle: (() => void) | null = null;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      if (isUiBusy(900)) {
        cancelIdle = scheduleIdleWork(run, 700);
        return;
      }
      const nextStats = computeFullStats(visibleTracks, events, diaryEntries, activeLanguage);
      startTransition(() => {
        setStats(nextStats);
      });
    };
    cancelIdle = scheduleIdleWork(run, 600);
    return () => {
      cancelled = true;
      cancelIdle?.();
    };
  }, [visibleTracks, events, diaryEntries, activeLanguage, analysisTick, dayRolloverKey]);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  // One-time move of covers stored inline as base64 (older imports) into files: the saved
  // library carried ~100KB of base64 per song, copied on the main thread on every save.
  // Runs in the background while the UI is quiet, one file per album.
  const hasAnyTracks = tracks.length > 0;
  const coverMigrationDoneRef = useRef(false);
  useEffect(() => {
    if (!hasAnyTracks || coverMigrationDoneRef.current || !canStoreCoverFiles()) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const inline = tracksRef.current.filter((t) => isInlineCover(t.coverUrl));
      if (inline.length === 0) {
        coverMigrationDoneRef.current = true;
        return;
      }
      // Same album + same size = same picture; send each distinct cover once
      const groupKey = (t: Track) => `${t.albumId}|${t.coverUrl.length}`;
      const representative = new Map<string, string>();
      for (const t of inline) if (!representative.has(groupKey(t))) representative.set(groupKey(t), t.coverUrl);
      const fileByGroup = new Map<string, string>();
      for (const [key, dataUrl] of representative) {
        if (cancelled) return;
        await waitForUiQuiet(800, 20000);
        const fileUrl = await storeCoverFileNative(dataUrl);
        if (fileUrl) fileByGroup.set(key, fileUrl);
      }
      if (cancelled) return;
      coverMigrationDoneRef.current = true;
      if (fileByGroup.size === 0) return;
      await waitForUiQuiet(800, 20000);
      startTransition(() => {
        setTracks((prev) =>
          prev.map((t) => {
            if (!isInlineCover(t.coverUrl)) return t;
            const fileUrl = fileByGroup.get(groupKey(t));
            return fileUrl ? { ...t, coverUrl: fileUrl } : t;
          })
        );
      });
    }, 6000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hasAnyTracks]);
  const visibleTracksRef = useRef(visibleTracks);
  visibleTracksRef.current = visibleTracks;
  const activeQueueRef = useRef(activeQueue);
  activeQueueRef.current = activeQueue;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const recordedPlaySessionRef = useRef<string | null>(null);
  const recordedOutcomeSessionRef = useRef<string | null>(null);
  /**
   * Native completions already handled through the auto-advance event. The playback snapshot
   * read when the app comes back lists the same completions again: each one is counted once.
   */
  const completionsSeenByEventRef = useRef(new Map<string, number>());
  const loadedTrackIdRef = useRef<string | null>(null);

  // Dynamic Playlists ("Sugestão da casa") — generated asynchronously on idle frames
  // and refreshed automatically whenever calendar day or time-of-day window rolls over.
  const [dynamicPlaylists, setDynamicPlaylists] = useState<DynamicPlaylist[]>([]);
  // Today's "how are you?" playlist: first card of the Playlist da casa until the day ends
  const [moodPlaylist, setMoodPlaylist] = useState<DynamicPlaylist | null>(() => loadMoodPlaylist()?.playlist ?? null);
  const [moodSheetOpen, setMoodSheetOpen] = useState(false);
  const openMoodCheckIn = useCallback(() => setMoodSheetOpen(true), []);
  const closeMoodCheckIn = useCallback(() => setMoodSheetOpen(false), []);
  const [dynamicRefreshSeed, setDynamicRefreshSeed] = useState(0);
  const [dynamicTimeKey, setDynamicTimeKey] = useState(
    () => `${toLocalDateKey(new Date())}:${getCurrentTimeSlot()}`
  );

  useEffect(() => {
    const checkRollover = () => {
      const nextKey = `${toLocalDateKey(new Date())}:${getCurrentTimeSlot()}`;
      setDynamicTimeKey((prev) => (prev === nextKey ? prev : nextKey));
    };
    const interval = window.setInterval(checkRollover, 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkRollover();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (visibleTracks.length < 4) {
      setDynamicPlaylists([]);
      return;
    }
    let cancelled = false;
    const cancelIdle = scheduleIdleWork(() => {
      if (cancelled) return;
      const next = getDynamicPlaylistsWithCache(visibleTracks, events, {
        refreshSeed: dynamicRefreshSeed,
        forceRefresh: dynamicRefreshSeed > 0,
      });
      if (!cancelled) {
        startTransition(() => {
          setDynamicPlaylists(next);
        });
      }
      // Behind the launch splash there is nothing to keep smooth: be ready when it leaves
    }, showLaunchSplashRef.current ? 60 : 650);
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [visibleTracks, events, dynamicTimeKey, dynamicRefreshSeed]);

  // A mood belongs to the day it was felt: the check-in playlist leaves when the day changes
  useEffect(() => {
    setMoodPlaylist((prev) => (prev && prev.dateKey !== toLocalDateKey(new Date()) ? null : prev));
  }, [dynamicTimeKey]);
  const housePlaylists = useMemo(
    () =>
      moodPlaylist
        ? [moodPlaylist, ...dynamicPlaylists.filter((p) => p.id !== moodPlaylist.id)]
        : dynamicPlaylists,
    [moodPlaylist, dynamicPlaylists]
  );
  const handleMoodPlaylistReady = useCallback((pl: DynamicPlaylist, choice: MoodChoice) => {
    setMoodPlaylist(pl);
    saveMoodPlaylist({ playlist: pl, choice });
  }, []);

  const handleRefreshDynamicPlaylists = useCallback(() => {
    setDynamicRefreshSeed((s) => s + 1);
  }, []);

  // Auto-collapse morphed island whenever leaving Player screen
  useEffect(() => {
    if (currentScreen.type !== 'player' && playerIslandMode !== null) {
      setPlayerIslandMode(null);
    }
  }, [currentScreen.type, playerIslandMode]);

  /** True once the saved library was read from IndexedDB (saving waits for it). */
  const libraryHydratedRef = useRef(false);
  /** Same moment, for the launch splash: it leaves with the songs already on screen. */
  const [libraryReady, setLibraryReady] = useState(false);
  /** Details of why the saved library could not be read */
  const [libraryLoadError, setLibraryLoadError] = useState<string | null>(null);

  // Defer IndexedDB library hydration & manual tag overrides until after first paint frame.
  // A hidden page (background tab, app started without a visible screen) gets no animation
  // frames, so a timer starts the load too.
  useEffect(() => {
    let cancelled = false;
    let cancelIdle: (() => void) | null = null;
    let started = false;
    const start = () => {
      if (started || cancelled) return;
      started = true;
      cancelIdle = scheduleIdleWork(() => {
        if (cancelled) return;
        void Promise.all([
          loadLibraryStateFromDb<SavedLibraryState>(),
          loadAllManualTagOverrides(),
        ]).then(([dbState, overrides]) => {
          if (cancelled) return;
          // First launch ever (or closed halfway through it): the intro is behind the splash
          if (
            tracksRef.current.length === 0 &&
            (!dbState || (dbState.hasCompletedOnboarding === false && !dbState.tracks?.length))
          ) {
            setHasCompletedOnboarding(false);
            setNavStack([{ type: 'onboarding' }]);
          }
          setLibraryReady(true);
          // Months the Rewind archive doesn't have yet come from the saved history (once)
          backfillRewindArchive(dbState?.events ?? []);
          if (dbState?.tracks?.length && tracksRef.current.length === 0) {
        const saved = dropRepeatedFiles(
          dbState.tracks,
          new Set([
            ...(dbState.events ?? []).map((e) => e.trackId),
            ...(dbState.playlists ?? []).flatMap((p) => p.trackIds),
          ])
        );
        const hydrated = overrides.size > 0 ? saved.map((t) => applyManualOverrideIfPresent(t)) : saved;
        setTracks(hydrated);
        const preferredId = initialLastPlaybackRef.current?.trackId ?? dbState.lastTrackId ?? null;
        const preferredTrack = preferredId ? hydrated.find((t) => t.id === preferredId) : null;
        if (preferredTrack) {
          setCurrentTrackId(preferredTrack.id);
          const restorePos =
            initialLastPlaybackRef.current?.trackId === preferredTrack.id
              ? initialLastPlaybackRef.current.positionSec
              : (dbState.lastPositionSec ?? 0);
          if (restorePos > 1) {
            pendingRestoreSeekRef.current = { trackId: preferredTrack.id, sec: restorePos };
          }
        } else if (!currentTrackRef.current && hydrated[0]) {
          setCurrentTrackId(hydrated[0].id);
        }
        if (!initialLastPlaybackRef.current?.queueIds && dbState.lastQueueIds?.length) {
          setPlaybackQueueIds(dbState.lastQueueIds);
        }
      } else if (overrides.size > 0 && tracksRef.current.length > 0) {
        setTracks((prev) => {
          let changed = false;
          const next = prev.map((t) => {
            const patched = applyManualOverrideIfPresent(t);
            if (patched !== t) changed = true;
            return patched;
          });
          return changed ? next : prev;
        });
      }
      if (!dbState) {
        libraryHydratedRef.current = true;
        return;
      }
      if (dbState.events?.length) setEvents((prev) => (prev.length === 0 ? dbState.events : prev));
      if (dbState.diaryEntries?.length) {
        setDiaryEntries((prev) => (prev.length === 0 ? dbState.diaryEntries : prev));
      }
      if (dbState.playlists?.length) {
        setPlaylists((prev) => (prev.length === 0 ? dbState.playlists! : prev));
      }
      if (dbState.profileBannerUrl) {
        setProfileBannerUrl((prev) => prev ?? dbState.profileBannerUrl ?? null);
      }
      if (dbState.hasCompletedOnboarding) {
        setHasCompletedOnboarding(true);
        setNavStack((prev) =>
          prev.length === 1 && prev[0].type === 'onboarding' ? [{ type: 'home' }] : prev
        );
      }
      if (dbState.equalizer) setEqState(dbState.equalizer);
      if (dbState.settings) {
        setSettings((prev) => ({
          ...prev,
          ...dbState.settings,
          fadeSeconds: normalizeFadeSeconds(dbState.settings.fadeSeconds ?? prev.fadeSeconds),
          gaplessPlayback: dbState.settings.gaplessPlayback ?? prev.gaplessPlayback ?? true,
          hiResDirectMode: dbState.settings.hiResDirectMode ?? prev.hiResDirectMode ?? true,
          autoPlayOnBluetoothConnect:
            dbState.settings.autoPlayOnBluetoothConnect ?? prev.autoPlayOnBluetoothConnect ?? false,
          playCountThresholdPct:
            dbState.settings.playCountThresholdPct ?? prev.playCountThresholdPct ?? 90,
          ignoredFolders: dbState.settings.ignoredFolders ?? prev.ignoredFolders ?? [],
          minTrackDurationSec:
            dbState.settings.minTrackDurationSec ?? prev.minTrackDurationSec ?? 0,
          language:
            (() => {
              try {
                const l = window.localStorage.getItem('sounder_pref_language');
                if (l === 'pt' || l === 'en') return l;
              } catch {
                // ignore
              }
              return dbState.settings.language ?? prev.language ?? 'pt';
            })(),
        }));
      }
          // Last: if anything above fails, saving stays off and the saved library is not replaced
          libraryHydratedRef.current = true;
        }).catch((error: unknown) => {
          // Could not read the saved library: keep saving off for this session rather than
          // replace it with what is in memory
          if (cancelled) return;
          console.error('Could not open the saved library', error);
          setLibraryLoadError(error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error));
          setLibraryReady(true);
        });
      }, 240);
    };
    const raf = window.requestAnimationFrame(start);
    const fallback = window.setTimeout(start, 700);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      window.clearTimeout(fallback);
      cancelIdle?.();
    };
  }, []);

  // Lightweight 12s mid-track audio slice analysis (BPM/energy/brightness) cached in localStorage
  useEffect(() => {
    if (!currentTrack?.id || !currentTrack.localObjectUrl) return;
    const trackId = currentTrack.id;
    const url = currentTrack.localObjectUrl;
    let cancelIdle: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelIdle = scheduleIdleWork(() => {
        void analyzeTrackAudioSlice(trackId, url);
      }, 4000);
    }, 6000);
    return () => {
      window.clearTimeout(timer);
      cancelIdle?.();
    };
  }, [currentTrack?.id, currentTrack?.localObjectUrl]);

  // Background analysis of the rest of the library (one track at a time, idle-only), so the
  // Musical Radar and mood follow each song's real sound instead of a per-genre guess
  useEffect(() => {
    return startBackgroundAudioAnalysis({
      getTracks: () =>
        // On Android each analysis copies the file into the app cache: limit it to played tracks
        isNativeAndroidApp() ? tracksRef.current.filter((t) => t.plays > 0) : tracksRef.current,
      resolveUrl: async (track) => {
        if (track.localObjectUrl && !track.localObjectUrl.endsWith('.audio')) return { url: track.localObjectUrl };
        if (track.nativeUri) {
          const url = await prepareNativeAudioUrl(track.nativeUri, track.id, track.formatLabel);
          return url ? { url } : null;
        }
        const blob = await loadAudioBlob(track.id);
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        return { url, release: () => URL.revokeObjectURL(url) };
      },
    });
  }, []);

  const playerAmbientPalette = useCoverAmbientPalette(
    currentTrack?.coverUrl ?? '',
    currentTrack?.accentColor ?? '#A1A1AA'
  );

  // Lazily hydrate currentTrack's audio URL from native Android URI or IndexedDB when needed
  useEffect(() => {
    if (!currentTrack) return;
    const isStaleLegacyAudioUrl = Boolean(
      currentTrack.nativeUri && currentTrack.localObjectUrl?.endsWith('.audio')
    );

    if (currentTrack.localObjectUrl && !isStaleLegacyAudioUrl) {
      if (loadedTrackIdRef.current !== currentTrack.id) {
        loadedTrackIdRef.current = currentTrack.id;
        setDuration(currentTrack.durationSec);
        soundEngine.loadTrack(currentTrack, false);
        const pending = pendingRestoreSeekRef.current;
        if (pending && pending.trackId === currentTrack.id) {
          pendingRestoreSeekRef.current = null;
          soundEngine.seek(Math.min(Math.max(0, currentTrack.durationSec - 1), pending.sec));
        }
      }
      return;
    }

    let cancelled = false;
    const resolveUrl = async () => {
      if (currentTrack.nativeUri) {
        const nativeUrl = await prepareNativeAudioUrl(
          currentTrack.nativeUri,
          currentTrack.id,
          currentTrack.formatLabel
        );
        if (!cancelled) {
          if (nativeUrl) {
            setTracks((prev) =>
              prev.map((t) =>
                t.id === currentTrack.id ? { ...t, localObjectUrl: nativeUrl } : t
              )
            );
          } else if (loadedTrackIdRef.current !== currentTrack.id) {
            loadedTrackIdRef.current = currentTrack.id;
            setDuration(currentTrack.durationSec);
            soundEngine.loadTrack({ ...currentTrack, localObjectUrl: undefined }, false);
            const pending = pendingRestoreSeekRef.current;
            if (pending && pending.trackId === currentTrack.id) {
              pendingRestoreSeekRef.current = null;
              soundEngine.seek(Math.min(Math.max(0, currentTrack.durationSec - 1), pending.sec));
            }
          }
          return;
        }
      }
      const blob = await loadAudioBlob(currentTrack.id);
      if (!cancelled && blob) {
        const url = URL.createObjectURL(blob);
        setTracks((prev) =>
          prev.map((t) => (t.id === currentTrack.id ? { ...t, localObjectUrl: url } : t))
        );
      }
    };
    void resolveUrl();
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  // Update Android native Media Notification & AudioFocus whenever track or playstate changes
  useEffect(() => {
    if (!currentTrack) return;
    let abandonTimer: number | null = null;
    if (isPlaying && isNativeAndroidApp()) {
      void requestAudioFocusNative();
    } else if (!isPlaying && isNativeAndroidApp()) {
      // Debounce abandoning focus so track-to-track transitions while screen-off never drop focus
      if (!pausedByAudioFocusRef.current) {
        abandonTimer = window.setTimeout(() => {
          if (!soundEngine.isPlaying() && !pausedByAudioFocusRef.current) {
            abandonAudioFocusNative();
          }
        }, 1800);
      }
    }
    updateNativeMediaNotification({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      coverDataUrl: currentTrack.coverUrl,
      isPlaying,
      durationSec: currentTrack.durationSec,
      positionSec: soundEngine.getCurrentTime(),
    });
    return () => {
      if (abandonTimer !== null) {
        window.clearTimeout(abandonTimer);
      }
    };
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.album,
    currentTrack?.coverUrl,
    currentTrack?.durationSec,
    isPlaying,
  ]);

  // Automatically upgrade legacy low-res (<620px) embedded Android covers to maximum quality on playback
  const upgradedCoverKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!currentTrack?.nativeUri || !isNativeAndroidApp()) return;
    const upgradeKey = currentTrack.albumId || currentTrack.id;
    if (upgradedCoverKeysRef.current.has(upgradeKey)) return;

    let cancelled = false;
    const tryUpgrade = async () => {
      const existingUrl = currentTrack.coverUrl?.trim() ?? '';
      let needsUpgrade = !existingUrl;
      if (!needsUpgrade) {
        needsUpgrade = await new Promise<boolean>((resolve) => {
          const probe = new Image();
          probe.onload = () =>
            resolve(Math.max(probe.naturalWidth, probe.naturalHeight) < 620);
          probe.onerror = () => resolve(true);
          probe.src = existingUrl;
        });
      }
      upgradedCoverKeysRef.current.add(upgradeKey);
      if (!needsUpgrade || cancelled) return;

      const hiResUrl = await extractNativeHighResCover(currentTrack.nativeUri!);
      if (cancelled || !hiResUrl || hiResUrl === existingUrl) return;

      const targetAlbumId = currentTrack.albumId;
      const targetTrackId = currentTrack.id;
      startTransition(() => {
        setTracks((prev) =>
          prev.map((t) =>
            t.id === targetTrackId || (targetAlbumId && t.albumId === targetAlbumId)
              ? { ...t, coverUrl: hiResUrl }
              : t
          )
        );
      });
    };

    void tryUpgrade();
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.albumId, currentTrack?.nativeUri, currentTrack?.coverUrl]);

  const syncRootTabParams = useCallback((screen: AppScreen) => {
    if (screen.type === 'library' && (screen.initialTab !== undefined || screen.genreFilter !== undefined)) {
      setLibraryTabReq((prev) => ({
        id: prev.id + 1,
        initialTab: screen.initialTab,
        genreFilter: screen.genreFilter,
      }));
      tabScrollPositions.current.library = 0;
    } else if (
      screen.type === 'stats-overview' &&
      (screen.initialTab !== undefined || screen.initialDateKey !== undefined)
    ) {
      setStatsTabReq((prev) => ({
        id: prev.id + 1,
        initialTab: screen.initialTab,
        initialDateKey: screen.initialDateKey,
      }));
    } else if (screen.type === 'search' && screen.initialQuery !== undefined) {
      setSearchTabReq((prev) => ({
        id: prev.id + 1,
        initialQuery: screen.initialQuery,
      }));
      tabScrollPositions.current.search = 0;
    }
  }, []);

  const isSearchPreservableScreen = (type: AppScreen['type']): boolean =>
    type === 'album-detail' ||
    type === 'artist-detail' ||
    type === 'track-stats' ||
    type === 'playlist-detail';

  const navigateRootTab = useCallback(
    (screen: AppScreen) => {
      setPlayerIslandMode(null);
      setContextMenuTrackId(null);
      syncRootTabParams(screen);
      const curStack = navStackRef.current;
      const cur = curStack[curStack.length - 1];

      // Save Search tab's active detail stack ONLY if it ends on a valid Search detail screen (never Library/Player)
      if (
        curStack[0]?.type === 'search' &&
        curStack.length > 1 &&
        isSearchPreservableScreen(cur.type) &&
        screen.type !== 'search'
      ) {
        searchSavedStackRef.current = curStack;
        searchSavedDetailScrollRef.current = detailScrollRef.current?.scrollTop ?? 0;
      }

      // Returning to Search tab: restore ONLY valid detail screens (album/artist/track/playlist)
      if (screen.type === 'search') {
        if (
          curStack[0]?.type === 'search' &&
          curStack.length > 1 &&
          isSearchPreservableScreen(cur.type)
        ) {
          return;
        }
        const savedSearchStack = searchSavedStackRef.current;
        const savedTop = savedSearchStack?.[savedSearchStack.length - 1];
        if (
          savedSearchStack &&
          savedSearchStack.length > 1 &&
          savedSearchStack[0]?.type === 'search' &&
          savedTop &&
          isSearchPreservableScreen(savedTop.type)
        ) {
          restoringSearchDetailRef.current = true;
          setNavStack(savedSearchStack);
          return;
        }
        // Clear any stale/invalid saved stack and open Search root cleanly
        searchSavedStackRef.current = null;
      }

      if (isRootTabType(screen.type) && cur.type === screen.type) {
        tabScrollPositions.current[screen.type] = 0;
        tabScrollRefs.current[screen.type]?.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setNavStack([screen]);
    },
    [syncRootTabParams]
  );

  const navigate = useCallback(
    (screen: AppScreen) => {
      setContextMenuTrackId(null);
      // Opening Settings starts at its first page; only going back to it resumes a subpage
      if (screen.type === 'settings') settingsResume.page = 'root';

      // Route all lyrics requests seamlessly into the unified Player Island
      if (screen.type === 'lyrics') {
        const target = tracksRef.current.find((t) => t.id === screen.trackId);
        if (target && target.id !== currentTrackRef.current?.id) {
          setCurrentTrackId(target.id);
        }
        setNavStack((prev) => {
          const top = prev[prev.length - 1];
          if (top.type === 'player') return prev;
          return [...prev.slice(-12), { type: 'player' }];
        });
        setPlayerIslandMode('lyrics');
        return;
      }

      // Switching to a root tab (e.g. Library from Search genre card or Player swipe-down)
      // must switch cleanly to that root tab instead of stacking Library on top of Search!
      if (isRootTabType(screen.type)) {
        navigateRootTab(screen);
        return;
      }

      setPlayerIslandMode(null);
      syncRootTabParams(screen);
      setNavStack((prev) => {
        const top = prev[prev.length - 1];
        if (top.type === screen.type && JSON.stringify(top) === JSON.stringify(screen)) {
          return prev;
        }
        const next = [...prev.slice(-12), screen];
        if (
          next[0]?.type === 'search' &&
          next.length > 1 &&
          isSearchPreservableScreen(screen.type)
        ) {
          searchSavedStackRef.current = next;
        }
        return next;
      });
    },
    [navigateRootTab, syncRootTabParams]
  );

  const goBack = useCallback(() => {
    setPlayerIslandMode(null);
    setContextMenuTrackId(null);
    setNavStack((prev) => {
      if (prev.length > 1) {
        const next = prev.slice(0, -1);
        const nextTop = next[next.length - 1];
        if (next[0]?.type === 'search') {
          searchSavedStackRef.current =
            next.length > 1 && nextTop && isSearchPreservableScreen(nextTop.type)
              ? next
              : null;
        }
        return next;
      }
      // At root of a non-home tab: navigate back to Home instead of exiting
      if (prev[0]?.type !== 'home') {
        if (prev[0]?.type === 'search') {
          searchSavedStackRef.current = null;
        }
        return [{ type: 'home' }];
      }
      return prev;
    });
  }, []);

  const handleOpenTrackMenu = useCallback((track: Track) => {
    setContextMenuTrackId(track.id);
  }, []);

  // Intercept Android/Capacitor back button & browser/PWA back swipe gesture
  const handleSystemBack = useCallback(() => {
    // 1. Close any open modal/dropdown/bottom-sheet registered via useBackHandler
    if (dispatchBackHandler()) return;
    // 2. Close global track context menu if open
    if (contextMenuTrackIdRef.current !== null) {
      setContextMenuTrackId(null);
      return;
    }
    // 3. Close morphed player island if open
    if (playerIslandModeRef.current !== null) {
      setPlayerIslandMode(null);
      return;
    }
    // 4. Pop screen stack or return to Home from another root tab
    const stack = navStackRef.current;
    if (stack.length > 1) {
      goBack();
      return;
    }
    const rootType = stack[0]?.type;
    if (rootType && rootType !== 'home' && rootType !== 'onboarding') {
      goBack();
      return;
    }
    // 5. Already on Home root with no popups open: minimize app cleanly on Android
    minimizeNativeApp();
  }, [goBack]);

  useEffect(() => {
    const unsubNativeBack = addNativeBackButtonListener(handleSystemBack);

    // Maintain a sentinel browser history entry so swipe-back on PWA/WebView never closes the app
    const ensureHistoryGuard = () => {
      try {
        if (!window.history.state?.sounderGuard) {
          window.history.pushState({ sounderGuard: true }, '');
        }
      } catch {
        // Ignore restricted history APIs
      }
    };
    ensureHistoryGuard();

    const onPopState = () => {
      handleSystemBack();
      try {
        window.history.pushState({ sounderGuard: true }, '');
      } catch {
        // Ignore
      }
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      unsubNativeBack();
      window.removeEventListener('popstate', onPopState);
    };
  }, [handleSystemBack]);

  const togglePlayerIslandMode = useCallback((target: Exclude<PlayerIslandMode, null>) => {
    setPlayerIslandMode((prev) => (prev === target ? null : target));
  }, []);

  const pausedByAudioFocusRef = useRef(false);

  const recordRealPlay = useCallback((track: Track, listenedSec: number) => {
    const nowIso = new Date().toISOString();
    const shouldCountOutcome = recordedOutcomeSessionRef.current !== track.id;
    if (shouldCountOutcome) {
      recordedOutcomeSessionRef.current = track.id;
    }
    const ratio = track.durationSec > 0 ? listenedSec / track.durationSec : 1;
    const newEvent: ListeningEvent = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      genre: track.genre,
      year: track.releaseYear,
      durationSec: track.durationSec,
      listenedSec: Math.max(5, Math.round(listenedSec)),
      playedAtIso: nowIso,
    };
    startTransition(() => {
      setTracks((prev) =>
        prev.map((item) => {
          if (item.id !== track.id) return item;
          return {
            ...item,
            plays: item.plays + 1,
            lastPlayedIso: nowIso,
            ...(shouldCountOutcome
              ? ratio >= 0.8
                ? { completedPlays: (item.completedPlays ?? 0) + 1 }
                : ratio >= 0.35
                  ? { halfPlays: (item.halfPlays ?? 0) + 1 }
                  : {}
              : {}),
          };
        })
      );
      setEvents((prev) => [newEvent, ...prev.slice(0, 999)]);
    });
    // Monthly archive for the Rewind (the history above only keeps the latest 1000 plays)
    archivePlay(newEvent);
  }, []);

  const [metadataScanStatus, setMetadataScanStatus] = useState<{
    running: boolean;
    done: number;
    total: number;
    updated: number;
    finishedMessage?: string;
  }>({ running: false, done: 0, total: 0, updated: 0 });

  const incompleteMetaCount = useMemo(
    () =>
      tracks.filter(
        (t) =>
          !t.coverUrl ||
          t.releaseYear < 1900 ||
          !t.genre ||
          t.genre.toLowerCase() === 'alternativo' ||
          !t.metadataEnriched
      ).length,
    [tracks]
  );

  const applyTrackEnrichment = useCallback((trackId: string, rec: TrackEnrichmentRecord) => {
    startTransition(() => {
      setTracks((prev) => {
        const targetTrack = prev.find((item) => item.id === trackId);
        const targetAlbumId = targetTrack?.albumId;
        const canPropagateCover = Boolean(rec.coverDataUrl && targetAlbumId);

        return prev.map((t) => {
          if (t.id === trackId) {
            const nextYear =
              t.releaseYear >= 1900 && t.releaseYear <= 2035
                ? t.releaseYear
                : rec.year ?? t.releaseYear;
            const hasCustomGenre =
              Boolean(t.genre) &&
              t.genre.toLowerCase() !== 'alternativo' &&
              t.genre.toLowerCase() !== 'unknown';
            const nextGenre = hasCustomGenre ? t.genre : rec.genre ?? t.genre;
            const nextBpm = rec.bpm && rec.bpm >= 50 ? rec.bpm : t.bpm;
            const nextDanceability =
              typeof rec.danceability === 'number'
                ? rec.danceability
                : t.audioProfile.dancabilidade;
            const nextCoverUrl = t.coverUrl || rec.coverDataUrl || '';

            return {
              ...t,
              releaseYear: nextYear,
              genre: nextGenre,
              bpm: nextBpm,
              coverUrl: nextCoverUrl,
              metadataEnriched: true,
              audioProfile: {
                ...t.audioProfile,
                dancabilidade: nextDanceability,
              },
            };
          }
          // Share fetched album cover across sibling tracks of the same album missing artwork
          if (canPropagateCover && t.albumId === targetAlbumId && !t.coverUrl) {
            return {
              ...t,
              coverUrl: rec.coverDataUrl!,
            };
          }
          return t;
        });
      });
    });
  }, []);

  // Gentle automatic background enrichment for tracks missing cover art, year, genre, or danceability
  const didScheduleInitialEnrichRef = useRef(false);
  useEffect(() => {
    if (didScheduleInitialEnrichRef.current || tracks.length === 0) return;
    const candidates = tracks
      .filter(
        (t) =>
          !t.coverUrl ||
          !t.metadataEnriched ||
          t.releaseYear < 1900 ||
          !t.genre ||
          t.genre.toLowerCase() === 'alternativo'
      )
      .map((t) => ({ ...t, hasCover: Boolean(t.coverUrl) }));
    if (candidates.length === 0) return;
    didScheduleInitialEnrichRef.current = true;
    return scheduleIdleWork(() => {
      void enrichTracksBatch(candidates, applyTrackEnrichment, 20);
    }, 2000);
  }, [tracks, applyTrackEnrichment]);

  const handleEnrichMissingMetadata = useCallback(async () => {
    if (metadataScanStatus.running) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setMetadataScanStatus({
        running: false,
        done: 0,
        total: 0,
        updated: 0,
        finishedMessage: 'Sem conexão com a internet. Conecte-se para buscar capas e metadados.',
      });
      return;
    }

    const candidates = tracksRef.current
      .filter(
        (t) =>
          !t.coverUrl ||
          t.releaseYear < 1900 ||
          !t.genre ||
          t.genre.toLowerCase() === 'alternativo' ||
          !t.metadataEnriched
      )
      .map((t) => ({ ...t, hasCover: Boolean(t.coverUrl) }));

    if (candidates.length === 0) {
      setMetadataScanStatus({
        running: false,
        done: 0,
        total: 0,
        updated: 0,
        finishedMessage: 'Todas as faixas já possuem capa e metadados completos!',
      });
      return;
    }

    const batchLimit = Math.min(candidates.length, 60);
    setMetadataScanStatus({
      running: true,
      done: 0,
      total: batchLimit,
      updated: 0,
    });

    const result = await enrichTracksBatch(candidates, applyTrackEnrichment, batchLimit, {
      forceRefresh: true,
      onProgress: (done, total, updated) => {
        setMetadataScanStatus({ running: true, done, total, updated });
      },
    });

    setMetadataScanStatus({
      running: false,
      done: result.done,
      total: batchLimit,
      updated: result.updated,
      finishedMessage:
        result.updated > 0
          ? `Concluído: ${result.updated} ${
              result.updated === 1 ? 'faixa atualizada' : 'faixas atualizadas'
            } e salvas em cache offline.`
          : 'Busca concluída. Nenhum novo dado encontrado online.',
    });
  }, [metadataScanStatus.running, applyTrackEnrichment]);

  const playTrackWithLazyBlob = useCallback(
    async (track: Track) => {
      if (currentTrackRef.current?.id === track.id && loadedTrackIdRef.current === track.id) {
        soundEngine.toggle();
        return;
      }

      // Record listening habit for the outgoing track (full listen vs halfway vs early skip)
      const outgoing = currentTrackRef.current;
      if (
        outgoing &&
        outgoing.id !== track.id &&
        loadedTrackIdRef.current === outgoing.id &&
        recordedOutcomeSessionRef.current !== outgoing.id
      ) {
        const elapsed = soundEngine.getCurrentTime();
        const dur = Math.max(1, soundEngine.getDuration() || outgoing.durationSec);
        if (elapsed >= 2) {
          recordedOutcomeSessionRef.current = outgoing.id;
          const ratio = elapsed / dur;
          const outId = outgoing.id;
          startTransition(() => {
            setTracks((prev) =>
              prev.map((item) => {
                if (item.id !== outId) return item;
                if (ratio >= 0.8) {
                  return { ...item, completedPlays: (item.completedPlays ?? 0) + 1 };
                }
                if (ratio >= 0.35) {
                  return { ...item, halfPlays: (item.halfPlays ?? 0) + 1 };
                }
                return { ...item, skipCount: (item.skipCount ?? 0) + 1 };
              })
            );
          });
        }
      }

      let playable = track;
      const cachedLookaheadUrl = getLookaheadAudioUrl(track.id);
      const isStaleTrackUrl = Boolean(
        playable.nativeUri && playable.localObjectUrl?.endsWith('.audio')
      );

      if (cachedLookaheadUrl) {
        if (playable.localObjectUrl !== cachedLookaheadUrl) {
          playable = { ...track, localObjectUrl: cachedLookaheadUrl };
          setTracks((prev) =>
            prev.map((t) => (t.id === track.id ? { ...t, localObjectUrl: cachedLookaheadUrl } : t))
          );
        }
      } else if (playable.localObjectUrl && !isStaleTrackUrl) {
        seedLookaheadEntry(playable, playable.localObjectUrl);
      } else if (playable.nativeUri) {
        // Always ensure cached file exists on disk with real extension (.flac/.mp3/etc.)
        // (instant <1ms if already cached; re-creates cleanly if evicted; falls back to direct native MediaPlayer if null)
        const resolvedUrl = await prepareNativeAudioUrl(
          playable.nativeUri,
          playable.id,
          playable.formatLabel
        );
        if (resolvedUrl && resolvedUrl !== playable.localObjectUrl) {
          playable = { ...track, localObjectUrl: resolvedUrl };
          seedLookaheadEntry(playable, resolvedUrl);
          setTracks((prev) =>
            prev.map((t) => (t.id === track.id ? { ...t, localObjectUrl: resolvedUrl } : t))
          );
        } else if (!resolvedUrl) {
          playable = { ...track, localObjectUrl: undefined };
        }
      } else {
        const blob = await loadAudioBlob(track.id);
        if (!blob) return;
        const resolvedUrl = URL.createObjectURL(blob);
        playable = { ...track, localObjectUrl: resolvedUrl };
        seedLookaheadEntry(playable, resolvedUrl);
        setTracks((prev) =>
          prev.map((t) => (t.id === track.id ? { ...t, localObjectUrl: resolvedUrl } : t))
        );
      }

      recordedPlaySessionRef.current = null;
      recordedOutcomeSessionRef.current = null;
      loadedTrackIdRef.current = playable.id;
      setCurrentTrackId(playable.id);
      setDuration(playable.durationSec);
      soundEngine.loadTrack(playable, true);

      // Enrich missing cover, year, genre & online danceability on-demand
      if (!playable.coverUrl || !playable.metadataEnriched || playable.releaseYear < 1900) {
        void enrichTrackMetadataOfflineFirst(
          { ...playable, hasCover: Boolean(playable.coverUrl) },
          false
        ).then((rec) => {
          if (rec) applyTrackEnrichment(playable.id, rec);
        });
      }
    },
    [applyTrackEnrichment]
  );

  const handlePlayTrack = useCallback(
    (track: Track, customQueue?: Track[]) => {
      if (customQueue && customQueue.length > 0) {
        setPlaybackQueueIds(customQueue.map((t) => t.id));
        activeQueueRef.current = customQueue;
      } else if (!activeQueueRef.current.some((t) => t.id === track.id)) {
        setPlaybackQueueIds(null);
      }
      void playTrackWithLazyBlob(track);
    },
    [playTrackWithLazyBlob]
  );

  // Long-press drag in the queue panel: move one track to an absolute queue position.
  const handleMoveQueueTrack = useCallback((trackId: string, toIndex: number) => {
    const ids = (activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current).map((t) => t.id);
    const from = ids.indexOf(trackId);
    if (from < 0) return;
    ids.splice(from, 1);
    ids.splice(Math.max(0, Math.min(ids.length, toIndex)), 0, trackId);
    setPlaybackQueueIds(ids);
  }, []);

  // Swipe-right-to-queue ("A seguir") inspired by PixelPlayerOSS SwipeToQueueBox
  const handleQueueTrackNext = useCallback((track: Track) => {
    const baseQueue =
      activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
    const baseIds = baseQueue.map((t) => t.id).filter((id) => id !== track.id);
    const curId = currentTrackRef.current?.id;
    const curIdx = curId ? baseIds.indexOf(curId) : -1;
    const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
    const nextIds = [...baseIds.slice(0, insertAt), track.id, ...baseIds.slice(insertAt)];
    setPlaybackQueueIds(nextIds);

    setQueueToast(`A seguir: ${track.title}`);
    if (queueToastTimerRef.current !== null) {
      window.clearTimeout(queueToastTimerRef.current);
    }
    queueToastTimerRef.current = window.setTimeout(() => {
      queueToastTimerRef.current = null;
      setQueueToast(null);
    }, 2200);
  }, []);

  const handleAddTrackToQueueEnd = useCallback((track: Track) => {
    const baseQueue =
      activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
    const baseIds = baseQueue.map((t) => t.id).filter((id) => id !== track.id);
    setPlaybackQueueIds([...baseIds, track.id]);
    setQueueToast(`Adicionada à fila: ${track.title}`);
    if (queueToastTimerRef.current !== null) {
      window.clearTimeout(queueToastTimerRef.current);
    }
    queueToastTimerRef.current = window.setTimeout(() => {
      queueToastTimerRef.current = null;
      setQueueToast(null);
    }, 2200);
  }, []);

  const handleBatchQueueNext = useCallback((selectedTracks: Track[]) => {
    if (selectedTracks.length === 0) return;
    const selectedSet = new Set(selectedTracks.map((t) => t.id));
    const baseQueue =
      activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
    const baseIds = baseQueue.map((t) => t.id).filter((id) => !selectedSet.has(id));
    const curId = currentTrackRef.current?.id;
    const curIdx = curId ? baseIds.indexOf(curId) : -1;
    const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
    const nextIds = [
      ...baseIds.slice(0, insertAt),
      ...selectedTracks.map((t) => t.id),
      ...baseIds.slice(insertAt),
    ];
    setPlaybackQueueIds(nextIds);
    setQueueToast(`${selectedTracks.length} para tocar a seguir`);
    if (queueToastTimerRef.current !== null) {
      window.clearTimeout(queueToastTimerRef.current);
    }
    queueToastTimerRef.current = window.setTimeout(() => {
      queueToastTimerRef.current = null;
      setQueueToast(null);
    }, 2200);
  }, []);

  const handleBatchAddToQueueEnd = useCallback((selectedTracks: Track[]) => {
    if (selectedTracks.length === 0) return;
    const selectedSet = new Set(selectedTracks.map((t) => t.id));
    const baseQueue =
      activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
    const baseIds = baseQueue.map((t) => t.id).filter((id) => !selectedSet.has(id));
    setPlaybackQueueIds([...baseIds, ...selectedTracks.map((t) => t.id)]);
    setQueueToast(`${selectedTracks.length} adicionadas à fila`);
    if (queueToastTimerRef.current !== null) {
      window.clearTimeout(queueToastTimerRef.current);
    }
    queueToastTimerRef.current = window.setTimeout(() => {
      queueToastTimerRef.current = null;
      setQueueToast(null);
    }, 2200);
  }, []);

  const handleBatchToggleLike = useCallback((trackIds: string[]) => {
    if (trackIds.length === 0) return;
    const idSet = new Set(trackIds);
    setTracks((prev) =>
      prev.map((t) => (idSet.has(t.id) ? { ...t, liked: true } : t))
    );
    setQueueToast(`${trackIds.length} marcadas como amadas`);
    if (queueToastTimerRef.current !== null) {
      window.clearTimeout(queueToastTimerRef.current);
    }
    queueToastTimerRef.current = window.setTimeout(() => {
      queueToastTimerRef.current = null;
      setQueueToast(null);
    }, 2200);
  }, []);

  const handleToggleShuffleCycle = useCallback(() => {
    if (!shuffle && !repeatOne) {
      setShuffle(true);
      setRepeatOne(false);
    } else if (shuffle) {
      setShuffle(false);
      setRepeatOne(true);
    } else {
      setShuffle(false);
      setRepeatOne(false);
    }
  }, [shuffle, repeatOne]);

  const showBriefToast = useCallback((message: string, durationMs = 2400) => {
    setQueueToast(message);
    if (queueToastTimerRef.current !== null) {
      window.clearTimeout(queueToastTimerRef.current);
    }
    queueToastTimerRef.current = window.setTimeout(() => {
      queueToastTimerRef.current = null;
      setQueueToast(null);
    }, durationMs);
  }, []);

  // Prefetch next 3 queue tracks (metadata, duration, pre-decoded covers, audio blobs/URLs) via requestIdleCallback into LRU cache
  useEffect(() => {
    if (!currentTrack || activeQueue.length <= 1) {
      soundEngine.preloadNextTrack(null);
      return;
    }

    const shouldPreloadAudio =
      (settings.gaplessPlayback ?? true) || settings.fadeSeconds > 0 || isPlaying;
    if (!((settings.gaplessPlayback ?? true) || settings.fadeSeconds > 0)) {
      soundEngine.preloadNextTrack(null);
    }

    const cancelLookahead = scheduleQueueLookahead(activeQueue, currentTrack.id, {
      isNativeAndroid: isNativeAndroidApp(),
      shouldPreloadAudio,
      onAudioUrlResolved: (trackId, url) => {
        setTracks((prev) =>
          prev.map((t) => (t.id === trackId && t.localObjectUrl !== url ? { ...t, localObjectUrl: url } : t))
        );
      },
      onImmediateNextReady: (hydratedNext) => {
        if ((settings.gaplessPlayback ?? true) || settings.fadeSeconds > 0) {
          soundEngine.preloadNextTrack(hydratedNext);
        }
      },
    });

    return () => {
      cancelLookahead();
    };
  }, [currentTrack?.id, activeQueue, isPlaying, settings.gaplessPlayback, settings.fadeSeconds]);

  // Mirror queue & playback flags into native Android service for screen-off auto-advance & instant widget play
  // (debounced + deduped por assinatura: só reenvia quando a fila/estado realmente muda)
  const nativeQueueSigRef = useRef('');
  useEffect(() => {
    if (!isNativeAndroidApp()) return;
    const timer = window.setTimeout(() => {
      const list = activeQueue.length > 0 ? activeQueue : tracks;
      const nativeItems = list
        .filter((t) => Boolean(t.nativeUri))
        .map((t) => ({
          id: t.id,
          uri: t.nativeUri!,
          title: t.title,
          artist: t.artist,
          album: t.album,
          formatLabel: t.formatLabel,
          durationSec: t.durationSec,
        }));
      if (nativeItems.length === 0) return;
      const curId = currentTrack?.id ?? '';
      const curIdx = curId ? nativeItems.findIndex((item) => item.id === curId) : 0;
      const preferDirectPcm = settings.hiResDirectMode ?? true;
      const sig =
        nativeItems
          .map((i) => `${i.id}|${i.title}|${i.artist}|${i.album}|${i.durationSec}`)
          .join('\n') + `#${curId}#${repeatOne}#${shuffle}#${preferDirectPcm}`;
      if (sig === nativeQueueSigRef.current) return;
      nativeQueueSigRef.current = sig;
      syncNativePlaybackQueue({
        tracks: nativeItems,
        currentIndex: curIdx >= 0 ? curIdx : 0,
        currentTrackId: curId || undefined,
        repeatOne,
        shuffle,
        preferDirectPcm,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activeQueue, tracks, currentTrack?.id, repeatOne, shuffle, settings.hiResDirectMode]);

  const handleNextTrack = useCallback(() => {
    const list = activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === currentTrackRef.current?.id);
    let nextIdx = (idx + 1) % list.length;
    if (shuffleRef.current && list.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * list.length);
      } while (nextIdx === idx);
    }
    void playTrackWithLazyBlob(list[nextIdx]);
  }, [playTrackWithLazyBlob]);

  const handlePrevTrack = useCallback(() => {
    if (soundEngine.getCurrentTime() > 4) {
      soundEngine.seek(0);
      return;
    }
    const list = activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === currentTrackRef.current?.id);
    const prevIdx = (idx - 1 + list.length) % list.length;
    void playTrackWithLazyBlob(list[prevIdx]);
  }, [playTrackWithLazyBlob]);

  // Sync UI & listening stats when Android native advances tracks off-screen or toggles playback from widget
  useEffect(() => {
    if (!isNativeAndroidApp()) return;

    const recordCompletedById = (completedId: string) => {
      if (!completedId || recordedPlaySessionRef.current === completedId) return;
      const finished = tracksRef.current.find((t) => t.id === completedId);
      if (finished) {
        recordedPlaySessionRef.current = completedId;
        recordRealPlay(finished, finished.durationSec);
      }
    };

    const syncFromSnapshot = async () => {
      const snap = await getNativePlaybackSnapshot();
      if (!snap) return;

      const seenByEvent = completionsSeenByEventRef.current;
      for (const cid of snap.completedTrackIds) {
        const seen = seenByEvent.get(cid) ?? 0;
        if (seen > 0) {
          // Already counted when its auto-advance event arrived
          if (seen === 1) seenByEvent.delete(cid);
          else seenByEvent.set(cid, seen - 1);
          continue;
        }
        recordCompletedById(cid);
      }

      if (snap.active && snap.trackId) {
        const matched = tracksRef.current.find((t) => t.id === snap.trackId);
        if (matched) {
          if (currentTrackRef.current?.id !== matched.id) {
            recordedPlaySessionRef.current = null;
            recordedOutcomeSessionRef.current = null;
            loadedTrackIdRef.current = matched.id;
            setCurrentTrackId(matched.id);
            setDuration(snap.duration > 0 ? snap.duration : matched.durationSec);
            soundEngine.syncExternalNativeTrack(
              matched,
              snap.isPlaying,
              snap.currentTime,
              snap.duration > 0 ? snap.duration : matched.durationSec
            );
          } else {
            soundEngine.syncExternalNativePlayState(snap.isPlaying);
          }
        }
      }

      if (snap.pendingWidgetAction && !snap.isPlaying) {
        const act = snap.pendingWidgetAction;
        if (act === 'play' || act === 'toggle') {
          if (currentTrackRef.current) {
            soundEngine.play();
          } else if (tracksRef.current.length > 0) {
            void playTrackWithLazyBlob(tracksRef.current[0]);
          }
        } else if (act === 'next') {
          handleNextTrack();
        } else if (act === 'prev') {
          handlePrevTrack();
        }
      }
    };

    const unsubAutoAdv = addNativePluginListener('nativeTrackAutoAdvanced', (data) => {
      const nextId = String(data.trackId ?? '');
      const completedId = String(data.completedTrackId ?? '');
      const durSec = Number(data.durationSec ?? 0);

      if (completedId) {
        const seenByEvent = completionsSeenByEventRef.current;
        seenByEvent.set(completedId, (seenByEvent.get(completedId) ?? 0) + 1);
        if (seenByEvent.size > 60) {
          const oldest = seenByEvent.keys().next().value;
          if (oldest !== undefined) seenByEvent.delete(oldest);
        }
        recordCompletedById(completedId);
        if (handleSleepTimerTrackEnded()) {
          soundEngine.pause();
          return;
        }
      }

      const nextTrack = tracksRef.current.find((t) => t.id === nextId);
      if (!nextTrack) return;
      loadedTrackIdRef.current = nextTrack.id;
      recordedPlaySessionRef.current = null;
      recordedOutcomeSessionRef.current = null;
      setCurrentTrackId(nextTrack.id);
      setDuration(durSec > 0 ? durSec : nextTrack.durationSec);
      soundEngine.syncExternalNativeTrack(nextTrack, true, 0, durSec > 0 ? durSec : nextTrack.durationSec);
    });

    const unsubNativeState = addNativePluginListener('nativePlaybackStateChanged', (data) => {
      const playingNow = Boolean(data.isPlaying);
      soundEngine.syncExternalNativePlayState(playingNow);
    });

    const onVisResume = () => {
      if (document.visibilityState === 'visible') {
        void syncFromSnapshot();
      }
    };
    document.addEventListener('visibilitychange', onVisResume);
    // Catch any cold-start widget launch once tracks are available
    const initTimer = window.setTimeout(() => {
      void syncFromSnapshot();
    }, 350);

    return () => {
      window.clearTimeout(initTimer);
      document.removeEventListener('visibilitychange', onVisResume);
      unsubAutoAdv();
      unsubNativeState();
    };
  }, [handleNextTrack, handlePrevTrack, playTrackWithLazyBlob, recordRealPlay]);

  // Subscribe to native Android notification actions + folder scanner events
  useEffect(() => {
    const unsubMedia = addNativePluginListener('mediaAction', (data) => {
      const action = data.action as string | undefined;
      if (action === 'play') soundEngine.play();
      else if (action === 'pause') soundEngine.pause();
      else if (action === 'toggle') soundEngine.toggle();
      else if (action === 'next') handleNextTrack();
      else if (action === 'prev') handlePrevTrack();
    });

    const scannedArtists: string[] = [];
    const scannedTracksForEnrich: Track[] = [];
    // Scanned tracks reach the library in a few large updates (the first one right away, then
    // at most every ~1.2s): each update recomputes the whole library, home and stats.
    let pendingScanned: Track[] = [];
    let scanFlushTimer = 0;
    let scanFlushedOnce = false;
    const flushScanned = () => {
      window.clearTimeout(scanFlushTimer);
      scanFlushTimer = 0;
      if (pendingScanned.length === 0) return;
      const mapped = pendingScanned;
      pendingScanned = [];
      scanFlushedOnce = true;
      startTransition(() => {
        setTracks((prev) => {
          // By file, not by address or tags: the picker and a folder path name the same file differently,
          // and corrected tags no longer match what is written in it
          const existingFiles = new Set(prev.flatMap((t) => (t.nativeUri ? [fileKey(t.nativeUri)] : [])));
          const existingKeys = new Set(
            prev.map((t) => `${t.artist.toLowerCase()}|${t.album.toLowerCase()}|${t.title.toLowerCase()}`)
          );
          const fresh = mapped.filter((t) => {
            if (t.nativeUri) {
              const file = fileKey(t.nativeUri);
              if (existingFiles.has(file)) return false;
              existingFiles.add(file);
            }
            const key = `${t.artist.toLowerCase()}|${t.album.toLowerCase()}|${t.title.toLowerCase()}`;
            if (existingKeys.has(key)) {
              // A second copy of a song already in the library: the folder watch skips it from now on
              if (t.nativeUri) rememberDuplicateScanUri(t.nativeUri);
              return false;
            }
            existingKeys.add(key);
            return true;
          });
          for (const t of fresh) if (quietScanIds.has(t.id)) quietNewIds.add(t.id);
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
      });
    };
    // Quiet scans (continuous folder watch) add new songs without the progress banner; the notice
    // counts only songs that really joined the library (not ones it already had)
    const quietScanIds = new Set<string>();
    const quietNewIds = new Set<string>();
    const unsubStart = addNativePluginListener('folderScanStart', (data) => {
      const total = Number(data.total ?? 0);
      if (data.quiet) return;
      if (data.listing) {
        // Streaming scan: songs are read while folders are still being searched
        setImportingProgress({ done: 0, total: 0, label: languageRef.current === 'en' ? 'Looking for music…' : 'Procurando músicas…' });
      } else if (total > 0) {
        setImportingProgress({
          done: 0,
          total,
          label: `Escaneando pasta: 0/${total} músicas...`,
        });
      }
    });

    const unsubBatch = addNativePluginListener('folderScanBatch', (data) => {
      const done = Number(data.done ?? 0);
      const total = Number(data.total ?? 0);
      const rawTracks = (data.tracks as NativeScannedTrack[] | undefined) ?? [];
      if (rawTracks.length > 0) {
        const nowIso = new Date().toISOString();
        const mapped: Track[] = rawTracks.map((item, idx) => {
          const cleanName = item.fileName.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
          const numMatch = cleanName.match(/^0?(\d{1,3})\s*[-.)]\s*/);
          const fallbackTrackNum = numMatch ? Number(numMatch[1]) : undefined;
          const title = item.title || cleanName.replace(/^\d{1,3}\s*[-.)]\s*/, '').trim() || 'Faixa sem título';
          const artist = item.artist || 'Artista desconhecido';
          const album = item.album || item.folderName || 'Biblioteca Local';
          const cleanedGenre = item.genre ? cleanGenreString(item.genre) : '';
          const genre = cleanedGenre || 'Alternativo';
          const durationSec = item.durationSec ?? 180;
          const year = item.year && item.year >= 1900 && item.year <= 2035 ? item.year : 0;
          const lyrics = item.lrcText
            ? parseLyricsTextToLines(item.lrcText, durationSec)
            : [];
          const fmtUpper = (item.formatLabel || 'mp3').toUpperCase();
          const estKbps =
            item.bitrateKbps && item.bitrateKbps > 0
              ? item.bitrateKbps
              : Math.max(
                  96,
                  Math.min(9600, Math.round(((item.size || 3000000) * 8) / Math.max(1, durationSec) / 1000))
                );
          const sampleRateHz =
            item.sampleRateHz && item.sampleRateHz > 0
              ? item.sampleRateHz
              : fmtUpper === 'FLAC' || fmtUpper === 'WAV'
                ? 48000
                : 44100;
          const bitDepth =
            item.bitDepth && item.bitDepth > 0
              ? item.bitDepth
              : estKbps > 1550 || sampleRateHz > 48000
                ? 24
                : 16;
          const channels = item.channels && item.channels > 0 ? item.channels : 2;
          const khzNum = sampleRateHz / 1000;
          const khzLabel = Number.isInteger(khzNum)
            ? `${khzNum}kHz`
            : `${Number(khzNum.toFixed(1))}kHz`;
          const isHiRes = bitDepth >= 24 || sampleRateHz > 48000;
          const qualityLine = isHiRes
            ? `${bitDepth}-bit/${khzLabel} | ${estKbps}kbps | ${fmtUpper}`
            : `${khzLabel} | ${estKbps}kbps | ${fmtUpper}`;
          scannedArtists.push(artist);
          return applyManualOverrideIfPresent({
            id: `nat-${Date.now()}-${done}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            artist,
            artistId: slugifyId('art', artist),
            album,
            albumId: slugifyId('alb', `${artist}-${album}`),
            genre,
            durationSec,
            bpm: classifyTrackMoodAndProfile({
              title,
              artist,
              genre,
              releaseYear: year,
              lyrics,
            }).estimatedBpm,
            formatLabel: item.formatLabel || 'mp3',
            qualityLine,
            sampleRateHz,
            bitDepth,
            channels,
            bitrateKbps: estKbps,
            releaseYear: year,
            trackNumber: item.trackNumber ?? fallbackTrackNum,
            coverUrl: item.coverPath ? nativeCoverFileUrl(item.coverPath) : (item.coverDataUrl ?? ''),
            accentColor: pickAccentForString(`${artist}-${album}`),
            plays: 0,
            addedAtIso: nowIso,
            liked: false,
            nativeUri: item.uri,
            audioProfile: estimateAudioProfileForGenre(genre, durationSec),
            lyrics,
            folderName: item.folderName,
          });
        });

        scannedTracksForEnrich.push(...mapped);
        pendingScanned.push(...mapped);
        if (data.quiet) for (const t of mapped) quietScanIds.add(t.id);
        if (!scanFlushTimer) scanFlushTimer = window.setTimeout(flushScanned, scanFlushedOnce ? 1200 : 0);
        if (!currentTrackRef.current && mapped[0]) {
          setCurrentTrackId(mapped[0].id);
        }
      }
      if (data.quiet) return;
      setImportingProgress({
        done,
        total,
        label: data.listing
          ? `Procurando músicas: ${total} encontradas, ${done} lidas...`
          : `Escaneando pasta: ${done}/${total} músicas...`,
      });
    });

    const unsubComplete = addNativePluginListener('folderScanComplete', (data) => {
      flushScanned();
      scanFlushedOnce = false;
      if (data.quiet) {
        // The library update runs a moment later: count once it has
        window.setTimeout(() => {
          const n = quietNewIds.size;
          quietNewIds.clear();
          quietScanIds.clear();
          if (n === 0) return;
          showToastRef.current?.({
            message:
              n === 1
                ? (languageRef.current === 'en' ? '1 new song added to your library' : '1 música nova adicionada à biblioteca')
                : languageRef.current === 'en' ? `${n} new songs added to your library` : `${n} músicas novas adicionadas à biblioteca`,
          });
        }, 1500);
      } else {
        setImportingProgress(null);
      }
      if (scannedArtists.length > 0) {
        if (!data.quiet) setSettings((s) => ({ ...s, foldersCount: s.foldersCount + 1 }));
        void prefetchArtistsMetadata(scannedArtists.splice(0, scannedArtists.length));
      }
      if (scannedTracksForEnrich.length > 0) {
        const batch = scannedTracksForEnrich
          .splice(0, scannedTracksForEnrich.length)
          .map((t) => ({ ...t, hasCover: Boolean(t.coverUrl) }));
        void enrichTracksBatch(batch, applyTrackEnrichment, 25);
      }
    });

    return () => {
      flushScanned();
      unsubMedia();
      unsubStart();
      unsubBatch();
      unsubComplete();
    };
  }, [handleNextTrack, handlePrevTrack, applyTrackEnrichment]);

  // Persist active track ID & queue immediately whenever user picks or advances a track
  useEffect(() => {
    if (!currentTrack?.id) return;
    saveLastPlayback({
      trackId: currentTrack.id,
      positionSec: soundEngine.getCurrentTime(),
      queueIds: playbackQueueIds,
    });
  }, [currentTrack?.id, playbackQueueIds]);

  // Flush exact position on pause / background / close
  useEffect(() => {
    const flushNow = () => {
      flushRewindArchive();
      const active = currentTrackRef.current;
      if (!active) return;
      saveLastPlayback({
        trackId: active.id,
        positionSec: soundEngine.getCurrentTime(),
        queueIds: activeQueueRef.current.map((t) => t.id),
      });
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
    };
  }, []);

  // Subscribe to real audio playback events (without setCurrentTime on App root!)
  useEffect(() => {
    soundEngine.setVolume(1);
    let lastSavedPosMs = 0;

    const unsubTime = soundEngine.subscribe('timeupdate', () => {
      const t = soundEngine.getCurrentTime();
      const d = soundEngine.getDuration();
      if (d > 0) setDuration((prev) => (Math.abs(prev - d) > 0.5 ? d : prev));

      const active = currentTrackRef.current;
      if (!active) return;
      const nowMs = Date.now();
      if (nowMs - lastSavedPosMs >= 2500) {
        lastSavedPosMs = nowMs;
        saveLastPlayback({
          trackId: active.id,
          positionSec: t,
          queueIds: activeQueueRef.current.map((q) => q.id),
        });
      }
      const effectiveDur = d > 0 ? d : active.durationSec;
      const pct = Math.min(100, Math.max(10, settingsRef.current.playCountThresholdPct ?? 90));
      const thresholdSec = effectiveDur > 0 ? effectiveDur * (pct / 100) : Infinity;

      if (effectiveDur > 0 && t >= thresholdSec && recordedPlaySessionRef.current !== active.id) {
        recordedPlaySessionRef.current = active.id;
        recordRealPlay(active, Math.max(t, effectiveDur));
      }
    });

    const unsubPlay = soundEngine.subscribe('playstate', () => {
      const playingNow = soundEngine.isPlaying();
      setIsPlaying(playingNow);
      if (!playingNow && currentTrackRef.current) {
        saveLastPlayback({
          trackId: currentTrackRef.current.id,
          positionSec: soundEngine.getCurrentTime(),
          queueIds: activeQueueRef.current.map((q) => q.id),
        });
      }
    });

    const unsubEnded = soundEngine.subscribe('ended', () => {
      const active = currentTrackRef.current;
      // Track reached natural end (100%): count play if timeupdate hasn't already recorded it
      if (active && recordedPlaySessionRef.current !== active.id) {
        recordedPlaySessionRef.current = active.id;
        recordRealPlay(active, active.durationSec);
      }

      if (handleSleepTimerTrackEnded()) return;

      if (repeatOneRef.current && currentTrackRef.current) {
        recordedPlaySessionRef.current = null;
        recordedOutcomeSessionRef.current = null;
        soundEngine.seek(0);
        soundEngine.play();
        return;
      }

      handleNextTrack();
    });

    const unsubAdvanced = soundEngine.subscribe('trackadvanced', () => {
      const info = soundEngine.getLastAdvancedTransition();
      if (!info) return;
      if (info.outgoing && recordedPlaySessionRef.current !== info.outgoing.id) {
        recordedPlaySessionRef.current = info.outgoing.id;
        recordRealPlay(info.outgoing, info.outgoing.durationSec);
      }
      if (handleSleepTimerTrackEnded()) {
        soundEngine.pause();
        return;
      }
      loadedTrackIdRef.current = info.incoming.id;
      recordedPlaySessionRef.current = null;
      recordedOutcomeSessionRef.current = null;
      setCurrentTrackId(info.incoming.id);
      setDuration(soundEngine.getDuration() || info.incoming.durationSec);
    });

    return () => {
      unsubTime();
      unsubPlay();
      unsubEnded();
      unsubAdvanced();
    };
  }, [handleNextTrack, recordRealPlay]);

  // Sync Gapless Playback, Crossfade & Hi-Res Direct PCM settings into SounderAudioEngine
  useEffect(() => {
    soundEngine.setCrossfadeSeconds(settings.fadeSeconds);
    soundEngine.setGaplessEnabled(settings.gaplessPlayback ?? true);
    soundEngine.setHiResDirectMode(settings.hiResDirectMode ?? true);
  }, [settings.fadeSeconds, settings.gaplessPlayback, settings.hiResDirectMode]);

  // Headphone / Bluetooth controls: auto-pause on disconnect (ACTION_AUDIO_BECOMING_NOISY + Web fallback)
  // and optional auto-play on Bluetooth/wired headset connect
  useEffect(() => {
    let lastConnectActionAt = 0;

    const handleDisconnect = (deviceType?: string) => {
      if (soundEngine.isPlaying()) {
        soundEngine.pause();
        showBriefToast(
          deviceType === 'bluetooth'
            ? 'Pausado · Bluetooth desconectado'
            : 'Pausado · fone desconectado'
        );
      }
    };

    const handleConnect = (deviceType?: string) => {
      const now = Date.now();
      if (now - lastConnectActionAt < 1800) return;
      lastConnectActionAt = now;
      if (!settingsRef.current.autoPlayOnBluetoothConnect) return;
      if (!currentTrackRef.current || soundEngine.isPlaying()) return;
      soundEngine.play();
      showBriefToast(
        deviceType === 'bluetooth'
          ? 'Bluetooth conectado · retomando'
          : 'Fone conectado · retomando'
      );
    };

    // 1. Native Android (ACTION_AUDIO_BECOMING_NOISY + AudioDeviceCallback)
    const unsubNativeAudio = isNativeAndroidApp()
      ? addNativePluginListener('audioOutputChanged', (data) => {
          const ev = String(data.event ?? '');
          const deviceType = typeof data.deviceType === 'string' ? data.deviceType : undefined;
          if (ev === 'becoming_noisy' || ev === 'disconnected') {
            handleDisconnect(deviceType);
          } else if (ev === 'connected') {
            handleConnect(deviceType);
          }
        })
      : () => undefined;

    // 1b. Native Android AudioFocus (pause when another video/audio plays, resume when it stops)
    const unsubAudioFocus = isNativeAndroidApp()
      ? addNativePluginListener('audioFocusChanged', (data) => {
          const state = String(data.state ?? '');
          if (state === 'loss_transient') {
            if (soundEngine.isPlaying()) {
              pausedByAudioFocusRef.current = true;
              soundEngine.pause();
            }
          } else if (state === 'duck') {
            soundEngine.setVolume(0.2);
          } else if (state === 'loss') {
            pausedByAudioFocusRef.current = false;
            if (soundEngine.isPlaying()) {
              soundEngine.pause();
            }
          } else if (state === 'gain') {
            soundEngine.setVolume(1);
            if (pausedByAudioFocusRef.current && currentTrackRef.current && !soundEngine.isPlaying()) {
              pausedByAudioFocusRef.current = false;
              soundEngine.play();
            }
          }
        })
      : () => undefined;

    // 2. Web / PWA fallback via MediaDevices devicechange
    let cleanupWeb = () => undefined;
    if (
      !isNativeAndroidApp() &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.enumerateDevices === 'function'
    ) {
      let prevOutputIds: Set<string> | null = null;
      let disposed = false;

      const snapshotOutputs = async (): Promise<Set<string>> => {
        try {
          const list = await navigator.mediaDevices.enumerateDevices();
          return new Set(
            list
              .filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default')
              .map((d) => d.deviceId)
          );
        } catch {
          return new Set();
        }
      };

      void snapshotOutputs().then((initial) => {
        if (!disposed) prevOutputIds = initial;
      });

      const onDeviceChange = () => {
        void snapshotOutputs().then((nextIds) => {
          if (disposed || !prevOutputIds) {
            prevOutputIds = nextIds;
            return;
          }
          let removedAny = false;
          for (const id of prevOutputIds) {
            if (!nextIds.has(id)) {
              removedAny = true;
              break;
            }
          }
          let addedAny = false;
          for (const id of nextIds) {
            if (!prevOutputIds.has(id)) {
              addedAny = true;
              break;
            }
          }
          prevOutputIds = nextIds;

          if (removedAny) {
            handleDisconnect('external');
          } else if (addedAny) {
            handleConnect('external');
          }
        });
      };

      navigator.mediaDevices.addEventListener?.('devicechange', onDeviceChange);
      cleanupWeb = () => {
        disposed = true;
        navigator.mediaDevices.removeEventListener?.('devicechange', onDeviceChange);
      };
    }

    return () => {
      unsubNativeAudio();
      unsubAudioFocus();
      cleanupWeb();
    };
  }, [showBriefToast]);

  // Apply live equalizer DSP settings to Web Audio chain
  useEffect(() => {
    soundEngine.setEqualizer(eqState);
  }, [eqState]);

  // Persist user library in IndexedDB on idle frames (non-blocking during playback & tab switches)
  const didMountPersistRef = useRef(false);
  const saveFailedRef = useRef(false);
  const saveLibrary = useCallback(
    async (payload: SavedLibraryState) => {
      const saved = await saveLibraryStateToDb(payload);
      // One warning per problem, not one per attempt
      if (!saved && !saveFailedRef.current) {
        showBriefToast(
          languageRef.current === 'en'
            ? 'Could not save. Free up space on the phone'
            : 'Não deu para salvar. Libere espaço no celular',
          7000
        );
      }
      saveFailedRef.current = !saved;
    },
    [showBriefToast]
  );
  useEffect(() => {
    if (!didMountPersistRef.current) {
      didMountPersistRef.current = true;
      return;
    }
    // Never save before the saved library was read: that wrote an empty library over it
    if (!libraryHydratedRef.current) return;
    let cancelIdle: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelIdle = scheduleIdleWork(() => {
        const serializableTracks = tracks.map(({ localObjectUrl: _ignored, ...rest }) => rest);
        const payload: SavedLibraryState = {
          tracks: serializableTracks,
          events,
          diaryEntries,
          playlists,
          profileBannerUrl,
          hasCompletedOnboarding,
          equalizer: eqState,
          settings,
          lastTrackId: currentTrackRef.current?.id ?? null,
          lastPositionSec: soundEngine.getCurrentTime(),
          lastQueueIds: playbackQueueIds,
        };
        void saveLibrary(payload);
      }, 2500);
    }, 4000);
    return () => {
      window.clearTimeout(timer);
      cancelIdle?.();
    };
  }, [
    tracks,
    events,
    diaryEntries,
    playlists,
    profileBannerUrl,
    hasCompletedOnboarding,
    eqState,
    settings,
    currentTrackId,
    playbackQueueIds,
  ]);

  // Real-time concurrent audio file & folder importer (scalable to 1000+ songs without freezing or stopping)
  const handleImportFiles = useCallback(async (fileList: FileList | File[]) => {
    const allFiles = Array.isArray(fileList) ? fileList : Array.from(fileList);
    const audioFiles = allFiles.filter(
      (f) =>
        f.type.startsWith('audio/') ||
        /\.(mp3|flac|wav|m4a|ogg|aac|opus|webm)$/i.test(f.name)
    );
    if (audioFiles.length === 0) return;

    // Pair optional sidecar .lrc lyric files by matching base filename
    const lrcMap = new Map<string, string>();
    const lrcFiles = allFiles.filter((f) => /\.lrc$/i.test(f.name));
    await Promise.all(
      lrcFiles.map(async (lrcFile) => {
        try {
          const baseKey = lrcFile.name.replace(/\.lrc$/i, '').toLowerCase().trim();
          lrcMap.set(baseKey, await lrcFile.text());
        } catch {
          // Ignore unreadable sidecar
        }
      })
    );

    const total = audioFiles.length;
    setImportingProgress({
      done: 0,
      total,
      label: `Escaneando 0/${total} ${total === 1 ? 'música' : 'músicas'}...`,
    });

    // Keep screen/CPU awake during large 1000+ song imports on Android
    let wakeLockSentinel: { release?: () => Promise<void> } | null = null;
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock) {
        wakeLockSentinel = await nav.wakeLock.request('screen');
      }
    } catch {
      // Ignore if WakeLock is unavailable or denied
    }

    const nowIso = new Date().toISOString();
    const pendingBatch: Track[] = [];
    const importedArtists: string[] = [];
    const importedTracksForEnrich: Track[] = [];
    let completedCount = 0;
    let firstLoaded = Boolean(currentTrackRef.current);
    let flushTimer: number | null = null;

    const flushBatch = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingBatch.length === 0) return;
      const chunk = pendingBatch.splice(0, pendingBatch.length);
      setTracks((prev) => [...chunk, ...prev]);

      if (!firstLoaded && !currentTrackRef.current && chunk.length > 0) {
        firstLoaded = true;
        const first = chunk[0];
        loadedTrackIdRef.current = first.id;
        setCurrentTrackId(first.id);
        setDuration(first.durationSec);
        soundEngine.loadTrack(first, false);
      }
    };

    const scheduleFlush = () => {
      // Larger batches for 1000+ imports so computeFullStats doesn't thrash the main thread
      const batchThreshold = total > 100 ? 24 : 5;
      if (pendingBatch.length >= batchThreshold) {
        flushBatch();
      } else if (flushTimer === null) {
        flushTimer = window.setTimeout(flushBatch, total > 100 ? 550 : 140);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        flushBatch();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    try {
      const concurrency = Math.min(3, total);
      let nextIndex = 0;

      const worker = async () => {
        while (nextIndex < total) {
          const i = nextIndex++;
          const file = audioFiles[i];
          try {
            const baseKey = file.name.replace(/\.[^/.]+$/, '').toLowerCase().trim();
            const sidecarLrc = lrcMap.get(baseKey);
            const meta = await parseAudioFile(file, sidecarLrc);
            const id = `trk-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
            await saveAudioBlob(id, file);
            // Only create eager objectUrl for first 20 tracks; remaining tracks load lazily from IndexedDB
            const objectUrl = i < 20 ? URL.createObjectURL(file) : undefined;

            const track: Track = applyManualOverrideIfPresent({
              id,
              title: meta.title,
              artist: meta.artist,
              artistId: slugifyId('art', meta.artist),
              album: meta.album,
              albumId: slugifyId('alb', `${meta.artist}-${meta.album}`),
              genre: meta.genre,
              durationSec: meta.durationSec,
              bpm:
                meta.bpm ??
                classifyTrackMoodAndProfile({
                  title: meta.title,
                  artist: meta.artist,
                  genre: meta.genre,
                  releaseYear: meta.year,
                  lyrics: meta.lyrics,
                }).estimatedBpm,
              formatLabel: meta.formatLabel,
              qualityLine: meta.qualityLine,
              sampleRateHz: meta.sampleRateHz,
              bitDepth: meta.bitDepth,
              channels: meta.channels,
              bitrateKbps: meta.bitrateKbps,
              releaseYear: meta.year,
              trackNumber: meta.trackNumber,
              coverUrl: meta.coverDataUrl ?? '',
              accentColor: pickAccentForString(`${meta.artist}-${meta.album}`),
              plays: 0,
              addedAtIso: nowIso,
              liked: false,
              audioProfile: estimateAudioProfileForGenre(meta.genre, meta.durationSec),
              lyrics: meta.lyrics,
              folderName: meta.folderName,
              localObjectUrl: objectUrl,
            });

            pendingBatch.push(track);
            importedTracksForEnrich.push(track);
            importedArtists.push(meta.artist);
            scheduleFlush();
          } catch {
            // Skip unreadable audio file without interrupting batch
          } finally {
            completedCount++;
            if (completedCount === total || completedCount % (total > 100 ? 4 : 1) === 0) {
              setImportingProgress({
                done: completedCount,
                total,
                label: `Escaneando ${completedCount}/${total} ${total === 1 ? 'música' : 'músicas'}...`,
              });
            }
            // Yield to event loop so UI scrolling & playback remain responsive
            await new Promise<void>((r) => window.setTimeout(r, 0));
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      flushBatch();

      if (importedArtists.length > 0) {
        setSettings((s) => ({ ...s, foldersCount: s.foldersCount + 1 }));
        void prefetchArtistsMetadata(importedArtists);
      }
      if (importedTracksForEnrich.length > 0) {
        void enrichTracksBatch(
          importedTracksForEnrich.map((t) => ({ ...t, hasCover: Boolean(t.coverUrl) })),
          applyTrackEnrichment,
          25
        );
      }
    } finally {
      document.removeEventListener('visibilitychange', onVisibility);
      if (wakeLockSentinel?.release) {
        void wakeLockSentinel.release().catch(() => undefined);
      }
      setImportingProgress(null);
    }
  }, [applyTrackEnrichment]);

  const handleUpdateTrackMeta = useCallback(
    (
      trackId: string,
      patch: {
        title: string;
        artist: string;
        album: string;
        genre: string;
        releaseYear: number;
        coverUrl?: string;
        applyCoverToAlbum?: boolean;
        applyMetadataToAlbum?: boolean;
        /** Automatic fix: write the file without permission/success toasts */
        quietFileWrite?: boolean;
      }
    ) => {
      const normalizedGenre = normalizeGenreLabel(patch.genre) || patch.genre;
      const newArtistId = slugifyId('art', patch.artist);
      const newAlbumId = slugifyId('alb', `${patch.artist}-${patch.album}`);
      const nowIso = new Date().toISOString();
      const targetSnapshot = tracksRef.current.find((t) => t.id === trackId);
      const oldAlbumIdSnapshot = targetSnapshot?.albumId;
      const affectedSiblingIds = new Set<string>(
        patch.applyMetadataToAlbum && oldAlbumIdSnapshot
          ? tracksRef.current
              .filter((t) => t.id !== trackId && t.albumId === oldAlbumIdSnapshot)
              .map((t) => t.id)
          : []
      );

      setTracks((prev) => {
        const target = prev.find((t) => t.id === trackId);
        const oldAlbumId = target?.albumId;
        const shouldPropagateMeta =
          Boolean(patch.applyMetadataToAlbum) && Boolean(oldAlbumId);

        return prev.map((t) => {
          if (t.id === trackId) {
            const updated: Track = {
              ...t,
              title: patch.title,
              artist: patch.artist,
              artistId: newArtistId,
              album: patch.album,
              albumId: newAlbumId,
              genre: normalizedGenre,
              releaseYear: patch.releaseYear,
              coverUrl: patch.coverUrl !== undefined ? patch.coverUrl : t.coverUrl,
              audioProfile: estimateAudioProfileForGenre(normalizedGenre, t.durationSec),
            };
            void saveManualTagOverride({
              overrideKey: getOverrideKeyForTrack(updated),
              trackId: updated.id,
              nativeUri: updated.nativeUri,
              title: updated.title,
              artist: updated.artist,
              album: updated.album,
              genre: updated.genre,
              releaseYear: updated.releaseYear,
              coverUrl: updated.coverUrl,
              updatedAtIso: nowIso,
            });
            return updated;
          }

          if (oldAlbumId && t.albumId === oldAlbumId) {
            if (shouldPropagateMeta) {
              const updatedSibling: Track = {
                ...t,
                artist: patch.artist,
                artistId: newArtistId,
                album: patch.album,
                albumId: newAlbumId,
                genre: normalizedGenre,
                releaseYear: patch.releaseYear,
                coverUrl:
                  patch.coverUrl !== undefined ? patch.coverUrl : t.coverUrl,
                audioProfile: estimateAudioProfileForGenre(normalizedGenre, t.durationSec),
              };
              void saveManualTagOverride({
                overrideKey: getOverrideKeyForTrack(updatedSibling),
                trackId: updatedSibling.id,
                nativeUri: updatedSibling.nativeUri,
                title: updatedSibling.title,
                artist: updatedSibling.artist,
                album: updatedSibling.album,
                genre: updatedSibling.genre,
                releaseYear: updatedSibling.releaseYear,
                coverUrl: updatedSibling.coverUrl,
                updatedAtIso: nowIso,
              });
              return updatedSibling;
            }
            if (patch.applyCoverToAlbum && patch.coverUrl !== undefined) {
              const updatedSibling: Track = { ...t, coverUrl: patch.coverUrl };
              void saveManualTagOverride({
                overrideKey: getOverrideKeyForTrack(updatedSibling),
                trackId: updatedSibling.id,
                nativeUri: updatedSibling.nativeUri,
                title: updatedSibling.title,
                artist: updatedSibling.artist,
                album: updatedSibling.album,
                genre: updatedSibling.genre,
                releaseYear: updatedSibling.releaseYear,
                coverUrl: updatedSibling.coverUrl,
                updatedAtIso: nowIso,
              });
              return updatedSibling;
            }
          }
          return t;
        });
      });

      if (writeTagsToFilesRef.current) {
        const coverData =
          patch.coverUrl && patch.coverUrl.startsWith('data:image/') ? patch.coverUrl : undefined;
        for (const t of tracksRef.current) {
          if (t.id === trackId) {
            queueTagFileWrite(
              {
                ...t,
                title: patch.title,
                artist: patch.artist,
                album: patch.album,
                genre: normalizedGenre,
                releaseYear: patch.releaseYear,
              },
              { coverDataUrl: coverData, quiet: patch.quietFileWrite }
            );
          } else if (affectedSiblingIds.has(t.id)) {
            queueTagFileWrite(
              {
                ...t,
                artist: patch.artist,
                album: patch.album,
                genre: normalizedGenre,
                releaseYear: patch.releaseYear,
              },
              { coverDataUrl: patch.applyCoverToAlbum ? coverData : undefined }
            );
          }
        }
      }

      setEvents((prev) =>
        prev.map((ev) => {
          if (ev.trackId === trackId) {
            return {
              ...ev,
              title: patch.title,
              artist: patch.artist,
              album: patch.album,
              genre: normalizedGenre,
              year: patch.releaseYear,
            };
          }
          if (affectedSiblingIds.has(ev.trackId)) {
            return {
              ...ev,
              artist: patch.artist,
              album: patch.album,
              genre: normalizedGenre,
              year: patch.releaseYear,
            };
          }
          return ev;
        })
      );
    },
    []
  );

  const handleUpdateAlbumCover = useCallback((albumId: string, coverUrl: string) => {
    const nowIso = new Date().toISOString();
    if (writeTagsToFilesRef.current && coverUrl.startsWith('data:image/')) {
      for (const t of tracksRef.current) {
        if (t.albumId === albumId) queueTagFileWrite(t, { coverDataUrl: coverUrl });
      }
    }
    setTracks((prev) =>
      prev.map((t) => {
        if (t.albumId !== albumId) return t;
        const updated = { ...t, coverUrl };
        void saveManualTagOverride({
          overrideKey: getOverrideKeyForTrack(updated),
          trackId: updated.id,
          nativeUri: updated.nativeUri,
          title: updated.title,
          artist: updated.artist,
          album: updated.album,
          genre: updated.genre,
          releaseYear: updated.releaseYear,
          coverUrl: updated.coverUrl,
          updatedAtIso: nowIso,
        });
        return updated;
      })
    );
  }, []);

  const handleDeleteTrack = useCallback((trackId: string) => {
    evictLookaheadEntry(trackId);
    void deleteAudioBlob(trackId);
    setTracks((prev) => {
      const target = prev.find((t) => t.id === trackId);
      if (target?.localObjectUrl) URL.revokeObjectURL(target.localObjectUrl);
      const next = prev.filter((t) => t.id !== trackId);
      if (currentTrackRef.current?.id === trackId) {
        soundEngine.pause();
        const fallback = next[0] ?? null;
        setCurrentTrackId(fallback?.id ?? null);
        loadedTrackIdRef.current = null;
      }
      return next;
    });
  }, []);

  const handleAutoFetchLyrics = useCallback(
    async (track: Track, forceRefresh = false): Promise<boolean> => {
      if (!track.title.trim()) return false;
      setFetchingLyricsTrackId(track.id);
      try {
        const rec = await fetchAndCacheLyrics(
          {
            artist: track.artist,
            title: track.title,
            album: track.album,
            durationSec: track.durationSec,
          },
          { forceRefresh }
        );
        if (rec && rec.lines.length > 0) {
          setTracks((prev) =>
            prev.map((t) => (t.id === track.id ? { ...t, lyrics: rec.lines } : t))
          );
          return true;
        }
        return false;
      } finally {
        setFetchingLyricsTrackId((cur) => (cur === track.id ? null : cur));
      }
    },
    []
  );

  // Automatically resolve lyrics (offline IndexedDB cache first, then LRCLIB API) for the active track
  useEffect(() => {
    if (!currentTrack || currentTrack.lyrics.length > 0) return;
    void handleAutoFetchLyrics(currentTrack, false);
  }, [currentTrack?.id, currentTrack?.lyrics.length, handleAutoFetchLyrics]);

  const handleSaveLyrics = useCallback(
    (trackId: string, rawText: string, source: CachedLyricsRecord['source'] = 'manual') => {
      const target = tracksRef.current.find((t) => t.id === trackId);
      const parsedLines = parseLyricsTextToLines(rawText, target?.durationSec ?? 180);
      setTracks((prev) =>
        prev.map((t) => (t.id === trackId ? { ...t, lyrics: parsedLines } : t))
      );
      if (target) {
        void saveLyricsToOfflineCache(
          target.artist,
          target.title,
          target.album,
          rawText,
          target.durationSec,
          source
        );
      }
    },
    []
  );

  const handleToggleLike = useCallback((trackId: string) => {
    setTracks((prev) =>
      prev.map((t) =>
        t.id === trackId
          ? { ...t, liked: !t.liked, likedAtIso: !t.liked ? new Date().toISOString() : undefined }
          : t
      )
    );
  }, []);

  const formatDateDash = () => {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${now.getFullYear()}`;
  };

  const handleCreatePlaylist = useCallback((name: string, trackIds: string[]): UserPlaylist => {
    const created: UserPlaylist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      trackIds: Array.from(new Set(trackIds)),
      createdAtLabel: formatDateDash(),
    };
    setPlaylists((prev) => [created, ...prev]);
    return created;
  }, []);

  const handleUpdatePlaylistTracks = useCallback((playlistId: string, trackIds: string[]) => {
    setPlaylists((prev) =>
      prev.map((pl) => (pl.id === playlistId ? { ...pl, trackIds } : pl))
    );
  }, []);

  const handleRenamePlaylist = useCallback((playlistId: string, name: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => (pl.id === playlistId ? { ...pl, name } : pl))
    );
  }, []);

  const handleDeletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
  }, []);

  const handleBookmarkDynamicPlaylist = useCallback(
    (dynPl: DynamicPlaylist, coverUrl: string) => {
      const existing = playlists.find((p) => p.savedFromDynamicId === dynPl.id);
      if (existing) {
        triggerHaptic('light');
        showToast(
          {
            message: i18nValue.tr(
              'Playlist já salva na Biblioteca',
              'Playlist already saved in Library'
            ),
            actionLabel: i18nValue.tr('Abrir', 'Open'),
            onAction: () => navigate({ type: 'playlist-detail', playlistId: existing.id }),
            secondaryLabel: i18nValue.tr('Desfazer', 'Undo'),
            onSecondary: () => {
              handleDeletePlaylist(existing.id);
              showToast(
                {
                  message: i18nValue.tr(
                    'Playlist removida da Biblioteca',
                    'Playlist removed from Library'
                  ),
                },
                2400
              );
            },
          },
          4500
        );
        return;
      }

      const snapshot: UserPlaylist = {
        id: `pl-dyn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: dynPl.title,
        trackIds: Array.from(new Set(dynPl.trackIds)),
        createdAtLabel: formatDateDash(),
        coverUrl: coverUrl || undefined,
        reasonText: dynPl.reasonText,
        savedFromDynamicId: dynPl.id,
        savedAtIso: new Date().toISOString(),
        isHouseSuggestion: true,
      };
      setPlaylists((prev) => [snapshot, ...prev]);
      triggerHaptic('success');
      showToast(
        {
          message: i18nValue.tr('Playlist salva na Biblioteca', 'Playlist saved to Library'),
          actionLabel: i18nValue.tr('Abrir', 'Open'),
          onAction: () => navigate({ type: 'playlist-detail', playlistId: snapshot.id }),
        },
        3600
      );
    },
    [playlists, showToast, navigate, handleDeletePlaylist, i18nValue]
  );

  const handleMiniPlayerDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.y < -28 || info.velocity.y < -320) {
        triggerHaptic('light');
        setPendingPlayerMorphVelocity(Math.max(0, -info.velocity.y));
        navigate({ type: 'player' });
      }
    },
    [navigate]
  );

  const handleTogglePlaylistTrack = useCallback((trackId: string) => {
    setPlaylists((prev) => {
      const existingQuick = prev.find((p) => p.id === 'pl-saved-favorites') ?? prev[0];
      if (!existingQuick) {
        return [
          {
            id: 'pl-saved-favorites',
            name: 'Minha Lista',
            trackIds: [trackId],
            createdAtLabel: formatDateDash(),
          },
        ];
      }
      const hasTrack = existingQuick.trackIds.includes(trackId);
      const nextIds = hasTrack
        ? existingQuick.trackIds.filter((id) => id !== trackId)
        : [...existingQuick.trackIds, trackId];
      return prev.map((p) => (p.id === existingQuick.id ? { ...p, trackIds: nextIds } : p));
    });
  }, []);

  const handleSaveDiary = useCallback((entry: Omit<DiaryEntry, 'id'>) => {
    setDiaryEntries((prev) => [{ ...entry, id: `diary-${Date.now()}` }, ...prev]);
  }, []);

  const handleDeleteDiary = useCallback((entryId: string) => {
    setDiaryEntries((prev) => prev.filter((d) => d.id !== entryId));
  }, []);

  const handleClearStats = useCallback(() => {
    setEvents([]);
    rebuildRewindArchive([]);
    setTracks((prev) => prev.map((t) => ({ ...t, plays: 0, lastPlayedIso: undefined })));
  }, []);

  const handleExportStatsBackup = useCallback(async () => {
    const payload = createStatsBackupPayload({
      tracks: tracksRef.current,
      events,
      diaryEntries,
      playlists,
      settings: settingsRef.current,
    });
    return await triggerStatsBackupDownload(payload);
  }, [events, diaryEntries, playlists]);

  const handleImportStatsBackup = useCallback(
    (backup: SounderStatsBackup) => {
      const currentTracks = tracksRef.current;
      const localById = new Map<string, Track>();
      const localByKey = new Map<string, Track>();
      currentTracks.forEach((t) => {
        localById.set(t.id, t);
        localByKey.set(normalizeTrackMatchKey(t.title, t.artist), t);
      });

      const backupIdToLocalId = new Map<string, string>();
      const resolveLocalId = (oldId: string, title?: string, artist?: string): string => {
        if (oldId && localById.has(oldId)) {
          backupIdToLocalId.set(oldId, oldId);
          return oldId;
        }
        if (oldId && backupIdToLocalId.has(oldId)) {
          return backupIdToLocalId.get(oldId)!;
        }
        if (title && artist) {
          const matched = localByKey.get(normalizeTrackMatchKey(title, artist));
          if (matched) {
            if (oldId) backupIdToLocalId.set(oldId, matched.id);
            return matched.id;
          }
        }
        return oldId;
      };

      // Pre-map trackStats IDs
      const statsByLocalId = new Map<string, (typeof backup.trackStats)[number]>();
      backup.trackStats.forEach((st) => {
        const mappedId = resolveLocalId(st.id, st.title, st.artist);
        if (localById.has(mappedId)) {
          statsByLocalId.set(mappedId, st);
        }
      });

      // Remap listening events to local track IDs when matched
      const restoredEvents: ListeningEvent[] = backup.events.map((ev) => ({
        ...ev,
        trackId: resolveLocalId(ev.trackId, ev.title, ev.artist),
      }));

      // Fallback play counts & lastPlayed from events if not present in trackStats
      const eventStatsByLocalId = new Map<string, { plays: number; lastPlayedIso: string }>();
      restoredEvents.forEach((ev) => {
        const cur = eventStatsByLocalId.get(ev.trackId);
        if (!cur) {
          eventStatsByLocalId.set(ev.trackId, { plays: 1, lastPlayedIso: ev.playedAtIso });
        } else {
          cur.plays += 1;
          if (Date.parse(ev.playedAtIso) > Date.parse(cur.lastPlayedIso)) {
            cur.lastPlayedIso = ev.playedAtIso;
          }
        }
      });

      const restoredTracks: Track[] = currentTracks.map((t) => {
        const st = statsByLocalId.get(t.id);
        const evAgg = eventStatsByLocalId.get(t.id);
        const plays = st ? st.plays : evAgg ? evAgg.plays : 0;
        const lastPlayedIso = st?.lastPlayedIso ?? evAgg?.lastPlayedIso ?? undefined;
        const liked = st ? st.liked : false;
        const releaseYear =
          t.releaseYear >= 1900 ? t.releaseYear : st?.releaseYear ?? t.releaseYear;
        const genre =
          t.genre && t.genre !== 'Alternativo' ? t.genre : st?.genre ?? t.genre;
        return {
          ...t,
          plays,
          liked,
          lastPlayedIso,
          releaseYear,
          genre,
        };
      });

      const restoredDiary: DiaryEntry[] = backup.diaryEntries.map((d) => ({
        ...d,
        trackId: backupIdToLocalId.get(d.trackId) ?? d.trackId,
      }));

      const restoredPlaylists: UserPlaylist[] =
        backup.playlists.length > 0
          ? backup.playlists.map((p) => ({
              ...p,
              trackIds: Array.from(
                new Set(p.trackIds.map((tid) => backupIdToLocalId.get(tid) ?? tid))
              ),
            }))
          : playlists;

      const nextSettings: AppSettings = {
        ...settingsRef.current,
        ...(backup.settings?.playCountThresholdPct !== undefined
          ? { playCountThresholdPct: backup.settings.playCountThresholdPct }
          : {}),
        ...(backup.settings?.autoUpdate !== undefined
          ? { autoUpdate: backup.settings.autoUpdate }
          : {}),
        ...(backup.settings?.fadeSeconds !== undefined
          ? { fadeSeconds: backup.settings.fadeSeconds }
          : {}),
        ...(backup.settings?.replayGain !== undefined
          ? { replayGain: backup.settings.replayGain }
          : {}),
        ...(backup.settings?.theme !== undefined ? { theme: backup.settings.theme } : {}),
      };

      setTracks(restoredTracks);
      setEvents(restoredEvents);
      rebuildRewindArchive(restoredEvents);
      setDiaryEntries(restoredDiary);
      if (backup.playlists.length > 0) {
        setPlaylists(restoredPlaylists);
      }
      setSettings(nextSettings);

      // Persist immediately so restored stats survive immediate reload
      const serializableTracks = restoredTracks.map(({ localObjectUrl: _ignored, ...rest }) => rest);
      void saveLibrary({
        tracks: serializableTracks,
        events: restoredEvents,
        diaryEntries: restoredDiary,
        playlists: restoredPlaylists,
        profileBannerUrl,
        hasCompletedOnboarding,
        equalizer: eqState,
        settings: nextSettings,
      });
    },
    [playlists, profileBannerUrl, hasCompletedOnboarding, eqState, saveLibrary]
  );

  const triggerImportFiles = useCallback(() => fileInputRef.current?.click(), []);
  const triggerImportFolder = useCallback(async () => {
    // 1. Native Android APK: open real system folder picker (ACTION_OPEN_DOCUMENT_TREE) & scan audio + .lrc recursively
    if (isNativeAndroidApp()) {
      await pickAndScanFolderNative();
      return;
    }

    // 2. Modern Web File System Access API (recursive folder read) when supported
    const win = window as unknown as {
      showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const collected: File[] = [];
        const walk = async (handle: FileSystemDirectoryHandle) => {
          for await (const entry of (
            handle as unknown as AsyncIterable<[string, FileSystemHandle]>
          )) {
            const [, child] = entry;
            if (child.kind === 'file') {
              const file = await (child as FileSystemFileHandle).getFile();
              collected.push(file);
            } else if (child.kind === 'directory') {
              await walk(child as FileSystemDirectoryHandle);
            }
          }
        };
        await walk(dirHandle);
        if (collected.length > 0) {
          void handleImportFiles(collected);
        }
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }

    folderInputRef.current?.click();
  }, [handleImportFiles]);

  // Edited tags are also saved into the audio files (FLAC / MP3), unless turned off in Settings
  const writeTagsToFilesRef = useRef(settings.writeTagsToFiles !== false);
  writeTagsToFilesRef.current = settings.writeTagsToFiles !== false && isNativeAndroidApp();
  useEffect(() => {
    let writtenCount = 0;
    let writtenTimer = 0;
    let askedAccess = false;
    let toldUnsupported = false;
    const waitingForAccess: string[] = [];
    configureTagFileWriter({
      getPlayingTrackId: () => currentTrackRef.current?.id ?? null,
      onResult: (trackId, res, quiet) => {
        if (quiet) return; // automatic tag fixes: the fix itself is announced
        if (res?.written) {
          writtenCount += 1;
          window.clearTimeout(writtenTimer);
          writtenTimer = window.setTimeout(() => {
            const n = writtenCount;
            writtenCount = 0;
            showToastRef.current?.({
              message:
                languageRef.current === 'en'
                  ? n === 1 ? 'Tags saved to the file' : `Tags saved to ${n} files`
                  : n === 1 ? 'Tags gravadas no arquivo' : `Tags gravadas em ${n} arquivos`,
            });
          }, 900);
          return;
        }
        if (res?.needsWriteAccess) {
          waitingForAccess.push(trackId);
          if (askedAccess) return;
          askedAccess = true;
          showToastRef.current?.(
            {
              message:
                languageRef.current === 'en'
                  ? 'Saved in the app. To also save into the file, allow editing the folder.'
                  : 'Salvo no app. Para gravar no arquivo, permita editar a pasta.',
              actionLabel: languageRef.current === 'en' ? 'Allow' : 'Permitir',
              onAction: () => {
                void pickAndScanFolderNative().then((r) => {
                  if (!r?.started) return;
                  askedAccess = false;
                  const ids = waitingForAccess.splice(0, waitingForAccess.length);
                  for (const id of ids) {
                    const t = tracksRef.current.find((x) => x.id === id);
                    if (t) queueTagFileWrite(t);
                  }
                });
              },
            },
            7000
          );
          return;
        }
        if (res?.unsupported && !toldUnsupported) {
          toldUnsupported = true;
          showToastRef.current?.({
            message:
              languageRef.current === 'en'
                ? 'This format only keeps the edit in the app (files: FLAC and MP3).'
                : 'Esse formato guarda a edição só no app (arquivos: FLAC e MP3).',
          });
        }
      },
    });
    return () => window.clearTimeout(writtenTimer);
  }, []);
  useEffect(() => {
    flushTagFileWrites();
  }, [currentTrackId]);

  // Songs without artist/title tags: look the file name up online once and fix confident matches
  const handleUpdateTrackMetaRef = useRef<typeof handleUpdateTrackMeta | null>(null);
  handleUpdateTrackMetaRef.current = handleUpdateTrackMeta;
  const hasTracks = tracks.length > 0;
  useEffect(() => {
    if (!hasTracks) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const candidates = tagFixCandidates(tracksRef.current, 20);
      let fixed = 0;
      for (const t of candidates) {
        if (cancelled) return;
        const fix = await findTagFix(t);
        if (cancelled) return;
        if (fix) {
          fixed += 1;
          handleUpdateTrackMetaRef.current?.(t.id, {
            ...fix,
            applyCoverToAlbum: false,
            applyMetadataToAlbum: false,
            quietFileWrite: true,
          });
        }
        await new Promise((r) => window.setTimeout(r, 700));
      }
      if (fixed > 0 && !cancelled) {
        showToastRef.current?.({
          message:
            languageRef.current === 'en'
              ? `Fixed missing tags on ${fixed} ${fixed === 1 ? 'song' : 'songs'}`
              : `Tags corrigidas em ${fixed} ${fixed === 1 ? 'mÃºsica' : 'mÃºsicas'}`,
        });
      }
    }, 20000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hasTracks]);

  // Now Playing look (Settings > Player): attributes on <html> + the scrubber's store
  useLayoutEffect(() => {
    applyPlayerAppearance(playerAppearanceFromSettings(settings));
  }, [settings.playerCoverShape, settings.playerBackground, settings.playerTimeline]); // eslint-disable-line react-hooks/exhaustive-deps

  // Continuous folder watch: new files in the imported folders join the library on their own.
  // Runs a while after launch, some time after the app comes back to the foreground, and every
  // 15 min, never more than once every 10 min. Only files missing from the library are read.
  // Never right after the screen comes back: listing the folders competes with the first frames
  // (the app stayed black for seconds after unlocking the phone).
  const autoRescanFolders = settings.autoRescanFolders !== false;
  useEffect(() => {
    if (!isNativeAndroidApp() || !autoRescanFolders) return;
    let lastRun = 0;
    let visibleTimer: number | null = null;
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      if (importingProgressRef.current) return; // a visible scan is already running
      const now = Date.now();
      if (now - lastRun < 10 * 60 * 1000) return;
      lastRun = now;
      const known = tracksRef.current.map((t) => t.nativeUri).filter((u): u is string => Boolean(u));
      if (known.length === 0) return; // nothing imported yet: the first import is the user's
      void scanForNewFilesNative([...known, ...loadDuplicateScanUris()]);
    };
    const first = window.setTimeout(run, 15000);
    const interval = window.setInterval(run, 15 * 60 * 1000);
    const onVisible = () => {
      if (visibleTimer !== null) window.clearTimeout(visibleTimer);
      visibleTimer = null;
      if (document.visibilityState === 'visible') visibleTimer = window.setTimeout(run, 25000);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
      if (visibleTimer !== null) window.clearTimeout(visibleTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [autoRescanFolders]);

  // Resume diagnostics: how long the first frames take after the app comes back to the screen,
  // and which long tasks block them (read with the debugger: localStorage sounder_resume_diag_v1)
  useEffect(() => {
    let hiddenAt = document.visibilityState === 'hidden' ? performance.now() : 0;
    let longTasks: number[] | null = null;
    let observer: PerformanceObserver | null = null;
    try {
      observer = new PerformanceObserver((list) => {
        if (!longTasks) return;
        for (const e of list.getEntries()) longTasks.push(Math.round(e.duration));
      });
      observer.observe({ type: 'longtask', buffered: false });
    } catch {
      observer = null;
    }
    const onVis = () => {
      const now = performance.now();
      if (document.visibilityState === 'hidden') {
        hiddenAt = now;
        return;
      }
      const hiddenMs = hiddenAt ? Math.round(now - hiddenAt) : 0;
      longTasks = [];
      requestAnimationFrame(() => {
        const firstFrameMs = Math.round(performance.now() - now);
        window.setTimeout(() => {
          try {
            const key = 'sounder_resume_diag_v1';
            const prev = JSON.parse(localStorage.getItem(key) || '[]') as unknown[];
            prev.push({ at: new Date().toISOString(), hiddenMs, firstFrameMs, longTasks: longTasks ?? [] });
            localStorage.setItem(key, JSON.stringify(prev.slice(-15)));
          } catch {
            // diagnostics only
          }
          longTasks = null;
        }, 4000);
      });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  // Pull-to-refresh handler for LibraryScreen (native folder rescan or IndexedDB/metadata refresh)
  const handleRefreshLibrary = useCallback(async () => {
    if (isNativeAndroidApp()) {
      const res = await rescanSavedFolderNative();
      if (res?.started) {
        return;
      }
      await pickAndScanFolderNative();
      return;
    }

    const dbState = await loadLibraryStateFromDb<SavedLibraryState>().catch(() => null);
    if (dbState?.tracks?.length) {
      setTracks((prev) => {
        if (prev.length === 0) return dbState.tracks;
        const existingIds = new Set(prev.map((t) => t.id));
        const missing = dbState.tracks.filter((t) => !existingIds.has(t.id));
        return missing.length > 0 ? [...prev, ...missing] : prev;
      });
    }

    const artistNames = Array.from(new Set(tracksRef.current.map((t) => t.artist).filter(Boolean)));
    if (artistNames.length > 0) {
      void prefetchArtistsMetadata(artistNames.slice(0, 30));
    }

    // Recompute stats cleanly after refresh
    setStats(computeFullStats(visibleTracksRef.current, events, diaryEntries, activeLanguage));
  }, [events, diaryEntries, activeLanguage]);

  const showBottomChrome = currentScreen.type !== 'onboarding';

  // The mini-player row stays mounted under the open player: the morph progress collapses it
  // (MiniPlayerMorphCollapse), so it grows back in sync with the sheet on close.
  const showMiniPlayer =
    showBottomChrome &&
    currentTrack !== null &&
    baseScreen.type !== 'settings';

  // Tab highlight follows the screen under the player, so it never jumps when the player closes
  const isInsideSearchFlow =
    navStack[0]?.type === 'search' &&
    baseScreen.type !== 'lyrics' &&
    baseScreen.type !== 'equalizer' &&
    baseScreen.type !== 'settings';

  const isHomeTab =
    baseScreen.type === 'home' ||
    baseScreen.type === 'smart-playlist' ||
    baseScreen.type === 'dynamic-playlist-detail';
  const isSearchTab = baseScreen.type === 'search' || isInsideSearchFlow;
  const isLibraryTab =
    !isSearchTab &&
    (baseScreen.type === 'library' ||
      baseScreen.type === 'playlist-detail' ||
      baseScreen.type === 'lyrics' ||
      baseScreen.type === 'equalizer' ||
      baseScreen.type === 'album-detail' ||
      baseScreen.type === 'artist-detail');
  const isStatsTab =
    !isSearchTab &&
    (baseScreen.type === 'stats-overview' ||
      baseScreen.type === 'track-stats');

  const isLightTheme = (settings.theme ?? 'dark') === 'light';
  const isPlayerBackdropScreen =
    currentScreen.type === 'player' || currentScreen.type === 'lyrics';
  const monoPrimary = isLightTheme ? '#09090B' : '#FFFFFF';
  // Accent CSS variables. CSS variables are inherited, so changing them on the app root when the
  // player opened restyled every element of the app (6,000+ with the kept-alive tabs: ~250ms on
  // slow phones). The root only carries the theme values; the player subtree always carries the
  // cover values; only the small bottom dock switches between them.
  const buildAccentVars = (forPlayer: boolean): React.CSSProperties =>
    ({
      ['--nav-active' as string]: monoPrimary,
      ['--nav-inactive' as string]:
        forPlayer && !isLightTheme && playerAmbientPalette.hasCover
          ? playerAmbientPalette.playerNavInactive
          : isLightTheme
            ? '#9CA3AF'
            : 'rgba(255, 255, 255, 0.42)',
      ['--cover-accent' as string]: forPlayer
        ? (isLightTheme ? playerAmbientPalette.accentDark : playerAmbientPalette.titleColor)
        : monoPrimary,
      ['--cover-accent-fill' as string]:
        forPlayer && playerAmbientPalette.hasCover
          ? (isLightTheme ? playerAmbientPalette.accentDark : playerAmbientPalette.accent)
          : monoPrimary,
      ['--cover-accent-ink' as string]:
        forPlayer && playerAmbientPalette.hasCover
          ? (isLightTheme ? '#FFFFFF' : playerAmbientPalette.accentInk)
          : (isLightTheme ? '#FFFFFF' : '#09090B'),
      ['--cover-accent-soft' as string]: forPlayer
        ? (isLightTheme ? playerAmbientPalette.accentLightSoftBg : playerAmbientPalette.glassBtnBg)
        : (isLightTheme ? 'rgba(9, 9, 11, 0.08)' : 'rgba(255, 255, 255, 0.12)'),
      ['--cover-accent-border' as string]: forPlayer
        ? (isLightTheme ? playerAmbientPalette.accentLightBorder : playerAmbientPalette.glassBtnBorder)
        : (isLightTheme ? 'rgba(9, 9, 11, 0.16)' : 'rgba(255, 255, 255, 0.18)'),
    }) as React.CSSProperties;
  const rootAccentVars = buildAccentVars(false);
  const playerAccentVars = buildAccentVars(true);
  return (
    <I18nContext.Provider value={i18nValue}>
    <MotionConfig reducedMotion="user">
    <div
      style={rootAccentVars}
      className="min-h-dvh w-full bg-[#040407] flex items-center justify-center frame:py-4 frame:px-4"
    >
      {/* Hidden Real Audio File & Folder Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        accept="audio/*"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Native 6.3" Android Viewport Shell with subtle iOS scale(0.97) depth recoil when a BottomSheet opens */}
      <motion.div
        animate={{ scale: activeSheetCount > 0 ? 0.97 : 1 }}
        transition={springSheet}
        className="app-shell-canvas relative w-full h-dvh frame:w-auto frame:h-[min(915px,calc(100dvh-2rem))] frame:aspect-[412/915] frame:max-w-[412px] frame:rounded-[42px] overflow-hidden flex flex-col"
        style={{ willChange: activeSheetCount > 0 ? 'transform' : 'auto' }}
      >
        {/* Full-Bleed Blurred Album Cover Backdrop on Now Playing & Lyrics; Pure Black on Home, Library, Stats & Search */}
        {currentScreen.type === 'lyrics' && (
          <AmbientCoverBackdrop
            coverUrl={currentTrack?.coverUrl ?? ''}
            palette={playerAmbientPalette}
            intensity="player"
          />
        )}

        {libraryLoadError !== null && <ProblemScreen kind="library" details={libraryLoadError} />}

        {/* Animated App Launch Splash Overlay */}
        <AnimatePresence>
          {showLaunchSplash && (
            <AppSplashOverlay
              ready={libraryReady}
              complete={visibleTracks.length < 4 || dynamicPlaylists.length > 0}
              onFinish={() => {
                setShowLaunchSplash(false);
                if (
                  shouldShowWhatsNewOnLaunch() &&
                  currentScreenRef.current.type !== 'onboarding'
                ) {
                  // A changelog only means something to someone who used the app before:
                  // a brand-new user (empty library) goes straight to the welcome instead
                  let usedBefore = tracksRef.current.length > 0;
                  try {
                    usedBefore ||= localStorage.getItem(WHATS_NEW_DISMISSED_KEY) != null;
                  } catch {
                    /* storage blocked */
                  }
                  if (usedBefore) setShowWhatsNew(true);
                  else dismissWhatsNewForCurrentRelease();
                }
              }}
            />
          )}
        </AnimatePresence>

        {/* Startup What's New / Updates Popup */}
        <WhatsNewModal open={showWhatsNew} onClose={() => setShowWhatsNew(false)} />

        {/* Main Screen Viewport: 4 Keep-Alive Root Tabs with Independent Scroll + Detail Overlay */}
        <div
          ref={viewportSwipeRef}
          data-morph-base="true"
          onTouchStart={(e) => {
            const target = e.target as HTMLElement;
            // Anything that scrolls or drags sideways keeps the gesture: pills, carousels, sliders
            if (startsInHorizontalScroller(target, e.currentTarget)) return;
            const touch = e.touches[0];
            if (!touch) return;
            (viewportSwipeRef.current as unknown as { __tabSwipe?: { x: number; y: number } }).__tabSwipe = {
              x: touch.clientX,
              y: touch.clientY,
            };
          }}
          onTouchEnd={(e) => {
            const el = viewportSwipeRef.current as unknown as {
              __tabSwipe?: { x: number; y: number };
            } | null;
            const origin = el?.__tabSwipe;
            if (el) el.__tabSwipe = undefined;
            if (!origin) return;
            const touch = e.changedTouches[0];
            if (!touch) return;
            const dx = touch.clientX - origin.x;
            const dy = Math.abs(touch.clientY - origin.y);
            if (Math.abs(dx) < 64 || Math.abs(dx) < dy * 1.4) return;

            const rootOrder: RootTabKey[] = ['home', 'library', 'stats-overview', 'search'];
            const currentIdx = rootOrder.indexOf(currentScreen.type as RootTabKey);
            if (currentIdx === -1) return;
            const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
            if (nextIdx < 0 || nextIdx >= rootOrder.length) return;
            const targetTab = rootOrder[nextIdx];
            triggerHaptic('selection');
            // A transition: the App re-render is time-sliced instead of freezing the gesture
            startTransition(() => navigateRootTab({ type: targetTab }));
          }}
          className="relative flex-1 overflow-hidden"
        >
          {/* Keep-Alive Root Tab 1: HOME */}
          {(visitedRootTabs.home || currentScreen.type === 'home') && (
            <div
              ref={(el) => {
                tabScrollRefs.current.home = el;
              }}
              onScroll={(e) => {
                if (currentScreenRef.current.type === 'home') {
                  rememberTabScroll('home', e.currentTarget);
                }
              }}
              className={getRootTabClass('home')}
              onAnimationEnd={parkExitedRootTab}
            >
              <MemoHomeScreen
                tracks={visibleTracks}
                events={events}
                stats={stats}
                dynamicPlaylists={housePlaylists}
                onOpenMoodCheckIn={openMoodCheckIn}
                onOpenRewind={openRewind}
                savedPlaylists={playlists}
                currentTrackId={currentTrack?.id ?? null}
                isPlaying={isPlaying}
                profileBannerUrl={profileBannerUrl}
                onNavigate={navigate}
                onPlayTrack={handlePlayTrack}
                onRefreshDynamicPlaylists={handleRefreshDynamicPlaylists}
                onBookmarkDynamicPlaylist={handleBookmarkDynamicPlaylist}
                onOpenTrackMenu={handleOpenTrackMenu}
                onCreatePlaylist={handleCreatePlaylist}
                onTriggerImportFiles={triggerImportFiles}
                onTriggerImportFolder={triggerImportFolder}
              />
            </div>
          )}

          {/* Keep-Alive Root Tab 2: LIBRARY */}
          {(visitedRootTabs.library || currentScreen.type === 'library') && (
            <>
              <div
                ref={(el) => {
                  tabScrollRefs.current.library = el;
                  libraryFastScrollRef.current = el;
                }}
                onScroll={(e) => {
                  if (currentScreenRef.current.type === 'library') {
                    rememberTabScroll('library', e.currentTarget);
                  }
                }}
                className={getRootTabClass('library')}
              onAnimationEnd={parkExitedRootTab}
              >
                <MemoLibraryScreen
                  tracks={visibleTracks}
                  albums={stats.derivedAlbums}
                  artists={stats.derivedArtists}
                  playlists={playlists}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  initialTab={libraryTabReq.initialTab}
                  genreFilter={libraryTabReq.genreFilter}
                  navRequestId={libraryTabReq.id}
                  onBack={goBack}
                  onNavigate={navigate}
                  onPlayTrack={handlePlayTrack}
                  onQueueTrackNext={handleQueueTrackNext}
                  onBatchQueueNext={handleBatchQueueNext}
                  onBatchAddToQueueEnd={handleBatchAddToQueueEnd}
                  onBatchToggleLike={handleBatchToggleLike}
                  onOpenTrackMenu={handleOpenTrackMenu}
                  onRefreshLibrary={handleRefreshLibrary}
                  onTriggerImportFiles={triggerImportFiles}
                  onTriggerImportFolder={triggerImportFolder}
                  onUpdateTrackMeta={handleUpdateTrackMeta}
                  onDeleteTrack={handleDeleteTrack}
                  onCreatePlaylist={handleCreatePlaylist}
                />
              </div>
              <FastScrollbar
                scrollElRef={libraryFastScrollRef}
                active={currentScreen.type === 'library'}
              />
            </>
          )}

          {/* Keep-Alive Root Tab 3: STATS OVERVIEW */}
          {(visitedRootTabs['stats-overview'] || currentScreen.type === 'stats-overview') && (
            <div
              ref={(el) => {
                tabScrollRefs.current['stats-overview'] = el;
              }}
              onScroll={(e) => {
                if (currentScreenRef.current.type === 'stats-overview') {
                  rememberTabScroll('stats-overview', e.currentTarget);
                }
              }}
              className={getRootTabClass('stats-overview')}
              onAnimationEnd={parkExitedRootTab}
            >
              <MemoStatsOverviewScreen
                stats={stats}
                tracks={visibleTracks}
                events={events}
                diaryEntries={diaryEntries}
                currentTrackId={currentTrack?.id ?? null}
                isPlaying={isPlaying}
                initialTab={statsTabReq.initialTab}
                initialDateKey={statsTabReq.initialDateKey}
                navRequestId={statsTabReq.id}
                onBack={goBack}
                onNavigate={navigate}
                onPlayTrack={handlePlayTrack}
                onTriggerImport={triggerImportFiles}
                isUnlimited={billing.isUnlimited}
                hasFullAccess={billing.hasFullAccess}
                onOpenPaywall={handleOpenPaywall}
                onOpenRewind={openRewind}
              />
            </div>
          )}

          {/* Keep-Alive Root Tab 4: SEARCH */}
          {(visitedRootTabs.search || currentScreen.type === 'search') && (
            <div
              ref={(el) => {
                tabScrollRefs.current.search = el;
              }}
              onScroll={(e) => {
                if (currentScreenRef.current.type === 'search') {
                  rememberTabScroll('search', e.currentTarget);
                }
              }}
              className={getRootTabClass('search')}
              onAnimationEnd={parkExitedRootTab}
            >
              <MemoSearchScreen
                tracks={visibleTracks}
                albums={stats.derivedAlbums}
                currentTrackId={currentTrack?.id ?? null}
                isPlaying={isPlaying}
                initialQuery={searchTabReq.initialQuery}
                navRequestId={searchTabReq.id}
                onBack={goBack}
                onNavigate={navigate}
                onPlayTrack={handlePlayTrack}
                onOpenTrackMenu={handleOpenTrackMenu}
                onTriggerImportFiles={triggerImportFiles}
              />
            </div>
          )}

          {/* Non-Root / Detail Screens Scroll Container */}
          {!isRootTabType(baseScreen.type) && (
            <div
              ref={detailScrollRef}
              className={`screen-scroll absolute inset-0 overflow-y-auto no-scrollbar ${
                baseScreen.type !== 'artist-detail'
                  ? 'pt-[env(safe-area-inset-top,0px)]'
                  : ''
              }`}
            >
              <AnimatePresence initial={false}>
                {baseScreen.type === 'onboarding' && (
                  <OnboardingScreen
                    key="onboarding"
                    importedCount={tracks.length}
                    importing={importingProgress !== null}
                    onBack={navStack.length > 1 ? goBack : undefined}
                    onChangeLanguage={(language) => setSettings((s) => ({ ...s, language }))}
                    onTriggerImportFiles={triggerImportFiles}
                    onTriggerImportFolder={triggerImportFolder}
                    onComplete={() => {
                      setHasCompletedOnboarding(true);
                      if (navStack.length > 1) {
                        goBack();
                        return;
                      }
                      // Everything is new to someone who just arrived: no release notes for them
                      dismissWhatsNewForCurrentRelease();
                      navigateRootTab({ type: 'home' });
                    }}
                  />
                )}

                {baseScreen.type === 'playlist-detail' && (
                  <PlaylistDetailScreen
                    key={`playlist-${baseScreen.playlistId}`}
                    playlist={playlists.find((p) => p.id === baseScreen.playlistId) ?? null}
                    allTracks={visibleTracks}
                    events={events}
                    currentTrackId={currentTrack?.id ?? null}
                    isPlaying={isPlaying}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onOpenTrackMenu={handleOpenTrackMenu}
                    onNavigate={navigate}
                    onUpdatePlaylistTracks={handleUpdatePlaylistTracks}
                    onRenamePlaylist={handleRenamePlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                  />
                )}

                {baseScreen.type === 'dynamic-playlist-detail' && (() => {
                  const activeDyn =
                    housePlaylists.find((p) => p.id === baseScreen.dynamicPlaylistId) ?? null;
                  const savedMatch = activeDyn
                    ? playlists.find((p) => p.savedFromDynamicId === activeDyn.id) ?? null
                    : null;
                  return (
                    <PlaylistDetailScreen
                      key={`dyn-playlist-${baseScreen.dynamicPlaylistId}`}
                      playlist={null}
                      dynamicPlaylist={activeDyn}
                      isDynamicSaved={Boolean(savedMatch)}
                      allTracks={visibleTracks}
                      events={events}
                      currentTrackId={currentTrack?.id ?? null}
                      isPlaying={isPlaying}
                      onBack={goBack}
                      onPlayTrack={handlePlayTrack}
                      onOpenTrackMenu={handleOpenTrackMenu}
                      onNavigate={navigate}
                      onUpdatePlaylistTracks={handleUpdatePlaylistTracks}
                      onRenamePlaylist={handleRenamePlaylist}
                      onDeletePlaylist={handleDeletePlaylist}
                      onBookmarkDynamic={handleBookmarkDynamicPlaylist}
                    />
                  );
                })()}

                {baseScreen.type === 'smart-playlist' && (
                  <SmartPlaylistDetailScreen
                    key={`smart-pl-${baseScreen.title}`}
                    title={baseScreen.title}
                    subtitle={baseScreen.subtitle}
                    tracks={baseScreen.trackIds
                      .map((id) => visibleTracks.find((t) => t.id === id))
                      .filter((t): t is Track => Boolean(t))}
                    currentTrackId={currentTrack?.id ?? null}
                    isPlaying={isPlaying}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onOpenTrackMenu={handleOpenTrackMenu}
                    onSaveAsPlaylist={handleCreatePlaylist}
                    onNavigate={navigate}
                  />
                )}

                {baseScreen.type === 'equalizer' && (
                  <EqualizerScreen
                    key="equalizer"
                    eqState={eqState}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    onChangeEq={setEqState}
                    onBack={goBack}
                  />
                )}

                {baseScreen.type === 'track-stats' && currentTrack && (
                  <TrackStatsScreen
                    key={`track-stats-${baseScreen.trackId}`}
                    track={tracks.find((t) => t.id === baseScreen.trackId) ?? currentTrack}
                    allTracks={visibleTracks}
                    events={events}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onNavigate={navigate}
                  />
                )}

                {baseScreen.type === 'album-detail' && (
                  <AlbumDetailScreen
                    key={`album-${baseScreen.albumId}`}
                    albumId={baseScreen.albumId}
                    albums={stats.derivedAlbums}
                    allTracks={visibleTracks}
                    events={events}
                    currentTrackId={currentTrack?.id ?? null}
                    isPlaying={isPlaying}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onOpenTrackMenu={handleOpenTrackMenu}
                    onNavigate={navigate}
                    onUpdateAlbumCover={handleUpdateAlbumCover}
                  />
                )}

                {baseScreen.type === 'artist-detail' && (
                  <ArtistDetailScreen
                    key={`artist-${baseScreen.artistId}`}
                    artistId={baseScreen.artistId}
                    artists={stats.derivedArtists}
                    albums={stats.derivedAlbums}
                    allTracks={visibleTracks}
                    events={events}
                    currentTrackId={currentTrack?.id ?? null}
                    isPlaying={isPlaying}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onOpenTrackMenu={handleOpenTrackMenu}
                    onNavigate={navigate}
                  />
                )}

                {baseScreen.type === 'profile' && (
                  <ProfileScreen
                    key={`profile-${baseScreen.initialTab ?? 'Diário'}`}
                    initialTab={baseScreen.initialTab}
                    events={events}
                    diaryEntries={diaryEntries}
                    tracks={visibleTracks}
                    stats={stats}
                    bannerUrl={profileBannerUrl}
                    onUpdateBannerUrl={setProfileBannerUrl}
                    onOpenRewind={openRewind}
                    onSaveDiary={handleSaveDiary}
                    onDeleteDiary={handleDeleteDiary}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onNavigate={navigate}
                    isUnlimited={billing.isUnlimited}
                  />
                )}

                {baseScreen.type === 'settings' && (
                  <SettingsScreen
                    key="settings"
                    settings={settings}
                    songCount={visibleTracks.length}
                    availableFolders={availableFolders}
                    tracks={tracks}
                    hiddenByFilterCount={hiddenByFilterCount}
                    playsCount={stats.totalPlays}
                    diaryCount={diaryEntries.length}
                    incompleteMetaCount={incompleteMetaCount}
                    metadataScanStatus={metadataScanStatus}
                    onBack={goBack}
                    onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
                    onTriggerImportFiles={triggerImportFiles}
                    onTriggerImportFolder={triggerImportFolder}
                    onEnrichMissingMetadata={handleEnrichMissingMetadata}
                    onExportStatsBackup={handleExportStatsBackup}
                    onImportStatsBackup={handleImportStatsBackup}
                    onClearStats={handleClearStats}
                    onOpenOnboarding={() => navigate({ type: 'onboarding' })}
                    onOpenEqualizer={() => navigate({ type: 'equalizer' })}
                    onRefreshLibrary={handleRefreshLibrary}
                    onOpenAudioPipeline={() => {
                      if (!currentTrack && visibleTracks[0]) {
                        handlePlayTrack(visibleTracks[0], visibleTracks);
                      }
                      navigate({ type: 'player' });
                      setPlayerIslandMode('pipeline');
                    }}
                    billing={billing}
                    onOpenPaywall={handleOpenPaywall}
                  />
                )}
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* Now Playing morph layer: the player slides/morphs over the screen underneath */}
        {currentTrack && (
          <PlayerMorphLayer
            open={currentScreen.type === 'player'}
            coverUrl={currentTrack.coverUrl}
            accentColor={currentTrack.accentColor}
            palette={playerAmbientPalette}
            onDismiss={goBack}
          >
            <div className="contents" style={playerAccentVars}>
            <PlayerScreen
              track={currentTrack}
              queue={activeQueue}
              libraryTracks={visibleTracks}
              events={events}
              isPlaying={isPlaying}
              duration={duration}
              shuffle={shuffle}
              repeatOne={repeatOne}
              eqEnabled={eqState.enabled}
              isFetchingLyrics={fetchingLyricsTrackId === currentTrack.id}
              activeIslandMode={playerIslandMode}
              onToggleIslandMode={togglePlayerIslandMode}
              onTogglePlay={() => soundEngine.toggle()}
              onNext={handleNextTrack}
              onPrev={handlePrevTrack}
              onSeek={(sec) => soundEngine.seek(sec)}
              onToggleShuffle={handleToggleShuffleCycle}
              onToggleLike={handleToggleLike}
              hiResDirectMode={settings.hiResDirectMode ?? true}
              onBack={goBack}
              onNavigate={navigate}
            />
            </div>
          </PlayerMorphLayer>
        )}

        {/* Global Track Context Menu Sheet (Same "Dados da música" menu as Now Playing cover tap) */}
        <AnimatePresence>
          {contextMenuTrack && (
            <div
              key="context-menu-track-sheet"
              className="absolute inset-0 z-40 flex flex-col justify-end p-2.5 pb-[calc(1.2rem+env(safe-area-inset-bottom,0px))] land:items-center land:pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]"
            >
              {/* Sibling scrim (never wraps .liquid-glass so Chromium never creates an opacity Backdrop Root) */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setContextMenuTrackId(null)}
                className="modal-backdrop-blur absolute inset-0"
              />
              <motion.div
                initial={{ y: 24 }}
                animate={{ y: 0 }}
                exit={{ y: 20 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="relative z-10 player-morphed-island liquid-glass liquid-glass-modal rounded-[30px] pb-2 land:w-full land:max-w-[560px] land:max-h-[calc(100dvh-1rem)] land:overflow-y-auto land:no-scrollbar"
              >
                <PlayerMorphIsland
                  mode="track-info"
                  track={contextMenuTrack}
                  queue={activeQueue}
                  isPlaying={isPlaying && currentTrack?.id === contextMenuTrack.id}
                  inPlaylist={playlists.some((pl) => pl.trackIds.includes(contextMenuTrack.id))}
                  ambientPalette={playerAmbientPalette}
                  onSelectTrack={handlePlayTrack}
                  onToggleLike={handleToggleLike}
                  onTogglePlaylist={handleTogglePlaylistTrack}
                  onUpdateTrackMeta={handleUpdateTrackMeta}
                  onDeleteTrack={handleDeleteTrack}
                  onQueueTrackNext={handleQueueTrackNext}
                  onAddToQueueEnd={handleAddTrackToQueueEnd}
                  onNavigate={navigate}
                  onClose={() => setContextMenuTrackId(null)}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Tap-outside Scrim when Bottom Island is Morphed on Player Screen */}
        <AnimatePresence>
          {currentScreen.type === 'player' && currentTrack && playerIslandMode !== null && (
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setPlayerIslandMode(null)}
              aria-label="Fechar painel expandido"
              className="absolute inset-0 z-20 bg-black/26 cursor-default"
            />
          )}
        </AnimatePresence>

        {/* "How are you?" check-in → a playlist for the moment */}
        <MoodCheckInSheet
          open={moodSheetOpen}
          tracks={visibleTracks}
          events={events}
          onClose={closeMoodCheckIn}
          onReady={handleMoodPlaylistReady}
          onPlay={(pl) => {
            const byId = new Map(visibleTracks.map((t) => [t.id, t]));
            const ordered = pl.trackIds.map((id) => byId.get(id)).filter((t): t is Track => Boolean(t));
            if (ordered[0]) handlePlayTrack(ordered[0], ordered);
          }}
          onOpenPlaylist={(pl) => navigate({ type: 'dynamic-playlist-detail', dynamicPlaylistId: pl.id })}
        />

        {/* Rewind: monthly / yearly recap, one long tape to scroll */}
        <RewindTape
          period={rewindPeriod}
          tracks={visibleTracks}
          onClose={() => setRewindPeriod(null)}
          onPlayMixtape={(list) => handlePlayTrack(list[0], list)}
        />

        {/* Compact Queue Toast Pill (Swipe-right-to-queue confirmation) */}
        <AnimatePresence>
          {queueToast && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-none absolute bottom-[calc(10.25rem+env(safe-area-inset-bottom,0px))] inset-x-0 z-40 flex justify-center px-4"
            >
              <div className="liquid-glass liquid-glass-pill px-3.5 py-2 rounded-full text-xs font-semibold text-white max-w-[85%] truncate">
                {queueToast}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Interactive Feedback Toast Banner (Saved House Playlists / Undo) */}
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

        {/* Unified Floating Liquid Glass Control Dock: Morphing Player Island / Mini-Player + 4-Tab Nav */}
        {showBottomChrome && (
        <div
          className="bottom-chrome-fade absolute bottom-0 inset-x-0 z-30 px-2.5 pb-[calc(0.55rem+env(safe-area-inset-bottom,0px))] pt-1 pointer-events-none land:pb-[calc(0.4rem+env(safe-area-inset-bottom,0px))] land:pl-[max(0.625rem,env(safe-area-inset-left,0px))] land:pr-[max(0.625rem,env(safe-area-inset-right,0px))]"
          // Only the dock switches to the player's accent colors (small subtree)
          style={isPlayerBackdropScreen ? playerAccentVars : undefined}
        >
          {(() => {
            const isMorphedOnPlayer =
              currentScreen.type === 'player' && currentTrack && playerIslandMode !== null;
            // Player tint follows the morph progress (DockPlayerTint); only the island panel swaps it
            const canTintDock = !isLightTheme && playerAmbientPalette.hasCover;
            const dockInlineStyle: React.CSSProperties | undefined =
              canTintDock && isMorphedOnPlayer
                ? {
                    ['--glass-bg' as string]: playerAmbientPalette.playerModalBg,
                    backgroundImage: `radial-gradient(ellipse 85% 42% at 72% 68%, ${playerAmbientPalette.playerModalGlow} 0%, transparent 72%)`,
                  }
                : undefined;

            return (
          <div
            style={dockInlineStyle}
            data-dragging={isDraggingIsland ? 'true' : undefined}
            className={`bottom-chrome-card liquid-glass relative pointer-events-auto transition-[border-radius] duration-300 land:flex land:flex-wrap land:items-center land:w-fit land:max-w-[min(100%,860px)] land:mx-auto ${
              isMorphedOnPlayer
                ? 'player-morphed-island rounded-[30px]'
                : showMiniPlayer && currentTrack
                  ? 'rounded-[32px]'
                  : 'rounded-[30px]'
            }`}
          >
            {canTintDock && !isMorphedOnPlayer && (
              <DockPlayerTint color={playerAmbientPalette.playerNavBg} />
            )}

            {/* Morphed Player Island Panel (Fila / Temporizador / Dados da música / Letras / Diário / Motor de Áudio) */}
            <AnimatePresence initial={false} mode="wait">
              {isMorphedOnPlayer && (
                <motion.div
                  key={`player-island-${playerIslandMode}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={springSheet}
                  className="land:basis-full land:min-w-0"
                >
                  <PlayerMorphIsland
                    mode={playerIslandMode}
                    track={currentTrack}
                    queue={activeQueue}
                    isPlaying={isPlaying}
                    inPlaylist={playlists.some((pl) => pl.trackIds.includes(currentTrack.id))}
                    isFetchingLyrics={fetchingLyricsTrackId === currentTrack.id}
                    hiResDirectMode={settings.hiResDirectMode ?? true}
                    ambientPalette={playerAmbientPalette}
                    onToggleHiResDirectMode={(enabled) =>
                      setSettings((prev) => ({ ...prev, hiResDirectMode: enabled }))
                    }
                    onSelectTrack={handlePlayTrack}
                    onTogglePlay={() => soundEngine.toggle()}
                    onSeek={(sec) => soundEngine.seek(sec)}
                    onToggleLike={handleToggleLike}
                    onTogglePlaylist={handleTogglePlaylistTrack}
                    onUpdateTrackMeta={handleUpdateTrackMeta}
                    onSaveLyrics={handleSaveLyrics}
                    onAutoFetchLyrics={handleAutoFetchLyrics}
                    onSaveDiary={handleSaveDiary}
                    onDeleteTrack={handleDeleteTrack}
                    onSwitchMode={setPlayerIslandMode}
                    onNavigate={navigate}
                    onClose={() => setPlayerIslandMode(null)}
                    onMoveQueueTrack={handleMoveQueueTrack}
                    onDragStateChange={setIsDraggingIsland}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Attached Scanning / Importing Progress inside Bottom Island */}
            <AnimatePresence initial={false}>
              {importingProgress && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden border-b border-white/[0.06]"
                >
                  <div className="px-4 py-2 flex items-center justify-between gap-2 bg-white/[0.04]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse shrink-0" />
                      <p className="text-[11px] font-medium text-white/90 truncate">
                        {importingProgress.label}
                      </p>
                    </div>
                    {importingProgress.total > 1 && (
                      <span className="font-mono text-[11px] text-zinc-300 tabular-nums shrink-0">
                        {Math.round((importingProgress.done / Math.max(1, importingProgress.total)) * 100)}%
                      </span>
                    )}
                  </div>
                  <div className="w-full h-[2.5px] bg-white/[0.12] overflow-hidden">
                    <div
                      className="w-full h-full origin-left will-change-transform transition-transform duration-200"
                      style={{
                        backgroundColor: 'var(--nav-active)',
                        transform: `scale3d(${Math.min(
                          1,
                          Math.max(0.04, importingProgress.done / Math.max(1, importingProgress.total))
                        )}, 1, 1)`,
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Upper Mini-Player Row + Swipe-Up to Open Player */}
            <AnimatePresence initial={false}>
              {showMiniPlayer && currentTrack && (
                <motion.div
                  key="mini-player-row"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{
                    height: springSheet,
                    opacity: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
                  }}
                  className="overflow-hidden land:w-[min(540px,calc(100vw-24rem))] land:shrink-0"
                >
                  <HideWhileExiting>
                  <MiniPlayerMorphCollapse>
                  <motion.div
                    drag="y"
                    dragDirectionLock
                    dragConstraints={{ top: 0, bottom: 0 }}
                    dragElastic={{ top: 0.35, bottom: 0.08 }}
                    onDragEnd={handleMiniPlayerDragEnd}
                    className="px-4 pt-3.5 pb-2 land:py-2 land:pr-2 flex items-center gap-3 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        navigate({ type: 'player' });
                      }}
                      data-morph-mini="true"
                      className="press-spring-icon shrink-0 rounded-[12px] overflow-hidden focus:outline-none"
                      aria-label="Abrir player"
                    >
                      <CoverArt
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        accentColor={currentTrack.accentColor}
                        sizeClass="w-[52px] h-[52px] land:w-11 land:h-11"
                        roundedClass="rounded-[12px]"
                      />
                    </button>

                    <div className="min-w-0 flex-1 flex flex-col justify-between gap-2 land:gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MiniPlayerSwipeCard
                          onOpenPlayer={() => {
                            triggerHaptic('light');
                            navigate({ type: 'player' });
                          }}
                          onNext={() => {
                            triggerHaptic('light');
                            handleNextTrack();
                          }}
                          onPrev={() => {
                            triggerHaptic('light');
                            handlePrevTrack();
                          }}
                        >
                          <div className="min-w-0 flex-1 pr-1">
                            <MarqueeText
                              as="p"
                              text={currentTrack.title}
                              className="text-[15.5px] font-medium text-white leading-tight"
                            />
                            <MarqueeText
                              as="p"
                              text={
                                currentTrack.album
                                  ? `${currentTrack.artist} - ${currentTrack.album}`
                                  : currentTrack.artist
                              }
                              className="text-[12px] text-[#8E92A4] mt-0.5 leading-tight"
                            />
                          </div>
                        </MiniPlayerSwipeCard>

                        <div className="flex items-center gap-1 shrink-0">
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.84 }}
                            transition={springSnappy}
                            onClick={() => {
                              triggerHaptic('light');
                              soundEngine.toggle();
                            }}
                            className="w-8 h-8 flex items-center justify-center transition-colors text-white/45 hover:text-white/90"
                            aria-label={isPlaying ? 'Pausar' : 'Tocar'}
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.span
                                key={isPlaying ? 'pause' : 'play'}
                                initial={{ scale: 0.72, opacity: 0.45, rotate: -12 }}
                                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                                exit={{ scale: 0.72, opacity: 0.45, rotate: 12 }}
                                transition={springSnappy}
                                className="inline-flex items-center justify-center"
                              >
                                <ControlPlayIcon isPlaying={isPlaying} />
                              </motion.span>
                            </AnimatePresence>
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.84, x: 2 }}
                            transition={springSnappy}
                            onClick={() => {
                              triggerHaptic('light');
                              handleNextTrack();
                            }}
                            className="w-8 h-8 flex items-center justify-center text-white/45 hover:text-white/90 transition-colors"
                            aria-label="Próxima música"
                          >
                            <span className="inline-flex items-center justify-center">
                              <ControlNextIcon />
                            </span>
                          </motion.button>
                        </div>
                      </div>

                      <div className="w-full pr-0.5">
                        <MiniPlayerProgressBar
                          trackId={currentTrack.id}
                          trackDuration={currentTrack.durationSec}
                          isPlaying={isPlaying}
                        />
                      </div>
                    </div>
                  </motion.div>
                  </MiniPlayerMorphCollapse>
                  </HideWhileExiting>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Bottom 4-Tab Bar with Exact Custom Icons + Labels (Início, Biblioteca, Stats, Pesquisa) */}
            <nav
              className="relative grid grid-cols-4 items-center px-3 pt-2 pb-2.5 land:w-[300px] land:shrink-0 land:py-2.5 land:mx-auto"
              aria-label="Navegação Android"
            >
              {(
                [
                  {
                    id: 'home',
                    label: i18nValue.tr('Início', 'Home'),
                    active: isHomeTab,
                    onClick: () => startTransition(() => navigateRootTab({ type: 'home' })),
                    icon: <HomeNavIcon active={isHomeTab} />,
                  },
                  {
                    id: 'library',
                    label: i18nValue.tr('Biblioteca', 'Library'),
                    active: isLibraryTab,
                    onClick: () => startTransition(() => navigateRootTab({ type: 'library' })),
                    icon: <LibraryHeartGridIcon active={isLibraryTab} />,
                  },
                  {
                    id: 'stats',
                    label: i18nValue.tr('Estatísticas', 'Stats'),
                    active: isStatsTab,
                    onClick: () => startTransition(() => navigateRootTab({ type: 'stats-overview' })),
                    icon: <StatsCardNavIcon active={isStatsTab} />,
                  },
                  {
                    id: 'search',
                    label: i18nValue.tr('Pesquisa', 'Search'),
                    active: isSearchTab,
                    onClick: () => startTransition(() => navigateRootTab({ type: 'search' })),
                    icon: <SearchNavIcon active={isSearchTab} />,
                  },
                ] as const
              ).map((item) => (
                <motion.button
                  key={item.id}
                  type="button"
                  whileTap={{ scale: 0.86 }}
                  transition={springSnappy}
                  onClick={() => {
                    triggerHaptic('selection');
                    item.onClick();
                  }}
                  className="relative py-1 flex flex-col items-center justify-center gap-1"
                  aria-label={item.label}
                >
                  <motion.span
                    key={`${item.id}-${item.active ? 'on' : 'off'}`}
                    animate={item.active ? { scale: [0.88, 1.06, 1] } : { scale: 1 }}
                    transition={springSnappy}
                    className="inline-flex items-center justify-center"
                  >
                    {item.icon}
                  </motion.span>
                  <span
                    className={`text-[11px] leading-none transition-colors duration-150 land:hidden ${
                      item.active ? 'font-semibold' : 'font-medium'
                    }`}
                    style={{
                      color: item.active ? 'var(--nav-active)' : 'var(--nav-inactive)',
                    }}
                  >
                    {item.label}
                  </span>
                </motion.button>
              ))}
            </nav>
          </div>
            );
          })()}
        </div>
        )}
      </motion.div>
    </div>
    <UnlimitedPaywallModal
      open={paywallOpen}
      billing={billing}
      onClose={() => setPaywallOpen(false)}
    />
    </MotionConfig>
    </I18nContext.Provider>
  );
}
