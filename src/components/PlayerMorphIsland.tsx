import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Clock,
  Disc3,
  Equal,
  FileText,
  Heart,
  ImagePlus,
  ListPlus,
  Minus,
  Music2,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { optimizeCoverBlobToDataUrl } from '../audio/metadataParser';
import {
  formatSleepTimerBadge,
  setSleepTimerState,
  useSleepTimerState,
  type SleepTimerState,
} from '../audio/sleepTimerStore';
import { formatDuration } from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import type { AppScreen, Track } from '../types/music';
import { CoverArt } from './CoverArt';

export { formatSleepTimerBadge, type SleepTimerState };

export type PlayerIslandMode = null | 'queue' | 'timer' | 'track-info';

const TIMER_MINUTE_STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120] as const;

interface PlayerMorphIslandProps {
  mode: Exclude<PlayerIslandMode, null>;
  track: Track;
  queue: Track[];
  isPlaying: boolean;
  inPlaylist: boolean;
  onSelectTrack: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onTogglePlaylist: (trackId: string) => void;
  onUpdateTrackMeta: (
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
  ) => void;
  onDeleteTrack: (trackId: string) => void;
  onNavigate: (screen: AppScreen) => void;
  onClose: () => void;
}

function formatCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.ceil(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function TimerIslandPanel({
  isPlaying,
  onClose,
}: {
  isPlaying: boolean;
  onClose: () => void;
}) {
  const sleepTimer = useSleepTimerState();
  const [showTracksStepper, setShowTracksStepper] = useState(sleepTimer.mode === 'tracks');
  const [trackCountDraft, setTrackCountDraft] = useState(
    sleepTimer.mode === 'tracks' ? sleepTimer.remainingTracks : 3
  );

  // Scrubbable vertical-tick dial ref
  const dialRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingDialRef = useRef(false);

  useEffect(() => {
    if (sleepTimer.mode === 'tracks') {
      setTrackCountDraft(sleepTimer.remainingTracks);
    }
  }, [sleepTimer]);

  const activeMinuteStepIndex =
    sleepTimer.mode === 'minutes'
      ? Math.max(
          0,
          TIMER_MINUTE_STEPS.findIndex((m) => m === sleepTimer.minutes)
        )
      : 0;

  const selectDialMinutes = (minutes: number) => {
    setShowTracksStepper(false);
    setSleepTimerState({
      mode: 'minutes',
      minutes,
      remainingSec: minutes * 60,
    });
  };

  const pickDialFromClientX = (clientX: number) => {
    const el = dialRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.min(
      TIMER_MINUTE_STEPS.length - 1,
      Math.max(0, Math.round(ratio * (TIMER_MINUTE_STEPS.length - 1)))
    );
    selectDialMinutes(TIMER_MINUTE_STEPS[idx]);
  };

  const headlineText =
    sleepTimer.mode === 'minutes'
      ? isPlaying
        ? formatCountdown(sleepTimer.remainingSec)
        : `${sleepTimer.minutes} min`
      : sleepTimer.mode === 'end-of-track'
        ? 'Fim da música'
        : sleepTimer.mode === 'tracks'
          ? `${sleepTimer.remainingTracks} ${sleepTimer.remainingTracks === 1 ? 'faixa' : 'faixas'}`
          : 'Desativado';

  const activeDialMinutes =
    sleepTimer.mode === 'minutes' ? sleepTimer.minutes : TIMER_MINUTE_STEPS[0];

  return (
    <div className="px-5 pt-4 pb-2">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[18px] font-bold tracking-tight text-white">Temporizador</h3>

        <div className="flex items-center gap-2">
          {sleepTimer.mode !== 'off' && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                setShowTracksStepper(false);
                setSleepTimerState({ mode: 'off' });
              }}
              className="px-2.5 py-1 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-[11px] font-medium text-white/85"
            >
              Desativar
            </motion.button>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80"
            aria-label="Recolher temporizador"
          >
            <ChevronDown className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      {/* Center Readout */}
      <div className="mt-3 text-center">
        <p className="text-[24px] font-semibold tracking-tight text-white tabular-nums">
          {headlineText}
        </p>
        {sleepTimer.mode === 'minutes' && (
          <p className="text-[11px] text-white/50 mt-0.5">
            Pausa automática após {sleepTimer.minutes} min
          </p>
        )}
      </div>

      {/* Interactive Vertical-Tick Horizontal Ruler Dial */}
      <div className="mt-4 mb-4">
        <div
          ref={dialRef}
          onPointerDown={(e) => {
            isScrubbingDialRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            pickDialFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!isScrubbingDialRef.current) return;
            pickDialFromClientX(e.clientX);
          }}
          onPointerUp={() => {
            isScrubbingDialRef.current = false;
          }}
          onPointerCancel={() => {
            isScrubbingDialRef.current = false;
          }}
          className="relative flex items-end justify-between px-2 pt-2 pb-1 select-none touch-none cursor-ew-resize"
          role="slider"
          aria-label="Minutos do temporizador"
          aria-valuemin={5}
          aria-valuemax={120}
          aria-valuenow={activeDialMinutes}
        >
          {TIMER_MINUTE_STEPS.map((minutes, idx) => {
            const isSelected = sleepTimer.mode === 'minutes' && sleepTimer.minutes === minutes;
            const isPassed = sleepTimer.mode === 'minutes' && idx <= activeMinuteStepIndex;
            return (
              <button
                key={minutes}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectDialMinutes(minutes);
                }}
                className="flex flex-col items-center gap-1.5 py-1 px-1.5 group focus:outline-none"
                aria-label={`${minutes} minutos`}
              >
                <motion.span
                  animate={{
                    scaleY: isSelected ? 1 : 0.81,
                    opacity: isSelected ? 1 : isPassed ? 0.85 : 0.48,
                  }}
                  transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                  className={`timer-tick-bar block w-[3.5px] h-[42px] origin-bottom will-change-transform rounded-full transition-colors ${
                    isSelected
                      ? 'timer-tick-active bg-white shadow-[0_0_12px_rgba(255,255,255,0.45)]'
                      : 'bg-white/75 group-hover:bg-white'
                  }`}
                />
                <span
                  className={`font-mono text-[10px] tabular-nums transition-opacity ${
                    isSelected
                      ? 'text-white font-semibold opacity-100'
                      : idx === 0 || idx === TIMER_MINUTE_STEPS.length - 1
                        ? 'text-white/45 opacity-80'
                        : 'text-white/45 opacity-0 group-hover:opacity-80'
                  }`}
                >
                  {minutes}m
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Track Count Stepper when "Definir faixas" is open */}
      {showTracksStepper && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-3 px-3.5 py-2.5 rounded-2xl bg-white/[0.08] border border-white/[0.08] flex items-center justify-between"
        >
          <span className="text-xs font-medium text-white/80">Parar após</span>
          <div className="flex items-center gap-3">
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              onClick={() => {
                const next = Math.max(1, trackCountDraft - 1);
                setTrackCountDraft(next);
                setSleepTimerState({ mode: 'tracks', remainingTracks: next });
              }}
              className="w-7 h-7 rounded-full bg-white/[0.12] flex items-center justify-center text-white"
              aria-label="Menos faixas"
            >
              <Minus className="w-3.5 h-3.5" />
            </motion.button>
            <span className="font-mono text-sm font-semibold text-white min-w-[64px] text-center tabular-nums">
              {trackCountDraft} {trackCountDraft === 1 ? 'faixa' : 'faixas'}
            </span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              onClick={() => {
                const next = Math.min(20, trackCountDraft + 1);
                setTrackCountDraft(next);
                setSleepTimerState({ mode: 'tracks', remainingTracks: next });
              }}
              className="w-7 h-7 rounded-full bg-white/[0.12] flex items-center justify-center text-white"
              aria-label="Mais faixas"
            >
              <Plus className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        </motion.div>
      )}

      {/* Two Frosted Pill Buttons matching right phone mockup */}
      <div className="grid grid-cols-2 gap-2.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          onClick={() => {
            setShowTracksStepper(false);
            setSleepTimerState(
              sleepTimer.mode === 'end-of-track'
                ? { mode: 'off' }
                : { mode: 'end-of-track' }
            );
          }}
          className={`py-2.5 px-3 rounded-full text-[12.5px] font-semibold transition-colors border ${
            sleepTimer.mode === 'end-of-track'
              ? 'bg-[#7C6CF6] border-[#7C6CF6] text-white'
              : 'player-morph-pill bg-white/[0.13] hover:bg-white/[0.2] border-white/[0.08] text-white/90'
          }`}
        >
          Fim da música
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          onClick={() => {
            const willShow = !showTracksStepper || sleepTimer.mode !== 'tracks';
            setShowTracksStepper(willShow);
            if (willShow) {
              setSleepTimerState({ mode: 'tracks', remainingTracks: trackCountDraft });
            }
          }}
          className={`py-2.5 px-3 rounded-full text-[12.5px] font-semibold transition-colors border ${
            sleepTimer.mode === 'tracks'
              ? 'bg-[#7C6CF6] border-[#7C6CF6] text-white'
              : 'player-morph-pill bg-white/[0.13] hover:bg-white/[0.2] border-white/[0.08] text-white/90'
          }`}
        >
          Definir faixas
        </motion.button>
      </div>

      <div className="mt-3.5 mx-0 h-px bg-white/[0.08]" />
    </div>
  );
}

