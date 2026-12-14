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
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import { useCoverAmbientPalette, type CoverAmbientPalette } from '../audio/coverPalette';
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

/** Dedicated discrete Lossless waveform seal icon */
function LosslessWaveIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 14"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M1.5 7C2.6 4.1 3.7 4.1 4.8 7C5.9 9.9 7 9.9 8.1 7C9.2 3.2 10.8 3.2 11.9 7C13 9.9 14.1 9.9 15.2 7C16.3 4.1 17.4 4.1 18.5 7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="7" r="1.3" fill="currentColor" />
    </svg>
  );
}

/** Isolated "Tocando agora" / final-15s countdown pill (only re-renders in last 15s at 1Hz) */
const PlayerUpNextPill = memo(function PlayerUpNextPill({
  duration,
  nextTrack,
  palette,
  onOpenLibrary,
}: {
  duration: number;
  nextTrack: Track | null;
  palette: CoverAmbientPalette;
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
      style={
        showUpNextCountdown
          ? {
              backgroundColor: palette.accentSoftBg,
              borderColor: palette.accentBorder,
            }
          : undefined
      }
      className={`px-3.5 py-1.5 rounded-full border text-xs transition-colors max-w-[215px] truncate ${
        showUpNextCountdown
          ? 'text-white font-medium'
          : 'bg-black/38 border-white/[0.12] text-white/85 hover:text-white hover:bg-black/52'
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
  palette,
  onToggle,
}: {
  isActivePanel: boolean;
  palette: CoverAmbientPalette;
  onToggle: () => void;
}) {
  const sleepTimerBadge = useSleepTimerBadge();
  const active = Boolean(sleepTimerBadge || isActivePanel);

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.85, rotate: -14 }}
      transition={{ type: 'spring', stiffness: 460, damping: 22 }}
      onClick={onToggle}
      style={
        active
          ? {
              backgroundColor: palette.accentSoftBg,
              borderColor: palette.accentBorder,
              color: palette.accentBright,
            }
          : undefined
      }
      className={`h-9 min-w-9 px-2 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
        active
          ? ''
          : 'bg-white/[0.06] border-white/[0.08] text-white/75 hover:text-white hover:bg-white/[0.11]'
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

    const qualityInfo = analyzeTrackAudioQuality(track);

    const slides: Array<{
      label?: string;
      text?: string;
      isTechnical?: boolean;
      isRemaining?: boolean;
      isLiked?: boolean;
    }> = [
      {
        isTechnical: true,
        text: qualityInfo.technicalSummary,
      },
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

  const qualityInfo = useMemo(() => analyzeTrackAudioQuality(track), [track]);

  const trackArtists = useMemo(
    () => extractTrackArtists(track.artist, track.title),
    [track.artist, track.title]
  );

  const activeInfoSlide = infoSlides[infoModeIdx % infoSlides.length];

  const triggerNext = () => {
    onNext();
  };

  const triggerPrev = () => {
    onPrev();
  };

  const setRootDraggingAttr = (dragging: boolean) => {
    const root = playerRootRef.current;
    if (!root) return;
    if (dragging) {
      if (root.getAttribute('data-dragging') !== 'true') {
        root.setAttribute('data-dragging', 'true');
      }
    } else if (root.hasAttribute('data-dragging')) {
      root.removeAttribute('data-dragging');
    }
  };

  const applyRootDrag = (offsetY: number, animate: boolean) => {
    const el = playerRootRef.current;
    if (!el) return;
    setRootDraggingAttr(offsetY > 0 && !animate);
    el.style.transition = animate
      ? 'transform 260ms cubic-bezier(0.22, 1.15, 0.36, 1), opacity 200ms ease-out'
      : 'none';
    el.style.transform = `translate3d(0px, ${offsetY}px, 0px)`;
    el.style.opacity = offsetY > 0 ? String(Math.max(0.68, 1 - offsetY / 360)) : '1';
  };

  const applyCoverDrag = (dx: number, animate: boolean) => {
    const el = coverDragRef.current;
    if (!el) return;
    setRootDraggingAttr(dx !== 0 && !animate);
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
      style={{
        touchAction: activeIslandMode !== null ? 'auto' : 'none',
        ['--player-accent' as string]: ambientPalette.accent,
        ['--player-accent-bright' as string]: ambientPalette.accentBright,
      }}
      className="relative min-h-full bg-[#08080A] px-5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between overflow-hidden select-none will-change-transform"
    >
      {/* Full-Screen Subtle Diffused Ambient Glow wrapping entire Now Playing view */}
      <div
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ contain: 'strict' }}
        aria-hidden="true"
      >
        <div
          className="player-ambient-glow-top absolute -top-24 inset-x-[-28%] h-[62%]"
          style={{
            background: `radial-gradient(ellipse 96% 84% at 45% 12%, ${ambientPalette.top} 0%, transparent 78%)`,
          }}
        />
        <div
          className="player-ambient-glow-mid absolute top-[20%] inset-x-[-26%] h-[64%]"
          style={{
            background: `radial-gradient(ellipse 95% 80% at 55% 48%, ${ambientPalette.mid} 0%, transparent 78%)`,
          }}
        />
        <div
          className="player-ambient-glow-bottom absolute -bottom-24 inset-x-[-28%] h-[58%]"
          style={{
            background: `radial-gradient(ellipse 94% 82% at 50% 84%, ${ambientPalette.glowBottom} 0%, transparent 78%)`,
          }}
        />
        {/* Gentle contrast scrim preserving legibility across dark & light modes */}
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
            palette={ambientPalette}
            onOpenLibrary={() => onNavigate({ type: 'library', initialTab: 'Músicas' })}
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onToggleIslandMode('pipeline')}
              style={
                activeIslandMode === 'pipeline' || qualityInfo.isLossless || qualityInfo.isHiRes
                  ? {
                      backgroundColor:
                        activeIslandMode === 'pipeline'
                          ? ambientPalette.accentSoftBg
                          : 'rgba(255, 255, 255, 0.08)',
                      borderColor:
                        activeIslandMode === 'pipeline'
                          ? ambientPalette.accentBorder
                          : 'rgba(255, 255, 255, 0.16)',
                      color:
                        activeIslandMode === 'pipeline'
                          ? ambientPalette.accentBright
                          : '#FFFFFF',
                    }
                  : undefined
              }
              className="h-9 px-2.5 rounded-full flex items-center justify-center gap-1.5 transition-[background-color,border-color,color] duration-300 border border-white/[0.08] bg-black/40 text-white/80 text-[10.5px] font-bold tracking-wide"
              aria-label={tr('Motor de áudio e DAC', 'Audio engine & DAC')}
              title={tr('Sinal Hi-Res e DAC', 'Hi-Res Signal & DAC')}
            >
              <span
                className="w-1.5 h-1.5 rounded-full transition-colors duration-300"
                style={{
                  backgroundColor:
                    activeIslandMode === 'pipeline' || hiResDirectMode
                      ? ambientPalette.accentBright
                      : 'rgba(255,255,255,0.4)',
                }}
              />
              <span>
                {qualityInfo.isHiRes
                  ? 'Hi-Res'
                  : qualityInfo.isLossless
                    ? 'Lossless'
                    : 'PCM'}
              </span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onNavigate({ type: 'equalizer' })}
              style={
                eqEnabled
                  ? {
                      backgroundColor: ambientPalette.accentSoftBg,
                      borderColor: ambientPalette.accentBorder,
                      color: ambientPalette.accentBright,
                    }
                  : undefined
              }
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-[background-color,border-color,color] duration-300 ${
                eqEnabled
                  ? ''
                  : 'bg-black/40 border-white/[0.1] text-white/85 hover:text-white hover:bg-black/55'
              }`}
              aria-label={tr('Abrir equalizador', 'Open equalizer')}
              title={tr('Equalizador de áudio', 'Audio equalizer')}
            >
              <BarChart2 className="w-4 h-4" />
              {eqEnabled && (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: ambientPalette.accentBright }}
                />
              )}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onToggleIslandMode('lyrics')}
              style={
                activeIslandMode === 'lyrics'
                  ? {
                      backgroundColor: ambientPalette.accentSoftBg,
                      borderColor: ambientPalette.accentBorder,
                      color: ambientPalette.accentBright,
                    }
                  : undefined
              }
              className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-[background-color,border-color,color] duration-300 ${
                activeIslandMode === 'lyrics'
                  ? ''
                  : 'bg-black/40 border-white/[0.1] text-white/85 hover:text-white hover:bg-black/55'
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
              style={
                activeIslandMode === 'track-info'
                  ? {
                      backgroundColor: ambientPalette.accentSoftBg,
                      borderColor: ambientPalette.accentBorder,
                      color: ambientPalette.accentBright,
                    }
                  : undefined
              }
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-[background-color,border-color,color] duration-300 ${
                activeIslandMode === 'track-info'
                  ? ''
                  : 'bg-black/40 border-white/[0.1] text-white/85 hover:text-white hover:bg-black/55'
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
              <div className="drag-heavy-shadow w-full h-full rounded-[24px] overflow-hidden shadow-2xl shadow-black/60 border border-white/[0.12] relative">
                <CoverArt
                  src={track.coverUrl}
                  alt={track.title}
                  accentColor={track.accentColor}
                  sizeClass="w-full h-full"
                  roundedClass="rounded-[24px]"
                  eager
                  transitionMs={200}
                />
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
              className="transition-colors block max-w-full text-left"
              title="Abrir página da música"
            >
              <MarqueeText
                as="span"
                text={track.title}
                className="text-[20px] font-bold tracking-tight text-white"
              />
            </button>
            <div className="flex items-center gap-1 text-[11.5px] tracking-wide uppercase text-white/65 overflow-x-auto no-scrollbar whitespace-nowrap max-w-full mt-0.5">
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
            palette={ambientPalette}
            onToggle={() => onToggleIslandMode('timer')}
          />
        </div>

        {/* Expressive Wavy Scrubber with Adaptive Accent Color */}
        <WavyPlayerScrubber
          trackId={track.id}
          duration={safeDuration}
          isPlaying={isPlaying}
          accentColor={ambientPalette.accentBright}
          isOccluded={activeIslandMode !== null}
          onSeek={onSeek}
        />

        {/* Compact Interactive Technical Insights Pill + Lossless Seal & GPU Shimmer */}
        <div className="flex justify-center mt-0.5">
          <button
            type="button"
            onClick={() => setInfoModeIdx((prev) => (prev + 1) % infoSlides.length)}
            style={
              activeInfoSlide.isTechnical && qualityInfo.isLossless
                ? { borderColor: ambientPalette.accentBorder }
                : undefined
            }
            className="relative overflow-hidden max-w-full px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.12] active:scale-[0.98] transition-[background-color,border-color,transform] inline-flex items-center gap-1.5"
            title={tr('Toque para alternar informações da faixa', 'Tap to cycle track info')}
          >
            {/* GPU-accelerated subtle shimmer gradient sweep */}
            {activeInfoSlide.isTechnical && (
              <span aria-hidden="true" className="lossless-shimmer-sheen" />
            )}

            {track.liked && !activeInfoSlide.isTechnical && (
              <Heart
                className="relative z-10 w-3 h-3 shrink-0"
                style={{ color: ambientPalette.accentBright }}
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
                className="relative z-10 flex items-center gap-1.5 font-mono text-[10.5px] text-white/80 tabular-nums truncate max-w-[285px]"
              >
                {activeInfoSlide.isTechnical ? (
                  <>
                    {qualityInfo.isLossless && (
                      <span
                        className="inline-flex items-center gap-1 font-sans font-bold text-[10.5px] tracking-tight shrink-0"
                        style={{ color: ambientPalette.accentBright }}
                      >
                        <LosslessWaveIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>Lossless</span>
                        <span className="text-white/35">·</span>
                      </span>
                    )}
                    <span className="truncate">{activeInfoSlide.text}</span>
                  </>
                ) : (
                  <>
                    {activeInfoSlide.label && (
                      <strong
                        className="font-bold mr-1"
                        style={
                          activeInfoSlide.isLiked
                            ? { color: ambientPalette.accentBright }
                            : undefined
                        }
                      >
                        {activeInfoSlide.label}
                      </strong>
                    )}
                    <span className="truncate">
                      {activeInfoSlide.isRemaining ? (
                        <RemainingSlideText duration={safeDuration} plays={track.plays} />
                      ) : (
                        activeInfoSlide.text
                      )}
                    </span>
                  </>
                )}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>

        {/* Subtle, Compact Diário Musical CTA -> opens inside Player Island */}
        <div className="mt-1 flex justify-center">
          <button
            type="button"
            onClick={() => onToggleIslandMode('diary')}
            style={
              activeIslandMode === 'diary'
                ? {
                    backgroundColor: ambientPalette.accentSoftBg,
                    borderColor: ambientPalette.accentBorder,
                  }
                : undefined
            }
            className={`w-fit max-w-[240px] rounded-full border px-3 py-1 flex items-center gap-1.5 text-left transition-[background-color,border-color,opacity,transform] active:scale-[0.98] ${
              activeIslandMode === 'diary'
                ? 'opacity-100'
                : 'border-white/[0.1] hover:border-white/25 bg-white/[0.035] hover:bg-white/[0.08] opacity-85 hover:opacity-100'
            }`}
          >
            <Pencil
              className="w-3 h-3 shrink-0 transition-colors duration-300"
              style={{ color: ambientPalette.accentBright }}
            />
            <span className="text-[11px] font-medium text-white/80 shrink-0">
              Diário Musical
            </span>
            <span className="text-[11px] text-white/30 shrink-0">·</span>
            <span className="text-[10.5px] text-white/50 truncate">
              O que te faz sentir?
            </span>
          </button>
        </div>

        {/* Primary Transport Row with Adaptive Album Cover Controls */}
        <div className="mt-1 flex items-center justify-between px-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.85 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            onClick={() => onToggleIslandMode('queue')}
            style={
              activeIslandMode === 'queue'
                ? {
                    backgroundColor: ambientPalette.accentSoftBg,
                    borderColor: ambientPalette.accentBorder,
                    color: ambientPalette.accentBright,
                  }
                : undefined
            }
            className={`w-10 h-10 rounded-full border flex items-center justify-center transition-[background-color,border-color,color] duration-300 ${
              activeIslandMode === 'queue'
                ? ''
                : 'bg-white/[0.06] border-white/[0.08] hover:bg-white/[0.12] text-white/80 hover:text-white'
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
            className="p-2 text-white/55 hover:text-white transition-colors"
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
            style={{
              backgroundColor: ambientPalette.accent,
              color: ambientPalette.accentInk,
              boxShadow: `0 8px 26px ${ambientPalette.accentSoftBg}`,
            }}
            className="drag-heavy-shadow w-14 h-14 rounded-full flex items-center justify-center transition-[background-color,color,box-shadow] duration-300"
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
                <Pause className="w-7 h-7" fill="currentColor" />
              ) : (
                <Play className="w-7 h-7 ml-0.5" fill="currentColor" />
              )}
            </motion.span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.84, x: 3 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            onClick={triggerNext}
            className="p-2 text-white/55 hover:text-white transition-colors"
            aria-label="Próxima faixa"
          >
            <FastForward className="w-8 h-8" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.85, rotate: 12 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            onClick={onToggleShuffle}
            style={
              repeatOne || shuffle
                ? {
                    backgroundColor: ambientPalette.accentSoftBg,
                    borderColor: ambientPalette.accentBorder,
                    color: ambientPalette.accentBright,
                  }
                : undefined
            }
            className={`w-10 h-10 rounded-full border flex items-center justify-center transition-[background-color,border-color,color] duration-300 ${
              repeatOne || shuffle
                ? ''
                : 'bg-white/[0.06] border-white/[0.08] text-white/80 hover:text-white hover:bg-white/[0.12]'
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
