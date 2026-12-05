import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlignLeft,
  BarChart2,
  Check,
  ChevronLeft,
  FastForward,
  ListMusic,
  Moon,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Rewind,
  Shuffle,
} from 'lucide-react';
import { useSleepTimerBadge } from '../audio/sleepTimerStore';
import { soundEngine } from '../audio/soundEngine';
import { formatDuration, toLocalDateKey } from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import type {
  AppScreen,
  DiaryEntry,
  DiaryMood,
  ListeningEvent,
  LyricLine,
  Track,
} from '../types/music';
import { CoverArt } from '../components/CoverArt';
import { type PlayerIslandMode } from '../components/PlayerMorphIsland';

interface PlayerScreenProps {
  track: Track;
  queue: Track[];
  events: ListeningEvent[];
  isPlaying: boolean;
  duration: number;
  shuffle: boolean;
  eqEnabled: boolean;
  activeIslandMode: PlayerIslandMode;
  onToggleIslandMode: (mode: Exclude<PlayerIslandMode, null>) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onSaveDiary: (entry: Omit<DiaryEntry, 'id'>) => void;
  onNavigate: (screen: AppScreen) => void;
}

const MOOD_OPTIONS: DiaryMood[] = ['Nostálgico', 'Calmo', 'Melancólico', 'Energético'];

/** Isolated "Tocando agora" / final-15s countdown pill (only re-renders in last 15s at 1Hz) */
const PlayerUpNextPill = memo(function PlayerUpNextPill({
  duration,
  nextTrack,
  onOpenLibrary,
}: {
  duration: number;
  nextTrack: Track | null;
  onOpenLibrary: () => void;
}) {
  const [countdownSecs, setCountdownSecs] = useState<number | null>(null);

  useEffect(() => {
    const compute = () => {
      if (!nextTrack) {
        setCountdownSecs(null);
        return;
      }
      const t = soundEngine.getCurrentTime();
      const dur = Math.max(1, soundEngine.getDuration() || duration);
      const rem = Math.max(0, dur - t);
      const nextVal = t > 1 && rem > 0 && rem <= 15 ? Math.max(1, Math.ceil(rem)) : null;
      setCountdownSecs((prev) => (prev === nextVal ? prev : nextVal));
    };

    compute();
    const unsubTime = soundEngine.subscribe('timeupdate', compute);
    const unsubPlay = soundEngine.subscribe('playstate', compute);
    return () => {
      unsubTime();
      unsubPlay();
    };
  }, [duration, nextTrack]);

  const showUpNextCountdown = countdownSecs !== null && nextTrack !== null;

  return (
    <button
      type="button"
      onClick={onOpenLibrary}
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
          transition={{ duration: 0.18 }}
          className="block truncate"
        >
          {showUpNextCountdown && nextTrack
            ? `Daqui a ${countdownSecs}s vai tocar ${nextTrack.title}`
            : 'Tocando agora'}
        </motion.span>
      </AnimatePresence>
    </button>
  );
});

