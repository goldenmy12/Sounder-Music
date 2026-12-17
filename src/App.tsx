import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, type PanInfo } from 'motion/react';
import { computeFullStats } from './analytics/statsEngine';
import { prefetchArtistsMetadata } from './audio/artistMetadataStore';
import {
  deleteAudioBlob,
  loadAudioBlob,
  loadLibraryStateFromDb,
  saveAudioBlob,
  saveLibraryStateToDb,
} from './audio/libraryStore';
import {
  addNativePluginListener,
  isNativeAndroidApp,
  pickAndScanFolderNative,
  prepareNativeAudioUrl,
  updateNativeMediaNotification,
  type NativeScannedTrack,
} from './audio/nativeBridge';
import { parseAudioFile, parseLyricsTextToLines } from './audio/metadataParser';
import { DEFAULT_EQUALIZER_STATE, soundEngine } from './audio/soundEngine';
import {
  SheetDepthProvider,
  ToastBanner,
  useSheetDepthCount,
  type ToastState,
} from './components/AnimatedOverlays';
import { AppSplashOverlay } from './components/AppSplashOverlay';
import { CoverArt } from './components/CoverArt';
import {
  PlayerMorphIsland,
  type PlayerIslandMode,
  type SleepTimerState,
} from './components/PlayerMorphIsland';
import {
  pickAccentForString,
  slugifyId,
  toLocalDateKey,
  USER_PROFILE_DATA,
} from './data/musicData';
import {
  AlbumDetailScreen,
  ArtistDetailScreen,
  TrackStatsScreen,
} from './screens/DetailStatsScreens';
import { EqualizerScreen } from './screens/EqualizerScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LibraryScreen, SearchScreen } from './screens/LibraryAndSearchScreens';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { LyricsScreen, PlayerScreen } from './screens/PlayerAndLyricsScreens';
import { PlaylistDetailScreen } from './screens/PlaylistDetailScreen';
import {
  CompatibilityResultScreen,
  CompatibilityScreen,
  ProfileScreen,
  SettingsScreen,
} from './screens/ProfileCompatSettingsScreens';
import { StatsOverviewScreen } from './screens/StatsOverviewScreen';
import {
  getCurrentTimeSlot,
  getDynamicPlaylistsWithCache,
  type DynamicPlaylist,
} from './services/dynamicPlaylists';
import type {
  AppScreen,
  AppSettings,
  CompatibilityRecord,
  DiaryEntry,
  EqualizerState,
  ListeningEvent,
  Track,
  UserPlaylist,
} from './types/music';
import { isHapticsEnabled, setHapticsEnabled, triggerHaptic } from './utils/haptics';
import {
  EASE_IOS,
  springGentle,
  springSheet,
  springSnappy,
  tabContentTransition,
} from './utils/motion';

const MemoHomeScreen = memo(HomeScreen);
const MemoLibraryScreen = memo(LibraryScreen);
const MemoSearchScreen = memo(SearchScreen);
const MemoStatsOverviewScreen = memo(StatsOverviewScreen);

/**
 * 60fps requestAnimationFrame Mini-Player Progress Bar (zero React re-renders per frame).
 */
const MiniPlayerProgressBar = memo(function MiniPlayerProgressBar({
  trackDuration,
  isPlaying,
}: {
  trackDuration: number;
  isPlaying: boolean;
}) {
  const fillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      const t = soundEngine.getPreciseCurrentTime();
      const dur = Math.max(1, soundEngine.getDuration() || trackDuration);
      const ratio = Math.min(1, Math.max(0.015, t / dur));
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
      if (isPlaying) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    update();
    if (isPlaying) {
      rafId = window.requestAnimationFrame(update);
    }

    const unsub = soundEngine.subscribe('timeupdate', update);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      unsub();
    };
  }, [trackDuration, isPlaying]);

  return (
    <div className="px-3.5 pb-2">
      <div className="w-full h-[3px] rounded-full bg-[#222232] overflow-hidden">
        <div
          ref={fillRef}
          className="mini-player-bar h-full w-full origin-left bg-white rounded-full will-change-transform"
          style={{ transform: 'scaleX(0.02)' }}
        />
      </div>
    </div>
  );
});

const STORAGE_KEY = 'sounder_android_library_v2';

interface SavedLibraryState {
  tracks: Omit<Track, 'localObjectUrl'>[];
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
  compatibilityList: CompatibilityRecord[];
  playlists?: UserPlaylist[];
  profileBannerUrl?: string | null;
  hasCompletedOnboarding?: boolean;
  equalizer?: EqualizerState;
  settings: AppSettings;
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

/** Exact Figma control bar icons: Home, Biblioteca, Estatísticas, Pesquisa, Play/Pause, Next */
function HomeNavIcon({ active }: { active: boolean }) {
  const fill = active ? '#7C6CF6' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M10.7 3.45C11.46 2.85 12.54 2.85 13.3 3.45L19.9 8.66C20.47 9.11 20.8 9.8 20.8 10.53V18.6C20.8 19.93 19.73 21 18.4 21H15.1C14.55 21 14.1 20.55 14.1 20V16.4C14.1 15.24 13.16 14.3 12 14.3C10.84 14.3 9.9 15.24 9.9 16.4V20C9.9 20.55 9.45 21 8.9 21H5.6C4.27 21 3.2 19.93 3.2 18.6V10.53C3.2 9.8 3.53 9.11 4.1 8.66L10.7 3.45Z"
        fill={fill}
        className="transition-colors duration-150"
      />
    </svg>
  );
}

function LibraryHeartGridIcon({ active }: { active: boolean }) {
  const fill = active ? '#7C6CF6' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.05 3.65C6.44 2.98 7.4 2.98 7.79 3.65L10.95 9.12C11.34 9.79 10.86 10.62 10.08 10.62H3.76C2.98 10.62 2.5 9.79 2.89 9.12L6.05 3.65Z"
        fill={fill}
        className="transition-colors duration-150"
      />
      <path
        d="M17.4 10.7C17.4 10.7 13.2 8.2 13.2 5.65C13.2 4.18 14.36 3.1 15.72 3.1C16.52 3.1 17.08 3.52 17.4 4.12C17.72 3.52 18.28 3.1 19.08 3.1C20.44 3.1 21.6 4.18 21.6 5.65C21.6 8.2 17.4 10.7 17.4 10.7Z"
        fill={fill}
        className="transition-colors duration-150"
      />
      <circle
        cx="6.9"
        cy="17.1"
        r="3.85"
        fill={fill}
        className="transition-colors duration-150"
      />
      <rect
        x="13.55"
        y="13.25"
        width="7.7"
        height="7.7"
        rx="1.9"
        fill={fill}
        className="transition-colors duration-150"
      />
    </svg>
  );
}

