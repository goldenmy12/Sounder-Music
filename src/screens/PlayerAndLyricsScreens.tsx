import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  Heart,
  Moon,
  Repeat1,
  Shuffle,
} from 'lucide-react';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import {
  useCoverAmbientPalette,
  useIsLightTheme,
} from '../audio/coverPalette';
import { extractTrackArtists } from '../audio/metadataParser';
import { useSleepTimerBadge } from '../audio/sleepTimerStore';
import { soundEngine } from '../audio/soundEngine';
import { formatDuration, slugifyId, toLocalDateKey } from '../data/musicData';
import { useI18n } from '../i18n/translations';
import type { AppScreen, ListeningEvent, Track } from '../types/music';
import { LosslessWaveIcon } from '../components/AudioQualityBadge';
import { CoverArt } from '../components/CoverArt';
import { MarqueeText } from '../components/MarqueeText';
import { type PlayerIslandMode } from '../components/PlayerMorphIsland';
import { usePlayerMorphDrag, usePlayerMorphParked } from '../components/PlayerMorphLayer';
import { WavyPlayerScrubber } from '../components/WavyPlayerScrubber';
import { triggerHaptic } from '../utils/haptics';
import { iconPopKeyframes, springSnappy } from '../utils/motion';
import { startOfWeekMonday } from '../analytics/statsEngine';
import {
  classifyTrackMoodAndProfile,
  getCachedAudioAnalysis,
  type TrackMoodTag,
} from '../audio/moodAnalyzer';

const EMPTY_TRACKS: Track[] = [];
const MONTHS_LONG_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_LONG_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MOOD_EN: Record<TrackMoodTag, string> = {
  Melancólico: 'melancholic',
  Energético: 'energetic',
  Calmo: 'calm',
  Nostálgico: 'nostalgic',
  Focado: 'focused',
};

/** "45 dias", "3 meses", "1 ano" */
function spanPt(days: number): string {
  if (days < 60) return `${days} dias`;
  if (days < 365) return `${Math.round(days / 30.4)} meses`;
  const years = Math.floor(days / 365);
  return years === 1 ? '1 ano' : `${years} anos`;
}

function spanEn(days: number): string {
  if (days < 60) return `${days} days`;
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const years = Math.floor(days / 365);
  return years === 1 ? '1 year' : `${years} years`;
}
interface PlayerScreenProps {
  track: Track;
  queue: Track[];
  /** The whole library (for the most played rank) */
  libraryTracks?: Track[];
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
  onToggleLike?: (trackId: string) => void;
  hiResDirectMode?: boolean;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
}

/** Crisp 3-bar Equalizer icon matching Sounder art direction */
function PlayerEqBarsIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <rect x="3.8" y="10.2" width="2.5" height="5.6" rx="1.25" fill="currentColor" />
      <rect x="8.75" y="4.2" width="2.5" height="11.6" rx="1.25" fill="currentColor" />
      <rect x="13.7" y="7.8" width="2.5" height="8" rx="1.25" fill="currentColor" />
    </svg>
  );
}

/** Crisp 3-dot horizontal More icon */
function PlayerMoreDotsIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <circle cx="4.8" cy="10" r="1.6" fill="currentColor" />
      <circle cx="10" cy="10" r="1.6" fill="currentColor" />
      <circle cx="15.2" cy="10" r="1.6" fill="currentColor" />
    </svg>
  );
}

/** Staggered 3-line Lyrics button glyph (sits inside bottom-left corner of cover art) */
function PlayerLyricsLinesIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <rect x="3.5" y="5.2" width="13" height="1.9" rx="0.95" fill="currentColor" />
      <rect x="3.5" y="9.1" width="10.2" height="1.9" rx="0.95" fill="currentColor" />
      <rect x="3.5" y="13" width="7.2" height="1.9" rx="0.95" fill="currentColor" />
    </svg>
  );
}

/** Clean 3-line Queue icon inside circular glass transport button */
function PlayerQueueLinesIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <rect x="3.5" y="5.2" width="13" height="2" rx="1" fill="currentColor" />
      <rect x="3.5" y="9" width="13" height="2" rx="1" fill="currentColor" />
      <rect x="3.5" y="12.8" width="9.2" height="2" rx="1" fill="currentColor" />
    </svg>
  );
}