/** Isolated Sleep Timer badge button (re-renders at most once per minute) */
const PlayerSleepTimerButton = memo(function PlayerSleepTimerButton({
  isActivePanel,
  onToggle,
}: {
  isActivePanel: boolean;
  onToggle: () => void;
}) {
  const sleepTimerBadge = useSleepTimerBadge();

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.85, rotate: -14 }}
      transition={{ type: 'spring', stiffness: 460, damping: 22 }}
      onClick={onToggle}
      className={`h-9 min-w-9 px-2 rounded-full flex items-center justify-center shrink-0 transition-colors ${
        sleepTimerBadge || isActivePanel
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
  );
});

/** Zero-re-render GPU-accelerated scrubber & live elapsed timer via ref + rAF */
const PlayerScrubber = memo(function PlayerScrubber({
  trackId,
  duration,
  isPlaying,
  onSeek,
}: {
  trackId: string;
  duration: number;
  isPlaying: boolean;
  onSeek: (sec: number) => void;
}) {
  const safeDuration = Math.max(1, duration);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const isDraggingRef = useRef(false);
  const lastFormattedSecRef = useRef<number>(-1);

  const applyTimeToDom = (t: number, dur: number) => {
    const safeDur = Math.max(1, dur);
    const clamped = Math.min(safeDur, Math.max(0, t));
    const ratio = clamped / safeDur;
    if (fillRef.current) {
      fillRef.current.style.transform = `scale3d(${ratio}, 1, 1)`;
    }
    if (inputRef.current && !isDraggingRef.current) {
      inputRef.current.value = String(clamped);
    }
    const wholeSec = Math.floor(clamped);
    if (elapsedRef.current && lastFormattedSecRef.current !== wholeSec) {
      lastFormattedSecRef.current = wholeSec;
      elapsedRef.current.textContent = formatDuration(wholeSec);
    }
  };

  useEffect(() => {
    lastFormattedSecRef.current = -1;
    let rafId = 0;

    const syncNow = () => {
      if (isDraggingRef.current) return;
      const t = soundEngine.getCurrentTime();
      const dur = Math.max(1, soundEngine.getDuration() || safeDuration);
      applyTimeToDom(t, dur);
    };

    syncNow();
    const unsubTime = soundEngine.subscribe('timeupdate', syncNow);

    if (isPlaying) {
      const tick = () => {
        syncNow();
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      unsubTime();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trackId, safeDuration, isPlaying]);

  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="relative h-5 flex items-center">
        {/* Visual Track + GPU-composited scale3d Fill */}
        <div
          className="absolute inset-x-0 h-[6.5px] rounded-full overflow-hidden pointer-events-none"
          style={{ backgroundColor: 'var(--scrubber-track)' }}
        >
          <div
            ref={fillRef}
            className="w-full h-full origin-left rounded-full will-change-transform"
            style={{
              backgroundColor: 'var(--scrubber-fill)',
              transform: 'scale3d(0, 1, 1)',
            }}
          />
        </div>
        <input
          ref={inputRef}
          type="range"
          min={0}
          max={safeDuration}
          step={0.5}
          defaultValue={0}
          onPointerDown={() => {
            isDraggingRef.current = true;
          }}
          onPointerUp={() => {
            isDraggingRef.current = false;
          }}
          onPointerCancel={() => {
            isDraggingRef.current = false;
          }}
          onChange={(e) => {
            const val = Number(e.target.value);
            applyTimeToDom(val, safeDuration);
            onSeek(val);
          }}
          aria-label="Progresso da música"
          className="sounder-scrubber relative z-10 w-full"
          style={{
            background: 'transparent',
            height: '6.5px',
          }}
        />
      </div>
      <div className="flex items-center justify-between font-mono text-[11px] text-white/55 tabular-nums">
        <span ref={elapsedRef}>0:00</span>
        <span>{formatDuration(safeDuration)}</span>
      </div>
    </div>
  );
});

/** Isolated 1Hz remaining time readout — only mounted when the "Restam" slide is active */
const RemainingSlideText = memo(function RemainingSlideText({
  duration,
  plays,
}: {
  duration: number;
  plays: number;
}) {
  const [remSec, setRemSec] = useState(() => {
    const dur = Math.max(1, soundEngine.getDuration() || duration);
    return Math.max(0, Math.floor(dur - soundEngine.getCurrentTime()));
  });

  useEffect(() => {
    const update = () => {
      const dur = Math.max(1, soundEngine.getDuration() || duration);
      const next = Math.max(0, Math.floor(dur - soundEngine.getCurrentTime()));
      setRemSec((prev) => (prev === next ? prev : next));
    };
    update();
    return soundEngine.subscribe('timeupdate', update);
  }, [duration]);

  return (
    <>
      {formatDuration(remSec)} · {plays} {plays === 1 ? 'play total' : 'plays totais'}
    </>
  );
});

/** Isolated 1Hz timestamp inside the open Diary sheet */
const DiaryLiveTimestamp = memo(function DiaryLiveTimestamp() {
  const [sec, setSec] = useState(() => Math.floor(soundEngine.getCurrentTime()));

  useEffect(() => {
    const update = () => {
      const next = Math.floor(soundEngine.getCurrentTime());
      setSec((prev) => (prev === next ? prev : next));
    };
    update();
    return soundEngine.subscribe('timeupdate', update);
  }, []);

  return <>{formatDuration(sec)} - Agora</>;
});

export function PlayerScreen({
  track,
  queue,
  events,
  isPlaying,
  duration,
  shuffle,
  eqEnabled,
  activeIslandMode,
  onToggleIslandMode,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  onSaveDiary,
  onNavigate,
}: PlayerScreenProps) {
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [diarySavedEntry, setDiarySavedEntry] = useState<Omit<DiaryEntry, 'id'> | null>(null);
  const [selectedMood, setSelectedMood] = useState<DiaryMood>('Nostálgico');
  const [noteText, setNoteText] = useState('');
  const [privateOnly, setPrivateOnly] = useState(true);
  const [infoModeIdx, setInfoModeIdx] = useState(0);

  // Swipe-down to Músicas page gesture state
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragOffsetYRef = useRef(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);

  // Long-press on album artwork to open track options
  const albumLongPressTimerRef = useRef<number | null>(null);
  const albumPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [isPressingCover, setIsPressingCover] = useState(false);

  const safeDuration = Math.max(1, duration || track.durationSec);

  const currentIdx = useMemo(
    () => Math.max(0, queue.findIndex((t) => t.id === track.id)),
    [queue, track.id]
  );
  const nextTrack = queue.length > 1 ? queue[(currentIdx + 1) % queue.length] : null;

  // Build interactive cycling info pill slides (NEVER depends on currentTime / remainingSec!)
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

    let rankInLibrary = 1;
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].plays > track.plays) rankInLibrary += 1;
    }

    const slides: Array<{ label?: string; text?: string; isRemaining?: boolean }> = [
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
        text: `mais ouvida · ${track.genre}${track.releaseYear >= 1900 ? ` · ${track.releaseYear}` : ''}`,
      },
      {
        label: 'Restam',
        isRemaining: true,
      },
    ];
    return slides;
  }, [queue, track, events, currentIdx, nextTrack]);

  const activeInfoSlide = infoSlides[infoModeIdx % infoSlides.length];

  useBackHandler(diaryOpen, () => setDiaryOpen(false));

  const openDiary = () => {
    setDiarySavedEntry(null);
    setNoteText('');
    setSelectedMood('Nostálgico');
    setDiaryOpen(true);
  };

  const handleSaveDiary = () => {
    const liveTime = soundEngine.getCurrentTime();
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
    onSaveDiary(newEntry);
    setDiarySavedEntry(newEntry);
  };

  // Swipe-down gesture handlers (works reliably on Android touch & mouse)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (diaryOpen || activeIslandMode !== null) return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, [data-no-swipe="true"]')) return;
    dragStartYRef.current = e.clientY;
    dragStartXRef.current = e.clientX;
    dragOffsetYRef.current = 0;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || dragStartXRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    const dx = Math.abs(e.clientX - dragStartXRef.current);
    if (dy > 10 && dy > dx * 1.1) {
      const nextOffset = Math.min(160, dy * 0.7);
      dragOffsetYRef.current = nextOffset;
      setDragOffsetY(nextOffset);
    } else if (dy <= 0 && dragOffsetYRef.current !== 0) {
      dragOffsetYRef.current = 0;
      setDragOffsetY(0);
    }
  };

  const handlePointerEnd = () => {
    if (dragStartYRef.current === null) return;
    const shouldDismiss = dragOffsetYRef.current >= 52;
    dragStartYRef.current = null;
    dragStartXRef.current = null;
    dragOffsetYRef.current = 0;
    setDragOffsetY(0);
    if (shouldDismiss) {
      onNavigate({ type: 'library', initialTab: 'Músicas' });
    }
  };

  return (
    <motion.div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      animate={{
        y: dragOffsetY,
        opacity: dragOffsetY > 0 ? Math.max(0.68, 1 - dragOffsetY / 360) : 1,
      }}
      transition={{
        type: 'spring',
        stiffness: 420,
        damping: 36,
      }}
      style={{ touchAction: diaryOpen || activeIslandMode !== null ? 'auto' : 'none' }}
      className="relative min-h-full bg-[#08080C] px-5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between overflow-hidden select-none"
    >
      {/* Smooth Ambient Backdrop optimized for mobile GPU */}
      <div
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ contain: 'strict' }}
        aria-hidden="true"
      >
        {track.coverUrl ? (
          <img
            key={track.coverUrl}
            src={track.coverUrl}
            alt=""
            decoding="async"
            className="absolute -top-12 inset-x-0 w-full h-[60%] object-cover scale-120 blur-[22px] opacity-[0.34] transform-gpu"
          />
        ) : (
          <div
            className="absolute -top-12 inset-x-0 h-[56%] opacity-[0.32]"
            style={{
              background: `radial-gradient(ellipse at 50% 22%, ${track.accentColor}, transparent 72%)`,
            }}
          />
        )}
        {/* Smooth vertical scrim: diffused top atmosphere -> guaranteed clean bottom */}
        <div
          className="player-ambient-scrim absolute inset-0"
          style={{
            background: 'var(--player-scrim)',
          }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col justify-evenly flex-1 gap-1">
        {/* Subtle Android Swipe-Down Handle */}
        <div className="flex justify-center pt-0.5 pb-0.5">
          <div className="w-10 h-1 rounded-full bg-white/25" />
        </div>

        {/* Top Action Row with Up-Next Countdown inside "Tocando agora" pill */}
        <header className="flex items-center justify-between gap-2">
          <PlayerUpNextPill
            duration={safeDuration}
            nextTrack={nextTrack}
            onOpenLibrary={() => onNavigate({ type: 'library', initialTab: 'Músicas' })}
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onNavigate({ type: 'equalizer' })}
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
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onNavigate({ type: 'lyrics', trackId: track.id })}
              className="w-9 h-9 rounded-full bg-black/40 border border-white/[0.08] flex items-center justify-center text-white/85 hover:text-white hover:bg-black/55 transition-colors"
              aria-label="Abrir letra da música"
              title="Letra sincronizada"
            >
              <AlignLeft className="w-4 h-4" />
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onToggleIslandMode('track-info')}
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

        {/* Album Artwork Slot — Full width, Swipe left/right to change track, Long press (~0.4s) for options */}
        <div className="my-2 w-full aspect-square relative">
          <div
            role="button"
            tabIndex={0}
            onTouchStart={(e) => {
              const touch = e.touches[0];
              if (!touch) return;
              albumPressOriginRef.current = { x: touch.clientX, y: touch.clientY };
              setIsPressingCover(true);
              if (albumLongPressTimerRef.current !== null) {
                window.clearTimeout(albumLongPressTimerRef.current);
              }
              albumLongPressTimerRef.current = window.setTimeout(() => {
                albumLongPressTimerRef.current = null;
                setIsPressingCover(false);
                if (typeof navigator !== 'undefined' && navigator.vibrate) {
                  navigator.vibrate(22);
                }
                onToggleIslandMode('track-info');
              }, 400);
            }}
            onTouchMove={(e) => {
              const touch = e.touches[0];
              if (!touch || !albumPressOriginRef.current) return;
              const dx = touch.clientX - albumPressOriginRef.current.x;
              const dy = touch.clientY - albumPressOriginRef.current.y;
              if (Math.abs(dx) > 20 || Math.abs(dy) > 20) {
                if (albumLongPressTimerRef.current !== null) {
                  window.clearTimeout(albumLongPressTimerRef.current);
                  albumLongPressTimerRef.current = null;
                }
                setIsPressingCover(false);
              }
            }}
            onTouchEnd={(e) => {
              if (albumLongPressTimerRef.current !== null) {
                window.clearTimeout(albumLongPressTimerRef.current);
                albumLongPressTimerRef.current = null;
              }
              const touch = e.changedTouches[0];
              if (touch && albumPressOriginRef.current) {
                const dx = touch.clientX - albumPressOriginRef.current.x;
                const dy = Math.abs(touch.clientY - albumPressOriginRef.current.y);
                if (Math.abs(dx) > 52 && Math.abs(dx) > dy * 1.2) {
                  if (dx < 0) onNext();
                  else onPrev();
                }
              }
              albumPressOriginRef.current = null;
              setIsPressingCover(false);
            }}
            onMouseDown={(e) => {
              albumPressOriginRef.current = { x: e.clientX, y: e.clientY };
              setIsPressingCover(true);
              if (albumLongPressTimerRef.current !== null) {
                window.clearTimeout(albumLongPressTimerRef.current);
              }
              albumLongPressTimerRef.current = window.setTimeout(() => {
                albumLongPressTimerRef.current = null;
                setIsPressingCover(false);
                onToggleIslandMode('track-info');
              }, 400);
            }}
            onMouseMove={(e) => {
              if (!albumPressOriginRef.current || albumLongPressTimerRef.current === null) return;
              const dx = Math.abs(e.clientX - albumPressOriginRef.current.x);
              const dy = Math.abs(e.clientY - albumPressOriginRef.current.y);
              if (dx > 20 || dy > 20) {
                window.clearTimeout(albumLongPressTimerRef.current);
                albumLongPressTimerRef.current = null;
                setIsPressingCover(false);
              }
            }}
            onMouseUp={(e) => {
              if (albumLongPressTimerRef.current !== null) {
                window.clearTimeout(albumLongPressTimerRef.current);
                albumLongPressTimerRef.current = null;
              }
              if (albumPressOriginRef.current) {
                const dx = e.clientX - albumPressOriginRef.current.x;
                const dy = Math.abs(e.clientY - albumPressOriginRef.current.y);
                if (Math.abs(dx) > 52 && Math.abs(dx) > dy * 1.2) {
                  if (dx < 0) onNext();
                  else onPrev();
                }
              }
              albumPressOriginRef.current = null;
              setIsPressingCover(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onToggleIslandMode('track-info');
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              transform: isPressingCover
                ? 'scale(0.97)'
                : isPlaying
                  ? 'scale(1)'
                  : 'scale(0.96)',
              transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="w-full h-full block text-left focus:outline-none select-none rounded-[24px]"
            aria-label="Deslize na capa para trocar de música ou segure para abrir opções"
          >
            <div className="w-full h-full rounded-[24px] overflow-hidden shadow-2xl shadow-black/60">
              <CoverArt
                src={track.coverUrl}
                alt={track.title}
                accentColor={track.accentColor}
                sizeClass="w-full h-full"
                roundedClass="rounded-[24px]"
              />
            </div>
          </div>
        </div>

        {/* Track Title (clickable -> Song page) + Sleep Timer Moon */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'track-stats', trackId: track.id })}
              className="text-[20px] font-semibold tracking-tight text-white hover:text-[#A599FF] transition-colors truncate block max-w-full text-left"
              title="Abrir página da música"
            >
              {track.title}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'artist-detail', artistId: track.artistId })}
              className="text-[11.5px] tracking-wide uppercase text-white/60 hover:text-white transition-colors truncate block max-w-full text-left mt-0.5"
            >
              {track.artist} · {track.album}
            </button>
          </div>

          <PlayerSleepTimerButton
            isActivePanel={activeIslandMode === 'timer'}
            onToggle={() => onToggleIslandMode('timer')}
          />
        </div>

        {/* Bolder Scrubber & Monospace Timestamps (isolated ref + rAF + scale3d) */}
        <PlayerScrubber
          trackId={track.id}
          duration={safeDuration}
          isPlaying={isPlaying}
          onSeek={onSeek}
        />

        {/* Compact Interactive Tappable Info Pill with Bold Prefix */}
        <div className="flex justify-center mt-0.5">
          <button
            type="button"
            onClick={() => setInfoModeIdx((prev) => (prev + 1) % infoSlides.length)}
            className="max-w-full px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.06] active:scale-[0.98] transition-[background-color,transform]"
            title="Toque para alternar informações da faixa"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={infoModeIdx}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.15 }}
                className="block font-mono text-[10.5px] text-white/70 tabular-nums truncate max-w-[270px]"
              >
                {activeInfoSlide.label && (
                  <strong className="font-bold text-white/95 mr-1">
                    {activeInfoSlide.label}
                  </strong>
                )}
                <span>
                  {activeInfoSlide.isRemaining ? (
                    <RemainingSlideText duration={safeDuration} plays={track.plays} />
                  ) : (
                    activeInfoSlide.text
                  )}
                </span>
              </motion.span>
            </AnimatePresence>
          </button>
        </div>

        {/* Subtle, Compact Diário Musical CTA */}
        <div className="mt-1 flex justify-center">
          <button
            type="button"
            onClick={openDiary}
            className="w-fit max-w-[240px] rounded-full border border-white/[0.09] hover:border-[#7C6CF6]/35 bg-white/[0.03] hover:bg-white/[0.07] px-3 py-1 flex items-center gap-1.5 text-left transition-[background-color,border-color,opacity,transform] active:scale-[0.98] opacity-85 hover:opacity-100"
          >
            <Pencil className="w-3 h-3 text-[#9B8EFF]/80 shrink-0" />
            <span className="text-[11px] font-medium text-white/75 shrink-0">
              Diário Musical
            </span>
            <span className="text-[11px] text-white/30 shrink-0">·</span>
            <span className="text-[10.5px] text-white/45 truncate">
              O que te faz sentir?
            </span>
          </button>
        </div>

        {/* Primary Transport Row with tactile spring micro-interactions */}
        <div className="mt-1 flex items-center justify-between px-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.85 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            onClick={() => onToggleIslandMode('queue')}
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
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            onClick={onPrev}
            className="p-2 text-[#36384E] hover:text-white transition-colors"
            aria-label="Faixa anterior"
          >
            <Rewind className="w-8 h-8" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.07 }}
            whileTap={{ scale: 0.84 }}
            transition={{ type: 'spring', stiffness: 460, damping: 22 }}
            onClick={onTogglePlay}
            className="w-14 h-14 flex items-center justify-center text-white"
            aria-label={isPlaying ? 'Pausar' : 'Tocar'}
          >
            <motion.span
              key={isPlaying ? 'pause' : 'play'}
              initial={{ scale: 0.72, opacity: 0.45 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              className="inline-flex items-center justify-center"
            >
              {isPlaying ? (
                <Pause className="w-11 h-11" fill="currentColor" />
              ) : (
                <Play className="w-11 h-11 ml-1" fill="currentColor" />
              )}
            </motion.span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.84, x: 3 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            onClick={onNext}
            className="p-2 text-[#36384E] hover:text-white transition-colors"
            aria-label="Próxima faixa"
          >
            <FastForward className="w-8 h-8" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.85, rotate: 12 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            onClick={onToggleShuffle}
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

      {/* DIÁRIO MUSICAL BOTTOM SHEET (Matching Player-1 & Player-2 screenshots) */}
      <AnimatePresence>
        {diaryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 bg-black/72 flex flex-col justify-end"
            onClick={() => setDiaryOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 290 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#0C0C13] border-t border-white/[0.08] rounded-t-[28px] px-5 pt-6 pb-24 space-y-5 max-h-[82%] overflow-y-auto"
            >
              {/* Header */}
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
                    onClick={() => setDiaryOpen(false)}
                    className="text-sm font-medium text-[#7C6CF6] hover:text-white transition-colors"
                  >
                    Fechar
                  </button>
                )}
              </div>

              {!diarySavedEntry ? (
                <>
                  {/* Track Snippet Card */}
                  <div className="bg-[#14141E] border border-white/[0.05] rounded-2xl p-3.5 flex items-center gap-3.5">
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      className="w-10 h-10 rounded-full bg-[#0A0A10] flex items-center justify-center text-[#7C6CF6] shrink-0"
                      aria-label={isPlaying ? 'Pausar trecho' : 'Ouvir trecho'}
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4" fill="currentColor" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white uppercase truncate">
                        {track.title}
                      </p>
                      <p className="font-mono text-xs text-[#7E7F96] tabular-nums">
                        <DiaryLiveTimestamp />
                      </p>
                    </div>
                  </div>

                  {/* Mood Chips */}
                  <div className="space-y-2.5">
                    <p className="text-sm text-[#8E8FA6]">Como te sentes?</p>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                      {MOOD_OPTIONS.map((mood) => {
                        const active = selectedMood === mood;
                        return (
                          <button
                            key={mood}
                            type="button"
                            onClick={() => setSelectedMood(mood)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

                  {/* Note Textarea */}
                  <div className="space-y-2">
                    <label htmlFor="diary-note-input" className="text-sm text-[#8E8FA6] block">
                      Nota
                    </label>
                    <textarea
                      id="diary-note-input"
                      rows={5}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Escreve o que esta música te lembra ou faz sentir..."
                      className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none resize-none leading-relaxed"
                    />
                  </div>

                  {/* Private Checkbox */}
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={privateOnly}
                      onClick={() => setPrivateOnly((p) => !p)}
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
                /* Saved Confirmation State matching Player_-_Here_comes_the_sun-2_9ee04be5.png */
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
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
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Isolated synced lyrics list: only re-renders when active line index changes; drives active bar via ref + scale3d */
const SyncedLyricsList = memo(function SyncedLyricsList({
  lines,
  durationSec,
  onSeek,
}: {
  lines: LyricLine[];
  durationSec: number;
  onSeek: (sec: number) => void;
}) {
  const computeActiveIndex = (t: number): number => {
    if (lines.length === 0) return 0;
    if (t < 1) return Math.min(2, lines.length - 1);
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (t >= lines[i].timeSec) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  };

  const [displayActiveIdx, setDisplayActiveIdx] = useState(() =>
    computeActiveIndex(soundEngine.getCurrentTime())
  );
  const activeBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const updateProgress = () => {
      const t = soundEngine.getCurrentTime();
      const nextIdx = computeActiveIndex(t);
      setDisplayActiveIdx((prev) => (prev === nextIdx ? prev : nextIdx));

      const barEl = activeBarRef.current;
      if (barEl && lines.length > 0 && nextIdx < lines.length - 1) {
        const line = lines[nextIdx];
        const nextTime = lines[nextIdx + 1]?.timeSec ?? durationSec;
        const segLen = Math.max(1, nextTime - line.timeSec);
        const ratio =
          t < 1 ? 0.35 : Math.min(1, Math.max(0.08, (t - line.timeSec) / segLen));
        barEl.style.transform = `scale3d(${ratio}, 1, 1)`;
      }
    };

    const startLoop = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (!soundEngine.isPlaying()) return;
      const tick = () => {
        updateProgress();
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    };

    updateProgress();
    startLoop();

    const unsubTime = soundEngine.subscribe('timeupdate', updateProgress);
    const unsubPlay = soundEngine.subscribe('playstate', () => {
      updateProgress();
      if (soundEngine.isPlaying()) {
        startLoop();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    });

    return () => {
      unsubTime();
      unsubPlay();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [lines, durationSec]);

  return (
    <div className="space-y-6 pt-3">
      {lines.map((line, idx) => {
        const isActive = idx === displayActiveIdx;

        return (
          <div key={`${line.timeSec}-${idx}`} className="space-y-5">
            <button
              type="button"
              onClick={() => onSeek(line.timeSec)}
              className={`block w-full text-left text-[26px] leading-[1.28] tracking-tight transition-colors duration-200 ${
                isActive
                  ? 'text-white font-semibold'
                  : 'text-[#67687D] font-normal hover:text-[#9A9BB2]'
              }`}
            >
              {line.text}
            </button>

            {idx < lines.length - 1 && (
              <div className="w-28 h-[3px] mx-auto rounded-full bg-white/[0.12] overflow-hidden">
                <div
                  ref={isActive ? activeBarRef : undefined}
                  className={`w-full h-full origin-left rounded-full will-change-transform ${
                    isActive ? 'bg-white' : 'bg-white/20'
                  }`}
                  style={{ transform: isActive ? 'scale3d(0.08, 1, 1)' : 'scale3d(0, 1, 1)' }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

interface LyricsScreenProps {
  track: Track;
  onBack: () => void;
  onSeek: (sec: number) => void;
  onNavigate: (screen: AppScreen) => void;
  onSaveLyrics: (trackId: string, rawText: string) => void;
}

export function LyricsScreen({
  track,
  onBack,
  onSeek,
  onNavigate,
  onSaveLyrics,
}: LyricsScreenProps) {
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(track.lyrics.map((l) => l.text).join('\n'));
  const lines = track.lyrics;

  const handleSave = () => {
    onSaveLyrics(track.id, draftText);
    setEditing(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="px-5 pt-5 pb-40 space-y-6"
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white shrink-0"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-white truncate">{track.title}</h1>
            <p className="text-xs text-[#7E7F96] truncate">
              {track.artist} - {track.album}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setDraftText(track.lyrics.map((l) => l.text).join('\n'));
              setEditing((e) => !e);
            }}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Editar letra"
            title="Adicionar ou editar letra"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'track-stats', trackId: track.id })}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Estatísticas da faixa"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {editing ? (
        <div className="space-y-4">
          <p className="text-xs text-[#8E8FA6]">
            Cole a letra abaixo (uma estrofe ou verso por linha) para sincronizar com a duração desta música.
          </p>
          <textarea
            rows={10}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Cole ou digite a letra da música aqui..."
            className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none leading-relaxed"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 py-2 rounded-full bg-[#171722] text-xs text-[#9A9BB2] hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
            >
              Salvar letra
            </button>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="bg-[#13131C] border border-white/[0.05] rounded-3xl p-7 text-center space-y-4 mt-8">
          <p className="text-base font-semibold text-white">Sem letra cadastrada</p>
          <p className="text-xs text-[#8E8FA6] leading-relaxed">
            Esta faixa local ainda não possui letra sincronizada. Você pode colar a letra para acompanhar durante a reprodução.
          </p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="px-5 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
          >
            Adicionar letra
          </button>
        </div>
      ) : (
        <SyncedLyricsList lines={lines} durationSec={track.durationSec} onSeek={onSeek} />
      )}
    </motion.div>
  );
}
