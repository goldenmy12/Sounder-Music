import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { animate, motion, useMotionValue, type PanInfo } from 'motion/react';
import {
  AudioWaveform,
  BookOpen,
  Check,
  ChevronDown,
  CloudDownload,
  Cpu,
  Disc3,
  Equal,
  FileText,
  Gauge,
  Headphones,
  Heart,
  ImagePlus,
  Languages,
  ListMusic,
  ListPlus,
  Loader2,
  Minus,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Upload,
  Usb,
  User,
  WifiOff,
} from 'lucide-react';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import { useIsLightTheme, type CoverAmbientPalette } from '../audio/coverPalette';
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
import {
  getCachedLyricsTranslationSync,
  translateLyricsLive,
} from '../audio/lyricsTranslateStore';
import { optimizeCoverBlobToDataUrl } from '../audio/metadataParser';
import type { NativeAudioPipelineInfo } from '../audio/nativeBridge';
import {
  formatSleepTimerBadge,
  setSleepTimerState,
  useSleepTimerState,
  type SleepTimerState,
} from '../audio/sleepTimerStore';
import { soundEngine } from '../audio/soundEngine';
import {
  fetchOnlineCoverAsDataUrl,
  searchOnlineTrackMetadata,
  type OnlineMetadataCandidate,
} from '../audio/trackEnrichmentStore';
import { formatDuration } from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';
import { TrackQualityPill } from './AudioQualityBadge';
import type { AppScreen, DiaryEntry, DiaryMood, LyricLine, Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { springSheet } from '../utils/motion';
import { CoverArt } from './CoverArt';
import { MarqueeText } from './MarqueeText';

export { formatSleepTimerBadge, type SleepTimerState };

export type PlayerIslandMode = null | 'queue' | 'timer' | 'track-info' | 'lyrics' | 'diary' | 'pipeline';

const TIMER_MINUTE_STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120] as const;
const LYRICS_SPEED_PRESETS = [0.9, 0.95, 1.0, 1.05, 1.1] as const;
const DIARY_MOOD_OPTIONS: DiaryMood[] = ['Nostálgico', 'Calmo', 'Melancólico', 'Energético'];

interface PlayerMorphIslandProps {
  mode: Exclude<PlayerIslandMode, null>;
  track: Track;
  queue: Track[];
  isPlaying: boolean;
  inPlaylist: boolean;
  isFetchingLyrics?: boolean;
  hiResDirectMode?: boolean;
  ambientPalette?: CoverAmbientPalette;
  onToggleHiResDirectMode?: (enabled: boolean) => void;
  onSelectTrack: (track: Track) => void;
  onTogglePlay?: () => void;
  onSeek?: (sec: number) => void;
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
      applyMetadataToAlbum?: boolean;
    }
  ) => void;
  onSaveLyrics?: (
    trackId: string,
    rawText: string,
    source?: CachedLyricsRecord['source']
  ) => void;
  onAutoFetchLyrics?: (track: Track, forceRefresh?: boolean) => Promise<boolean>;
  onSaveDiary?: (entry: Omit<DiaryEntry, 'id'>) => void;
  onDeleteTrack: (trackId: string) => void;
  onQueueTrackNext?: (track: Track) => void;
  onAddToQueueEnd?: (track: Track) => void;
  onMoveQueueTrack?: (trackId: string, toIndex: number) => void;
  onSwitchMode?: (mode: Exclude<PlayerIslandMode, null>) => void;
  onNavigate: (screen: AppScreen) => void;
  onClose: () => void;
  onDragStateChange?: (dragging: boolean) => void;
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

