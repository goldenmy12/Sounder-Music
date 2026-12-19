import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  Crown,
  ListMusic,
  Lock,
  Pause,
  Play,
  Repeat2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { computeFullStats, type FullListeningStats } from '../analytics/statsEngine';
import { toLocalDateKey } from '../data/musicData';
import { CoverArt } from '../components/CoverArt';
import { TrackQualityPill } from '../components/AudioQualityBadge';
import { MarqueeText } from '../components/MarqueeText';
import { usePauseWhenOffscreen } from '../utils/visibility';
import { UnlimitedBadge } from '../components/UnlimitedPaywallModal';
import {
  AnimatedNumber,
  DecadeBarsChart,
  MusicalCoefficientChart,
  MusicalImpressionChart,
  MusicalRadarChart,
  PeakHourClockChart,
  TagCloudChart,
  TimelineBarChart,
} from '../components/SounderCharts';
import { StreakDaysDisplay } from '../components/StreakDaysDisplay';
import { ListeningCalendarCard } from '../components/stats/InsightSections';
import { setPendingPlayerMorphOrigin } from '../components/PlayerMorphLayer';
import {
  InsightCard,
  REVEAL_SPRING,
  Reveal,
  SEGMENT_SPRING,
  SegmentedPills,
  ShareBar,
  SectionTitle,
} from '../components/ui/SounderUi';
import { useI18n } from '../i18n/translations';
import type {
  AppScreen,
  DiaryEntry,
  ListeningEvent,
  StatsSectionTab,
  Track,
} from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { EASE_IOS } from '../utils/motion';

const CARD_EASE: [number, number, number, number] = [...EASE_IOS];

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
  isUnlimited?: boolean;
  hasFullAccess?: boolean;
  onOpenPaywall?: () => void;
}

const STATS_SECTION_TABS: StatsSectionTab[] = [
  'Início',
  'Calendário',
  'Radar',
  'Coeficiente',
  'Horário de Pico',
  'Década',
  'Ranking',
  'Impressão',
];

/** Rows shown before "Show more" (leader card + 4 rows) */
const RANK_COLLAPSED = 5;
const RANK_EXPANDED = 10;

/** While a tapped pill smooth-scrolls to its section, the scroll-spy must not fight it. */
const SPY_LOCK_MS = 900;

interface RankRowData {
  id: string;
  title: string;
  value: number;
  onClick: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  uppercase?: boolean;
  active?: boolean;
}