function StatsCardNavIcon({ active }: { active: boolean }) {
  const fill = active ? '#7C6CF6' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="2.8"
        y="3.8"
        width="18.4"
        height="16.4"
        rx="3.4"
        fill={fill}
        className="transition-colors duration-150"
      />
      <rect x="6" y="7" width="12" height="2" rx="1" fill="var(--nav-surface)" />
      <circle cx="8.8" cy="14.2" r="2.9" fill="var(--nav-surface)" />
      <circle
        cx="8.8"
        cy="14.2"
        r="1.25"
        fill={fill}
        className="transition-colors duration-150"
      />
      <rect x="13.5" y="13.4" width="1.9" height="3.7" rx="0.95" fill="var(--nav-surface)" />
      <rect x="16.4" y="11.2" width="1.9" height="5.9" rx="0.95" fill="var(--nav-surface)" />
    </svg>
  );
}

function SearchNavIcon({ active }: { active: boolean }) {
  const stroke = active ? '#7C6CF6' : 'var(--nav-inactive)';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle
        cx="11"
        cy="11"
        r="6.6"
        stroke={stroke}
        strokeWidth="2.8"
        className="transition-colors duration-150"
      />
      <path
        d="M16.1 16.1L20.4 20.4"
        stroke={stroke}
        strokeWidth="2.8"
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

function estimateAudioProfileForGenre(genre: string, durationSec: number): Track['audioProfile'] {
  const g = genre.toLowerCase();
  const isHighEnergy = /rock|metal|punk|eletr|dance|house|techno|rap|hip-hop|funk/.test(g);
  const isDance = /pop|dance|funk|disco|house|hip-hop|r&b|city pop|samba/.test(g);
  const isCalm = /jazz|blues|clássic|classic|ambient|lo-fi|indie|mpb|folk|gospel/.test(g);

  return {
    repeticao: 50,
    humor: isCalm ? 62 : isDance ? 78 : 66,
    energia: isHighEnergy ? 82 : isCalm ? 44 : 64,
    dancabilidade: isDance ? 80 : isHighEnergy ? 62 : 48,
    descoberta: durationSec > 300 ? 72 : 68,
  };
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <SheetDepthProvider>
        <AppShell />
      </SheetDepthProvider>
    </MotionConfig>
  );
}

