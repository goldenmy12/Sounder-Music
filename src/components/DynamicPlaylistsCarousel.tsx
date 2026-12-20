import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  ChevronRight,
  Clock,
  Disc3,
  Heart,
  Info,
  ListMusic,
  Pause,
  Play,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../i18n/translations';
import {
  buildTrackPreviewSubtitle,
  type DynamicPlaylist,
} from '../services/dynamicPlaylists';
import { MOOD_PLAYLIST_RULE_ID } from '../services/moodPlaylist';
import type { Track, UserPlaylist } from '../types/music';
import { useDominantColor } from '../utils/colorExtractor';
import { triggerHaptic } from '../utils/haptics';
import { iconPopKeyframes, springSnappy } from '../utils/motion';

interface DynamicPlaylistsCarouselProps {
  playlists: DynamicPlaylist[];
  tracks: Track[];
  savedPlaylists: UserPlaylist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onRefresh: () => void;
  onOpenPlaylist: (playlist: DynamicPlaylist) => void;
  onPlayPlaylist: (playlist: DynamicPlaylist, orderedTracks: Track[]) => void;
  onBookmarkPlaylist: (playlist: DynamicPlaylist, coverUrl: string) => void;
  /** Opens the "how are you?" check-in that builds a playlist for the moment */
  onOpenMoodCheckIn?: () => void;
}

function HouseMixGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3" width="8.5" height="1.7" rx="0.85" fill="currentColor" />
      <rect x="2" y="6.8" width="11.5" height="1.7" rx="0.85" fill="currentColor" />
      <rect x="2" y="10.6" width="6.5" height="1.7" rx="0.85" fill="currentColor" />
      <path
        d="M12.2 10.1L12.75 11.45L14.1 12L12.75 12.55L12.2 13.9L11.65 12.55L10.3 12L11.65 11.45L12.2 10.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ReasonIcon({ kind }: { kind: DynamicPlaylist['iconKind'] }) {
  const cls = 'w-3.5 h-3.5 mt-[2px] shrink-0 text-[#9A9BB0]';
  switch (kind) {
    case 'clock':
      return <Clock className={cls} />;
    case 'heart':
      return <Heart className={cls} />;
    case 'sparkles':
      return <Sparkles className={cls} />;
    case 'disc':
      return <Disc3 className={cls} />;
    default:
      return <Info className={cls} />;
  }
}

function ReasonTextFormatted({
  text,
  highlight,
}: {
  text: string;
  highlight?: string;
}) {
  if (!highlight) {
    return <span>{text}</span>;
  }
  const idx = text.toLowerCase().indexOf(highlight.toLowerCase());
  if (idx === -1) return <span>{text}</span>;

  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + highlight.length);
  const after = text.slice(idx + highlight.length);

  return (
    <span>
      {before}
      <strong className="font-semibold text-white">{match}</strong>
      {after}
    </span>
  );
}

interface DynamicEditorialCardProps {
  playlist: DynamicPlaylist;
  playlistTracks: Track[];
  coverTrack: Track | undefined;
  isSaved: boolean;
  isActivePlaying: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onBookmark: (coverUrl: string) => void;
}

