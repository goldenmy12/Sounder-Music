import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  Copy,
  Globe,
  Heart,
  ImagePlus,
  MoreHorizontal,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import { buildTimelineForEvents } from '../analytics/statsEngine';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import { useCoverAmbientPalette, useIsLightTheme } from '../audio/coverPalette';
import { summarizeTracksAudioProfile } from '../audio/moodAnalyzer';
import { TrackQualityPill } from '../components/AudioQualityBadge';
import { MarqueeText } from '../components/MarqueeText';
import {
  computeMissingAlbumTracks,
  getCachedAlbumTracklistSync,
  resolveAlbumTracklistOfflineFirst,
  type CachedAlbumTracklist,
} from '../audio/albumMetadataStore';
import {
  getCachedArtistProfileSync,
  resolveArtistProfileOfflineFirst,
  saveCustomArtistPhoto,
  searchOnlineArtistPhotos,
  type CachedArtistProfile,
  type OnlineArtistPhotoCandidate,
} from '../audio/artistMetadataStore';
import {
  fetchOnlineCoverAsDataUrl,
  searchOnlineAlbumCovers,
  type OnlineAlbumCoverCandidate,
} from '../audio/trackEnrichmentStore';
import {
  extractTrackArtists,
  optimizeCoverBlobToDataUrl,
  trackBelongsToArtist,
} from '../audio/metadataParser';
import { CoverArt } from '../components/CoverArt';
import { useBlurredBackdropUrl } from '../utils/blurredCoverCache';
import { triggerHaptic } from '../utils/haptics';

interface CoverPhotoPickerModalProps {
  open: boolean;
  mode: 'album' | 'artist';
  subjectTitle: string;
  initialQuery: string;
  onClose: () => void;
  onPickDevice: () => void;
  onSelectOnlineUrl: (url: string) => Promise<void>;
}