export function PlayerMorphIsland({
  mode,
  track,
  queue,
  isPlaying,
  inPlaylist,
  onSelectTrack,
  onToggleLike,
  onTogglePlaylist,
  onUpdateTrackMeta,
  onDeleteTrack,
  onNavigate,
  onClose,
}: PlayerMorphIslandProps) {
  const [tagViewOpen, setTagViewOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Editable tag draft state for "Detalhes"
  const [tagTitle, setTagTitle] = useState(track.title);
  const [tagArtist, setTagArtist] = useState(track.artist);
  const [tagAlbum, setTagAlbum] = useState(track.album);
  const [tagGenre, setTagGenre] = useState(track.genre);
  const [tagYear, setTagYear] = useState(
    track.releaseYear >= 1900 ? String(track.releaseYear) : ''
  );
  const [tagCoverUrl, setTagCoverUrl] = useState(track.coverUrl);
  const [applyCoverToAlbum, setApplyCoverToAlbum] = useState(true);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(tagViewOpen, () => setTagViewOpen(false));

  const [queueExpanded, setQueueExpanded] = useState(false);
  const [queueWindow, setQueueWindow] = useState<{ start: number; end: number }>({
    start: 0,
    end: 80,
  });

  useEffect(() => {
    setTagViewOpen(false);
    setConfirmDelete(false);
    setQueueExpanded(false);
    setTagTitle(track.title);
    setTagArtist(track.artist);
    setTagAlbum(track.album);
    setTagGenre(track.genre);
    setTagYear(track.releaseYear >= 1900 ? String(track.releaseYear) : '');
    setTagCoverUrl(track.coverUrl);
    setApplyCoverToAlbum(true);
  }, [
    track.id,
    track.title,
    track.artist,
    track.album,
    track.genre,
    track.releaseYear,
    track.coverUrl,
    mode,
  ]);

  useEffect(() => {
    if (mode !== 'queue') return;
    const idx = Math.max(
      0,
      queue.findIndex((item) => item.id === track.id)
    );
    const start = Math.max(0, idx - 15);
    const end = Math.min(queue.length, Math.max(start + 80, idx + 65));
    setQueueWindow({ start, end });
  }, [mode, track.id, queue.length]);

  const handleCoverPick = async (file: File) => {
    const optimized = await optimizeCoverBlobToDataUrl(file);
    if (optimized) {
      setTagCoverUrl(optimized);
    }
  };

  const handleSaveInlineTags = () => {
    const parsedYear = Number(tagYear);
    const coverChanged = tagCoverUrl !== track.coverUrl;
    onUpdateTrackMeta(track.id, {
      title: tagTitle.trim() || track.title,
      artist: tagArtist.trim() || 'Artista desconhecido',
      album: tagAlbum.trim() || 'Single',
      genre: tagGenre.trim() || 'Alternativo',
      releaseYear:
        Number.isFinite(parsedYear) && parsedYear >= 1950 && parsedYear <= 2030
          ? parsedYear
          : track.releaseYear,
      coverUrl: coverChanged ? tagCoverUrl : undefined,
      applyCoverToAlbum: coverChanged && applyCoverToAlbum,
    });
    setTagViewOpen(false);
  };

  const activeQualityTag = (track.qualityLine || 'AUDIO').split('·')[0].trim();

  // ---------------------------------------------------------------------------
  // MODE 1: FILA (Queue) — 3-track "A seguir" preview with bottom fade + expand
  // ---------------------------------------------------------------------------
  if (mode === 'queue') {
    const activeIdx = Math.max(
      0,
      queue.findIndex((item) => item.id === track.id)
    );
    const upNextAll = queue.slice(activeIdx + 1);
    const hasMoreUpNext = upNextAll.length > 3;
    const previewUpNext = queueExpanded ? upNextAll : upNextAll.slice(0, 3);

    const safeStart = Math.min(queueWindow.start, Math.max(0, queue.length - 1));
    const safeEnd = Math.min(queue.length, Math.max(queueWindow.end, safeStart + 1));
    const expandedQueueSlice = queue.slice(safeStart, safeEnd);

    const renderQueueRow = (item: Track, isCurrent: boolean) => {
      const itemFormat = (item.qualityLine || '').split('·')[0].trim();
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelectTrack(item)}
          className={`queue-row-opt w-full flex items-center gap-3 px-2.5 py-2 rounded-2xl text-left transition-colors active:scale-[0.985] ${
            isCurrent
              ? 'player-morph-row-active bg-white/[0.14] border border-white/[0.12]'
              : 'hover:bg-white/[0.07] border border-transparent'
          }`}
        >
          <CoverArt
            src={item.coverUrl}
            alt={item.title}
            accentColor={item.accentColor}
            sizeClass="w-10 h-10"
            roundedClass="rounded-[10px]"
            isPlaying={isCurrent && isPlaying}
            showEqualizer={isCurrent && isPlaying}
          />

          <div className="min-w-0 flex-1">
            <p
              className={`text-[13.5px] font-semibold leading-tight truncate ${
                isCurrent ? 'text-white' : 'text-white/90'
              }`}
            >
              {item.title}
            </p>
            <p className="text-[11.5px] text-white/55 truncate mt-0.5">{item.artist}</p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right leading-tight">
              {itemFormat && (
                <p className="font-mono text-[9px] uppercase tracking-wider text-white/40">
                  {itemFormat}
                </p>
              )}
              <p className="font-mono text-[11px] text-white/65 tabular-nums">
                {formatDuration(item.durationSec)}
              </p>
            </div>
            <Equal className="w-3.5 h-3.5 text-white/35 shrink-0" />
          </div>
        </button>
      );
    };

    return (
      <div className="px-4 pt-4 pb-2 flex flex-col max-h-[58vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 px-0.5 shrink-0">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h3 className="text-[19px] font-bold tracking-tight text-white">Fila</h3>
            <span className="text-[11px] font-medium text-white/55 truncate">
              {queue.length === 1 ? '1 faixa na fila' : `${queue.length} faixas · #${activeIdx + 1}`}
            </span>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 shrink-0"
            aria-label="Recolher fila"
          >
            <ChevronDown className="w-4 h-4" />
          </motion.button>
        </div>

        {/* Scrollable Queue: Compact 3-track "A seguir" preview with bottom fade OR full expanded queue */}
        <div className="overflow-y-auto no-scrollbar space-y-1.5 pr-0.5 pb-1">
          {!queueExpanded ? (
            <>
              {queue[activeIdx] && renderQueueRow(queue[activeIdx], true)}

              {previewUpNext.length > 0 && (
                <div className="pt-1.5">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45 px-2 pb-1.5">
                    A seguir ({upNextAll.length})
                  </p>
                  <div className="relative">
                    <div className="space-y-1">
                      {previewUpNext.map((item) => renderQueueRow(item, false))}
                    </div>
                    {hasMoreUpNext && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#11121B] via-[#11121B]/75 to-transparent rounded-b-2xl"
                      />
                    )}
                  </div>
                </div>
              )}

              {(hasMoreUpNext || activeIdx > 0) && (
                <button
                  type="button"
                  onClick={() => setQueueExpanded(true)}
                  className="w-full py-2 mt-1 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#C6BCFF] hover:text-white transition-colors"
                >
                  Mostrar mais
                  {upNextAll.length > 3 ? ` (+${upNextAll.length - 3} na fila)` : ''}
                </button>
              )}
            </>
          ) : (
            <>
              {safeStart > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setQueueWindow((prev) => ({
                      start: Math.max(0, prev.start - 60),
                      end: prev.end,
                    }))
                  }
                  className="w-full py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-[11px] font-medium text-white/75 transition-colors"
                >
                  Carregar {Math.min(60, safeStart)} faixas anteriores
                </button>
              )}

              {expandedQueueSlice.map((item) => renderQueueRow(item, item.id === track.id))}

              {safeEnd < queue.length && (
                <button
                  type="button"
                  onClick={() =>
                    setQueueWindow((prev) => ({
                      start: prev.start,
                      end: Math.min(queue.length, prev.end + 80),
                    }))
                  }
                  className="w-full py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-[11px] font-medium text-white/75 transition-colors"
                >
                  Carregar mais ({queue.length - safeEnd} restantes)
                </button>
              )}

              <button
                type="button"
                onClick={() => setQueueExpanded(false)}
                className="w-full py-2 mt-1 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-white/75 hover:text-white transition-colors"
              >
                Mostrar menos
              </button>
            </>
          )}
        </div>

        <div className="mt-2 mx-1 h-px bg-white/[0.08] shrink-0" />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 2: TEMPORIZADOR (Sleep Timer) — Isolated subscriber to sleepTimerStore
  // ---------------------------------------------------------------------------
  if (mode === 'timer') {
    return <TimerIslandPanel isPlaying={isPlaying} onClose={onClose} />;
  }

  // ---------------------------------------------------------------------------
  // MODE 3: DADOS DA MÚSICA (Album Cover Click) — Matches second attached mockup
  // ---------------------------------------------------------------------------
  return (
    <div className="px-5 pt-4 pb-2 flex flex-col max-h-[60vh]">
      {/* Title Header */}
      <div className="flex items-center justify-between gap-2 pb-3 shrink-0">
        <h3 className="text-[19px] font-bold tracking-tight text-white">Dados da música</h3>
        <motion.button
          type="button"
          whileTap={{ scale: 0.86 }}
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80"
          aria-label="Recolher dados da música"
        >
          <ChevronDown className="w-4 h-4" />
        </motion.button>
      </div>

      {/* Track Mini Header: Cover + Title + Artist/Album + Duration + Like */}
      <div className="flex items-center gap-3.5 pb-3.5 border-b border-white/[0.09] shrink-0">
        <CoverArt
          src={track.coverUrl}
          alt={track.title}
          accentColor={track.accentColor}
          sizeClass="w-13 h-13"
          roundedClass="rounded-[12px]"
        />
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-bold text-white leading-tight truncate">{track.title}</p>
          <p className="text-[12px] text-white/65 truncate mt-0.5">
            {track.artist} · {track.album}
          </p>
          <div className="flex items-center gap-1.5 mt-1 text-[11px] font-mono text-white/55 tabular-nums">
            <Clock className="w-3 h-3 text-white/50 shrink-0" />
            <span>{formatDuration(track.durationSec)}</span>
            {activeQualityTag && (
              <>
                <span className="text-white/30">·</span>
                <span className="uppercase">{activeQualityTag}</span>
              </>
            )}
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.82 }}
          onClick={() => onToggleLike(track.id)}
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            track.liked
              ? 'bg-[#E87564]/20 text-[#E87564]'
              : 'bg-white/[0.08] hover:bg-white/[0.14] text-white/75'
          }`}
          aria-label={track.liked ? 'Remover dos favoritos' : 'Favoritar música'}
        >
          <Heart className="w-4 h-4" fill={track.liked ? 'currentColor' : 'none'} />
        </motion.button>
      </div>

      {/* Body: Primary Vertical List + 2x2 Grid OR Inline Tag Editor */}
      {!tagViewOpen ? (
        <div className="overflow-y-auto no-scrollbar pt-2 pb-1 space-y-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate({ type: 'track-stats', trackId: track.id });
            }}
            className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
          >
            <Music2 className="w-4 h-4 text-[#A599FF] shrink-0" />
            <span className="text-[14.5px] font-medium text-white/95 truncate">Ir para música</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate({ type: 'artist-detail', artistId: track.artistId });
            }}
            className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
          >
            <User className="w-4 h-4 text-[#5EE0B5] shrink-0" />
            <span className="text-[14.5px] font-medium text-white/95 truncate">Artista</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate({ type: 'album-detail', albumId: track.albumId });
            }}
            className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
          >
            <Disc3 className="w-4 h-4 text-[#7C6CF6] shrink-0" />
            <span className="text-[14.5px] font-medium text-white/95 truncate">Álbum</span>
          </button>

          <button
            type="button"
            onClick={() => onTogglePlaylist(track.id)}
            className="w-full flex items-center justify-between gap-3 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
          >
            <span className="flex items-center gap-3 min-w-0">
              <ListPlus
                className={`w-4 h-4 shrink-0 ${inPlaylist ? 'text-[#5EE0B5]' : 'text-white/75'}`}
              />
              <span className="text-[14.5px] font-medium text-white/95 truncate">
                {inPlaylist ? 'Na lista de reprodução' : 'Adicionar à lista de reprodução'}
              </span>
            </span>
            {inPlaylist && <Check className="w-4 h-4 text-[#5EE0B5] shrink-0" />}
          </button>

          {/* 2x2 Secondary Action Grid matching mockup */}
          <div className="pt-2.5 mt-1.5 border-t border-white/[0.09] grid grid-cols-2 gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate({
                  type: 'library',
                  initialTab: 'Gêneros',
                  genreFilter: track.genre,
                });
              }}
              className="flex items-center gap-2.5 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
            >
              <Sparkles className="w-4 h-4 text-white/65 shrink-0" />
              <span className="text-[14px] font-medium text-white/90 truncate">Gêneros</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate({ type: 'lyrics', trackId: track.id });
              }}
              className="flex items-center gap-2.5 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
            >
              <FileText className="w-4 h-4 text-white/65 shrink-0" />
              <span className="text-[14px] font-medium text-white/90 truncate">Letras</span>
            </button>

            <button
              type="button"
              onClick={() => setTagViewOpen(true)}
              className="flex items-center gap-2.5 px-2 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4 text-white/65 shrink-0" />
              <span className="text-[14px] font-medium text-white/90 truncate">Detalhes</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                onClose();
                onDeleteTrack(track.id);
                if (queue.length <= 1) {
                  onNavigate({ type: 'library', initialTab: 'Músicas' });
                }
              }}
              className={`flex items-center gap-2.5 px-2 py-2.5 rounded-xl text-left transition-colors ${
                confirmDelete
                  ? 'bg-[#E87564]/20 text-[#FF9B8C]'
                  : 'hover:bg-[#E87564]/15 text-[#E87564]'
              }`}
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span className="text-[14px] font-medium truncate">
                {confirmDelete ? 'Confirmar?' : 'Excluir'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-3 pb-1 space-y-2.5 overflow-y-auto no-scrollbar">
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleCoverPick(f);
              e.target.value = '';
            }}
          />
          <div className="flex items-center gap-3 bg-white/[0.05] border border-white/10 rounded-xl p-2">
            <CoverArt
              src={tagCoverUrl}
              alt={tagTitle || track.title}
              accentColor={track.accentColor}
              sizeClass="w-11 h-11"
              roundedClass="rounded-lg"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1F1D3A] hover:bg-[#7C6CF6] text-[11px] font-medium text-[#C8C0FF] hover:text-white transition-colors"
              >
                <ImagePlus className="w-3 h-3" />
                <span>Alterar capa</span>
              </button>
              <label className="flex items-center gap-1.5 text-[10px] text-white/60 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyCoverToAlbum}
                  onChange={(e) => setApplyCoverToAlbum(e.target.checked)}
                  className="accent-[#7C6CF6] rounded"
                />
                <span>Aplicar a todo o álbum</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={tagTitle}
              onChange={(e) => setTagTitle(e.target.value)}
              placeholder="Título"
              className="col-span-2 bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
            />
            <input
              type="text"
              value={tagArtist}
              onChange={(e) => setTagArtist(e.target.value)}
              placeholder="Artista"
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
            />
            <input
              type="text"
              value={tagAlbum}
              onChange={(e) => setTagAlbum(e.target.value)}
              placeholder="Álbum"
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
            />
            <input
              type="text"
              value={tagGenre}
              onChange={(e) => setTagGenre(e.target.value)}
              placeholder="Gênero"
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
            />
            <input
              type="number"
              value={tagYear}
              onChange={(e) => setTagYear(e.target.value)}
              placeholder="Ano"
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white focus:border-[#7C6CF6] focus:outline-none"
            />
          </div>
          <p className="font-mono text-[10.5px] text-white/55 truncate">
            {track.qualityLine} · {formatDuration(track.durationSec)}
          </p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setTagViewOpen(false)}
              className="px-3.5 py-2 rounded-full bg-white/[0.1] text-xs font-medium text-white/85 hover:text-white"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={handleSaveInlineTags}
              className="px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
            >
              Salvar detalhes
            </button>
          </div>
        </div>
      )}

      <div className="mt-2.5 mx-0 h-px bg-white/[0.08] shrink-0" />
    </div>
  );
}