const DynamicEditorialCard = memo(function DynamicEditorialCard({
  playlist,
  playlistTracks,
  coverTrack,
  isSaved,
  isActivePlaying,
  onOpen,
  onPlay,
  onBookmark,
}: DynamicEditorialCardProps) {
  const { tr } = useI18n();
  const coverUrl = coverTrack?.coverUrl ?? '';
  const dominant = useDominantColor(coverUrl, coverTrack?.accentColor ?? '#282830');
  const subtitle = useMemo(() => buildTrackPreviewSubtitle(playlistTracks), [playlistTracks]);
  const [bookmarkPop, setBookmarkPop] = useState(0);

  return (
    <div className="w-[264px] shrink-0 snap-start flex flex-col gap-2.5">
      {/* Main Editorial 3:4 Vertical Card (no nested backdrop-filter for 60fps Android scroll) */}
      <motion.div
        role="button"
        tabIndex={0}
        whileTap={{ scale: 0.975 }}
        transition={springSnappy}
        onClick={() => {
          triggerHaptic('light');
          onOpen();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        }}
        className="dynamic-editorial-card theme-keep-dark relative w-full aspect-[3/3.85] rounded-[24px] overflow-hidden select-none cursor-pointer"
        style={{ backgroundColor: dominant.solidCss }}
        aria-label={tr(`Abrir playlist ${playlist.title}`, `Open playlist ${playlist.title}`)}
      >
        {/* Full-bleed Album Cover */}
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={playlist.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              background: `radial-gradient(circle at 50% 30%, ${dominant.baseHex}, #0E0F16 78%)`,
            }}
          >
            <ListMusic className="w-16 h-16 text-white/25" />
          </div>
        )}

        {/* Dynamic Extracted Dominant Color Gradient Rising From Base */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ backgroundImage: dominant.gradientCss }}
          aria-hidden="true"
        />

        {/* Subtle Top Vignette for Badge Contrast */}
        <div
          className="absolute inset-x-0 top-0 h-20 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(0,0,0,0.44) 0%, rgba(0,0,0,0.12) 60%, transparent 100%)',
          }}
          aria-hidden="true"
        />

        {/* Top Overlay Row: Bookmark (left) + Sugestão da casa Pill (right) */}
        <div className="relative z-10 flex items-center justify-between gap-2 px-3 pt-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.86 }}
            animate={bookmarkPop > 0 ? { scale: iconPopKeyframes } : undefined}
            transition={springSnappy}
            onClick={(e) => {
              e.stopPropagation();
              setBookmarkPop((c) => c + 1);
              triggerHaptic('light');
              onBookmark(coverUrl);
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center text-white transition-colors ${isSaved ? '' : 'cover-glass-chip'}`}
            style={{
              backgroundColor: isSaved ? 'rgba(255,255,255,0.92)' : undefined,
              color: isSaved ? '#101118' : '#FFFFFF',
            }}
            aria-label={
              isSaved
                ? tr('Playlist salva na Biblioteca', 'Playlist saved to Library')
                : tr('Salvar playlist na Biblioteca', 'Save playlist to Library')
            }
            title={isSaved ? tr('Salva na Biblioteca', 'Saved in Library') : tr('Salvar na Biblioteca', 'Save to Library')}
          >
            <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
          </motion.button>

          <div
            className="editorial-card-badge cover-glass-chip inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[11.5px] font-medium text-white tracking-tight"
          >
            <span>
              {playlist.ruleId === MOOD_PLAYLIST_RULE_ID
                ? tr('Para o seu momento', 'For this moment')
                : tr('Sugestão da casa', 'House suggestion')}
            </span>
            <HouseMixGlyph />
          </div>
        </div>

        {/* Floating Circular Play Button (Right, Directly Above Bottom Text Block) */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.86 }}
          transition={springSnappy}
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            onPlay();
          }}
          className="editorial-play-btn absolute right-3.5 bottom-[112px] z-20 w-11 h-11 rounded-full bg-white text-[#0E0F14] flex items-center justify-center"
          aria-label={isActivePlaying ? `Pausar ${playlist.title}` : `Tocar ${playlist.title}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={isActivePlaying ? 'pause' : 'play'}
              initial={{ opacity: 0, scale: 0.7, rotate: -14 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.7, rotate: 14 }}
              transition={springSnappy}
              className="inline-flex items-center justify-center"
            >
              {isActivePlaying ? (
                <Pause className="w-4 h-4" fill="currentColor" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
              )}
            </motion.span>
          </AnimatePresence>
        </motion.button>

        {/* Bottom Editorial Typography Block (Inter Bold Uppercase + 3-4 Track Preview) */}
        <div className="font-inter absolute inset-x-0 bottom-0 z-10 px-4 pb-4 pt-6 flex flex-col justify-end">
          <h3 className="editorial-card-title text-[21px] font-extrabold uppercase tracking-[-0.02em] leading-[1.08] text-white line-clamp-2">
            {playlist.title}
          </h3>
          <p className="editorial-card-subtitle text-[11.5px] font-normal leading-[1.35] text-white/82 line-clamp-2 mt-1.5">
            {subtitle}
          </p>
        </div>
      </motion.div>

      {/* Monochromatic Justification Pill (Outside Card, Directly Below) */}
      <div className="editorial-reason-pill rounded-[14px] px-3.5 py-2.5 flex items-start gap-2 min-h-[48px]">
        <ReasonIcon kind={playlist.iconKind} />
        <p className="text-[11.5px] leading-[1.35] line-clamp-2">
          <ReasonTextFormatted text={playlist.reasonText} highlight={playlist.reasonHighlight} />
        </p>
      </div>
    </div>
  );
});