/** Bold sculpted rounded Play / Pause icon (no outer circle, matching art direction) */
function PlayerPlayPauseGlyph({
  isPlaying,
  className = 'w-11 h-11',
}: {
  isPlaying: boolean;
  className?: string;
}) {
  if (isPlaying) {
    return (
      <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
        <rect x="5.5" y="4" width="6.2" height="20" rx="2.6" fill="currentColor" />
        <rect x="16.3" y="4" width="6.2" height="20" rx="2.6" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <path
        d="M8.6 4.5C6.8 3.45 4.5 4.75 4.5 6.84V21.16C4.5 23.25 6.8 24.55 8.6 23.5L21.3 16.34C23.12 15.31 23.12 12.69 21.3 11.66L8.6 4.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Bold rounded double-triangle Rewind icon */
function PlayerRewindGlyph({ className = 'w-10 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M14.1 5.15C15.35 4.4 17 5.3 17 6.76V17.24C17 18.7 15.35 19.6 14.1 18.85L4.9 13.61C3.66 12.9 3.66 11.1 4.9 10.39L14.1 5.15Z"
        fill="currentColor"
      />
      <path
        d="M27.1 5.15C28.35 4.4 30 5.3 30 6.76V17.24C30 18.7 28.35 19.6 27.1 18.85L17.9 13.61C16.66 12.9 16.66 11.1 17.9 10.39L27.1 5.15Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Bold rounded double-triangle FastForward icon */
function PlayerFastForwardGlyph({ className = 'w-10 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4.9 5.15C3.65 4.4 2 5.3 2 6.76V17.24C2 18.7 3.65 19.6 4.9 18.85L14.1 13.61C15.34 12.9 15.34 11.1 14.1 10.39L4.9 5.15Z"
        fill="currentColor"
      />
      <path
        d="M17.9 5.15C16.65 4.4 15 5.3 15 6.76V17.24C15 18.7 16.65 19.6 17.9 18.85L27.1 13.61C28.34 12.9 28.34 11.1 27.1 10.39L17.9 5.15Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Isolated "Tocando agora" / final-15s countdown label (only re-renders in last 15s at 1Hz) */
const PlayerUpNextPill = memo(function PlayerUpNextPill({
  duration,
  nextTrack,
  pillText,
  glassBg,
  onOpenLibrary,
}: {
  duration: number;
  nextTrack: Track | null;
  pillText: string;
  glassBg: string;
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
      style={{
        color: pillText,
        ['--glass-bg' as string]: glassBg,
        ['--glass-bg-light' as string]: glassBg,
      }}
      className="np-head-label np-head-text liquid-glass liquid-glass-pill rounded-full font-normal tracking-tight transition-[color,transform] duration-300 min-w-0 max-w-[62%] truncate active:scale-[0.97]"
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
                `Daqui a ${countdownSecs}s: ${nextTrack.title}`,
                `Up next in ${countdownSecs}s: ${nextTrack.title}`
              )
            : tr('Tocando agora', 'Now playing')}
        </motion.span>
      </AnimatePresence>
    </button>
  );
});

/** Isolated bare Sleep Timer moon button (re-renders at most once per minute) */
const PlayerSleepTimerButton = memo(function PlayerSleepTimerButton({
  isActivePanel,
  accentColor,
  mutedColor,
  onToggle,
}: {
  isActivePanel: boolean;
  accentColor: string;
  mutedColor: string;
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
      style={{
        color: active ? accentColor : mutedColor,
      }}
      className="np-hit px-1.5 flex items-center justify-center shrink-0 transition-colors duration-300 hover:opacity-100"
      aria-label="Temporizador noturno"
      title={sleepTimerBadge ? `Temporizador ativo (${sleepTimerBadge})` : 'Definir temporizador'}
    >
      {sleepTimerBadge ? (
        <span className="font-mono text-[11.5px] font-semibold tabular-nums">{sleepTimerBadge}</span>
      ) : (
        <Moon className="np-icon" fill="currentColor" />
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
  libraryTracks = EMPTY_TRACKS,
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
  onToggleLike,
  hiResDirectMode = true,
  onBack,
  onNavigate,
}: PlayerScreenProps) {
  const { tr, isEn } = useI18n();
  const [infoModeIdx, setInfoModeIdx] = useState(0);

  // Zero-re-render swipe-down to Músicas page gesture (direct DOM translate3d + opacity, inspired by PixelPlayerOSS FullPlayerVisualState)
  const playerRootRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetYRef = useRef(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);

  // Long-press & live horizontal tanh drag on album artwork
  const coverDragRef = useRef<HTMLDivElement | null>(null);
  const albumLongPressTimerRef = useRef<number | null>(null);
  const rootDragClearTimerRef = useRef<number | null>(null);
  const coverDragClearTimerRef = useRef<number | null>(null);
  const albumPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [isPressingCover, setIsPressingCover] = useState(false);

  useEffect(() => {
    return () => {
      if (rootDragClearTimerRef.current !== null) window.clearTimeout(rootDragClearTimerRef.current);
      if (coverDragClearTimerRef.current !== null) window.clearTimeout(coverDragClearTimerRef.current);
      if (albumLongPressTimerRef.current !== null) window.clearTimeout(albumLongPressTimerRef.current);
    };
  }, []);

  const safeDuration = Math.max(1, duration || track.durationSec);

  const currentIdx = useMemo(
    () => Math.max(0, queue.findIndex((t) => t.id === track.id)),
    [queue, track.id]
  );
  const nextTrack = queue.length > 1 ? queue[(currentIdx + 1) % queue.length] : null;

  // Cycling insights pill (never depends on currentTime): every slide says something different.
  // Calendar wording matches the rest of the app: "esta semana" is Mon–Sun like the timeline,
  // "o seu mês" is the month the monthly Rewind sums up.
  const infoSlides = useMemo(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const DAY = 86_400_000;
    const todayKey = toLocalDateKey(now);
    const weekStartMs = startOfWeekMonday(now).getTime();
    const monthStartMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const artistKey = track.artist.toLowerCase();
    const monthsLong = isEn ? MONTHS_LONG_EN : MONTHS_LONG_PT;
    const monthsShort = isEn ? MONTHS_SHORT_EN : MONTHS_SHORT_PT;

    let trackToday = 0;
    let trackWeek = 0;
    let trackEventCount = 0;
    let artistLast7 = 0;
    let artistPrev7 = 0;
    let artistTotalSec = 0;
    const monthPlays = new Map<string, number>();

    for (const ev of events) {
      const t = Date.parse(ev.playedAtIso);
      if (!Number.isFinite(t)) continue;
      if (ev.trackId === track.id) {
        trackEventCount += 1;
        if (t >= weekStartMs) trackWeek += 1;
        if (toLocalDateKey(new Date(t)) === todayKey) trackToday += 1;
      }
      if (t >= monthStartMs) monthPlays.set(ev.trackId, (monthPlays.get(ev.trackId) ?? 0) + 1);
      if (ev.artist.toLowerCase() === artistKey) {
        artistTotalSec += ev.listenedSec;
        const age = nowMs - t;
        if (age <= 7 * DAY) artistLast7 += 1;
        else if (age <= 14 * DAY) artistPrev7 += 1;
      }
    }

    type Slide = {
      label?: string;
      text?: string;
      isTechnical?: boolean;
      isRemaining?: boolean;
    };
    const slides: Slide[] = [];
    const plays = Math.max(0, track.plays || 0);
    const qualityInfo = analyzeTrackAudioQuality(track);

    // 1. Sound quality
    slides.push({ isTechnical: true, text: qualityInfo.technicalSummary });

    // 2. Your story with this song: first time, a reunion, a favorite, or how long it's been yours
    const lastPlayedMs = track.lastPlayedIso ? Date.parse(track.lastPlayedIso) : NaN;
    const daysSinceLast = Number.isFinite(lastPlayedMs) ? Math.floor((nowMs - lastPlayedMs) / DAY) : -1;
    const likedMs = track.likedAtIso ? Date.parse(track.likedAtIso) : NaN;
    const addedMs = Date.parse(track.addedAtIso);
    const monthYear = (ms: number) => {
      const d = new Date(ms);
      return `${monthsShort[d.getMonth()]} ${d.getFullYear()}`;
    };
    if (plays === 0 && trackEventCount === 0) {
      slides.push({
        label: tr('Primeira vez:', 'First time:'),
        text: tr('você ainda não tinha ouvido esta', "you hadn't played this one before"),
      });
    } else if (daysSinceLast >= 45) {
      slides.push({
        label: tr('Reencontro:', 'Reunion:'),
        text: tr(
          `você não ouvia há ${spanPt(daysSinceLast)}`,
          `you hadn't played it in ${spanEn(daysSinceLast)}`
        ),
      });
    } else if (track.liked && Number.isFinite(likedMs)) {
      slides.push({
        label: tr('Favorita:', 'Favorite:'),
        text: tr(`desde ${monthYear(likedMs)}`, `since ${monthYear(likedMs)}`),
      });
    } else if (Number.isFinite(addedMs) && nowMs - addedMs >= 30 * DAY) {
      slides.push({
        label: tr('Desde:', 'Since:'),
        text: tr(`${monthYear(addedMs)} na sua biblioteca`, `${monthYear(addedMs)} in your library`),
      });
    }

    // 3. This week (Mon–Sun, like the timeline)
    if (trackWeek > 0) {
      slides.push({
        label: tr('Esta semana:', 'This week:'),
        text:
          trackToday > 0
            ? tr(`${trackWeek}x · ${trackToday}x hoje`, `${trackWeek}x · ${trackToday}x today`)
            : `${trackWeek}x`,
      });
    }

    // 4. Rank in this month (what the monthly Rewind will show)
    const trackMonth = monthPlays.get(track.id) ?? 0;
    if (trackMonth >= 2) {
      let monthRank = 1;
      for (const count of monthPlays.values()) if (count > trackMonth) monthRank += 1;
      if (monthRank <= 20) {
        const monthName = monthsLong[now.getMonth()];
        slides.push({
          label: `#${monthRank}`,
          text: tr(`do seu ${monthName} · ${trackMonth}x`, `of your ${monthName} · ${trackMonth}x`),
        });
      }
    }

    // 5. Rank in the whole library (lifetime plays)
    if (plays >= 3) {
      const pool = libraryTracks.length > 0 ? libraryTracks : queue;
      let libraryRank = 1;
      for (const t of pool) if ((t.plays || 0) > plays) libraryRank += 1;
      if (libraryRank <= 50) {
        slides.push({
          label: `#${libraryRank}`,
          text: tr('entre as mais ouvidas da biblioteca', 'most played in your library'),
        });
      }
    }

    // 6. How you listen to it: to the end, halfway or skipping
    let completed = track.completedPlays ?? 0;
    let half = track.halfPlays ?? 0;
    let skipped = track.skipCount ?? 0;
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
    if (totalSessions > 0) {
      const completePct = Math.round((completed / totalSessions) * 100);
      const skipPct = Math.round((skipped / totalSessions) * 100);
      let habitText: string;
      if (skipped >= completed && skipped >= half && skipped > 0) {
        habitText =
          skipPct >= 75
            ? tr(
                `você quase sempre pula (${skipped}/${totalSessions})`,
                `you almost always skip (${skipped}/${totalSessions})`
              )
            : tr(`você costuma pular esta (${skipPct}%)`, `you often skip this one (${skipPct}%)`);
      } else if (half > completed && half >= skipped) {
        habitText = tr(
          `você costuma ouvir até a metade (${half}/${totalSessions})`,
          `you usually stop halfway (${half}/${totalSessions})`
        );
      } else {
        habitText = tr(
          `você ouve até o fim (${completePct}% das vezes)`,
          `you listen to the end (${completePct}% of the time)`
        );
      }
      slides.push({ label: tr('Hábito:', 'Habit:'), text: habitText });
    }

    // 7. The artist lately (rolling 7 days, said as such)
    const artistMins = Math.round(artistTotalSec / 60);
    let artistText: string | null = null;
    if (artistLast7 > artistPrev7 && artistPrev7 > 0) {
      const pctMore = Math.round(((artistLast7 - artistPrev7) / artistPrev7) * 100);
      artistText = tr(
        `${track.artist} · ${artistLast7}x em 7 dias (+${pctMore}%)`,
        `${track.artist} · ${artistLast7}x in 7 days (+${pctMore}%)`
      );
    } else if (artistLast7 > 0 && artistPrev7 === 0) {
      artistText = tr(
        `${track.artist} · ${artistLast7}x nos últimos 7 dias`,
        `${track.artist} · ${artistLast7}x in the last 7 days`
      );
    } else if (artistPrev7 > artistLast7) {
      artistText = tr(
        `${track.artist} · ${artistLast7}x em 7 dias (antes ${artistPrev7}x)`,
        `${track.artist} · ${artistLast7}x in 7 days (was ${artistPrev7}x)`
      );
    } else if (artistMins > 0) {
      artistText = tr(
        `${artistMins} min de ${track.artist} com você`,
        `${artistMins} min of ${track.artist} with you`
      );
    }
    if (artistText) slides.push({ label: tr('Artista:', 'Artist:'), text: artistText });

    // 8. Mood of the song (measured tempo when the audio was analyzed)
    const mood = classifyTrackMoodAndProfile({
      id: track.id,
      title: track.title,
      artist: track.artist,
      genre: track.genre,
      releaseYear: track.releaseYear,
      bpm: track.bpm,
    });
    const analysis = getCachedAudioAnalysis(track.id);
    const measuredBpm = analysis && (analysis.pulse ?? 50) >= 25 ? Math.round(analysis.bpm) : 0;
    slides.push({
      label: tr('Clima:', 'Mood:'),
      text: `${isEn ? MOOD_EN[mood.moodTag] : mood.moodTag.toLowerCase()}${
        measuredBpm ? ` · ${measuredBpm} BPM` : ''
      }`,
    });

    // 9. About the file
    const about = [
      track.genre,
      track.releaseYear >= 1900 ? String(track.releaseYear) : '',
      track.folderName ? tr(`pasta ${track.folderName}`, `folder ${track.folderName}`) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (about) slides.push({ label: tr('Sobre:', 'About:'), text: about });

    // 10. What plays next
    slides.push(
      nextTrack
        ? { label: tr('A seguir:', 'Up next:'), text: `${nextTrack.title} · ${nextTrack.artist}` }
        : { label: tr('Fila:', 'Queue:'), text: tr('única faixa na fila atual', 'only track in the queue') }
    );

    // 11. Time left (live) and lifetime plays
    slides.push({ label: tr('Restam', 'Left'), isRemaining: true });
    return slides;
  }, [queue, libraryTracks, track, events, nextTrack, tr, isEn]);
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
    if (rootDragClearTimerRef.current !== null) {
      window.clearTimeout(rootDragClearTimerRef.current);
      rootDragClearTimerRef.current = null;
    }
    setRootDraggingAttr(offsetY > 0 && !animate);
    if (offsetY === 0) {
      if (!animate || !el.style.transform) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        return;
      }
      el.style.transition =
        'transform 260ms cubic-bezier(0.22, 1.15, 0.36, 1), opacity 200ms ease-out';
      el.style.transform = 'translate3d(0px, 0px, 0px)';
      el.style.opacity = '1';
      rootDragClearTimerRef.current = window.setTimeout(() => {
        rootDragClearTimerRef.current = null;
        const node = playerRootRef.current;
        if (node && dragOffsetYRef.current === 0) {
          node.style.transition = '';
          node.style.transform = '';
          node.style.opacity = '';
        }
      }, 270);
      return;
    }
    el.style.transition = animate
      ? 'transform 260ms cubic-bezier(0.22, 1.15, 0.36, 1), opacity 200ms ease-out'
      : 'none';
    el.style.transform = `translate3d(0px, ${offsetY}px, 0px)`;
    el.style.opacity = String(Math.max(0.68, 1 - offsetY / 360));
  };

  const applyCoverDrag = (dx: number, animate: boolean) => {
    const el = coverDragRef.current;
    if (!el) return;
    if (coverDragClearTimerRef.current !== null) {
      window.clearTimeout(coverDragClearTimerRef.current);
      coverDragClearTimerRef.current = null;
    }
    setRootDraggingAttr(dx !== 0 && !animate);
    if (dx === 0) {
      if (!animate || !el.style.transform) {
        el.style.transition = '';
        el.style.transform = '';
        return;
      }
      el.style.transition = 'transform 240ms cubic-bezier(0.22, 1.2, 0.36, 1)';
      el.style.transform = 'translate3d(0px, 0px, 0px)';
      coverDragClearTimerRef.current = window.setTimeout(() => {
        coverDragClearTimerRef.current = null;
        const node = coverDragRef.current;
        if (node) {
          node.style.transition = '';
          node.style.transform = '';
        }
      }, 250);
      return;
    }
    el.style.transition = animate
      ? 'transform 240ms cubic-bezier(0.22, 1.2, 0.36, 1)'
      : 'none';
    const travel = 90;
    const visualX = travel * Math.tanh(dx / travel);
    el.style.transform = `translate3d(${visualX}px, 0px, 0px)`;
  };

  // Swipe-down gesture handlers (0 React re-renders during drag).
  // Inside the morph layer the finger drives the whole player→mini-player morph 1:1;
  // the legacy translate fallback only runs if the screen is rendered outside the layer.
  const morphDrag = usePlayerMorphDrag();
  const playerParked = usePlayerMorphParked();
  const morphDraggingRef = useRef(false);
  const dragSlopRef = useRef(0);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeIslandMode !== null) return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, [data-no-swipe="true"]')) return;
    dragStartYRef.current = e.clientY;
    dragStartXRef.current = e.clientX;
    dragOffsetYRef.current = 0;
    morphDraggingRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || dragStartXRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    const dx = Math.abs(e.clientX - dragStartXRef.current);

    if (morphDrag) {
      if (!morphDraggingRef.current) {
        if (dy > 10 && dy > dx * 1.15) {
          morphDraggingRef.current = true;
          // Start tracking from where the finger is now, so the sheet doesn't jump by the slop
          dragSlopRef.current = dy;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Synthetic events may not support pointer capture
          }
          setRootDraggingAttr(true);
          morphDrag.begin();
        } else {
          return;
        }
      }
      morphDrag.move(dy - dragSlopRef.current);
      return;
    }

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
    dragStartYRef.current = null;
    dragStartXRef.current = null;

    if (morphDrag) {
      if (morphDraggingRef.current) {
        morphDraggingRef.current = false;
        setRootDraggingAttr(false);
        morphDrag.end();
      }
      return;
    }

    const hadDrag = dragOffsetYRef.current > 0;
    const shouldDismiss = dragOffsetYRef.current >= 56;
    dragOffsetYRef.current = 0;
    if (hadDrag) {
      applyRootDrag(0, true);
    }
    if (shouldDismiss) {
      onBack();
    }
  };

  const ambientPalette = useCoverAmbientPalette(track.coverUrl, track.accentColor);
  const isLight = useIsLightTheme();

  // Live audio output device label (e.g. "Este dispositivo" or connected USB DAC / Bluetooth)
  const [outputDeviceLabel, setOutputDeviceLabel] = useState<string>(() => {
    const snap = soundEngine.getAudioPipelineSnapshot();
    const raw = snap?.deviceName?.trim();
    if (!raw || /^(device dac|speaker|builtin|built-in|default|android)/i.test(raw)) {
      return '';
    }
    return raw;
  });

  useEffect(() => {
    const syncDevice = () => {
      const snap = soundEngine.getAudioPipelineSnapshot();
      const raw = snap?.deviceName?.trim();
      if (!raw || /^(device dac|speaker|builtin|built-in|default|android)/i.test(raw)) {
        setOutputDeviceLabel('');
      } else {
        setOutputDeviceLabel(raw);
      }
    };
    syncDevice();
    return soundEngine.subscribe('pipeline', syncDevice);
  }, [track.id, hiResDirectMode]);

  const coverTitle = isLight ? ambientPalette.accentDark : ambientPalette.titleColor;
  const coverBright = isLight ? ambientPalette.accentDark : ambientPalette.accentBright;
  const coverSubtitle = isLight ? 'rgba(24, 24, 27, 0.64)' : ambientPalette.subtitleColor;
  const controlMuted = isLight ? 'rgba(24, 24, 27, 0.42)' : ambientPalette.controlMuted;
  const glassBtnBg = isLight ? 'rgba(255, 255, 255, 0.56)' : ambientPalette.glassBtnBg;

  const topPillText = isLight ? 'rgba(18, 22, 28, 0.88)' : ambientPalette.topPillText;
  const topHandleColor = isLight ? 'rgba(18, 22, 28, 0.25)' : ambientPalette.topHandleColor;

  return (
    <div
      ref={playerRootRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      // Only our own capture loss ends the drag: a child (the cover swipe) releasing its
      // capture when we take over bubbles here too, and used to cancel the gesture
      onLostPointerCapture={(e) => {
        if (e.target === e.currentTarget) handlePointerEnd();
      }}
      style={{
        touchAction: activeIslandMode !== null ? 'auto' : 'none',
        ['--player-accent' as string]: coverTitle,
        ['--player-accent-bright' as string]: coverBright,
      }}
      className="np-root relative h-full bg-transparent pt-[max(0.65rem,env(safe-area-inset-top))] pb-[calc(5.55rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between select-none"
    >
      {/* Foreground Content: deliberate 5-zone hierarchy (Header -> Hero Cover -> Meta+Progress+Slim Pill -> Transport -> Output) */}
      <div className="np-zones relative z-10 flex flex-col justify-between flex-1 min-h-0">
        {/* ZONE 1: Swipe Handle + Top Action Row */}
        <div className="np-head">
          <div className="flex justify-center pt-0.5">
            <div
              className="w-10 h-1 rounded-full transition-colors duration-300"
              style={{ backgroundColor: topHandleColor }}
            />
          </div>

          <header className="flex items-center justify-between gap-2">
            <PlayerUpNextPill
              duration={safeDuration}
              nextTrack={nextTrack}
              pillText={coverTitle}
              glassBg={glassBtnBg}
              onOpenLibrary={() => onNavigate({ type: 'library', initialTab: 'Músicas' })}
            />

            <div className="np-head-actions flex items-center shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('light');
                  onToggleIslandMode('pipeline');
                }}
                style={{
                  ['--glass-bg' as string]: glassBtnBg,
                  ['--glass-bg-light' as string]: glassBtnBg,
                  color: activeIslandMode === 'pipeline' ? coverBright : coverTitle,
                }}
                className="np-head-label np-head-text liquid-glass liquid-glass-pill rounded-full flex items-center justify-center transition-colors duration-300 font-normal tracking-wide"
                aria-label={tr('Motor de áudio e DAC', 'Audio engine & DAC')}
                title={tr('Sinal Hi-Res e DAC', 'Hi-Res Signal & DAC')}
              >
                <span>
                  {hiResDirectMode && qualityInfo.isHiRes ? 'Hi-Res' : 'PCM'}
                </span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.86 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('light');
                  onNavigate({ type: 'equalizer' });
                }}
                style={{
                  color: eqEnabled ? coverBright : topPillText,
                }}
                className="np-head-btn relative flex items-center justify-center transition-opacity duration-200 opacity-85 hover:opacity-100"
                aria-label={tr('Abrir equalizador', 'Open equalizer')}
                title={tr('Equalizador de áudio', 'Audio equalizer')}
              >
                <PlayerEqBarsIcon className="np-head-icon" />
                {eqEnabled && (
                  <span
                    className="absolute bottom-1 w-1 h-1 rounded-full"
                    style={{ backgroundColor: coverBright }}
                  />
                )}
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.86 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('light');
                  onToggleIslandMode('track-info');
                }}
                style={{
                  color: activeIslandMode === 'track-info' ? coverBright : topPillText,
                }}
                className="np-head-btn flex items-center justify-center transition-opacity duration-200 opacity-85 hover:opacity-100"
                aria-label="Mais opções da faixa"
                title="Dados da música"
              >
                <PlayerMoreDotsIcon className="np-head-icon" />
              </motion.button>
            </div>
          </header>
        </div>

        {/* ZONE 2: Hero Album Artwork — Balanced square proportion with soft elevation & bottom-left Lyrics trigger */}
        {/* Fixed gaps around the cover (see .np-spacer-*); leftover height goes below the controls */}
        <div className="np-spacer-top" aria-hidden="true" />
        <div className="np-cover relative">
          <div ref={coverDragRef} className="w-full h-full">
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
                  triggerHaptic('medium');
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
                    triggerHaptic('light');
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
                  : !isPlaying
                    ? 'scale3d(0.965, 0.965, 1)'
                    : undefined,
                transition: 'transform 220ms cubic-bezier(0.22, 1.15, 0.36, 1)',
              }}
              className="w-full h-full block text-left focus:outline-none select-none rounded-[var(--player-cover-radius,24px)]"
              aria-label="Deslize na capa para trocar de música ou segure para abrir opções"
            >
              <div
                data-morph-hero="true"
                className="drag-heavy-shadow player-cover-elevation w-full h-full rounded-[var(--player-cover-radius,24px)] overflow-hidden relative"
              >
                <CoverArt
                  src={track.coverUrl}
                  alt={track.title}
                  accentColor={track.accentColor}
                  sizeClass="w-full h-full"
                  roundedClass="rounded-[var(--player-cover-radius,24px)]"
                  eager
                  transitionMs={200}
                />
              </div>
            </div>
          </div>

          {/* Bottom-Left Floating Borderless Liquid Glass Lyrics Trigger on Album Art */}
          <motion.button
            type="button"
            data-no-swipe="true"
            whileTap={{ scale: 0.88 }}
            transition={springSnappy}
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              onToggleIslandMode('lyrics');
            }}
            style={
              activeIslandMode === 'lyrics'
                ? {
                    ['--glass-bg' as string]: 'rgba(18, 22, 30, 0.56)',
                    ['--glass-bg-light' as string]: 'rgba(255, 255, 255, 0.68)',
                    color: coverBright,
                  }
                : {
                    ['--glass-bg' as string]: 'rgba(24, 28, 34, 0.44)',
                    ['--glass-bg-light' as string]: 'rgba(255, 255, 255, 0.52)',
                    color: 'rgba(255, 255, 255, 0.92)',
                  }
            }
            className="liquid-glass liquid-glass-pill absolute bottom-3 left-3 z-20 w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-200"
            aria-label={tr('Abrir letras na ilha', 'Open lyrics in island')}
            title={
              track.lyrics.length > 0
                ? tr('Letra disponível', 'Lyrics available')
                : isFetchingLyrics
                  ? tr('Buscando letra...', 'Fetching lyrics...')
                  : tr('Buscar ou adicionar letra', 'Search or add lyrics')
            }
          >
            <PlayerLyricsLinesIcon className="w-[18px] h-[18px]" />
          </motion.button>
        </div>

        <div className="np-spacer-bottom" aria-hidden="true" />

        {/* ZONE 3 + 4 + 5: Lower Playback Stack with crisp hierarchical separation */}
        <div className="np-stack">
          {/* ZONE 3A: Track Title + Artist/Album + Bare [Favorite | Sleep Timer] */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onNavigate({ type: 'track-stats', trackId: track.id });
                }}
                className="transition-colors block max-w-full text-left"
                title="Abrir página da música"
              >
                <MarqueeText
                  as="span"
                  text={track.title}
                  className="np-title font-bold tracking-tight uppercase transition-colors duration-300"
                  style={{ color: coverTitle }}
                />
              </button>
              <div
                className="np-subtitle flex items-center gap-1 font-medium overflow-x-auto no-scrollbar whitespace-nowrap max-w-full mt-1 transition-colors duration-300"
                style={{ color: coverSubtitle }}
              >
                {trackArtists.map((artName, idx) => (
                  <span key={`${artName}-${idx}`} className="shrink-0">
                    {idx > 0 && <span className="opacity-60">, </span>}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onNavigate({ type: 'artist-detail', artistId: slugifyId('art', artName) });
                      }}
                      className="hover:opacity-100 transition-opacity"
                    >
                      {artName}
                    </button>
                  </span>
                ))}
                {track.album && (
                  <>
                    <span className="opacity-55 shrink-0"> - </span>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onNavigate({ type: 'album-detail', albumId: track.albumId });
                      }}
                      className="hover:opacity-100 transition-opacity uppercase shrink-0"
                    >
                      {track.album}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.84 }}
                animate={track.liked ? { scale: iconPopKeyframes } : { scale: 1 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic(track.liked ? 'selection' : 'pulse');
                  if (onToggleLike) {
                    onToggleLike(track.id);
                  } else {
                    onToggleIslandMode('track-info');
                  }
                }}
                style={{
                  color: track.liked ? coverBright : coverSubtitle,
                }}
                className="np-hit flex items-center justify-center transition-colors duration-200 hover:opacity-100"
                aria-label={
                  track.liked
                    ? tr('Remover dos favoritos', 'Remove from favorites')
                    : tr('Favoritar música', 'Favorite track')
                }
              >
                <Heart
                  className="np-icon"
                  fill={track.liked ? 'currentColor' : 'none'}
                />
              </motion.button>

              <PlayerSleepTimerButton
                isActivePanel={activeIslandMode === 'timer'}
                accentColor={coverBright}
                mutedColor={coverSubtitle}
                onToggle={() => {
                  triggerHaptic('light');
                  onToggleIslandMode('timer');
                }}
              />
            </div>
          </div>

          {/* ZONE 3B: Scrubber + Slim Technical Quality Pill */}
          <div className="space-y-2">
            <WavyPlayerScrubber
              trackId={track.id}
              duration={safeDuration}
              isPlaying={isPlaying}
              accentColor={coverBright}
              trackColor={ambientPalette.scrubberTrack}
              timeColor={coverSubtitle}
              isOccluded={activeIslandMode !== null || playerParked}
              onSeek={onSeek}
            />

            {/* Slim Technical Insights Pill + Lossless Wave Seal & GPU Shimmer */}
            <div className="np-pill-row flex justify-center">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setInfoModeIdx((prev) => (prev + 1) % infoSlides.length);
                }}
                style={{
                  ['--glass-bg' as string]: glassBtnBg,
                  ['--glass-bg-light' as string]: glassBtnBg,
                  color: coverTitle,
                }}
                className="np-pill press-spring liquid-glass liquid-glass-pill relative max-w-full px-3 py-0 rounded-full transition-[color,transform] duration-300 inline-flex items-center gap-1.5"
                title={tr('Toque para alternar informações da faixa', 'Tap to cycle track info')}
              >
                {/* GPU-accelerated shimmer sweep ONLY when playing a Lossless track */}
                {activeInfoSlide.isTechnical && qualityInfo.isLossless && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full overflow-hidden pointer-events-none"
                  >
                    <span className="lossless-shimmer-sheen" />
                  </span>
                )}

                {track.liked && !activeInfoSlide.isTechnical && (
                  <Heart
                    className="relative z-10 w-2.5 h-2.5 shrink-0"
                    style={{ color: coverBright }}
                    fill="currentColor"
                    aria-label={tr('Música amada', 'Loved track')}
                  />
                )}

                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={infoModeIdx}
                    initial={{ opacity: 0, y: 2 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -2 }}
                    transition={{ duration: 0.15 }}
                    className="np-pill-text relative z-10 flex items-center gap-1.5 font-mono leading-none tabular-nums truncate max-w-[305px]"
                  >
                    {activeInfoSlide.isTechnical ? (
                      <>
                        <span className="truncate">{activeInfoSlide.text}</span>
                        {qualityInfo.isLossless && (
                          <span
                            className="inline-flex items-center gap-1 font-mono font-semibold leading-none tracking-tight shrink-0"
                            style={{ color: coverBright }}
                          >
                            <span className="opacity-45">|</span>
                            <LosslessWaveIcon className="w-[16px] h-[10px] shrink-0" />
                            <span>{qualityInfo.isHiRes ? 'Hi-Res' : 'Lossless'}</span>
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        {activeInfoSlide.label && (
                          <strong className="font-bold mr-0.5">{activeInfoSlide.label}</strong>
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
          </div>

          {/* ZONE 4: Primary 5-Control Transport Row */}
          <div className="flex items-center justify-between px-0.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.85 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onToggleIslandMode('queue');
              }}
              style={{
                color: activeIslandMode === 'queue' ? coverBright : coverSubtitle,
              }}
              className="np-hit relative flex items-center justify-center transition-colors duration-200 hover:opacity-100"
              aria-label="Abrir fila de reprodução"
            >
              <PlayerQueueLinesIcon className="np-icon" />
              {activeIslandMode === 'queue' && (
                <span
                  className="absolute bottom-1.5 w-1 h-1 rounded-full"
                  style={{ backgroundColor: coverBright }}
                />
              )}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.84, x: -3 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                triggerPrev();
              }}
              style={{ color: controlMuted }}
              className="p-2 hover:opacity-100 transition-[color,opacity] duration-300"
              aria-label="Faixa anterior"
            >
              <PlayerRewindGlyph className="np-skip-glyph" />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.07 }}
              whileTap={{ scale: 0.86 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onTogglePlay();
              }}
              style={{ color: coverTitle }}
              className="np-play flex items-center justify-center transition-colors duration-300"
              aria-label={isPlaying ? 'Pausar' : 'Tocar'}
            >
              <motion.span
                key={isPlaying ? 'pause' : 'play'}
                initial={{ scale: 0.72, opacity: 0.45 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={springSnappy}
                className="w-full h-full inline-flex items-center justify-center"
              >
                <PlayerPlayPauseGlyph isPlaying={isPlaying} className="np-play-glyph" />
              </motion.span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.84, x: 3 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                triggerNext();
              }}
              style={{ color: controlMuted }}
              className="p-2 hover:opacity-100 transition-[color,opacity] duration-300"
              aria-label="Próxima faixa"
            >
              <PlayerFastForwardGlyph className="np-skip-glyph" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.85, rotate: 12 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('selection');
                onToggleShuffle();
              }}
              style={{
                color: repeatOne || shuffle ? coverBright : coverSubtitle,
              }}
              className="np-hit relative flex items-center justify-center transition-colors duration-200 hover:opacity-100"
              aria-label={
                repeatOne
                  ? tr('Repetir música atual', 'Repeat current track')
                  : shuffle
                    ? tr('Ordem aleatória ativa', 'Shuffle active')
                    : tr('Ativar ordem aleatória / repetir', 'Toggle shuffle / repeat')
              }
            >
              {repeatOne ? <Repeat1 className="np-icon" /> : <Shuffle className="np-icon" />}
              {(repeatOne || shuffle) && (
                <span
                  className="absolute bottom-1.5 w-1 h-1 rounded-full"
                  style={{ backgroundColor: coverBright }}
                />
              )}
            </motion.button>
          </div>

          {/* ZONE 5: Centered Audio Output Route Selector ("Este dispositivo") */}
          <div className="np-output-row flex justify-center">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onToggleIslandMode('pipeline');
              }}
              style={{ color: coverSubtitle }}
              className="np-output press-spring inline-flex items-center justify-center gap-1.5 font-mono font-medium tracking-wide px-3 py-1 hover:opacity-100 opacity-85 transition-opacity max-w-[240px]"
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0 opacity-85" />
              <span className="truncate">
                {outputDeviceLabel || tr('Este dispositivo', 'This device')}
              </span>
            </button>
          </div>
        </div>

        <div className="np-spacer-end" aria-hidden="true" />
      </div>
    </div>
  );
}
