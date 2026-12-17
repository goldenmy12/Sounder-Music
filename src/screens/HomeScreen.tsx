import { useState } from 'react';
import { motion } from 'motion/react';
import { FolderUp, Play, RotateCw, Settings, Upload } from 'lucide-react';
import type { FullListeningStats } from '../analytics/statsEngine';
import { ArtistPortrait } from '../components/ArtistPortrait';
import { CoverArt } from '../components/CoverArt';
import { DynamicPlaylistsCarousel } from '../components/DynamicPlaylistsCarousel';
import { ProfileIllustration } from '../components/ProfileIllustration';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { getPurpleShadeByIntensity } from '../components/SounderCharts';
import { StreakDaysDisplay } from '../components/StreakDaysDisplay';
import { formatRelativeTimePt } from '../data/musicData';
import type { DynamicPlaylist } from '../services/dynamicPlaylists';
import type { AppScreen, ListeningEvent, Track, UserPlaylist } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { springSnappy } from '../utils/motion';

interface HomeScreenProps {
  tracks: Track[];
  events: ListeningEvent[];
  stats: FullListeningStats;
  dynamicPlaylists: DynamicPlaylist[];
  savedPlaylists: UserPlaylist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onRefreshDynamicPlaylists: () => void;
  onBookmarkDynamicPlaylist: (playlist: DynamicPlaylist, coverUrl: string) => void;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
}

const GENRE_GRADIENTS = [
  'from-[#6356E5] via-[#3E32B0] to-[#1F176B]',
  'from-[#51C8B4] via-[#2F6A9A] to-[#1B1E6E]',
  'from-[#E88565] via-[#924E78] to-[#2B1C63]',
];

