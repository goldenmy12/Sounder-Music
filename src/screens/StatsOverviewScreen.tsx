import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, ChevronLeft, Pause, Play, Upload } from 'lucide-react';
import { computeFullStats, type FullListeningStats } from '../analytics/statsEngine';
import { toLocalDateKey } from '../data/musicData';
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
import { useI18n } from '../i18n/translations';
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
  initialDateKey?: string;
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
  diaryEntries = [],
  currentTrackId,
  isPlaying,
  initialTab = 'Início',
  initialDateKey,
  navRequestId = 0,
  onBack,
  onNavigate,
  onPlayTrack,
  onTriggerImport,
}: StatsOverviewScreenProps) {
  const { tr, lang } = useI18n();
  const [activeTab, setActiveTab] = useState<StatsSectionTab>(initialTab);
  const [rankingTab, setRankingTab] = useState<'Músicas' | 'Artistas' | 'Álbum'>('Músicas');
  const [showAllRanking, setShowAllRanking] = useState(false);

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
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const [statsScope, setStatsScope] = useState<'day' | 'all'>('day');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(initialDateKey || todayKey);
  const activeDateKey = selectedDateKey || todayKey;

  useEffect(() => {
    if (initialDateKey) {
      setStatsScope('day');
      setSelectedDateKey(initialDateKey);
    }
  }, [initialDateKey, navRequestId]);

  const { scopedStats, scopedEvents } = useMemo(() => {
    if (statsScope === 'all') {
      return { scopedStats: stats, scopedEvents: events };
    }
    const dayEvents = events.filter((ev) => {
      const ts = new Date(ev.playedAtIso);
      return !Number.isNaN(ts.getTime()) && toLocalDateKey(ts) === activeDateKey;
    });
    const dayCountByTrack = new Map<string, number>();
    for (const ev of dayEvents) {
      dayCountByTrack.set(ev.trackId, (dayCountByTrack.get(ev.trackId) ?? 0) + 1);
    }
    const dayTracks = tracks.map((t) => ({
      ...t,
      plays: dayCountByTrack.get(t.id) ?? 0,
    }));
    const computed = computeFullStats(dayTracks, dayEvents, diaryEntries, lang);
    return { scopedStats: computed, scopedEvents: dayEvents };
  }, [statsScope, stats, events, activeDateKey, tracks, diaryEntries, lang]);

  const topPlayedTracks = scopedStats.topTracks.filter((t) => t.plays > 0);
  const topPlayedArtists = scopedStats.derivedArtists.filter((a) => a.totalPlays > 0);
  const topPlayedAlbums = scopedStats.derivedAlbums.filter((a) => a.totalPlays > 0);

  const renderRankingSection = () => {
    const limit = showAllRanking ? 10 : 5;

    if (rankingTab === 'Músicas') {
      const list = topPlayedTracks.length > 0 ? topPlayedTracks : scopedStats.topTracks;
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
      const list = topPlayedArtists.length > 0 ? topPlayedArtists : scopedStats.derivedArtists;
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
    const list = topPlayedAlbums.length > 0 ? topPlayedAlbums : scopedStats.derivedAlbums;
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
    <div
      className="px-4 pt-5 pb-40 space-y-7"
      style={{
        background:
          'radial-gradient(ellipse 95% 42% at 50% 0%, rgba(124,108,246,0.18) 0%, rgba(94,224,181,0.06) 40%, transparent 72%)',
      }}
    >
      {/* Top Header matching image_2ef002d2.png */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label={tr('Voltar', 'Back')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h1 className="text-2xl font-medium tracking-tight text-white">
            {tr('Seu Stats', 'Your Stats')}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'compatibility' })}
          className="px-3.5 py-1.5 rounded-full bg-[#151522] border border-white/[0.06] text-[11px] font-medium text-[#9A9BB2] hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {tr('Compatibilidade', 'Compatibility')}
        </button>
      </header>

      {/* Top Shortcut Pills: Jump directly to any statistic section */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {STATS_SECTION_TABS.map((tab) => {
          const active = activeTab === tab;
          const tabLabels: Record<StatsSectionTab, string> = {
            Início: tr('Início', 'Overview'),
            Radar: 'Radar',
            Coeficiente: tr('Coeficiente', 'Coefficient'),
            'Horário de Pico': tr('Horário de Pico', 'Peak Hour'),
            Década: tr('Década', 'Decade'),
            Ranking: 'Ranking',
            Impressão: tr('Impressão', 'Impression'),
          };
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
              {tabLabels[tab]}
            </button>
          );
        })}
      </div>

      {/* Empty Library Callout if user hasn't imported audio yet */}
      {tracks.length === 0 && (
        <div className="bg-[#13131F] border border-[#7C6CF6]/40 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">
              {tr('Suas estatísticas reais começam aqui', 'Your real stats start here')}
            </p>
            <p className="text-xs text-[#8E8FA6] mt-0.5 leading-relaxed">
              {tr(
                'Importe seus arquivos MP3, FLAC ou WAV e dê play para preencher todos os gráficos ao vivo.',
                'Import your MP3, FLAC, or WAV files and press play to populate every chart live.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onTriggerImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{tr('Importar', 'Import')}</span>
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
            days={stats.streakDays}
            trend={stats.streakTrend}
            todayPlays={stats.todayPlaysCount}
            previousPlays={stats.previousDayPlaysCount}
            animatedCount
          />
          <p className="text-sm text-[#8E8FA6]">
            {tr('Dias ouvindo música sem parar', 'Days listening to music nonstop')}
          </p>

          {recordedDays.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
              {recordedDays.map((item) => {
                const selected = statsScope === 'day' && activeDateKey === item.dateKey;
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
                    onClick={() => {
                      setStatsScope('day');
                      setSelectedDateKey(item.dateKey);
                    }}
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

          {/* Filtro de Data (Hoje por padrão + calendário + Desde o início) */}
          <div className="flex items-center gap-2 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => {
                setStatsScope('day');
                setSelectedDateKey(todayKey);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                statsScope === 'day' && activeDateKey === todayKey
                  ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                  : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {tr('Hoje', 'Today')}
            </button>

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151520] border border-white/[0.07] text-xs text-[#C7C8DA] cursor-pointer hover:border-[#7C6CF6]/50 transition-colors">
              <Calendar className="w-3.5 h-3.5 text-[#9C8FFF] shrink-0" />
              <input
                type="date"
                value={activeDateKey}
                max={todayKey}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) {
                    setSelectedDateKey(val);
                    setStatsScope('day');
                  }
                }}
                aria-label={tr('Filtrar por data', 'Filter by date')}
                className="bg-transparent text-xs text-white focus:outline-none [color-scheme:dark]"
              />
            </label>

            <button
              type="button"
              onClick={() => setStatsScope('all')}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                statsScope === 'all'
                  ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                  : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {tr('Desde o início', 'All time')}
            </button>
          </div>
        </motion.section>

        {/* INFORMAÇÕES RÁPIDAS (compact label-to-value spacing with fluid reveal) */}
        <section className="space-y-2.5">
          <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
            {tr('INFORMAÇÕES RÁPIDAS', 'QUICK INSIGHTS')}
          </h2>

          <div className="grid grid-cols-2 gap-2.5">
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.42, delay: 0.03, ease: CARD_EASE }}
              className="h-full justify-between bg-[#12121B] border border-white/[0.04] rounded-2xl px-3.5 py-3 flex flex-col gap-1"
            >
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">
                {tr('Repetição por música', 'Repeats per song')}
              </p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={scopedStats.avgRepeatsPerTrack} decimals={1} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  {tr('/Vezes', '/Times')}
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
                {tr('Músicas por dia', 'Songs per day')}
              </p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={scopedStats.avgPlaysPerActiveDay} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  {tr('/dia', '/day')}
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
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">
                {tr('Descobertas na semana', 'Weekly discoveries')}
              </p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={scopedStats.newTracksLast7d} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  {tr('/Faixas', '/Tracks')}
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
              <p className="text-[11.5px] text-[#7E7F96] leading-snug truncate">
                {tr('Músicas novas no mês', 'New songs this month')}
              </p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums leading-tight">
                <AnimatedNumber value={scopedStats.newTracksLast30d} duration={0.7} />
                <span className="text-xs font-sans font-normal text-[#6F7085] ml-0.5">
                  {tr('/mês', '/mo')}
                </span>
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.45, delay: 0.23, ease: CARD_EASE }}
              className="stat-mood-card relative overflow-hidden bg-gradient-to-br from-[#271F54] via-[#17152D] to-[#11111B] border border-[#7C6CF6]/30 rounded-2xl px-3.5 py-3 flex flex-col gap-0.5"
            >
              <p className="relative text-xs text-[#A9A6CF] truncate">
                {tr('Mood Musical', 'Musical Mood')}
              </p>
              <p className="relative text-lg font-semibold bg-gradient-to-r from-[#D1C7FF] via-[#7C6CF6] to-[#5EE0FF] bg-clip-text text-transparent animate-gradient-text truncate leading-snug">
                {scopedStats.dominantMood}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={CARD_VIEWPORT}
              transition={{ duration: 0.45, delay: 0.28, ease: CARD_EASE }}
              className="stat-era-card relative overflow-hidden bg-gradient-to-br from-[#421F28] via-[#22151E] to-[#11111B] border border-[#E87564]/30 rounded-2xl px-3.5 py-3 flex flex-col gap-0.5"
            >
              <p className="relative text-xs text-[#CFA5A0] truncate">
                {tr('Era favorita', 'Favorite Era')}
              </p>
              <p className="relative text-lg font-semibold bg-gradient-to-r from-[#FFC28A] via-[#E87564] to-[#F45D9B] bg-clip-text text-transparent animate-gradient-text truncate leading-snug">
                {scopedStats.favoriteEra}
              </p>
            </motion.div>
          </div>

          {/* Full-width "Você não vive sem" Highlight Card — Click to listen immediately */}
          {(() => {
            const obsessed = scopedStats.obsessedTrack;
            const isObsessedCurrent = Boolean(obsessed && obsessed.id === currentTrackId);
            const isObsessedPlaying = isObsessedCurrent && isPlaying;
            const handlePlayObsessed = () => {
              if (obsessed) {
                if (isObsessedPlaying) {
                  onNavigate({ type: 'player' });
                } else {
                  onPlayTrack(obsessed, scopedStats.topTracks);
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
                    {tr('Você não vive sem', "Can't live without")}
                    {isObsessedPlaying && (
                      <span className="ml-1.5 text-[#7C6CF6] font-medium">
                        · {tr('Tocando', 'Playing')}
                      </span>
                    )}
                  </p>
                  <p className="text-base font-semibold text-white group-hover:text-[#A497FF] transition-colors truncate mt-0.5">
                    {obsessed ? obsessed.title : tr('Nenhuma faixa reproduzida', 'No tracks played yet')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] truncate">
                    {obsessed
                      ? `${obsessed.artist} · ${obsessed.plays} ${
                          obsessed.plays === 1 ? 'play' : 'plays'
                        }`
                      : tracks.length > 0
                        ? tr('Toque para ouvir sua biblioteca', 'Tap to play your library')
                        : tr(
                            'Toque para importar e ouvir sua primeira música',
                            'Tap to import and play your first song'
                          )}
                  </p>
                </div>

                {obsessed && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.86 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayTrack(obsessed, scopedStats.topTracks);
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
          profile={scopedStats.radarProfile}
          traits={scopedStats.radarTraits}
          insight={scopedStats.radarInsight}
        />
      </div>

      {/* COEFICIENTE MUSICAL (3 Concentric Rings) */}
      <div ref={coefRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalCoefficientChart
          score={scopedStats.coefficientScore}
          tracksCount={scopedStats.uniqueTracksPlayed}
          artistsCount={scopedStats.uniqueArtistsPlayed}
          albumsCount={scopedStats.uniqueAlbumsPlayed}
          rings={scopedStats.coefficientRings}
          insight={scopedStats.coefficientInsight}
        />
      </div>

      {/* HORÁRIO DE PICO (24h Polar Clock) */}
      <div ref={peakRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <PeakHourClockChart
          hourlyValues={scopedStats.hourlyCounts}
          peakHour={scopedStats.peakHour}
          avgPerDay={scopedStats.avgTracksPerDay}
          insight={scopedStats.peakHourInsight}
          events={scopedEvents}
        />
      </div>

      {/* LINHA DO TEMPO */}
      <div className="pt-2 border-t border-white/[0.06]">
        <TimelineBarChart timelineByFilter={scopedStats.timelineByFilter} />
      </div>

      {/* MÚSICA POR DÉCADA */}
      <div ref={decadeRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <DecadeBarsChart decades={scopedStats.decadeBars} insight={scopedStats.decadeInsight} />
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
          <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
            RANKING
          </h3>

          <div className="flex items-center gap-2">
            {(['Músicas', 'Artistas', 'Álbum'] as const).map((tab) => {
              const active = rankingTab === tab;
              const label =
                tab === 'Músicas'
                  ? tr('Músicas', 'Songs')
                  : tab === 'Artistas'
                    ? tr('Artistas', 'Artists')
                    : tr('Álbum', 'Albums');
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
                  {label}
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
          tags={scopedStats.tagCloud}
          onSelectGenre={(genre) =>
            onNavigate({ type: 'library', initialTab: 'Músicas', genreFilter: genre })
          }
        />
      </div>

      {/* IMPRESSÃO MUSICAL */}
      <div ref={impressionRef} className="scroll-mt-5 pt-2 border-t border-white/[0.06]">
        <MusicalImpressionChart
          axes={scopedStats.impressionAxes}
          cards={scopedStats.impressionCards}
          leadText={scopedStats.impressionLeadText}
          insight={scopedStats.impressionInsight}
        />
      </div>
    </div>
  );
}