function formatKhz(hz: number): string {
  if (!hz || hz <= 0) return '44.1 kHz';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${Number(khz.toFixed(1))} kHz`;
}

function PipelineIslandPanel({
  track,
  hiResDirectMode,
  onToggleHiResDirectMode,
  onClose,
}: {
  track: Track;
  hiResDirectMode: boolean;
  onToggleHiResDirectMode?: (enabled: boolean) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [pipeline, setPipeline] = useState<NativeAudioPipelineInfo | null>(() =>
    soundEngine.getAudioPipelineSnapshot()
  );

  useEffect(() => {
    setPipeline(soundEngine.getAudioPipelineSnapshot());
    void soundEngine.refreshNativePipelineStatus().then((res) => {
      if (res) setPipeline(res);
    });
    const unsubPipeline = soundEngine.subscribe('pipeline', () => {
      setPipeline(soundEngine.getAudioPipelineSnapshot());
    });
    const unsubPlay = soundEngine.subscribe('playstate', () => {
      void soundEngine.refreshNativePipelineStatus().then((res) => {
        if (res) setPipeline(res);
      });
    });
    return () => {
      unsubPipeline();
      unsubPlay();
    };
  }, [track.id, hiResDirectMode]);

  const info = pipeline ?? soundEngine.getAudioPipelineSnapshot();
  const score = Math.max(0, Math.min(100, Math.round(info?.fidelityScore ?? (hiResDirectMode ? 100 : 86))));
  const formatLabel = (info?.format ?? track.formatLabel ?? 'AUDIO').toUpperCase();
  const bitDepth = info?.bitDepth ?? track.bitDepth ?? 16;
  const sampleRateHz = info?.sampleRateHz ?? track.sampleRateHz ?? 44100;
  const outputSampleRateHz = info?.outputSampleRateHz ?? sampleRateHz;
  const bitrateKbps = info?.bitrateKbps ?? track.bitrateKbps ?? 0;
  const pcmDataRateKbps =
    info?.pcmDataRateKbps ?? Math.round((sampleRateHz * bitDepth * (info?.channelCount ?? track.channels ?? 2)) / 1000);
  const channels = info?.channels ?? ((track.channels ?? 2) === 1 ? 'Mono' : 'Stereo');
  const decoderName = info?.decoderName ?? 'android.media.AudioTrack';
  const outputRoute = info?.outputRoute ?? (hiResDirectMode ? 'Direct AudioTrack' : 'WebAudio Mixer');
  const deviceName = info?.deviceName ?? 'Device DAC';
  const isBitPerfect = Boolean(info?.isBitPerfect);
  const isUsb = outputRoute.toLowerCase().includes('usb');
  const isHiResOrLossless =
    formatLabel === 'FLAC' ||
    formatLabel === 'WAV' ||
    formatLabel === 'ALAC' ||
    formatLabel === 'AIFF' ||
    bitDepth >= 24 ||
    sampleRateHz > 48000;

  return (
    <div className="px-4 pt-4 pb-2 flex flex-col max-h-[58vh]">
      {/* Header matching Fila / Temporizador */}
      <div className="flex items-center justify-between gap-2 pb-3 px-0.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-[19px] font-bold tracking-tight text-white">
            {tr('Motor de Áudio', 'Audio Engine')}
          </h3>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 inline-flex items-center gap-1 ${
              isBitPerfect
                ? 'bg-white/[0.16] border-white/35 text-white'
                : 'bg-white/[0.08] border-white/15 text-zinc-300'
            }`}
          >
            {isUsb ? <Usb className="w-2.5 h-2.5" /> : <Headphones className="w-2.5 h-2.5" />}
            <span>{isBitPerfect ? `Bit-Perfect · ${score}%` : `${score}%`}</span>
          </span>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.86 }}
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 shrink-0"
          aria-label={tr('Recolher motor de áudio', 'Collapse audio engine')}
        >
          <ChevronDown className="w-4 h-4" />
        </motion.button>
      </div>

      {/* Scrollable Sounder Native Cards */}
      <div className="overflow-y-auto no-scrollbar space-y-2.5 pr-0.5 pb-1">
        {/* Signal Chain Flow Pill */}
        <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
              {tr('Caminho do sinal', 'Signal path')}
            </span>
            <span
              className={`text-[11px] font-mono font-semibold ${
                isBitPerfect ? 'text-white' : 'text-zinc-300'
              }`}
            >
              {outputRoute}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 items-center text-center">
            <div className="rounded-xl bg-white/[0.05] px-2 py-1.5 min-w-0">
              <div className="flex items-center justify-center gap-1 text-[9.5px] text-white/45 uppercase">
                <Disc3 className="w-2.5 h-2.5 shrink-0" />
                <span>{tr('Arquivo', 'Source')}</span>
              </div>
              <p className="font-mono text-[11px] font-semibold text-white truncate mt-0.5">
                {formatLabel} {bitDepth}b
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.05] px-2 py-1.5 min-w-0">
              <div className="flex items-center justify-center gap-1 text-[9.5px] text-white/45 uppercase">
                <Cpu className="w-2.5 h-2.5 shrink-0" />
                <span>Codec</span>
              </div>
              <p className="font-mono text-[11px] font-semibold text-zinc-200 truncate mt-0.5">
                {decoderName.replace(/^c2\.android\./, '').replace(/\.decoder$/, '')}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.05] px-2 py-1.5 min-w-0">
              <div className="flex items-center justify-center gap-1 text-[9.5px] text-white/45 uppercase">
                <AudioWaveform className="w-2.5 h-2.5 shrink-0" />
                <span>{tr('Saída', 'Output')}</span>
              </div>
              <p
                className={`font-mono text-[11px] font-semibold truncate mt-0.5 ${
                  isBitPerfect ? 'text-white' : 'text-zinc-300'
                }`}
              >
                {formatKhz(outputSampleRateHz)}
              </p>
            </div>
          </div>
        </div>

        {/* Spec Breakdown Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2">
            <p className="text-[11px] text-white/45">{tr('Formato & Bits', 'Format & Depth')}</p>
            <p
              className={`font-mono text-[11.5px] font-semibold mt-0.5 truncate ${
                isHiResOrLossless ? 'text-white' : 'text-white/90'
              }`}
            >
              {formatLabel} · {bitDepth}-bit
            </p>
          </div>
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2">
            <p className="text-[11px] text-white/45">{tr('Taxa de Amostragem', 'Sample Rate')}</p>
            <p className="font-mono text-[11.5px] font-semibold text-white/90 mt-0.5 truncate">
              {formatKhz(sampleRateHz)}
            </p>
          </div>
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2">
            <p className="text-[11px] text-white/45">{tr('Fluxo PCM', 'PCM Data Rate')}</p>
            <p className="font-mono text-[11.5px] font-semibold text-white/90 mt-0.5 truncate">
              {pcmDataRateKbps.toLocaleString()} kbps
            </p>
          </div>
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2">
            <p className="text-[11px] text-white/45">{tr('Canais & Bitrate', 'Channels & Bitrate')}</p>
            <p className="font-mono text-[11.5px] font-semibold text-white/90 mt-0.5 truncate">
              {channels} · {bitrateKbps > 0 ? `${bitrateKbps}k` : 'VBR'}
            </p>
          </div>
          <div className="col-span-2 rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-white/50 shrink-0">
              {tr('Dispositivo DAC', 'Output DAC')}
            </span>
            <span className="font-mono text-[11px] font-medium text-white/85 truncate">
              {deviceName}
            </span>
          </div>
        </div>

        {/* Direct PCM Compatibility Switch */}
        {onToggleHiResDirectMode && (
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <AudioWaveform className="w-3.5 h-3.5 text-white shrink-0" />
                <span>{tr('Hi-Res Direct PCM', 'Hi-Res Direct PCM')}</span>
              </p>
              <p className="text-[11px] text-white/50 mt-0.5 leading-snug">
                {hiResDirectMode
                  ? tr(
                      'Decodificação nativa sem compressão direto para o AudioTrack.',
                      'Native lossless decode directly to AudioTrack without resampling.'
                    )
                  : tr(
                      'Usando mixer padrão do WebView (reamostrado).',
                      'Using standard WebView audio mixer (resampled).'
                    )}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hiResDirectMode}
              onClick={() => onToggleHiResDirectMode(!hiResDirectMode)}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                hiResDirectMode ? 'bg-white' : 'bg-[#1D1D22]'
              }`}
              aria-label={tr('Alternar Direct PCM', 'Toggle Direct PCM')}
            >
              <span
                className={`block w-5 h-5 rounded-full shadow transition-transform ${
                  hiResDirectMode ? 'translate-x-5 bg-black' : 'translate-x-0 bg-zinc-400'
                }`}
              />
            </button>
          </div>
        )}
      </div>

      <div className="mt-2 mx-1 h-px bg-white/[0.08] shrink-0" />
    </div>
  );
}

function TimerIslandPanel({
  isPlaying,
  onClose,
}: {
  isPlaying: boolean;
  onClose: () => void;
}) {
  const { tr } = useI18n();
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

  const lastDialMinRef = useRef<number | null>(null);

  const selectDialMinutes = (minutes: number) => {
    if (lastDialMinRef.current !== minutes) {
      lastDialMinRef.current = minutes;
      triggerHaptic('selection');
    }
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
        ? tr('Fim da música', 'End of track')
        : sleepTimer.mode === 'tracks'
          ? `${sleepTimer.remainingTracks} ${
              sleepTimer.remainingTracks === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')
            }`
          : tr('Desativado', 'Off');

  const activeDialMinutes =
    sleepTimer.mode === 'minutes' ? sleepTimer.minutes : TIMER_MINUTE_STEPS[0];

  return (
    <div className="px-5 pt-4 pb-2">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[18px] font-bold tracking-tight text-white">
          {tr('Temporizador', 'Sleep timer')}
        </h3>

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
              {tr('Desativar', 'Turn off')}
            </motion.button>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80"
            aria-label={tr('Recolher temporizador', 'Collapse timer')}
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
            {tr(
              `Pausa automática após ${sleepTimer.minutes} min`,
              `Auto-pause after ${sleepTimer.minutes} min`
            )}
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
                      ? 'timer-tick-active bg-white'
                      : 'bg-white/75 group-hover:bg-white'
                  }`}
                />
                <span
                  className={`font-mono text-[11px] tabular-nums transition-opacity ${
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
          <span className="text-xs font-medium text-white/80">{tr('Parar após', 'Stop after')}</span>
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
              aria-label={tr('Menos faixas', 'Fewer tracks')}
            >
              <Minus className="w-3.5 h-3.5" />
            </motion.button>
            <span className="font-mono text-sm font-semibold text-white min-w-[64px] text-center tabular-nums">
              {trackCountDraft} {trackCountDraft === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')}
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
              aria-label={tr('Mais faixas', 'More tracks')}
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
              ? 'mono-cta border-transparent'
              : 'player-morph-pill bg-white/[0.13] hover:bg-white/[0.2] border-white/[0.08] text-white/90'
          }`}
        >
          {tr('Fim da música', 'End of track')}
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
              ? 'mono-cta border-transparent'
              : 'player-morph-pill bg-white/[0.13] hover:bg-white/[0.2] border-white/[0.08] text-white/90'
          }`}
        >
          {tr('Definir faixas', 'Set tracks')}
        </motion.button>
      </div>

      <div className="mt-3.5 mx-0 h-px bg-white/[0.08]" />
    </div>
  );
}

/** Isolated 1Hz live elapsed timestamp for Diary inside the morphing island */
const IslandDiaryTimestamp = memo(function IslandDiaryTimestamp() {
  const { tr } = useI18n();
  const [sec, setSec] = useState(() => Math.floor(soundEngine.getCurrentTime()));
  useEffect(() => {
    const update = () => {
      const next = Math.floor(soundEngine.getCurrentTime());
      setSec((prev) => (prev === next ? prev : next));
    };
    update();
    return soundEngine.subscribe('timeupdate', update);
  }, []);
  return <>{formatDuration(sec)} · {tr('Agora', 'Now')}</>;
});

/** Clean, compact Diário Musical panel inside the morphing Player Island */
function DiaryIslandPanel({
  track,
  isPlaying,
  onTogglePlay,
  onSaveDiary,
  onNavigate,
  onClose,
}: {
  track: Track;
  isPlaying: boolean;
  onTogglePlay?: () => void;
  onSaveDiary?: (entry: Omit<DiaryEntry, 'id'>) => void;
  onNavigate: (screen: AppScreen) => void;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const [selectedMood, setSelectedMood] = useState<DiaryMood>('Nostálgico');
  const [noteText, setNoteText] = useState('');
  const [privateOnly, setPrivateOnly] = useState(true);
  const [savedEntry, setSavedEntry] = useState<Omit<DiaryEntry, 'id'> | null>(null);

  useEffect(() => {
    setSavedEntry(null);
    setNoteText('');
    setSelectedMood('Nostálgico');
  }, [track.id]);

  const handleSave = () => {
    const liveTime = soundEngine.getCurrentTime();
    const cleanNote =
      noteText.trim() ||
      tr(
        `Ouvindo ${track.title} no momento ${formatDuration(liveTime)} — atmosfera marcante.`,
        `Listening to ${track.title} at ${formatDuration(liveTime)} — unforgettable vibe.`
      );
    const timestamp = `${formatDuration(liveTime)} - ${tr('Agora', 'Now')}`;
    const entry: Omit<DiaryEntry, 'id'> = {
      trackId: track.id,
      trackTitle: track.title,
      timestampLabel: timestamp,
      createdAtLabel: tr('Hoje - Agora', 'Today - Now'),
      mood: selectedMood,
      note: cleanNote,
      privateOnly,
    };
    onSaveDiary?.(entry);
    setSavedEntry(entry);
  };

  const diaryMoodLabel = (mood: DiaryMood) => {
    switch (mood) {
      case 'Nostálgico':
        return tr('Nostálgico', 'Nostalgic');
      case 'Calmo':
        return tr('Calmo', 'Calm');
      case 'Melancólico':
        return tr('Melancólico', 'Melancholic');
      case 'Energético':
        return tr('Energético', 'Energetic');
      default:
        return mood;
    }
  };

  return (
    <div className="px-4 pt-4 pb-2 flex flex-col max-h-[60vh]">
      <div className="flex items-center justify-between gap-2 pb-3 shrink-0">
        <h3 className="text-[18px] font-bold tracking-tight text-white">
          {tr('Diário Musical', 'Music Diary')}
        </h3>
        <div className="flex items-center gap-2">
          {!savedEntry && (
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1 rounded-full mono-cta text-[11.5px] font-semibold"
            >
              {tr('Guardar', 'Save')}
            </button>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80"
            aria-label={tr('Recolher diário musical', 'Collapse music diary')}
          >
            <ChevronDown className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      <div className="overflow-y-auto no-scrollbar space-y-3 pb-1">
        {!savedEntry ? (
          <>
            <div className="bg-white/[0.05] border border-white/[0.07] rounded-2xl p-2.5 flex items-center gap-3">
              <button
                type="button"
                onClick={onTogglePlay}
                className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shrink-0"
                aria-label={isPlaying ? tr('Pausar', 'Pause') : tr('Tocar', 'Play')}
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5" fill="currentColor" />
                ) : (
                  <Play className="w-3.5 h-3.5 ml-0.5" fill="currentColor" />
                )}
              </button>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                <p className="font-mono text-[11px] text-white/55 tabular-nums">
                  <IslandDiaryTimestamp />
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {DIARY_MOOD_OPTIONS.map((mood) => {
                const active = selectedMood === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => setSelectedMood(mood)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white text-black font-semibold border border-white'
                        : 'bg-white/[0.06] border border-transparent text-white/65 hover:text-white'
                    }`}
                  >
                    {diaryMoodLabel(mood)}
                  </button>
                );
              })}
            </div>

            <textarea
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={tr(
                'Escreve o que esta música te lembra ou faz sentir...',
                'Write what this song reminds you of or makes you feel...'
              )}
              className="w-full rounded-2xl bg-white/[0.06] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none resize-none leading-relaxed"
            />

            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <button
                type="button"
                role="checkbox"
                aria-checked={privateOnly}
                onClick={() => setPrivateOnly((p) => !p)}
                className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                  privateOnly
                    ? 'bg-white border-white text-black'
                    : 'bg-white/[0.05] border-white/20 text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5" strokeWidth={3} />
              </button>
              <span className="text-xs text-white/65">{tr('Apenas para mim', 'Only for me')}</span>
            </label>
          </>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-white/[0.07] border border-white/20 px-4 py-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-black shrink-0">
                <Check className="w-5 h-5" strokeWidth={3} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">
                  {tr('Nota guardada', 'Note saved')}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {savedEntry.trackTitle} · {savedEntry.timestampLabel.split(' - ')[0]}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate({ type: 'profile', initialTab: 'Diário' });
              }}
              className="w-full py-2.5 px-3.5 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] flex items-center justify-center gap-2 text-xs font-medium text-white/85"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{tr('Ver todos os diários', 'View all diary notes')}</span>
            </button>
          </div>
        )}
      </div>

      <div className="mt-2.5 mx-0 h-px bg-white/[0.08] shrink-0" />
    </div>
  );
}

