import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, Info, Pause, Play, Sparkles, Upload, X } from 'lucide-react';
import {
  computePeriodStats,
  type FullListeningStats,
  type StatsPeriodFilter,
} from '../analytics/statsEngine';
import { CoverArt } from '../components/CoverArt';
import {
  AnimatedNumber,
  DecadeBarsChart,
  getPurpleShadeByIntensity,
  MusicalCoefficientChart,
  MusicalImpressionChart,
  MusicalRadarChart,
  PeakHourClockChart,
  TagCloudChart,
  TimelineBarChart,
} from '../components/SounderCharts';
import { StreakDaysDisplay } from '../components/StreakDaysDisplay';
import { useBackHandler } from '../hooks/useBackHandler';
import type {
  AppScreen,
  DiaryEntry,
  ListeningEvent,
  StatsSectionTab,
  TimelineFilter,
  Track,
} from '../types/music';

const CARD_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const CARD_VIEWPORT = { once: true, amount: 0.2 } as const;

interface StatsOverviewScreenProps {
  stats: FullListeningStats;
  tracks: Track[];
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
  currentTrackId: string | null;
  isPlaying: boolean;
  initialTab?: StatsSectionTab;
  navRequestId?: number;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onTriggerImport: () => void;
}

const STATS_SECTION_TABS: StatsSectionTab[] = [
  'Início',
  'Radar',
  'Coeficiente',
  'Horário de Pico',
  'Década',
  'Ranking',
  'Impressão',
];

const GLOBAL_PERIOD_TABS: StatsPeriodFilter[] = [
  'Desde o início',
  'Hoje',
  'Ontem',
  '7 dias',
  '30 dias',
];

function matchYearToEraLabel(year: number): string | null {
  if (!Number.isFinite(year) || year < 1900 || year > 2099) return null;
  if (year < 1970) return 'Anos 60';
  if (year < 1980) return 'Anos 70';
  if (year < 1990) return 'Anos 80';
  if (year < 2000) return 'Anos 90';
  if (year < 2010) return 'Anos 2000';
  if (year < 2020) return 'Anos 2010';
  return 'Anos 2020';
}