function CoverPhotoPickerModal({
  open,
  mode,
  subjectTitle,
  initialQuery,
  onClose,
  onPickDevice,
  onSelectOnlineUrl,
}: CoverPhotoPickerModalProps) {
  const { tr } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [albumCandidates, setAlbumCandidates] = useState<OnlineAlbumCoverCandidate[]>([]);
  const [artistCandidates, setArtistCandidates] = useState<OnlineArtistPhotoCandidate[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBackHandler(open, onClose);

  const runSearch = async (searchText: string) => {
    const clean = searchText.trim();
    if (!clean) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMsg(tr('Sem ligação à internet no momento.', 'No internet connection right now.'));
      return;
    }
    setSearching(true);
    setErrorMsg(null);
    try {
      if (mode === 'album') {
        const res = await searchOnlineAlbumCovers(clean);
        setAlbumCandidates(res);
        if (res.length === 0) {
          setErrorMsg(tr('Nenhuma capa encontrada para esta busca.', 'No covers found for this query.'));
        }
      } else {
        const res = await searchOnlineArtistPhotos(clean);
        setArtistCandidates(res);
        if (res.length === 0) {
          setErrorMsg(tr('Nenhuma foto encontrada para este artista.', 'No photos found for this artist.'));
        }
      }
    } catch {
      setErrorMsg(tr('Falha ao buscar imagens online.', 'Failed to search images online.'));
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setAlbumCandidates([]);
    setArtistCandidates([]);
    setErrorMsg(null);
    setApplyingId(null);
    if (initialQuery.trim() && (typeof navigator === 'undefined' || navigator.onLine)) {
      void runSearch(initialQuery);
    }
  }, [open, initialQuery, mode]);

  if (!open) return null;

  const isAlbum = mode === 'album';
  const items = isAlbum
    ? albumCandidates.map((c) => ({
        id: c.id,
        thumb: c.thumbUrl || c.fullUrl,
        full: c.fullUrl,
        label: c.title,
        sub: [c.artist, c.year].filter(Boolean).join(' · ') || c.source.toUpperCase(),
      }))
    : artistCandidates.map((c) => ({
        id: c.id,
        thumb: c.imageUrl,
        full: c.imageUrl,
        label: c.name,
        sub: c.source.toUpperCase(),
      }));

  return (
    <div
      className="fixed inset-0 z-50 modal-backdrop-blur flex items-end sm:items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 20, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 20, scale: 0.98 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass liquid-glass-modal w-full max-w-md rounded-3xl flex flex-col max-h-[86vh]"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white truncate">
              {isAlbum
                ? tr('Alterar capa do álbum', 'Change album cover')
                : tr('Alterar foto do artista', 'Change artist photo')}
            </h3>
            <p className="text-[11px] text-[#8E8FA6] truncate mt-0.5">{subjectTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full flex items-center justify-center"
            aria-label={tr('Fechar', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Device Upload Button */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onPickDevice();
            }}
            className="w-full py-3 px-4 rounded-2xl bg-white/[0.1] hover:bg-white/[0.16] border border-white/25 flex items-center justify-between gap-3 transition-colors text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/[0.12] flex items-center justify-center text-white shrink-0">
                <Upload className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">
                  {tr('Escolher do dispositivo', 'Choose from device')}
                </p>
                <p className="text-[11px] text-[#9E9FB8] truncate">
                  {tr('Galeria, fotos ou arquivos locais', 'Gallery, photos, or local files')}
                </p>
              </div>
            </div>
            <ImagePlus className="w-4 h-4 text-white shrink-0" />
          </button>

          {/* Online Search */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8E8FA6]">
              <Globe className="w-3.5 h-3.5 text-zinc-300" />
              <span>{tr('Ou selecionar uma imagem online', 'Or pick an image online')}</span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(query);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#75768C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    isAlbum
                      ? tr('Nome do álbum ou artista...', 'Album or artist name...')
                      : tr('Nome do artista ou banda...', 'Artist or band name...')
                  }
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#0C0C0F] border border-white/[0.08] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="px-3.5 py-2 rounded-xl mono-cta text-xs font-semibold disabled:opacity-50 transition-colors shrink-0"
              >
                {searching ? tr('Buscando...', 'Searching...') : tr('Buscar', 'Search')}
              </button>
            </form>

            {searching && items.length === 0 ? (
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-square rounded-2xl bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            ) : errorMsg && items.length === 0 ? (
              <p className="text-xs text-[#8E8FA6] text-center py-6 px-3">{errorMsg}</p>
            ) : items.length > 0 ? (
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                {items.map((item) => {
                  const busy = applyingId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={Boolean(applyingId)}
                      onClick={async () => {
                        setApplyingId(item.id);
                        try {
                          await onSelectOnlineUrl(item.full);
                          onClose();
                        } finally {
                          setApplyingId(null);
                        }
                      }}
                      className="group relative aspect-square rounded-2xl overflow-hidden bg-[#141418] border border-white/[0.08] hover:border-white/50 transition-all text-left disabled:opacity-60"
                    >
                      <img
                        src={item.thumb}
                        alt={item.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="theme-keep-dark pointer-events-none absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
                        <p className="text-[10px] font-medium text-white truncate">{item.label}</p>
                        <p className="text-[9px] text-white/65 truncate">{item.sub}</p>
                      </div>
                      {busy && (
                        <div className="theme-keep-dark absolute inset-0 bg-black/65 flex items-center justify-center">
                          <RefreshCw className="w-4 h-4 text-white animate-spin" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
import {
  AlbumDonutChart,
  AnimatedNumber,
  MusicalRadarChart,
  PeakHourClockChart,
  TimelineBarChart,
} from '../components/SounderCharts';
import {
  formatDuration,
  formatRelativeTimePt,
  slugifyId,
  toLocalDateKey,
} from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import { useListLongPress } from '../hooks/useLongPress';
import { useI18n } from '../i18n/translations';
import type {
  AppScreen,
  AudioProfile,
  DerivedAlbum,
  DerivedArtist,
  ListeningEvent,
  TimelineFilter,
  Track,
} from '../types/music';

function CompareFriendIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <line
        x1="10"
        y1="3.5"
        x2="10"
        y2="16.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.7"
      />
      <rect x="4.5" y="7.5" width="3.5" height="5" rx="1.75" fill="currentColor" />
      <rect x="12" y="7.5" width="3.5" height="5" rx="1.75" fill="currentColor" />
    </svg>
  );
}

function buildPeakClockData(
  events: ListeningEvent[],
  subjectName?: string,
  isEn = false
): {
  hourlyCounts: number[];
  peakHour: number | null;
  avgPerDay: number;
  insight: string;
} {
  const hourlyCounts = new Array<number>(24).fill(0);
  const activeDates = new Set<string>();

  events.forEach((ev) => {
    const dt = new Date(ev.playedAtIso);
    const h = dt.getHours();
    if (h >= 0 && h < 24) hourlyCounts[h] += 1;
    activeDates.add(toLocalDateKey(dt));
  });

  const maxCount = Math.max(...hourlyCounts);
  const peakHour = maxCount > 0 ? hourlyCounts.indexOf(maxCount) : null;
  const avgPerDay =
    events.length > 0 ? Math.max(1, Math.round(events.length / Math.max(1, activeDates.size))) : 0;

  const target = subjectName ? subjectName : isEn ? 'this selection' : 'esta seleção';
  let insight = subjectName
    ? isEn
      ? `Play ${subjectName} to reveal which hours of the day you listen most.`
      : `Ouça ${subjectName} para revelar em quais horas do dia você mais escuta esse artista.`
    : isEn
      ? 'Play this selection a few times to map your real peak listening hours.'
      : 'Toque esta seleção algumas vezes para mapear seus horários de pico reais.';
  if (peakHour !== null) {
    const hFmt = `${String(peakHour).padStart(2, '0')}h`;
    if (peakHour >= 0 && peakHour <= 5) {
      insight = isEn
        ? `Late-night presence: at ${hFmt} you listen to ${target} strongest on headphones.`
        : `Presença de madrugada: às ${hFmt} você costuma ouvir ${target} com mais força nos fones.`;
    } else if (peakHour >= 6 && peakHour <= 11) {
      insight = isEn
        ? `Morning companion: peaks at ${hFmt}, when ${target} sets your daily pace.`
        : `Companhia matinal: pico às ${hFmt}, quando ${target} abre o ritmo do seu dia.`;
    } else if (peakHour >= 12 && peakHour <= 17) {
      insight = isEn
        ? `Afternoon energy: around ${hFmt}, ${target} dominates your daily rotation.`
        : `Energia da tarde: às ${hFmt} ${target} domina sua rotação diária.`;
    } else {
      insight = isEn
        ? `Confirmed night vibe: peaks at ${hFmt}, when you dive deepest into ${target}.`
        : `Clima noturno confirmado: pico às ${hFmt}, horário em que você mais mergulha no som de ${target}.`;
    }
  }

  return { hourlyCounts, peakHour, avgPerDay, insight };
}

function buildRadarInsightForSubject(
  name: string,
  plays: number,
  profile: AudioProfile,
  isEn = false
): { traits: string[]; insight: string } {
  const traits: string[] = [];
  const isMelancholic = profile.melancolia >= 56 && profile.melancolia >= profile.alegria;
  const isJoyful = profile.alegria >= 62 && profile.alegria > profile.melancolia + 8;

  if (isMelancholic) traits.push(isEn ? 'Melancholic' : 'Melancólico');
  else if (isJoyful) traits.push(isEn ? 'Joyful & Vibrant' : 'Alegre & Vibrante');
  else traits.push(isEn ? 'Balanced' : 'Equilibrado');

  if (profile.energia >= 70) traits.push(isEn ? 'Energetic' : 'Energético');
  else if (profile.atmosfera >= 60) traits.push(isEn ? 'Atmospheric' : 'Atmosférico');
  else traits.push(isEn ? 'Melodic' : 'Melódico');

  if (profile.dancabilidade >= 68) traits.push(isEn ? 'Groovy' : 'Pulsante');
  else if (profile.melancolia >= 50) traits.push(isEn ? 'Introspective' : 'Introspectivo');
  else traits.push(isEn ? 'Fluid' : 'Fluido');

  const moodSummary = isMelancholic
    ? isEn
      ? 'a more melancholic and introspective mood'
      : 'clima mais melancólico e introspectivo'
    : isJoyful
      ? isEn
        ? 'an upbeat, joyful and engaging sound'
        : 'sonoridade alegre, positiva e envolvente'
      : profile.energia >= 70
        ? isEn
          ? 'high energy and intense rhythm'
          : 'alta energia e ritmo intenso'
        : isEn
          ? 'balanced and atmospheric texture'
          : 'textura equilibrada e atmosférica';

  const insight =
    plays === 0
      ? isEn
        ? `Sound profile analyzed for "${name}": ${moodSummary} — press play to cross-reference with your history.`
        : `Perfil sonoro analisado para "${name}": ${moodSummary} — dê o primeiro play para cruzar com seu histórico.`
      : plays >= 5
        ? isEn
          ? `"${name}" counts ${plays} plays with ${moodSummary} and a distinct signature.`
          : `"${name}" soma ${plays} reproduções com ${moodSummary} e assinatura bem marcada.`
        : isEn
          ? `"${name}" brings ${moodSummary} (${plays} ${plays === 1 ? 'play' : 'plays'}).`
          : `"${name}" traz ${moodSummary} (${plays} ${plays === 1 ? 'reprodução' : 'reproduções'}).`;

  return { traits, insight };
}

function SwipeableMetricCarousel({
  plays,
  totalMinutes,
  lastPlayedIso,
  tracks,
  subjectName,
  peakHour,
  glassBg,
  accentColor,
}: {
  plays: number;
  totalMinutes: number;
  lastPlayedIso?: string;
  tracks: Track[];
  subjectName?: string;
  peakHour?: number | null;
  glassBg?: string;
  accentColor?: string;
}) {
  const { tr } = useI18n();
  const [activePage, setActivePage] = useState(0);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const summary = useMemo(() => summarizeTracksAudioProfile(tracks), [tracks]);

  const moodLabel = useMemo(() => {
    const map: Record<string, string> = {
      Melancólico: tr('Melancólico', 'Melancholic'),
      Energético: tr('Energético', 'Energetic'),
      Calmo: tr('Calmo', 'Calm'),
      Nostálgico: tr('Nostálgico', 'Nostalgic'),
      Focado: tr('Focado', 'Focused'),
    };
    return map[summary.dominantMood] ?? summary.dominantMood;
  }, [summary.dominantMood, tr]);

  const topTrack = useMemo(
    () => [...tracks].sort((a, b) => b.plays - a.plays)[0],
    [tracks]
  );

  const insightSentence = useMemo(() => {
    const label = subjectName || tr('esta seleção', 'this selection');
    if (plays === 0) {
      return tr(
        `Ouça ${label} para desbloquear insights de mood, BPM e horário favorito.`,
        `Play ${label} to unlock mood, BPM, and peak listening insights.`
      );
    }
    const bpmPart = summary.avgBpm ? `${summary.avgBpm} BPM` : '';
    const peakPart =
      peakHour !== null && peakHour !== undefined
        ? tr(
            ` · pico às ${String(peakHour).padStart(2, '0')}h`,
            ` · peaks at ${String(peakHour).padStart(2, '0')}h`
          )
        : '';
    if (summary.melancholySharePct >= 45) {
      return tr(
        `Predominância melancólica (${summary.melancholySharePct}% das faixas, ${bpmPart})${peakPart}${topTrack ? ` — destaque para "${topTrack.title}".` : '.'}`,
        `Melancholic leaning (${summary.melancholySharePct}% of tracks, ${bpmPart})${peakPart}${topTrack ? ` — led by "${topTrack.title}".` : '.'}`
      );
    }
    if (summary.avgEnergy >= 70) {
      return tr(
        `Som de alta energia (${summary.avgEnergy}%, ${bpmPart})${peakPart}${topTrack ? ` — carro-chefe: "${topTrack.title}".` : '.'}`,
        `High-energy profile (${summary.avgEnergy}%, ${bpmPart})${peakPart}${topTrack ? ` — anchor track: "${topTrack.title}".` : '.'}`
      );
    }
    return tr(
      `Clima ${moodLabel.toLowerCase()} em ${bpmPart || 'ritmo estável'}${peakPart}${topTrack ? ` · favorita: "${topTrack.title}".` : '.'}`,
      `${moodLabel} vibe at ${bpmPart || 'steady tempo'}${peakPart}${topTrack ? ` · top track: "${topTrack.title}".` : '.'}`
    );
  }, [subjectName, plays, summary, peakHour, topTrack, moodLabel, tr]);

  const jumpToPage = (pageIdx: 0 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ left: pageIdx * el.clientWidth, behavior: 'smooth' });
    setActivePage(pageIdx);
  };

  const glassStyle = glassBg
    ? ({
        ['--glass-bg' as string]: glassBg,
        ['--glass-bg-light' as string]: glassBg,
      } as React.CSSProperties)
    : undefined;

  return (
    <div className="space-y-2">
      <div
        ref={scrollerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth > 0) {
            setActivePage(el.scrollLeft > el.clientWidth * 0.45 ? 1 : 0);
          }
        }}
        className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar gap-3"
      >
        <div className="w-full shrink-0 snap-start">
          <MetricTriplet
            plays={plays}
            totalMinutes={totalMinutes}
            lastPlayedIso={lastPlayedIso}
            glassBg={glassBg}
          />
        </div>
        <div
          style={glassStyle}
          className={`w-full shrink-0 snap-start rounded-2xl p-3 flex flex-col justify-between gap-2 ${
            glassBg ? 'liquid-glass' : 'bg-[#151518]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="px-2 py-0.5 rounded-full bg-white/[0.12] text-[10.5px] font-semibold shrink-0"
                style={accentColor ? { color: accentColor } : undefined}
              >
                {moodLabel}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.08] font-mono text-[10.5px] text-zinc-200 tabular-nums shrink-0">
                {summary.avgBpm || '—'} BPM
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.08] font-mono text-[10.5px] text-white/85 tabular-nums shrink-0">
                {summary.avgEnergy}% {tr('Energia', 'Energy')}
              </span>
            </div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 shrink-0">
              Insights
            </span>
          </div>
          <MarqueeText
            as="p"
            text={insightSentence}
            className="text-xs text-zinc-200"
          />
        </div>
      </div>

      {/* 2-dot pagination indicator */}
      <div className="flex items-center justify-center gap-2">
        {[0, 1].map((idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => jumpToPage(idx as 0 | 1)}
            aria-label={
              idx === 0
                ? tr('Ver métricas principais', 'View main metrics')
                : tr('Ver insights sonoros', 'View audio insights')
            }
            style={
              activePage === idx && accentColor
                ? { backgroundColor: accentColor }
                : undefined
            }
            className={`h-1.5 rounded-full transition-all duration-200 ${
              activePage === idx ? 'w-5 bg-white' : 'w-1.5 bg-white/25'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

function MetricTriplet({
  plays,
  totalMinutes,
  lastPlayedIso,
  glassBg,
}: {
  plays: number;
  totalMinutes: number;
  lastPlayedIso?: string;
  glassBg?: string;
}) {
  const { tr } = useI18n();
  const cardClass = glassBg ? 'liquid-glass rounded-2xl p-3' : 'bg-[#151518] rounded-2xl p-3';
  const glassStyle = glassBg
    ? ({
        ['--glass-bg' as string]: glassBg,
        ['--glass-bg-light' as string]: glassBg,
      } as React.CSSProperties)
    : undefined;

  return (
    <div className="grid grid-cols-3 gap-2.5">
      <div style={glassStyle} className={cardClass}>
        <p className="font-mono text-lg font-semibold text-white tabular-nums">
          <AnimatedNumber value={totalMinutes} duration={0.7} />
          <span className="text-[11px] font-sans font-normal text-zinc-400 ml-0.5">min</span>
        </p>
        <p className="text-[11px] text-zinc-400 mt-0.5">{tr('Tempo total', 'Total time')}</p>
      </div>
      <div style={glassStyle} className={`${cardClass} min-w-0`}>
        <MarqueeText
          as="p"
          text={formatRelativeTimePt(lastPlayedIso)}
          className="text-base font-semibold text-white"
        />
        <p className="text-[11px] text-zinc-400 mt-1">{tr('Última repro.', 'Last play')}</p>
      </div>
      <div style={glassStyle} className={cardClass}>
        <p className="font-mono text-lg font-semibold text-white tabular-nums">
          <AnimatedNumber value={plays} duration={0.7} />
          <span className="text-[11px] font-sans font-normal text-zinc-400 ml-0.5">
            /{tr('Vezes', 'Plays')}
          </span>
        </p>
        <p className="text-[11px] text-zinc-400 mt-0.5">{tr('Repro total', 'Total plays')}</p>
      </div>
    </div>
  );
}

function TopThreeStrip({
  tracks,
  onPlayTrack,
  onOpenTrack,
  currentTrackId,
  isPlaying,
}: {
  tracks: Track[];
  onPlayTrack: (track: Track) => void;
  onOpenTrack?: (track: Track) => void;
  currentTrackId?: string | null;
  isPlaying?: boolean;
}) {
  const { tr } = useI18n();
  const top3 = [...tracks].sort((a, b) => b.plays - a.plays).slice(0, 3);
  if (top3.length === 0) return null;

  return (
    <section className="space-y-3">
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
        {tr('FAIXA MAIS OUVIDA', 'TOP PLAYED TRACKS')}
      </h3>
      <div className="grid grid-cols-3 gap-2.5">
        {top3.map((t, idx) => {
          const playingNow = Boolean(isPlaying && currentTrackId === t.id);
          return (
            <div key={t.id} className="text-left group min-w-0">
              <button
                type="button"
                onClick={() => onPlayTrack(t)}
                className="relative block w-full"
                aria-label={`Tocar ${t.title}`}
              >
                <CoverArt
                  src={t.coverUrl}
                  alt={t.title}
                  accentColor={t.accentColor}
                  sizeClass="w-full aspect-square"
                  roundedClass="rounded-xl"
                  isPlaying={playingNow}
                  showEqualizer={playingNow}
                />
                <span className="theme-keep-dark absolute bottom-2 left-2 font-mono text-xs font-bold text-white bg-black/75 px-1.5 py-0.5 rounded-md">
                  #{idx + 1}
                </span>
              </button>
              <div className="flex items-end justify-between gap-1 mt-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => (onOpenTrack ? onOpenTrack(t) : onPlayTrack(t))}
                  className="min-w-0 text-left flex-1"
                >
                  <MarqueeText
                    as="p"
                    text={t.title}
                    className={`text-[11px] font-semibold transition-colors ${
                      playingNow ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                    }`}
                  />
                  <MarqueeText
                    as="p"
                    text={t.artist}
                    className="text-[10px] text-[#7E7F96]"
                  />
                </button>
                <span className="font-mono text-xs text-[#9A9BB2] tabular-nums shrink-0">
                  {t.plays}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ============================================================================
 * 1. TRACK STATS SCREEN
 * ============================================================================ */
interface TrackStatsScreenProps {
  track: Track;
  allTracks: Track[];
  events: ListeningEvent[];
  onBack: () => void;
  onPlayTrack: (track: Track) => void;
  onNavigate: (screen: AppScreen) => void;
}

export function TrackStatsScreen({
  track,
  allTracks,
  events,
  onBack,
  onPlayTrack,
  onNavigate,
}: TrackStatsScreenProps) {
  const { tr } = useI18n();
  const isEn = tr('pt', 'en') === 'en';
  const [menuOpen, setMenuOpen] = useState(false);

  useBackHandler(menuOpen, () => setMenuOpen(false));

  const trackEvents = useMemo(
    () => events.filter((e) => e.trackId === track.id),
    [events, track.id]
  );
  const albumTracks = useMemo(
    () => allTracks.filter((t) => t.albumId === track.albumId),
    [allTracks, track.albumId]
  );

  const timelineByFilter = useMemo(() => buildTimelineForEvents(trackEvents), [trackEvents]);
  const peakClock = useMemo(
    () => buildPeakClockData(trackEvents, track.title, isEn),
    [trackEvents, track.title, isEn]
  );
  const totalMinutes = Math.round(
    trackEvents.reduce((sum, e) => sum + e.listenedSec, 0) / 60
  );

  const trackSummary = useMemo(() => summarizeTracksAudioProfile([track]), [track]);

  const liveProfile: AudioProfile = trackSummary.radarProfile;

  const radarMeta = buildRadarInsightForSubject(
    track.title,
    track.plays,
    liveProfile,
    isEn
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-40 space-y-7"
    >
      {/* Top Bar */}
      <header className="relative flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center transition-colors"
          aria-label="Voltar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center transition-colors"
            aria-label={tr('Opções da música', 'Song options')}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              className="fixed inset-0 z-20"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
          )}

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                className="liquid-glass-modal absolute right-0 mt-2 w-48 rounded-2xl p-1.5 z-30"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate({ type: 'album-detail', albumId: track.albumId });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs text-white transition-colors"
                >
                  {tr('Ir para o álbum', 'Go to album')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate({ type: 'artist-detail', artistId: track.artistId });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs text-white transition-colors"
                >
                  {tr('Ir para o artista', 'Go to artist')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate({ type: 'lyrics', trackId: track.id });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left text-xs text-white transition-colors"
                >
                  {tr('Ver letra', 'View lyrics')}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* Track Hero Split Card */}
      <div className="flex items-start gap-4">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'album-detail', albumId: track.albumId })}
          className="shrink-0 group"
          aria-label={tr(`Abrir álbum ${track.album}`, `Open album ${track.album}`)}
        >
          <CoverArt
            src={track.coverUrl}
            alt={track.title}
            accentColor={track.accentColor}
            sizeClass="w-[152px] h-[152px]"
            roundedClass="rounded-[20px]"
          />
        </button>

        <div className="min-w-0 flex-1 space-y-0.5">
          <MarqueeText
            as="h1"
            text={track.title}
            className="text-[18px] font-medium text-white uppercase leading-tight"
          />
          <button
            type="button"
            onClick={() => onNavigate({ type: 'artist-detail', artistId: track.artistId })}
            className="block max-w-full text-left"
          >
            <MarqueeText
              as="span"
              text={track.artist}
              className="text-[15px] font-normal text-zinc-300 hover:text-white transition-colors"
            />
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'album-detail', albumId: track.albumId })}
            className="block max-w-full text-left"
          >
            <MarqueeText
              as="span"
              text={track.album}
              className="text-xs text-[#9A9BB2] hover:text-white transition-colors uppercase"
            />
          </button>

          <div className="font-mono text-[10.5px] text-[#7E7F96] leading-[1.45] pt-1.5 tabular-nums">
            <p>{formatDuration(track.durationSec)} min</p>
            <p>Ano: {track.releaseYear >= 1900 ? track.releaseYear : '—'}</p>
            <p className="uppercase line-clamp-2">{track.qualityLine}</p>
          </div>

          <div className="pt-2.5">
            <button
              type="button"
              onClick={() => onPlayTrack(track)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full mono-cta text-xs font-medium transition-colors active:scale-95"
            >
              <Play className="w-3.5 h-3.5" fill="currentColor" />
              <span>Tocar</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3 Quick Stat Cards + Swipeable Insights */}
      <SwipeableMetricCarousel
        plays={track.plays}
        totalMinutes={totalMinutes}
        lastPlayedIso={track.lastPlayedIso}
        tracks={[track]}
        subjectName={track.title}
        peakHour={peakClock.peakHour}
      />

      {/* LINHA DO TEMPO (Track-only events) */}
      <TimelineBarChart timelineByFilter={timelineByFilter} />

      {/* HORÁRIO DE PICO (Track-only events with thermal silver-to-red gradient) */}
      <div className="pt-2 border-t border-white/[0.06]">
        <PeakHourClockChart
          hourlyValues={peakClock.hourlyCounts}
          peakHour={peakClock.peakHour}
          avgPerDay={peakClock.avgPerDay}
          insight={peakClock.insight}
          events={trackEvents}
          subjectName={track.title}
        />
      </div>

      {/* RADAR MUSICAL */}
      <div className="pt-2 border-t border-white/[0.06]">
        <MusicalRadarChart
          profile={liveProfile}
          traits={radarMeta.traits}
          insight={radarMeta.insight}
        />
      </div>

      {/* FAIXA MAIS OUVIDA */}
      <div className="pt-2 border-t border-white/[0.06]">
        <TopThreeStrip
          tracks={albumTracks.length >= 2 ? albumTracks : allTracks}
          onPlayTrack={onPlayTrack}
          onOpenTrack={(t) => onNavigate({ type: 'track-stats', trackId: t.id })}
        />
      </div>
    </motion.div>
  );
}

/* ============================================================================
 * 2. ALBUM DETAIL SCREEN
 * ============================================================================ */
interface AlbumDetailScreenProps {
  albumId: string;
  albums: DerivedAlbum[];
  allTracks: Track[];
  events: ListeningEvent[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onNavigate: (screen: AppScreen) => void;
  onUpdateAlbumCover?: (albumId: string, coverUrl: string) => void;
}

const DONUT_COLORS = ['#E4E4E7', '#5EE0B5', '#E87564', '#5B8DEF'];

function sortAlbumTracksInOrder(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => {
    const aNum = a.trackNumber && a.trackNumber > 0 ? a.trackNumber : Number.MAX_SAFE_INTEGER;
    const bNum = b.trackNumber && b.trackNumber > 0 ? b.trackNumber : Number.MAX_SAFE_INTEGER;
    if (aNum !== bNum) return aNum - bNum;
    return 0;
  });
}

export function AlbumDetailScreen({
  albumId,
  albums,
  allTracks,
  events,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayTrack,
  onOpenTrackMenu,
  onNavigate,
  onUpdateAlbumCover,
}: AlbumDetailScreenProps) {
  const { tr } = useI18n();
  const isEn = tr('pt', 'en') === 'en';
  const album = albums.find((a) => a.id === albumId) ?? albums[0];

  const [viewMode, setViewMode] = useState<'Músicas' | 'Stats'>('Músicas');
  const [albumTrackFilter, setAlbumTrackFilter] = useState<
    'order' | 'liked' | 'name' | 'plays' | 'duration'
  >('order');
  const [albumFilterMenuOpen, setAlbumFilterMenuOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAllMissing, setShowAllMissing] = useState(false);

  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(albumFilterMenuOpen, () => setAlbumFilterMenuOpen(false));
  const trackLongPress = useListLongPress(onOpenTrackMenu);
  const [artistAvatarUrl, setArtistAvatarUrl] = useState<string | null>(() =>
    album ? (getCachedArtistProfileSync(album.artist)?.photoDataUrl ?? null) : null
  );
  const [artistAvatarFailed, setArtistAvatarFailed] = useState(false);
  const [cachedAlbumTracklist, setCachedAlbumTracklist] = useState<CachedAlbumTracklist | null>(
    () => (album ? (getCachedAlbumTracklistSync(album.artist, album.title) ?? null) : null)
  );
  const [refreshingAlbumMeta, setRefreshingAlbumMeta] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const albumCoverInputRef = useRef<HTMLInputElement | null>(null);

  const displayTracks = useMemo(
    () => (album ? sortAlbumTracksInOrder(allTracks.filter((t) => t.albumId === album.id)) : []),
    [album, allTracks]
  );

  const filteredAlbumTracks = useMemo(() => {
    let list = [...displayTracks];
    if (albumTrackFilter === 'liked') {
      list = list.filter((t) => t.liked);
    } else if (albumTrackFilter === 'name') {
      list.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    } else if (albumTrackFilter === 'plays') {
      list.sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title, 'pt-BR'));
    } else if (albumTrackFilter === 'duration') {
      list.sort((a, b) => b.durationSec - a.durationSec);
    }
    return list;
  }, [displayTracks, albumTrackFilter]);

  // Continuous artist queue: current album tracks in order -> next albums by the same artist in order
  const artistContinuousQueue = useMemo(() => {
    if (!album) return displayTracks;
    const otherArtistAlbums = albums
      .filter((a) => a.id !== album.id && a.artistId === album.artistId)
      .sort((a, b) => {
        const ay = a.year >= 1900 ? a.year : 9999;
        const by = b.year >= 1900 ? b.year : 9999;
        if (ay !== by) return ay - by;
        return a.title.localeCompare(b.title, 'pt-BR');
      });

    if (otherArtistAlbums.length === 0) return displayTracks;

    const byAlbumId = new Map<string, Track[]>();
    for (const t of allTracks) {
      if (t.artistId !== album.artistId || t.albumId === album.id) continue;
      const bucket = byAlbumId.get(t.albumId);
      if (bucket) bucket.push(t);
      else byAlbumId.set(t.albumId, [t]);
    }

    const queue: Track[] = [...displayTracks];
    for (const nextAlb of otherArtistAlbums) {
      const nextTracks = byAlbumId.get(nextAlb.id);
      if (nextTracks && nextTracks.length > 0) {
        queue.push(...sortAlbumTracksInOrder(nextTracks));
      }
    }
    return queue;
  }, [album, albums, allTracks, displayTracks]);

  const albumEvents = useMemo(() => {
    const idSet = new Set(displayTracks.map((t) => t.id));
    return events.filter((e) => idSet.has(e.trackId));
  }, [displayTracks, events]);

  const timelineByFilter = useMemo(() => buildTimelineForEvents(albumEvents), [albumEvents]);

  // Offline-first fetch of artist portrait thumbnail (strictly person/group photo) + official album tracklist
  useEffect(() => {
    if (!album) return;
    let cancelled = false;
    setShowAllMissing(false);
    const syncArtist = getCachedArtistProfileSync(album.artist);
    const syncTracklist = getCachedAlbumTracklistSync(album.artist, album.title);
    setArtistAvatarUrl(syncArtist?.photoDataUrl ?? null);
    setArtistAvatarFailed(false);
    setCachedAlbumTracklist(syncTracklist ?? null);

    if (!syncArtist?.photoDataUrl) {
      resolveArtistProfileOfflineFirst(album.artist, [album.title], false).then((profile) => {
        if (!cancelled && profile?.photoDataUrl) {
          setArtistAvatarUrl(profile.photoDataUrl);
        }
      });
    }

    if (!syncTracklist) {
      resolveAlbumTracklistOfflineFirst(album.artist, album.title, false).then((tracklist) => {
        if (!cancelled && tracklist) {
          setCachedAlbumTracklist(tracklist);
        }
      });
    }

    const onArtistUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ artistName?: string; photoDataUrl?: string }>).detail;
      if (!detail?.photoDataUrl || !album?.artist) return;
      if (detail.artistName && album.artist.toLowerCase().includes(detail.artistName.toLowerCase())) {
        setArtistAvatarFailed(false);
        setArtistAvatarUrl(detail.photoDataUrl);
      }
    };
    window.addEventListener('sounder-artist-profile-updated', onArtistUpdated);

    return () => {
      cancelled = true;
      window.removeEventListener('sounder-artist-profile-updated', onArtistUpdated);
    };
  }, [album?.id, album?.artist, album?.title]);

  const handleRefreshAlbumData = async () => {
    if (!album || refreshingAlbumMeta) return;
    setRefreshingAlbumMeta(true);
    setMenuOpen(false);
    try {
      const [profile, tracklist] = await Promise.all([
        resolveArtistProfileOfflineFirst(album.artist, [album.title], true),
        resolveAlbumTracklistOfflineFirst(album.artist, album.title, true),
      ]);
      if (profile?.photoDataUrl) {
        setArtistAvatarFailed(false);
        setArtistAvatarUrl(profile.photoDataUrl);
      }
      if (tracklist) {
        setCachedAlbumTracklist(tracklist);
      }
    } finally {
      setRefreshingAlbumMeta(false);
    }
  };

  // Compute missing tracks offline from cached official tracklist vs local library tracks
  const missingTracks = useMemo(() => {
    if (!cachedAlbumTracklist) return [];
    return computeMissingAlbumTracks(
      cachedAlbumTracklist.officialTracks,
      displayTracks.map((t) => t.title)
    );
  }, [cachedAlbumTracklist, displayTracks]);

  if (!album) {
    return (
      <div className="px-4 pt-6 pb-40 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-white"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>{tr('Voltar', 'Back')}</span>
        </button>
        <p className="text-sm text-[#8E8FA6]">
          {tr('Nenhum álbum encontrado na sua biblioteca.', 'No album found in your library.')}
        </p>
      </div>
    );
  }

  const totalSec = displayTracks.reduce((sum, t) => sum + t.durationSec, 0);
  const totalPlays = displayTracks.reduce((sum, t) => sum + t.plays, 0);
  const totalMinutes = Math.round(albumEvents.reduce((sum, e) => sum + e.listenedSec, 0) / 60);
  const lastPlayedIso = albumEvents[0]?.playedAtIso;

  // Individual split artists participating on this album (e.g. "Sheena Ringo, Nako Saito" -> 2 pages)
  const albumArtists = useMemo(() => {
    const seen = new Map<string, string>();
    const addNames = (raw: string, title?: string) => {
      for (const name of extractTrackArtists(raw, title)) {
        const id = slugifyId('art', name);
        if (!seen.has(id)) seen.set(id, name);
      }
    };
    addNames(album.artist);
    for (const t of displayTracks) {
      addNames(t.artist, t.title);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [album.artist, displayTracks]);

  const primaryArtistId = albumArtists[0]?.id ?? album.artistId;

  // Show other albums where any of this album's artists participates
  const relatedAlbums = useMemo(() => {
    const idSet = new Set(albumArtists.map((a) => a.id));
    return albums.filter((a) => {
      if (a.id === album.id) return false;
      if (idSet.has(a.artistId)) return true;
      return extractTrackArtists(a.artist).some((n) => idSet.has(slugifyId('art', n)));
    });
  }, [albums, album.id, albumArtists]);

  const albumDonutColors = ['#E87564', '#5EE0B5', '#E4E4E7', '#5B8DEF'];
  const donutSegments = [...displayTracks]
    .sort((a, b) => b.plays - a.plays)
    .slice(0, 4)
    .filter((t) => t.plays > 0)
    .map((t, idx) => ({
      label: t.title,
      pct: Math.max(1, Math.round((t.plays / Math.max(1, totalPlays)) * 100)),
      color: albumDonutColors[idx % albumDonutColors.length],
    }));

  // Real behavioral + hybrid BPM/Mood Radar Musical computed specifically for this album
  const albumSummary = useMemo(
    () => summarizeTracksAudioProfile(displayTracks),
    [displayTracks]
  );
  const albumPeakClock = useMemo(
    () => buildPeakClockData(albumEvents, album.title, isEn),
    [albumEvents, album.title, isEn]
  );
  const isListeningToAlbum =
    isPlaying && Boolean(currentTrackId) && displayTracks.some((t) => t.id === currentTrackId);
  const albumRadarProfile: AudioProfile =
    displayTracks.length === 0
      ? { energia: 0, alegria: 0, melancolia: 0, dancabilidade: 0, atmosfera: 0 }
      : albumSummary.radarProfile;
  const radarMeta = buildRadarInsightForSubject(
    album.title,
    totalPlays,
    albumRadarProfile,
    isEn
  );

  const statsBlock = (
    <motion.div
      key={`album-stats-${viewMode}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={`space-y-7 ${viewMode === 'Músicas' ? 'pt-3 border-t border-white/[0.06]' : 'pt-1'}`}
    >
      <TimelineBarChart timelineByFilter={timelineByFilter} />

      <div className="pt-2 border-t border-white/[0.06]">
        <MusicalRadarChart
          profile={albumRadarProfile}
          traits={radarMeta.traits}
          insight={radarMeta.insight}
        />
      </div>

      <div className="pt-2 border-t border-white/[0.06]">
        <AlbumDonutChart
          total={totalPlays}
          segments={donutSegments}
          title={tr('DISTRIBUIÇÃO DO ÁLBUM', 'ALBUM DISTRIBUTION')}
          subtitle={tr('Participação por faixa', 'Share per track')}
        />
      </div>
    </motion.div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-40 space-y-7"
    >
      {/* Top Bar */}
      <header className="relative flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-base font-medium text-white"
        >
          <span className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <span>{tr('Voltar', 'Back')}</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
            aria-label={tr('Opções do álbum', 'Album options')}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              className="fixed inset-0 z-20"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
          )}

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                className="liquid-glass-modal absolute right-0 mt-2 w-60 rounded-2xl p-1.5 z-30"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate({ type: 'artist-detail', artistId: album.artistId });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left text-xs text-white transition-colors"
                >
                  <UserRound className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="truncate">{tr(`Ir para ${album.artist}`, `Go to ${album.artist}`)}</span>
                </button>
                {onUpdateAlbumCover && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setCoverPickerOpen(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left text-xs text-white transition-colors"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-zinc-300" />
                    <span>{tr('Alterar capa do álbum', 'Change album cover')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRefreshAlbumData}
                  disabled={refreshingAlbumMeta}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left text-xs text-white transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-white ${
                      refreshingAlbumMeta ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {refreshingAlbumMeta
                      ? tr('Atualizando álbum...', 'Updating album...')
                      : tr('Atualizar faixas offline', 'Refresh offline tracklist')}
                  </span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      <input
        ref={albumCoverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f && album && onUpdateAlbumCover) {
            const optimized = await optimizeCoverBlobToDataUrl(f);
            if (optimized) {
              onUpdateAlbumCover(album.id, optimized);
            }
          }
          e.target.value = '';
        }}
      />

      {onUpdateAlbumCover && (
        <CoverPhotoPickerModal
          open={coverPickerOpen}
          mode="album"
          subjectTitle={`${album.title} · ${album.artist}`}
          initialQuery={`${album.artist} ${album.title}`}
          onClose={() => setCoverPickerOpen(false)}
          onPickDevice={() => albumCoverInputRef.current?.click()}
          onSelectOnlineUrl={async (url) => {
            const offlineDataUrl = await fetchOnlineCoverAsDataUrl(url);
            onUpdateAlbumCover(album.id, offlineDataUrl ?? url);
          }}
        />
      )}

      {/* Square Album Cover + Circular Artist Miniature Redirecting to Artist Page */}
      <div className={`relative ${isListeningToAlbum ? 'p-[3px]' : ''}`}>
        {isListeningToAlbum && (
          <div
            className="artist-playing-ring pointer-events-none absolute inset-0 rounded-[27px] border-2 border-white/75"
            aria-hidden="true"
          />
        )}
        <CoverArt
          src={album.coverUrl}
          alt={album.title}
          sizeClass="w-full aspect-square"
          roundedClass="rounded-[24px]"
          isPlaying={isListeningToAlbum}
        />

        {isListeningToAlbum && (
          <div className="theme-keep-dark pointer-events-none absolute top-3.5 right-3.5">
            <div className="liquid-glass liquid-glass-pill inline-flex items-center gap-2 px-3 py-1.5 rounded-full">
              <span className="flex items-end gap-[2.5px] h-3.5" aria-hidden="true">
                <span className="artist-eq-bar w-[2.5px] rounded-full bg-white" style={{ animationDelay: '0ms' }} />
                <span className="artist-eq-bar w-[2.5px] rounded-full bg-zinc-400" style={{ animationDelay: '160ms' }} />
                <span className="artist-eq-bar w-[2.5px] rounded-full bg-white" style={{ animationDelay: '320ms' }} />
              </span>
              <span className="text-[11px] font-semibold tracking-wide text-white">
                {tr('Ouvindo agora', 'Listening now')}
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => onNavigate({ type: 'artist-detail', artistId: primaryArtistId })}
          className="absolute bottom-3.5 left-3.5 w-14 h-14 rounded-full overflow-hidden bg-[#171724] hover:scale-105 active:scale-95 transition-transform flex items-center justify-center"
          aria-label={`Ver artista ${albumArtists[0]?.name ?? album.artist}`}
          title={`Ver ${albumArtists[0]?.name ?? album.artist}`}
        >
          {artistAvatarUrl && !artistAvatarFailed ? (
            <img
              src={artistAvatarUrl}
              alt={album.artist}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setArtistAvatarFailed(true)}
              className="w-full h-full object-cover object-top"
            />
          ) : (
            <UserRound className="w-6 h-6 text-white/70" />
          )}
        </button>
      </div>

      {/* Album Title + Subtitle + Play / Shuffle */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <MarqueeText
            as="h1"
            text={album.title}
            className="text-xl font-semibold text-white tracking-tight"
          />
          <MarqueeText
            as="p"
            text={`${displayTracks.length} ${
              displayTracks.length === 1 ? tr('Música', 'Song') : tr('Músicas', 'Songs')
            } | ${formatDuration(totalSec)} min | ${tr('Ano', 'Year')}: ${
              album.year >= 1900 ? album.year : '—'
            }`}
            className="text-xs text-[#7E7F96] mt-0.5"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              displayTracks[0] && onPlayTrack(displayTracks[0], artistContinuousQueue)
            }
            className="w-10 h-10 rounded-full mono-cta flex items-center justify-center transition-colors"
            aria-label={tr('Tocar álbum', 'Play album')}
          >
            <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={() => {
              const rand = displayTracks[Math.floor(Math.random() * displayTracks.length)];
              if (rand) onPlayTrack(rand, artistContinuousQueue);
            }}
            className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-full flex items-center justify-center transition-colors"
            aria-label={tr('Tocar álbum aleatoriamente', 'Shuffle album')}
          >
            <Shuffle className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3 Quick Stat Cards + Swipeable Insights */}
      <SwipeableMetricCarousel
        plays={totalPlays}
        totalMinutes={totalMinutes}
        lastPlayedIso={lastPlayedIso}
        tracks={displayTracks}
        subjectName={album.title}
        peakHour={albumPeakClock.peakHour}
      />

      {/* Top 3 Most Listened Tracks in Album */}
      <TopThreeStrip
        tracks={displayTracks}
        onPlayTrack={(t) => onPlayTrack(t, artistContinuousQueue)}
        onOpenTrack={(t) => onNavigate({ type: 'track-stats', trackId: t.id })}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
      />

      {/* MÚSICAS / STATS Dynamic Filter Bar (mirrors Artist page) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2 relative">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
              {viewMode === 'Stats' ? 'STATS' : tr('MÚSICAS', 'SONGS')}
            </h3>
            {viewMode === 'Músicas' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAlbumFilterMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                    albumTrackFilter !== 'order'
                      ? 'bg-white/[0.15] border-white/40 text-white'
                      : 'liquid-glass-surface text-zinc-400 hover:text-white'
                  }`}
                  aria-label={tr('Filtrar músicas', 'Filter songs')}
                >
                  <SlidersHorizontal className="w-3 h-3 cover-accent-icon" />
                  {albumTrackFilter !== 'order' && (
                    <span>
                      {albumTrackFilter === 'liked'
                        ? tr('Amadas', 'Loved')
                        : albumTrackFilter === 'name'
                          ? tr('Nome', 'Name')
                          : albumTrackFilter === 'plays'
                            ? tr('Mais tocadas', 'Most played')
                            : tr('Duração', 'Duration')}
                    </span>
                  )}
                </button>

                {albumFilterMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setAlbumFilterMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="liquid-glass-modal absolute left-0 top-8 w-44 rounded-2xl p-1.5 z-30 space-y-0.5">
                      {(
                        [
                          { id: 'order', label: tr('Ordem do álbum', 'Track order') },
                          { id: 'liked', label: tr('Amadas', 'Loved') },
                          { id: 'name', label: tr('Nome A–Z', 'Name A–Z') },
                          { id: 'plays', label: tr('Mais tocadas', 'Most played') },
                          { id: 'duration', label: tr('Duração', 'Duration') },
                        ] as const
                      ).map((opt) => {
                        const active = albumTrackFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setAlbumTrackFilter(opt.id);
                              setAlbumFilterMenuOpen(false);
                            }}
                            className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between transition-colors ${
                              active
                                ? 'bg-white/[0.14] text-white font-semibold'
                                : 'text-[#C8C9DA] hover:bg-white/[0.06]'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && <Check className="w-3.5 h-3.5 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(['Músicas', 'Stats'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setViewMode(tab)}
                className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  viewMode === tab
                    ? 'mono-cta'
                    : 'bg-[#141418] border border-white/[0.06] text-zinc-400 hover:text-white'
                }`}
              >
                {tab === 'Músicas' ? tr('Músicas', 'Songs') : 'Stats'}
              </button>
            ))}
          </div>
        </div>

        {/* Direct Stats View vs Full Tracklist + Missing Tracks + Related Albums + Stats */}
        {viewMode === 'Stats' ? (
          statsBlock
        ) : (
          <div className="space-y-7">
            {/* Numbered Tracklist (plays continuously across all albums by this artist) */}
            {filteredAlbumTracks.length === 0 ? (
              <div className="liquid-glass-surface rounded-2xl p-5 text-center">
                <p className="text-xs text-[#8E8FA6]">
                  {albumTrackFilter === 'liked'
                    ? tr('Nenhuma música amada neste álbum ainda.', 'No loved tracks in this album yet.')
                    : tr('Nenhuma faixa encontrada.', 'No tracks found.')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredAlbumTracks.map((track, idx) => {
                  const isCurrent = track.id === currentTrackId;
                  return (
                    <div
                      key={track.id}
                      {...trackLongPress.bindRow(track, () =>
                        onPlayTrack(
                          track,
                          albumTrackFilter === 'order' ? artistContinuousQueue : filteredAlbumTracks
                        )
                      )}
                      className="track-row-opt flex items-center gap-3 py-1 cursor-pointer group select-none"
                    >
                      <span className="font-mono text-xs text-[#7E7F96] tabular-nums w-4 text-center shrink-0">
                        {idx + 1}
                      </span>
                      <CoverArt
                        src={track.coverUrl}
                        alt={track.title}
                        accentColor={track.accentColor}
                        sizeClass="w-10 h-10"
                        roundedClass="rounded-lg"
                        isPlaying={isCurrent && isPlaying}
                        showEqualizer={isCurrent && isPlaying}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MarqueeText
                            as="p"
                            text={track.title}
                            className={`text-sm font-semibold min-w-0 flex-1 ${
                              isCurrent ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                            }`}
                          />
                          {track.liked && (
                            <Heart
                              className="w-3 h-3 text-white shrink-0"
                              fill="currentColor"
                              aria-label={tr('Amada', 'Loved')}
                            />
                          )}
                        </div>
                        <MarqueeText
                          as="p"
                          text={track.artist}
                          className="text-xs text-[#7E7F96]"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <TrackQualityPill track={track} />
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-xs text-white">{track.plays}</p>
                          <p className="text-[10px] text-[#6F7085]">
                            {(() => {
                              const q = analyzeTrackAudioQuality(track);
                              return q.isHiRes || q.isLossless
                                ? formatDuration(track.durationSec)
                                : `${formatDuration(track.durationSec)} | ${track.formatLabel}`;
                            })()}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* MÚSICAS QUE FALTAM (Original compact pill design + 3-track preview, bottom fade-out & Mostrar mais) */}
            {cachedAlbumTracklist && (
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[12px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                    {tr('MÚSICAS QUE FALTAM', 'MISSING TRACKS')}
                  </h3>
                  <span className="font-mono text-[10px] text-[#6F7085] tabular-nums">
                    {missingTracks.length === 0
                      ? tr('Completo', 'Complete')
                      : `${displayTracks.length}/${cachedAlbumTracklist.officialTracks.length}`}
                  </span>
                </div>

                {missingTracks.length > 0 ? (
                  <div className="space-y-2">
                    <div className="relative">
                      <div className="flex flex-wrap gap-1.5">
                        {(showAllMissing ? missingTracks : missingTracks.slice(0, 3)).map((item) => (
                          <span
                            key={`${item.trackNumber}-${item.title}`}
                            className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#13131D] border border-white/[0.06] text-[10px] leading-tight text-[#A2A4B8] max-w-full"
                          >
                            <span className="uppercase font-medium text-[#D0D2E2] truncate">
                              {item.title}
                            </span>
                            <span className="text-[#6F7085] mx-1 shrink-0">-</span>
                            <span className="text-[#85879E] truncate">{item.artist}</span>
                          </span>
                        ))}
                      </div>
                      {!showAllMissing && missingTracks.length > 3 && (
                        <div
                          aria-hidden="true"
                          className="missing-tracks-fade pointer-events-none absolute inset-x-0 bottom-0 h-8"
                        />
                      )}
                    </div>

                    {missingTracks.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setShowAllMissing((v) => !v)}
                        className="px-3.5 py-1.5 rounded-full bg-[#141418] hover:bg-[#1E1E24] border border-white/[0.08] text-[11px] font-medium text-zinc-200 hover:text-white transition-colors"
                      >
                        {showAllMissing
                          ? tr('Mostrar menos', 'Show less')
                          : tr(
                              `Mostrar mais (+${missingTracks.length - 3})`,
                              `Show more (+${missingTracks.length - 3})`
                            )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/20 text-[10px] text-zinc-200">
                    <Check className="w-3 h-3" />
                    <span>
                      {tr(
                        'Você já tem todas as faixas oficiais deste álbum',
                        'You already have all official tracks from this album'
                      )}
                    </span>
                  </div>
                )}
              </section>
            )}

            {/* CANTADO POR (Individual split artists linking to their own pages) */}
            {albumArtists.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-[12px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                  {tr('CANTADO POR', 'PERFORMED BY')}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {albumArtists.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => onNavigate({ type: 'artist-detail', artistId: art.id })}
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-full bg-[#141418] hover:bg-[#1E1E24] border border-white/[0.08] text-xs font-medium text-white transition-colors"
                    >
                      <UserRound className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                      <span>{art.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* ALBUM (Other albums by participating artists) */}
            {relatedAlbums.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                  {tr(`OUTROS ÁLBUNS DE ${album.artist}`, `MORE ALBUMS BY ${album.artist}`)}
                </h3>
                <div className="grid grid-cols-2 gap-3.5">
                  {relatedAlbums.map((rel) => {
                    const relPlaying =
                      isPlaying && Boolean(currentTrackId) && rel.trackIds.includes(currentTrackId!);
                    return (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => onNavigate({ type: 'album-detail', albumId: rel.id })}
                        className="grid-card-opt text-left group min-w-0"
                      >
                        <CoverArt
                          src={rel.coverUrl}
                          alt={rel.title}
                          sizeClass="w-full aspect-square"
                          roundedClass="rounded-2xl"
                          isPlaying={relPlaying}
                          showEqualizer={relPlaying}
                        />
                        <MarqueeText
                          as="p"
                          text={rel.title}
                          className="text-sm font-medium text-white mt-2 group-hover:text-zinc-300"
                        />
                        <MarqueeText
                          as="p"
                          text={rel.artist}
                          className="text-xs text-[#7E7F96]"
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Album Stats below in exact screenshot order: Linha do Tempo -> Radar Musical -> Donut */}
            {statsBlock}
          </div>
        )}
      </section>
    </motion.div>
  );
}

/* ============================================================================
 * 3. ARTIST DETAIL SCREEN
 * ============================================================================ */
interface ArtistDetailScreenProps {
  artistId: string;
  artists: DerivedArtist[];
  albums: DerivedAlbum[];
  allTracks: Track[];
  events: ListeningEvent[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onNavigate: (screen: AppScreen) => void;
}

interface ArtistComparePayload {
  artist: string;
  plays: number;
  minutes: number;
  topTrack: string;
  peakHour: number | null;
}

function encodeArtistShareCode(payload: ArtistComparePayload): string {
  try {
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return `SNDR-${btoa(binary)}`;
  } catch {
    return '';
  }
}

function decodeArtistShareCode(raw: string): ArtistComparePayload | null {
  try {
    const clean = raw.trim().replace(/^SNDR-/i, '');
    const binary = atob(clean);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ArtistComparePayload>;
    if (typeof parsed.artist !== 'string' || typeof parsed.plays !== 'number') return null;
    return {
      artist: parsed.artist,
      plays: Math.max(0, Math.round(parsed.plays)),
      minutes: typeof parsed.minutes === 'number' ? Math.max(0, Math.round(parsed.minutes)) : 0,
      topTrack: typeof parsed.topTrack === 'string' ? parsed.topTrack : '—',
      peakHour: typeof parsed.peakHour === 'number' ? parsed.peakHour : null,
    };
  } catch {
    return null;
  }
}

export function ArtistDetailScreen({
  artistId,
  artists,
  albums,
  allTracks,
  events,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayTrack,
  onOpenTrackMenu,
  onNavigate,
}: ArtistDetailScreenProps) {
  const { tr } = useI18n();
  const isEn = tr('pt', 'en') === 'en';
  const artist = useMemo(() => {
    const exact = artists.find((a) => a.id === artistId);
    if (exact) return exact;
    const sampleTrack = allTracks.find((t) => t.artistId === artistId);
    if (sampleTrack) {
      const primaryName = extractTrackArtists(sampleTrack.artist, sampleTrack.title)[0];
      if (primaryName) {
        const primaryMatch = artists.find((a) => a.id === slugifyId('art', primaryName));
        if (primaryMatch) return primaryMatch;
      }
    }
    return artists[0];
  }, [artists, artistId, allTracks]);

  const [viewMode, setViewMode] = useState<'Músicas' | 'Stats'>('Músicas');
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [showAllAlbums, setShowAllAlbums] = useState(false);
  const [artistTrackFilter, setArtistTrackFilter] = useState<
    'all' | 'liked' | 'name' | 'plays' | 'date'
  >('all');
  const [selectedAlbumFilterId, setSelectedAlbumFilterId] = useState<string | null>(null);
  const [artistFilterMenuOpen, setArtistFilterMenuOpen] = useState(false);
  const [rankingFilter, setRankingFilter] = useState<TimelineFilter>('Tudo');
  const [showAllRanking, setShowAllRanking] = useState(false);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(artistFilterMenuOpen, () => setArtistFilterMenuOpen(false));
  const trackLongPress = useListLongPress(onOpenTrackMenu);

  const [artistProfile, setArtistProfile] = useState<CachedArtistProfile | null>(() =>
    artist ? (getCachedArtistProfileSync(artist.name) ?? null) : null
  );
  const [loadingArtistPhoto, setLoadingArtistPhoto] = useState<boolean>(() =>
    artist ? !getCachedArtistProfileSync(artist.name) : false
  );
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);
  const [refreshingMeta, setRefreshingMeta] = useState(false);
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);
  const artistPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Include ALL tracks where this artist participates (primary credit OR split collaboration/feat.)
  const displayTracks = useMemo(() => {
    if (!artist) return [];
    const idSet = new Set(artist.trackIds);
    return allTracks.filter((t) => idSet.has(t.id) || trackBelongsToArtist(t, artist.id));
  }, [artist, allTracks]);

  const artistAlbums = useMemo(() => {
    if (!artist) return [];
    return albums.filter((a) => {
      if (a.artistId === artist.id) return true;
      const primaryOfAlbum = extractTrackArtists(a.artist)[0];
      return Boolean(primaryOfAlbum && slugifyId('art', primaryOfAlbum) === artist.id);
    });
  }, [artist, albums]);

  // Local library albums by OTHER artists where this artist appears in track credits
  const localAppearanceAlbums = useMemo(() => {
    if (!artist) return [];
    const ownAlbumIds = new Set(artistAlbums.map((a) => a.id));
    const matchedAlbumIds = new Set<string>();
    displayTracks.forEach((t) => {
      if (!ownAlbumIds.has(t.albumId)) {
        matchedAlbumIds.add(t.albumId);
      }
    });
    return albums.filter((a) => matchedAlbumIds.has(a.id) && !ownAlbumIds.has(a.id));
  }, [artist, artistAlbums, displayTracks, albums]);

  // Offline-first fetch of artist portrait (person/group only), Portuguese biography & appearances
  useEffect(() => {
    if (!artist) return;
    let cancelled = false;
    const syncCached = getCachedArtistProfileSync(artist.name);
    setArtistProfile(syncCached ?? null);
    setHeroImgFailed(false);
    setLoadingArtistPhoto(!syncCached);
    setBioExpanded(false);
    setShowAllAlbums(false);
    setShowAllTracks(false);
    setArtistTrackFilter('all');
    setSelectedAlbumFilterId(null);

    const onArtistUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ artistName?: string; photoDataUrl?: string }>).detail;
      if (!detail?.photoDataUrl) return;
      const refreshed = getCachedArtistProfileSync(artist.name);
      if (refreshed) {
        setHeroImgFailed(false);
        setArtistProfile(refreshed);
      }
    };
    window.addEventListener('sounder-artist-profile-updated', onArtistUpdated);

    if (
      syncCached &&
      (syncCached.photoDataUrl || syncCached.biography) &&
      Array.isArray(syncCached.similarArtists)
    ) {
      return () => {
        window.removeEventListener('sounder-artist-profile-updated', onArtistUpdated);
      };
    }

    const existingTitles = artistAlbums.map((a) => a.title);
    resolveArtistProfileOfflineFirst(artist.name, existingTitles, false)
      .then((profile) => {
        if (!cancelled) {
          if (profile) setArtistProfile(profile);
          setLoadingArtistPhoto(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingArtistPhoto(false);
      });

    return () => {
      cancelled = true;
      window.removeEventListener('sounder-artist-profile-updated', onArtistUpdated);
    };
  }, [artist?.id, artist?.name]);

  const handleRefreshArtistMeta = async () => {
    if (!artist || refreshingMeta) return;
    setRefreshingMeta(true);
    setHeroImgFailed(false);
    setMenuOpen(false);
    try {
      const updated = await resolveArtistProfileOfflineFirst(
        artist.name,
        artistAlbums.map((a) => a.title),
        true
      );
      if (updated) setArtistProfile(updated);
    } finally {
      setRefreshingMeta(false);
    }
  };

  // Strictly scoped to this artist's listening events
  const artistEvents = useMemo(() => {
    const idSet = new Set(displayTracks.map((t) => t.id));
    return events.filter((e) => idSet.has(e.trackId));
  }, [displayTracks, events]);

  const timelineByFilter = useMemo(() => buildTimelineForEvents(artistEvents), [artistEvents]);
  const peakClock = useMemo(
    () => buildPeakClockData(artistEvents, artist?.name, isEn),
    [artistEvents, artist?.name, isEn]
  );

  // Real time-filtered ranking for this artist (Hoje / Ontem / Tudo)
  const filteredRankingTracks = useMemo(() => {
    if (rankingFilter === 'Tudo') {
      return [...displayTracks]
        .map((t) => ({ track: t, periodPlays: t.plays }))
        .sort((a, b) => b.periodPlays - a.periodPlays);
    }

    const now = new Date();
    const targetDate = new Date(now);
    if (rankingFilter === 'Ontem') targetDate.setDate(now.getDate() - 1);
    const targetKey = toLocalDateKey(targetDate);

    const counts = new Map<string, number>();
    artistEvents.forEach((ev) => {
      if (toLocalDateKey(new Date(ev.playedAtIso)) === targetKey) {
        counts.set(ev.trackId, (counts.get(ev.trackId) ?? 0) + 1);
      }
    });

    return displayTracks
      .map((t) => ({ track: t, periodPlays: counts.get(t.id) ?? 0 }))
      .sort((a, b) => b.periodPlays - a.periodPlays || b.track.plays - a.track.plays);
  }, [displayTracks, artistEvents, rankingFilter]);

  // Real sonic/emotional Radar Musical computed specifically for this artist
  const artistSummary = useMemo(
    () => summarizeTracksAudioProfile(displayTracks),
    [displayTracks]
  );

  // Cohesive similar album suggestions from OTHER artists in the user's library
  // (powered by offline-cached Deezer related-artists + MusicBrainz tags + acoustic radar match).
  // Returns empty array when no genuine match exists so nothing is rendered.
  const similarAlbums = useMemo(() => {
    if (!artist || albums.length <= 1) return [];

    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const GENERIC_TAGS = new Set([
      '',
      'alternativo',
      'alternative',
      'other',
      'outros',
      'unknown',
      'desconhecido',
      'music',
      'musica',
      'seen live',
      'american',
      'british',
      'english',
      'brazilian',
      'female vocalists',
      'male vocalists',
      'singer',
      'band',
    ]);

    const extractSpecificTags = (rawList: string[]): Set<string> => {
      const out = new Set<string>();
      for (const raw of rawList) {
        if (!raw) continue;
        for (const piece of raw.split(/[,;/|&]+/)) {
          const clean = norm(piece);
          if (clean.length >= 3 && !GENERIC_TAGS.has(clean)) {
            out.add(clean);
          }
        }
      }
      return out;
    };

    const currentArtistNorm = norm(artist.name);
    const excludedAlbumIds = new Set<string>([
      ...artistAlbums.map((a) => a.id),
      ...localAppearanceAlbums.map((a) => a.id),
    ]);

    const relatedRankMap = new Map<string, number>();
    (artistProfile?.similarArtists ?? []).forEach((name, idx) => {
      const k = norm(name);
      if (k && k !== currentArtistNorm && !relatedRankMap.has(k)) {
        relatedRankMap.set(k, idx);
      }
    });

    const sourceTags = extractSpecificTags([
      ...(artistProfile?.onlineTags ?? []),
      ...displayTracks.map((t) => t.genre || ''),
    ]);

    // Group library tracks by albumId once for O(1) album profiling
    const tracksByAlbum = new Map<string, Track[]>();
    for (const t of allTracks) {
      let arr = tracksByAlbum.get(t.albumId);
      if (!arr) {
        arr = [];
        tracksByAlbum.set(t.albumId, arr);
      }
      arr.push(t);
    }

    const srcRadar = artistSummary.radarProfile;
    const hasSrcRadar = displayTracks.length > 0;

    const scored: Array<{ album: DerivedAlbum; score: number; primaryArtistKey: string }> = [];

    for (const alb of albums) {
      if (excludedAlbumIds.has(alb.id)) continue;
      const albArtists = extractTrackArtists(alb.artist);
      const albArtistKeys = albArtists.map(norm).filter(Boolean);
      if (albArtistKeys.length === 0) continue;
      if (albArtistKeys.some((k) => k === currentArtistNorm)) continue;

      let score = 0;

      // 1. Direct online-cached Deezer related artist match (highest musical cohesion)
      let bestRank = Infinity;
      for (const k of albArtistKeys) {
        const r = relatedRankMap.get(k);
        if (r !== undefined && r < bestRank) bestRank = r;
      }
      if (bestRank < Infinity) {
        score += 100 - Math.min(36, bestRank * 0.85);
      }

      // 2. Symmetric offline-cached check: does the candidate artist's cached profile list this artist?
      const primaryCandName = albArtists[0] || alb.artist;
      const candCached = getCachedArtistProfileSync(primaryCandName);
      if (score === 0 && candCached?.similarArtists?.length) {
        const revIdx = candCached.similarArtists.findIndex((n) => norm(n) === currentArtistNorm);
        if (revIdx >= 0) {
          score += 88 - Math.min(30, revIdx * 0.85);
        }
      }

      // 3. Sub-genre / MusicBrainz onlineTags + acoustic Radar coherence
      const albTracks = tracksByAlbum.get(alb.id) ?? [];
      const candTags = extractSpecificTags([
        ...(candCached?.onlineTags ?? []),
        ...albTracks.map((t) => t.genre || ''),
      ]);

      let sharedTagCount = 0;
      if (sourceTags.size > 0 && candTags.size > 0) {
        for (const tag of candTags) {
          if (sourceTags.has(tag)) sharedTagCount += 1;
        }
      }

      let radarSim = 0;
      if (hasSrcRadar && albTracks.length > 0) {
        const candRadar = summarizeTracksAudioProfile(albTracks).radarProfile;
        const dist =
          Math.sqrt(
            (Math.pow(srcRadar.energia - candRadar.energia, 2) +
              Math.pow(srcRadar.alegria - candRadar.alegria, 2) +
              Math.pow(srcRadar.melancolia - candRadar.melancolia, 2) +
              Math.pow(srcRadar.dancabilidade - candRadar.dancabilidade, 2) +
              Math.pow(srcRadar.atmosfera - candRadar.atmosfera, 2)) /
              5
          ) / 100;
        radarSim = Math.max(0, 1 - dist);
      }

      if (score > 0) {
        // Refine ordering among verified similar artists using sonic fit & album fullness
        score += sharedTagCount * 4 + radarSim * 10 + (alb.trackIds.length >= 4 ? 5 : 0);
      } else if (sharedTagCount >= 2 && radarSim >= 0.72) {
        score += 56 + sharedTagCount * 7 + radarSim * 14 + (alb.trackIds.length >= 4 ? 4 : 0);
      } else if (sharedTagCount === 1 && radarSim >= 0.84) {
        // Require a non-broad sub-genre when only 1 tag overlaps (avoid generic "pop" or "rock" alone)
        const BROAD_ONLY = new Set(['pop', 'rock', 'hip hop', 'hip-hop', 'rap', 'eletronica', 'electronic']);
        let hasSpecificShared = false;
        for (const tag of candTags) {
          if (sourceTags.has(tag) && !BROAD_ONLY.has(tag)) {
            hasSpecificShared = true;
            break;
          }
        }
        if (hasSpecificShared) {
          score += 48 + radarSim * 12 + (alb.trackIds.length >= 4 ? 4 : 0);
        }
      }

      if (score >= 52) {
        scored.push({
          album: alb,
          score,
          primaryArtistKey: albArtistKeys[0],
        });
      }
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.album.totalPlays - a.album.totalPlays ||
        b.album.trackIds.length - a.album.trackIds.length
    );

    // Keep variety: max 2 albums per similar artist, up to 8 total
    const perArtistCount = new Map<string, number>();
    const picked: DerivedAlbum[] = [];
    for (const entry of scored) {
      const cnt = perArtistCount.get(entry.primaryArtistKey) ?? 0;
      if (cnt >= 2) continue;
      perArtistCount.set(entry.primaryArtistKey, cnt + 1);
      picked.push(entry.album);
      if (picked.length >= 8) break;
    }

    return picked;
  }, [artist, albums, artistAlbums, localAppearanceAlbums, artistProfile, displayTracks, allTracks, artistSummary]);

  // Strictly use verified person/group portrait photo (NEVER fall back to an album cover for the portrait box)
  const heroPhotoSrc = !heroImgFailed ? artistProfile?.photoDataUrl ?? null : null;
  const artistPaletteSrc =
    heroPhotoSrc || artistAlbums[0]?.coverUrl || displayTracks[0]?.coverUrl || '';
  const artistPalette = useCoverAmbientPalette(
    artistPaletteSrc,
    displayTracks[0]?.accentColor ?? '#A1A1AA'
  );
  const isLight = useIsLightTheme();
  const artistBlurredBackdropUrl = useBlurredBackdropUrl(
    artistPaletteSrc,
    isLight ? 'artist-light' : 'artist-dark'
  );

  const artistAccent = isLight ? artistPalette.accentDark : artistPalette.accent;
  const artistAccentBright = isLight ? artistPalette.accentDark : artistPalette.accentBright;
  const artistAccentInk = isLight ? '#FFFFFF' : artistPalette.accentInk;
  const artistTopPillBg = isLight ? 'rgba(255, 255, 255, 0.72)' : artistPalette.topPillBg;
  const artistTopPillText = isLight ? '#18181B' : artistPalette.topPillText;
  const artistGlassBg = isLight ? 'rgba(255, 255, 255, 0.74)' : artistPalette.glassBtnBg;
  const artistModalBg = isLight ? 'rgba(246, 246, 250, 0.88)' : artistPalette.playerModalBg;
  const artistTitleColor = isLight ? '#141418' : artistPalette.titleColor;

  if (!artist) {
    return (
      <div className="px-4 pt-6 pb-40 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-white"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Voltar</span>
        </button>
        <p className="text-sm text-[#8E8FA6]">Nenhum artista encontrado na sua biblioteca.</p>
      </div>
    );
  }

  // Liked (heart) tracks always appear first on Artist page, then by plays
  const rankedTracks = [...displayTracks].sort(
    (a, b) =>
      (b.liked ? 1 : 0) - (a.liked ? 1 : 0) ||
      b.plays - a.plays ||
      a.title.localeCompare(b.title, 'pt-BR')
  );
  const totalPlays = displayTracks.reduce((sum, t) => sum + t.plays, 0);
  const totalMinutes = Math.round(artistEvents.reduce((sum, e) => sum + e.listenedSec, 0) / 60);
  const lastPlayedIso = artistEvents[0]?.playedAtIso;

  // Donut: break down by albums if artist has >=2 played albums (matches screenshot), else by top tracks
  const playedAlbums = [...artistAlbums]
    .filter((a) => a.totalPlays > 0)
    .sort((a, b) => b.totalPlays - a.totalPlays);

  const donutColorsOrder = ['#E87564', '#5EE0B5', '#E4E4E7', '#5B8DEF'];
  const donutSegments =
    playedAlbums.length >= 2
      ? playedAlbums.slice(0, 4).map((alb, idx) => ({
          label: alb.title,
          pct: Math.max(1, Math.round((alb.totalPlays / Math.max(1, totalPlays)) * 100)),
          color: donutColorsOrder[idx % donutColorsOrder.length],
        }))
      : rankedTracks
          .slice(0, 4)
          .filter((t) => t.plays > 0)
          .map((t, idx) => ({
            label: t.title,
            pct: Math.max(1, Math.round((t.plays / Math.max(1, totalPlays)) * 100)),
            color: donutColorsOrder[idx % donutColorsOrder.length],
          }));

  const artistRadarProfile: AudioProfile =
    displayTracks.length === 0
      ? { energia: 0, alegria: 0, melancolia: 0, dancabilidade: 0, atmosfera: 0 }
      : artistSummary.radarProfile;
  const radarMeta = buildRadarInsightForSubject(
    artist.name,
    totalPlays,
    artistRadarProfile,
    isEn
  );

  const fallbackBio = tr(
    `${artist.name} reúne ${displayTracks.length} ${
      displayTracks.length === 1 ? 'faixa' : 'faixas'
    } em ${artistAlbums.length} ${
      artistAlbums.length === 1 ? 'álbum' : 'álbuns'
    } na sua biblioteca local, com predominância de ${artist.primaryGenre}.`,
    `${artist.name} brings ${displayTracks.length} ${
      displayTracks.length === 1 ? 'track' : 'tracks'
    } across ${artistAlbums.length} ${
      artistAlbums.length === 1 ? 'album' : 'albums'
    } in your local library, primarily in ${artist.primaryGenre}.`
  );
  const displayBio = artistProfile?.biography || fallbackBio;

  // Appearances list: strictly albums present on the user's device
  const hasAppearances = localAppearanceAlbums.length > 0;

  const rankingLeader = filteredRankingTracks[0];
  const rankingRest = filteredRankingTracks.slice(1, showAllRanking ? 10 : 5);

  const isListeningToArtist =
    isPlaying && Boolean(currentTrackId) && displayTracks.some((t) => t.id === currentTrackId);

  let filteredArtistTracks = [...rankedTracks];
  if (selectedAlbumFilterId) {
    filteredArtistTracks = filteredArtistTracks.filter((t) => t.albumId === selectedAlbumFilterId);
  }
  if (artistTrackFilter === 'liked') {
    filteredArtistTracks = filteredArtistTracks.filter((t) => t.liked);
  } else if (artistTrackFilter === 'name') {
    filteredArtistTracks.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  } else if (artistTrackFilter === 'plays') {
    filteredArtistTracks.sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title, 'pt-BR'));
  } else if (artistTrackFilter === 'date') {
    filteredArtistTracks.sort(
      (a, b) =>
        (b.releaseYear || 0) - (a.releaseYear || 0) ||
        b.addedAtIso.localeCompare(a.addedAtIso)
    );
  }

  const visibleTrackList = showAllTracks ? filteredArtistTracks : filteredArtistTracks.slice(0, 5);
  const visibleArtistAlbums = showAllAlbums ? artistAlbums : artistAlbums.slice(0, 4);

  const mySharePayload: ArtistComparePayload = {
    artist: artist.name,
    plays: totalPlays,
    minutes: totalMinutes,
    topTrack: rankedTracks[0]?.title ?? '—',
    peakHour: peakClock.peakHour,
  };

  const statsBlock = (
    <motion.div
      key={`artist-stats-${viewMode}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={`space-y-7 ${viewMode === 'Músicas' ? 'pt-3 border-t border-white/[0.06]' : 'pt-1'}`}
    >
      {viewMode === 'Músicas' && (
        <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">STATS</h2>
      )}

      {/* Interactive Listening Distribution Ring */}
      <AlbumDonutChart
        total={totalPlays}
        segments={donutSegments}
        title={tr('DISTRIBUIÇÃO DE ESCUTA', 'LISTENING DISTRIBUTION')}
        subtitle={tr('Fatia mais ouvida do artista', 'Most played share of artist')}
      />

      {/* Artist Ranking (matching Seu Stats: Hoje / Ontem / Tudo + 1:1 square #1 cover) */}
      <section className="space-y-4 pt-2 border-t border-white/[0.06]">
        <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
          RANKING
        </h3>
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(['Hoje', 'Ontem', 'Tudo'] as TimelineFilter[]).map((tab) => {
            const isActiveTab = rankingFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setRankingFilter(tab);
                  setShowAllRanking(false);
                }}
                style={
                  isActiveTab
                    ? { backgroundColor: artistAccent, color: artistAccentInk }
                    : {
                        ['--glass-bg' as string]: artistGlassBg,
                        ['--glass-bg-light' as string]: artistGlassBg,
                      }
                }
                className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActiveTab
                    ? 'font-semibold'
                    : 'liquid-glass liquid-glass-pill text-zinc-300 hover:text-white'
                }`}
              >
                {tab === 'Tudo'
                  ? tr('Desde o início', 'All time')
                  : tab === 'Hoje'
                    ? tr('Hoje', 'Today')
                    : tr('Ontem', 'Yesterday')}
              </button>
            );
          })}
        </div>

        {rankingLeader ? (
          <>
            <button
              type="button"
              onClick={() => onPlayTrack(rankingLeader.track)}
              className="relative w-full aspect-square rounded-2xl overflow-hidden text-left group block"
            >
              <CoverArt
                src={rankingLeader.track.coverUrl}
                alt={rankingLeader.track.title}
                accentColor={rankingLeader.track.accentColor}
                sizeClass="w-full h-full"
                roundedClass="rounded-none"
                isPlaying={isPlaying && currentTrackId === rankingLeader.track.id}
                showEqualizer={isPlaying && currentTrackId === rankingLeader.track.id}
              />
              <div className="theme-keep-dark absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent p-4 flex flex-col justify-end min-w-0">
                <p className="font-mono text-xs text-zinc-200 font-medium tabular-nums">
                  #1 · {rankingLeader.periodPlays}{' '}
                  {rankingLeader.periodPlays === 1
                    ? tr('reprodução', 'play')
                    : tr('reproduções', 'plays')}
                </p>
                <MarqueeText
                  as="p"
                  text={rankingLeader.track.title}
                  className="text-xl font-semibold text-white uppercase tracking-tight mt-0.5"
                />
                <MarqueeText
                  as="p"
                  text={`${rankingLeader.track.album} - ${rankingLeader.track.artist}`}
                  className="text-xs text-[#A9ABC0]"
                />
              </div>
            </button>

            {rankingRest.length > 0 && (
              <div className="divide-y divide-white/[0.05]">
                {rankingRest.map(({ track: t, periodPlays }, idx) => {
                  const rowPlaying = isPlaying && currentTrackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayTrack(t)}
                      className="w-full flex items-center gap-3 py-2.5 text-left group min-w-0"
                    >
                      <span className="font-mono text-xs text-[#6F7085] w-6 shrink-0 tabular-nums">
                        #{idx + 2}
                      </span>
                      <span
                        style={
                          rowPlaying
                            ? { backgroundColor: artistAccent, color: artistAccentInk }
                            : undefined
                        }
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                          rowPlaying
                            ? ''
                            : 'bg-white/[0.1] text-white group-hover:bg-white group-hover:text-black'
                        }`}
                      >
                        {rowPlaying ? (
                          <span className="flex items-end gap-[2px] h-3" aria-hidden="true">
                            <span className="artist-eq-bar w-[2px] rounded-full bg-current" style={{ animationDelay: '0ms' }} />
                            <span className="artist-eq-bar w-[2px] rounded-full bg-current opacity-65" style={{ animationDelay: '160ms' }} />
                            <span className="artist-eq-bar w-[2px] rounded-full bg-current" style={{ animationDelay: '320ms' }} />
                          </span>
                        ) : (
                          <Play className="w-3 h-3 ml-0.5" fill="currentColor" />
                        )}
                      </span>
                      <MarqueeText
                        as="span"
                        text={t.title}
                        className={`text-sm font-medium uppercase flex-1 min-w-0 ${
                          rowPlaying ? 'text-white font-semibold' : 'text-zinc-200'
                        }`}
                      />
                      <TrackQualityPill track={t} />
                      <span className="font-mono text-sm text-white tabular-nums shrink-0">
                        {periodPlays}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {filteredRankingTracks.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllRanking((v) => !v)}
                className="liquid-glass-surface w-full py-2.5 rounded-full text-xs text-zinc-300 hover:text-white transition-colors"
              >
                {showAllRanking ? tr('Ver menos', 'Show less') : tr('Ver mais', 'Show more')}
              </button>
            )}
          </>
        ) : (
          <div className="bg-[#151518] rounded-2xl p-5 text-center">
            <p className="text-xs text-[#8E8FA6]">
              Nenhuma faixa de {artist.name} reproduzida ainda.
            </p>
          </div>
        )}
      </section>

      {/* Artist Radar Musical */}
      <div className="pt-2">
        <MusicalRadarChart
          profile={artistRadarProfile}
          traits={radarMeta.traits}
          insight={radarMeta.insight}
        />
      </div>

      {/* Artist-Specific Horário de Pico (strictly events for THIS artist) */}
      <div className="pt-2">
        <PeakHourClockChart
          hourlyValues={peakClock.hourlyCounts}
          peakHour={peakClock.peakHour}
          avgPerDay={peakClock.avgPerDay}
          insight={peakClock.insight}
          events={artistEvents}
          subjectName={artist.name}
        />
      </div>
    </motion.div>
  );

  return (
    <div className="relative min-h-full pb-44">
      {/* Edge-to-edge oversized diffused Artist backdrop (covers status bar cleanly at top-0 and fades smoothly past halfway) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-0 inset-x-0 h-[72vh] min-h-[540px] max-h-[680px] overflow-hidden z-0"
      >
        <div
          className="absolute inset-0 transition-[background] duration-500"
          style={{
            background: isLight
              ? artistPalette.partialTopGradientLight
              : artistPalette.partialTopGradientDark,
          }}
        />
        {artistPaletteSrc && (
          <div
            className="absolute inset-x-[-24%] -top-12 h-[82%] transition-opacity duration-500"
            style={{
              opacity: isLight ? 0.24 : 0.46,
              WebkitMaskImage:
                'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 38%, rgba(0,0,0,0.22) 72%, rgba(0,0,0,0) 100%)',
              maskImage:
                'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 38%, rgba(0,0,0,0.22) 72%, rgba(0,0,0,0) 100%)',
            }}
          >
            {artistBlurredBackdropUrl && (
              <img
                src={artistBlurredBackdropUrl}
                alt=""
                aria-hidden="true"
                decoding="async"
                className="w-full h-full object-cover scale-150"
              />
            )}
          </div>
        )}
      </div>

      <div className="relative z-10 px-4 pt-[calc(1.1rem+env(safe-area-inset-top,0px))] space-y-7">
        {/* Top Bar */}
        <header className="relative flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            style={{ color: artistTitleColor }}
            className="inline-flex items-center gap-2 text-base font-medium transition-colors"
          >
            <span
              style={{
                ['--glass-bg' as string]: artistTopPillBg,
                ['--glass-bg-light' as string]: artistTopPillBg,
                color: artistTopPillText,
              }}
              className="liquid-glass liquid-glass-pill w-9 h-9 rounded-full flex items-center justify-center"
            >
              <ChevronLeft className="w-4 h-4" />
            </span>
            <span>{tr('Voltar', 'Back')}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              style={{
                ['--glass-bg' as string]: artistTopPillBg,
                ['--glass-bg-light' as string]: artistTopPillBg,
                color: artistTopPillText,
              }}
              className="liquid-glass liquid-glass-pill w-9 h-9 rounded-full flex items-center justify-center"
              aria-label={tr('Opções do artista', 'Artist options')}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                className="fixed inset-0 z-20"
                onClick={() => setMenuOpen(false)}
                aria-hidden="true"
              />
            )}

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  style={{
                    ['--glass-bg' as string]: artistModalBg,
                    ['--glass-bg-light' as string]: artistModalBg,
                  }}
                  className="liquid-glass liquid-glass-modal absolute right-0 mt-2 w-60 rounded-2xl p-1.5 z-30"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setPhotoPickerOpen(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left text-xs text-white transition-colors"
                  >
                    <ImagePlus className="w-3.5 h-3.5" style={{ color: artistAccentBright }} />
                    <span>{tr('Alterar foto do artista', 'Change artist photo')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRefreshArtistMeta}
                    disabled={refreshingMeta}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 text-left text-xs text-white transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingMeta ? 'animate-spin' : ''}`}
                      style={{ color: artistAccentBright }}
                    />
                    <span>
                      {refreshingMeta
                        ? tr('Baixando dados...', 'Downloading data...')
                        : tr('Atualizar foto e bio', 'Refresh photo & bio')}
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        <input
          ref={artistPhotoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f && artist) {
              const optimized = await optimizeCoverBlobToDataUrl(f);
              if (optimized) {
                const saved = await saveCustomArtistPhoto(artist.name, optimized);
                if (saved) {
                  setHeroImgFailed(false);
                  setArtistProfile(saved);
                }
              }
            }
            e.target.value = '';
          }}
        />

        <CoverPhotoPickerModal
          open={photoPickerOpen}
          mode="artist"
          subjectTitle={artist.name}
          initialQuery={artist.name}
          onClose={() => setPhotoPickerOpen(false)}
          onPickDevice={() => artistPhotoInputRef.current?.click()}
          onSelectOnlineUrl={async (url) => {
            const saved = await saveCustomArtistPhoto(artist.name, url);
            if (saved) {
              setHeroImgFailed(false);
              setArtistProfile(saved);
            }
          }}
        />

        {/* Square Artist Portrait (Strictly photo of the person/group, never an album cover) */}
        <div className={`relative ${isListeningToArtist ? 'p-[3px]' : ''}`}>
          {isListeningToArtist && (
            <div
              className="artist-playing-ring pointer-events-none absolute inset-0 rounded-[27px] border-2"
              style={{ borderColor: artistAccentBright }}
              aria-hidden="true"
            />
          )}
          <div className="relative overflow-hidden shrink-0 w-full aspect-square rounded-[24px] bg-[#141418]">
            {heroPhotoSrc ? (
              <img
                src={heroPhotoSrc}
                alt={artist.name}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className={`w-full h-full object-cover object-top transition-transform duration-700 ${
                  isListeningToArtist ? 'scale-[1.03]' : ''
                }`}
              />
            ) : (
              <div
                className="w-full h-full flex flex-col items-center justify-center gap-3 px-6 text-center"
                style={{
                  background:
                    'radial-gradient(circle at 50% 30%, rgba(255,255,255,0.08), #121216 74%)',
                }}
              >
                <div
                  className={`w-20 h-20 rounded-full bg-white/[0.06] flex items-center justify-center text-white/60 ${
                    loadingArtistPhoto || refreshingMeta ? 'animate-pulse' : ''
                  }`}
                >
                  <UserRound className="w-10 h-10" />
                </div>
                <p className="text-sm font-medium text-white/80 truncate max-w-full">
                  {artist.name}
                </p>
                {!loadingArtistPhoto && !refreshingMeta && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPhotoPickerOpen(true)}
                      className="liquid-glass liquid-glass-pill px-3.5 py-1.5 rounded-full text-[11px] font-medium text-white transition-colors"
                    >
                      {tr('Escolher foto', 'Choose photo')}
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshArtistMeta}
                      className="px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-[11px] text-zinc-300 transition-colors"
                    >
                      {tr('Buscar automático', 'Auto fetch')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {isListeningToArtist && (
              <div className="theme-keep-dark pointer-events-none absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex items-end justify-between">
                <div
                  style={{
                    ['--glass-bg' as string]: artistTopPillBg,
                    ['--glass-bg-light' as string]: artistTopPillBg,
                  }}
                  className="liquid-glass liquid-glass-pill inline-flex items-center gap-2 px-3 py-1.5 rounded-full"
                >
                  <span className="flex items-end gap-[2.5px] h-3.5" aria-hidden="true">
                    <span
                      className="artist-eq-bar w-[2.5px] rounded-full"
                      style={{ animationDelay: '0ms', backgroundColor: artistAccentBright }}
                    />
                    <span
                      className="artist-eq-bar w-[2.5px] rounded-full opacity-75"
                      style={{ animationDelay: '160ms', backgroundColor: artistAccentBright }}
                    />
                    <span
                      className="artist-eq-bar w-[2.5px] rounded-full"
                      style={{ animationDelay: '320ms', backgroundColor: artistAccentBright }}
                    />
                  </span>
                  <span className="text-[11px] font-semibold tracking-wide text-white">
                    {tr('Ouvindo agora', 'Listening now')}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Artist Identity + Adaptive Dominant-Color Play / Frosted Glass Shuffle */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <MarqueeText
              as="h1"
              text={artist.name}
              style={{ color: artistTitleColor }}
              className="text-2xl font-semibold tracking-tight transition-colors duration-300"
            />
            <p className="text-xs text-zinc-400 mt-0.5">
              {artistAlbums.length}{' '}
              {artistAlbums.length === 1 ? tr('Álbum', 'Album') : tr('Álbuns', 'Albums')} |{' '}
              {displayTracks.length}{' '}
              {displayTracks.length === 1 ? tr('Música', 'Song') : tr('Músicas', 'Songs')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => rankedTracks[0] && onPlayTrack(rankedTracks[0], rankedTracks)}
              style={{ backgroundColor: artistAccent, color: artistAccentInk }}
              className="w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform"
              aria-label={`Tocar ${artist.name}`}
            >
              <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => {
                const rand = rankedTracks[Math.floor(Math.random() * rankedTracks.length)];
                if (rand) onPlayTrack(rand, rankedTracks);
              }}
              style={{
                ['--glass-bg' as string]: artistGlassBg,
                ['--glass-bg-light' as string]: artistGlassBg,
                color: artistAccentBright,
              }}
              className="liquid-glass liquid-glass-pill w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform"
              aria-label={tr('Aleatório', 'Shuffle')}
            >
              <Shuffle className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3 Quick Stat Cards + Swipeable Insights (frosted glass blurring the partial top gradient) */}
        <SwipeableMetricCarousel
          plays={totalPlays}
          totalMinutes={totalMinutes}
          lastPlayedIso={lastPlayedIso}
          tracks={rankedTracks}
          subjectName={artist.name}
          peakHour={peakClock.peakHour}
          glassBg={artistGlassBg}
          accentColor={artistAccentBright}
        />

        {/* LINHA DO TEMPO (Artist-only events) */}
        <TimelineBarChart timelineByFilter={timelineByFilter} />

        {/* MÚSICAS / STATS Quick Filter Bar */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 relative">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                {viewMode === 'Stats' ? 'STATS' : tr('MÚSICAS', 'SONGS')}
              </h3>
              {viewMode === 'Músicas' && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setArtistFilterMenuOpen((v) => !v)}
                    style={
                      artistTrackFilter !== 'all' || selectedAlbumFilterId !== null
                        ? { backgroundColor: artistAccent, color: artistAccentInk }
                        : {
                            ['--glass-bg' as string]: artistGlassBg,
                            ['--glass-bg-light' as string]: artistGlassBg,
                            color: artistAccentBright,
                          }
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                      artistTrackFilter !== 'all' || selectedAlbumFilterId !== null
                        ? 'font-semibold'
                        : 'liquid-glass liquid-glass-pill'
                    }`}
                    aria-label={tr('Filtrar músicas do artista', 'Filter artist songs')}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    {(artistTrackFilter !== 'all' || selectedAlbumFilterId !== null) && (
                      <span className="truncate max-w-[110px]">
                        {selectedAlbumFilterId
                          ? artistAlbums.find((a) => a.id === selectedAlbumFilterId)?.title ??
                            tr('Álbum', 'Album')
                          : artistTrackFilter === 'liked'
                            ? tr('Amadas', 'Loved')
                            : artistTrackFilter === 'name'
                              ? tr('Nome', 'Name')
                              : artistTrackFilter === 'plays'
                                ? tr('Mais tocadas', 'Most played')
                                : tr('Data', 'Date')}
                      </span>
                    )}
                  </button>

                  {artistFilterMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setArtistFilterMenuOpen(false)}
                        aria-hidden="true"
                      />
                      <div
                        style={{
                          ['--glass-bg' as string]: artistModalBg,
                          ['--glass-bg-light' as string]: artistModalBg,
                        }}
                        className="liquid-glass liquid-glass-modal absolute left-0 top-8 w-56 max-h-80 overflow-y-auto no-scrollbar rounded-2xl p-1.5 z-30 space-y-1"
                      >
                        <p className="px-2.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          {tr('Ordenar / Filtrar', 'Sort / Filter')}
                        </p>
                        {(
                          [
                            { id: 'all', label: tr('Todas', 'All') },
                            { id: 'liked', label: tr('Amadas', 'Loved') },
                            { id: 'name', label: tr('Nome A–Z', 'Name A–Z') },
                            { id: 'plays', label: tr('Mais tocadas', 'Most played') },
                            { id: 'date', label: tr('Data / Ano', 'Date / Year') },
                          ] as const
                        ).map((opt) => {
                          const active = artistTrackFilter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setArtistTrackFilter(opt.id);
                                setShowAllTracks(false);
                                setArtistFilterMenuOpen(false);
                              }}
                              className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between transition-colors ${
                                active
                                  ? 'bg-white/[0.14] text-white font-semibold'
                                  : 'text-[#C8C9DA] hover:bg-white/[0.06]'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {active && (
                                <Check
                                  className="w-3.5 h-3.5"
                                  style={{ color: artistAccentBright }}
                                />
                              )}
                            </button>
                          );
                        })}

                        {artistAlbums.length > 1 && (
                          <>
                            <div className="h-px bg-white/[0.07] my-1" />
                            <p className="px-2.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              {tr('Por álbum', 'By album')}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAlbumFilterId(null);
                                setShowAllTracks(false);
                                setArtistFilterMenuOpen(false);
                              }}
                              className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between transition-colors ${
                                selectedAlbumFilterId === null
                                  ? 'bg-white/[0.14] text-white font-semibold'
                                  : 'text-[#C8C9DA] hover:bg-white/[0.06]'
                              }`}
                            >
                              <span>{tr('Todos os álbuns', 'All albums')}</span>
                              {selectedAlbumFilterId === null && (
                                <Check
                                  className="w-3.5 h-3.5"
                                  style={{ color: artistAccentBright }}
                                />
                              )}
                            </button>
                            {artistAlbums.map((alb) => {
                              const active = selectedAlbumFilterId === alb.id;
                              return (
                                <button
                                  key={alb.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedAlbumFilterId(active ? null : alb.id);
                                    setShowAllTracks(false);
                                    setArtistFilterMenuOpen(false);
                                  }}
                                  className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                                    active
                                      ? 'bg-white/[0.14] text-white font-semibold'
                                      : 'text-[#C8C9DA] hover:bg-white/[0.06]'
                                  }`}
                                >
                                  <span className="truncate">{alb.title}</span>
                                  {active && (
                                    <Check
                                      className="w-3.5 h-3.5 shrink-0"
                                      style={{ color: artistAccentBright }}
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {(['Músicas', 'Stats'] as const).map((tab) => {
                const isActiveTab = viewMode === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setViewMode(tab)}
                    style={
                      isActiveTab
                        ? { backgroundColor: artistAccent, color: artistAccentInk }
                        : {
                            ['--glass-bg' as string]: artistGlassBg,
                            ['--glass-bg-light' as string]: artistGlassBg,
                          }
                    }
                    className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      isActiveTab
                        ? 'font-semibold'
                        : 'liquid-glass liquid-glass-pill text-zinc-300 hover:text-white'
                    }`}
                  >
                    {tab === 'Músicas' ? tr('Músicas', 'Songs') : 'Stats'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* When "Stats" is selected, jump directly into statistics without scrolling past tracks/albums/bio */}
          {viewMode === 'Stats' ? (
            statsBlock
          ) : (
            <div className="space-y-7">
              {/* MÚSICAS LIST */}
              <div className="space-y-3">
                {visibleTrackList.length === 0 ? (
                  <div className="bg-[#151518] rounded-2xl p-5 text-center space-y-2">
                    <p className="text-xs text-[#8E8FA6]">
                      {artistTrackFilter === 'liked'
                        ? tr(
                            'Nenhuma música amada neste filtro ainda.',
                            'No loved songs match this filter yet.'
                          )
                        : tr('Nenhuma música encontrada neste filtro.', 'No songs match this filter.')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setArtistTrackFilter('all');
                        setSelectedAlbumFilterId(null);
                      }}
                      className="text-[11px] font-medium text-white hover:underline"
                    >
                      {tr('Limpar filtros', 'Clear filters')}
                    </button>
                  </div>
                ) : (
                  visibleTrackList.map((track) => {
                    const isCurrent = track.id === currentTrackId;
                    return (
                      <div
                        key={track.id}
                        {...trackLongPress.bindRow(track, () =>
                          onPlayTrack(track, filteredArtistTracks)
                        )}
                        className="track-row-opt flex items-center gap-3 cursor-pointer group select-none"
                      >
                        <CoverArt
                          src={track.coverUrl}
                          alt={track.title}
                          accentColor={track.accentColor}
                          sizeClass="w-10 h-10"
                          roundedClass="rounded-lg"
                          isPlaying={isCurrent && isPlaying}
                          showEqualizer={isCurrent && isPlaying}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <MarqueeText
                              as="p"
                              text={track.title}
                              className={`text-sm font-semibold min-w-0 flex-1 ${
                                isCurrent ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                              }`}
                            />
                            {track.liked && (
                              <Heart
                                className="w-3 h-3 shrink-0"
                                style={{ color: artistAccentBright }}
                                fill="currentColor"
                                aria-label={tr('Favorita', 'Loved')}
                              />
                            )}
                          </div>
                          <MarqueeText
                            as="p"
                            text={track.album || track.artist}
                            className="text-xs text-[#7E7F96]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <TrackQualityPill track={track} />
                          <div className="text-right font-mono tabular-nums">
                            <p className="text-xs text-white">{track.plays}</p>
                            <p className="text-[10px] text-[#6F7085]">
                              {(() => {
                                const q = analyzeTrackAudioQuality(track);
                                return q.isHiRes || q.isLossless
                                  ? formatDuration(track.durationSec)
                                  : `${formatDuration(track.durationSec)} | ${track.formatLabel}`;
                              })()}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {filteredArtistTracks.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTracks((v) => !v)}
                    className="liquid-glass-surface w-full py-2.5 mt-1 rounded-full text-xs text-zinc-300 hover:text-white transition-colors"
                  >
                    {showAllTracks
                      ? tr('Ver menos', 'Show less')
                      : tr(
                          `Ver mais (${filteredArtistTracks.length} músicas)`,
                          `Show more (${filteredArtistTracks.length} songs)`
                        )}
                  </button>
                )}
              </div>

              {/* ÁLBUM (Artist's own albums — show 4 initially + Ver mais) */}
              {artistAlbums.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                      {tr('ÁLBUNS', 'ALBUMS')}
                    </h3>
                    <span className="text-[11px] font-mono text-[#6F7085] tabular-nums">
                      {artistAlbums.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3.5">
                    {visibleArtistAlbums.map((alb) => {
                      const albPlaying =
                        isPlaying && Boolean(currentTrackId) && alb.trackIds.includes(currentTrackId!);
                      return (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => onNavigate({ type: 'album-detail', albumId: alb.id })}
                          className="grid-card-opt text-left group min-w-0"
                        >
                          <CoverArt
                            src={alb.coverUrl}
                            alt={alb.title}
                            sizeClass="w-full aspect-square"
                            roundedClass="rounded-2xl"
                            isPlaying={albPlaying}
                            showEqualizer={albPlaying}
                          />
                          <MarqueeText
                            as="p"
                            text={alb.title}
                            className="text-sm font-medium text-white mt-2 group-hover:text-zinc-300"
                          />
                          <MarqueeText
                            as="p"
                            text={`${alb.year >= 1900 ? `${alb.year} · ` : ''}${alb.trackIds.length} ${
                              alb.trackIds.length === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')
                            }`}
                            className="text-xs text-[#7E7F96]"
                          />
                        </button>
                      );
                    })}
                  </div>
                  {artistAlbums.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllAlbums((v) => !v)}
                      className="liquid-glass-surface w-full py-2.5 rounded-full text-xs text-zinc-300 hover:text-white transition-colors"
                    >
                      {showAllAlbums
                        ? tr('Ver menos', 'Show less')
                        : tr(
                            `Ver mais (${artistAlbums.length} álbuns)`,
                            `Show more (${artistAlbums.length} albums)`
                          )}
                    </button>
                  )}
                </section>
              )}

              {/* APARECE EM (Albums with other artists present on the user's device) */}
              {hasAppearances && (
                <section className="space-y-3">
                  <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                    {tr('ÁLBUNS COM OUTROS ARTISTAS', 'ALBUMS WITH OTHER ARTISTS')}
                  </h3>
                  <div className="grid grid-cols-2 gap-3.5">
                    {localAppearanceAlbums.map((alb) => {
                      const albPlaying =
                        isPlaying && Boolean(currentTrackId) && alb.trackIds.includes(currentTrackId!);
                      return (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => onNavigate({ type: 'album-detail', albumId: alb.id })}
                          className="grid-card-opt text-left group min-w-0"
                        >
                          <CoverArt
                            src={alb.coverUrl}
                            alt={alb.title}
                            sizeClass="w-full aspect-square"
                            roundedClass="rounded-2xl"
                            isPlaying={albPlaying}
                            showEqualizer={albPlaying}
                          />
                          <MarqueeText
                            as="p"
                            text={alb.title}
                            className="text-sm font-medium text-white mt-2 group-hover:text-zinc-300"
                          />
                          <MarqueeText
                            as="p"
                            text={alb.artist}
                            className="text-xs text-[#7E7F96]"
                          />
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* ÁLBUNS SIMILARES (Other artists' albums in the user's library matched online & cached offline; hidden when empty) */}
              {similarAlbums.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                      {tr('ÁLBUNS SIMILARES', 'SIMILAR ALBUMS')}
                    </h3>
                    <span className="text-[11px] font-mono text-[#6F7085] tabular-nums">
                      {similarAlbums.length}
                    </span>
                  </div>
                  <div className="carousel-scroll flex gap-3.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
                    {similarAlbums.map((alb) => {
                      const albPlaying =
                        isPlaying && Boolean(currentTrackId) && alb.trackIds.includes(currentTrackId!);
                      return (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            onNavigate({ type: 'album-detail', albumId: alb.id });
                          }}
                          className="press-spring-card w-[140px] shrink-0 snap-start text-left group min-w-0"
                        >
                          <CoverArt
                            src={alb.coverUrl}
                            alt={alb.title}
                            sizeClass="w-[140px] h-[140px]"
                            roundedClass="rounded-2xl"
                            isPlaying={albPlaying}
                            showEqualizer={albPlaying}
                          />
                          <MarqueeText
                            as="p"
                            text={alb.title}
                            className="text-sm font-medium text-white mt-2 group-hover:text-zinc-300"
                          />
                          <MarqueeText
                            as="p"
                            text={alb.artist}
                            className="text-xs text-[#7E7F96]"
                          />
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* SOBRE (Offline-cached API Biography with Ver tudo toggle) */}
              <section className="space-y-2.5">
                <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                  {tr('SOBRE', 'ABOUT')}
                </h3>
                <p
                  className={`text-xs leading-relaxed text-[#9A9BB2] ${
                    bioExpanded ? '' : 'line-clamp-5'
                  }`}
                >
                  {displayBio}
                </p>
                {displayBio.length > 180 && (
                  <button
                    type="button"
                    onClick={() => setBioExpanded((v) => !v)}
                    className="liquid-glass-surface px-3.5 py-1 rounded-full text-[11px] font-medium text-zinc-300 hover:text-white transition-colors"
                  >
                    {bioExpanded ? tr('Mostrar menos', 'Show less') : tr('Ver tudo', 'Show more')}
                  </button>
                )}
              </section>

              {/* Full STATS block at bottom when browsing in Músicas mode */}
              {statsBlock}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
