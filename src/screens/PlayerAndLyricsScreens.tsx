import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlignLeft,
  BarChart2,
  FastForward,
  Heart,
  ListMusic,
  Moon,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Repeat1,
  Rewind,
  Shuffle,
} from 'lucide-react';
import { extractTrackArtists } from '../audio/metadataParser';
import { useSleepTimerBadge } from '../audio/sleepTimerStore';
import { soundEngine } from '../audio/soundEngine';
import { formatDuration, slugifyId, toLocalDateKey } from '../data/musicData';
import { useI18n } from '../i18n/translations';
import type { AppScreen, ListeningEvent, Track } from '../types/music';
import { CoverArt } from '../components/CoverArt';
import { MarqueeText } from '../components/MarqueeText';
import { type PlayerIslandMode } from '../components/PlayerMorphIsland';
import { WavyPlayerScrubber } from '../components/WavyPlayerScrubber';

interface PlayerScreenProps {
  track: Track;
  queue: Track[];
  events: ListeningEvent[];
  isPlaying: boolean;
  duration: number;
  shuffle: boolean;
  repeatOne?: boolean;
  eqEnabled: boolean;
  isFetchingLyrics?: boolean;
  activeIslandMode: PlayerIslandMode;
  onToggleIslandMode: (mode: Exclude<PlayerIslandMode, null>) => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  hiResDirectMode?: boolean;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
}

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
  const { tr } = useI18n();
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
            ? tr(
                `Daqui a ${countdownSecs}s vai tocar ${nextTrack.title}`,
                `Up next in ${countdownSecs}s: ${nextTrack.title}`
              )
            : tr('Tocando agora', 'Now playing')}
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
      {formatDuration(remSec)} · {plays} {plays === 1 ? 'play' : 'plays'}
    </>
  );
});

interface CoverAmbientPalette {
  top: string;
  mid: string;
}

const coverPaletteCache = new Map<string, CoverAmbientPalette>();

function sampleCoverZoneRgb(
  data: Uint8ClampedArray,
  width: number,
  yStart: number,
  yEnd: number
): string | null {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let weightSum = 0;

  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 40) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (r + g + b) / (3 * 255);
      // Prefer vibrant mid-bright pixels over pure black/white margins
      const lumWeight = lum > 0.08 && lum < 0.92 ? 1.2 : 0.35;
      const w = (0.35 + sat * 1.8) * lumWeight;

      rSum += r * w;
      gSum += g * w;
      bSum += b * w;
      weightSum += w;
    }
  }

  if (weightSum <= 0) return null;
  const r = Math.min(255, Math.round(rSum / weightSum));
  const g = Math.min(255, Math.round(gSum / weightSum));
  const b = Math.min(255, Math.round(bSum / weightSum));
  return `rgb(${r}, ${g}, ${b})`;
}

function useCoverAmbientPalette(coverUrl: string, fallbackAccent: string): CoverAmbientPalette {
  const [palette, setPalette] = useState<CoverAmbientPalette>(() => {
    if (coverUrl && coverPaletteCache.has(coverUrl)) {
      return coverPaletteCache.get(coverUrl)!;
    }
    return { top: fallbackAccent, mid: fallbackAccent };
  });

  useEffect(() => {
    if (!coverUrl) {
      setPalette({ top: fallbackAccent, mid: fallbackAccent });
      return;
    }
    const cached = coverPaletteCache.get(coverUrl);
    if (cached) {
      setPalette(cached);
      return;
    }
    setPalette({ top: fallbackAccent, mid: fallbackAccent });

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 10;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const top = sampleCoverZoneRgb(data, size, 0, 5) ?? fallbackAccent;
        const mid = sampleCoverZoneRgb(data, size, 5, 10) ?? top;
        const next: CoverAmbientPalette = { top, mid };
        if (coverPaletteCache.size > 200) coverPaletteCache.clear();
        coverPaletteCache.set(coverUrl, next);
        setPalette(next);
      } catch {
        // CORS-tainted external image fallback to track.accentColor
      }
    };
    img.src = coverUrl;
    return () => {
      cancelled = true;
    };
  }, [coverUrl, fallbackAccent]);

  return palette;
}

