import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, Loader2, Pause, Play, Share2, Upload } from 'lucide-react';
import { shareStatsCard, type ShareCardKind } from '../analytics/shareCardGenerator';
import type { FullListeningStats } from '../analytics/statsEngine';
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
import type {
  AppScreen,
  DiaryEntry,
  ListeningEvent,
  StatsSectionTab,
  Track,
} from '../types/music';

const CARD_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const CARD_VIEWPORT = { once: true, amount: 0.2 } as const;

interface StatsOverviewScreenProps {
  stats: FullListeningStats;
  tracks: Track[];
  events: ListeningEvent[];
  diaryEntries?: DiaryEntry[];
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

export function StatsOverviewScreen({
  stats,
  tracks,
  events,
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
  const [rankingTab, setRankingTab] = useState<'Músicas' | 'Artistas' | 'Álbum'>('Músicas');
  const [showAllRanking, setShowAllRanking] = useState(false);
  const [sharingCard, setSharingCard] = useState<ShareCardKind | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);

  const handleShareCard = async (kind: ShareCardKind) => {
    if (sharingCard) return;
    setSharingCard(kind);
    try {
      const res = await shareStatsCard(kind, stats, rankingTab);
      if (res.shared) {
        setShareToast(
          res.method === 'download'
            ? `Card 9:16 salvo: ${res.filename}`
            : 'Card 9:16 pronto para compartilhar!'
        );
        window.setTimeout(() => setShareToast(null), 3200);
      }
    } catch {
      setShareToast('Não foi possível gerar o card de compartilhamento.');
      window.setTimeout(() => setShareToast(null), 3200);
    } finally {
      setSharingCard(null);
    }
  };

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

  const recordedDays = stats.recordedDays;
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

  const topPlayedTracks = stats.topTracks.filter((t) => t.plays > 0);
  const topPlayedArtists = stats.derivedArtists.filter((a) => a.totalPlays > 0);
  const topPlayedAlbums = stats.derivedAlbums.filter((a) => a.totalPlays > 0);

  const renderRankingSection = () => {
    const limit = showAllRanking ? 10 : 5;

    if (rankingTab === 'Músicas') {
      const list = topPlayedTracks.length > 0 ? topPlayedTracks : stats.topTracks;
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
                Reproduza suas faixas importadas para construir seu ranking real.
              </p>
            </div>
          )}
        </div>
      );
    }

    if (rankingTab === 'Artistas') {
      const list = topPlayedArtists.length > 0 ? topPlayedArtists : stats.derivedArtists;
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
          <p className="text-xs text-[#8E8FA6]">Nenhum artista importado ainda.</p>
        </div>
      );
    }

    // Álbum tab
    const list = topPlayedAlbums.length > 0 ? topPlayedAlbums : stats.derivedAlbums;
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
        {shareToast && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#18172D] border border-[#7C6CF6]/35 text-xs text-[#D7D0FF] flex items-center justify-between gap-2">
            <span>{shareToast}</span>
          </div>
        )}

        <motion.section
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={CARD_VIEWPORT}
          transition={{ duration: 0.45, ease: CARD_EASE }}
          className="space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <StreakDaysDisplay
              days={stats.streakDays}
              trend={stats.streakTrend}
              todayPlays={stats.todayPlaysCount}
              previousPlays={stats.previousDayPlaysCount}
              animatedCount
            />
            <button
              type="button"
              disabled={sharingCard !== null}
              onClick={() => void handleShareCard('streak')}
              className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151522] border border-white/[0.08] text-[11px] font-medium text-[#B8B9D0] hover:text-white hover:border-[#5EE0B5]/45 transition-colors shrink-0 disabled:opacity-60"
              aria-label="Compartilhar card 9:16 do Streak"
            >
              {sharingCard === 'streak' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5EE0B5]" />
              ) : (
                <Share2 className="w-3.5 h-3.5 text-[#5EE0B5]" />
              )}
              <span>Compartilhar</span>
            </button>
          </div>
          <p className="text-sm text-[#8E8FA6]">Dias ouvindo música sem parar</p>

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
          <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
            INFORMAÇÕES RÁPIDAS
          </h2>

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
                <AnimatedNumber value={stats.avgRepeatsPerTrack} decimals={1} duration={0.7} />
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
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">Músicas por dia</p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={stats.avgPlaysPerActiveDay} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">/dia</span>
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
                <AnimatedNumber value={stats.newTracksLast7d} duration={0.7} />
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
                <AnimatedNumber value={stats.newTracksLast30d} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">/mês</span>
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.45, delay: 0.23, ease: CARD_EASE }}
              className="stat-mood-card relative overflow-hidden bg-gradient-to-br from-[#271F54] via-[#17152D] to-[#11111B] border border-[#7C6CF6]/30 rounded-2xl px-3.5 py-3 flex flex-col gap-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="relative text-xs text-[#A9A6CF] truncate">Mood Musical</p>
                <button
                  type="button"
                  disabled={sharingCard !== null}
                  onClick={() => void handleShareCard('mood')}
                  className="w-6 h-6 rounded-full bg-white/[0.08] hover:bg-[#7C6CF6]/40 text-[#D1C7FF] flex items-center justify-center shrink-0 transition-colors disabled:opacity-60"
                  aria-label="Compartilhar card 9:16 do Mood Musical"
                  title="Compartilhar Card 9:16"
                >
                  {sharingCard === 'mood' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Share2 className="w-3 h-3" />
                  )}
                </button>
              </div>
              <p className="relative text-lg font-semibold bg-gradient-to-r from-[#D1C7FF] via-[#7C6CF6] to-[#5EE0FF] bg-clip-text text-transparent animate-gradient-text truncate leading-snug">
                {stats.dominantMood}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.45, delay: 0.28, ease: CARD_EASE }}
              className="stat-era-card relative overflow-hidden bg-gradient-to-br from-[#421F28] via-[#22151E] to-[#11111B] border border-[#E87564]/30 rounded-2xl px-3.5 py-3 flex flex-col gap-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="relative text-xs text-[#CFA5A0] truncate">Era favorita</p>
                <button
                  type="button"
                  disabled={sharingCard !== null}
                  onClick={() => void handleShareCard('era')}
                  className="w-6 h-6 rounded-full bg-white/[0.08] hover:bg-[#E87564]/40 text-[#FFC28A] flex items-center justify-center shrink-0 transition-colors disabled:opacity-60"
                  aria-label="Compartilhar card 9:16 da Era Favorita"
                  title="Compartilhar Card 9:16"
                >
                  {sharingCard === 'era' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Share2 className="w-3 h-3" />
                  )}
                </button>
              </div>
              <p className="relative text-lg font-semibold bg-gradient-to-r from-[#FFC28A] via-[#E87564] to-[#F45D9B] bg-clip-text text-transparent animate-gradient-text truncate leading-snug">
                {stats.favoriteEra}
              </p>
            </motion.div>
          </div>

          {/* Full-width "Você não vive sem" Highlight Card — Click to listen immediately */}
          {(() => {
            const obsessed = stats.obsessedTrack;
            const isObsessedCurrent = Boolean(obsessed && obsessed.id === currentTrackId);
            const isObsessedPlaying = isObsessedCurrent && isPlaying;
            const handlePlayObsessed = () => {
              if (obsessed) {
                if (isObsessedPlaying) {
                  onNavigate({ type: 'player' });
                } else {
                  onPlayTrack(obsessed, stats.topTracks);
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
                        ? 'Toque para ouvir sua biblioteca'
                        : 'Toque para importar e ouvir sua primeira música'}
                  </p>
                </div>

                {obsessed && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.86 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayTrack(obsessed, stats.topTracks);
                    }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isObsessedPlaying
                        ? 'bg-[#7C6CF6] text-white'
                        : 'bg-[#19182D] text-[#7C6CF6] group-hover:bg-[#7C6CF6] group-hover:text-white'
                    }`}
                    aria-label={
                      isObsessedPlaying ? `Pausar ${obsessed.title}` : `Tocar ${obsessed.title}`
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
          profile={stats.radarProfile}
          traits={stats.radarTraits}
          insight={stats.radarInsight}
        />
      </div>

      {/* COEFICIENTE MUSICAL (3 Concentric Rings) */}
      <div ref={coefRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalCoefficientChart
          score={stats.coefficientScore}
          tracksCount={stats.uniqueTracksPlayed}
          artistsCount={stats.uniqueArtistsPlayed}
          albumsCount={stats.uniqueAlbumsPlayed}
          rings={stats.coefficientRings}
          insight={stats.coefficientInsight}
        />
      </div>

      {/* HORÁRIO DE PICO (24h Polar Clock) */}
      <div ref={peakRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <PeakHourClockChart
          hourlyValues={stats.hourlyCounts}
          peakHour={stats.peakHour}
          avgPerDay={stats.avgTracksPerDay}
          insight={stats.peakHourInsight}
          events={events}
        />
      </div>

      {/* LINHA DO TEMPO */}
      <div className="pt-2 border-t border-white/[0.06]">
        <TimelineBarChart timelineByFilter={stats.timelineByFilter} />
      </div>

      {/* MÚSICA POR DÉCADA */}
      <div ref={decadeRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <DecadeBarsChart decades={stats.decadeBars} insight={stats.decadeInsight} />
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
            <button
              type="button"
              disabled={sharingCard !== null}
              onClick={() => void handleShareCard('ranking')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151522] border border-white/[0.08] text-[11px] font-medium text-[#B8B9D0] hover:text-white hover:border-[#7C6CF6]/50 transition-colors shrink-0 disabled:opacity-60"
              aria-label={`Compartilhar card 9:16 de Top ${rankingTab}`}
            >
              {sharingCard === 'ranking' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7C6CF6]" />
              ) : (
                <Share2 className="w-3.5 h-3.5 text-[#7C6CF6]" />
              )}
              <span>Compartilhar Card</span>
            </button>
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
              key={rankingTab}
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
          tags={stats.tagCloud}
          onSelectGenre={(genre) =>
            onNavigate({ type: 'library', initialTab: 'Músicas', genreFilter: genre })
          }
        />
      </div>

      {/* IMPRESSÃO MUSICAL */}
      <div ref={impressionRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalImpressionChart
          axes={stats.impressionAxes}
          cards={stats.impressionCards}
          leadText={stats.impressionLeadText}
          insight={stats.impressionInsight}
        />
      </div>
    </div>
  );
}
