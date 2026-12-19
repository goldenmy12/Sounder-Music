import { useEffect, useMemo, useState } from 'react';
import {
  FolderUp,
  Heart,
  ListMusic,
  Play,
  Rewind,
  RotateCw,
  Settings,
  Shuffle,
  Upload,
} from 'lucide-react';
import {
  clearPersistedDailyMix,
  resolveDailyMix,
} from '../analytics/dailyMixEngine';
import type { FullListeningStats } from '../analytics/statsEngine';
import { currentRewindYear } from '../analytics/rewindEngine';
import { getGenreGroupKey, splitGenreNames } from '../audio/metadataParser';
import { ArtistPortrait } from '../components/ArtistPortrait';
import { CoverArt } from '../components/CoverArt';
import { DynamicPlaylistsCarousel } from '../components/DynamicPlaylistsCarousel';
import { TrackQualityPill } from '../components/AudioQualityBadge';
import { MarqueeText } from '../components/MarqueeText';
import { ProfileIllustration } from '../components/ProfileIllustration';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { StreakDaysDisplay } from '../components/StreakDaysDisplay';
import { formatRelativeTimePt } from '../data/musicData';
import { useI18n } from '../i18n/translations';
import type { DynamicPlaylist } from '../services/dynamicPlaylists';
import type { AppScreen, ListeningEvent, Track, UserPlaylist } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { motion } from 'motion/react';
import { REVEAL_SPRING, Reveal } from '../components/ui/SounderUi';

interface HomeScreenProps {
  tracks: Track[];
  events: ListeningEvent[];
  stats: FullListeningStats;
  dynamicPlaylists?: DynamicPlaylist[];
  savedPlaylists?: UserPlaylist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  profileBannerUrl?: string | null;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onRefreshDynamicPlaylists?: () => void;
  onBookmarkDynamicPlaylist?: (playlist: DynamicPlaylist, coverUrl: string) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onCreatePlaylist?: (name: string, trackIds: string[]) => UserPlaylist;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
  onOpenRewind?: () => void;
}

const GENRE_GRADIENTS = [
  'from-[#3A3A44] via-[#222228] to-[#111114]',
  'from-[#2E2E36] via-[#1C1C22] to-[#0D0D10]',
  'from-[#44444E] via-[#26262C] to-[#121216]',
];