export function PlayerScreen({
  track,
  queue,
  events,
  isPlaying,
  duration,
  shuffle,
  repeatOne = false,
  eqEnabled,
  isFetchingLyrics = false,
  activeIslandMode,
  onToggleIslandMode,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  hiResDirectMode = true,
  onBack,
  onNavigate,
}: PlayerScreenProps) {
  const { tr } = useI18n();
  const [infoModeIdx, setInfoModeIdx] = useState(0);
  const [coverDir, setCoverDir] = useState<1 | -1>(1);

  // Zero-re-render swipe-down to Músicas page gesture (direct DOM translate3d + opacity, inspired by PixelPlayerOSS FullPlayerVisualState)
  const playerRootRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetYRef = useRef(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);

  // Long-press & live horizontal tanh drag on album artwork
  const coverDragRef = useRef<HTMLDivElement | null>(null);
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
      artistWeeklyInsight = tr(
        `Você ouviu +${pctMore}% mais ${track.artist} que na semana passada`,
        `You listened +${pctMore}% more ${track.artist} than last week`
      );
    } else if (artistThisWeek > 0 && artistPrevWeek === 0) {
      artistWeeklyInsight = tr(
        `Você ouviu mais ${track.artist} esta semana (${artistThisWeek}x)`,
        `You listened to ${track.artist} ${artistThisWeek}x this week`
      );
    } else if (artistPrevWeek > artistThisWeek) {
      artistWeeklyInsight = tr(
        `${track.artist}: ${artistThisWeek}x esta semana vs ${artistPrevWeek}x na anterior`,
        `${track.artist}: ${artistThisWeek}x this week vs ${artistPrevWeek}x last week`
      );
    } else {
      const mins = Math.round(artistTotalSec / 60);
      artistWeeklyInsight =
        mins > 0
          ? tr(
              `${mins} min ouvindo ${track.artist} na sua biblioteca`,
              `${mins} min listening to ${track.artist} in your library`
            )
          : tr(
              `Primeiras audições de ${track.artist} no dispositivo`,
              `First listens of ${track.artist} on this device`
            );
    }

    let rankInLibrary = 1;
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].plays > track.plays) rankInLibrary += 1;
    }

    // Listening completion behavior: full listens vs halfway vs early skips
    let completed = track.completedPlays ?? 0;
    let half = track.halfPlays ?? 0;
    let skipped = track.skipCount ?? 0;

    // Backfill from historical ListeningEvents if counters haven't accumulated yet
    if (completed + half + skipped === 0) {
      events.forEach((ev) => {
        if (ev.trackId !== track.id) return;
        const dur = Math.max(1, ev.durationSec || track.durationSec);
        const ratio = ev.listenedSec / dur;
        if (ratio >= 0.8) completed += 1;
        else if (ratio >= 0.35) half += 1;
        else skipped += 1;
      });
    }

    const totalSessions = completed + half + skipped;
    let habitText: string;
    if (totalSessions === 0) {
      habitText =
        track.plays > 0
          ? tr('Você costuma ouvir por completo', 'You usually listen all the way through')
          : tr('Primeira audição · analisando seu hábito', 'First listen · learning your habit');
    } else {
      const completePct = Math.round((completed / totalSessions) * 100);
      const skipPct = Math.round((skipped / totalSessions) * 100);
      if (skipped >= completed && skipped >= half && skipped > 0) {
        habitText =
          skipPct >= 75
            ? tr(
                `Você quase sempre pula (${skipped}/${totalSessions})`,
                `You almost always skip (${skipped}/${totalSessions})`
              )
            : tr(
                `Você costuma pular esta faixa (${skipPct}%)`,
                `You often skip this track (${skipPct}%)`
              );
      } else if (half > completed && half >= skipped) {
        habitText = tr(
          `Você costuma ouvir até a metade (${half}/${totalSessions})`,
          `You usually listen halfway (${half}/${totalSessions})`
        );
      } else {
        habitText = tr(
          `Você ouve por completo (${completePct}% das vezes)`,
          `You listen all the way through (${completePct}%)`
        );
      }
    }

    const slides: Array<{
      label?: string;
      text?: string;
      isRemaining?: boolean;
      isLiked?: boolean;
    }> = [
      { text: track.qualityLine },
      {
        label: tr('Faixa', 'Track'),
        text: tr(`${currentIdx + 1} de ${queue.length} no dispositivo`, `${currentIdx + 1} of ${queue.length} on device`),
      },
      {
        label: tr('Hábito:', 'Habit:'),
        text: habitText,
      },
      ...(track.liked
        ? [
            {
              label: tr('Amada:', 'Loved:'),
              text: tr('Esta faixa está nos seus favoritos', 'This track is in your favorites'),
              isLiked: true,
            },
          ]
        : []),
      { label: tr('Pasta:', 'Folder:'), text: track.folderName || track.album },
      nextTrack
        ? { label: tr('A seguir:', 'Up next:'), text: `${nextTrack.title} · ${nextTrack.artist}` }
        : { label: tr('Fila:', 'Queue:'), text: tr('Única faixa na fila atual', 'Only track in current queue') },
      {
        label: tr('Hoje:', 'Today:'),
        text: tr(
          `${trackPlaysToday}x esta faixa · ${totalPlaysToday} no dia`,
          `${trackPlaysToday}x this track · ${totalPlaysToday} today`
        ),
      },
      { label: tr('Semana:', 'Week:'), text: artistWeeklyInsight },
      {
        label: `#${rankInLibrary}`,
        text: `${tr('mais ouvida', 'most played')} · ${track.genre}${track.releaseYear >= 1900 ? ` · ${track.releaseYear}` : ''}`,
      },
      {
        label: tr('Restam', 'Left'),
        isRemaining: true,
      },
    ];
    return slides;
  }, [queue, track, events, currentIdx, nextTrack, tr]);

  const trackArtists = useMemo(
    () => extractTrackArtists(track.artist, track.title),
    [track.artist, track.title]
  );

  const activeInfoSlide = infoSlides[infoModeIdx % infoSlides.length];

  const triggerNext = () => {
    setCoverDir(1);
    onNext();
  };

  const triggerPrev = () => {
    setCoverDir(-1);
    onPrev();
  };

  const applyRootDrag = (offsetY: number, animate: boolean) => {
    const el = playerRootRef.current;
    if (!el) return;
    el.style.transition = animate
      ? 'transform 260ms cubic-bezier(0.22, 1.15, 0.36, 1), opacity 200ms ease-out'
      : 'none';
    el.style.transform = `translate3d(0px, ${offsetY}px, 0px)`;
    el.style.opacity = offsetY > 0 ? String(Math.max(0.68, 1 - offsetY / 360)) : '1';
  };

  const applyCoverDrag = (dx: number, animate: boolean) => {
    const el = coverDragRef.current;
    if (!el) return;
    el.style.transition = animate
      ? 'transform 240ms cubic-bezier(0.22, 1.2, 0.36, 1)'
      : 'none';
    if (dx === 0) {
      el.style.transform = 'translate3d(0px, 0px, 0px)';
      return;
    }
    const travel = 90;
    const visualX = travel * Math.tanh(dx / travel);
    el.style.transform = `translate3d(${visualX}px, 0px, 0px)`;
  };

  // Swipe-down gesture handlers (0 React re-renders during drag)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeIslandMode !== null) return;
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
    if (dy > 10 && dy > dx * 1.15) {
      const nextOffset = Math.min(160, dy * 0.7);
      dragOffsetYRef.current = nextOffset;
      applyRootDrag(nextOffset, false);
    } else if (dy <= 0 && dragOffsetYRef.current !== 0) {
      dragOffsetYRef.current = 0;
      applyRootDrag(0, false);
    }
  };

  const handlePointerEnd = () => {
    if (dragStartYRef.current === null) return;
    const shouldDismiss = dragOffsetYRef.current >= 56;
    dragStartYRef.current = null;
    dragStartXRef.current = null;
    dragOffsetYRef.current = 0;
    applyRootDrag(0, true);
    if (shouldDismiss) {
      onBack();
    }
  };

  const ambientPalette = useCoverAmbientPalette(track.coverUrl, track.accentColor);

  return (
    <div
      ref={playerRootRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={{ touchAction: activeIslandMode !== null ? 'auto' : 'none' }}
      className="relative min-h-full bg-[#08080C] px-5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between overflow-hidden select-none will-change-transform"
    >
      {/* Poweramp-inspired dual-zone smooth ambient gradient extending past mid-screen */}
      <div
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ contain: 'strict' }}
        aria-hidden="true"
      >
        <div
          className="player-ambient-glow-top absolute -top-20 inset-x-[-24%] h-[68%]"
          style={{
            background: `radial-gradient(ellipse 98% 82% at 50% 14%, ${ambientPalette.top} 0%, transparent 80%)`,
          }}
        />
        <div
          className="player-ambient-glow-mid absolute top-[28%] inset-x-[-22%] h-[60%]"
          style={{
            background: `radial-gradient(ellipse 95% 78% at 50% 48%, ${ambientPalette.mid} 0%, transparent 78%)`,
          }}
        />
        {/* Smooth vertical scrim: extends color past mid-screen -> clean bottom */}
        <div className="player-ambient-scrim absolute inset-0" />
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
              onClick={() => onToggleIslandMode('pipeline')}
              className={`h-9 px-2.5 rounded-full flex items-center justify-center gap-1.5 backdrop-blur-md transition-colors border text-[10.5px] font-bold tracking-wide ${
                activeIslandMode === 'pipeline'
                  ? 'bg-[#7C6CF6]/30 text-[#C6BCFF] border-[#7C6CF6]/60'
                  : (track.bitDepth ?? 16) >= 24 || (track.sampleRateHz ?? 0) > 48000
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : hiResDirectMode
                      ? 'bg-black/45 text-emerald-300/95 border-white/10'
                      : 'bg-black/45 text-white/75 border-white/[0.06]'
              }`}
              aria-label={tr('Motor de áudio e DAC', 'Audio engine & DAC')}
              title={tr('Sinal Hi-Res e DAC', 'Hi-Res Signal & DAC')}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  activeIslandMode === 'pipeline'
                    ? 'bg-[#A599FF]'
                    : hiResDirectMode
                      ? 'bg-[#5EE0B5]'
                      : 'bg-white/40'
                }`}
              />
              <span>
                {(track.bitDepth ?? 16) >= 24 || (track.sampleRateHz ?? 0) > 48000
                  ? 'Hi-Res'
                  : 'PCM'}
              </span>
            </motion.button>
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
              aria-label={tr('Abrir equalizador', 'Open equalizer')}
              title={tr('Equalizador de áudio', 'Audio equalizer')}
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
              onClick={() => onToggleIslandMode('lyrics')}
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                activeIslandMode === 'lyrics'
                  ? 'bg-[#7C6CF6]/42 border-[#9B8EFF]/75 text-white shadow-[0_0_14px_rgba(124,108,246,0.4)]'
                  : 'bg-black/40 border-white/[0.08] text-white/85 hover:text-white hover:bg-black/55'
              }`}
              aria-label={tr('Abrir letras na ilha', 'Open lyrics in island')}
              title={
                track.lyrics.length > 0
                  ? tr('Letra disponível', 'Lyrics available')
                  : isFetchingLyrics
                    ? tr('Buscando letra...', 'Fetching lyrics...')
                    : tr('Buscar ou adicionar letra', 'Search or add lyrics')
              }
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

        {/* Album Artwork Slot — Live tanh horizontal swipe, directional shared-axis spring swap, long-press (~0.4s) for options */}
        <div className="my-2 w-full aspect-square relative">
          <div ref={coverDragRef} className="w-full h-full will-change-transform">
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
                if (Math.abs(dx) > 16 || Math.abs(dy) > 16) {
                  if (albumLongPressTimerRef.current !== null) {
                    window.clearTimeout(albumLongPressTimerRef.current);
                    albumLongPressTimerRef.current = null;
                  }
                  setIsPressingCover(false);
                }
                if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.1) {
                  applyCoverDrag(dx, false);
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
                    if (typeof navigator !== 'undefined' && navigator.vibrate) {
                      navigator.vibrate(12);
                    }
                    if (dx < 0) triggerNext();
                    else triggerPrev();
                  }
                }
                applyCoverDrag(0, true);
                albumPressOriginRef.current = null;
                setIsPressingCover(false);
              }}
              onTouchCancel={() => {
                if (albumLongPressTimerRef.current !== null) {
                  window.clearTimeout(albumLongPressTimerRef.current);
                  albumLongPressTimerRef.current = null;
                }
                applyCoverDrag(0, true);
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
                if (!albumPressOriginRef.current) return;
                const dx = e.clientX - albumPressOriginRef.current.x;
                const dy = Math.abs(e.clientY - albumPressOriginRef.current.y);
                if (Math.abs(dx) > 16 || dy > 16) {
                  if (albumLongPressTimerRef.current !== null) {
                    window.clearTimeout(albumLongPressTimerRef.current);
                    albumLongPressTimerRef.current = null;
                  }
                  setIsPressingCover(false);
                }
                if (Math.abs(dx) > 10 && Math.abs(dx) > dy * 1.1) {
                  applyCoverDrag(dx, false);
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
                    if (dx < 0) triggerNext();
                    else triggerPrev();
                  }
                }
                applyCoverDrag(0, true);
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
                  ? 'scale3d(0.96, 0.96, 1)'
                  : isPlaying
                    ? 'scale3d(1, 1, 1)'
                    : 'scale3d(0.955, 0.955, 1)',
                transition: 'transform 220ms cubic-bezier(0.22, 1.15, 0.36, 1)',
              }}
              className="w-full h-full block text-left focus:outline-none select-none rounded-[24px] will-change-transform"
              aria-label="Deslize na capa para trocar de música ou segure para abrir opções"
            >
              <div className="w-full h-full rounded-[24px] overflow-hidden shadow-2xl shadow-black/60 relative">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={track.id}
                    initial={{ opacity: 0, x: coverDir * 44, scale: 0.94 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: -coverDir * 36, scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 30, mass: 0.85 }}
                    className="w-full h-full will-change-transform"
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
              </div>
            </div>
          </div>
        </div>

        {/* Track Title (clickable -> Song page) + Sleep Timer Moon */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'track-stats', trackId: track.id })}
              className="hover:text-[#A599FF] transition-colors block max-w-full text-left"
              title="Abrir página da música"
            >
              <MarqueeText
                as="span"
                text={track.title}
                className="text-[20px] font-semibold tracking-tight text-white hover:text-[#A599FF]"
              />
            </button>
            <div className="flex items-center gap-1 text-[11.5px] tracking-wide uppercase text-white/60 overflow-x-auto no-scrollbar whitespace-nowrap max-w-full mt-0.5">
              {trackArtists.map((artName, idx) => (
                <span key={`${artName}-${idx}`} className="shrink-0">
                  {idx > 0 && <span className="text-white/40">, </span>}
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({ type: 'artist-detail', artistId: slugifyId('art', artName) })
                    }
                    className="hover:text-white transition-colors uppercase"
                  >
                    {artName}
                  </button>
                </span>
              ))}
              {track.album && (
                <>
                  <span className="text-white/40 shrink-0"> · </span>
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'album-detail', albumId: track.albumId })}
                    className="hover:text-white transition-colors uppercase shrink-0"
                  >
                    {track.album}
                  </button>
                </>
              )}
            </div>
          </div>

          <PlayerSleepTimerButton
            isActivePanel={activeIslandMode === 'timer'}
            onToggle={() => onToggleIslandMode('timer')}
          />
        </div>

        {/* Expressive Wavy Scrubber with Runtime Occlusion Gating (0 React re-renders) */}
        <WavyPlayerScrubber
          trackId={track.id}
          duration={safeDuration}
          isPlaying={isPlaying}
          isOccluded={activeIslandMode !== null}
          onSeek={onSeek}
        />

        {/* Compact Interactive Tappable Info Pill with Bold Prefix & Loved indicator */}
        <div className="flex justify-center mt-0.5">
          <button
            type="button"
            onClick={() => setInfoModeIdx((prev) => (prev + 1) % infoSlides.length)}
            className="max-w-full px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.06] active:scale-[0.98] transition-[background-color,transform] inline-flex items-center gap-1.5"
            title={tr('Toque para alternar informações da faixa', 'Tap to cycle track info')}
          >
            {track.liked && (
              <Heart
                className="w-3 h-3 text-[#E87564] shrink-0"
                fill="currentColor"
                aria-label={tr('Música amada', 'Loved track')}
              />
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={infoModeIdx}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.15 }}
                className="block font-mono text-[10.5px] text-white/70 tabular-nums truncate max-w-[260px]"
              >
                {activeInfoSlide.label && (
                  <strong
                    className={`font-bold mr-1 ${
                      activeInfoSlide.isLiked ? 'text-[#FF9B8D]' : 'text-white/95'
                    }`}
                  >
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

        {/* Subtle, Compact Diário Musical CTA -> opens inside Player Island */}
        <div className="mt-1 flex justify-center">
          <button
            type="button"
            onClick={() => onToggleIslandMode('diary')}
            className={`w-fit max-w-[240px] rounded-full border px-3 py-1 flex items-center gap-1.5 text-left transition-[background-color,border-color,opacity,transform] active:scale-[0.98] ${
              activeIslandMode === 'diary'
                ? 'border-[#7C6CF6]/60 bg-[#7C6CF6]/25 opacity-100'
                : 'border-white/[0.09] hover:border-[#7C6CF6]/35 bg-white/[0.03] hover:bg-white/[0.07] opacity-85 hover:opacity-100'
            }`}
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
            onClick={triggerPrev}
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
            onClick={triggerNext}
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
              repeatOne
                ? 'bg-[#5EE0B5]/20 text-[#5EE0B5] border border-[#5EE0B5]/45'
                : shuffle
                  ? 'bg-[#7C6CF6]/25 text-[#9C8FFF] border border-[#7C6CF6]/40'
                  : 'bg-white/[0.06] text-white/75 hover:text-white hover:bg-white/[0.12]'
            }`}
            aria-label={
              repeatOne
                ? tr('Repetir música atual', 'Repeat current track')
                : shuffle
                  ? tr('Ordem aleatória ativa', 'Shuffle active')
                  : tr('Ativar ordem aleatória / repetir', 'Toggle shuffle / repeat')
            }
          >
            {repeatOne ? <Repeat1 className="w-4 h-4" /> : <Shuffle className="w-4 h-4" />}
          </motion.button>
        </div>
      </div>
    </div>
  );
}