/** First card of the Playlist da casa: "Como você está?" → a playlist for the moment */
function MoodCheckInCard({ again, onOpen }: { again: boolean; onOpen: () => void }) {
  const { tr } = useI18n();
  return (
    <div className="w-[264px] shrink-0 snap-start flex flex-col gap-2.5">
      <motion.button
        type="button"
        whileTap={{ scale: 0.975 }}
        transition={springSnappy}
        onClick={() => {
          triggerHaptic('light');
          onOpen();
        }}
        className="mood-checkin-card theme-keep-dark relative w-full aspect-[3/3.85] rounded-[24px] overflow-hidden text-left"
        aria-label={tr('Como você está? Montar uma playlist para agora', 'How are you? Make a playlist for now')}
      >
        <span className="mood-checkin-blob mood-checkin-blob-a" aria-hidden="true" />
        <span className="mood-checkin-blob mood-checkin-blob-b" aria-hidden="true" />
        <span className="mood-checkin-blob mood-checkin-blob-c" aria-hidden="true" />
        <span className="absolute inset-0 flex flex-col p-4">
          <span className="cover-glass-chip self-end inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[11.5px] font-medium text-white">
            {tr('Check-in', 'Check-in')}
            <Heart className="w-3.5 h-3.5" />
          </span>
          <span className="mt-auto">
            <span className="block font-inter text-[25px] font-extrabold tracking-[-0.03em] leading-[1.05] text-white">
              {again
                ? tr('Mudou o clima?', 'Mood changed?')
                : tr('Como você está agora?', 'How are you right now?')}
            </span>
            <span className="block mt-2 text-[12.5px] leading-[1.4] text-white/85">
              {again
                ? tr('Me conta de novo e eu refaço a trilha.', "Tell me again and I'll redo the soundtrack.")
                : tr('Me conta e eu monto a trilha certa para este momento.', "Tell me and I'll build the right soundtrack for this moment.")}
            </span>
            <span className="mt-4 inline-flex items-center gap-1 h-10 pl-4 pr-3 rounded-full bg-white text-[#0E0F14] text-[13.5px] font-semibold">
              {again ? tr('Contar de novo', 'Tell me again') : tr('Começar', 'Start')}
              <ChevronRight className="w-4 h-4" />
            </span>
          </span>
        </span>
      </motion.button>
      <div className="editorial-reason-pill rounded-[14px] px-3.5 py-2.5 flex items-start gap-2 min-h-[48px]">
        <Sparkles className="w-3.5 h-3.5 mt-[2px] shrink-0 text-[#9A9BB0]" />
        <p className="text-[11.5px] leading-[1.35] line-clamp-2">
          {tr('Duas perguntas rápidas, e uma playlist feita com as suas músicas', 'Two quick questions, and a playlist made from your songs')}
        </p>
      </div>
    </div>
  );
}