/**
 * Isolated synced lyrics viewport inside the Player Island:
 * - Active line is Bold & largest; past & upcoming lines gradually shrink & fade (GPU transform/opacity).
 * - Reliably auto-scrolls its own container (`scrollContainerRef.scrollTo`) so text follows the song smoothly.
 */
const IslandSyncedLyricsViewport = memo(function IslandSyncedLyricsViewport({
  trackId,
  lines,
  durationSec,
  speed,
  offsetSec,
  isSynced = true,
  palette,
  translatedLines,
  onSeek,
  onActiveLineChange,
}: {
  trackId: string;
  lines: LyricLine[];
  durationSec: number;
  speed: number;
  offsetSec: number;
  isSynced?: boolean;
  palette?: CoverAmbientPalette;
  translatedLines?: string[] | null;
  onSeek?: (sec: number) => void;
  onActiveLineChange?: (text: string) => void;
}) {
  const { tr } = useI18n();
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

  const [activeIdx, setActiveIdx] = useState(() =>
    computeActiveIndex(soundEngine.getPreciseCurrentTime())
  );
  const [userScrolledAway, setUserScrolledAway] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const wordRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);
  const activeBarRef = useRef<HTMLDivElement | null>(null);
  const manualPauseUntilRef = useRef<number>(0);
  const pointerDownYRef = useRef<number | null>(null);
  const hasInitialScrolledRef = useRef<boolean>(false);

  // Reset initial scroll flag when track changes
  useEffect(() => {
    hasInitialScrolledRef.current = false;
    manualPauseUntilRef.current = 0;
    wordRefs.current = [];
    setUserScrolledAway(false);
  }, [trackId]);

  useEffect(() => {
    if (!isSynced) return;
    let rafId = 0;

    const updateProgress = () => {
      const t = soundEngine.getPreciseCurrentTime();
      const effectiveTime = t * speed + offsetSec;
      const nextIdx = computeActiveIndex(t);
      setActiveIdx((prev) => (prev === nextIdx ? prev : nextIdx));

      const barEl = activeBarRef.current;
      if (barEl && lines.length > 0 && nextIdx < lines.length - 1) {
        const line = lines[nextIdx];
        const nextTime = lines[nextIdx + 1]?.timeSec ?? durationSec;
        const segLen = Math.max(0.5, nextTime - line.timeSec);
        const ratio = Math.min(1, Math.max(0.04, (effectiveTime - line.timeSec) / segLen));
        barEl.style.transform = `scale3d(${ratio}, 1, 1)`;
      }

      // Word-by-word karaoke progress updated directly on DOM nodes (zero per-frame React re-renders)
      const activeLine = lines[nextIdx];
      if (activeLine?.words && activeLine.words.length > 0) {
        const lineWords = wordRefs.current[nextIdx];
        if (lineWords) {
          const fallbackEnd = lines[nextIdx + 1]?.timeSec ?? durationSec;
          for (let wi = 0; wi < activeLine.words.length; wi++) {
            const wEl = lineWords[wi];
            if (!wEl) continue;
            const w = activeLine.words[wi];
            const start = w.timeSec;
            const nextWord = activeLine.words[wi + 1];
            const end =
              w.endSec && w.endSec > start
                ? w.endSec
                : nextWord && nextWord.timeSec > start
                  ? nextWord.timeSec
                  : Math.max(start + 0.45, Math.min(fallbackEnd, start + 0.65));
            const pct =
              effectiveTime <= start
                ? 0
                : effectiveTime >= end
                  ? 100
                  : Math.round(((effectiveTime - start) / Math.max(0.05, end - start)) * 100);
            if (wEl.dataset.pct !== String(pct)) {
              wEl.dataset.pct = String(pct);
              wEl.style.setProperty('--w-pct', `${pct}%`);
            }
          }
        }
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
  }, [isSynced, lines, durationSec, speed, offsetSec, computeActiveIndex]);

  useEffect(() => {
    const activeText = lines[activeIdx]?.text ?? '';
    onActiveLineChange?.(activeText);
  }, [activeIdx, lines, onActiveLineChange]);

  const scrollAnimRafRef = useRef<number>(0);

  const cancelScrollAnim = useCallback(() => {
    if (scrollAnimRafRef.current) {
      window.cancelAnimationFrame(scrollAnimRafRef.current);
      scrollAnimRafRef.current = 0;
    }
  }, []);

  useEffect(() => () => cancelScrollAnim(), [cancelScrollAnim]);

  const scrollLineToCenter = useCallback(
    (idx: number, instant: boolean) => {
      const container = scrollContainerRef.current;
      const el = lineRefs.current[idx];
      if (!container || !el) return;
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const relativeTop = elRect.top - containerRect.top + container.scrollTop;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const targetTop = Math.min(
        maxScroll,
        Math.max(0, relativeTop - container.clientHeight * 0.36 + elRect.height * 0.5)
      );

      cancelScrollAnim();
      if (instant) {
        container.scrollTop = targetTop;
        return;
      }

      // Silky 60fps ease-out-quintic scroll interpolator (far smoother than WebView's fixed scrollTo)
      const startTop = container.scrollTop;
      const distance = targetTop - startTop;
      if (Math.abs(distance) < 1) {
        container.scrollTop = targetTop;
        return;
      }
      const durationMs = Math.min(680, Math.max(380, Math.abs(distance) * 1.4));
      const startTime = performance.now();

      const step = (now: number) => {
        const node = scrollContainerRef.current;
        if (!node) return;
        const t = Math.min(1, (now - startTime) / durationMs);
        // Smooth Apple Music-like quintic ease-out curve
        const eased = 1 - Math.pow(1 - t, 4.2);
        node.scrollTop = startTop + distance * eased;
        if (t < 1) {
          scrollAnimRafRef.current = window.requestAnimationFrame(step);
        } else {
          scrollAnimRafRef.current = 0;
        }
      };
      scrollAnimRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelScrollAnim]
  );

  // Automatically follow the active lyric line as the song plays
  useEffect(() => {
    if (!isSynced || lines.length === 0) return;
    if (Date.now() < manualPauseUntilRef.current && hasInitialScrolledRef.current) return;

    const isFirst = !hasInitialScrolledRef.current;
    hasInitialScrolledRef.current = true;
    const raf = window.requestAnimationFrame(() => {
      scrollLineToCenter(activeIdx, isFirst);
      setUserScrolledAway(false);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isSynced, activeIdx, lines.length, speed, offsetSec, scrollLineToCenter]);

  const isLightTheme = useIsLightTheme();
  const lyricAccentColor = isLightTheme
    ? (palette?.hasCover ? palette.accentDark : '#09090B')
    : (palette?.accentBright ?? '#FFFFFF');
  const unlitWordColor = isLightTheme
    ? 'rgba(9, 9, 11, 0.3)'
    : 'rgba(255, 255, 255, 0.34)';

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={scrollContainerRef}
        onPointerDown={(e) => {
          pointerDownYRef.current = e.clientY;
          cancelScrollAnim();
        }}
        onPointerMove={(e) => {
          if (pointerDownYRef.current === null) return;
          if (Math.abs(e.clientY - pointerDownYRef.current) > 12) {
            cancelScrollAnim();
            manualPauseUntilRef.current = Date.now() + 3400;
            if (isSynced) setUserScrolledAway(true);
          }
        }}
        onPointerUp={() => {
          pointerDownYRef.current = null;
        }}
        onPointerCancel={() => {
          pointerDownYRef.current = null;
        }}
        onWheel={() => {
          cancelScrollAnim();
          manualPauseUntilRef.current = Date.now() + 3400;
          if (isSynced) setUserScrolledAway(true);
        }}
        className="overflow-y-auto no-scrollbar h-[60vh] max-h-[540px] px-1.5"
        style={{
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, black 11%, black 87%, transparent 100%)',
          maskImage:
            'linear-gradient(to bottom, transparent 0%, black 11%, black 87%, transparent 100%)',
        }}
      >
        <div className="py-14 space-y-4">
          {lines.map((line, idx) => {
            const dist = Math.abs(idx - activeIdx);
            const isActive = isSynced ? dist === 0 : false;
            const isPast = isSynced ? idx < activeIdx : false;
            const isUpcoming = isSynced ? idx > activeIdx : false;

            let scale = 0.84;
            let opacity = 0.24;
            let blurPx = 0;

            if (!isSynced) {
              scale = 0.96;
              opacity = 0.92;
              blurPx = 0;
            } else if (isActive) {
              scale = 1;
              opacity = 1;
              blurPx = 0;
            } else if (isUpcoming) {
              if (dist === 1) {
                scale = 0.94;
                opacity = 0.58;
                blurPx = 1.5;
              } else if (dist === 2) {
                scale = 0.9;
                opacity = 0.44;
                blurPx = 2.6;
              } else if (dist === 3) {
                scale = 0.87;
                opacity = 0.32;
                blurPx = 3.5;
              } else {
                scale = 0.84;
                opacity = Math.max(0.18, 0.26 - (dist - 4) * 0.02);
                blurPx = 4.2;
              }
            } else if (isPast) {
              if (dist === 1) {
                scale = 0.93;
                opacity = 0.38;
                blurPx = 1.1;
              } else if (dist === 2) {
                scale = 0.89;
                opacity = 0.26;
                blurPx = 1.9;
              } else {
                scale = 0.85;
                opacity = Math.max(0.14, 0.2 - (dist - 3) * 0.015);
                blurPx = 2.4;
              }
            }

            // While manually scrolling through lyrics, sharpen all lines so browsing/seeking is crisp
            const effectiveBlurPx = userScrolledAway ? 0 : blurPx;
            const effectiveOpacity = userScrolledAway && !isActive ? Math.max(opacity, 0.65) : opacity;

            const hasWordSync = Boolean(isActive && line.words && line.words.length > 0);
            const translatedLine = translatedLines?.[idx]?.trim() || line.translation?.trim();
            const showTranslated =
              Boolean(translatedLine) &&
              translatedLine!.toLowerCase() !== line.text.trim().toLowerCase();

            return (
              <div
                key={`${line.timeSec}-${idx}`}
                ref={(el) => {
                  lineRefs.current[idx] = el;
                }}
                className="space-y-1.5 py-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!isSynced) return;
                    triggerHaptic('light');
                    manualPauseUntilRef.current = 0;
                    setUserScrolledAway(false);
                    const targetAudioSec = Math.max(0, (line.timeSec - offsetSec) / speed);
                    onSeek?.(targetAudioSec);
                    scrollLineToCenter(idx, false);
                  }}
                  style={{
                    transform: `translate3d(0, ${isActive ? '-1px' : '0px'}, 0) scale3d(${scale}, ${scale}, 1)`,
                    opacity: effectiveOpacity,
                    filter: `blur(${effectiveBlurPx}px)`,
                    color: hasWordSync
                      ? undefined
                      : isActive
                        ? lyricAccentColor
                        : isLightTheme
                          ? '#09090B'
                          : '#F4F4F5',
                    transition:
                      'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 460ms cubic-bezier(0.22, 1, 0.36, 1), filter 500ms cubic-bezier(0.22, 1, 0.36, 1), color 360ms ease',
                  }}
                  className={`block w-full origin-left text-left tracking-tight will-change-transform font-extrabold ${
                    !isSynced
                      ? 'text-[22px] sm:text-[24px] leading-[1.32] cursor-default'
                      : 'text-[27px] sm:text-[29px] leading-[1.24]'
                  }`}
                >
                  {hasWordSync && line.words ? (
                    line.words.map((word, wi) => (
                      <span key={`${idx}-${wi}`}>
                        <span
                          ref={(el) => {
                            if (!wordRefs.current[idx]) wordRefs.current[idx] = [];
                            wordRefs.current[idx][wi] = el;
                          }}
                          style={{
                            WebkitBackgroundClip: 'text',
                            backgroundClip: 'text',
                            color: 'transparent',
                            backgroundImage: `linear-gradient(90deg, ${lyricAccentColor} var(--w-pct, 0%), ${unlitWordColor} var(--w-pct, 0%))`,
                          }}
                          className="inline-block"
                        >
                          {word.text}
                        </span>
                        {wi < line.words!.length - 1 ? ' ' : ''}
                      </span>
                    ))
                  ) : (
                    line.text
                  )}
                </button>

                {showTranslated && (
                  <p
                    style={{
                      opacity: !isSynced
                        ? 0.68
                        : isActive
                          ? 0.84
                          : userScrolledAway
                            ? 0.56
                            : isPast
                              ? 0.24
                              : 0.42,
                      color: lyricAccentColor,
                      filter: `blur(${(effectiveBlurPx * 0.65).toFixed(1)}px)`,
                      transform: `scale3d(${Math.max(0.86, scale * 0.96)}, ${Math.max(0.86, scale * 0.96)}, 1)`,
                      transition:
                        'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 460ms cubic-bezier(0.22, 1, 0.36, 1), filter 500ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className="origin-left text-[13.5px] sm:text-[14.5px] font-medium leading-snug pr-2 will-change-transform"
                  >
                    {translatedLine}
                  </p>
                )}

                {isSynced && isActive && idx < lines.length - 1 && (
                  <div className={`w-24 h-[2.5px] rounded-full overflow-hidden ${isLightTheme ? 'bg-black/[0.14]' : 'bg-white/[0.14]'}`}>
                    <div
                      ref={activeBarRef}
                      className="w-full h-full origin-left rounded-full will-change-transform"
                      style={{
                        transform: 'scale3d(0.06, 1, 1)',
                        background: `linear-gradient(90deg, ${palette?.accent ?? '#A1A1AA'}, ${lyricAccentColor})`,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {isSynced && userScrolledAway && (
        <button
          type="button"
          onClick={() => {
            manualPauseUntilRef.current = 0;
            setUserScrolledAway(false);
            scrollLineToCenter(activeIdx, false);
          }}
          className="liquid-glass liquid-glass-pill absolute right-2 bottom-2 z-10 px-3 py-1.5 rounded-full text-[11px] font-semibold"
          style={{
            color: lyricAccentColor,
          }}
        >
          {tr('Seguir letra', 'Follow lyrics')}
        </button>
      )}
    </div>
  );
});

/** Clean, unified Lyrics panel inside the morphing Player Island (with Sync, Karaoke, Live Translate & Offline LRC API) */
function LyricsIslandPanel({
  track,
  isFetchingLyrics = false,
  palette,
  onSeek,
  onSaveLyrics,
  onAutoFetchLyrics,
  onClose,
}: {
  track: Track;
  isFetchingLyrics?: boolean;
  palette?: CoverAmbientPalette;
  onSeek?: (sec: number) => void;
  onSaveLyrics?: (
    trackId: string,
    rawText: string,
    source?: CachedLyricsRecord['source']
  ) => void;
  onAutoFetchLyrics?: (track: Track, forceRefresh?: boolean) => Promise<boolean>;
  onClose: () => void;
}) {
  const { tr, lang } = useI18n();
  const [subView, setSubView] = useState<'lyrics' | 'sync' | 'search' | 'edit'>('lyrics');
  const [cachedRecord, setCachedRecord] = useState<CachedLyricsRecord | null>(null);
  const [syncSettings, setSyncSettings] = useState<LyricsSyncSettings>(() =>
    getLyricsSyncSettings(track.artist, track.title)
  );
  const [activeLinePreview, setActiveLinePreview] = useState<string>('');
  const [searchTitle, setSearchTitle] = useState(track.title);
  const [searchArtist, setSearchArtist] = useState(track.artist);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [draftText, setDraftText] = useState('');
  const [quickFetching, setQuickFetching] = useState(false);
  const [liveTranslateEnabled, setLiveTranslateEnabled] = useState(false);
  const [translatingLyrics, setTranslatingLyrics] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);

  const lines = track.lyrics;
  const hasCustomSync = syncSettings.speed !== 1 || syncSettings.offsetSec !== 0;
  const isSyncedLyrics =
    cachedRecord?.synced ??
    (lines.some((l) => Boolean(l.words?.length)) ||
      (lines.length > 1 && lines[1].timeSec - lines[0].timeSec !== 4));

  useBackHandler(subView !== 'lyrics', () => setSubView('lyrics'));

  useEffect(() => {
    setSyncSettings(getLyricsSyncSettings(track.artist, track.title));
    setSearchTitle(track.title);
    setSearchArtist(track.artist);
    setSubView('lyrics');
    let cancelled = false;
    void getCachedLyrics(track.artist, track.title).then((rec) => {
      if (!cancelled) setCachedRecord(rec);
    });
    return () => {
      cancelled = true;
    };
  }, [track.id, track.artist, track.title, track.lyrics.length]);

  useEffect(() => {
    setTranslateNotice(null);
    if (!liveTranslateEnabled || lines.length === 0) {
      setTranslatedLines(null);
      setTranslatingLyrics(false);
      return;
    }

    const cached = getCachedLyricsTranslationSync(track.artist, track.title, lang, lines);
    if (cached) {
      setTranslatedLines(cached);
      setTranslatingLyrics(false);
      return;
    }

    let cancelled = false;
    setTranslatingLyrics(true);
    void translateLyricsLive(track.artist, track.title, lines, lang).then((res) => {
      if (cancelled) return;
      setTranslatingLyrics(false);
      if (res.ok) {
        setTranslatedLines(res.translatedLines);
      } else {
        setTranslatedLines(null);
        setTranslateNotice(
          res.reason === 'offline'
            ? tr(
                'Conecte-se uma vez para traduzir e salvar offline.',
                'Connect once to translate and cache offline.'
              )
            : tr(
                'Não foi possível traduzir a letra agora.',
                'Could not translate lyrics right now.'
              )
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [liveTranslateEnabled, track.id, track.artist, track.title, lines, lang, tr]);

  const updateSync = (patch: Partial<LyricsSyncSettings>) => {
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

  const resetSync = () => {
    const def: LyricsSyncSettings = { speed: 1, offsetSec: 0 };
    setSyncSettings(def);
    saveLyricsSyncSettings(track.artist, track.title, def);
  };

  const runSearch = async (artistQ: string, titleQ: string) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSearchError(
        tr('Sem conexão. Conecte-se para buscar novas letras.', 'Offline. Connect to search for lyrics.')
      );
      setCandidates([]);
      return;
    }
    setSearchingOnline(true);
    setSearchError(null);
    try {
      const found = await searchOnlineLyricsCandidates(artistQ, titleQ, track.durationSec);
      setCandidates(found);
      if (found.length === 0) {
        setSearchError(
          tr(
            'Nenhuma letra encontrada. Tente simplificar título ou artista.',
            'No lyrics found. Try simplifying title or artist.'
          )
        );
      }
    } catch {
      setSearchError(tr('Erro ao consultar a API de letras.', 'Failed to query lyrics API.'));
    } finally {
      setSearchingOnline(false);
    }
  };

  const openSearchView = () => {
    setSubView('search');
    void runSearch(searchArtist, searchTitle);
  };

  const openEditView = () => {
    const initialRaw =
      cachedRecord?.rawLrc?.trim() || (lines.length > 0 ? formatLinesToLrc(lines) : '');
    setDraftText(initialRaw);
    setSubView('edit');
  };

  const handleQuickFetch = async () => {
    if (!onAutoFetchLyrics) {
      openSearchView();
      return;
    }
    setQuickFetching(true);
    try {
      const ok = await onAutoFetchLyrics(track, true);
      if (!ok) {
        openSearchView();
      }
    } finally {
      setQuickFetching(false);
    }
  };

  const handleImportLrc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.trim()) return;
      onSaveLyrics?.(track.id, text, 'local');
      setSubView('lyrics');
    } catch {
      setSearchError(tr('Não foi possível ler o arquivo .lrc.', 'Could not read the .lrc file.'));
    }
  };

  // Keep live active line preview updated when in sync view
  useEffect(() => {
    if (subView !== 'sync' || lines.length === 0) return;
    const syncPreview = () => {
      const effectiveTime = soundEngine.getCurrentTime() * syncSettings.speed + syncSettings.offsetSec;
      let idx = 0;
      for (let i = 0; i < lines.length; i++) {
        if (effectiveTime >= lines[i].timeSec) idx = i;
        else break;
      }
      setActiveLinePreview(lines[idx]?.text ?? '');
    };
    syncPreview();
    const unsub = soundEngine.subscribe('timeupdate', syncPreview);
    return unsub;
  }, [subView, lines, syncSettings.speed, syncSettings.offsetSec]);

  return (
    <div className="px-4 pt-4 pb-2 flex flex-col max-h-[82vh] overflow-hidden">
      <input
        ref={lrcInputRef}
        type="file"
        accept=".lrc,.txt,text/plain"
        onChange={handleImportLrc}
        className="hidden"
      />

      {/* Unified Island Header (clean, without LRC · Offline badge) */}
      <div className="flex items-center justify-between gap-2 pb-2.5 px-0.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-[18px] font-bold tracking-tight text-white shrink-0">
            {subView === 'sync'
              ? tr('Sincronização', 'Lyrics Sync')
              : subView === 'search'
                ? tr('Buscar letra', 'Search lyrics')
                : subView === 'edit'
                  ? tr('Editar letra', 'Edit lyrics')
                  : tr('Letras', 'Lyrics')}
          </h3>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {lines.length > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={() => {
                setSubView('lyrics');
                setLiveTranslateEnabled((v) => !v);
              }}
              className={`h-8 px-2.5 rounded-full border flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                liveTranslateEnabled
                  ? 'border-transparent'
                  : 'liquid-glass-surface hover:bg-white/[0.14]'
              }`}
              style={
                liveTranslateEnabled
                  ? {
                      backgroundColor: 'var(--cover-accent, #FFFFFF)',
                      color: 'var(--cover-accent-ink, #09090B)',
                    }
                  : { color: 'var(--cover-accent, #FFFFFF)' }
              }
              aria-label={tr('Traduzir letra ao vivo', 'Live translate lyrics')}
              title={tr('Traduzir letra ao vivo', 'Live translate lyrics')}
            >
              {translatingLyrics ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Languages className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{tr('Traduzir', 'Translate')}</span>
            </motion.button>
          )}

          {lines.length > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={() => setSubView((v) => (v === 'sync' ? 'lyrics' : 'sync'))}
              className={`h-8 px-2.5 rounded-full border flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                subView === 'sync' || hasCustomSync
                  ? 'border-transparent'
                  : 'liquid-glass-surface hover:bg-white/[0.14]'
              }`}
              style={
                subView === 'sync' || hasCustomSync
                  ? {
                      backgroundColor: 'var(--cover-accent-soft, rgba(255, 255, 255, 0.16))',
                      borderColor: 'var(--cover-accent-border, rgba(255, 255, 255, 0.34))',
                      color: 'var(--cover-accent, #FFFFFF)',
                    }
                  : { color: 'var(--cover-accent, #FFFFFF)' }
              }
              aria-label={tr('Velocidade e sincronização da letra', 'Lyrics speed & sync')}
              title={tr('Velocidade da letra', 'Lyrics speed')}
            >
              <Gauge className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono tabular-nums">{syncSettings.speed.toFixed(2)}x</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            onClick={() => (subView === 'search' ? setSubView('lyrics') : openSearchView())}
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
              subView === 'search'
                ? 'border-transparent'
                : 'liquid-glass-surface hover:bg-white/[0.14]'
            }`}
            style={
              subView === 'search'
                ? {
                    backgroundColor: 'var(--cover-accent-soft, rgba(255, 255, 255, 0.16))',
                    borderColor: 'var(--cover-accent-border, rgba(255, 255, 255, 0.34))',
                    color: 'var(--cover-accent, #FFFFFF)',
                  }
                : { color: 'var(--cover-accent, #FFFFFF)' }
            }
            aria-label={tr('Buscar letra online', 'Search lyrics online')}
            title={tr('Buscar letra (.lrc) online', 'Search (.lrc) lyrics online')}
          >
            <CloudDownload className="w-3.5 h-3.5" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={onClose}
            className="liquid-glass-surface w-8 h-8 rounded-full flex items-center justify-center cover-accent-icon shrink-0"
            aria-label={tr('Recolher letras', 'Collapse lyrics')}
          >
            <ChevronDown className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      {subView === 'lyrics' && translateNotice && (
        <div className="mb-2 px-3 py-1.5 rounded-xl bg-white/[0.07] border border-white/10 flex items-center justify-between gap-2 text-[11px] text-zinc-300 shrink-0">
          <span className="truncate">{translateNotice}</span>
          <button
            type="button"
            onClick={() => setTranslateNotice(null)}
            className="text-white/60 hover:text-white font-semibold shrink-0"
          >
            OK
          </button>
        </div>
      )}

      {/* SUB-VIEW 1: SYNC / SPEED CONTROL (100% contained, zero overflow) */}
      {subView === 'sync' ? (
        <div className="overflow-y-auto no-scrollbar space-y-3 pb-1 min-w-0">
          {activeLinePreview && (
            <div className="rounded-xl bg-white/[0.05] border border-white/[0.07] px-3 py-2">
              <p className="text-[11px] uppercase tracking-wider text-white/45">
                {tr('Linha atual', 'Current line')}
              </p>
              <p className="text-xs font-bold text-white truncate mt-0.5">{activeLinePreview}</p>
            </div>
          )}

          {/* Speed Slider + Grid Buttons */}
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-white/75">
                {tr('Velocidade da letra', 'Lyrics speed')}
              </span>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {syncSettings.speed.toFixed(2)}x
              </span>
            </div>

            <input
              type="range"
              min={0.7}
              max={1.3}
              step={0.01}
              value={syncSettings.speed}
              onChange={(e) => updateSync({ speed: Number(e.target.value) })}
              aria-label={tr('Velocidade da letra', 'Lyrics speed')}
              style={{ accentColor: palette?.accentBright ?? '#FFFFFF' }}
              className="block w-full min-w-0 h-1.5 cursor-pointer"
            />

            <div className="grid grid-cols-4 gap-1.5">
              {[-0.05, -0.01, 0.01, 0.05].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => updateSync({ speed: syncSettings.speed + delta })}
                  className="w-full min-w-0 py-1.5 px-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] font-mono text-[11px] text-white/90 text-center tabular-nums"
                >
                  {delta > 0 ? `+${delta.toFixed(2)}` : delta.toFixed(2)}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-1">
              {LYRICS_SPEED_PRESETS.map((preset) => {
                const active = Math.abs(syncSettings.speed - preset) < 0.005;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateSync({ speed: preset })}
                    className={`w-full min-w-0 py-1 px-0.5 rounded-lg font-mono text-[11px] text-center tabular-nums transition-colors ${
                      active
                        ? 'mono-cta font-semibold'
                        : 'bg-white/[0.05] text-white/60 hover:text-white'
                    }`}
                  >
                    {preset.toFixed(2)}x
                  </button>
                );
              })}
            </div>
          </div>

          {/* Offset Delay / Advance */}
          <div className="rounded-2xl bg-white/[0.05] border border-white/[0.07] p-3 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-white/75">
                {tr('Adiantar / Atrasar', 'Offset (Earlier / Later)')}
              </span>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {syncSettings.offsetSec > 0 ? '+' : ''}
                {syncSettings.offsetSec.toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[-0.5, -0.2, 0.2, 0.5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => updateSync({ offsetSec: syncSettings.offsetSec + delta })}
                  className="w-full min-w-0 py-1.5 px-1 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] font-mono text-[11px] text-white/90 text-center tabular-nums"
                >
                  {delta > 0 ? `+${delta}s` : `${delta}s`}
                </button>
              ))}
            </div>
          </div>

          {/* Footer actions */}
          <div className="flex items-center gap-2">
            {hasCustomSync && (
              <button
                type="button"
                onClick={resetSync}
                className="px-3 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-zinc-200 flex items-center gap-1.5 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {tr('Resetar', 'Reset')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSubView('lyrics')}
              className="flex-1 py-2 rounded-full mono-cta text-xs font-semibold"
            >
              {tr('Ver letra', 'View lyrics')}
            </button>
          </div>
        </div>
      ) : subView === 'search' ? (
        /* SUB-VIEW 2: ONLINE LRC API SEARCH (built directly inside the island) */
        <div className="flex flex-col gap-2.5 min-h-0 overflow-hidden pb-1">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(searchArtist, searchTitle);
            }}
            className="space-y-2 shrink-0"
          >
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={searchTitle}
                onChange={(e) => setSearchTitle(e.target.value)}
                placeholder={tr('Música', 'Song')}
                className="w-full min-w-0 rounded-xl bg-white/[0.07] border border-white/10 px-2.5 py-2 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
              />
              <input
                type="text"
                value={searchArtist}
                onChange={(e) => setSearchArtist(e.target.value)}
                placeholder={tr('Artista', 'Artist')}
                className="w-full min-w-0 rounded-xl bg-white/[0.07] border border-white/10 px-2.5 py-2 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={searchingOnline}
                className="flex-1 min-w-0 py-2 px-3 rounded-xl mono-cta disabled:opacity-60 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {searchingOnline ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{tr('Buscar API', 'Search API')}</span>
              </button>
              <button
                type="button"
                onClick={() => lrcInputRef.current?.click()}
                className="px-2.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white/85 flex items-center gap-1 shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                .lrc
              </button>
              <button
                type="button"
                onClick={openEditView}
                className="px-2.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white/85 flex items-center gap-1 shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                {tr('Editar', 'Edit')}
              </button>
            </div>
          </form>

          <div className="overflow-y-auto no-scrollbar max-h-[30vh] space-y-1.5 pr-0.5">
            {searchingOnline ? (
              <div className="py-7 flex flex-col items-center gap-2 text-white/60">
                <Loader2 className="w-5 h-5 text-white animate-spin" />
                <span className="text-xs">
                  {tr('Procurando arquivos .lrc...', 'Searching for .lrc files...')}
                </span>
              </div>
            ) : searchError ? (
              <div className="py-6 text-center space-y-1.5">
                {typeof navigator !== 'undefined' && navigator.onLine === false && (
                  <WifiOff className="w-4 h-4 text-white/50 mx-auto" />
                )}
                <p className="text-xs text-white/65 px-2">{searchError}</p>
              </div>
            ) : (
              candidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => {
                    onSaveLyrics?.(track.id, cand.rawLrc, cand.source);
                    setSubView('lyrics');
                  }}
                  className="w-full text-left rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.06] p-2.5 transition-colors space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-white truncate">{cand.trackName}</p>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${
                        cand.synced
                          ? 'bg-white text-black'
                          : 'bg-white/[0.08] text-white/65'
                      }`}
                    >
                      {cand.synced ? 'LRC' : tr('Texto', 'Text')}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/55 truncate">
                    {cand.artistName}
                    {cand.durationSec ? ` · ${formatDuration(cand.durationSec)}` : ''}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      ) : subView === 'edit' ? (
        /* SUB-VIEW 3: MANUAL / LRC TEXT EDIT */
        <div className="space-y-2.5 pb-1">
          <textarea
            rows={7}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder={tr(
              '[00:12.50] Cole a letra ou conteúdo .lrc aqui...',
              '[00:12.50] Paste lyrics or .lrc content here...'
            )}
            className="w-full rounded-2xl bg-white/[0.06] border border-white/10 px-3 py-2.5 text-xs font-mono text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none leading-relaxed resize-none"
          />
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSubView('lyrics')}
              className="px-3.5 py-2 rounded-full bg-white/[0.08] text-xs font-medium text-white/80"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveLyrics?.(track.id, draftText, 'manual');
                setSubView('lyrics');
              }}
              className="px-4 py-2 rounded-full mono-cta text-xs font-semibold"
            >
              {tr('Salvar offline', 'Save offline')}
            </button>
          </div>
        </div>
      ) : lines.length === 0 ? (
        /* EMPTY STATE */
        <div className="py-5 px-2 text-center space-y-3">
          {isFetchingLyrics || quickFetching ? (
            <div className="py-3 flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 text-white animate-spin" />
              <p className="text-xs font-medium text-white/85">
                {tr('Buscando letra sincronizada...', 'Fetching synced lyrics...')}
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs text-white/65 leading-relaxed">
                {tr('Nenhuma letra salva ainda. Baixe um arquivo', 'No lyrics saved yet. Download an')}{' '}
                <span className="font-mono">.lrc</span>{' '}
                {tr('online para rodar offline.', 'file online to run offline.')}
              </p>
              <button
                type="button"
                onClick={() => void handleQuickFetch()}
                className="w-full py-2.5 rounded-full mono-cta text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <CloudDownload className="w-3.5 h-3.5" />
                {tr('Buscar letra (.lrc)', 'Fetch lyrics (.lrc)')}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => lrcInputRef.current?.click()}
                  className="py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white/85 flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {tr('Importar .lrc', 'Import .lrc')}
                </button>
                <button
                  type="button"
                  onClick={openEditView}
                  className="py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white/85 flex items-center justify-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {tr('Colar texto', 'Paste text')}
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        /* SUB-VIEW 0: LIVE SYNCED LYRICS VIEWPORT */
        <IslandSyncedLyricsViewport
          trackId={track.id}
          lines={lines}
          durationSec={track.durationSec}
          speed={syncSettings.speed}
          offsetSec={syncSettings.offsetSec}
          isSynced={isSyncedLyrics}
          palette={palette}
          translatedLines={liveTranslateEnabled ? translatedLines : null}
          onSeek={onSeek}
          onActiveLineChange={setActiveLinePreview}
        />
      )}

      <div className="mt-2 mx-0 h-px bg-white/[0.08] shrink-0" />
    </div>
  );
}

/**
 * Queue rows that can be picked up with a long press and dropped at a new position.
 * `baseIndex` is the position of items[0] inside the full queue, so a drop maps to an
 * absolute queue index. Scrolling still works: moving before the hold fires cancels it.
 */
function ReorderableQueueList({
  items,
  baseIndex,
  renderRow,
  onMove,
  className = 'space-y-1',
}: {
  items: Track[];
  baseIndex: number;
  renderRow: (item: Track) => ReactNode;
  onMove?: (trackId: string, toIndex: number) => void;
  className?: string;
}) {
  const [drag, setDrag] = useState<{ from: number; target: number; dy: number; rowH: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const pressRef = useRef<{ timer: number; x: number; y: number; idx: number; el: HTMLElement; pointerId: number } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (!drag) return;
    // Once a row is lifted, the finger moves the row, not the list.
    const block = (e: TouchEvent) => e.preventDefault();
    window.addEventListener('touchmove', block, { passive: false });
    return () => window.removeEventListener('touchmove', block);
  }, [drag !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearPress = () => {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };

  const finish = (commit: boolean) => {
    const d = dragRef.current;
    clearPress();
    setDrag(null);
    if (!d) return;
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 80);
    if (commit && d.target !== d.from && onMove) {
      triggerHaptic('light');
      onMove(items[d.from].id, baseIndex + d.target);
    }
  };

  if (!onMove) {
    return <div className={className}>{items.map((item) => <div key={item.id}>{renderRow(item)}</div>)}</div>;
  }

  return (
    <div className={className}>
      {items.map((item, i) => {
        let shift = 0;
        let lifted = false;
        if (drag) {
          if (i === drag.from) lifted = true;
          else if (drag.from < drag.target && i > drag.from && i <= drag.target) shift = -drag.rowH;
          else if (drag.target < drag.from && i >= drag.target && i < drag.from) shift = drag.rowH;
        }
        return (
          <div
            key={item.id}
            className={`relative select-none [-webkit-touch-callout:none] ${lifted ? 'z-10' : ''}`}
            style={{
              transform: lifted
                ? `translate3d(0, ${drag!.dy}px, 0) scale(1.03)`
                : shift ? `translate3d(0, ${shift}px, 0)` : undefined,
              transition: lifted ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              filter: lifted ? 'drop-shadow(0 10px 22px rgba(0,0,0,0.45))' : undefined,
            }}
            onContextMenu={(e) => e.preventDefault()}
            onClickCapture={(e) => {
              if (suppressClickRef.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            onPointerDown={(e) => {
              if (e.button !== 0 || dragRef.current) return;
              const el = e.currentTarget;
              const startY = e.clientY;
              const timer = window.setTimeout(() => {
                const p = pressRef.current;
                if (!p) return;
                const next = el.nextElementSibling as HTMLElement | null;
                const rowH = next
                  ? next.getBoundingClientRect().top - el.getBoundingClientRect().top
                  : el.offsetHeight + 4;
                try { el.setPointerCapture(p.pointerId); } catch { /* pointer already gone */ }
                triggerHaptic('medium');
                setDrag({ from: p.idx, target: p.idx, dy: 0, rowH: rowH || el.offsetHeight });
                pressRef.current = { ...p, y: startY };
              }, 380);
              pressRef.current = { timer, x: e.clientX, y: e.clientY, idx: i, el, pointerId: e.pointerId };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              const p = pressRef.current;
              if (!d) {
                if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) clearPress();
                return;
              }
              if (!p) return;
              e.stopPropagation();
              const dy = e.clientY - p.y;
              const target = Math.max(0, Math.min(items.length - 1, d.from + Math.round(dy / d.rowH)));
              if (target !== d.target) triggerHaptic('light');
              setDrag({ ...d, dy, target });
            }}
            onPointerUp={() => finish(true)}
            onPointerCancel={() => finish(false)}
          >
            {renderRow(item)}
          </div>
        );
      })}
    </div>
  );
}

function MorphIslandSheetShell({
  mode,
  trackId,
  onClose,
  onDragStateChange,
  children,
}: {
  mode: Exclude<PlayerIslandMode, null>;
  trackId: string;
  onClose: () => void;
  onDragStateChange?: (dragging: boolean) => void;
  children: ReactNode;
}) {
  const dragY = useMotionValue(0);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dragY.set(0);
  }, [mode, trackId, dragY]);

  const handleDragStart = () => {
    onDragStateChange?.(true);
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    onDragStateChange?.(false);
    const height = panelRef.current?.offsetHeight || 280;
    if (info.offset.y > Math.min(92, height * 0.28) || info.velocity.y > 460) {
      triggerHaptic('medium');
      onClose();
    } else {
      void animate(dragY, 0, springSheet);
    }
  };

  return (
    <motion.div
      ref={panelRef}
      style={{ y: dragY }}
      className="will-change-transform"
    >
      <motion.div
        drag="y"
        dragDirectionLock
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.05, bottom: 0.8 }}
        onDragStart={handleDragStart}
        onDrag={(_, info) => {
          dragY.set(Math.max(0, info.offset.y));
        }}
        onDragEnd={handleDragEnd}
        className="flex justify-center pt-2 pb-0.5 cursor-grab active:cursor-grabbing touch-none shrink-0"
        aria-label="Arraste para baixo para fechar"
      >
        <div className="w-10 h-1 rounded-full bg-white/25" />
      </motion.div>
      {children}
    </motion.div>
  );
}

export function PlayerMorphIsland(props: PlayerMorphIslandProps) {
  return (
    <MorphIslandSheetShell
      mode={props.mode}
      trackId={props.track.id}
      onClose={props.onClose}
      onDragStateChange={props.onDragStateChange}
    >
      <PlayerMorphIslandContent {...props} />
    </MorphIslandSheetShell>
  );
}

function PlayerMorphIslandContent({
  mode,
  track,
  queue,
  isPlaying,
  inPlaylist,
  isFetchingLyrics = false,
  hiResDirectMode = true,
  ambientPalette,
  onToggleHiResDirectMode,
  onSelectTrack,
  onTogglePlay,
  onSeek,
  onToggleLike,
  onTogglePlaylist,
  onUpdateTrackMeta,
  onSaveLyrics,
  onAutoFetchLyrics,
  onSaveDiary,
  onDeleteTrack,
  onQueueTrackNext,
  onAddToQueueEnd,
  onMoveQueueTrack,
  onSwitchMode,
  onNavigate,
  onClose,
}: PlayerMorphIslandProps) {
  const { tr } = useI18n();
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

  // Interactive online metadata search state
  const [onlineSearchOpen, setOnlineSearchOpen] = useState(false);
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineResults, setOnlineResults] = useState<OnlineMetadataCandidate[]>([]);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [applyingCandidateId, setApplyingCandidateId] = useState<string | null>(null);

  useBackHandler(tagViewOpen, () => {
    setOnlineSearchOpen(false);
    setTagViewOpen(false);
  });

  const [queueExpanded, setQueueExpanded] = useState(false);
  const [queueWindow, setQueueWindow] = useState<{ start: number; end: number }>({
    start: 0,
    end: 80,
  });

  useEffect(() => {
    setTagViewOpen(false);
    setOnlineSearchOpen(false);
    setOnlineResults([]);
    setOnlineError(null);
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

  const handleSearchOnlineMetadata = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setOnlineError(tr('Sem conexão com a internet.', 'No internet connection.'));
      return;
    }
    setOnlineLoading(true);
    setOnlineError(null);
    try {
      const found = await searchOnlineTrackMetadata(q);
      setOnlineResults(found);
      if (found.length === 0) {
        setOnlineError(
          tr(
            'Nenhum resultado encontrado. Tente ajustar o título ou artista.',
            'No results found. Try refining the song title or artist.'
          )
        );
      }
    } catch {
      setOnlineError(tr('Erro ao pesquisar metadados online.', 'Failed to search metadata online.'));
    } finally {
      setOnlineLoading(false);
    }
  };

  const handleApplyOnlineCandidate = async (cand: OnlineMetadataCandidate) => {
    setApplyingCandidateId(cand.id);
    try {
      const fetchedCover = cand.coverFullUrl
        ? await fetchOnlineCoverAsDataUrl(cand.coverFullUrl)
        : undefined;
      const nextCover = fetchedCover || tagCoverUrl;
      const nextYear = cand.year >= 1900 && cand.year <= 2035 ? cand.year : track.releaseYear;
      setTagTitle(cand.title);
      setTagArtist(cand.artist);
      setTagAlbum(cand.album);
      setTagGenre(cand.genre);
      setTagYear(nextYear >= 1900 ? String(nextYear) : '');
      if (fetchedCover) setTagCoverUrl(fetchedCover);

      onUpdateTrackMeta(track.id, {
        title: cand.title || track.title,
        artist: cand.artist || track.artist,
        album: cand.album || track.album,
        genre: cand.genre || track.genre,
        releaseYear: nextYear,
        coverUrl: fetchedCover ? nextCover : undefined,
        applyCoverToAlbum: Boolean(fetchedCover) && applyCoverToAlbum,
        applyMetadataToAlbum: applyCoverToAlbum,
      });
      setOnlineSearchOpen(false);
      setTagViewOpen(false);
    } finally {
      setApplyingCandidateId(null);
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
      applyMetadataToAlbum: applyCoverToAlbum,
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
            <MarqueeText
              as="p"
              text={item.title}
              className={`text-[13.5px] font-semibold leading-tight ${
                isCurrent ? 'text-white' : 'text-white/90'
              }`}
            />
            <MarqueeText
              as="p"
              text={item.artist}
              className="text-[11.5px] text-white/55 mt-0.5"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <TrackQualityPill track={item} />
            <div className="text-right leading-tight">
              {itemFormat && (
                <p className="font-mono text-[10px] uppercase tracking-wider text-white/40">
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
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45 px-2 pb-1.5">
                    A seguir ({upNextAll.length})
                  </p>
                  <ReorderableQueueList
                    items={previewUpNext}
                    baseIndex={activeIdx + 1}
                    renderRow={(item) => renderQueueRow(item, false)}
                    onMove={onMoveQueueTrack}
                  />
                </div>
              )}

              {(hasMoreUpNext || activeIdx > 0) && (
                <button
                  type="button"
                  onClick={() => setQueueExpanded(true)}
                  className="w-full py-2 mt-1 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-zinc-200 hover:text-white transition-colors"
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

              <ReorderableQueueList
                items={expandedQueueSlice}
                baseIndex={safeStart}
                className="space-y-1.5"
                renderRow={(item) => renderQueueRow(item, item.id === track.id)}
                onMove={onMoveQueueTrack}
              />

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
  // MODE 2B: MOTOR DE ÁUDIO / HI-RES DIRECT PCM
  // ---------------------------------------------------------------------------
  if (mode === 'pipeline') {
    return (
      <PipelineIslandPanel
        track={track}
        hiResDirectMode={hiResDirectMode}
        onToggleHiResDirectMode={onToggleHiResDirectMode}
        onClose={onClose}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 3: LETRAS (Synced Lyrics + Speed/Offset + Offline LRC API)
  // ---------------------------------------------------------------------------
  if (mode === 'lyrics') {
    return (
      <LyricsIslandPanel
        track={track}
        isFetchingLyrics={isFetchingLyrics}
        palette={ambientPalette}
        onSeek={onSeek}
        onSaveLyrics={onSaveLyrics}
        onAutoFetchLyrics={onAutoFetchLyrics}
        onClose={onClose}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 4: DIÁRIO MUSICAL
  // ---------------------------------------------------------------------------
  if (mode === 'diary') {
    return (
      <DiaryIslandPanel
        track={track}
        isPlaying={isPlaying}
        onTogglePlay={onTogglePlay}
        onSaveDiary={onSaveDiary}
        onNavigate={onNavigate}
        onClose={onClose}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // MODE 5: DADOS DA MÚSICA (Album Cover Click / Track Menu — matching art direction)
  // ---------------------------------------------------------------------------
  const trackQuality = analyzeTrackAudioQuality(track);

  return (
    <div className="px-5 pt-4 pb-2 flex flex-col max-h-[64vh]">
      {/* Title Header */}
      <div className="flex items-center justify-between gap-2 pb-3.5 shrink-0">
        <h3 className="text-[18px] font-bold tracking-tight text-white">
          {tr('Dados da música', 'Track details')}
        </h3>
        <div className="flex items-center gap-1.5">
          {onSwitchMode && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              onClick={() => onSwitchMode('diary')}
              className="h-8 px-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center gap-1.5 text-[11px] font-medium text-white/85"
              aria-label={tr('Abrir diário musical', 'Open music diary')}
              title={tr('Diário Musical', 'Music Diary')}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{tr('Diário', 'Diary')}</span>
            </motion.button>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80"
            aria-label={tr('Recolher dados da música', 'Collapse track details')}
          >
            <ChevronDown className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      {/* Track Mini Header: Cover + Uppercase Title + Artist - Album + Technical Line + Like */}
      <div className="flex items-center gap-3.5 pb-4 border-b border-white/[0.08] shrink-0">
        <CoverArt
          src={track.coverUrl}
          alt={track.title}
          accentColor={track.accentColor}
          sizeClass="w-12 h-12"
          roundedClass="rounded-[12px]"
        />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-white uppercase tracking-tight leading-tight truncate">
            {track.title}
          </p>
          <p className="text-[12px] text-white/55 truncate mt-0.5">
            {track.artist} - {track.album}
          </p>
          <p className="font-mono text-[11px] text-white/38 tabular-nums truncate mt-0.5">
            {trackQuality.technicalSummary || activeQualityTag}
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.82 }}
          onClick={() => onToggleLike(track.id)}
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            track.liked
              ? 'bg-white text-black'
              : 'bg-white/[0.08] hover:bg-white/[0.14] text-white/75'
          }`}
          style={
            track.liked && ambientPalette
              ? { backgroundColor: ambientPalette.accentBright, color: '#050507' }
              : undefined
          }
          aria-label={
            track.liked
              ? tr('Remover dos favoritos', 'Remove from favorites')
              : tr('Favoritar música', 'Favorite track')
          }
        >
          <Heart className="w-4 h-4" fill={track.liked ? 'currentColor' : 'none'} />
        </motion.button>
      </div>

      {/* Body: Primary Vertical List + 2x2 Grid OR Inline Tag Editor */}
      {!tagViewOpen ? (
        <div className="overflow-y-auto no-scrollbar pt-2.5 pb-1 space-y-0.5">
          {onQueueTrackNext && (
            <button
              type="button"
              onClick={() => {
                onQueueTrackNext(track);
                onClose();
              }}
              className="w-full flex items-center gap-3.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
            >
              <ListMusic className="w-[17px] h-[17px] text-white shrink-0" />
              <span className="text-[14px] font-medium text-white/95 truncate">
                {tr('Tocar a seguir', 'Play next')}
              </span>
            </button>
          )}
          {onAddToQueueEnd && (
            <button
              type="button"
              onClick={() => {
                onAddToQueueEnd(track);
                onClose();
              }}
              className="w-full flex items-center gap-3.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
            >
              <ListPlus className="w-[17px] h-[17px] text-white shrink-0" />
              <span className="text-[14px] font-medium text-white/95 truncate">
                {tr('Adicionar à fila', 'Add to queue')}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate({ type: 'track-stats', trackId: track.id });
            }}
            className="w-full flex items-center gap-3.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
          >
            <Music2 className="w-[17px] h-[17px] text-white shrink-0" />
            <span className="text-[14px] font-medium text-white/95 truncate">
              {tr('Ir para música', 'Go to song')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate({ type: 'artist-detail', artistId: track.artistId });
            }}
            className="w-full flex items-center gap-3.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
          >
            <User className="w-[17px] h-[17px] text-white shrink-0" fill="currentColor" />
            <span className="text-[14px] font-medium text-white/95 truncate">
              {tr('Artistas', 'Artists')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate({ type: 'album-detail', albumId: track.albumId });
            }}
            className="w-full flex items-center gap-3.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
          >
            <Disc3 className="w-[17px] h-[17px] text-white shrink-0" />
            <span className="text-[14px] font-medium text-white/95 truncate">
              {tr('Álbum', 'Album')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onTogglePlaylist(track.id)}
            className="w-full flex items-center justify-between gap-3 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
          >
            <span className="flex items-center gap-3.5 min-w-0">
              <ListPlus className="w-[17px] h-[17px] text-white shrink-0" />
              <span className="text-[14px] font-medium text-white/95 truncate">
                {inPlaylist
                  ? tr('Na lista de reprodução', 'In playlist')
                  : tr('Adicionar à lista de reprodução', 'Add to playlist')}
              </span>
            </span>
            {inPlaylist && <Check className="w-4 h-4 text-white shrink-0" />}
          </button>

          {/* 2x2 Secondary Action Grid matching art direction */}
          <div className="pt-3 mt-2 border-t border-white/[0.08] grid grid-cols-2 gap-x-3 gap-y-1">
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
              className="flex items-center gap-2.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
            >
              <Tag className="w-[16px] h-[16px] text-white shrink-0" fill="currentColor" />
              <span className="text-[13.5px] font-medium text-white/92 truncate">
                {tr('Gêneros', 'Genres')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (onSwitchMode) {
                  onSwitchMode('lyrics');
                } else {
                  onClose();
                  onNavigate({ type: 'lyrics', trackId: track.id });
                }
              }}
              className="flex items-center gap-2.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
            >
              <FileText className="w-[16px] h-[16px] text-white shrink-0" />
              <span className="text-[13.5px] font-medium text-white/92 truncate">
                {tr('Letras', 'Lyrics')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTagViewOpen(true)}
              className="flex items-center gap-2.5 px-1.5 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
            >
              <Pencil className="w-[16px] h-[16px] text-white shrink-0" />
              <span className="text-[13.5px] font-medium text-white/92 truncate">
                {tr('Editar informações', 'Edit info')}
              </span>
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
              className={`flex items-center gap-2.5 px-1.5 py-2.5 rounded-xl text-left transition-colors ${
                confirmDelete
                  ? 'bg-white/[0.16] text-white'
                  : 'hover:bg-white/[0.07] text-white/92'
              }`}
            >
              <Trash2 className="w-[16px] h-[16px] text-white shrink-0" />
              <span className="text-[13.5px] font-medium truncate">
                {confirmDelete ? tr('Confirmar?', 'Confirm?') : tr('Excluir', 'Delete')}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-3 pb-1 space-y-2.5 overflow-y-auto no-scrollbar max-h-[68vh]">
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
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.12] hover:bg-white hover:text-black text-[11px] font-medium text-white transition-colors"
                >
                  <ImagePlus className="w-3 h-3" />
                  <span>{tr('Capa (galeria)', 'Cover (gallery)')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !onlineSearchOpen;
                    setOnlineSearchOpen(nextOpen);
                    if (nextOpen && onlineResults.length === 0) {
                      const q = `${tagTitle || track.title} ${tagArtist || track.artist}`.trim();
                      setOnlineQuery(q);
                      void handleSearchOnlineMetadata(q);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                    onlineSearchOpen
                      ? 'mono-cta font-semibold'
                      : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.16] hover:text-white'
                  }`}
                >
                  <Search className="w-3 h-3" />
                  <span>{tr('Pesquisar online', 'Search online')}</span>
                </button>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-white/60 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyCoverToAlbum}
                  onChange={(e) => setApplyCoverToAlbum(e.target.checked)}
                  className="accent-white rounded"
                />
                <span>
                  {tr(
                    'Aplicar metadados e capa a todo o álbum',
                    'Apply metadata & cover to entire album'
                  )}
                </span>
              </label>
            </div>
          </div>

          {/* Online Metadata Search Drawer */}
          {onlineSearchOpen && (
            <div className="rounded-2xl bg-[#16161B] border border-white/[0.14] p-2.5 space-y-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={onlineQuery}
                  onChange={(e) => setOnlineQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchOnlineMetadata(onlineQuery);
                  }}
                  placeholder={tr('Música, artista ou álbum...', 'Song, artist or album...')}
                  className="flex-1 min-w-0 bg-white/[0.08] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white focus:border-white/40 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={onlineLoading}
                  onClick={() => void handleSearchOnlineMetadata(onlineQuery)}
                  className="px-3 py-1.5 rounded-xl mono-cta text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-60"
                >
                  {onlineLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>{tr('Buscar', 'Search')}</span>
                </button>
              </div>

              {onlineError && (
                <p className="text-[11px] text-zinc-300 px-1">{onlineError}</p>
              )}

              {onlineLoading && (
                <div className="py-3 flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  <span>{tr('Buscando metadados online...', 'Searching metadata online...')}</span>
                </div>
              )}

              {!onlineLoading && onlineResults.length > 0 && (
                <div className="max-h-44 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                  {onlineResults.map((cand) => {
                    const isApplying = applyingCandidateId === cand.id;
                    return (
                      <div
                        key={cand.id}
                        className="flex items-center gap-2.5 rounded-xl bg-white/[0.05] border border-white/[0.06] p-1.5"
                      >
                        <CoverArt
                          src={cand.coverThumbUrl || ''}
                          alt={cand.title}
                          accentColor="#A1A1AA"
                          sizeClass="w-10 h-10"
                          roundedClass="rounded-lg"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">
                            {cand.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {cand.artist} · {cand.album}
                          </p>
                          <p className="text-[9.5px] text-zinc-500 truncate">
                            {cand.genre}
                            {cand.year >= 1900 ? ` · ${cand.year}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={applyingCandidateId !== null}
                          onClick={() => void handleApplyOnlineCandidate(cand)}
                          className="px-2.5 py-1.5 rounded-full mono-cta text-[11px] font-semibold shrink-0 inline-flex items-center gap-1 disabled:opacity-60"
                        >
                          {isApplying ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Check className="w-3 h-3" />
                          )}
                          <span>{tr('Aplicar', 'Apply')}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={tagTitle}
              onChange={(e) => setTagTitle(e.target.value)}
              placeholder={tr('Título', 'Title')}
              className="col-span-2 bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
            />
            <input
              type="text"
              value={tagArtist}
              onChange={(e) => setTagArtist(e.target.value)}
              placeholder={tr('Artista', 'Artist')}
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
            />
            <input
              type="text"
              value={tagAlbum}
              onChange={(e) => setTagAlbum(e.target.value)}
              placeholder={tr('Álbum', 'Album')}
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
            />
            <input
              type="text"
              value={tagGenre}
              onChange={(e) => setTagGenre(e.target.value)}
              placeholder={tr('Gênero', 'Genre')}
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
            />
            <input
              type="number"
              value={tagYear}
              onChange={(e) => setTagYear(e.target.value)}
              placeholder={tr('Ano', 'Year')}
              className="bg-white/[0.08] border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white focus:border-white/40 focus:outline-none"
            />
          </div>
          <p className="font-mono text-[11px] text-white/55 truncate">
            {track.qualityLine} · {formatDuration(track.durationSec)}
          </p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setOnlineSearchOpen(false);
                setTagViewOpen(false);
              }}
              className="px-3.5 py-2 rounded-full bg-white/[0.1] text-xs font-medium text-white/85 hover:text-white"
            >
              {tr('Voltar', 'Back')}
            </button>
            <button
              type="button"
              onClick={handleSaveInlineTags}
              className="px-4 py-2 rounded-full mono-cta text-xs font-semibold"
            >
              {tr('Salvar informações', 'Save info')}
            </button>
          </div>
        </div>
      )}

      <div className="mt-2.5 mx-0 h-px bg-white/[0.08] shrink-0" />
    </div>
  );
}