export function StatsOverviewScreen({
  stats,
  tracks,
  events,
  diaryEntries,
  currentTrackId,
  isPlaying,
  initialTab = 'Início',
  navRequestId = 0,
  onBack,
  onNavigate,
  onPlayTrack,
  onTriggerImport,
}: StatsOverviewScreenProps) {
  const [activeTab, setActiveTab] = useState<StatsSectionTab>(initialTab);
  const [period, setPeriod] = useState<StatsPeriodFilter>('Desde o início');
  const [rankingTab, setRankingTab] = useState<'Músicas' | 'Artistas' | 'Álbum'>('Músicas');
  const [showAllRanking, setShowAllRanking] = useState(false);
  const [explanationModal, setExplanationModal] = useState<'mood' | 'era' | null>(null);

  useBackHandler(explanationModal !== null, () => setExplanationModal(null));

  const inicioRef = useRef<HTMLDivElement | null>(null);
  const radarRef = useRef<HTMLDivElement | null>(null);
  const coefRef = useRef<HTMLDivElement | null>(null);
  const peakRef = useRef<HTMLDivElement | null>(null);
  const decadeRef = useRef<HTMLDivElement | null>(null);
  const rankingRef = useRef<HTMLDivElement | null>(null);
  const impressionRef = useRef<HTMLDivElement | null>(null);

  const scrollToSection = (tab: StatsSectionTab) => {
    setActiveTab(tab);
    const map: Record<StatsSectionTab, React.RefObject<HTMLDivElement | null>> = {
      'Início': inicioRef,
      'Radar': radarRef,
      'Coeficiente': coefRef,
      'Horário de Pico': peakRef,
      'Década': decadeRef,
      'Ranking': rankingRef,
      'Impressão': impressionRef,
    };
    const target = map[tab]?.current;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (initialTab && initialTab !== 'Início') {
      const timer = window.setTimeout(() => {
        scrollToSection(initialTab);
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [initialTab, navRequestId]);

  const { stats: activeStats, scopedEvents } = useMemo(
    () => computePeriodStats(tracks, events, diaryEntries, stats, period),
    [tracks, events, diaryEntries, stats, period]
  );

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  // Mood Musical detailed explanation (computed lazily only when modal is open)
  const moodExplanation = useMemo(() => {
    if (explanationModal !== 'mood') return null;
    const mood = activeStats.dominantMood;

    if (diaryEntries.length > 0) {
      const matchingEntries = diaryEntries.filter((d) => d.mood === mood);
      const trackIds = Array.from(new Set(matchingEntries.map((d) => d.trackId).filter(Boolean)));
      const influencingTracks = trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t))
        .slice(0, 6);
      return {
        title: mood,
        reason: `Definido pelas suas notas no Diário Musical: ${matchingEntries.length} de ${diaryEntries.length} registros marcados com o clima "${mood}".`,
        tracks: influencingTracks.map((t) => ({
          track: t,
          badge: 'Diário Musical',
        })),
      };
    }

    if (activeStats.totalPlays === 0) {
      return {
        title: mood,
        reason:
          period === 'Desde o início'
            ? 'Ainda não há reproduções registradas. Ouça suas faixas ou salve notas no Diário Musical para revelar o seu Mood Musical.'
            : `Nenhuma reprodução registrada no período "${period}". Troque para "Desde o início" ou ouça mais faixas para gerar o mood deste recorte.`,
        tracks: [] as Array<{ track: Track; badge: string }>,
      };
    }

    const playCountsInScope = new Map<string, number>();
    scopedEvents.forEach((ev) => {
      playCountsInScope.set(ev.trackId, (playCountsInScope.get(ev.trackId) ?? 0) + 1);
    });

    if (mood === 'Noturno') {
      const nightCounts = new Map<string, number>();
      scopedEvents.forEach((ev) => {
        const h = new Date(ev.playedAtIso).getHours();
        if (h >= 20 || h <= 4) {
          nightCounts.set(ev.trackId, (nightCounts.get(ev.trackId) ?? 0) + 1);
        }
      });
      const rankedNight = Array.from(nightCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id, cnt]) => {
          const t = trackById.get(id);
          return t ? { track: t, badge: `${cnt}x à noite` } : null;
        })
        .filter((x): x is { track: Track; badge: string } => Boolean(x));

      const peakStr =
        activeStats.peakHour !== null
          ? `${String(activeStats.peakHour).padStart(2, '0')}h`
          : 'à noite';
      return {
        title: mood,
        reason: `Seu horário de pico de audição (${peakStr}) concentra-se entre 20h e 04h no período "${period}", moldando uma assinatura noturna.`,
        tracks: rankedNight,
      };
    }

    if (mood === 'Introspectivo') {
      const topRepeated = activeStats.topTracks
        .filter((t) => t.plays > 0)
        .slice(0, 6)
        .map((t) => ({
          track: trackById.get(t.id) ?? t,
          badge: `${t.plays} ${t.plays === 1 ? 'play' : 'plays'}`,
        }));
      return {
        title: mood,
        reason: `Sua média de repetição está alta (${activeStats.avgRepeatsPerTrack}x por música em "${period}"), indicando escuta imersiva e retorno constante às mesmas faixas.`,
        tracks: topRepeated,
      };
    }

    if (mood === 'Explorador') {
      const seenArtists = new Set<string>();
      const diverseTracks: Array<{ track: Track; badge: string }> = [];
      for (const t of activeStats.topTracks) {
        if (t.plays <= 0) continue;
        if (!seenArtists.has(t.artistId)) {
          seenArtists.add(t.artistId);
          diverseTracks.push({
            track: trackById.get(t.id) ?? t,
            badge: t.genre,
          });
        }
        if (diverseTracks.length >= 6) break;
      }
      return {
        title: mood,
        reason: `Você ouviu ${activeStats.uniqueArtistsPlayed} artistas distintos em "${period}" com baixa repetição, revelando um perfil curioso e explorador.`,
        tracks: diverseTracks,
      };
    }

    // Focado (default active mood)
    const topFocused = activeStats.topTracks
      .filter((t) => t.plays > 0)
      .slice(0, 6)
      .map((t) => ({
        track: trackById.get(t.id) ?? t,
        badge: `${playCountsInScope.get(t.id) ?? t.plays}x`,
      }));
    return {
      title: mood,
      reason: `Sua escuta em "${period}" manteve ritmo constante e equilibrado (${activeStats.totalPlays} ${
        activeStats.totalPlays === 1 ? 'reprodução' : 'reproduções'
      } em ${activeStats.uniqueTracksPlayed} faixas), definindo um clima Focado.`,
      tracks: topFocused,
    };
  }, [explanationModal, activeStats, diaryEntries, period, scopedEvents, trackById]);

  // Era Favorita detailed explanation (computed lazily only when modal is open)
  const eraExplanation = useMemo(() => {
    if (explanationModal !== 'era') return null;
    const era = activeStats.favoriteEra;
    const topDecade = activeStats.decadeBars.find((d) => d.isTop) ?? null;

    if (era === 'Sem era' || !topDecade) {
      return {
        title: era,
        reason:
          'Nenhuma faixa com ano de lançamento identificado foi contabilizada neste período. Use a busca de metadados nas Definições para preencher os anos reais dos seus álbuns.',
        sharePct: 0,
        tracks: [] as Array<{ track: Track; year: number; playsInEra: number }>,
        albums: [] as Array<{ id: string; title: string; artist: string; year: number; coverUrl: string }>,
      };
    }

    const totalDecadeHits = activeStats.decadeBars.reduce((sum, d) => sum + d.count, 0);
    const sharePct =
      totalDecadeHits > 0 ? Math.round((topDecade.count / totalDecadeHits) * 100) : 0;

    // Count plays per track matching the winning era
    const playsByTrackInEra = new Map<string, number>();
    scopedEvents.forEach((ev) => {
      const live = trackById.get(ev.trackId);
      const yr = live && live.releaseYear >= 1900 ? live.releaseYear : ev.year;
      if (matchYearToEraLabel(yr) === era) {
        playsByTrackInEra.set(ev.trackId, (playsByTrackInEra.get(ev.trackId) ?? 0) + 1);
      }
    });

    const eraTracks = tracks
      .filter((t) => matchYearToEraLabel(t.releaseYear) === era)
      .map((t) => ({
        track: t,
        year: t.releaseYear,
        playsInEra: playsByTrackInEra.get(t.id) ?? 0,
      }))
      .sort((a, b) => b.playsInEra - a.playsInEra || b.track.plays - a.track.plays)
      .slice(0, 6);

    const eraAlbums = activeStats.derivedAlbums
      .filter((alb) => matchYearToEraLabel(alb.year) === era)
      .slice(0, 4)
      .map((alb) => ({
        id: alb.id,
        title: alb.title,
        artist: alb.artist,
        year: alb.year,
        coverUrl: alb.coverUrl,
      }));

    const sourceLabel =
      scopedEvents.length > 0
        ? `${topDecade.count} ${topDecade.count === 1 ? 'reprodução' : 'reproduções'} (${sharePct}%)`
        : `${topDecade.count} ${topDecade.count === 1 ? 'faixa' : 'faixas'} do catálogo (${sharePct}%)`;

    return {
      title: era,
      reason: `Os ${era} lideraram o período "${period}" com ${sourceLabel}, superando as demais décadas presentes na sua escuta.`,
      sharePct,
      tracks: eraTracks,
      albums: eraAlbums,
    };
  }, [explanationModal, activeStats, period, scopedEvents, tracks, trackById]);

  const recordedDays = activeStats.recordedDays;
  const maxDayPlays = Math.max(...recordedDays.map((d) => d.count), 1);
  const defaultDateKey =
    recordedDays.find((d) => d.isToday)?.dateKey ??
    recordedDays[recordedDays.length - 1]?.dateKey ??
    null;
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(defaultDateKey);
  const activeDateKey =
    selectedDateKey && recordedDays.some((d) => d.dateKey === selectedDateKey)
      ? selectedDateKey
      : defaultDateKey;

  const topPlayedTracks = activeStats.topTracks.filter((t) => t.plays > 0);
  const topPlayedArtists = activeStats.derivedArtists.filter((a) => a.totalPlays > 0);
  const topPlayedAlbums = activeStats.derivedAlbums.filter((a) => a.totalPlays > 0);

  const syncedTimelineFilter: TimelineFilter =
    period === 'Hoje' ? 'Hoje' : period === 'Ontem' ? 'Ontem' : 'Tudo';
  const syncedPeakPeriod =
    period === 'Hoje' ? 'Hoje' : period === 'Ontem' ? 'Ontem' : 'Desde o início';

  const renderRankingSection = () => {
    const limit = showAllRanking ? 10 : 5;

    if (rankingTab === 'Músicas') {
      const list =
        topPlayedTracks.length > 0
          ? topPlayedTracks
          : period === 'Desde o início'
            ? activeStats.topTracks
            : [];
      const leader = list[0];
      const rest = list.slice(1, limit);

      return (
        <div className="space-y-4">
          {leader ? (
            <>
              <button
                type="button"
                onClick={() => onPlayTrack(leader)}
                className="relative w-full aspect-square rounded-2xl overflow-hidden text-left group block border border-[#4EA6E8]/40"
              >
                <CoverArt
                  src={leader.coverUrl}
                  alt={leader.title}
                  accentColor={leader.accentColor}
                  sizeClass="w-full h-full"
                  roundedClass="rounded-none"
                />
                <div className="theme-keep-dark absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent p-4 flex flex-col justify-end">
                  <p className="font-mono text-xs text-[#5EE0B5] font-medium tabular-nums">
                    #1 · {leader.plays} {leader.plays === 1 ? 'reprodução' : 'reproduções'}
                  </p>
                  <p className="text-xl font-semibold text-white uppercase tracking-tight mt-0.5 truncate">
                    {leader.title}
                  </p>
                  <p className="text-xs text-[#A9ABC0] truncate">
                    {leader.album} - {leader.artist}
                  </p>
                </div>
              </button>

              {rest.length > 0 && (
                <div className="divide-y divide-white/[0.05]">
                  {rest.map((t, idx) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayTrack(t)}
                      className="w-full flex items-center gap-3 py-2.5 text-left group"
                    >
                      <span className="font-mono text-xs text-[#6F7085] w-6 shrink-0 tabular-nums">
                        #{idx + 2}
                      </span>
                      <span className="w-7 h-7 rounded-full bg-[#19182D] text-[#7C6CF6] group-hover:bg-[#7C6CF6] group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                        <Play className="w-3 h-3 ml-0.5" fill="currentColor" />
                      </span>
                      <span className="text-sm font-medium text-[#E4E5F0] uppercase truncate flex-1">
                        {t.title}
                      </span>
                      <span className="font-mono text-sm text-white tabular-nums shrink-0">
                        {t.plays}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {list.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllRanking((v) => !v)}
                  className="w-full py-2.5 rounded-full bg-[#151520] hover:bg-[#1E1E2E] text-xs text-[#9A9BB2] hover:text-white transition-colors"
                >
                  {showAllRanking ? 'Ver menos' : 'Ver mais'}
                </button>
              )}
            </>
          ) : (
            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center">
              <p className="text-xs text-[#8E8FA6]">
                {period === 'Desde o início'
                  ? 'Reproduza suas faixas importadas para construir seu ranking real.'
                  : `Nenhuma faixa reproduzida no período "${period}".`}
              </p>
            </div>
          )}
        </div>
      );
    }

    if (rankingTab === 'Artistas') {
      const list =
        topPlayedArtists.length > 0
          ? topPlayedArtists
          : period === 'Desde o início'
            ? activeStats.derivedArtists
            : [];
      const leader = list[0];
      const rest = list.slice(1, limit);

      return leader ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => onNavigate({ type: 'artist-detail', artistId: leader.id })}
            className="relative w-full aspect-square rounded-2xl overflow-hidden text-left group block border border-[#7C6CF6]/40"
          >
            <CoverArt
              src={leader.avatarUrl}
              alt={leader.name}
              sizeClass="w-full h-full"
              roundedClass="rounded-none"
            />
            <div className="theme-keep-dark absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent p-4 flex flex-col justify-end">
              <p className="font-mono text-xs text-[#5EE0B5] font-medium tabular-nums">
                #1 · {leader.totalPlays}{' '}
                {leader.totalPlays === 1 ? 'reprodução' : 'reproduções'}
              </p>
              <p className="text-xl font-semibold text-white tracking-tight mt-0.5 truncate">
                {leader.name}
              </p>
              <p className="text-xs text-[#A9ABC0]">
                {leader.primaryGenre} · {leader.trackIds.length}{' '}
                {leader.trackIds.length === 1 ? 'faixa' : 'faixas'}
              </p>
            </div>
          </button>

          {rest.length > 0 && (
            <div className="divide-y divide-white/[0.05]">
              {rest.map((art, idx) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => onNavigate({ type: 'artist-detail', artistId: art.id })}
                  className="w-full flex items-center gap-3 py-2.5 text-left group"
                >
                  <span className="font-mono text-xs text-[#6F7085] w-6 shrink-0 tabular-nums">
                    #{idx + 2}
                  </span>
                  <span className="text-sm font-medium text-[#E4E5F0] group-hover:text-[#7C6CF6] truncate flex-1">
                    {art.name}
                  </span>
                  <span className="font-mono text-sm text-white tabular-nums shrink-0">
                    {art.totalPlays}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center">
          <p className="text-xs text-[#8E8FA6]">
            {period === 'Desde o início'
              ? 'Nenhum artista importado ainda.'
              : `Nenhum artista ouvido no período "${period}".`}
          </p>
        </div>
      );
    }

    // Álbum tab
    const list =
      topPlayedAlbums.length > 0
        ? topPlayedAlbums
        : period === 'Desde o início'
          ? activeStats.derivedAlbums
          : [];
    const leader = list[0];
    const rest = list.slice(1, limit);

    return leader ? (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'album-detail', albumId: leader.id })}
          className="relative w-full aspect-square rounded-2xl overflow-hidden text-left group block border border-[#5EE0B5]/40"
        >
          <CoverArt
            src={leader.coverUrl}
            alt={leader.title}
            sizeClass="w-full h-full"
            roundedClass="rounded-none"
          />
          <div className="theme-keep-dark absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent p-4 flex flex-col justify-end">
            <p className="font-mono text-xs text-[#5EE0B5] font-medium tabular-nums">
              #1 · {leader.totalPlays}{' '}
              {leader.totalPlays === 1 ? 'reprodução' : 'reproduções'}
            </p>
            <p className="text-xl font-semibold text-white uppercase tracking-tight mt-0.5 truncate">
              {leader.title}
            </p>
            <p className="text-xs text-[#A9ABC0] truncate">
              {leader.artist}
              {leader.year >= 1900 ? ` · ${leader.year}` : ''}
            </p>
          </div>
        </button>

        {rest.length > 0 && (
          <div className="divide-y divide-white/[0.05]">
            {rest.map((alb, idx) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => onNavigate({ type: 'album-detail', albumId: alb.id })}
                className="w-full flex items-center gap-3 py-2.5 text-left group"
              >
                <span className="font-mono text-xs text-[#6F7085] w-6 shrink-0 tabular-nums">
                  #{idx + 2}
                </span>
                <span className="text-sm font-medium text-[#E4E5F0] group-hover:text-[#7C6CF6] truncate flex-1">
                  {alb.title}
                </span>
                <span className="font-mono text-sm text-white tabular-nums shrink-0">
                  {alb.totalPlays}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    ) : (
      <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center">
        <p className="text-xs text-[#8E8FA6]">Nenhum álbum importado ainda.</p>
      </div>
    );
  };

  return (
    <div className="px-4 pt-5 pb-40 space-y-7">
      {/* Top Header matching image_2ef002d2.png */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h1 className="text-2xl font-medium tracking-tight text-white">Seu Stats</h1>
        </div>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'compatibility' })}
          className="px-3.5 py-1.5 rounded-full bg-[#151522] border border-white/[0.06] text-[11px] font-medium text-[#9A9BB2] hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          Compatibilidade
        </button>
      </header>

      {/* Top Shortcut Pills: Jump directly to any statistic section */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {STATS_SECTION_TABS.map((tab) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => scrollToSection(tab)}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                  : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* Global Period Selector applied consistently across all stats cards & charts */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {GLOBAL_PERIOD_TABS.map((p) => {
            const active = period === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPeriod(p);
                  setShowAllRanking(false);
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-[#7C6CF6]/20 border-[#7C6CF6]/60 text-[#C6BFFF]'
                    : 'bg-[#12121B] border-white/[0.06] text-[#7E7F96] hover:text-white'
                }`}
              >
                {p}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty Library Callout if user hasn't imported audio yet */}
      {tracks.length === 0 && (
        <div className="bg-[#13131F] border border-[#7C6CF6]/40 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">Suas estatísticas reais começam aqui</p>
            <p className="text-xs text-[#8E8FA6] mt-0.5 leading-relaxed">
              Importe seus arquivos MP3, FLAC ou WAV e dê play para preencher todos os gráficos ao vivo.
            </p>
          </div>
          <button
            type="button"
            onClick={onTriggerImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importar</span>
          </button>
        </div>
      )}

      {/* Streak Counter + Day Strip */}
      <div ref={inicioRef} className="scroll-mt-5 space-y-7">
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={CARD_VIEWPORT}
          transition={{ duration: 0.45, ease: CARD_EASE }}
          className="space-y-3"
        >
          <StreakDaysDisplay
            days={activeStats.streakDays}
            trend={activeStats.streakTrend}
            todayPlays={activeStats.todayPlaysCount}
            previousPlays={activeStats.previousDayPlaysCount}
            animatedCount
          />
          <p className="text-sm text-[#8E8FA6]">
            Dias ouvindo música sem parar
            {activeStats.totalPlays > 0 && (
              <span className="ml-2 font-mono text-[11px] text-[#6F7085] tabular-nums">
                · {activeStats.todayPlaysCount} vs {activeStats.previousDayPlaysCount} ant.
              </span>
            )}
          </p>

          {recordedDays.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
              {recordedDays.map((item) => {
                const selected = activeDateKey === item.dateKey;
                const intensity =
                  item.count <= 1 || maxDayPlays <= 1
                    ? 0
                    : Math.min(1, (item.count - 1) / Math.max(1, maxDayPlays - 1));
                const dayPurple = getPurpleShadeByIntensity(intensity);
                return (
                  <motion.button
                    key={item.dateKey}
                    type="button"
                    whileTap={{ scale: 0.93 }}
                    onClick={() => setSelectedDateKey(item.dateKey)}
                    style={selected ? { backgroundColor: dayPurple } : undefined}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selected
                        ? 'text-white'
                        : 'bg-[#151520] text-[#7E7F96] hover:text-white'
                    }`}
                    title={`${item.fullLabel} · ${item.count} ${
                      item.count === 1 ? 'reprodução' : 'reproduções'
                    }`}
                  >
                    {selected || item.isToday ? item.fullLabel : item.shortLabel}
                  </motion.button>
                );
              })}
            </div>
          )}
        </motion.section>

        {/* INFORMAÇÕES RÁPIDAS (compact label-to-value spacing with fluid reveal) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
              INFORMAÇÕES RÁPIDAS
            </h2>
            <span className="text-[11px] text-[#6F7085]">{period}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.42, delay: 0.03, ease: CARD_EASE }}
              className="h-full justify-between bg-[#12121B] border border-white/[0.04] rounded-2xl px-3.5 py-3 flex flex-col gap-1"
            >
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">Repetição por música</p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={activeStats.avgRepeatsPerTrack} decimals={1} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  /Vezes
                </span>
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.42, delay: 0.08, ease: CARD_EASE }}
              className="h-full justify-between bg-[#12121B] border border-white/[0.04] rounded-2xl px-3.5 py-3 flex flex-col gap-1"
            >
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">
                {period === 'Hoje' || period === 'Ontem' ? 'Plays no período' : 'Músicas por dia'}
              </p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={activeStats.avgPlaysPerActiveDay} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  {period === 'Hoje' || period === 'Ontem' ? '/plays' : '/dia'}
                </span>
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.42, delay: 0.13, ease: CARD_EASE }}
              className="h-full justify-between bg-[#12121B] border border-white/[0.04] rounded-2xl px-3.5 py-3 flex flex-col gap-1"
            >
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">Descobertas na semana</p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={activeStats.newTracksLast7d} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  /Faixas
                </span>
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.42, delay: 0.18, ease: CARD_EASE }}
              className="h-full justify-between bg-[#12121B] border border-white/[0.04] rounded-2xl px-3.5 py-3 flex flex-col gap-1"
            >
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">Músicas novas no mês</p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={activeStats.newTracksLast30d} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">/mês</span>
              </p>
            </motion.div>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              whileTap={{ scale: 0.97 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.45, delay: 0.23, ease: CARD_EASE }}
              onClick={() => setExplanationModal('mood')}
              className="stat-mood-card relative overflow-hidden bg-gradient-to-br from-[#271F54] via-[#17152D] to-[#11111B] border border-[#7C6CF6]/30 hover:border-[#7C6CF6]/60 rounded-2xl px-3.5 py-3 flex flex-col gap-0.5 text-left"
              aria-label={`Entender Mood Musical: ${activeStats.dominantMood}`}
            >
              <div className="relative flex items-center justify-between gap-1 w-full">
                <p className="text-xs text-[#A9A6CF]">Mood Musical</p>
                <Info className="w-3.5 h-3.5 text-[#A9A6CF]/75 shrink-0" />
              </div>
              <p className="relative text-lg font-semibold bg-gradient-to-r from-[#D1C7FF] via-[#7C6CF6] to-[#5EE0FF] bg-clip-text text-transparent animate-gradient-text truncate leading-snug">
                {activeStats.dominantMood}
              </p>
              <span className="relative text-[10px] text-[#A9A6CF]/70 mt-0.5">Toque para detalhes</span>
            </motion.button>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              whileTap={{ scale: 0.97 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.45, delay: 0.28, ease: CARD_EASE }}
              onClick={() => setExplanationModal('era')}
              className="stat-era-card relative overflow-hidden bg-gradient-to-br from-[#421F28] via-[#22151E] to-[#11111B] border border-[#E87564]/30 hover:border-[#E87564]/60 rounded-2xl px-3.5 py-3 flex flex-col gap-0.5 text-left"
              aria-label={`Entender Era Favorita: ${activeStats.favoriteEra}`}
            >
              <div className="relative flex items-center justify-between gap-1 w-full">
                <p className="text-xs text-[#CFA5A0]">Era favorita</p>
                <Info className="w-3.5 h-3.5 text-[#CFA5A0]/75 shrink-0" />
              </div>
              <p className="relative text-lg font-semibold bg-gradient-to-r from-[#FFC28A] via-[#E87564] to-[#F45D9B] bg-clip-text text-transparent animate-gradient-text truncate leading-snug">
                {activeStats.favoriteEra}
              </p>
              <span className="relative text-[10px] text-[#CFA5A0]/70 mt-0.5">Toque para detalhes</span>
            </motion.button>
          </div>

          {/* Full-width "Você não vive sem" Highlight Card — Click to listen immediately */}
          {(() => {
            const obsessed = activeStats.obsessedTrack;
            const liveObsessed = obsessed ? trackById.get(obsessed.id) ?? obsessed : null;
            const isObsessedCurrent = Boolean(obsessed && obsessed.id === currentTrackId);
            const isObsessedPlaying = isObsessedCurrent && isPlaying;
            const handlePlayObsessed = () => {
              if (liveObsessed) {
                if (isObsessedPlaying) {
                  onNavigate({ type: 'player' });
                } else {
                  onPlayTrack(liveObsessed, activeStats.topTracks);
                }
              } else if (tracks.length > 0) {
                onPlayTrack(tracks[0], tracks);
              } else {
                onTriggerImport();
              }
            };

            return (
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={CARD_VIEWPORT}
                transition={{ duration: 0.45, delay: 0.22, ease: CARD_EASE }}
                whileTap={{ scale: 0.98 }}
                role="button"
                tabIndex={0}
                onClick={handlePlayObsessed}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handlePlayObsessed();
                  }
                }}
                className={`w-full bg-[#12121B] border rounded-2xl p-3.5 flex items-center gap-3.5 text-left transition-colors group ${
                  isObsessedPlaying
                    ? 'border-[#7C6CF6]/60'
                    : 'border-white/[0.04] hover:border-[#7C6CF6]/45'
                }`}
                aria-label={
                  obsessed
                    ? `Ouvir ${obsessed.title} de ${obsessed.artist}`
                    : 'Importar ou ouvir sua primeira música'
                }
              >
                <CoverArt
                  src={obsessed?.coverUrl ?? ''}
                  alt={obsessed?.title ?? 'Sem faixa favorita'}
                  accentColor={obsessed?.accentColor ?? '#7C6CF6'}
                  sizeClass="w-14 h-14"
                  roundedClass="rounded-xl"
                  isPlaying={isObsessedPlaying}
                  showEqualizer={isObsessedPlaying}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-[#7E7F96]">
                    Você não vive sem
                    {isObsessedPlaying && (
                      <span className="ml-1.5 text-[#7C6CF6] font-medium">· Tocando</span>
                    )}
                  </p>
                  <p className="text-base font-semibold text-white group-hover:text-[#A497FF] transition-colors truncate mt-0.5">
                    {obsessed ? obsessed.title : 'Nenhuma faixa reproduzida'}
                  </p>
                  <p className="text-xs text-[#8E8FA6] truncate">
                    {obsessed
                      ? `${obsessed.artist} · ${obsessed.plays} ${
                          obsessed.plays === 1 ? 'play' : 'plays'
                        }`
                      : tracks.length > 0
                        ? `Sem reproduções em "${period}"`
                        : 'Toque para importar e ouvir sua primeira música'}
                  </p>
                </div>

                {liveObsessed && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.86 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayTrack(liveObsessed, activeStats.topTracks);
                    }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isObsessedPlaying
                        ? 'bg-[#7C6CF6] text-white'
                        : 'bg-[#19182D] text-[#7C6CF6] group-hover:bg-[#7C6CF6] group-hover:text-white'
                    }`}
                    aria-label={
                      isObsessedPlaying ? `Pausar ${liveObsessed.title}` : `Tocar ${liveObsessed.title}`
                    }
                  >
                    {isObsessedPlaying ? (
                      <Pause className="w-4 h-4" fill="currentColor" />
                    ) : (
                      <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                    )}
                  </motion.button>
                )}
              </motion.div>
            );
          })()}
        </section>
      </div>

      {/* RADAR MUSICAL */}
      <div ref={radarRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalRadarChart
          profile={activeStats.radarProfile}
          traits={activeStats.radarTraits}
          insight={activeStats.radarInsight}
        />
      </div>

      {/* COEFICIENTE MUSICAL (3 Concentric Rings) */}
      <div ref={coefRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalCoefficientChart
          score={activeStats.coefficientScore}
          tracksCount={activeStats.uniqueTracksPlayed}
          artistsCount={activeStats.uniqueArtistsPlayed}
          albumsCount={activeStats.uniqueAlbumsPlayed}
          rings={activeStats.coefficientRings}
          insight={activeStats.coefficientInsight}
        />
      </div>

      {/* HORÁRIO DE PICO (24h Polar Clock) */}
      <div ref={peakRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <PeakHourClockChart
          hourlyValues={activeStats.hourlyCounts}
          peakHour={activeStats.peakHour}
          avgPerDay={activeStats.avgTracksPerDay}
          insight={activeStats.peakHourInsight}
          events={
            period === 'Desde o início' || period === 'Hoje' || period === 'Ontem'
              ? events
              : scopedEvents
          }
          externalPeriod={syncedPeakPeriod}
        />
      </div>

      {/* LINHA DO TEMPO */}
      <div className="pt-2 border-t border-white/[0.06]">
        <TimelineBarChart
          timelineByFilter={activeStats.timelineByFilter}
          externalFilter={syncedTimelineFilter}
        />
      </div>

      {/* MÚSICA POR DÉCADA */}
      <div ref={decadeRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <DecadeBarsChart decades={activeStats.decadeBars} insight={activeStats.decadeInsight} />
      </div>

      {/* RANKING (Músicas | Artistas | Álbum) */}
      <div ref={rankingRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={CARD_VIEWPORT}
          transition={{ duration: 0.5, ease: CARD_EASE }}
          className="space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
              RANKING
            </h3>
            <span className="text-[11px] text-[#6F7085]">{period}</span>
          </div>

          <div className="flex items-center gap-2">
            {(['Músicas', 'Artistas', 'Álbum'] as const).map((tab) => {
              const active = rankingTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setRankingTab(tab);
                    setShowAllRanking(false);
                  }}
                  className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                      : 'bg-[#171722] text-[#8E8FA6] hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${rankingTab}-${period}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: CARD_EASE }}
            >
              {renderRankingSection()}
            </motion.div>
          </AnimatePresence>
        </motion.section>
      </div>

      {/* NUVEM DE ETIQUETAS */}
      <div className="pt-2 border-t border-white/[0.06]">
        <TagCloudChart
          tags={activeStats.tagCloud}
          onSelectGenre={(genre) =>
            onNavigate({ type: 'library', initialTab: 'Músicas', genreFilter: genre })
          }
        />
      </div>

      {/* IMPRESSÃO MUSICAL */}
      <div ref={impressionRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalImpressionChart
          axes={activeStats.impressionAxes}
          cards={activeStats.impressionCards}
          leadText={activeStats.impressionLeadText}
          insight={activeStats.impressionInsight}
        />
      </div>

      {/* Interactive Explanation Bottom Sheet for Mood Musical & Era Favorita */}
      <AnimatePresence>
        {explanationModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setExplanationModal(null)}
            className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3"
          >
            <motion.div
              initial={{ opacity: 0, y: 26, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.98 }}
              transition={{ duration: 0.22, ease: CARD_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[410px] max-h-[82vh] overflow-y-auto no-scrollbar bg-[#14141F] border border-white/[0.08] rounded-3xl p-5 space-y-4 shadow-2xl"
            >
              {explanationModal === 'mood' && moodExplanation && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1E1D36] text-[10px] font-medium text-[#A599FF]">
                          <Sparkles className="w-3 h-3" />
                          Mood Musical
                        </span>
                        <span className="text-[11px] text-[#7E7F96]">{period}</span>
                      </div>
                      <h3 className="text-xl font-semibold text-white mt-1.5">
                        {moodExplanation.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExplanationModal(null)}
                      className="w-8 h-8 rounded-full bg-[#1C1C2A] text-[#9A9BB2] hover:text-white flex items-center justify-center shrink-0"
                      aria-label="Fechar explicação do Mood Musical"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed text-[#B4B5C8] bg-[#191927] border border-white/[0.05] rounded-2xl p-3.5">
                    {moodExplanation.reason}
                  </p>

                  {moodExplanation.tracks.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                        Músicas que definiram esse mood
                      </p>
                      <div className="space-y-2">
                        {moodExplanation.tracks.map(({ track: t, badge }) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setExplanationModal(null);
                              onPlayTrack(t, tracks);
                            }}
                            className="w-full flex items-center gap-3 p-2 rounded-2xl bg-[#191927] hover:bg-[#222234] text-left transition-colors"
                          >
                            <CoverArt
                              src={t.coverUrl}
                              alt={t.title}
                              accentColor={t.accentColor}
                              sizeClass="w-10 h-10"
                              roundedClass="rounded-xl"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                              <p className="text-[11px] text-[#7E7F96] truncate">{t.artist}</p>
                            </div>
                            <span className="px-2.5 py-1 rounded-full bg-[#1E1D36] text-[10px] font-mono text-[#A599FF] shrink-0">
                              {badge}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {explanationModal === 'era' && eraExplanation && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#2D1A1C] text-[10px] font-medium text-[#E87564]">
                          <Sparkles className="w-3 h-3" />
                          Era Favorita
                        </span>
                        <span className="text-[11px] text-[#7E7F96]">{period}</span>
                      </div>
                      <h3 className="text-xl font-semibold text-white mt-1.5">
                        {eraExplanation.title}
                        {eraExplanation.sharePct > 0 && (
                          <span className="ml-2 font-mono text-sm text-[#E87564]">
                            {eraExplanation.sharePct}%
                          </span>
                        )}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExplanationModal(null)}
                      className="w-8 h-8 rounded-full bg-[#1C1C2A] text-[#9A9BB2] hover:text-white flex items-center justify-center shrink-0"
                      aria-label="Fechar explicação da Era Favorita"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed text-[#B4B5C8] bg-[#191927] border border-white/[0.05] rounded-2xl p-3.5">
                    {eraExplanation.reason}
                  </p>

                  {eraExplanation.albums.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                        Álbuns dessa era
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {eraExplanation.albums.map((alb) => (
                          <button
                            key={alb.id}
                            type="button"
                            onClick={() => {
                              setExplanationModal(null);
                              onNavigate({ type: 'album-detail', albumId: alb.id });
                            }}
                            className="flex items-center gap-2.5 p-2 rounded-2xl bg-[#191927] hover:bg-[#222234] text-left transition-colors min-w-0"
                          >
                            <CoverArt
                              src={alb.coverUrl}
                              alt={alb.title}
                              sizeClass="w-9 h-9"
                              roundedClass="rounded-lg"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-semibold text-white truncate">
                                {alb.title}
                              </p>
                              <p className="text-[10px] font-mono text-[#E87564]">{alb.year}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {eraExplanation.tracks.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                        Músicas que definiram essa era
                      </p>
                      <div className="space-y-2">
                        {eraExplanation.tracks.map(({ track: t, year, playsInEra }) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setExplanationModal(null);
                              onPlayTrack(t, tracks);
                            }}
                            className="w-full flex items-center gap-3 p-2 rounded-2xl bg-[#191927] hover:bg-[#222234] text-left transition-colors"
                          >
                            <CoverArt
                              src={t.coverUrl}
                              alt={t.title}
                              accentColor={t.accentColor}
                              sizeClass="w-10 h-10"
                              roundedClass="rounded-xl"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                              <p className="text-[11px] text-[#7E7F96] truncate">
                                {t.artist} · {t.album}
                              </p>
                            </div>
                            <div className="text-right font-mono shrink-0 tabular-nums">
                              <p className="text-[11px] text-[#E87564] font-semibold">{year}</p>
                              {playsInEra > 0 && (
                                <p className="text-[10px] text-[#7E7F96]">{playsInEra}x</p>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
