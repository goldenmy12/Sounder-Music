import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlignLeft,
  BarChart2,
  Check,
  ChevronLeft,
  CloudDownload,
  FastForward,
  Gauge,
  ListMusic,
  Loader2,
  Moon,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Rewind,
  RotateCcw,
  Search,
  Shuffle,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  formatLinesToLrc,
  getCachedLyrics,
  getLyricsSyncSettings,
  saveLyricsSyncSettings,
  searchOnlineLyricsCandidates,
  type CachedLyricsRecord,
  type LyricsCandidate,
  type LyricsSyncSettings,
} from '../audio/lyricsStore';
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
  isFetchingLyrics?: boolean;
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
  isFetchingLyrics = false,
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
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                track.lyrics.length > 0
                  ? 'bg-[#7C6CF6]/28 border-[#9B8EFF]/55 text-white shadow-[0_0_12px_rgba(124,108,246,0.28)]'
                  : 'bg-black/40 border-white/[0.08] text-white/65 hover:text-white hover:bg-black/55'
              }`}
              aria-label={
                track.lyrics.length > 0 ? 'Abrir letra disponível' : 'Abrir letra da música'
              }
              title={
                track.lyrics.length > 0
                  ? 'Letra disponível'
                  : isFetchingLyrics
                    ? 'Buscando letra...'
                    : 'Buscar ou adicionar letra'
              }
            >
              <AlignLeft className="w-4 h-4" />
              {track.lyrics.length > 0 ? (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#B7ADFF] shadow-[0_0_6px_rgba(183,173,255,0.95)]"
                  aria-hidden="true"
                />
              ) : isFetchingLyrics ? (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-white/55 animate-pulse"
                  aria-hidden="true"
                />
              ) : null}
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

/**
 * Isolated synced lyrics list:
 * - Only re-renders when active line index changes; drives active progress bar via ref + scale3d.
 * - Active line is Bold + largest; past and upcoming lines progressively shrink & fade out (100% GPU transform/opacity).
 * - Supports custom lyrics speed & offset calibration so unsynced tracks can be aligned in real time.
 */
const SyncedLyricsList = memo(function SyncedLyricsList({
  lines,
  durationSec,
  speed,
  offsetSec,
  onSeek,
}: {
  lines: LyricLine[];
  durationSec: number;
  speed: number;
  offsetSec: number;
  onSeek: (sec: number) => void;
}) {
  const computeActiveIndex = useCallback(
    (audioTime: number): number => {
      if (lines.length === 0) return 0;
      const effectiveTime = audioTime * speed + offsetSec;
      if (effectiveTime < lines[0].timeSec) return 0;
      let idx = 0;
      for (let i = 0; i < lines.length; i++) {
        if (effectiveTime >= lines[i].timeSec) {
          idx = i;
        } else {
          break;
        }
      }
      return idx;
    },
    [lines, speed, offsetSec]
  );

  const [displayActiveIdx, setDisplayActiveIdx] = useState(() =>
    computeActiveIndex(soundEngine.getCurrentTime())
  );
  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const activeBarRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const manualScrollUntilRef = useRef<number>(0);

  useEffect(() => {
    let rafId = 0;

    const updateProgress = () => {
      const t = soundEngine.getCurrentTime();
      const effectiveTime = t * speed + offsetSec;
      const nextIdx = computeActiveIndex(t);
      setDisplayActiveIdx((prev) => (prev === nextIdx ? prev : nextIdx));

      const barEl = activeBarRef.current;
      if (barEl && lines.length > 0 && nextIdx < lines.length - 1) {
        const line = lines[nextIdx];
        const nextTime = lines[nextIdx + 1]?.timeSec ?? durationSec;
        const segLen = Math.max(0.6, nextTime - line.timeSec);
        const ratio = Math.min(1, Math.max(0.04, (effectiveTime - line.timeSec) / segLen));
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
  }, [lines, durationSec, speed, offsetSec, computeActiveIndex]);

  // Pause auto-scroll briefly when the user scrolls manually
  useEffect(() => {
    const onUserScrollIntent = () => {
      manualScrollUntilRef.current = Date.now() + 4000;
      setUserScrolledAway(true);
    };
    window.addEventListener('wheel', onUserScrollIntent, { passive: true });
    window.addEventListener('touchmove', onUserScrollIntent, { passive: true });
    return () => {
      window.removeEventListener('wheel', onUserScrollIntent);
      window.removeEventListener('touchmove', onUserScrollIntent);
    };
  }, []);

  // Auto-center active line when active index changes (unless user is manually browsing)
  useEffect(() => {
    if (Date.now() < manualScrollUntilRef.current) return;
    const el = lineRefs.current[displayActiveIdx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setUserScrolledAway(false);
    }
  }, [displayActiveIdx]);

  const scrollToActiveLine = () => {
    manualScrollUntilRef.current = 0;
    setUserScrolledAway(false);
    const el = lineRefs.current[displayActiveIdx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="relative">
      <div
        className="space-y-4 pt-10 pb-28"
        style={{
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, black 7%, black 88%, transparent 100%)',
          maskImage:
            'linear-gradient(to bottom, transparent 0%, black 7%, black 88%, transparent 100%)',
        }}
      >
        {lines.map((line, idx) => {
          const dist = Math.abs(idx - displayActiveIdx);
          const isActive = dist === 0;
          const isPast = idx < displayActiveIdx;

          // Gradual GPU-composited scale: smallest at far top/bottom -> largest at currently sung line
          let scale = 0.6;
          let opacity = 0.1;
          let weightClass = 'font-normal';

          if (isActive) {
            scale = 1;
            opacity = 1;
            weightClass = 'font-extrabold';
          } else if (dist === 1) {
            scale = 0.85;
            opacity = isPast ? 0.36 : 0.58;
            weightClass = 'font-semibold';
          } else if (dist === 2) {
            scale = 0.75;
            opacity = isPast ? 0.22 : 0.38;
            weightClass = 'font-medium';
          } else if (dist === 3) {
            scale = 0.67;
            opacity = isPast ? 0.14 : 0.24;
            weightClass = 'font-normal';
          } else {
            scale = 0.61;
            opacity = Math.max(0.08, (isPast ? 0.11 : 0.17) - (dist - 4) * 0.015);
            weightClass = 'font-normal';
          }

          return (
            <div
              key={`${line.timeSec}-${idx}`}
              ref={(el) => {
                lineRefs.current[idx] = el;
              }}
              className="space-y-3 py-1"
            >
              <button
                type="button"
                onClick={() => {
                  manualScrollUntilRef.current = 0;
                  setUserScrolledAway(false);
                  const targetAudioSec = Math.max(0, (line.timeSec - offsetSec) / speed);
                  onSeek(targetAudioSec);
                }}
                style={{
                  transform: `scale3d(${scale}, ${scale}, 1)`,
                  opacity,
                  textShadow: isActive ? '0 0 24px rgba(165, 153, 255, 0.30)' : 'none',
                }}
                className={`block w-full origin-left text-left text-[28px] sm:text-[30px] leading-[1.24] tracking-tight will-change-transform transition-[transform,opacity,color] duration-300 ease-out ${weightClass} ${
                  isActive ? 'text-white' : 'text-[#D7D8EA] hover:text-white'
                }`}
              >
                {line.text}
              </button>

              {isActive && idx < lines.length - 1 && (
                <div className="w-28 h-[3px] rounded-full bg-white/[0.14] overflow-hidden">
                  <div
                    ref={activeBarRef}
                    className="w-full h-full origin-left rounded-full bg-gradient-to-r from-[#A599FF] to-white will-change-transform"
                    style={{ transform: 'scale3d(0.06, 1, 1)' }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Floating button to re-center active lyric if user scrolled manually */}
      <AnimatePresence>
        {userScrolledAway && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={scrollToActiveLine}
            className="fixed right-5 bottom-28 z-30 px-3.5 py-2 rounded-full bg-[#1C1A33]/95 border border-[#7C6CF6]/50 text-[11px] font-semibold text-white shadow-lg shadow-black/50"
          >
            Voltar à linha atual
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
});

interface LyricsScreenProps {
  track: Track;
  isFetchingLyrics?: boolean;
  onBack: () => void;
  onSeek: (sec: number) => void;
  onNavigate: (screen: AppScreen) => void;
  onSaveLyrics: (
    trackId: string,
    rawText: string,
    source?: CachedLyricsRecord['source']
  ) => void;
  onAutoFetchLyrics: (track: Track, forceRefresh?: boolean) => Promise<boolean>;
}

const SPEED_PRESETS = [0.9, 0.95, 1.0, 1.05, 1.1];

export function LyricsScreen({
  track,
  isFetchingLyrics = false,
  onBack,
  onSeek,
  onNavigate,
  onSaveLyrics,
  onAutoFetchLyrics,
}: LyricsScreenProps) {
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [cachedRecord, setCachedRecord] = useState<CachedLyricsRecord | null>(null);
  const [syncSettings, setSyncSettings] = useState<LyricsSyncSettings>(() =>
    getLyricsSyncSettings(track.artist, track.title)
  );
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [onlineModalOpen, setOnlineModalOpen] = useState(false);
  const [searchArtist, setSearchArtist] = useState(track.artist);
  const [searchTitle, setSearchTitle] = useState(track.title);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [quickFetching, setQuickFetching] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const syncPanelRef = useRef<HTMLDivElement | null>(null);
  const syncToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const lrcFileInputRef = useRef<HTMLInputElement | null>(null);

  const lines = track.lyrics;
  const hasCustomSync = syncSettings.speed !== 1 || syncSettings.offsetSec !== 0;

  // Load saved per-track speed/offset & cached offline metadata when track changes
  useEffect(() => {
    setSyncSettings(getLyricsSyncSettings(track.artist, track.title));
    setSearchArtist(track.artist);
    setSearchTitle(track.title);
    setStatusFeedback(null);
    let cancelled = false;
    void getCachedLyrics(track.artist, track.title).then((rec) => {
      if (!cancelled) setCachedRecord(rec);
    });
    return () => {
      cancelled = true;
    };
  }, [track.id, track.artist, track.title, track.lyrics.length]);

  // Close floating sync panel when tapping outside it
  useEffect(() => {
    if (!syncPanelOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (syncPanelRef.current?.contains(target)) return;
      if (syncToggleBtnRef.current?.contains(target)) return;
      setSyncPanelOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [syncPanelOpen]);

  useBackHandler(onlineModalOpen, () => setOnlineModalOpen(false));
  useBackHandler(syncPanelOpen && !onlineModalOpen, () => setSyncPanelOpen(false));
  useBackHandler(editing && !onlineModalOpen && !syncPanelOpen, () => setEditing(false));

  const updateSyncSettings = (patch: Partial<LyricsSyncSettings>) => {
    setSyncSettings((prev) => {
      const next: LyricsSyncSettings = {
        speed: Math.max(
          0.7,
          Math.min(1.3, Math.round((patch.speed ?? prev.speed) * 100) / 100)
        ),
        offsetSec: Math.max(
          -15,
          Math.min(15, Math.round((patch.offsetSec ?? prev.offsetSec) * 10) / 10)
        ),
      };
      saveLyricsSyncSettings(track.artist, track.title, next);
      return next;
    });
  };

  const resetSyncSettings = () => {
    const def: LyricsSyncSettings = { speed: 1, offsetSec: 0 };
    setSyncSettings(def);
    saveLyricsSyncSettings(track.artist, track.title, def);
  };

  const openEditor = () => {
    const initialRaw =
      cachedRecord?.rawLrc?.trim() ||
      (track.lyrics.length > 0 ? formatLinesToLrc(track.lyrics) : '');
    setDraftText(initialRaw);
    setSyncPanelOpen(false);
    setEditing((e) => !e);
  };

  const handleSaveManual = () => {
    onSaveLyrics(track.id, draftText, 'manual');
    setEditing(false);
    setStatusFeedback('Letra salva para uso offline');
  };

  const runOnlineSearch = async (artistQuery: string, titleQuery: string) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSearchError('Você está offline. Conecte-se à internet para buscar novas letras.');
      setCandidates([]);
      return;
    }
    setSearchingOnline(true);
    setSearchError(null);
    try {
      const found = await searchOnlineLyricsCandidates(
        artistQuery,
        titleQuery,
        track.durationSec
      );
      setCandidates(found);
      if (found.length === 0) {
        setSearchError(
          'Nenhuma letra encontrada. Tente simplificar o nome da música ou do artista.'
        );
      }
    } catch {
      setSearchError('Não foi possível consultar a API de letras agora.');
    } finally {
      setSearchingOnline(false);
    }
  };

  const openOnlineSearchModal = () => {
    setSyncPanelOpen(false);
    setOnlineModalOpen(true);
    void runOnlineSearch(searchArtist, searchTitle);
  };

  const handleApplyCandidate = (candidate: LyricsCandidate) => {
    onSaveLyrics(track.id, candidate.rawLrc, candidate.source);
    setOnlineModalOpen(false);
    setEditing(false);
    setStatusFeedback(
      candidate.synced
        ? 'Letra sincronizada (.lrc) salva offline'
        : 'Letra salva para uso offline'
    );
  };

  const handleQuickAutoFetch = async () => {
    setQuickFetching(true);
    setStatusFeedback(null);
    try {
      const ok = await onAutoFetchLyrics(track, true);
      if (ok) {
        setStatusFeedback('Letra baixada e salva para uso offline');
      } else {
        openOnlineSearchModal();
      }
    } finally {
      setQuickFetching(false);
    }
  };

  const handleImportLrcFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.trim()) return;
      onSaveLyrics(track.id, text, 'local');
      setOnlineModalOpen(false);
      setEditing(false);
      setStatusFeedback(`Arquivo "${file.name}" salvo offline`);
    } catch {
      setSearchError('Não foi possível ler o arquivo .lrc selecionado.');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-40 space-y-4"
    >
      {/* Hidden .lrc file input */}
      <input
        ref={lrcFileInputRef}
        type="file"
        accept=".lrc,.txt,text/plain"
        onChange={handleImportLrcFile}
        className="hidden"
      />

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 -mx-5 px-5 py-2.5 bg-[#08080C]/92 border-b border-white/[0.04] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white shrink-0"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="text-[16px] font-semibold text-white truncate">{track.title}</h1>
              {lines.length > 0 && (
                <span
                  className="shrink-0 px-1.5 py-0.5 rounded-md bg-[#7C6CF6]/20 border border-[#7C6CF6]/35 text-[9.5px] font-semibold uppercase tracking-wide text-[#BEB4FF]"
                  title="Disponível offline no aparelho"
                >
                  {cachedRecord?.synced ? 'LRC · Offline' : 'Offline'}
                </span>
              )}
            </div>
            <p className="text-xs text-[#7E7F96] truncate">
              {track.artist} · {track.album}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Speed / Sync Button */}
          {lines.length > 0 && !editing && (
            <button
              ref={syncToggleBtnRef}
              type="button"
              onClick={() => setSyncPanelOpen((o) => !o)}
              className={`h-9 px-2.5 rounded-full border flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                syncPanelOpen || hasCustomSync
                  ? 'bg-[#7C6CF6]/28 border-[#9B8EFF]/55 text-white'
                  : 'bg-[#151520] border-white/[0.06] text-[#D4D5E2] hover:text-white'
              }`}
              aria-label="Velocidade e sincronização da letra"
              title="Velocidade e sincronização da letra"
            >
              <Gauge className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums">{syncSettings.speed.toFixed(2)}x</span>
            </button>
          )}

          {/* Search Online API (.lrc) Button */}
          <button
            type="button"
            onClick={openOnlineSearchModal}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Buscar letra sincronizada online"
            title="Buscar letra online (.lrc) ou importar arquivo"
          >
            <CloudDownload className="w-4 h-4" />
          </button>

          {/* Edit Lyrics Button */}
          <button
            type="button"
            onClick={openEditor}
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
              editing
                ? 'bg-[#7C6CF6]/28 border-[#9B8EFF]/55 text-white'
                : 'bg-[#151520] border-white/[0.06] text-[#D4D5E2] hover:text-white'
            }`}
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

      {/* Non-blocking Live Speed & Offset Calibration Panel */}
      <AnimatePresence>
        {syncPanelOpen && !editing && (
          <motion.div
            ref={syncPanelRef}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            className="sticky top-[58px] z-20 rounded-2xl bg-[#131320]/96 border border-[#7C6CF6]/35 p-3.5 shadow-xl shadow-black/50 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[#A599FF]" />
                <span className="text-xs font-semibold text-white">
                  Velocidade e Sincronização
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {hasCustomSync && (
                  <button
                    type="button"
                    onClick={resetSyncSettings}
                    className="px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] font-medium text-[#C5BDFF] flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Resetar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSyncPanelOpen(false)}
                  className="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/75"
                  aria-label="Fechar painel de velocidade"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Speed Control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#9A9BB2]">Velocidade da letra</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {syncSettings.speed.toFixed(2)}x
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateSyncSettings({ speed: syncSettings.speed - 0.05 })}
                  className="px-2 py-1.5 rounded-xl bg-[#1B1B2B] hover:bg-[#25253A] text-[11px] font-mono text-white/85"
                >
                  -0.05
                </button>
                <button
                  type="button"
                  onClick={() => updateSyncSettings({ speed: syncSettings.speed - 0.01 })}
                  className="px-2 py-1.5 rounded-xl bg-[#1B1B2B] hover:bg-[#25253A] text-[11px] font-mono text-white/85"
                >
                  -0.01
                </button>
                <input
                  type="range"
                  min={0.7}
                  max={1.3}
                  step={0.01}
                  value={syncSettings.speed}
                  onChange={(e) => updateSyncSettings({ speed: Number(e.target.value) })}
                  aria-label="Velocidade da letra"
                  className="flex-1 accent-[#7C6CF6] h-1.5 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => updateSyncSettings({ speed: syncSettings.speed + 0.01 })}
                  className="px-2 py-1.5 rounded-xl bg-[#1B1B2B] hover:bg-[#25253A] text-[11px] font-mono text-white/85"
                >
                  +0.01
                </button>
                <button
                  type="button"
                  onClick={() => updateSyncSettings({ speed: syncSettings.speed + 0.05 })}
                  className="px-2 py-1.5 rounded-xl bg-[#1B1B2B] hover:bg-[#25253A] text-[11px] font-mono text-white/85"
                >
                  +0.05
                </button>
              </div>

              {/* Quick Speed Presets */}
              <div className="flex items-center gap-1.5">
                {SPEED_PRESETS.map((preset) => {
                  const active = Math.abs(syncSettings.speed - preset) < 0.005;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateSyncSettings({ speed: preset })}
                      className={`flex-1 py-1 rounded-lg font-mono text-[10.5px] transition-colors ${
                        active
                          ? 'bg-[#7C6CF6] text-white font-semibold'
                          : 'bg-white/[0.04] text-[#9A9BB2] hover:text-white'
                      }`}
                    >
                      {preset.toFixed(2)}x
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fine Offset Adjustment */}
            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-[#9A9BB2]">Adiantar / Atrasar</p>
                <p className="font-mono text-[11px] font-semibold text-white tabular-nums">
                  {syncSettings.offsetSec > 0 ? '+' : ''}
                  {syncSettings.offsetSec.toFixed(1)}s
                </p>
              </div>
              <div className="flex items-center gap-1">
                {[-0.5, -0.2, 0.2, 0.5].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() =>
                      updateSyncSettings({ offsetSec: syncSettings.offsetSec + delta })
                    }
                    className="px-2 py-1.5 rounded-xl bg-[#1B1B2B] hover:bg-[#25253A] font-mono text-[11px] text-white/85"
                  >
                    {delta > 0 ? `+${delta}s` : `${delta}s`}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle status feedback pill */}
      <AnimatePresence>
        {statusFeedback && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#152420] border border-[#2C7A61]/50 text-[11.5px] text-[#7BE8C2]"
          >
            <span className="truncate">{statusFeedback}</span>
            <button
              type="button"
              onClick={() => setStatusFeedback(null)}
              className="text-[#7BE8C2]/80 hover:text-white shrink-0"
              aria-label="Dispensar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {editing ? (
        <div className="space-y-4">
          <p className="text-xs text-[#8E8FA6]">
            Cole a letra abaixo (suporta formato sincronizado{' '}
            <span className="font-mono text-white/80">[mm:ss.xx]</span> ou texto simples). Ela será
            salva no aparelho para funcionar offline.
          </p>
          <textarea
            rows={12}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="[00:12.50] Cole ou digite a letra da música aqui..."
            className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm font-mono text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none leading-relaxed"
          />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => lrcFileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-full bg-[#171722] border border-white/[0.08] text-xs text-[#C5BDFF] hover:text-white flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar .lrc
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-full bg-[#171722] text-xs text-[#9A9BB2] hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveManual}
                className="px-5 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
              >
                Salvar offline
              </button>
            </div>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="bg-[#13131C] border border-white/[0.05] rounded-3xl p-7 text-center space-y-4 mt-8">
          {isFetchingLyrics || quickFetching ? (
            <div className="py-4 flex flex-col items-center gap-3">
              <Loader2 className="w-7 h-7 text-[#A599FF] animate-spin" />
              <p className="text-sm font-semibold text-white">Buscando letra sincronizada...</p>
              <p className="text-xs text-[#8E8FA6]">
                Consultando API de arquivos .lrc para salvar offline no dispositivo.
              </p>
            </div>
          ) : (
            <>
              <p className="text-base font-semibold text-white">Sem letra cadastrada</p>
              <p className="text-xs text-[#8E8FA6] leading-relaxed">
                Busque automaticamente uma letra sincronizada (.lrc) online — depois de encontrada,
                ela fica salva no aparelho para rodar 100% offline.
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleQuickAutoFetch()}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white flex items-center justify-center gap-2"
                >
                  <CloudDownload className="w-4 h-4" />
                  Buscar letra online (.lrc)
                </button>
                <button
                  type="button"
                  onClick={() => lrcFileInputRef.current?.click()}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-full bg-[#191926] border border-white/[0.08] hover:border-white/20 text-xs font-medium text-[#D4D5E2] flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar .lrc
                </button>
                <button
                  type="button"
                  onClick={openEditor}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-full bg-[#191926] border border-white/[0.08] hover:border-white/20 text-xs font-medium text-[#D4D5E2]"
                >
                  Colar manualmente
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <SyncedLyricsList
          lines={lines}
          durationSec={track.durationSec}
          speed={syncSettings.speed}
          offsetSec={syncSettings.offsetSec}
          onSeek={onSeek}
        />
      )}

      {/* Online Lyrics API Search & Version Picker Modal (Portal above bottom island, closes on backdrop click) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {onlineModalOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setOnlineModalOpen(false)}
                className="fixed inset-0 z-[90] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md bg-[#0E0E17] border-t sm:border border-white/[0.09] rounded-t-[28px] sm:rounded-[28px] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[84dvh] flex flex-col gap-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-white">
                        Buscar Letra Online (.lrc)
                      </h2>
                      <p className="text-[11px] text-[#8E8FA6]">
                        Baixa arquivos sincronizados e salva em cache offline
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlineModalOpen(false)}
                      className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/75"
                      aria-label="Fechar busca de letras"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Editable search fields for mistagged files */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runOnlineSearch(searchArtist, searchTitle);
                    }}
                    className="space-y-2"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={searchTitle}
                        onChange={(e) => setSearchTitle(e.target.value)}
                        placeholder="Nome da música"
                        className="w-full rounded-xl bg-[#151522] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-[#66677D] focus:border-[#7C6CF6] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={searchArtist}
                        onChange={(e) => setSearchArtist(e.target.value)}
                        placeholder="Artista"
                        className="w-full rounded-xl bg-[#151522] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-[#66677D] focus:border-[#7C6CF6] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={searchingOnline}
                        className="flex-1 py-2 rounded-xl bg-[#7C6CF6] hover:bg-[#8C7EF8] disabled:opacity-60 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                      >
                        {searchingOnline ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        Pesquisar na API
                      </button>
                      <button
                        type="button"
                        onClick={() => lrcFileInputRef.current?.click()}
                        className="px-3 py-2 rounded-xl bg-[#191928] border border-white/10 text-xs font-medium text-[#D4D5E2] hover:text-white flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        .lrc local
                      </button>
                    </div>
                  </form>

                  {/* Search results list */}
                  <div className="overflow-y-auto space-y-2 min-h-[120px] pr-0.5">
                    {searchingOnline ? (
                      <div className="py-10 flex flex-col items-center gap-2 text-[#8E8FA6]">
                        <Loader2 className="w-6 h-6 text-[#A599FF] animate-spin" />
                        <span className="text-xs">Procurando arquivos .lrc...</span>
                      </div>
                    ) : searchError ? (
                      <div className="py-8 text-center space-y-2">
                        {typeof navigator !== 'undefined' && navigator.onLine === false && (
                          <WifiOff className="w-5 h-5 text-[#8E8FA6] mx-auto" />
                        )}
                        <p className="text-xs text-[#9A9BB2] px-4">{searchError}</p>
                      </div>
                    ) : (
                      candidates.map((cand) => {
                        const previewLine = cand.rawLrc
                          .split('\n')
                          .map((l) => l.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim())
                          .find((l) => l.length > 0);
                        return (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => handleApplyCandidate(cand)}
                            className="w-full text-left rounded-2xl bg-[#151522] hover:bg-[#1C1C2E] border border-white/[0.06] hover:border-[#7C6CF6]/45 p-3 transition-colors space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-white truncate">
                                {cand.trackName}
                              </p>
                              <span
                                className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  cand.synced
                                    ? 'bg-[#17332A] text-[#5EE0B5] border border-[#2C7A61]/50'
                                    : 'bg-white/[0.06] text-[#9A9BB2]'
                                }`}
                              >
                                {cand.synced ? 'LRC Sincronizada' : 'Texto'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#8E8FA6] truncate">
                              {cand.artistName}
                              {cand.albumName ? ` · ${cand.albumName}` : ''}
                              {cand.durationSec ? ` · ${formatDuration(cand.durationSec)}` : ''}
                            </p>
                            {previewLine && (
                              <p className="text-[11px] text-[#6B6C82] italic truncate">
                                “{previewLine}”
                              </p>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.div>
  );
}