export function HomeScreen({
  tracks,
  events,
  stats,
  dynamicPlaylists,
  savedPlaylists,
  currentTrackId,
  isPlaying,
  onNavigate,
  onPlayTrack,
  onRefreshDynamicPlaylists,
  onBookmarkDynamicPlaylist,
  onTriggerImportFiles,
  onTriggerImportFolder,
}: HomeScreenProps) {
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
  const [mixOffset, setMixOffset] = useState(0);
  const [spinRefresh, setSpinRefresh] = useState(false);

  const dailyMixTracks =
    tracks.length > 0
      ? Array.from({ length: Math.min(4, tracks.length) }, (_, i) => {
          const ordered = stats.topTracks.length > 0 ? stats.topTracks : tracks;
          return ordered[(mixOffset + i) % ordered.length];
        })
      : [];

  const handleRefreshMix = () => {
    if (tracks.length <= 1) return;
    triggerHaptic('light');
    setSpinRefresh(true);
    setMixOffset((prev) => (prev + 2) % tracks.length);
    window.setTimeout(() => setSpinRefresh(false), 380);
  };

  const statCells = [
    { value: tracks.length, label: 'Músicas', tab: 'Músicas' as const },
    { value: stats.derivedAlbums.length, label: 'Álbuns', tab: 'Álbuns' as const },
    { value: stats.derivedArtists.length, label: 'Artistas', tab: 'Artistas' as const },
    { value: stats.uniqueGenresCount, label: 'Gêneros', tab: 'Gêneros' as const },
  ];

  // Top 3 genres from real imported tracks for "OUÇA AGORA"
  const topGenres = stats.tagCloud.slice(0, 3);

  return (
    <div className="px-4 pt-5 pb-40 space-y-7">
      {/* Top Bar: Home + Avatar + Settings */}
      <header className="flex items-center justify-between">
        <h1 className="text-[26px] font-semibold tracking-tight text-white">Home</h1>
        <div className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />
          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onNavigate({ type: 'profile', initialTab: 'Diário' });
            }}
            className="w-9 h-9 rounded-full overflow-hidden border border-white/15 shrink-0 bg-[#151524]"
            aria-label="Abrir perfil"
          >
            <ProfileIllustration className="w-full h-full scale-150 translate-y-1" />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              onNavigate({ type: 'settings' });
            }}
            className="w-9 h-9 rounded-full bg-[#171722] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors"
            aria-label="Abrir definições"
          >
            <Settings className="w-4 h-4" />
          </motion.button>
        </div>
      </header>

      {/* 4-column Real Library Stats Ribbon */}
      <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl grid grid-cols-4 divide-x divide-white/[0.06] py-2.5">
        {statCells.map((cell) => (
          <button
            key={cell.label}
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              onNavigate({ type: 'library', initialTab: cell.tab });
            }}
            className="press-spring px-2.5 py-0.5 text-left hover:bg-white/[0.02] transition-colors flex flex-col gap-0"
          >
            <p className="font-mono text-sm font-semibold leading-none text-white tabular-nums">
              {cell.value}
            </p>
            <p className="text-[11px] leading-tight text-[#7E7F96] truncate">{cell.label}</p>
          </button>
        ))}
      </div>

      {/* Giant Real Streak Section */}
      <section className="space-y-3">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onNavigate({ type: 'stats-overview' });
          }}
          className="press-spring text-left group block"
        >
          <StreakDaysDisplay days={stats.streakDays} animatedCount={false} />
          <p className="text-sm text-[#9A9BB2] mt-1">Dias ouvindo música sem parar</p>
        </button>

        {recordedDays.length > 0 && (
          <div className="carousel-scroll flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            {recordedDays.map((item) => {
              const selected = activeDateKey === item.dateKey;
              const intensity =
                item.count <= 1 || maxDayPlays <= 1
                  ? 0
                  : Math.min(1, (item.count - 1) / Math.max(1, maxDayPlays - 1));
              const dayPurple = getPurpleShadeByIntensity(intensity);
              return (
                <button
                  key={item.dateKey}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSelectedDateKey(item.dateKey);
                  }}
                  style={selected ? { backgroundColor: dayPurple } : undefined}
                  className={`press-spring px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'text-white'
                      : 'bg-[#151520] text-[#7E7F96] hover:text-white'
                  }`}
                >
                  {selected || item.isToday ? item.fullLabel : item.shortLabel}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ZERO-STATE ONBOARDING: Import User's Own Music */}
      {tracks.length === 0 ? (
        <section className="bg-[#13131C] border border-[#7C6CF6]/35 rounded-3xl p-6 space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wider text-[#7C6CF6]">
              Sua biblioteca pessoal
            </p>
            <h2 className="text-xl font-semibold text-white leading-snug">
              Importe suas músicas para começar
            </h2>
            <p className="text-xs text-[#8E8FA6] leading-relaxed">
              Adicione seus arquivos MP3, FLAC, WAV ou M4A. Lemos capas, artista, álbum, ano e gênero automaticamente para gerar suas estatísticas reais.
            </p>
          </div>

          <div className="space-y-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onTriggerImportFiles();
              }}
              className="w-full py-3.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Importar arquivos de música</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                onTriggerImportFolder();
              }}
              className="w-full py-3 rounded-full bg-[#191926] hover:bg-[#222234] border border-white/[0.06] text-[#C8C9DA] hover:text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <FolderUp className="w-4 h-4 text-[#5EE0B5]" />
              <span>Importar pasta inteira</span>
            </motion.button>
          </div>
        </section>
      ) : (
        <>
          {/* MIX DIÁRIO (Computed from user's real tracks) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold tracking-wide text-[#D7D8E5] uppercase">
                  MIX DIÁRIO
                </h2>
                <p className="text-xs text-[#7E7F96] mt-0.5">
                  Com base na sua biblioteca pessoal
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={springSnappy}
                onClick={handleRefreshMix}
                className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors shrink-0"
                aria-label="Atualizar Mix Diário"
              >
                <RotateCw
                  className={`w-4 h-4 transition-transform duration-300 ${
                    spinRefresh ? 'rotate-180 text-[#7C6CF6]' : ''
                  }`}
                />
              </motion.button>
            </div>

            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-4 flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  {dailyMixTracks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onPlayTrack(t, dailyMixTracks);
                      }}
                      className={`block text-left text-xs tracking-wide uppercase truncate w-full transition-colors ${
                        t.id === currentTrackId
                          ? 'text-[#7C6CF6] font-semibold'
                          : 'text-[#B5B6C9] hover:text-white'
                      }`}
                    >
                      {t.title}
                    </button>
                  ))}
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  transition={springSnappy}
                  onClick={() => {
                    triggerHaptic('light');
                    if (dailyMixTracks[0]) onPlayTrack(dailyMixTracks[0], dailyMixTracks);
                  }}
                  className="inline-flex items-center gap-1.5 self-start px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold transition-colors"
                >
                  <Play className="w-3.5 h-3.5" fill="currentColor" />
                  <span>Play</span>
                </motion.button>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('light');
                  if (dailyMixTracks[0]) {
                    onNavigate({ type: 'album-detail', albumId: dailyMixTracks[0].albumId });
                  }
                }}
                className="shrink-0"
                aria-label="Ver álbum do Mix Diário"
              >
                <CoverArt
                  src={dailyMixTracks[0]?.coverUrl ?? ''}
                  alt="Capa do Mix Diário"
                  accentColor={dailyMixTracks[0]?.accentColor}
                  sizeClass="w-[116px] h-[116px]"
                  roundedClass="rounded-xl"
                  isPlaying={isPlaying && dailyMixTracks.some((t) => t.id === currentTrackId)}
                  showEqualizer
                />
              </motion.button>
            </div>
          </section>

          {/* PLAYLIST DA CASA — Dynamic Offline-First Editorial Carousel */}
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

          {/* ÚLTIMAS FAIXAS (Real Listening Events) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                ÚLTIMAS FAIXAS
              </h2>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onNavigate({ type: 'profile', initialTab: 'Histórico' });
                }}
                className="press-spring px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white transition-colors"
              >
                Ver tudo
              </button>
            </div>

            {events.length === 0 ? (
              <div className="bg-[#13131C] border border-white/[0.04] rounded-2xl p-4 flex items-center justify-between gap-3">
                <p className="text-xs text-[#8E8FA6]">
                  Dê play em uma faixa para registrar suas reproduções recentes.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    if (tracks[0]) onPlayTrack(tracks[0]);
                  }}
                  className="press-spring px-3.5 py-1.5 rounded-full bg-[#7C6CF6] text-white text-xs font-medium shrink-0"
                >
                  Ouvir agora
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {events.slice(0, 3).map((ev) => {
                  const matched = tracks.find((t) => t.id === ev.trackId);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        if (matched) onPlayTrack(matched);
                      }}
                      className="press-spring-card w-full flex items-center gap-3 py-1 text-left group"
                    >
                      <CoverArt
                        src={matched?.coverUrl ?? ''}
                        alt={ev.title}
                        accentColor={matched?.accentColor}
                        sizeClass="w-11 h-11"
                        roundedClass="rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white group-hover:text-[#7C6CF6] transition-colors truncate">
                          {ev.title}
                        </p>
                        <p className="text-xs text-[#7E7F96] truncate">{ev.album}</p>
                      </div>
                      <span className="text-[11px] text-[#6F7085] whitespace-nowrap shrink-0">
                        {formatRelativeTimePt(ev.playedAtIso)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* ARTISTAS RECENTES */}
          {stats.derivedArtists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                  ARTISTAS RECENTES
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onNavigate({ type: 'library', initialTab: 'Artistas' });
                  }}
                  className="press-spring px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white transition-colors"
                >
                  Ver tudo
                </button>
              </div>

              <div className="carousel-scroll flex items-start gap-4 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                {stats.derivedArtists.slice(0, 6).map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onNavigate({ type: 'artist-detail', artistId: artist.id });
                    }}
                    className="press-spring-card flex flex-col items-center gap-2 shrink-0 w-[96px] snap-start group"
                  >
                    <ArtistPortrait
                      artistName={artist.name}
                      sizeClass="w-[92px] h-[92px]"
                      roundedClass="rounded-full"
                    />
                    <span className="text-xs font-medium text-[#E4E5F0] truncate w-full text-center">
                      {artist.name}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* ÁLBUNS RECENTES */}
          {stats.derivedAlbums.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                  ÁLBUNS RECENTES
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onNavigate({ type: 'library', initialTab: 'Álbuns' });
                  }}
                  className="press-spring px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white transition-colors"
                >
                  Ver tudo
                </button>
              </div>

              <div className="carousel-scroll flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                {stats.derivedAlbums.slice(0, 6).map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onNavigate({ type: 'album-detail', albumId: album.id });
                    }}
                    className="press-spring-card text-left shrink-0 w-[132px] snap-start group"
                  >
                    <CoverArt
                      src={album.coverUrl}
                      alt={album.title}
                      sizeClass="w-[132px] h-[132px]"
                      roundedClass="rounded-xl"
                    />
                    <p className="text-xs font-medium text-white truncate mt-2 group-hover:text-[#7C6CF6] transition-colors">
                      {album.title}
                    </p>
                    <p className="text-[11px] text-[#7E7F96] truncate mt-0.5">{album.artist}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* OUÇA AGORA (Top real genres) */}
          {topGenres.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                  OUÇA AGORA
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onTriggerImportFiles();
                  }}
                  className="press-spring px-3 py-1 rounded-full bg-[#171722] text-[11px] text-[#7C6CF6] hover:text-white transition-colors"
                >
                  + Importar mais
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {topGenres.map((tag, idx) => {
                  const genreTracks = tracks.filter((t) => t.genre === tag.genre);
                  const matchTrack = genreTracks[0] ?? tracks[0];
                  const genreTrackCount = genreTracks.length;
                  return (
                    <motion.button
                      key={tag.genre}
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={springSnappy}
                      onClick={() => {
                        triggerHaptic('light');
                        if (matchTrack) {
                          onPlayTrack(matchTrack, genreTracks.length > 0 ? genreTracks : undefined);
                        }
                      }}
                      className={`theme-keep-dark relative rounded-2xl p-3 min-h-[108px] text-left flex flex-col justify-between bg-gradient-to-br ${
                        GENRE_GRADIENTS[idx % GENRE_GRADIENTS.length]
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold text-white truncate">{tag.genre}</p>
                        <p className="text-[10px] text-white/75 mt-0.5">
                          {genreTrackCount} {genreTrackCount === 1 ? 'música' : 'músicas'}
                        </p>
                      </div>
                      <div className="self-end w-7 h-7 rounded-full bg-white/20 flex items-center justify-center text-white">
                        <Play className="w-3 h-3 ml-0.5" fill="currentColor" />
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
