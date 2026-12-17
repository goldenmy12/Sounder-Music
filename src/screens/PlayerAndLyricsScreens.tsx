import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useTransform,
} from 'motion/react';
import {
  AlignLeft,
  ArrowDown,
  BarChart2,
  Check,
  ChevronLeft,
  FastForward,
  Languages,
  ListMusic,
  Moon,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Rewind,
  Shuffle,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { BottomSheet } from '../components/AnimatedOverlays';
import { CoverArt } from '../components/CoverArt';
import {
  formatSleepTimerBadge,
  type PlayerIslandMode,
  type SleepTimerState,
} from '../components/PlayerMorphIsland';
import { formatDuration, toLocalDateKey } from '../data/musicData';
import type { AppScreen, DiaryEntry, DiaryMood, ListeningEvent, Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import {
  EASE_IOS,
  iconPopKeyframes,
  prefersReducedMotion,
  springGentle,
  springSheet,
  springSnappy,
} from '../utils/motion';

interface PlayerScreenProps {
  track: Track;
  queue: Track[];
  events: ListeningEvent[];
  isPlaying: boolean;
  duration: number;
  shuffle: boolean;
  eqEnabled: boolean;
  activeIslandMode: PlayerIslandMode;
  sleepTimer: SleepTimerState;
  onToggleIslandMode: (mode: Exclude<PlayerIslandMode, null>) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onSaveDiary: (entry: Omit<DiaryEntry, 'id'>) => void;
  onDismiss: () => void;
  onNavigate: (screen: AppScreen) => void;
}

const MOOD_OPTIONS: DiaryMood[] = ['Nostálgico', 'Calmo', 'Melancólico', 'Energético'];

export function PlayerScreen({
  track,
  queue,
  events,
  isPlaying,
  duration,
  shuffle,
  eqEnabled,
  activeIslandMode,
  sleepTimer,
  onToggleIslandMode,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  onSaveDiary,
  onDismiss,
  onNavigate,
}: PlayerScreenProps) {
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [diarySavedEntry, setDiarySavedEntry] = useState<Omit<DiaryEntry, 'id'> | null>(null);
  const [selectedMood, setSelectedMood] = useState<DiaryMood>('Nostálgico');
  const [noteText, setNoteText] = useState('');
  const [privateOnly, setPrivateOnly] = useState(true);
  const [infoModeIdx, setInfoModeIdx] = useState(0);
  const [shufflePop, setShufflePop] = useState(0);
  const [countdownSecs, setCountdownSecs] = useState<number | null>(null);
  const [isDraggingDismiss, setIsDraggingDismiss] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isPressingCover, setIsPressingCover] = useState(false);
  const [coverEnterDir, setCoverEnterDir] = useState<-1 | 0 | 1>(0);

  // Refs for 60fps requestAnimationFrame timeline (ZERO React re-renders per frame!)
  const scrubberContainerRef = useRef<HTMLDivElement | null>(null);
  const scrubberFillRef = useRef<HTMLDivElement | null>(null);
  const elapsedLabelRef = useRef<HTMLSpanElement | null>(null);
  const remainingSlideRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);
  const scrubEdgeHitRef = useRef<'start' | 'end' | null>(null);
  const lastLiveSecRef = useRef<number>(soundEngine.getPreciseCurrentTime());

  // 1:1 Vertical Pull-Down to Dismiss motion values
  const dismissY = useMotionValue(0);
  const dismissOpacity = useTransform(dismissY, [0, 260], [1, 0.72]);
  const dismissStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const dismissActiveRef = useRef(false);

  // 1:1 Horizontal Album Cover Drag motion values
  const coverX = useMotionValue(0);
  const coverRotate = useTransform(coverX, [-170, 0, 170], [-6.5, 0, 6.5]);
  const coverDragScale = useTransform(coverX, [-170, 0, 170], [0.95, 1, 0.95]);
  const coverGestureRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    time: number;
    mode: 'pending' | 'horizontal' | 'cancelled';
    thresholdHit: boolean;
  } | null>(null);
  const albumLongPressTimerRef = useRef<number | null>(null);

  const sleepTimerBadge = formatSleepTimerBadge(sleepTimer);
  const safeDuration = Math.max(1, duration || track.durationSec);

  const currentIdx = useMemo(
    () => Math.max(0, queue.findIndex((t) => t.id === track.id)),
    [queue, track.id]
  );
  const nextTrack = queue.length > 1 ? queue[(currentIdx + 1) % queue.length] : null;

  // Reset cover slide direction gently when track changes
  useEffect(() => {
    coverX.set(0);
    const t = window.setTimeout(() => setCoverEnterDir(0), 260);
    return () => window.clearTimeout(t);
  }, [track.id, coverX]);

  // Continuous 60fps rAF loop for scrubber fill & timestamp labels without React re-renders
  useEffect(() => {
    let rafId = 0;
    let lastShownSecInt = -1;
    let lastCountdown: number | null = null;

    const applyVisualTime = (liveSec: number) => {
      const dur = Math.max(1, soundEngine.getDuration() || safeDuration);
      const clamped = Math.max(0, Math.min(dur, liveSec));
      const ratio = Math.max(0, Math.min(1, clamped / dur));
      lastLiveSecRef.current = clamped;

      if (scrubberFillRef.current) {
        scrubberFillRef.current.style.setProperty('--progress', ratio.toFixed(4));
      }

      const secInt = Math.floor(clamped);
      if (secInt !== lastShownSecInt) {
        lastShownSecInt = secInt;
        if (elapsedLabelRef.current) {
          elapsedLabelRef.current.textContent = formatDuration(clamped);
        }
        const rem = Math.max(0, dur - clamped);
        if (remainingSlideRef.current) {
          remainingSlideRef.current.textContent = formatDuration(rem);
        }
        const nextCountdown =
          Boolean(nextTrack) && clamped > 1 && rem > 0 && rem <= 15
            ? Math.max(1, Math.ceil(rem))
            : null;
        if (nextCountdown !== lastCountdown) {
          lastCountdown = nextCountdown;
          setCountdownSecs(nextCountdown);
        }
      }
    };

    const tick = () => {
      if (!isScrubbingRef.current) {
        applyVisualTime(soundEngine.getPreciseCurrentTime());
      }
      if (isPlaying) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    applyVisualTime(soundEngine.getPreciseCurrentTime());
    if (isPlaying) {
      rafId = window.requestAnimationFrame(tick);
    }

    const unsubTime = soundEngine.subscribe('timeupdate', () => {
      if (!isScrubbingRef.current) {
        applyVisualTime(soundEngine.getPreciseCurrentTime());
      }
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      unsubTime();
    };
  }, [isPlaying, safeDuration, nextTrack, track.id]);

  // Clean up long press timer on unmount
  useEffect(() => {
    return () => {
      if (albumLongPressTimerRef.current !== null) {
        window.clearTimeout(albumLongPressTimerRef.current);
      }
    };
  }, []);

  // Build interactive cycling info pill slides from real playback, queue & listening events
  const infoSlides = useMemo(() => {
    const nowMs = Date.now();
    const todayKey = toLocalDateKey(new Date(nowMs));
    const ms7d = 7 * 24 * 60 * 60 * 1000;
    const ms14d = 14 * 24 * 60 * 60 * 1000;

    let totalPlaysToday = 0;
    let trackPlaysToday = 0;
    let artistThisWeek = 0;
    let artistPrevWeek = 0;
    let artistTotalSec = 0;

    events.forEach((ev) => {
      const evDate = new Date(ev.playedAtIso);
      const ageMs = nowMs - evDate.getTime();
      if (toLocalDateKey(evDate) === todayKey) {
        totalPlaysToday += 1;
        if (ev.trackId === track.id) trackPlaysToday += 1;
      }
      if (ev.artist.toLowerCase() === track.artist.toLowerCase()) {
        artistTotalSec += ev.listenedSec;
        if (ageMs <= ms7d) artistThisWeek += 1;
        else if (ageMs <= ms14d) artistPrevWeek += 1;
      }
    });

    let artistWeeklyInsight: string;
    if (artistThisWeek > artistPrevWeek && artistPrevWeek > 0) {
      const pctMore = Math.round(((artistThisWeek - artistPrevWeek) / artistPrevWeek) * 100);
      artistWeeklyInsight = `Você ouviu +${pctMore}% mais ${track.artist} que na semana passada`;
    } else if (artistThisWeek > 0 && artistPrevWeek === 0) {
      artistWeeklyInsight = `Você ouviu mais ${track.artist} esta semana (${artistThisWeek}x)`;
    } else if (artistPrevWeek > artistThisWeek) {
      artistWeeklyInsight = `${track.artist}: ${artistThisWeek}x esta semana vs ${artistPrevWeek}x na anterior`;
    } else {
      const mins = Math.round(artistTotalSec / 60);
      artistWeeklyInsight =
        mins > 0
          ? `${mins} min ouvindo ${track.artist} na sua biblioteca`
          : `Primeiras audições de ${track.artist} no dispositivo`;
    }

    const sortedByPlays = [...queue].sort((a, b) => b.plays - a.plays);
    const rankInLibrary = sortedByPlays.findIndex((t) => t.id === track.id) + 1;

    return [
      { text: track.qualityLine },
      { label: 'Faixa', text: `${currentIdx + 1} de ${queue.length} no dispositivo` },
      { label: 'Pasta:', text: track.folderName || track.album },
      nextTrack
        ? { label: 'A seguir:', text: `${nextTrack.title} · ${nextTrack.artist}` }
        : { label: 'Fila:', text: 'Única faixa na fila atual' },
      { label: 'Hoje:', text: `${trackPlaysToday}x esta faixa · ${totalPlaysToday} no dia` },
      { label: 'Semana:', text: artistWeeklyInsight },
      {
        label: `#${rankInLibrary}`,
        text: `mais ouvida · ${track.genre} · ${track.releaseYear}`,
      },
      {
        label: 'Total:',
        text: `${track.plays} ${track.plays === 1 ? 'play' : 'plays'} · ${formatDuration(safeDuration)}`,
      },
    ];
  }, [queue, track, events, currentIdx, nextTrack, safeDuration]);

  const activeInfoSlide = infoSlides[infoModeIdx % infoSlides.length];
  const showUpNextCountdown = countdownSecs !== null && Boolean(nextTrack);

  const openDiary = () => {
    triggerHaptic('light');
    setDiarySavedEntry(null);
    setNoteText('');
    setSelectedMood('Nostálgico');
    setDiaryOpen(true);
  };

  const handleSaveDiary = () => {
    const liveTime = soundEngine.getPreciseCurrentTime();
    const cleanNote =
      noteText.trim() ||
      `Ouvindo ${track.title} no momento ${formatDuration(liveTime)} — atmosfera marcante.`;
    const timestamp = `${formatDuration(liveTime)} - Agora`;
    const newEntry: Omit<DiaryEntry, 'id'> = {
      trackId: track.id,
      trackTitle: track.title,
      timestampLabel: timestamp,
      createdAtLabel: 'Hoje - Agora',
      mood: selectedMood,
      note: cleanNote,
      privateOnly,
    };
    triggerHaptic('success');
    onSaveDiary(newEntry);
    setDiarySavedEntry(newEntry);
  };

  // --- Apple Music / iOS Scrubber Pointer Tracking ---
  const seekFromClientX = useCallback(
    (clientX: number, commitSeek: boolean) => {
      const el = scrubberContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const targetSec = ratio * safeDuration;

      if (scrubberFillRef.current) {
        scrubberFillRef.current.style.setProperty('--progress', ratio.toFixed(4));
      }
      if (elapsedLabelRef.current) {
        elapsedLabelRef.current.textContent = formatDuration(targetSec);
      }
      lastLiveSecRef.current = targetSec;

      if (ratio <= 0.005 && scrubEdgeHitRef.current !== 'start') {
        scrubEdgeHitRef.current = 'start';
        triggerHaptic('selection');
      } else if (ratio >= 0.995 && scrubEdgeHitRef.current !== 'end') {
        scrubEdgeHitRef.current = 'end';
        triggerHaptic('selection');
      } else if (ratio > 0.02 && ratio < 0.98) {
        scrubEdgeHitRef.current = null;
      }

      if (commitSeek) {
        onSeek(targetSec);
      }
    },
    [onSeek, safeDuration]
  );

  // --- 1:1 Vertical Pull-Down to Dismiss Handlers ---
  const handleScreenPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (diaryOpen || activeIslandMode !== null) return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, [data-no-swipe="true"]')) return;
    dismissStartRef.current = { x: e.clientX, y: e.clientY, time: performance.now() };
    dismissActiveRef.current = false;
  };

  const handleScreenPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dismissStartRef.current;
    if (!start) return;
    // Yield if user is dragging cover horizontally
    if (coverGestureRef.current?.mode === 'horizontal') return;

    const dy = e.clientY - start.y;
    const dx = Math.abs(e.clientX - start.x);

    if (!dismissActiveRef.current) {
      if (dy > 14 && dy > dx * 1.25) {
        dismissActiveRef.current = true;
        setIsDraggingDismiss(true);
      } else if (dx > 16) {
        dismissStartRef.current = null;
        return;
      }
    }

    if (dismissActiveRef.current) {
      const damped = dy > 0 ? dy : dy * 0.12;
      dismissY.set(Math.max(-18, Math.min(340, damped)));
    }
  };

  const handleScreenPointerEnd = () => {
    const start = dismissStartRef.current;
    dismissStartRef.current = null;
    if (!dismissActiveRef.current || !start) {
      setIsDraggingDismiss(false);
      return;
    }
    dismissActiveRef.current = false;
    setIsDraggingDismiss(false);

    const currentY = dismissY.get();
    const dtSec = Math.max(0.016, (performance.now() - start.time) / 1000);
    const velocityY = currentY / dtSec;
    const viewportThreshold = (typeof window !== 'undefined' ? window.innerHeight : 760) * 0.24;

    if (currentY >= Math.min(130, viewportThreshold) || (currentY > 42 && velocityY > 520)) {
      triggerHaptic('medium');
      onDismiss();
    } else {
      void animate(dismissY, 0, springSheet);
    }
  };

  // --- 1:1 Horizontal Album Cover Swipe + 400ms Long Press ---
  const clearCoverLongPress = () => {
    if (albumLongPressTimerRef.current !== null) {
      window.clearTimeout(albumLongPressTimerRef.current);
      albumLongPressTimerRef.current = null;
    }
  };

  const handleCoverPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (diaryOpen || activeIslandMode !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    coverGestureRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      mode: 'pending',
      thresholdHit: false,
    };
    setIsPressingCover(true);
    clearCoverLongPress();
    albumLongPressTimerRef.current = window.setTimeout(() => {
      albumLongPressTimerRef.current = null;
      if (coverGestureRef.current && coverGestureRef.current.mode === 'pending') {
        coverGestureRef.current.mode = 'cancelled';
        setIsPressingCover(false);
        triggerHaptic('medium');
        onToggleIslandMode('track-info');
      }
    }, 400);
  };

  const handleCoverPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = coverGestureRef.current;
    if (!g || g.pointerId !== e.pointerId || g.mode === 'cancelled') return;

    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;

    if (g.mode === 'pending') {
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
        clearCoverLongPress();
        setIsPressingCover(false);
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          g.mode = 'horizontal';
          // Cancel screen vertical dismiss when tracking cover horizontally
          dismissStartRef.current = null;
          dismissActiveRef.current = false;
          setIsDraggingDismiss(false);
          dismissY.set(0);
        } else {
          g.mode = 'cancelled';
          return;
        }
      }
    }

    if (g.mode === 'horizontal') {
      const canCycle = queue.length > 1;
      const clampedDx = canCycle
        ? Math.max(-180, Math.min(180, dx))
        : Math.max(-44, Math.min(44, dx * 0.28));
      coverX.set(clampedDx);

      const crossed = canCycle && Math.abs(clampedDx) >= 72;
      if (crossed && !g.thresholdHit) {
        g.thresholdHit = true;
        triggerHaptic('medium');
      } else if (!crossed && g.thresholdHit) {
        g.thresholdHit = false;
      }
    }
  };

  const handleCoverPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    clearCoverLongPress();
    setIsPressingCover(false);
    const g = coverGestureRef.current;
    coverGestureRef.current = null;
    if (!g || g.mode !== 'horizontal') {
      void animate(coverX, 0, springSnappy);
      return;
    }

    const dx = coverX.get();
    const dtSec = Math.max(0.016, (performance.now() - g.time) / 1000);
    const vx = dx / dtSec;
    const canCycle = queue.length > 1;

    if (canCycle && (Math.abs(dx) >= 72 || (Math.abs(dx) >= 34 && Math.abs(vx) > 480))) {
      if (dx < 0) {
        setCoverEnterDir(1);
        onNext();
      } else {
        setCoverEnterDir(-1);
        onPrev();
      }
      coverX.set(0);
    } else {
      void animate(coverX, 0, springSnappy);
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 32 }}
      transition={springSheet}
      style={{
        y: dismissY,
        opacity: dismissOpacity,
        touchAction: diaryOpen || activeIslandMode !== null ? 'auto' : 'pan-x',
      }}
      onPointerDown={handleScreenPointerDown}
      onPointerMove={handleScreenPointerMove}
      onPointerUp={handleScreenPointerEnd}
      onPointerCancel={handleScreenPointerEnd}
      className="relative min-h-full bg-[#08080C] px-5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between overflow-hidden select-none will-change-transform"
    >
      {/* Smooth Ambient Backdrop — reduces blur cost dynamically while dragging */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <AnimatePresence mode="wait">
          {track.coverUrl ? (
            <motion.img
              key={track.coverUrl}
              src={track.coverUrl}
              alt=""
              initial={{ opacity: 0 }}
              animate={{ opacity: isDraggingDismiss ? 0.2 : 0.34 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.32, ease: EASE_IOS }}
              className={`absolute -top-12 inset-x-0 w-full h-[64%] object-cover scale-125 will-change-transform transform-gpu ${
                isDraggingDismiss ? 'blur-[14px]' : 'blur-[34px]'
              }`}
            />
          ) : (
            <motion.div
              key={track.accentColor}
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.28 }}
              exit={{ opacity: 0 }}
              className="absolute -top-12 inset-x-0 h-[58%] blur-[30px] will-change-transform transform-gpu"
              style={{
                background: `radial-gradient(ellipse at 50% 22%, ${track.accentColor}, transparent 72%)`,
              }}
            />
          )}
        </AnimatePresence>
        <div
          className="player-ambient-scrim absolute inset-0"
          style={{ background: 'var(--player-scrim)' }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col justify-evenly flex-1 gap-1">
        {/* Android Pull-Down Handle */}
        <div className="flex justify-center pt-0.5 pb-0.5">
          <div className="w-10 h-1 rounded-full bg-white/25" />
        </div>

        {/* Top Action Row */}
        <header className="flex items-center justify-between gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onDismiss();
            }}
            className={`px-3.5 py-1.5 rounded-full border text-xs transition-colors max-w-[215px] truncate ${
              showUpNextCountdown
                ? 'bg-[#7C6CF6]/30 border-[#7C6CF6]/55 text-white font-medium'
                : 'bg-black/40 border-white/[0.08] text-white/85 hover:text-white hover:bg-black/55'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={showUpNextCountdown ? `next-${nextTrack?.id}` : 'now'}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.18, ease: EASE_IOS }}
                className="block truncate"
              >
                {showUpNextCountdown && nextTrack
                  ? `Daqui a ${countdownSecs}s vai tocar ${nextTrack.title}`
                  : 'Tocando agora'}
              </motion.span>
            </AnimatePresence>
          </motion.button>

          <div className="flex items-center gap-1.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onNavigate({ type: 'equalizer' });
              }}
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                eqEnabled
                  ? 'bg-[#7C6CF6]/30 border-[#7C6CF6]/60 text-white'
                  : 'bg-black/40 border-white/[0.08] text-white/85 hover:text-white hover:bg-black/55'
              }`}
              aria-label="Abrir equalizador"
              title="Equalizador de áudio"
            >
              <BarChart2 className="w-4 h-4" />
              {eqEnabled && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#5EE0B5]" />
              )}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onNavigate({ type: 'lyrics', trackId: track.id });
              }}
              className="w-9 h-9 rounded-full bg-black/40 border border-white/[0.08] flex items-center justify-center text-white/85 hover:text-white hover:bg-black/55 transition-colors"
              aria-label="Abrir letra da música"
              title="Letra sincronizada"
            >
              <AlignLeft className="w-4 h-4" />
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onToggleIslandMode('track-info');
              }}
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                activeIslandMode === 'track-info'
                  ? 'bg-[#7C6CF6]/35 border-[#7C6CF6]/60 text-white'
                  : 'bg-black/40 border-white/[0.08] text-white/85 hover:text-white hover:bg-black/55'
              }`}
              aria-label="Mais opções da faixa"
              title="Dados da música"
            >
              <MoreHorizontal className="w-4 h-4" />
            </motion.button>
          </div>
        </header>

        {/* 1:1 Finger-Tracked Album Artwork Slot (Swipe Left/Right + 400ms Long-Press) */}
        <div className="my-2 w-full aspect-square relative">
          <motion.div
            role="button"
            tabIndex={0}
            style={{
              x: coverX,
              rotate: coverRotate,
              scale: coverDragScale,
            }}
            onPointerDown={handleCoverPointerDown}
            onPointerMove={handleCoverPointerMove}
            onPointerUp={handleCoverPointerEnd}
            onPointerCancel={handleCoverPointerEnd}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                triggerHaptic('medium');
                onToggleIslandMode('track-info');
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full block text-left focus:outline-none select-none rounded-[24px] touch-none will-change-transform"
            aria-label="Deslize na capa para trocar de música ou segure para abrir opções"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={track.id}
                initial={
                  coverEnterDir !== 0
                    ? { opacity: 0.4, x: coverEnterDir * 56, scale: 0.94 }
                    : { opacity: 0.85, scale: 0.97 }
                }
                animate={{
                  opacity: 1,
                  x: 0,
                  scale: isPressingCover ? 0.96 : isPlaying ? 1 : 0.955,
                }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={springGentle}
                className="w-full h-full rounded-[24px] overflow-hidden shadow-2xl shadow-black/60"
              >
                <CoverArt
                  src={track.coverUrl}
                  alt={track.title}
                  accentColor={track.accentColor}
                  sizeClass="w-full h-full"
                  roundedClass="rounded-[24px]"
                />
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>

        {/* Track Title + Sleep Timer Moon */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onNavigate({ type: 'track-stats', trackId: track.id });
              }}
              className="text-[20px] font-semibold tracking-tight text-white hover:text-[#A599FF] transition-colors truncate block max-w-full text-left"
              title="Abrir página da música"
            >
              {track.title}
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onNavigate({ type: 'artist-detail', artistId: track.artistId });
              }}
              className="text-[11.5px] tracking-wide uppercase text-white/60 hover:text-white transition-colors truncate block max-w-full text-left mt-0.5"
            >
              {track.artist} · {track.album}
            </button>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.85, rotate: -14 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onToggleIslandMode('timer');
            }}
            className={`h-9 min-w-9 px-2 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              sleepTimerBadge || activeIslandMode === 'timer'
                ? 'bg-[#7C6CF6]/25 text-[#A599FF] border border-[#7C6CF6]/50'
                : 'bg-white/[0.06] text-white/75 hover:text-white hover:bg-white/[0.11]'
            }`}
            aria-label="Temporizador noturno"
            title={sleepTimerBadge ? `Temporizador ativo (${sleepTimerBadge})` : 'Definir temporizador'}
          >
            {sleepTimerBadge ? (
              <span className="font-mono text-[11px] font-semibold">{sleepTimerBadge}</span>
            ) : (
              <Moon className="w-4 h-4" fill="currentColor" />
            )}
          </motion.button>
        </div>

        {/* iOS / Apple Music Expanding rAF Scrubber (Zero React re-renders per frame) */}
        <div className="mt-1 space-y-1" data-no-swipe="true">
          <div
            ref={scrubberContainerRef}
            role="slider"
            tabIndex={0}
            aria-label="Progresso da música"
            aria-valuemin={0}
            aria-valuemax={Math.round(safeDuration)}
            aria-valuenow={Math.round(lastLiveSecRef.current)}
            data-scrubbing={isScrubbing ? 'true' : 'false'}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              isScrubbingRef.current = true;
              setIsScrubbing(true);
              triggerHaptic('selection');
              seekFromClientX(e.clientX, false);
            }}
            onPointerMove={(e) => {
              if (!isScrubbingRef.current) return;
              e.stopPropagation();
              seekFromClientX(e.clientX, false);
            }}
            onPointerUp={(e) => {
              if (!isScrubbingRef.current) return;
              e.stopPropagation();
              seekFromClientX(e.clientX, true);
              isScrubbingRef.current = false;
              setIsScrubbing(false);
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            onPointerCancel={() => {
              isScrubbingRef.current = false;
              setIsScrubbing(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                onSeek(Math.min(safeDuration, soundEngine.getPreciseCurrentTime() + 5));
              } else if (e.key === 'ArrowLeft') {
                onSeek(Math.max(0, soundEngine.getPreciseCurrentTime() - 5));
              }
            }}
            className="sounder-scrubber-container w-full"
          >
            <div className="sounder-scrubber-track">
              <div ref={scrubberFillRef} className="sounder-scrubber-fill" />
            </div>
          </div>

          <div className="flex items-center justify-between font-mono text-[11px] text-white/55 tabular-nums">
            <span ref={elapsedLabelRef}>{formatDuration(soundEngine.getPreciseCurrentTime())}</span>
            <span>{formatDuration(safeDuration)}</span>
          </div>
        </div>

        {/* Interactive Tappable Info Pill */}
        <div className="flex justify-center mt-0.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('selection');
              setInfoModeIdx((prev) => (prev + 1) % infoSlides.length);
            }}
            className="max-w-full px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.06] transition-colors"
            title="Toque para alternar informações da faixa"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={infoModeIdx}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.16, ease: EASE_IOS }}
                className="block font-mono text-[10.5px] text-white/70 tabular-nums truncate max-w-[270px]"
              >
                {activeInfoSlide.label && (
                  <strong className="font-bold text-white/95 mr-1">
                    {activeInfoSlide.label}
                  </strong>
                )}
                <span>{activeInfoSlide.text}</span>
              </motion.span>
            </AnimatePresence>
          </motion.button>
        </div>

        {/* Compact Diário Musical CTA */}
        <div className="mt-1 flex justify-center">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={springSnappy}
            onClick={openDiary}
            className="w-fit max-w-[240px] rounded-full border border-white/[0.09] hover:border-[#7C6CF6]/35 bg-white/[0.03] hover:bg-white/[0.07] px-3 py-1 flex items-center gap-1.5 text-left transition-colors opacity-85 hover:opacity-100"
          >
            <Pencil className="w-3 h-3 text-[#9B8EFF]/80 shrink-0" />
            <span className="text-[11px] font-medium text-white/75 shrink-0">
              Diário Musical
            </span>
            <span className="text-[11px] text-white/30 shrink-0">·</span>
            <span className="text-[10.5px] text-white/45 truncate">
              O que te faz sentir?
            </span>
          </motion.button>
        </div>

        {/* Primary Transport Row with Spring Morphing Icons & Haptics */}
        <div className="mt-1 flex items-center justify-between px-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onToggleIslandMode('queue');
            }}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              activeIslandMode === 'queue'
                ? 'bg-[#7C6CF6]/28 text-[#A599FF] border border-[#7C6CF6]/50'
                : 'bg-white/[0.06] hover:bg-white/[0.12] text-white/75 hover:text-white'
            }`}
            aria-label="Abrir fila de reprodução"
          >
            <ListMusic className="w-4 h-4" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.84, x: -3 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setCoverEnterDir(-1);
              onPrev();
            }}
            className="p-2 text-[#36384E] hover:text-white transition-colors"
            aria-label="Faixa anterior"
          >
            <Rewind className="w-8 h-8" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onTogglePlay();
            }}
            className="w-14 h-14 flex items-center justify-center text-white"
            aria-label={isPlaying ? 'Pausar' : 'Tocar'}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isPlaying ? 'pause' : 'play'}
                initial={{ scale: 0.7, opacity: 0, rotate: -18 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.7, opacity: 0, rotate: 18 }}
                transition={springSnappy}
                className="inline-flex items-center justify-center"
              >
                {isPlaying ? (
                  <Pause className="w-11 h-11" fill="currentColor" />
                ) : (
                  <Play className="w-11 h-11 ml-1" fill="currentColor" />
                )}
              </motion.span>
            </AnimatePresence>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.84, x: 3 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setCoverEnterDir(1);
              onNext();
            }}
            className="p-2 text-[#36384E] hover:text-white transition-colors"
            aria-label="Próxima faixa"
          >
            <FastForward className="w-8 h-8" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            animate={shufflePop > 0 ? { scale: iconPopKeyframes } : undefined}
            transition={springSnappy}
            onClick={() => {
              setShufflePop((c) => c + 1);
              triggerHaptic('selection');
              onToggleShuffle();
            }}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              shuffle
                ? 'bg-[#7C6CF6]/25 text-[#9C8FFF] border border-[#7C6CF6]/40'
                : 'bg-white/[0.06] text-white/75 hover:text-white hover:bg-white/[0.12]'
            }`}
            aria-label="Ordem aleatória"
          >
            <Shuffle className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      {/* DIÁRIO MUSICAL BOTTOM SHEET (Unified Swipe-to-Dismiss + springSheet) */}
      <BottomSheet
        open={diaryOpen}
        onClose={() => setDiaryOpen(false)}
        ariaLabel="Diário Musical"
        contentClassName="bg-[#0C0C13] border-t border-white/[0.08] rounded-t-[28px] px-5 pt-2.5 pb-12 space-y-5 max-h-[84vh] overflow-y-auto no-scrollbar"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-white">Diário Musical</h2>
          {!diarySavedEntry ? (
            <button
              type="button"
              onClick={handleSaveDiary}
              className="text-base font-medium text-[#7C6CF6] hover:text-[#988BFF] transition-colors"
            >
              Guardar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setDiaryOpen(false);
              }}
              className="text-sm font-medium text-[#7C6CF6] hover:text-white transition-colors"
            >
              Fechar
            </button>
          )}
        </div>

        {!diarySavedEntry ? (
          <>
            <div className="bg-[#14141E] border border-white/[0.05] rounded-2xl p-3.5 flex items-center gap-3.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('light');
                  onTogglePlay();
                }}
                className="w-10 h-10 rounded-full bg-[#0A0A10] flex items-center justify-center text-[#7C6CF6] shrink-0"
                aria-label={isPlaying ? 'Pausar trecho' : 'Ouvir trecho'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" fill="currentColor" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                )}
              </motion.button>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white uppercase truncate">
                  {track.title}
                </p>
                <p className="font-mono text-xs text-[#7E7F96] tabular-nums">
                  {formatDuration(soundEngine.getPreciseCurrentTime())} - Agora
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-sm text-[#8E8FA6]">Como te sentes?</p>
              <div className="carousel-scroll flex items-center gap-2 overflow-x-auto no-scrollbar">
                {MOOD_OPTIONS.map((mood) => {
                  const active = selectedMood === mood;
                  return (
                    <button
                      key={mood}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSelectedMood(mood);
                      }}
                      className={`press-spring px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#19182D] border border-[#7C6CF6] text-white'
                          : 'bg-[#151520] border border-transparent text-[#8E8FA6] hover:text-white'
                      }`}
                    >
                      {mood}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="diary-note-input" className="text-sm text-[#8E8FA6] block">
                Nota
              </label>
              <textarea
                id="diary-note-input"
                rows={4}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Escreve o que esta música te lembra ou faz sentir..."
                className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none resize-none leading-relaxed"
              />
            </div>

            <label className="flex items-center gap-3 cursor-pointer select-none">
              <button
                type="button"
                role="checkbox"
                aria-checked={privateOnly}
                onClick={() => {
                  triggerHaptic('selection');
                  setPrivateOnly((p) => !p);
                }}
                className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
                  privateOnly
                    ? 'bg-[#26234B] border-[#7C6CF6] text-[#7C6CF6]'
                    : 'bg-[#14141E] border-white/20 text-transparent'
                }`}
              >
                <Check className="w-4 h-4" strokeWidth={3} />
              </button>
              <span className="text-sm text-[#8E8FA6]">Apenas para mim</span>
            </label>
          </>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={springSnappy}
            className="space-y-5"
          >
            <div className="rounded-3xl bg-[#11241E] border border-[#2C7A61] px-6 py-8 flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-[#1C3D33] flex items-center justify-center text-[#5EE0B5] mb-4">
                <Check className="w-8 h-8" strokeWidth={3} />
              </div>
              <h3 className="text-xl font-semibold text-[#5EE0B5]">Nota guardada</h3>
              <p className="text-xs text-[#8BA39B] mt-1.5">
                Associada a {diarySavedEntry.trackTitle} -{' '}
                {diarySavedEntry.timestampLabel.split(' - ')[0]}
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="text-sm text-[#8E8FA6]">A tua nota</p>
              <div className="bg-[#14141E] border border-white/[0.05] rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="px-3 py-0.5 rounded-full bg-[#221F3B] text-[#8F80FF] text-xs font-medium">
                    {diarySavedEntry.mood}
                  </span>
                  <span className="text-xs text-[#7E7F96]">Agora</span>
                </div>
                <p className="text-sm text-white leading-relaxed">{diarySavedEntry.note}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setDiaryOpen(false);
                onNavigate({ type: 'profile', initialTab: 'Diário' });
              }}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#14141E] hover:bg-[#1C1C2A] border border-white/[0.05] flex items-center gap-3 text-sm text-[#9A9BB2] hover:text-white transition-colors"
            >
              <Pencil className="w-4 h-4" />
              <span>Ver todos os diários</span>
            </button>
          </motion.div>
        )}
      </BottomSheet>
    </motion.div>
  );
}