export function HomeScreen({
  tracks,
  events,
  stats,
  dynamicPlaylists = [],
  savedPlaylists = [],
  currentTrackId,
  isPlaying,
  profileBannerUrl,
  onNavigate,
  onPlayTrack,
  onRefreshDynamicPlaylists,
  onBookmarkDynamicPlaylist,
  onOpenTrackMenu,
  onTriggerImportFiles,
  onTriggerImportFolder,
  onOpenRewind,
}: HomeScreenProps) {
  const { tr } = useI18n();

  const [mixClockMs, setMixClockMs] = useState(() => Date.now());
  const [mixRefreshSalt, setMixRefreshSalt] = useState(0);
  const [mixLockHint, setMixLockHint] = useState<string | null>(null);
  const [spinRefresh, setSpinRefresh] = useState(false);

  const dailyMix = useMemo(
    () => resolveDailyMix(tracks, events, stats, mixClockMs, mixRefreshSalt),
    [tracks, events, stats, mixClockMs, mixRefreshSalt]
  );
  const dailyMixTracks = dailyMix.tracks;

  // Schedule an exact wakeup if the 24h lock expires while the app stays open
  useEffect(() => {
    if (dailyMix.remainingMs <= 0) return;
    const delay = Math.min(dailyMix.remainingMs + 500, 60 * 60 * 1000);
    const timer = window.setTimeout(() => setMixClockMs(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [dailyMix.nextRefreshAtMs, dailyMix.remainingMs]);

  const handleRefreshMix = () => {
    if (tracks.length === 0) return;
    triggerHaptic('light');
    const now = Date.now();
    clearPersistedDailyMix();
    setSpinRefresh(true);
    setMixClockMs(now);
    setMixRefreshSalt((s) => s + 1);
    setMixLockHint(tr('Mix atualizado agora', 'Mix refreshed now'));
    window.setTimeout(() => setSpinRefresh(false), 380);
    window.setTimeout(() => setMixLockHint(null), 2000);
  };

  const statCells = [
    { value: tracks.length, label: tr('Músicas', 'Songs'), tab: 'Músicas' as const },
    { value: stats.derivedAlbums.length, label: tr('Álbuns', 'Albums'), tab: 'Álbuns' as const },
    { value: stats.derivedArtists.length, label: tr('Artistas', 'Artists'), tab: 'Artistas' as const },
    { value: stats.uniqueGenresCount, label: tr('Gêneros', 'Genres'), tab: 'Gêneros' as const },
  ];

  const rewindYear = currentRewindYear();
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return tr('Bom dia', 'Good morning');
    if (h >= 12 && h < 18) return tr('Boa tarde', 'Good afternoon');
    return tr('Boa noite', 'Good evening');
  }, [tr]);

  const trackById = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of tracks) map.set(t.id, t);
    return map;
  }, [tracks]);

  // Quick access tiles: shuffle all, liked songs, the user's own playlists
  const likedTracks = useMemo(
    () =>
      tracks
        .filter((t) => t.liked)
        .sort((a, b) => (b.likedAtIso ?? '').localeCompare(a.likedAtIso ?? '')),
    [tracks]
  );
  const quickPlaylists = useMemo(
    () =>
      savedPlaylists
        .filter((pl) => pl.trackIds.length > 0)
        .slice(0, likedTracks.length > 0 ? 4 : 5)
        .map((pl) => {
          const first = pl.trackIds.map((id) => trackById.get(id)).find(Boolean);
          return { pl, coverUrl: pl.coverUrl || first?.coverUrl || '', accent: first?.accentColor };
        }),
    [savedPlaylists, likedTracks.length, trackById]
  );

  const handleShuffleAll = () => {
    if (tracks.length === 0) return;
    triggerHaptic('light');
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    onPlayTrack(shuffled[0], shuffled);
  };

  // Really recent artists/albums: unique, in listening order (events are newest first);
  // topped up with the most played ones when there is little history
  const { recentArtists, recentAlbums } = useMemo(() => {
    const albumByTrack = new Map<string, (typeof stats.derivedAlbums)[number]>();
    for (const al of stats.derivedAlbums) for (const id of al.trackIds) albumByTrack.set(id, al);
    const artistByTrack = new Map<string, (typeof stats.derivedArtists)[number]>();
    for (const ar of stats.derivedArtists)
      for (const id of ar.trackIds) if (!artistByTrack.has(id)) artistByTrack.set(id, ar);
    const albums: (typeof stats.derivedAlbums)[number][] = [];
    const artists: (typeof stats.derivedArtists)[number][] = [];
    const seenAl = new Set<string>();
    const seenAr = new Set<string>();
    for (const ev of events) {
      if (albums.length >= 8 && artists.length >= 8) break;
      const al = albumByTrack.get(ev.trackId);
      if (al && albums.length < 8 && !seenAl.has(al.id)) { seenAl.add(al.id); albums.push(al); }
      const ar = artistByTrack.get(ev.trackId);
      if (ar && artists.length < 8 && !seenAr.has(ar.id)) { seenAr.add(ar.id); artists.push(ar); }
    }
    for (const al of stats.derivedAlbums) {
      if (albums.length >= 8) break;
      if (!seenAl.has(al.id)) { seenAl.add(al.id); albums.push(al); }
    }
    for (const ar of stats.derivedArtists) {
      if (artists.length >= 8) break;
      if (!seenAr.has(ar.id)) { seenAr.add(ar.id); artists.push(ar); }
    }
    return { recentArtists: artists, recentAlbums: albums };
  }, [events, stats.derivedAlbums, stats.derivedArtists]);

  // Recently added: newest imports grouped by album
  const recentlyAdded = useMemo(() => {
    const newest = [...tracks].sort((a, b) => (b.addedAtIso ?? '').localeCompare(a.addedAtIso ?? ''));
    const albums: { albumId: string; title: string; artist: string; coverUrl: string; accent: string; count: number }[] = [];
    const idx = new Map<string, number>();
    for (const t of newest) {
      const i = idx.get(t.albumId);
      if (i != null) { albums[i].count++; continue; }
      if (albums.length >= 10) continue;
      idx.set(t.albumId, albums.length);
      albums.push({ albumId: t.albumId, title: t.album || t.title, artist: t.artist, coverUrl: t.coverUrl, accent: t.accentColor, count: 1 });
    }
    return { albums, trackIds: newest.slice(0, 100).map((t) => t.id) };
  }, [tracks]);

  // Rediscover: songs you played a lot but not in the last 30 days
  const rediscover = useMemo(() => {
    const cutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    return tracks
      .filter((t) => t.plays >= 2 && t.lastPlayedIso && t.lastPlayedIso < cutoff)
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 20);
  }, [tracks]);

  // Top 3 genres from real imported tracks for "OUÇA AGORA" (multi-genre & case-insensitive grouping)
  const topGenreCards = useMemo(() => {
    const topGenres = stats.tagCloud.slice(0, 3);
    if (topGenres.length === 0) return [];
    const byGenreKey = new Map<string, Track[]>();
    const seenByKey = new Map<string, Set<string>>();
    for (const tag of topGenres) {
      const key = getGenreGroupKey(tag.genre);
      byGenreKey.set(key, []);
      seenByKey.set(key, new Set());
    }
    // Many tracks share the same genre string: resolve its group keys once
    const keysByGenre = new Map<string, string[]>();
    for (const t of tracks) {
      const raw = t.genre || '';
      let keys = keysByGenre.get(raw);
      if (!keys) {
        const genres = splitGenreNames(raw);
        keys = genres.length > 0 ? genres.map(getGenreGroupKey) : [getGenreGroupKey(raw)];
        keysByGenre.set(raw, keys);
      }
      for (const key of keys) {
        const bucket = byGenreKey.get(key);
        const seen = seenByKey.get(key);
        // Set lookup instead of bucket.some(): that scan made this loop quadratic
        if (bucket && seen && !seen.has(t.id)) {
          seen.add(t.id);
          bucket.push(t);
        }
      }
    }
    return topGenres.map((tag) => {
      const genreTracks = byGenreKey.get(getGenreGroupKey(tag.genre)) ?? [];
      return {
        genre: tag.genre,
        genreTracks,
        matchTrack: genreTracks[0] ?? tracks[0],
        count: genreTracks.length,
      };
    });
  }, [stats.tagCloud, tracks]);

  return (
    <div className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-7">
      {/* Top Bar: Home + Avatar + Settings */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={REVEAL_SPRING}
        className="flex items-center justify-between"
      >
        <div className="min-w-0">
          <p className="text-xs ui-muted leading-none mb-1">{greeting}</p>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[26px] font-semibold tracking-tight text-white leading-none">Home</h1>
            {onOpenRewind && (
              <motion.button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenRewind();
                }}
                whileTap={{ scale: 0.92 }}
                className="rewind-pill inline-flex items-center gap-1 rounded-full pl-2.5 pr-2 py-1 text-[13px] leading-none text-white shadow-[0_4px_14px_rgba(193,58,216,0.35)]"
                aria-label={`Rewind ${String(rewindYear).slice(-2)}`}
              >
                <b className="font-extrabold">Rewind</b>
                <span className="font-normal">{String(rewindYear).slice(-2)}</span>
                <Rewind className="w-3.5 h-3.5 fill-current" />
              </motion.button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => onNavigate({ type: 'profile', initialTab: 'Diário' })}
            className="w-9 h-9 rounded-full overflow-hidden shrink-0 active:scale-95 transition-transform bg-[#141418]"
            aria-label="Abrir perfil"
          >
            {profileBannerUrl ? (
              <img
                key={profileBannerUrl.slice(0, 64)}
                src={profileBannerUrl}
                alt={tr('Foto de perfil', 'Profile photo')}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <ProfileIllustration className="w-full h-full scale-150 translate-y-1" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'settings' })}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-colors"
            aria-label={tr('Abrir definições', 'Open settings')}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </motion.header>

      {/* Streak hero (same card as the stats screen) + library ribbon; tap opens the stats */}
      <Reveal as="section" className="ui-hero rounded-[28px] overflow-hidden">
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={() => onNavigate({ type: 'stats-overview' })}
          className="w-full text-left block px-5 pt-5 pb-4"
        >
          <StreakDaysDisplay
            days={stats.streakDays}
            trend={stats.streakTrend}
            todayPlays={stats.todayPlaysCount}
            previousPlays={stats.previousDayPlaysCount}
            animatedCount={false}
            monochrome
          />
          <p className="text-sm ui-muted mt-1">
            {tr('Dias ouvindo música sem parar', 'Consecutive days listening')}
          </p>
        </motion.button>
        <div className="ui-hero-divider h-px mx-5" />
        <div className="grid grid-cols-4 px-2 py-2">
          {statCells.map((cell) => (
            <motion.button
              key={cell.label}
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => onNavigate({ type: 'library', initialTab: cell.tab })}
              className="px-3 py-1.5 rounded-2xl text-left flex flex-col gap-0.5 min-w-0"
            >
              <p className="font-mono text-base font-semibold leading-none text-white tabular-nums">
                {cell.value}
              </p>
              <p className="text-[11px] leading-tight ui-muted truncate">{cell.label}</p>
            </motion.button>
          ))}
        </div>
      </Reveal>

      {/* ZERO-STATE ONBOARDING: Import User's Own Music */}
      {tracks.length === 0 ? (
        <section className="liquid-glass-surface rounded-3xl p-6 space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-300">
              {tr('Sua biblioteca pessoal', 'Your personal library')}
            </p>
            <h2 className="text-xl font-semibold text-white leading-snug">
              {tr('Importe suas músicas para começar', 'Import your music to get started')}
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {tr(
                'Adicione seus arquivos MP3, FLAC, WAV ou M4A. Lemos capas, artista, álbum, ano e gênero automaticamente para gerar suas estatísticas reais.',
                'Add your MP3, FLAC, WAV, or M4A files. We automatically read covers, artist, album, year, and genre to generate your real stats.'
              )}
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onTriggerImportFiles}
              className="w-full py-3.5 rounded-full mono-cta text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
            >
              <Upload className="w-4 h-4" />
              <span>{tr('Importar arquivos de música', 'Import music files')}</span>
            </button>

            <button
              type="button"
              onClick={onTriggerImportFolder}
              className="liquid-glass-surface w-full py-3 rounded-full text-zinc-200 hover:text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <FolderUp className="w-4 h-4 cover-accent-icon" />
              <span>{tr('Importar pasta inteira', 'Import entire folder')}</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* ACESSO RÁPIDO: shuffle all, liked songs and the user's playlists */}
          <Reveal as="section" className="grid grid-cols-2 gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={handleShuffleAll}
              className="liquid-glass-surface rounded-xl h-14 flex items-center gap-3 pl-1.5 pr-3 text-left min-w-0"
            >
              <span className="mono-cta w-11 h-11 rounded-lg flex items-center justify-center shrink-0">
                <Shuffle className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-white truncate">
                  {tr('Aleatório', 'Shuffle')}
                </span>
                <span className="block text-[11px] ui-muted truncate">
                  {tracks.length} {tr('músicas', 'songs')}
                </span>
              </span>
            </motion.button>
            {likedTracks.length > 0 && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  triggerHaptic('light');
                  onNavigate({
                    type: 'smart-playlist',
                    title: tr('Músicas curtidas', 'Liked songs'),
                    subtitle: tr('As faixas que você marcou com coração', 'Tracks you hearted'),
                    trackIds: likedTracks.map((t) => t.id),
                  });
                }}
                className="liquid-glass-surface rounded-xl h-14 flex items-center gap-3 pl-1.5 pr-3 text-left min-w-0"
              >
                <span className="liquid-glass-surface cover-accent-icon w-11 h-11 rounded-lg flex items-center justify-center shrink-0">
                  <Heart className="w-4 h-4" fill="currentColor" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-white truncate">
                    {tr('Curtidas', 'Liked')}
                  </span>
                  <span className="block text-[11px] ui-muted truncate">
                    {likedTracks.length} {likedTracks.length === 1 ? tr('música', 'song') : tr('músicas', 'songs')}
                  </span>
                </span>
              </motion.button>
            )}
            {quickPlaylists.map(({ pl, coverUrl, accent }) => (
              <motion.button
                key={pl.id}
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  triggerHaptic('light');
                  onNavigate({ type: 'playlist-detail', playlistId: pl.id });
                }}
                className="liquid-glass-surface rounded-xl h-14 flex items-center gap-3 pl-1.5 pr-3 text-left min-w-0"
              >
                {coverUrl ? (
                  <CoverArt
                    src={coverUrl}
                    alt={pl.name}
                    accentColor={accent}
                    sizeClass="w-11 h-11"
                    roundedClass="rounded-lg"
                  />
                ) : (
                  <span className="liquid-glass-surface w-11 h-11 rounded-lg flex items-center justify-center shrink-0 text-zinc-300">
                    <ListMusic className="w-4 h-4" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-white truncate">{pl.name}</span>
                  <span className="block text-[11px] ui-muted truncate">
                    {pl.trackIds.length} {pl.trackIds.length === 1 ? tr('música', 'song') : tr('músicas', 'songs')}
                  </span>
                </span>
              </motion.button>
            ))}
          </Reveal>

          {/* MIX DIÁRIO (Real metrics with silent 24h persistence lock) */}
          <Reveal as="section" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  dailyMixTracks.length > 0 &&
                  onNavigate({
                    type: 'smart-playlist',
                    title: tr('Mix Diário', 'Daily Mix'),
                    subtitle: dailyMix.reason,
                    trackIds: dailyMixTracks.map((t) => t.id),
                  })
                }
                className="min-w-0 text-left group"
              >
                <h2 className="text-sm font-semibold tracking-wide text-zinc-200 group-hover:text-white uppercase transition-colors">
                  {tr('MIX DIÁRIO', 'DAILY MIX')}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5 truncate">
                  {mixLockHint ?? dailyMix.reason}
                </p>
              </button>
              <button
                type="button"
                onClick={handleRefreshMix}
                className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0"
                aria-label={tr('Status do Mix Diário', 'Daily Mix status')}
              >
                <RotateCw
                  className={`w-4 h-4 transition-transform duration-300 ${
                    spinRefresh ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            <div className="liquid-glass-surface rounded-2xl p-4 flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  {dailyMixTracks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayTrack(t, dailyMixTracks)}
                      className={`block text-left text-xs tracking-wide uppercase truncate w-full transition-colors ${
                        t.id === currentTrackId
                          ? 'text-white font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {t.title}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    dailyMixTracks[0] && onPlayTrack(dailyMixTracks[0], dailyMixTracks)
                  }
                  className="mono-cta inline-flex items-center gap-1.5 self-start px-4 py-2 rounded-full text-xs font-semibold transition-colors active:scale-95"
                >
                  <Play className="w-3.5 h-3.5" fill="currentColor" />
                  <span>Play</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  dailyMixTracks[0] &&
                  onNavigate({ type: 'album-detail', albumId: dailyMixTracks[0].albumId })
                }
                className="shrink-0"
                aria-label={tr('Ver álbum do Mix Diário', 'View Daily Mix album')}
              >
                <CoverArt
                  src={dailyMixTracks[0]?.coverUrl ?? ''}
                  alt={tr('Capa do Mix Diário', 'Daily Mix cover')}
                  accentColor={dailyMixTracks[0]?.accentColor}
                  sizeClass="w-[116px] h-[116px]"
                  roundedClass="rounded-xl"
                  isPlaying={isPlaying && dailyMixTracks.some((t) => t.id === currentTrackId)}
                  showEqualizer
                />
              </button>
            </div>
          </Reveal>

          {/* PLAYLIST DA CASA (Dynamic Editorial Mixes — 24 offline rules) */}
          {dynamicPlaylists.length > 0 && onRefreshDynamicPlaylists && onBookmarkDynamicPlaylist && (
            <DynamicPlaylistsCarousel
              playlists={dynamicPlaylists}
              tracks={tracks}
              savedPlaylists={savedPlaylists}
              currentTrackId={currentTrackId}
              isPlaying={isPlaying}
              onRefresh={onRefreshDynamicPlaylists}
              onOpenPlaylist={(pl) =>
                onNavigate({ type: 'dynamic-playlist-detail', dynamicPlaylistId: pl.id })
              }
              onPlayPlaylist={(_pl, orderedTracks) => {
                if (orderedTracks[0]) {
                  onPlayTrack(orderedTracks[0], orderedTracks);
                }
              }}
              onBookmarkPlaylist={onBookmarkDynamicPlaylist}
            />
          )}

          {/* ÚLTIMAS FAIXAS (Real Listening Events) */}
          <Reveal as="section" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="ui-section-title">
                {tr('ÚLTIMAS FAIXAS', 'RECENT TRACKS')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'profile', initialTab: 'Histórico' })}
                className="liquid-glass-surface px-2.5 py-1 rounded-full text-[11px] text-zinc-400 hover:text-white transition-colors"
              >
                {tr('Ver tudo', 'See all')}
              </button>
            </div>

            {events.length === 0 ? (
              <div className="liquid-glass-surface rounded-2xl p-4 flex items-center justify-between gap-3">
                <p className="text-xs text-zinc-400">
                  {tr(
                    'Dê play em uma faixa para registrar suas reproduções recentes.',
                    'Play a track to log your recent listens.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => tracks[0] && onPlayTrack(tracks[0])}
                  className="px-3.5 py-1.5 rounded-full mono-cta text-xs font-semibold shrink-0"
                >
                  {tr('Ouvir agora', 'Listen now')}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {events.slice(0, 3).map((ev) => {
                  const matched = tracks.find((t) => t.id === ev.trackId);
                  const rowPlaying = Boolean(matched && isPlaying && currentTrackId === matched.id);
                  return (
                    <div
                      key={ev.id}
                      onContextMenu={(e) => {
                        if (!matched || !onOpenTrackMenu) return;
                        e.preventDefault();
                        onOpenTrackMenu(matched);
                      }}
                      className="w-full flex items-center gap-3 py-1 text-left group"
                    >
                      <button
                        type="button"
                        onClick={() => matched && onPlayTrack(matched)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <CoverArt
                          src={matched?.coverUrl ?? ''}
                          alt={ev.title}
                          accentColor={matched?.accentColor}
                          sizeClass="w-11 h-11"
                          roundedClass="rounded-lg"
                          isPlaying={rowPlaying}
                          showEqualizer={rowPlaying}
                        />
                        <div className="min-w-0 flex-1">
                          <MarqueeText
                            as="p"
                            text={ev.title}
                            className={`text-sm font-medium transition-colors ${
                              rowPlaying
                                ? 'text-white font-semibold'
                                : 'text-zinc-200 group-hover:text-white'
                            }`}
                          />
                          <MarqueeText
                            as="p"
                            text={ev.album}
                            className="text-xs text-zinc-400"
                          />
                        </div>
                      </button>
                      {matched && <TrackQualityPill track={matched} />}
                      <span className="text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
                        {formatRelativeTimePt(ev.playedAtIso)}
                      </span>
                      {matched && onOpenTrackMenu && (
                        <button
                          type="button"
                          onClick={() => onOpenTrackMenu(matched)}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                          aria-label={`Opções de ${ev.title}`}
                        >
                          <span className="text-sm leading-none tracking-tighter">•••</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Reveal>

          {/* ARTISTAS RECENTES */}
          {stats.derivedArtists.length > 0 && (
            <Reveal as="section" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="ui-section-title">
                  {tr('ARTISTAS RECENTES', 'RECENT ARTISTS')}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Artistas' })}
                  className="liquid-glass-surface px-2.5 py-1 rounded-full text-[11px] text-zinc-400 hover:text-white transition-colors"
                >
                  {tr('Ver tudo', 'See all')}
                </button>
              </div>

              <div className="carousel-scroll flex items-start gap-4 overflow-x-auto no-scrollbar pt-1.5 pb-1.5 -mx-4 px-4">
                {recentArtists.map((artist) => {
                  const isArtistPlaying =
                    isPlaying && Boolean(currentTrackId) && artist.trackIds.includes(currentTrackId!);
                  return (
                    <button
                      key={artist.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onNavigate({ type: 'artist-detail', artistId: artist.id });
                      }}
                      className="press-spring-card flex flex-col items-center gap-2 shrink-0 snap-start w-[96px] group"
                    >
                      <ArtistPortrait
                        artistName={artist.name}
                        sizeClass="w-[92px] h-[92px]"
                        roundedClass="rounded-full"
                        isPlaying={isArtistPlaying}
                      />
                      <MarqueeText
                        as="span"
                        text={artist.name}
                        className={`text-xs font-medium w-full text-center ${
                          isArtistPlaying ? 'text-white font-semibold' : 'text-zinc-200'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </Reveal>
          )}

          {/* ÁLBUNS RECENTES */}
          {stats.derivedAlbums.length > 0 && (
            <Reveal as="section" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="ui-section-title">
                  {tr('ÁLBUNS RECENTES', 'RECENT ALBUMS')}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onNavigate({ type: 'library', initialTab: 'Álbuns' });
                  }}
                  className="press-spring liquid-glass-surface px-2.5 py-1 rounded-full text-[11px] text-zinc-400 hover:text-white transition-colors"
                >
                  {tr('Ver tudo', 'See all')}
                </button>
              </div>

              <div className="carousel-scroll flex items-start gap-3.5 overflow-x-auto no-scrollbar pt-1.5 pb-1.5 -mx-4 px-4">
                {recentAlbums.map((album) => {
                  const isAlbumPlaying =
                    isPlaying && Boolean(currentTrackId) && album.trackIds.includes(currentTrackId!);
                  return (
                    <button
                      key={album.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onNavigate({ type: 'album-detail', albumId: album.id });
                      }}
                      className="press-spring-card text-left shrink-0 snap-start w-[132px] group"
                    >
                      <CoverArt
                        src={album.coverUrl}
                        alt={album.title}
                        sizeClass="w-[132px] h-[132px]"
                        roundedClass="rounded-xl"
                        isPlaying={isAlbumPlaying}
                        showEqualizer={isAlbumPlaying}
                      />
                      <MarqueeText
                        as="p"
                        text={album.title}
                        className={`text-xs font-medium mt-2 transition-colors ${
                          isAlbumPlaying
                            ? 'text-white font-semibold'
                            : 'text-zinc-200 group-hover:text-white'
                        }`}
                      />
                      <MarqueeText
                        as="p"
                        text={album.artist}
                        className="text-[11px] text-zinc-400 mt-0.5"
                      />
                    </button>
                  );
                })}
              </div>
            </Reveal>
          )}

          {/* ADICIONADAS RECENTEMENTE (newest imports, grouped by album) */}
          {recentlyAdded.albums.length > 0 && (
            <Reveal as="section" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="ui-section-title">
                  {tr('ADICIONADAS RECENTEMENTE', 'RECENTLY ADDED')}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onNavigate({
                      type: 'smart-playlist',
                      title: tr('Adicionadas recentemente', 'Recently added'),
                      subtitle: tr('As últimas músicas que entraram na sua biblioteca', 'The latest songs added to your library'),
                      trackIds: recentlyAdded.trackIds,
                    });
                  }}
                  className="press-spring liquid-glass-surface px-2.5 py-1 rounded-full text-[11px] text-zinc-400 hover:text-white transition-colors"
                >
                  {tr('Ver tudo', 'See all')}
                </button>
              </div>

              <div className="carousel-scroll flex items-start gap-3.5 overflow-x-auto no-scrollbar pt-1.5 pb-1.5 -mx-4 px-4">
                {recentlyAdded.albums.map((album) => (
                  <button
                    key={album.albumId}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onNavigate({ type: 'album-detail', albumId: album.albumId });
                    }}
                    className="press-spring-card text-left shrink-0 snap-start w-[132px] group"
                  >
                    <CoverArt
                      src={album.coverUrl}
                      alt={album.title}
                      accentColor={album.accent}
                      sizeClass="w-[132px] h-[132px]"
                      roundedClass="rounded-xl"
                    />
                    <MarqueeText
                      as="p"
                      text={album.title}
                      className="text-xs font-medium mt-2 text-zinc-200 group-hover:text-white transition-colors"
                    />
                    <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                      {album.count} {album.count === 1 ? tr('nova', 'new') : tr('novas', 'new')} · {album.artist}
                    </p>
                  </button>
                ))}
              </div>
            </Reveal>
          )}

          {/* REDESCUBRA (played a lot, not in the last 30 days) */}
          {rediscover.length >= 4 && (
            <Reveal as="section" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="ui-section-title">{tr('REDESCUBRA', 'REDISCOVER')}</h2>
                  <p className="text-xs text-zinc-400 mt-0.5 truncate">
                    {tr('Você ouvia muito, mas não há mais de um mês', 'You played these a lot, but not in over a month')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onPlayTrack(rediscover[0], rediscover);
                  }}
                  className="press-spring-icon mono-cta w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  aria-label={tr('Tocar Redescubra', 'Play Rediscover')}
                >
                  <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                </button>
              </div>

              <div className="space-y-2.5">
                {rediscover.slice(0, 4).map((t) => {
                  const rowPlaying = isPlaying && currentTrackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayTrack(t, rediscover)}
                      onContextMenu={(e) => {
                        if (!onOpenTrackMenu) return;
                        e.preventDefault();
                        onOpenTrackMenu(t);
                      }}
                      className="w-full flex items-center gap-3 py-1 text-left group"
                    >
                      <CoverArt
                        src={t.coverUrl}
                        alt={t.title}
                        accentColor={t.accentColor}
                        sizeClass="w-11 h-11"
                        roundedClass="rounded-lg"
                        isPlaying={rowPlaying}
                        showEqualizer={rowPlaying}
                      />
                      <div className="min-w-0 flex-1">
                        <MarqueeText
                          as="p"
                          text={t.title}
                          className={`text-sm font-medium ${rowPlaying ? 'text-white font-semibold' : 'text-zinc-200'}`}
                        />
                        <MarqueeText as="p" text={t.artist} className="text-xs text-zinc-400" />
                      </div>
                      <span className="text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
                        {t.lastPlayedIso ? formatRelativeTimePt(t.lastPlayedIso) : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Reveal>
          )}

          {/* OUÇA AGORA (Top real genres — opens as interactive playlist) */}          {topGenreCards.length > 0 && (
            <Reveal as="section" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="ui-section-title">
                  {tr('OUÇA AGORA', 'LISTEN NOW')}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onTriggerImportFiles();
                  }}
                  className="press-spring liquid-glass-surface px-3 py-1 rounded-full text-[11px] text-white hover:bg-white/[0.12] transition-colors"
                >
                  {tr('+ Importar mais', '+ Import more')}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {topGenreCards.map((card, idx) => (
                  <div
                    key={card.genre}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      triggerHaptic('light');
                      onNavigate({
                        type: 'smart-playlist',
                        title: card.genre,
                        subtitle: tr(
                          `Seleção automática de ${card.genre} da sua biblioteca`,
                          `Automatic ${card.genre} selection from your library`
                        ),
                        trackIds: card.genreTracks.map((t) => t.id),
                        accentGradient: GENRE_GRADIENTS[idx % GENRE_GRADIENTS.length],
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNavigate({
                          type: 'smart-playlist',
                          title: card.genre,
                          subtitle: tr(
                            `Seleção automática de ${card.genre} da sua biblioteca`,
                            `Automatic ${card.genre} selection from your library`
                          ),
                          trackIds: card.genreTracks.map((t) => t.id),
                          accentGradient: GENRE_GRADIENTS[idx % GENRE_GRADIENTS.length],
                        });
                      }
                    }}
                    className={`press-spring-card theme-keep-dark liquid-glass-surface relative rounded-2xl p-3 min-h-[108px] text-left flex flex-col justify-between bg-gradient-to-br ${
                      GENRE_GRADIENTS[idx % GENRE_GRADIENTS.length]
                    } cursor-pointer`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-white truncate">{card.genre}</p>
                      <p className="text-[10px] text-white/75 mt-0.5">
                        {card.count}{' '}
                        {card.count === 1 ? tr('música', 'song') : tr('músicas', 'songs')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('light');
                        if (card.matchTrack) {
                          onPlayTrack(
                            card.matchTrack,
                            card.genreTracks.length > 0 ? card.genreTracks : undefined
                          );
                        }
                      }}
                      className="press-spring-icon liquid-glass-surface cover-accent-icon self-end w-7 h-7 rounded-full flex items-center justify-center transition-colors"
                      aria-label={tr(`Tocar ${card.genre}`, `Play ${card.genre}`)}
                    >
                      <Play className="w-3 h-3 ml-0.5" fill="currentColor" />
                    </button>
                  </div>
                ))}
              </div>
            </Reveal>
          )}
        </>
      )}
    </div>
  );
}