export function StatsOverviewScreen({
  stats,
  tracks,
  events,
  diaryEntries = [],
  currentTrackId,
  isPlaying,
  initialTab = 'Início',
  initialDateKey: _initialDateKey,
  navRequestId = 0,
  onBack,
  onNavigate,
  onPlayTrack,
  onTriggerImport,
  isUnlimited = false,
  hasFullAccess = true,
  onOpenPaywall,
}: StatsOverviewScreenProps) {
  const { tr, lang } = useI18n();
  // The scroll-spy changes the active pill many times while scrolling. Keeping it in a tiny
  // store read only by the pill bar means a scroll never re-renders the whole Stats screen
  // (heatmap, radar, rankings): that re-render cost 100ms+ per section change on slow phones.
  const [activeTabStore] = useState(() => createActiveTabStore(initialTab));
  const setActiveTab = activeTabStore.set;
  const [rankingTab, setRankingTab] = useState<'Músicas' | 'Artistas' | 'Álbum'>('Músicas');
  const [showAllRanking, setShowAllRanking] = useState(false);

  const inicioRef = useRef<HTMLDivElement | null>(null);
  const calendarRef = useRef<HTMLDivElement | null>(null);
  const radarRef = useRef<HTMLDivElement | null>(null);
  const coefRef = useRef<HTMLDivElement | null>(null);
  const peakRef = useRef<HTMLDivElement | null>(null);
  const decadeRef = useRef<HTMLDivElement | null>(null);
  const rankingRef = useRef<HTMLDivElement | null>(null);
  const impressionRef = useRef<HTMLDivElement | null>(null);
  const obsessedCoverRef = useRef<HTMLDivElement | null>(null);
  const leaderCoverRef = useRef<HTMLDivElement | null>(null);
  const spyLockUntilRef = useRef(0);
  // Looping sheen + gradient text on these cards pause while scrolled off screen
  const moodCardRef = useRef<HTMLDivElement | null>(null);
  const eraCardRef = useRef<HTMLDivElement | null>(null);
  usePauseWhenOffscreen(moodCardRef);
  usePauseWhenOffscreen(eraCardRef);

  const sectionRefs = useMemo(
    () =>
      ({
        Início: inicioRef,
        Calendário: calendarRef,
        Radar: radarRef,
        Coeficiente: coefRef,
        'Horário de Pico': peakRef,
        Década: decadeRef,
        Ranking: rankingRef,
        Impressão: impressionRef,
      }) as Record<StatsSectionTab, React.RefObject<HTMLDivElement | null>>,
    []
  );

  const scrollToSection = (tab: StatsSectionTab) => {
    setActiveTab(tab);
    spyLockUntilRef.current = performance.now() + SPY_LOCK_MS;
    sectionRefs[tab]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    if (initialTab && initialTab !== 'Início') {
      const timer = window.setTimeout(() => {
        scrollToSection(initialTab);
      }, 120);
      return () => window.clearTimeout(timer);
    }
    // scrollToSection only reads refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab, navRequestId]);

  // Scroll-spy: the section crossing the upper third of the screen lights up its pill
  useEffect(() => {
    if (!hasFullAccess || typeof IntersectionObserver === 'undefined') return;
    const entries = Object.entries(sectionRefs) as Array<
      [StatsSectionTab, React.RefObject<HTMLDivElement | null>]
    >;
    const byEl = new Map<Element, StatsSectionTab>();
    const observer = new IntersectionObserver(
      (records) => {
        if (performance.now() < spyLockUntilRef.current) return;
        const hit = records
          .filter((r) => r.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        const tab = hit ? byEl.get(hit.target) : undefined;
        if (tab) setActiveTab((prev) => (prev === tab ? prev : tab));
      },
      { rootMargin: '-28% 0px -62% 0px', threshold: 0 }
    );
    for (const [tab, ref] of entries) {
      if (ref.current) {
        byEl.set(ref.current, tab);
        observer.observe(ref.current);
      }
    }
    return () => observer.disconnect();
  }, [hasFullAccess, sectionRefs]);

  type SectionFilterValue =
    | { mode: 'today' }
    | { mode: 'yesterday' }
    | { mode: 'all' }
    | { mode: 'date'; dateKey: string };

  type FilterableSection = 'coef' | 'peak';

  const [sectionFilters, setSectionFilters] = useState<
    Record<FilterableSection, SectionFilterValue>
  >({
    coef: { mode: 'today' },
    peak: { mode: 'today' },
  });

  const setFilterFor = (sec: FilterableSection, val: SectionFilterValue) => {
    setSectionFilters((prev) => ({ ...prev, [sec]: val }));
  };

  const todayKey = toLocalDateKey(new Date());
  const yesterdayKey = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return toLocalDateKey(d);
  }, []);

  const computeForFilter = useMemo(() => {
    const cache = new Map<string, { sectionStats: FullListeningStats; sectionEvents: ListeningEvent[] }>();
    return (filter: SectionFilterValue) => {
      const key = filter.mode === 'date' ? `date:${filter.dateKey}` : filter.mode;
      const hit = cache.get(key);
      if (hit) return hit;

      if (filter.mode === 'all') {
        const res = { sectionStats: stats, sectionEvents: events };
        cache.set(key, res);
        return res;
      }

      const targetKey =
        filter.mode === 'today'
          ? todayKey
          : filter.mode === 'yesterday'
            ? yesterdayKey
            : filter.dateKey;

      const filteredEvents = events.filter((ev) => {
        const dt = new Date(ev.playedAtIso);
        return !Number.isNaN(dt.getTime()) && toLocalDateKey(dt) === targetKey;
      });

      const countByTrack = new Map<string, number>();
      for (const ev of filteredEvents) {
        countByTrack.set(ev.trackId, (countByTrack.get(ev.trackId) ?? 0) + 1);
      }
      const filteredTracks = tracks.map((t) => ({
        ...t,
        plays: countByTrack.get(t.id) ?? 0,
      }));
      const computed = computeFullStats(filteredTracks, filteredEvents, diaryEntries, lang);
      const res = { sectionStats: computed, sectionEvents: filteredEvents };
      cache.set(key, res);
      return res;
    };
  }, [stats, events, tracks, diaryEntries, lang, todayKey, yesterdayKey]);

  const coefData = computeForFilter(sectionFilters.coef);

  const renderSectionFilter = (sec: FilterableSection) => {
    const current = sectionFilters[sec];
    const dateActive = current.mode === 'date';
    return (
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        <SegmentedPills
          id={`stats-filter-${sec}`}
          size="sm"
          className="flex-nowrap"
          value={dateActive ? null : current.mode}
          onChange={(mode) => setFilterFor(sec, { mode })}
          options={[
            { value: 'today', label: tr('Hoje', 'Today') },
            { value: 'yesterday', label: tr('Ontem', 'Yesterday') },
            { value: 'all', label: tr('Desde o início', 'All time') },
          ]}
        />

        <label
          className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer isolate ${
            dateActive ? 'ui-seg-on' : 'ui-seg-off'
          }`}
        >
          <AnimatePresence initial={false}>
            {dateActive && (
              <motion.span
                key="date-on"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={SEGMENT_SPRING}
                className="ui-seg-indicator absolute inset-0 rounded-full -z-10"
              />
            )}
          </AnimatePresence>
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span>
            {dateActive
              ? current.dateKey.slice(5).split('-').reverse().join('/')
              : tr('Datas', 'Dates')}
          </span>
          <input
            type="date"
            value={dateActive ? current.dateKey : ''}
            max={todayKey}
            onChange={(e) => {
              if (e.target.value) {
                setFilterFor(sec, { mode: 'date', dateKey: e.target.value });
              }
            }}
            aria-label={tr('Selecionar data', 'Select date')}
            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          />
        </label>
      </div>
    );
  };

  const playsLabel = (n: number) =>
    `${n} ${n === 1 ? tr('reprodução', 'play') : tr('reproduções', 'plays')}`;

  /** Opens the player with the cover morphing out of `el` (falls back to the mini-player). */
  const openPlayerFrom = (el: HTMLElement | null) => {
    setPendingPlayerMorphOrigin(el);
    onNavigate({ type: 'player' });
  };

  const topPlayedTracks = stats.topTracks.filter((t) => t.plays > 0);
  const topPlayedArtists = stats.derivedArtists.filter((a) => a.totalPlays > 0);
  const topPlayedAlbums = stats.derivedAlbums.filter((a) => a.totalPlays > 0);

  /** Big #1 card: full-bleed artwork, glass rank badge, title over a soft gradient. */
  const renderLeader = ({
    coverSrc,
    coverAlt,
    accentColor,
    playing,
    title,
    subtitle,
    plays,
    uppercase,
    onClick,
  }: {
    coverSrc: string;
    coverAlt: string;
    accentColor?: string;
    playing: boolean;
    title: string;
    subtitle: string;
    plays: number;
    uppercase?: boolean;
    onClick: () => void;
  }) => (
    <motion.button
      type="button"
      onClick={onClick}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={REVEAL_SPRING}
      whileTap={{ scale: 0.98 }}
      className="relative w-full aspect-[5/4] land:aspect-[3/1] rounded-[26px] overflow-hidden text-left block"
    >
      <div ref={leaderCoverRef} className="absolute inset-0">
        <CoverArt
          src={coverSrc}
          alt={coverAlt}
          accentColor={accentColor}
          sizeClass="w-full h-full"
          roundedClass="rounded-none"
          isPlaying={playing}
          showEqualizer={playing}
        />
      </div>
      <div className="theme-keep-dark absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent p-4 flex flex-col justify-between min-w-0">
        <span className="self-start inline-flex items-center gap-1.5 rounded-full bg-black/35 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white">
          <Crown className="w-3 h-3" />
          #1
        </span>
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-zinc-300 tabular-nums">{playsLabel(plays)}</p>
          <MarqueeText
            as="p"
            text={title}
            className={`text-2xl font-semibold text-white tracking-tight mt-0.5 ${uppercase ? 'uppercase' : ''}`}
          />
          <MarqueeText as="p" text={subtitle} className="text-xs text-zinc-300" />
        </div>
      </div>
    </motion.button>
  );

  /** Rank rows #2..#n with a share bar relative to the leader; extra rows expand in place. */
  const renderRows = (rows: RankRowData[], leaderPlays: number) => (
    <div>
      <AnimatePresence initial={false}>
        {rows.map((row, idx) => {
          const extra = idx >= RANK_COLLAPSED - 1;
          return (
            <motion.div
              key={row.id}
              initial={extra ? { opacity: 0, height: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              transition={{
                ...REVEAL_SPRING,
                delay: (extra ? idx - (RANK_COLLAPSED - 1) : idx) * 0.04,
              }}
              className="overflow-hidden"
            >
              <button
                type="button"
                onClick={row.onClick}
                className="ui-row w-full flex items-center gap-3 py-2.5 px-1 rounded-xl text-left group min-w-0"
              >
                <span className="font-mono text-xs ui-muted w-6 shrink-0 tabular-nums">#{idx + 2}</span>
                {row.leading}
                <span className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <MarqueeText
                    as="span"
                    text={row.title}
                    className={`text-sm font-medium min-w-0 ${row.uppercase ? 'uppercase' : ''} ${
                      row.active ? 'text-white font-semibold' : 'text-zinc-200 group-hover:text-white'
                    }`}
                  />
                  <ShareBar ratio={leaderPlays > 0 ? row.value / leaderPlays : 0} delay={0.08 + idx * 0.04} />
                </span>
                {row.trailing}
                <span className="font-mono text-sm text-white tabular-nums shrink-0 w-7 text-right">
                  {row.value}
                </span>
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );

  const renderShowMore = (total: number) =>
    total > RANK_COLLAPSED && (
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={() => {
          triggerHaptic('light');
          setShowAllRanking((v) => !v);
        }}
        className="ui-seg-off w-full py-2.5 rounded-full text-xs inline-flex items-center justify-center gap-1.5"
      >
        {showAllRanking ? tr('Ver menos', 'Show less') : tr('Ver mais', 'Show more')}
        <motion.span animate={{ rotate: showAllRanking ? 180 : 0 }} transition={SEGMENT_SPRING} className="inline-flex">
          <ChevronDown className="w-3.5 h-3.5" />
        </motion.span>
      </motion.button>
    );

  const renderEmpty = (text: string) => (
    <div className="ui-card rounded-[22px] p-6 text-center">
      <p className="text-xs ui-muted">{text}</p>
    </div>
  );

  const renderRankingSection = () => {
    const limit = showAllRanking ? RANK_EXPANDED : RANK_COLLAPSED;

    if (rankingTab === 'Músicas') {
      const list = topPlayedTracks.length > 0 ? topPlayedTracks : stats.topTracks;
      const leader = list[0];
      if (!leader) {
        return renderEmpty(
          tr(
            'Reproduza suas faixas importadas para construir seu ranking real.',
            'Play your imported songs to build your real ranking.'
          )
        );
      }
      const leaderPlaying = isPlaying && currentTrackId === leader.id;
      return (
        <div className="space-y-3">
          {renderLeader({
            coverSrc: leader.coverUrl,
            coverAlt: leader.title,
            accentColor: leader.accentColor,
            playing: leaderPlaying,
            title: leader.title,
            subtitle: `${leader.album} - ${leader.artist}`,
            plays: leader.plays,
            uppercase: true,
            // Already playing: open the player, morphing out of this artwork
            onClick: () => (leaderPlaying ? openPlayerFrom(leaderCoverRef.current) : onPlayTrack(leader)),
          })}
          {renderRows(
            list.slice(1, limit).map((t) => {
              const rowPlaying = isPlaying && currentTrackId === t.id;
              return {
                id: t.id,
                title: t.title,
                value: t.plays,
                uppercase: true,
                active: rowPlaying,
                onClick: () => onPlayTrack(t),
                leading: (
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                      rowPlaying ? 'mono-cta' : 'ui-icon-chip'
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
                ),
                trailing: <TrackQualityPill track={t} />,
              };
            }),
            leader.plays
          )}
          {renderShowMore(list.length)}
        </div>
      );
    }

    if (rankingTab === 'Artistas') {
      const list = topPlayedArtists.length > 0 ? topPlayedArtists : stats.derivedArtists;
      const leader = list[0];
      if (!leader) return renderEmpty(tr('Nenhum artista importado ainda.', 'No artists imported yet.'));
      const leaderPlaying =
        isPlaying && Boolean(currentTrackId) && leader.trackIds.includes(currentTrackId!);
      return (
        <div className="space-y-3">
          {renderLeader({
            coverSrc: leader.avatarUrl,
            coverAlt: leader.name,
            playing: leaderPlaying,
            title: leader.name,
            subtitle: `${leader.primaryGenre} · ${leader.trackIds.length} ${
              leader.trackIds.length === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')
            }`,
            plays: leader.totalPlays,
            onClick: () => onNavigate({ type: 'artist-detail', artistId: leader.id }),
          })}
          {renderRows(
            list.slice(1, limit).map((art) => ({
              id: art.id,
              title: art.name,
              value: art.totalPlays,
              onClick: () => onNavigate({ type: 'artist-detail', artistId: art.id }),
            })),
            leader.totalPlays
          )}
          {renderShowMore(list.length)}
        </div>
      );
    }

    const list = topPlayedAlbums.length > 0 ? topPlayedAlbums : stats.derivedAlbums;
    const leader = list[0];
    if (!leader) return renderEmpty(tr('Nenhum álbum importado ainda.', 'No albums imported yet.'));
    const leaderPlaying =
      isPlaying && Boolean(currentTrackId) && leader.trackIds.includes(currentTrackId!);
    return (
      <div className="space-y-3">
        {renderLeader({
          coverSrc: leader.coverUrl,
          coverAlt: leader.title,
          playing: leaderPlaying,
          title: leader.title,
          subtitle: `${leader.artist}${leader.year >= 1900 ? ` · ${leader.year}` : ''}`,
          plays: leader.totalPlays,
          uppercase: true,
          onClick: () => onNavigate({ type: 'album-detail', albumId: leader.id }),
        })}
        {renderRows(
          list.slice(1, limit).map((alb) => ({
            id: alb.id,
            title: alb.title,
            value: alb.totalPlays,
            onClick: () => onNavigate({ type: 'album-detail', albumId: alb.id }),
          })),
          leader.totalPlays
        )}
        {renderShowMore(list.length)}
      </div>
    );
  };

  const listenedHours = stats.totalListenedMinutes / 60;
  const showHours = listenedHours >= 2;

  const tabLabels: Record<StatsSectionTab, string> = {
    Início: tr('Início', 'Overview'),
    Calendário: tr('Calendário', 'Calendar'),
    Radar: 'Radar',
    Coeficiente: tr('Coeficiente', 'Coefficient'),
    'Horário de Pico': tr('Horário de Pico', 'Peak Hour'),
    Década: tr('Década', 'Decade'),
    Ranking: 'Ranking',
    Impressão: tr('Impressão', 'Impression'),
  };

  return (
    <div className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-6">
      {/* Header */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={REVEAL_SPRING}
        className="flex items-center gap-3"
      >
        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          transition={SEGMENT_SPRING}
          onClick={onBack}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0"
          aria-label={tr('Voltar', 'Back')}
        >
          <ChevronLeft className="w-4 h-4" />
        </motion.button>
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-white truncate">
              {tr('Seu Stats', 'Your Stats')}
            </h1>
            {isUnlimited && <UnlimitedBadge compact />}
          </div>
          {hasFullAccess && stats.totalPlays > 0 && (
            <p className="text-xs ui-muted tabular-nums">
              {playsLabel(stats.totalPlays)} ·{' '}
              {showHours
                ? tr(`${listenedHours.toFixed(1)} h ouvidas`, `${listenedHours.toFixed(1)} h listened`)
                : tr(`${stats.totalListenedMinutes} min ouvidos`, `${stats.totalListenedMinutes} min listened`)}
            </p>
          )}
        </div>
      </motion.header>

      {!hasFullAccess ? (
        <Reveal className="liquid-glass-modal rounded-3xl p-6 space-y-4">
          <div className="liquid-glass-surface cover-accent-icon w-11 h-11 rounded-2xl flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-white">
              {tr('Estatísticas bloqueadas após o teste', 'Stats locked after trial')}
            </h2>
            <p className="text-xs text-[#9A9BB2] leading-relaxed">
              {tr(
                'Seu período de teste grátis de 14 dias terminou. Seu histórico continua sendo salvo em segundo plano — desbloqueie o Sounder Unlimited (compra única) para visualizar todos os gráficos e insights.',
                'Your 14-day free trial has ended. Your listening history continues recording in the background — unlock Sounder Unlimited (one-time purchase) to view all charts and insights.'
              )}
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onOpenPaywall?.()}
            className="mono-cta w-full py-3.5 px-4 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2"
          >
            <Crown className="w-4 h-4" />
            <span>{tr('Desbloquear Sounder Unlimited', 'Unlock Sounder Unlimited')}</span>
          </motion.button>
        </Reveal>
      ) : (
        <>
          {/* Sticky section nav: the active background morphs between pills; follows the scroll */}
          <div className="ui-sticky-bar -mt-2">
            <StatsSectionNav
              store={activeTabStore}
              onChange={scrollToSection}
              options={STATS_SECTION_TABS.map((tab) => ({ value: tab, label: tabLabels[tab] }))}
            />
          </div>

          {/* Empty library callout */}
          {tracks.length === 0 && (
            <Reveal className="ui-card rounded-[22px] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">
                  {tr('Suas estatísticas reais começam aqui', 'Your real stats start here')}
                </p>
                <p className="text-xs ui-muted mt-0.5 leading-relaxed">
                  {tr(
                    'Importe seus arquivos MP3, FLAC ou WAV e dê play para preencher todos os gráficos ao vivo.',
                    'Import your MP3, FLAC, or WAV files and press play to populate every chart live.'
                  )}
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onTriggerImport}
                className="mono-cta inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{tr('Importar', 'Import')}</span>
              </motion.button>
            </Reveal>
          )}

          {/* OVERVIEW */}
          <div ref={inicioRef} className="scroll-mt-[68px] space-y-6">
            {/* Hero: streak + lifetime totals */}
            <Reveal as="section" className="ui-hero rounded-[28px] p-5 space-y-4">
              <div className="space-y-1.5">
                <StreakDaysDisplay
                  days={stats.streakDays}
                  trend={stats.streakTrend}
                  todayPlays={stats.todayPlaysCount}
                  previousPlays={stats.previousDayPlaysCount}
                  animatedCount
                  monochrome
                />
                <p className="text-sm ui-muted">
                  {tr('Dias ouvindo música sem parar', 'Days listening to music nonstop')}
                </p>
              </div>
              <div className="ui-hero-divider h-px w-full" />
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: tr('Reproduções', 'Plays'), value: stats.totalPlays, decimals: 0 },
                  {
                    label: showHours ? tr('Horas', 'Hours') : tr('Minutos', 'Minutes'),
                    value: showHours ? listenedHours : stats.totalListenedMinutes,
                    decimals: showHours ? 1 : 0,
                  },
                  { label: tr('Artistas', 'Artists'), value: stats.uniqueArtistsPlayed, decimals: 0 },
                ].map((item) => (
                  <div key={item.label} className="min-w-0">
                    <p className="font-mono text-xl font-medium text-white tabular-nums leading-tight">
                      <AnimatedNumber value={item.value} decimals={item.decimals} duration={0.9} />
                    </p>
                    <p className="text-[11px] ui-muted truncate mt-0.5">{item.label}</p>
                  </div>
                ))}
              </div>
            </Reveal>

            {/* Quick insights */}
            <section className="space-y-3">
              <SectionTitle>{tr('Informações rápidas', 'Quick insights')}</SectionTitle>

              <div className="grid grid-cols-2 gap-2.5">
                <InsightCard index={0} icon={<Repeat2 />} label={tr('Repetição por música', 'Repeats per song')}>
                  <p className="font-mono text-[26px] font-medium text-white tabular-nums leading-none">
                    <AnimatedNumber value={stats.avgRepeatsPerTrack} decimals={1} duration={0.8} />
                    <span className="text-xs font-sans font-normal ui-muted ml-1">{tr('vezes', 'times')}</span>
                  </p>
                </InsightCard>
                <InsightCard index={1} icon={<ListMusic />} label={tr('Músicas por dia', 'Songs per day')}>
                  <p className="font-mono text-[26px] font-medium text-white tabular-nums leading-none">
                    <AnimatedNumber value={stats.avgPlaysPerActiveDay} duration={0.8} />
                    <span className="text-xs font-sans font-normal ui-muted ml-1">{tr('/dia', '/day')}</span>
                  </p>
                </InsightCard>
                <InsightCard index={2} icon={<Sparkles />} label={tr('Descobertas na semana', 'Weekly discoveries')}>
                  <p className="font-mono text-[26px] font-medium text-white tabular-nums leading-none">
                    <AnimatedNumber value={stats.newTracksLast7d} duration={0.8} />
                    <span className="text-xs font-sans font-normal ui-muted ml-1">{tr('faixas', 'tracks')}</span>
                  </p>
                </InsightCard>
                <InsightCard index={3} icon={<CalendarPlus />} label={tr('Músicas novas no mês', 'New songs this month')}>
                  <p className="font-mono text-[26px] font-medium text-white tabular-nums leading-none">
                    <AnimatedNumber value={stats.newTracksLast30d} duration={0.8} />
                    <span className="text-xs font-sans font-normal ui-muted ml-1">{tr('/mês', '/mo')}</span>
                  </p>
                </InsightCard>

                <motion.div
                  initial={{ opacity: 0, y: 18, scale: 0.94 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ ...REVEAL_SPRING, delay: 0.24 }}
                  whileTap={{ scale: 0.97 }}
                  ref={moodCardRef}
                  className="stat-mood-card relative overflow-hidden bg-gradient-to-br from-[#27272E] via-[#1B1B20] to-[#121215] rounded-[22px] px-3.5 py-3.5 flex flex-col gap-1"
                >
                  <p className="relative text-[11.5px] text-zinc-400 truncate">{tr('Mood musical', 'Musical mood')}</p>
                  <MarqueeText
                    as="p"
                    text={stats.dominantMood}
                    className="relative text-lg font-semibold bg-gradient-to-r from-white via-zinc-200 to-zinc-400 bg-clip-text text-transparent animate-gradient-text leading-snug"
                  />
                </motion.div>
                <motion.div
                  initial={{ opacity: 0, y: 18, scale: 0.94 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ ...REVEAL_SPRING, delay: 0.29 }}
                  whileTap={{ scale: 0.97 }}
                  ref={eraCardRef}
                  className="stat-era-card relative overflow-hidden bg-gradient-to-br from-[#2B2422] via-[#1C1817] to-[#121215] rounded-[22px] px-3.5 py-3.5 flex flex-col gap-1"
                >
                  <p className="relative text-[11.5px] text-zinc-400 truncate">{tr('Era favorita', 'Favorite era')}</p>
                  <MarqueeText
                    as="p"
                    text={stats.favoriteEra}
                    className="relative text-lg font-semibold bg-gradient-to-r from-white via-[#F5C5A8] to-[#E87564] bg-clip-text text-transparent animate-gradient-text leading-snug"
                  />
                </motion.div>
              </div>

              {/* "Can't live without": tap plays it; if it is already playing, the player morphs out of its cover */}
              {(() => {
                const obsessed = stats.obsessedTrack;
                const isObsessedCurrent = Boolean(obsessed && obsessed.id === currentTrackId);
                const isObsessedPlaying = isObsessedCurrent && isPlaying;
                const handlePlayObsessed = () => {
                  if (obsessed) {
                    if (isObsessedPlaying) {
                      openPlayerFrom(obsessedCoverRef.current);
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
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ ...REVEAL_SPRING, delay: 0.32 }}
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
                    className="ui-card w-full rounded-[22px] p-3 flex items-center gap-3.5 text-left group"
                    aria-label={
                      obsessed
                        ? tr(
                            `Ouvir ${obsessed.title} de ${obsessed.artist}`,
                            `Play ${obsessed.title} by ${obsessed.artist}`
                          )
                        : tr('Importar ou ouvir sua primeira música', 'Import or play your first song')
                    }
                  >
                    <div ref={obsessedCoverRef} className="shrink-0 rounded-xl">
                      <CoverArt
                        src={obsessed?.coverUrl ?? ''}
                        alt={obsessed?.title ?? tr('Sem faixa favorita', 'No favorite track')}
                        accentColor={obsessed?.accentColor ?? '#E4E4E7'}
                        sizeClass="w-16 h-16"
                        roundedClass="rounded-xl"
                        isPlaying={isObsessedPlaying}
                        showEqualizer={isObsessedPlaying}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11.5px] ui-muted">
                        {tr('Você não vive sem', "Can't live without")}
                        <AnimatePresence initial={false}>
                          {isObsessedPlaying && (
                            <motion.span
                              initial={{ opacity: 0, x: -4 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -4 }}
                              transition={{ duration: 0.2, ease: CARD_EASE }}
                              className="ml-1.5 text-white font-semibold"
                            >
                              · {tr('Tocando', 'Playing')}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </p>
                      <MarqueeText
                        as="p"
                        text={obsessed ? obsessed.title : tr('Nenhuma faixa reproduzida', 'No tracks played yet')}
                        className="text-base font-semibold text-white mt-0.5"
                      />
                      <MarqueeText
                        as="p"
                        text={
                          obsessed
                            ? `${obsessed.artist} · ${playsLabel(obsessed.plays)}`
                            : tracks.length > 0
                              ? tr('Toque para ouvir sua biblioteca', 'Tap to play your library')
                              : tr(
                                  'Toque para importar e ouvir sua primeira música',
                                  'Tap to import and play your first song'
                                )
                        }
                        className="text-xs ui-muted"
                      />
                    </div>

                    {obsessed && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.86 }}
                        transition={SEGMENT_SPRING}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayTrack(obsessed, stats.topTracks);
                        }}
                        className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          isObsessedPlaying ? 'mono-cta' : 'ui-icon-chip'
                        }`}
                        aria-label={isObsessedPlaying ? `Pausar ${obsessed.title}` : `Tocar ${obsessed.title}`}
                      >
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.span
                            key={isObsessedPlaying ? 'pause' : 'play'}
                            initial={{ scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.4, opacity: 0 }}
                            transition={SEGMENT_SPRING}
                            className="inline-flex"
                          >
                            {isObsessedPlaying ? (
                              <Pause className="w-4 h-4" fill="currentColor" />
                            ) : (
                              <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                            )}
                          </motion.span>
                        </AnimatePresence>
                      </motion.button>
                    )}
                  </motion.div>
                );
              })()}
            </section>
          </div>

          {/* LISTENING CALENDAR (heatmap) */}
          <div ref={calendarRef} className="scroll-mt-[68px] pt-2">
            <Reveal>
              <ListeningCalendarCard events={events} />
            </Reveal>
          </div>

          {/* MUSICAL RADAR */}
          <div ref={radarRef} className="scroll-mt-[68px] pt-2">
            <Reveal>
              <MusicalRadarChart
                profile={stats.radarProfile}
                traits={stats.radarTraits}
                insight={stats.radarInsight}
              />
            </Reveal>
          </div>

          {/* MUSICAL COEFFICIENT (3 concentric rings) */}
          <div ref={coefRef} className="scroll-mt-[68px] pt-2">
            <Reveal>
              <MusicalCoefficientChart
                score={coefData.sectionStats.coefficientScore}
                tracksCount={coefData.sectionStats.uniqueTracksPlayed}
                artistsCount={coefData.sectionStats.uniqueArtistsPlayed}
                albumsCount={coefData.sectionStats.uniqueAlbumsPlayed}
                rings={coefData.sectionStats.coefficientRings}
                insight={coefData.sectionStats.coefficientInsight}
                filterControls={renderSectionFilter('coef')}
              />
            </Reveal>
          </div>

          {/* PEAK HOUR (24h polar clock) */}
          <div ref={peakRef} className="scroll-mt-[68px] pt-2">
            <Reveal>
              <PeakHourClockChart
                hourlyValues={stats.hourlyCounts}
                peakHour={stats.peakHour}
                avgPerDay={stats.avgTracksPerDay}
                insight={stats.peakHourInsight}
                events={events}
              />
            </Reveal>
          </div>

          {/* TIMELINE */}
          <div className="pt-2">
            <Reveal>
              <TimelineBarChart timelineByFilter={stats.timelineByFilter} events={events} />
            </Reveal>
          </div>

          {/* MUSIC BY DECADE */}
          <div ref={decadeRef} className="scroll-mt-[68px] pt-2">
            <Reveal>
              <DecadeBarsChart decades={stats.decadeBars} insight={stats.decadeInsight} tracks={tracks} />
            </Reveal>
          </div>

          {/* RANKING (Songs | Artists | Albums) */}
          <div ref={rankingRef} className="scroll-mt-[68px] pt-2">
            <Reveal as="section" className="space-y-4">
              <SectionTitle>Ranking</SectionTitle>

              <SegmentedPills
                id="stats-ranking"
                value={rankingTab}
                onChange={(tab) => {
                  setRankingTab(tab);
                  setShowAllRanking(false);
                }}
                options={[
                  { value: 'Músicas', label: tr('Músicas', 'Songs') },
                  { value: 'Artistas', label: tr('Artistas', 'Artists') },
                  { value: 'Álbum', label: tr('Álbuns', 'Albums') },
                ]}
              />

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={rankingTab}
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -18 }}
                  transition={{ duration: 0.22, ease: CARD_EASE }}
                >
                  {renderRankingSection()}
                </motion.div>
              </AnimatePresence>
            </Reveal>
          </div>

          {/* TAG CLOUD */}
          <div className="pt-2">
            <Reveal>
              <TagCloudChart
                tags={stats.tagCloud}
                onSelectGenre={(genre) =>
                  onNavigate({ type: 'library', initialTab: 'Músicas', genreFilter: genre })
                }
              />
            </Reveal>
          </div>

          {/* MUSICAL IMPRESSION */}
          <div ref={impressionRef} className="scroll-mt-[68px] pt-2">
            <Reveal>
              <MusicalImpressionChart
                axes={stats.impressionAxes}
                cards={stats.impressionCards}
                leadText={stats.impressionLeadText}
                insight={stats.impressionInsight}
              />
            </Reveal>
          </div>
        </>
      )}
    </div>
  );
}

type ActiveTabStore = {
  get: () => StatsSectionTab;
  set: (next: StatsSectionTab | ((prev: StatsSectionTab) => StatsSectionTab)) => void;
  subscribe: (listener: () => void) => () => void;
};

function createActiveTabStore(initial: StatsSectionTab): ActiveTabStore {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      const resolved = typeof next === 'function' ? next(value) : next;
      if (resolved === value) return;
      value = resolved;
      listeners.forEach((l) => l());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function StatsSectionNav({
  store,
  onChange,
  options,
}: {
  store: ActiveTabStore;
  onChange: (tab: StatsSectionTab) => void;
  options: Array<{ value: StatsSectionTab; label: string }>;
}) {
  const value = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <SegmentedPills id="stats-nav" scrollable value={value} onChange={onChange} options={options} />;
}