/* ============================================================================
 * FLUID LYRICS SCREEN — 60fps rAF Timeline, Zero Layout Shift, Exponential
 * Smooth Auto-Scroll, Enhanced LRC Word Sweep & Smooth Live Translation
 * ============================================================================ */

interface LyricsScreenProps {
  track: Track;
  isPlaying: boolean;
  onBack: () => void;
  onSeek: (sec: number) => void;
  onNavigate: (screen: AppScreen) => void;
  onSaveLyrics: (trackId: string, rawText: string) => void;
}

export function LyricsScreen({
  track,
  isPlaying,
  onBack,
  onSeek,
  onNavigate,
  onSaveLyrics,
}: LyricsScreenProps) {
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(
    track.lyrics
      .map((l) => (l.translation ? `${l.text} // ${l.translation}` : l.text))
      .join('\n')
  );
  const hasAnyTranslations = useMemo(
    () => track.lyrics.some((l) => Boolean(l.translation)),
    [track.lyrics]
  );
  const [showTranslations, setShowTranslations] = useState<boolean>(hasAnyTranslations);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [userScrollPaused, setUserScrollPaused] = useState<boolean>(false);

  const lines = track.lyrics;
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const progressBarRefs = useRef<Array<HTMLDivElement | null>>([]);
  const wordRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const activeIndexRef = useRef<number>(0);
  const userScrollPausedRef = useRef<boolean>(false);
  const resumeTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number>(0);
  const isProgrammaticScrollRef = useRef<boolean>(false);

  useEffect(() => {
    setShowTranslations(hasAnyTranslations);
  }, [hasAnyTranslations, track.id]);

  // Helper: smooth exponential scroll to bring active lyric to ~35% focal point
  const animateScrollToIndex = useCallback((idx: number) => {
    const container = scrollWrapRef.current;
    const targetEl = lineRefs.current[idx];
    if (!container || !targetEl) return;

    if (scrollRafRef.current) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = 0;
    }

    const computeTargetTop = () => {
      const containerRect = container.getBoundingClientRect();
      const elRect = targetEl.getBoundingClientRect();
      const currentTop = container.scrollTop;
      const desiredOffset = containerRect.height * 0.34;
      const rawTarget = currentTop + (elRect.top - containerRect.top) - desiredOffset;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      return Math.max(0, Math.min(maxScroll, rawTarget));
    };

    const targetTop = computeTargetTop();
    if (prefersReducedMotion()) {
      isProgrammaticScrollRef.current = true;
      container.scrollTop = targetTop;
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 60);
      return;
    }

    let lastTs = performance.now();
    const step = (now: number) => {
      if (userScrollPausedRef.current) {
        isProgrammaticScrollRef.current = false;
        scrollRafRef.current = 0;
        return;
      }
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const diff = targetTop - container.scrollTop;
      if (Math.abs(diff) < 0.8) {
        isProgrammaticScrollRef.current = true;
        container.scrollTop = targetTop;
        scrollRafRef.current = 0;
        window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 40);
        return;
      }
      const ease = 1 - Math.exp(-9.5 * dt);
      isProgrammaticScrollRef.current = true;
      container.scrollTop += diff * ease;
      scrollRafRef.current = window.requestAnimationFrame(step);
    };

    scrollRafRef.current = window.requestAnimationFrame(step);
  }, []);

  // Trigger smooth scroll whenever activeIndex changes (if user isn't manually reading elsewhere)
  useEffect(() => {
    if (editing || lines.length === 0 || userScrollPaused) return;
    animateScrollToIndex(activeIndex);
  }, [activeIndex, editing, lines.length, userScrollPaused, animateScrollToIndex]);

  // Continuous 60fps requestAnimationFrame loop driving active line, progress pill & Enhanced LRC word sweep
  useEffect(() => {
    if (editing || lines.length === 0) return;
    let rafId = 0;

    const updateFrame = () => {
      const liveTime = soundEngine.getPreciseCurrentTime();

      // Determine active lyric index without allocating arrays
      let nextIdx = 0;
      for (let i = 0; i < lines.length; i++) {
        if (liveTime >= lines[i].timeSec - 0.04) {
          nextIdx = i;
        } else {
          break;
        }
      }

      if (nextIdx !== activeIndexRef.current) {
        activeIndexRef.current = nextIdx;
        setActiveIndex(nextIdx);
      }

      const activeLine = lines[nextIdx];
      const nextTime = lines[nextIdx + 1]?.timeSec ?? Math.max(track.durationSec, activeLine.timeSec + 3);
      const segLen = Math.max(0.4, nextTime - activeLine.timeSec);
      const lineRatio = Math.max(0, Math.min(1, (liveTime - activeLine.timeSec) / segLen));

      // Update active segment progress bar directly via transform: scaleX (zero React re-renders)
      const barEl = progressBarRefs.current[nextIdx];
      if (barEl) {
        barEl.style.transform = `scaleX(${Math.max(0.04, lineRatio).toFixed(4)})`;
      }

      // Enhanced LRC Word-by-Word Sweep (direct CSS custom property --word-progress in rAF)
      if (activeLine.words && activeLine.words.length > 0) {
        const words = activeLine.words;
        for (let w = 0; w < words.length; w++) {
          const word = words[w];
          const span = wordRefs.current.get(`${nextIdx}-${w}`);
          if (!span) continue;
          const wStart = word.timeSec;
          const wEnd = word.endTimeSec ?? words[w + 1]?.timeSec ?? nextTime;
          const wDur = Math.max(0.08, wEnd - wStart);
          const pct = Math.max(0, Math.min(100, ((liveTime - wStart) / wDur) * 100));
          span.style.setProperty('--word-progress', `${pct.toFixed(1)}%`);
          const isWordLive = liveTime >= wStart && liveTime <= wEnd;
          span.dataset.activeWord = isWordLive ? 'true' : 'false';
        }
      }

      if (isPlaying) {
        rafId = window.requestAnimationFrame(updateFrame);
      }
    };

    updateFrame();
    if (isPlaying) {
      rafId = window.requestAnimationFrame(updateFrame);
    }

    const unsubTime = soundEngine.subscribe('timeupdate', updateFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      unsubTime();
    };
  }, [editing, isPlaying, lines, track.durationSec]);

  // Clean up timers & scroll rAF on unmount
  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const handleUserScrollInteraction = () => {
    if (isProgrammaticScrollRef.current) return;
    if (scrollRafRef.current) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = 0;
    }
    if (!userScrollPausedRef.current) {
      userScrollPausedRef.current = true;
      setUserScrollPaused(true);
    }
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      userScrollPausedRef.current = false;
      setUserScrollPaused(false);
    }, 4500);
  };

  const handleReturnToLyric = () => {
    triggerHaptic('selection');
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    userScrollPausedRef.current = false;
    setUserScrollPaused(false);
    animateScrollToIndex(activeIndexRef.current);
  };

  const handleTapLine = (lineTimeSec: number, idx: number) => {
    triggerHaptic('selection');
    activeIndexRef.current = idx;
    setActiveIndex(idx);
    userScrollPausedRef.current = false;
    setUserScrollPaused(false);
    onSeek(lineTimeSec);
    animateScrollToIndex(idx);
  };

  const handleSave = () => {
    triggerHaptic('success');
    onSaveLyrics(track.id, draftText);
    setEditing(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_IOS }}
      className="h-full flex flex-col relative overflow-hidden"
    >
      {/* Fixed Header */}
      <header className="px-5 pt-5 pb-3 flex items-center justify-between gap-3 shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onBack();
            }}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white shrink-0"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </motion.button>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-white truncate">{track.title}</h1>
            <p className="text-xs text-[#7E7F96] truncate">
              {track.artist} · {track.album}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasAnyTranslations && !editing && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('selection');
                setShowTranslations((v) => !v);
              }}
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                showTranslations
                  ? 'bg-[#7C6CF6]/25 border-[#7C6CF6]/60 text-[#B4A9FF]'
                  : 'bg-[#151520] border-white/[0.06] text-[#9A9BB2] hover:text-white'
              }`}
              aria-label="Alternar tradução ao vivo"
              title={showTranslations ? 'Ocultar tradução' : 'Mostrar tradução'}
            >
              <Languages className="w-4 h-4" />
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setDraftText(
                track.lyrics
                  .map((l) => (l.translation ? `${l.text} // ${l.translation}` : l.text))
                  .join('\n')
              );
              setEditing((e) => !e);
            }}
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
              editing
                ? 'bg-[#7C6CF6]/25 border-[#7C6CF6]/60 text-white'
                : 'bg-[#151520] border-white/[0.06] text-[#D4D5E2] hover:text-white'
            }`}
            aria-label="Editar letra"
            title="Adicionar ou editar letra"
          >
            <Pencil className="w-4 h-4" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onNavigate({ type: 'track-stats', trackId: track.id });
            }}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Estatísticas da faixa"
          >
            <MoreHorizontal className="w-4 h-4" />
          </motion.button>
        </div>
      </header>

      {/* Main Lyrics Viewport */}
      {editing ? (
        <div className="px-5 pt-2 pb-40 space-y-4 overflow-y-auto no-scrollbar flex-1">
          <p className="text-xs text-[#8E8FA6] leading-relaxed">
            Cole a letra abaixo (aceita LRC padrão <code className="text-[#A599FF]">[00:12.40]</code>,
            Enhanced LRC por palavra <code className="text-[#A599FF]">&lt;00:12.80&gt;</code> ou tradução
            separada por <code className="text-[#A599FF]">//</code>).
          </p>
          <textarea
            rows={11}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Cole ou digite a letra da música aqui..."
            className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none leading-relaxed"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setEditing(false);
              }}
              className="px-4 py-2 rounded-full bg-[#171722] text-xs text-[#9A9BB2] hover:text-white"
            >
              Cancelar
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={springSnappy}
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
            >
              Salvar letra
            </motion.button>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="px-5 pt-8 pb-40 flex-1">
          <div className="bg-[#13131C] border border-white/[0.05] rounded-3xl p-7 text-center space-y-4">
            <p className="text-base font-semibold text-white">Sem letra cadastrada</p>
            <p className="text-xs text-[#8E8FA6] leading-relaxed">
              Esta faixa local ainda não possui letra sincronizada. Você pode colar a letra (incluindo arquivos .LRC) para acompanhar em tempo real.
            </p>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                setEditing(true);
              }}
              className="px-5 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
            >
              Adicionar letra
            </motion.button>
          </div>
        </div>
      ) : (
        <div className="relative flex-1 min-h-0">
          <div
            ref={scrollWrapRef}
            onWheel={handleUserScrollInteraction}
            onTouchStart={handleUserScrollInteraction}
            onTouchMove={handleUserScrollInteraction}
            className="h-full overflow-y-auto no-scrollbar px-5 pt-[18vh] pb-[46vh] space-y-6"
          >
            {lines.map((line, idx) => {
              const dist = Math.abs(idx - activeIndex);
              const state: 'active' | 'adjacent' | 'distant' =
                dist === 0 ? 'active' : dist === 1 ? 'adjacent' : 'distant';
              const hasWordTiming = Boolean(line.words && line.words.length > 0);

              return (
                <div
                  key={`${line.timeSec}-${idx}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  className="space-y-3"
                >
                  <button
                    type="button"
                    data-state={state}
                    data-scrolling={userScrollPaused ? 'true' : 'false'}
                    onClick={() => handleTapLine(line.timeSec, idx)}
                    className="lyric-line-btn block w-full text-left text-[25px] leading-[1.32] font-bold tracking-tight text-white select-none"
                  >
                    {hasWordTiming && state === 'active' ? (
                      <span>
                        {line.words!.map((word, wIdx) => (
                          <span
                            key={`${idx}-${wIdx}`}
                            ref={(el) => {
                              const k = `${idx}-${wIdx}`;
                              if (el) wordRefs.current.set(k, el);
                              else wordRefs.current.delete(k);
                            }}
                            className="lyric-word"
                          >
                            {word.text}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span>{line.text}</span>
                    )}

                    {/* Smooth Live Translation Reveal (Zero Container Flicker) */}
                    <AnimatePresence initial={false}>
                      {showTranslations && line.translation && (
                        <motion.span
                          key="translation"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: state === 'active' ? 0.72 : 0.52, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.24, ease: EASE_IOS }}
                          className="block text-[15px] font-medium leading-[1.4] text-[#C8C9DC] mt-1.5"
                        >
                          {line.translation}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </button>

                  {/* Continuous rAF progress indicator bar under active line */}
                  {idx < lines.length - 1 && (
                    <div
                      className={`w-24 h-[3px] rounded-full bg-white/[0.1] overflow-hidden transition-opacity duration-300 ${
                        state === 'active' ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      <div
                        ref={(el) => {
                          progressBarRefs.current[idx] = el;
                        }}
                        className="h-full w-full origin-left rounded-full bg-white will-change-transform"
                        style={{ transform: 'scaleX(0)' }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Floating "Voltar à letra" Spring Pill when User Scrolls Manually */}
          <AnimatePresence>
            {userScrollPaused && (
              <motion.div
                initial={{ opacity: 0, y: 14, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.92 }}
                transition={springSnappy}
                className="absolute bottom-[154px] inset-x-0 flex justify-center pointer-events-none z-20"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  transition={springSnappy}
                  onClick={handleReturnToLyric}
                  className="pointer-events-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1C1C29]/95 border border-white/15 text-xs font-semibold text-white shadow-[0_10px_28px_rgba(0,0,0,0.65)]"
                >
                  <ArrowDown className="w-3.5 h-3.5 text-[#A599FF]" />
                  <span>Voltar à letra</span>
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  );
}