function AppShell() {
  const activeSheetCount = useSheetDepthCount();
  const saved = useMemo(() => loadSavedLibrary(), []);

  // Zero fake preloaded songs — starts cleanly with user's persisted library (or empty)
  const [tracks, setTracks] = useState<Track[]>(() => saved?.tracks ?? []);
  const [events, setEvents] = useState<ListeningEvent[]>(() => saved?.events ?? []);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>(
    () => saved?.diaryEntries ?? []
  );
  const [compatibilityList, setCompatibilityList] = useState<CompatibilityRecord[]>(
    () => saved?.compatibilityList ?? []
  );
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() => saved?.playlists ?? []);
  const [profileBannerUrl, setProfileBannerUrl] = useState<string | null>(
    () => saved?.profileBannerUrl ?? null
  );
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(
    () => saved?.hasCompletedOnboarding ?? (saved?.tracks?.length ?? 0) > 0
  );
  const [settings, setSettings] = useState<AppSettings>(() => ({
    foldersCount: saved?.settings?.foldersCount ?? 0,
    autoUpdate: saved?.settings?.autoUpdate ?? true,
    fadeSeconds: saved?.settings?.fadeSeconds ?? 3,
    replayGain: saved?.settings?.replayGain ?? true,
    theme: saved?.settings?.theme ?? 'dark',
    hapticsEnabled: saved?.settings?.hapticsEnabled ?? isHapticsEnabled(),
  }));
  const [eqState, setEqState] = useState<EqualizerState>(
    () => saved?.equalizer ?? DEFAULT_EQUALIZER_STATE
  );
  const [showLaunchSplash, setShowLaunchSplash] = useState<boolean>(true);
  const [isDraggingIsland, setIsDraggingIsland] = useState<boolean>(false);

  // Toast feedback banner (for saved dynamic playlists & quick actions)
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

  const activeTheme = settings.theme ?? 'dark';

  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', activeTheme === 'light' ? '#F4F5FA' : '#0A0A0E');
    }
  }, [activeTheme]);

  // Dynamic Playlists ("Sugestão da casa") — generated asynchronously via requestIdleCallback
  // and automatically refreshed whenever the calendar day or time-of-day window changes.
  const [dynamicPlaylists, setDynamicPlaylists] = useState<DynamicPlaylist[]>([]);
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
    if (tracks.length < 4) {
      setDynamicPlaylists([]);
      return;
    }
    let cancelled = false;
    const runGeneration = () => {
      if (cancelled) return;
      const computed = getDynamicPlaylistsWithCache(tracks, events, {
        refreshSeed: dynamicRefreshSeed,
        forceRefresh: dynamicRefreshSeed > 0,
      });
      if (!cancelled) {
        setDynamicPlaylists(computed);
      }
    };

    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(runGeneration, { timeout: 450 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(id);
      };
    }

    const timer = window.setTimeout(runGeneration, 32);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tracks, events, dynamicRefreshSeed, dynamicTimeKey]);

  const handleRefreshDynamicPlaylists = useCallback(() => {
    setDynamicRefreshSeed((s) => s + 1);
  }, []);

  const [importingProgress, setImportingProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);

  // Android Navigation Stack (shows Onboarding on fresh launch before first setup)
  const [navStack, setNavStack] = useState<AppScreen[]>(() =>
    saved?.hasCompletedOnboarding || (saved?.tracks?.length ?? 0) > 0
      ? [{ type: 'home' }]
      : [{ type: 'onboarding' }]
  );
  const currentScreen = navStack[navStack.length - 1];
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Hidden file & folder import inputs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Playback state (null when library is empty)
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(
    () => saved?.tracks?.[0]?.id ?? null
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [duration, setDuration] = useState<number>(0);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [playbackQueueIds, setPlaybackQueueIds] = useState<string[] | null>(null);
  const [playerIslandMode, setPlayerIslandMode] = useState<PlayerIslandMode>(null);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>({ mode: 'off' });

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? tracks[0] ?? null,
    [tracks, currentTrackId]
  );

  // Active playback queue: follows the displayed list order (defaults to Músicas A-Z order)
  const activeQueue = useMemo(() => {
    const defaultSorted = [...tracks].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    if (!playbackQueueIds || playbackQueueIds.length === 0) {
      return defaultSorted;
    }
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const resolved = playbackQueueIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
    return resolved.length > 0 ? resolved : defaultSorted;
  }, [tracks, playbackQueueIds]);

  // Compute 100% live real-data analytics across the entire app
  const stats = useMemo(
    () => computeFullStats(tracks, events, diaryEntries),
    [tracks, events, diaryEntries]
  );

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const activeQueueRef = useRef(activeQueue);
  activeQueueRef.current = activeQueue;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const sleepTimerRef = useRef<SleepTimerState>(sleepTimer);
  sleepTimerRef.current = sleepTimer;
  const recordedPlaySessionRef = useRef<string | null>(null);
  const loadedTrackIdRef = useRef<string | null>(null);

  // Auto-collapse morphed island whenever leaving Player screen
  useEffect(() => {
    if (currentScreen.type !== 'player' && playerIslandMode !== null) {
      setPlayerIslandMode(null);
    }
  }, [currentScreen.type, playerIslandMode]);

  // Real minute-based sleep timer countdown while playing
  useEffect(() => {
    if (sleepTimer.mode !== 'minutes' || !isPlaying) return;
    const id = window.setInterval(() => {
      setSleepTimer((prev) => {
        if (prev.mode !== 'minutes') return prev;
        if (prev.remainingSec <= 1) {
          soundEngine.pause();
          return { mode: 'off' };
        }
        return { ...prev, remainingSec: prev.remainingSec - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimer.mode, isPlaying]);

  // Load persisted library state from IndexedDB on mount (handles 1000+ tracks without localStorage quota/freeze)
  useEffect(() => {
    let cancelled = false;
    void loadLibraryStateFromDb<SavedLibraryState>().then((dbState) => {
      if (cancelled || !dbState) return;
      if (dbState.tracks?.length && tracksRef.current.length === 0) {
        setTracks(dbState.tracks);
        if (!currentTrackRef.current && dbState.tracks[0]) {
          setCurrentTrackId(dbState.tracks[0].id);
        }
      }
      if (dbState.events?.length) setEvents((prev) => (prev.length === 0 ? dbState.events : prev));
      if (dbState.diaryEntries?.length) {
        setDiaryEntries((prev) => (prev.length === 0 ? dbState.diaryEntries : prev));
      }
      if (dbState.compatibilityList?.length) {
        setCompatibilityList((prev) => (prev.length === 0 ? dbState.compatibilityList : prev));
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
      if (dbState.settings) setSettings(dbState.settings);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Lazily hydrate currentTrack's audio URL from native Android URI or IndexedDB when needed
  useEffect(() => {
    if (!currentTrack) return;
    if (currentTrack.localObjectUrl) {
      if (loadedTrackIdRef.current !== currentTrack.id) {
        loadedTrackIdRef.current = currentTrack.id;
        setDuration(currentTrack.durationSec);
        soundEngine.loadTrack(currentTrack, false);
      }
      return;
    }

    let cancelled = false;
    const resolveUrl = async () => {
      if (currentTrack.nativeUri) {
        const nativeUrl = await prepareNativeAudioUrl(currentTrack.nativeUri, currentTrack.id);
        if (!cancelled && nativeUrl) {
          setTracks((prev) =>
            prev.map((t) =>
              t.id === currentTrack.id ? { ...t, localObjectUrl: nativeUrl } : t
            )
          );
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

  // Update Android native Media Notification whenever track or playstate changes
  useEffect(() => {
    if (!currentTrack) return;
    updateNativeMediaNotification({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      coverDataUrl: currentTrack.coverUrl,
      isPlaying,
    });
  }, [currentTrack, isPlaying]);

  const navigate = useCallback((screen: AppScreen) => {
    setPlayerIslandMode(null);
    setNavStack((prev) => {
      const top = prev[prev.length - 1];
      if (top.type === screen.type && JSON.stringify(top) === JSON.stringify(screen)) {
        return prev;
      }
      return [...prev.slice(-12), screen];
    });
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  const navigateRootTab = useCallback((screen: AppScreen) => {
    setPlayerIslandMode(null);
    setNavStack([screen]);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  const goBack = useCallback(() => {
    setPlayerIslandMode(null);
    setNavStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ type: 'home' }]));
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  const togglePlayerIslandMode = useCallback((target: Exclude<PlayerIslandMode, null>) => {
    setPlayerIslandMode((prev) => (prev === target ? null : target));
  }, []);

  const recordRealPlay = useCallback((track: Track, listenedSec: number) => {
    const nowIso = new Date().toISOString();
    setTracks((prev) =>
      prev.map((item) =>
        item.id === track.id
          ? { ...item, plays: item.plays + 1, lastPlayedIso: nowIso }
          : item
      )
    );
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
    setEvents((prev) => [newEvent, ...prev.slice(0, 999)]);
  }, []);

  const playTrackWithLazyBlob = useCallback(async (track: Track) => {
    if (currentTrackRef.current?.id === track.id && loadedTrackIdRef.current === track.id) {
      soundEngine.toggle();
      return;
    }

    let playable = track;
    if (!playable.localObjectUrl) {
      let resolvedUrl: string | null = null;
      if (playable.nativeUri) {
        resolvedUrl = await prepareNativeAudioUrl(playable.nativeUri, playable.id);
      }
      if (!resolvedUrl) {
        const blob = await loadAudioBlob(track.id);
        if (blob) {
          resolvedUrl = URL.createObjectURL(blob);
        }
      }
      if (!resolvedUrl) return;
      playable = { ...track, localObjectUrl: resolvedUrl };
      setTracks((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, localObjectUrl: resolvedUrl! } : t))
      );
    }

    recordedPlaySessionRef.current = null;
    loadedTrackIdRef.current = playable.id;
    setCurrentTrackId(playable.id);
    setDuration(playable.durationSec);
    soundEngine.loadTrack(playable, true);
  }, []);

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

  const handleNextTrack = useCallback(
    (isManualSkip = true) => {
      const active = currentTrackRef.current;
      if (isManualSkip && active) {
        const cur = soundEngine.getCurrentTime();
        const dur = Math.max(1, soundEngine.getDuration() || active.durationSec);
        if (cur > 1.2 && cur < Math.min(30, dur * 0.45)) {
          setTracks((prev) =>
            prev.map((t) =>
              t.id === active.id ? { ...t, skipCount: (t.skipCount ?? 0) + 1 } : t
            )
          );
        }
      }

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
    },
    [playTrackWithLazyBlob]
  );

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
    const unsubStart = addNativePluginListener('folderScanStart', (data) => {
      const total = Number(data.total ?? 0);
      if (total > 0) {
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
          const title = item.title || cleanName || 'Faixa sem título';
          const artist = item.artist || 'Artista desconhecido';
          const album = item.album || item.folderName || 'Biblioteca Local';
          const genre = item.genre || 'Alternativo';
          const durationSec = item.durationSec ?? 180;
          const year = item.year ?? new Date().getFullYear();
          const lyrics = item.lrcText
            ? parseLyricsTextToLines(item.lrcText, durationSec)
            : [];
          const estKbps = Math.max(
            96,
            Math.min(2400, Math.round(((item.size || 3000000) * 8) / Math.max(1, durationSec) / 1000))
          );
          scannedArtists.push(artist);
          return {
            id: `nat-${Date.now()}-${done}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            artist,
            artistId: slugifyId('art', artist),
            album,
            albumId: slugifyId('alb', `${artist}-${album}`),
            genre,
            durationSec,
            bpm: 100,
            formatLabel: item.formatLabel || 'mp3',
            qualityLine: `${item.formatLabel === 'flac' ? '48.0kHz' : '44.1kHz'} | ${estKbps}kbps | ${(item.formatLabel || 'mp3').toUpperCase()}`,
            releaseYear: year,
            coverUrl: item.coverDataUrl ?? '',
            accentColor: pickAccentForString(`${artist}-${album}`),
            plays: 0,
            addedAtIso: nowIso,
            liked: false,
            nativeUri: item.uri,
            audioProfile: estimateAudioProfileForGenre(genre, durationSec),
            lyrics,
            folderName: item.folderName,
          };
        });

        setTracks((prev) => [...mapped, ...prev]);
        if (!currentTrackRef.current && mapped[0]) {
          setCurrentTrackId(mapped[0].id);
        }
      }
      setImportingProgress({
        done,
        total,
        label: `Escaneando pasta: ${done}/${total} músicas...`,
      });
    });

    const unsubComplete = addNativePluginListener('folderScanComplete', () => {
      setImportingProgress(null);
      if (scannedArtists.length > 0) {
        setSettings((s) => ({ ...s, foldersCount: s.foldersCount + 1 }));
        void prefetchArtistsMetadata(scannedArtists.splice(0, scannedArtists.length));
      }
    });

    return () => {
      unsubMedia();
      unsubStart();
      unsubBatch();
      unsubComplete();
    };
  }, [handleNextTrack, handlePrevTrack]);

  // Subscribe to real audio playback events (without setCurrentTime on App root!)
  useEffect(() => {
    soundEngine.setVolume(0.8);

    const unsubTime = soundEngine.subscribe('timeupdate', () => {
      const t = soundEngine.getCurrentTime();
      const d = soundEngine.getDuration();
      if (d > 0) setDuration((prev) => (Math.abs(prev - d) > 0.5 ? d : prev));

      const active = currentTrackRef.current;
      const threshold = Math.min(5, Math.max(2, d * 0.4));
      if (active && t >= threshold && recordedPlaySessionRef.current !== active.id) {
        recordedPlaySessionRef.current = active.id;
        recordRealPlay(active, Math.max(t, active.durationSec));
      }
    });

    const unsubPlay = soundEngine.subscribe('playstate', () => {
      setIsPlaying(soundEngine.isPlaying());
    });

    const unsubEnded = soundEngine.subscribe('ended', () => {
      const active = currentTrackRef.current;
      if (active && recordedPlaySessionRef.current !== active.id) {
        recordedPlaySessionRef.current = active.id;
        recordRealPlay(active, active.durationSec);
      }

      const timer = sleepTimerRef.current;
      if (timer.mode === 'end-of-track') {
        soundEngine.pause();
        setSleepTimer({ mode: 'off' });
        return;
      }
      if (timer.mode === 'tracks') {
        if (timer.remainingTracks <= 1) {
          soundEngine.pause();
          setSleepTimer({ mode: 'off' });
          return;
        }
        setSleepTimer({ mode: 'tracks', remainingTracks: timer.remainingTracks - 1 });
      }

      handleNextTrack(false);
    });

    return () => {
      unsubTime();
      unsubPlay();
      unsubEnded();
      soundEngine.pause();
    };
  }, [handleNextTrack, recordRealPlay]);

  // Apply live equalizer DSP settings to Web Audio chain
  useEffect(() => {
    soundEngine.setEqualizer(eqState);
  }, [eqState]);

  // Persist user library in IndexedDB (handles 1000+ tracks without localStorage quota/freeze)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const serializableTracks = tracks.map(({ localObjectUrl: _ignored, ...rest }) => rest);
      const payload: SavedLibraryState = {
        tracks: serializableTracks,
        events,
        diaryEntries,
        compatibilityList,
        playlists,
        profileBannerUrl,
        hasCompletedOnboarding,
        equalizer: eqState,
        settings,
      };
      void saveLibraryStateToDb(payload);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    tracks,
    events,
    diaryEntries,
    compatibilityList,
    playlists,
    profileBannerUrl,
    hasCompletedOnboarding,
    eqState,
    settings,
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

            const track: Track = {
              id,
              title: meta.title,
              artist: meta.artist,
              artistId: slugifyId('art', meta.artist),
              album: meta.album,
              albumId: slugifyId('alb', `${meta.artist}-${meta.album}`),
              genre: meta.genre,
              durationSec: meta.durationSec,
              bpm: 100,
              formatLabel: meta.formatLabel,
              qualityLine: meta.qualityLine,
              releaseYear: meta.year,
              coverUrl: meta.coverDataUrl ?? '',
              accentColor: pickAccentForString(`${meta.artist}-${meta.album}`),
              plays: 0,
              addedAtIso: nowIso,
              liked: false,
              audioProfile: estimateAudioProfileForGenre(meta.genre, meta.durationSec),
              lyrics: meta.lyrics,
              folderName: meta.folderName,
              localObjectUrl: objectUrl,
            };

            pendingBatch.push(track);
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
    } finally {
      document.removeEventListener('visibilitychange', onVisibility);
      if (wakeLockSentinel?.release) {
        void wakeLockSentinel.release().catch(() => undefined);
      }
      setImportingProgress(null);
    }
  }, []);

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
      }
    ) => {
      const newArtistId = slugifyId('art', patch.artist);
      const newAlbumId = slugifyId('alb', `${patch.artist}-${patch.album}`);
      setTracks((prev) => {
        const target = prev.find((t) => t.id === trackId);
        const oldAlbumId = target?.albumId;
        return prev.map((t) => {
          if (t.id === trackId) {
            return {
              ...t,
              title: patch.title,
              artist: patch.artist,
              artistId: newArtistId,
              album: patch.album,
              albumId: newAlbumId,
              genre: patch.genre,
              releaseYear: patch.releaseYear,
              coverUrl: patch.coverUrl !== undefined ? patch.coverUrl : t.coverUrl,
              audioProfile: estimateAudioProfileForGenre(patch.genre, t.durationSec),
            };
          }
          if (
            patch.applyCoverToAlbum &&
            patch.coverUrl !== undefined &&
            oldAlbumId &&
            t.albumId === oldAlbumId
          ) {
            return { ...t, coverUrl: patch.coverUrl };
          }
          return t;
        });
      });
      setEvents((prev) =>
        prev.map((ev) =>
          ev.trackId === trackId
            ? {
                ...ev,
                title: patch.title,
                artist: patch.artist,
                album: patch.album,
                genre: patch.genre,
                year: patch.releaseYear,
              }
            : ev
        )
      );
    },
    []
  );

  const handleUpdateAlbumCover = useCallback((albumId: string, coverUrl: string) => {
    setTracks((prev) =>
      prev.map((t) => (t.albumId === albumId ? { ...t, coverUrl } : t))
    );
  }, []);

  const handleDeleteTrack = useCallback((trackId: string) => {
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

  const handleSaveLyrics = useCallback((trackId: string, rawText: string) => {
    setTracks((prev) =>
      prev.map((t) =>
        t.id === trackId
          ? { ...t, lyrics: parseLyricsTextToLines(rawText, t.durationSec) }
          : t
      )
    );
  }, []);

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
            message: 'Playlist já salva na Biblioteca',
            actionLabel: 'Abrir',
            onAction: () => navigate({ type: 'playlist-detail', playlistId: existing.id }),
            secondaryLabel: 'Desfazer',
            onSecondary: () => {
              handleDeletePlaylist(existing.id);
              showToast({ message: 'Playlist removida da Biblioteca' }, 2400);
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
          message: 'Playlist salva na Biblioteca',
          actionLabel: 'Abrir',
          onAction: () => navigate({ type: 'playlist-detail', playlistId: snapshot.id }),
        },
        3600
      );
    },
    [playlists, showToast, navigate, handleDeletePlaylist]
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
    setTracks((prev) => prev.map((t) => ({ ...t, plays: 0, lastPlayedIso: undefined })));
  }, []);

  const handleScanNewFriend = useCallback(() => {
    const friends = [
      { name: 'Beatriz', initial: 'B', base: 82 },
      { name: 'Rafael', initial: 'R', base: 74 },
      { name: 'Sofia', initial: 'S', base: 88 },
    ];
    const pick = friends[compatibilityList.length % friends.length];
    const userTopGenres = stats.tagCloud.slice(0, 2).map((g) => g.genre);
    const score = Math.min(96, Math.max(54, pick.base + (stats.uniqueGenresCount % 9)));
    const verdict = score >= 82 ? 'Extraordinária' : score >= 70 ? 'Muito Boa' : 'Equilibrada';
    const peakLabel =
      stats.peakHour !== null ? `${String(stats.peakHour).padStart(2, '0')}h` : '21h';

    const newRec: CompatibilityRecord = {
      id: `cmp-${Date.now()}`,
      userInitial: USER_PROFILE_DATA.name[0],
      peerInitial: pick.initial,
      label: `${USER_PROFILE_DATA.name} - ${pick.name}`,
      peerName: pick.name,
      methodLabel: 'Agora - QR Code',
      scorePct: score,
      verdict,
      categories: [
        { label: 'Gêneros', pct: Math.min(98, score + 7), color: '#7C6CF6' },
        { label: 'Décadas', pct: Math.min(95, score + 3), color: '#5EE0B5' },
        { label: 'Horário', pct: Math.max(48, score - 6), color: '#7C6CF6' },
        { label: 'Mood', pct: Math.max(44, score - 11), color: '#E87564' },
      ],
      sharedTags: [
        userTopGenres[0] || 'Alternativo',
        userTopGenres[1] || stats.favoriteEra,
        stats.dominantMood,
        `Pico ${peakLabel}`,
      ],
      insights: [
        `Você e ${pick.name} compartilham afinidade em ${userTopGenres[0] || 'suas faixas favoritas'} e ritmo de audição por volta das ${peakLabel}.`,
        `A combinação dos ${stats.favoriteEra !== 'Sem era' ? stats.favoriteEra : 'seus discos atuais'} cria alta sintonia para playlists conjuntas.`,
      ],
    };
    setCompatibilityList((prev) => [newRec, ...prev]);
    navigate({ type: 'compatibility-result', comparisonId: newRec.id });
  }, [compatibilityList.length, navigate, stats]);

  const handleExportProfileFile = useCallback(() => {
    const profilePayload = {
      app: 'Sounder Music Android',
      user: USER_PROFILE_DATA.name,
      exportedAt: new Date().toISOString(),
      streakDays: stats.streakDays,
      totalPlays: stats.totalPlays,
      coefficientScore: stats.coefficientScore,
      dominantMood: stats.dominantMood,
      favoriteEra: stats.favoriteEra,
      peakHour: stats.peakHour,
      topGenres: stats.tagCloud.slice(0, 6).map((t) => ({ genre: t.genre, count: t.count })),
      topTracks: stats.topTracks.slice(0, 5).map((t) => ({
        title: t.title,
        artist: t.artist,
        plays: t.plays,
      })),
    };
    const blob = new Blob([JSON.stringify(profilePayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sounder-perfil-real.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [stats]);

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

  const handleMiniPlayerDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.y < -28 || info.velocity.y < -320) {
        triggerHaptic('light');
        navigate({ type: 'player' });
      }
    },
    [navigate]
  );

  const showBottomChrome = currentScreen.type !== 'onboarding';

  const showMiniPlayer =
    showBottomChrome &&
    currentTrack !== null &&
    currentScreen.type !== 'player' &&
    currentScreen.type !== 'compatibility' &&
    currentScreen.type !== 'compatibility-result' &&
    currentScreen.type !== 'settings';

  const isHomeTab =
    currentScreen.type === 'home' || currentScreen.type === 'dynamic-playlist-detail';
  const isLibraryTab =
    currentScreen.type === 'library' ||
    currentScreen.type === 'playlist-detail' ||
    currentScreen.type === 'player' ||
    currentScreen.type === 'lyrics' ||
    currentScreen.type === 'equalizer' ||
    currentScreen.type === 'album-detail' ||
    currentScreen.type === 'artist-detail';
  const isStatsTab =
    currentScreen.type === 'stats-overview' ||
    currentScreen.type === 'track-stats' ||
    currentScreen.type === 'compatibility' ||
    currentScreen.type === 'compatibility-result';
  const isSearchTab = currentScreen.type === 'search';

  return (
    <div className="min-h-dvh w-full bg-[#040407] flex items-center justify-center sm:py-4 sm:px-4">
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

      {/* Native 6.3" Android Viewport Shell with subtle iOS scale(0.97) sheet depth recoil */}
      <motion.div
        animate={{ scale: activeSheetCount > 0 ? 0.97 : 1 }}
        transition={springSheet}
        className="relative w-full h-dvh sm:w-auto sm:h-[min(915px,calc(100dvh-2rem))] sm:aspect-[412/915] sm:max-w-[412px] bg-[#0A0A0E] sm:rounded-[42px] sm:border sm:border-white/[0.09] sm:shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col will-change-transform"
      >
        {/* Animated App Launch Splash Overlay */}
        <AnimatePresence>
          {showLaunchSplash && (
            <AppSplashOverlay onFinish={() => setShowLaunchSplash(false)} />
          )}
        </AnimatePresence>

        {/* Main Scrollable Screen Viewport (supports horizontal swipe between root tabs) */}
        <div
          ref={scrollContainerRef}
          onTouchStart={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest('.overflow-x-auto, .carousel-scroll, input[type="range"]')) return;
            const touch = e.touches[0];
            if (!touch) return;
            (scrollContainerRef.current as unknown as { __tabSwipe?: { x: number; y: number } }).__tabSwipe = {
              x: touch.clientX,
              y: touch.clientY,
            };
          }}
          onTouchEnd={(e) => {
            const el = scrollContainerRef.current as unknown as {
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

            const rootOrder: Array<'home' | 'library' | 'stats-overview' | 'search'> = [
              'home',
              'library',
              'stats-overview',
              'search',
            ];
            const currentIdx = rootOrder.indexOf(
              currentScreen.type as 'home' | 'library' | 'stats-overview' | 'search'
            );
            if (currentIdx === -1) return;
            const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
            if (nextIdx < 0 || nextIdx >= rootOrder.length) return;
            const targetTab = rootOrder[nextIdx];
            triggerHaptic('selection');
            if (targetTab === 'library') {
              navigateRootTab({ type: 'library', initialTab: 'Músicas' });
            } else {
              navigateRootTab({ type: targetTab });
            }
          }}
          className={`flex-1 relative ${
            currentScreen.type === 'lyrics' ? 'overflow-hidden' : 'overflow-y-auto no-scrollbar'
          } ${currentScreen.type !== 'player' ? 'pt-[env(safe-area-inset-top,0px)]' : ''}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            {currentScreen.type === 'onboarding' && (
              <motion.div
                key="onboarding"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <OnboardingScreen
                  importedCount={tracks.length}
                  onTriggerImportFiles={triggerImportFiles}
                  onTriggerImportFolder={triggerImportFolder}
                  onComplete={() => {
                    triggerHaptic('success');
                    setHasCompletedOnboarding(true);
                    navigateRootTab({ type: 'home' });
                  }}
                />
              </motion.div>
            )}

            {currentScreen.type === 'home' && (
              <motion.div
                key="home"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <MemoHomeScreen
                  tracks={tracks}
                  events={events}
                  stats={stats}
                  dynamicPlaylists={dynamicPlaylists}
                  savedPlaylists={playlists}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  onNavigate={navigate}
                  onPlayTrack={handlePlayTrack}
                  onRefreshDynamicPlaylists={handleRefreshDynamicPlaylists}
                  onBookmarkDynamicPlaylist={handleBookmarkDynamicPlaylist}
                  onTriggerImportFiles={triggerImportFiles}
                  onTriggerImportFolder={triggerImportFolder}
                />
              </motion.div>
            )}

            {currentScreen.type === 'stats-overview' && (
              <motion.div
                key="stats-overview"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <MemoStatsOverviewScreen
                  stats={stats}
                  tracks={tracks}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  initialTab={currentScreen.initialTab}
                  onBack={goBack}
                  onNavigate={navigate}
                  onPlayTrack={handlePlayTrack}
                  onTriggerImport={triggerImportFiles}
                />
              </motion.div>
            )}

            {currentScreen.type === 'library' && (
              <motion.div
                key={`library-${currentScreen.initialTab ?? 'Músicas'}-${currentScreen.genreFilter ?? ''}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <MemoLibraryScreen
                  tracks={tracks}
                  albums={stats.derivedAlbums}
                  artists={stats.derivedArtists}
                  playlists={playlists}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  initialTab={currentScreen.initialTab}
                  genreFilter={currentScreen.genreFilter}
                  onBack={goBack}
                  onNavigate={navigate}
                  onPlayTrack={handlePlayTrack}
                  onTriggerImportFiles={triggerImportFiles}
                  onTriggerImportFolder={triggerImportFolder}
                  onUpdateTrackMeta={handleUpdateTrackMeta}
                  onDeleteTrack={handleDeleteTrack}
                  onCreatePlaylist={handleCreatePlaylist}
                />
              </motion.div>
            )}

            {currentScreen.type === 'playlist-detail' && (
              <motion.div
                key={`playlist-${currentScreen.playlistId}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <PlaylistDetailScreen
                  playlist={playlists.find((p) => p.id === currentScreen.playlistId) ?? null}
                  allTracks={tracks}
                  events={events}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  onBack={goBack}
                  onPlayTrack={handlePlayTrack}
                  onNavigate={navigate}
                  onUpdatePlaylistTracks={handleUpdatePlaylistTracks}
                  onRenamePlaylist={handleRenamePlaylist}
                  onDeletePlaylist={handleDeletePlaylist}
                />
              </motion.div>
            )}

            {currentScreen.type === 'dynamic-playlist-detail' && (() => {
              const dynPl =
                dynamicPlaylists.find((p) => p.id === currentScreen.dynamicPlaylistId) ?? null;
              const savedSnap = dynPl
                ? playlists.find((p) => p.savedFromDynamicId === dynPl.id) ?? null
                : null;
              return (
                <motion.div
                  key={`dyn-${currentScreen.dynamicPlaylistId}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={tabContentTransition}
                  className="min-h-full"
                >
                  <PlaylistDetailScreen
                    playlist={null}
                    dynamicPlaylist={dynPl}
                    isDynamicSaved={Boolean(savedSnap)}
                    allTracks={tracks}
                    events={events}
                    currentTrackId={currentTrack?.id ?? null}
                    isPlaying={isPlaying}
                    onBack={goBack}
                    onPlayTrack={handlePlayTrack}
                    onNavigate={navigate}
                    onUpdatePlaylistTracks={handleUpdatePlaylistTracks}
                    onRenamePlaylist={handleRenamePlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                    onBookmarkDynamic={handleBookmarkDynamicPlaylist}
                  />
                </motion.div>
              );
            })()}

            {currentScreen.type === 'search' && (
              <motion.div
                key="search"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <MemoSearchScreen
                  tracks={tracks}
                  albums={stats.derivedAlbums}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  initialQuery={currentScreen.initialQuery}
                  onBack={goBack}
                  onNavigate={navigate}
                  onPlayTrack={handlePlayTrack}
                  onTriggerImportFiles={triggerImportFiles}
                />
              </motion.div>
            )}

            {currentScreen.type === 'player' && currentTrack && (
              <PlayerScreen
                key="player"
                track={currentTrack}
                queue={activeQueue}
                events={events}
                isPlaying={isPlaying}
                duration={duration}
                shuffle={shuffle}
                eqEnabled={eqState.enabled}
                activeIslandMode={playerIslandMode}
                sleepTimer={sleepTimer}
                onToggleIslandMode={togglePlayerIslandMode}
                onTogglePlay={() => soundEngine.toggle()}
                onNext={() => handleNextTrack(true)}
                onPrev={handlePrevTrack}
                onSeek={(sec) => soundEngine.seek(sec)}
                onToggleShuffle={() => setShuffle((s) => !s)}
                onSaveDiary={handleSaveDiary}
                onDismiss={goBack}
                onNavigate={navigate}
              />
            )}

            {currentScreen.type === 'equalizer' && (
              <motion.div
                key="equalizer"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <EqualizerScreen
                  eqState={eqState}
                  currentTrack={currentTrack}
                  isPlaying={isPlaying}
                  onChangeEq={setEqState}
                  onBack={goBack}
                />
              </motion.div>
            )}

            {currentScreen.type === 'lyrics' && currentTrack && (
              <LyricsScreen
                key={`lyrics-${currentScreen.trackId}`}
                track={tracks.find((t) => t.id === currentScreen.trackId) ?? currentTrack}
                isPlaying={isPlaying}
                onBack={goBack}
                onSeek={(sec) => soundEngine.seek(sec)}
                onNavigate={navigate}
                onSaveLyrics={handleSaveLyrics}
              />
            )}

            {currentScreen.type === 'track-stats' && currentTrack && (
              <motion.div
                key={`track-stats-${currentScreen.trackId}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <TrackStatsScreen
                  track={tracks.find((t) => t.id === currentScreen.trackId) ?? currentTrack}
                  allTracks={tracks}
                  events={events}
                  onBack={goBack}
                  onPlayTrack={handlePlayTrack}
                  onNavigate={navigate}
                />
              </motion.div>
            )}

            {currentScreen.type === 'album-detail' && (
              <motion.div
                key={`album-${currentScreen.albumId}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <AlbumDetailScreen
                  albumId={currentScreen.albumId}
                  albums={stats.derivedAlbums}
                  allTracks={tracks}
                  events={events}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  onBack={goBack}
                  onPlayTrack={handlePlayTrack}
                  onNavigate={navigate}
                  onUpdateAlbumCover={handleUpdateAlbumCover}
                />
              </motion.div>
            )}

            {currentScreen.type === 'artist-detail' && (
              <motion.div
                key={`artist-${currentScreen.artistId}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <ArtistDetailScreen
                  artistId={currentScreen.artistId}
                  artists={stats.derivedArtists}
                  albums={stats.derivedAlbums}
                  allTracks={tracks}
                  events={events}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  onBack={goBack}
                  onPlayTrack={handlePlayTrack}
                  onNavigate={navigate}
                />
              </motion.div>
            )}

            {currentScreen.type === 'compatibility' && (
              <motion.div
                key="compatibility"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <CompatibilityScreen
                  records={compatibilityList}
                  onBack={goBack}
                  onOpenResult={(id) =>
                    navigate({ type: 'compatibility-result', comparisonId: id })
                  }
                  onScanNewFriend={handleScanNewFriend}
                  onExportProfileFile={handleExportProfileFile}
                />
              </motion.div>
            )}

            {currentScreen.type === 'compatibility-result' && (
              <motion.div
                key={`compat-res-${currentScreen.comparisonId}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <CompatibilityResultScreen
                  record={
                    compatibilityList.find((c) => c.id === currentScreen.comparisonId) ??
                    compatibilityList[0] ??
                    null
                  }
                  onBack={goBack}
                />
              </motion.div>
            )}

            {currentScreen.type === 'profile' && (
              <motion.div
                key={`profile-${currentScreen.initialTab ?? 'Diário'}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <ProfileScreen
                  initialTab={currentScreen.initialTab}
                  events={events}
                  diaryEntries={diaryEntries}
                  tracks={tracks}
                  stats={stats}
                  bannerUrl={profileBannerUrl}
                  onUpdateBannerUrl={setProfileBannerUrl}
                  onSaveDiary={handleSaveDiary}
                  onDeleteDiary={handleDeleteDiary}
                  onBack={goBack}
                  onPlayTrack={handlePlayTrack}
                  onNavigate={navigate}
                />
              </motion.div>
            )}

            {currentScreen.type === 'settings' && (
              <motion.div
                key="settings"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={tabContentTransition}
                className="min-h-full"
              >
                <SettingsScreen
                  settings={settings}
                  songCount={tracks.length}
                  playsCount={stats.totalPlays}
                  onBack={goBack}
                  onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
                  onTriggerImportFiles={triggerImportFiles}
                  onTriggerImportFolder={triggerImportFolder}
                  onClearStats={handleClearStats}
                  onOpenOnboarding={() => navigate({ type: 'onboarding' })}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Tap-outside Scrim when Bottom Island is Morphed on Player Screen */}
        <AnimatePresence>
          {currentScreen.type === 'player' && currentTrack && playerIslandMode !== null && (
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_IOS }}
              onClick={() => {
                triggerHaptic('light');
                setPlayerIslandMode(null);
              }}
              aria-label="Fechar painel expandido"
              className="absolute inset-0 z-20 bg-black/26 cursor-default"
            />
          )}
        </AnimatePresence>

        {/* Discreet Spring Toast Banner (Dynamic Playlist Bookmarks & Feedback) */}
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

        {/* Unified Floating Rounded Control UI: Morphing Player Island / Mini-Player + 4-Icon Android Nav */}
        {showBottomChrome && (
        <div
          className={`bottom-chrome-fade absolute bottom-0 inset-x-0 z-30 px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] pt-2 pointer-events-none transition-colors duration-300 ${
            currentScreen.type === 'player' && playerIslandMode !== null
              ? 'bg-gradient-to-t from-[#060609]/65 via-transparent to-transparent'
              : 'bg-gradient-to-t from-[#060609] via-[#060609]/85 to-transparent'
          }`}
        >
          <div
            className={`bottom-chrome-card pointer-events-auto overflow-hidden transition-colors duration-200 ${
              currentScreen.type === 'player' && currentTrack && playerIslandMode !== null
                ? `player-morphed-island bg-[#11121B]/92 ${
                    isDraggingIsland ? '' : 'backdrop-blur-md'
                  } rounded-[28px] border border-white/[0.12] shadow-[0_18px_52px_rgba(0,0,0,0.82)]`
                : 'bg-[#0B0B11] rounded-[24px] border border-white/[0.04] shadow-[0_10px_34px_rgba(0,0,0,0.75)]'
            }`}
          >
            {/* Morphed Player Island Panel (Fila / Temporizador / Dados da música) */}
            <AnimatePresence initial={false} mode="wait">
              {currentScreen.type === 'player' && currentTrack && playerIslandMode !== null && (
                <motion.div
                  key={`player-island-${playerIslandMode}`}
                  initial={{ opacity: 0, height: 0, y: 14 }}
                  animate={{ opacity: 1, height: 'auto', y: 0 }}
                  exit={{ opacity: 0, height: 0, y: 10 }}
                  transition={springSheet}
                  className="overflow-hidden"
                >
                  <PlayerMorphIsland
                    mode={playerIslandMode}
                    track={currentTrack}
                    queue={activeQueue}
                    isPlaying={isPlaying}
                    inPlaylist={playlists.some((pl) => pl.trackIds.includes(currentTrack.id))}
                    sleepTimer={sleepTimer}
                    onSetSleepTimer={setSleepTimer}
                    onSelectTrack={handlePlayTrack}
                    onToggleLike={handleToggleLike}
                    onTogglePlaylist={handleTogglePlaylistTrack}
                    onUpdateTrackMeta={handleUpdateTrackMeta}
                    onDeleteTrack={handleDeleteTrack}
                    onNavigate={navigate}
                    onDragStateChange={setIsDraggingIsland}
                    onClose={() => {
                      setIsDraggingIsland(false);
                      setPlayerIslandMode(null);
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Attached Scanning / Importing Progress inside Bottom Island */}
            <AnimatePresence initial={false}>
              {importingProgress && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={springGentle}
                  className="overflow-hidden border-b border-white/[0.06]"
                >
                  <div className="px-3.5 py-2 flex items-center justify-between gap-2 bg-[#141424]/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#7C6CF6] animate-pulse shrink-0" />
                      <p className="text-[11px] font-medium text-white/90 truncate">
                        {importingProgress.label}
                      </p>
                    </div>
                    {importingProgress.total > 1 && (
                      <span className="font-mono text-[10px] text-[#A599FF] tabular-nums shrink-0">
                        {Math.round((importingProgress.done / Math.max(1, importingProgress.total)) * 100)}%
                      </span>
                    )}
                  </div>
                  <div className="w-full h-[2.5px] bg-[#222232]">
                    <div
                      className="h-full bg-[#7C6CF6] transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(4, (importingProgress.done / Math.max(1, importingProgress.total)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Upper Mini-Player Row: Smooth springGentle collapse/expand + Swipe-Up to open Player */}
            <AnimatePresence initial={false}>
              {showMiniPlayer && currentTrack && (
                <motion.div
                  key="mini-player-morph"
                  initial={{ opacity: 0, height: 0, y: 12 }}
                  animate={{ opacity: 1, height: 'auto', y: 0 }}
                  exit={{ opacity: 0, height: 0, y: 10 }}
                  transition={springGentle}
                  className="overflow-hidden"
                >
                  <motion.div
                    drag="y"
                    dragDirectionLock
                    dragConstraints={{ top: -64, bottom: 0 }}
                    dragElastic={0.18}
                    dragSnapToOrigin
                    onDragEnd={handleMiniPlayerDragEnd}
                    className="touch-pan-x"
                  >
                    <div className="px-3.5 py-2 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          navigate({ type: 'player' });
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
                      >
                        <CoverArt
                          src={currentTrack.coverUrl}
                          alt={currentTrack.title}
                          accentColor={currentTrack.accentColor}
                          sizeClass="w-10 h-10"
                          roundedClass="rounded-[9px]"
                          isPlaying={isPlaying}
                          showEqualizer={isPlaying}
                        />
                        <div className="min-w-0 flex-1 pr-1">
                          <p className="text-[14px] font-semibold text-[#F4F4F8] leading-tight truncate group-hover:text-[#9688FF] transition-colors">
                            {currentTrack.title}
                          </p>
                          <p className="text-[11.5px] text-[#8E8FA6] mt-0.5 truncate">
                            {currentTrack.artist} · {currentTrack.album}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.84 }}
                          transition={springSnappy}
                          onClick={() => {
                            triggerHaptic('light');
                            soundEngine.toggle();
                          }}
                          className={`w-8 h-8 flex items-center justify-center transition-colors ${
                            isPlaying
                              ? 'text-[#7C6CF6]'
                              : 'text-[#3A3B50] hover:text-[#6F7085]'
                          }`}
                          aria-label={isPlaying ? 'Pausar' : 'Tocar'}
                        >
                          <AnimatePresence mode="wait" initial={false}>
                            <motion.span
                              key={isPlaying ? 'pause' : 'play'}
                              initial={{ scale: 0.7, opacity: 0, rotate: -14 }}
                              animate={{ scale: 1, opacity: 1, rotate: 0 }}
                              exit={{ scale: 0.7, opacity: 0, rotate: 14 }}
                              transition={springSnappy}
                              className="inline-flex items-center justify-center scale-[0.82]"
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
                            handleNextTrack(true);
                          }}
                          className="w-8 h-8 flex items-center justify-center text-[#3A3B50] hover:text-[#6F7085] transition-colors"
                          aria-label="Próxima música"
                        >
                          <span className="inline-flex items-center justify-center scale-[0.82]">
                            <ControlNextIcon />
                          </span>
                        </motion.button>
                      </div>
                    </div>

                    {/* Full-width edge-to-edge 60fps rAF progress line */}
                    <MiniPlayerProgressBar
                      trackDuration={currentTrack.durationSec}
                      isPlaying={isPlaying}
                    />
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Bottom 4-Icon Row: Home, Biblioteca, Estatísticas, Pesquisa */}
            <nav
              className="h-[62px] grid grid-cols-4 items-center px-3"
              aria-label="Navegação Android"
            >
              {(
                [
                  {
                    id: 'home',
                    label: 'Home',
                    active: isHomeTab,
                    onClick: () => navigateRootTab({ type: 'home' }),
                    icon: <HomeNavIcon active={isHomeTab} />,
                  },
                  {
                    id: 'library',
                    label: 'Biblioteca',
                    active: isLibraryTab,
                    onClick: () => navigateRootTab({ type: 'library', initialTab: 'Músicas' }),
                    icon: <LibraryHeartGridIcon active={isLibraryTab} />,
                  },
                  {
                    id: 'stats',
                    label: 'Estatísticas',
                    active: isStatsTab,
                    onClick: () => navigateRootTab({ type: 'stats-overview' }),
                    icon: <StatsCardNavIcon active={isStatsTab} />,
                  },
                  {
                    id: 'search',
                    label: 'Pesquisa',
                    active: isSearchTab,
                    onClick: () => navigateRootTab({ type: 'search' }),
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
                  className="relative h-full flex flex-col items-center justify-center"
                  aria-label={item.label}
                >
                  <motion.span
                    key={`${item.id}-${item.active ? 'on' : 'off'}`}
                    animate={
                      item.active
                        ? { scale: [0.86, 1.06, 1], y: -1.5 }
                        : { scale: 1, y: 0 }
                    }
                    transition={springSnappy}
                    className="inline-flex items-center justify-center"
                  >
                    {item.icon}
                  </motion.span>
                  {item.active && (
                    <motion.span
                      layoutId="bottomNavActiveDot"
                      transition={springSnappy}
                      className="absolute bottom-1.5 w-4 h-[3px] rounded-full bg-[#7C6CF6]"
                    />
                  )}
                </motion.button>
              ))}
            </nav>
          </div>
        </div>
        )}
      </motion.div>
    </div>
  );
}