export function DynamicPlaylistsCarousel({
  playlists,
  tracks,
  savedPlaylists,
  currentTrackId,
  isPlaying,
  onRefresh,
  onOpenPlaylist,
  onPlayPlaylist,
  onBookmarkPlaylist,
  onOpenMoodCheckIn,
}: DynamicPlaylistsCarouselProps) {
  const { tr } = useI18n();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const savedByDynamicId = useMemo(() => {
    const map = new Map<string, UserPlaylist>();
    savedPlaylists.forEach((pl) => {
      if (pl.savedFromDynamicId) {
        map.set(pl.savedFromDynamicId, pl);
      }
    });
    return map;
  }, [savedPlaylists]);

  const hasMoodPlaylist = playlists[0]?.ruleId === MOOD_PLAYLIST_RULE_ID;
  const showCheckIn = Boolean(onOpenMoodCheckIn);
  const cardCount = playlists.length + (showCheckIn ? 1 : 0);

  const handleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || cardCount <= 1) return;
    const cardStep = 278; // 264px width + 14px gap
    const idx = Math.max(0, Math.min(cardCount - 1, Math.round(el.scrollLeft / cardStep)));
    setActiveIndex(idx);
  }, [cardCount]);

  const handleRefreshClick = () => {
    triggerHaptic('light');
    setSpinning(true);
    onRefresh();
    if (scrollerRef.current) {
      scrollerRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
    setActiveIndex(0);
    window.setTimeout(() => setSpinning(false), 420);
  };

  if (playlists.length === 0) return null;

  return (
    <section className="space-y-3" aria-label={tr('Playlist da casa', 'House playlists')}>
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
          {tr('PLAYLIST DA CASA', 'HOUSE PLAYLIST')}
        </h2>
        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          transition={springSnappy}
          onClick={handleRefreshClick}
          className="liquid-glass-surface w-8 h-8 rounded-full flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors"
          aria-label={tr('Atualizar sugestões da casa', 'Refresh house suggestions')}
          title={tr('Gerar novas sugestões', 'Generate new suggestions')}
        >
          <RotateCw
            className={`w-3.5 h-3.5 transition-transform duration-300 ${
              spinning ? 'rotate-180 text-white' : ''
            }`}
          />
        </motion.button>
      </div>

      {/* Horizontal Scroll Carousel */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="carousel-scroll flex items-stretch gap-3.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1"
      >
        {showCheckIn && !hasMoodPlaylist && (
          <MoodCheckInCard again={false} onOpen={() => onOpenMoodCheckIn?.()} />
        )}
        {playlists.map((pl) => {
          const plTracks = pl.trackIds
            .map((id) => trackById.get(id))
            .filter((t): t is Track => Boolean(t));
          const coverTrack = trackById.get(pl.coverTrackId) ?? plTracks[0];
          const isSaved = savedByDynamicId.has(pl.id);
          const isActivePlaying =
            isPlaying && currentTrackId !== null && pl.trackIds.includes(currentTrackId);

          return (
            <DynamicEditorialCard
              key={pl.id}
              playlist={pl}
              playlistTracks={plTracks}
              coverTrack={coverTrack}
              isSaved={isSaved}
              isActivePlaying={isActivePlaying}
              onOpen={() => onOpenPlaylist(pl)}
              onPlay={() => onPlayPlaylist(pl, plTracks)}
              onBookmark={(coverUrl) => onBookmarkPlaylist(pl, coverUrl)}
            />
          );
        })}
        {showCheckIn && hasMoodPlaylist && (
          <MoodCheckInCard again onOpen={() => onOpenMoodCheckIn?.()} />
        )}
      </div>

      {/* Minimal Monochromatic Pagination Indicator Dots (matches reference screenshot) */}
      {cardCount > 1 && (
        <div className="flex items-center justify-center gap-1.5 pt-0.5" aria-hidden="true">
          {Array.from({ length: cardCount }, (_, idx) => {
            const active = idx === activeIndex;
            return (
              <motion.span
                key={idx}
                layout
                transition={springSnappy}
                className={`h-[5px] rounded-full transition-colors duration-200 ${
                  active ? 'w-7 carousel-dot-active' : 'w-[5px] carousel-dot'
                }`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
