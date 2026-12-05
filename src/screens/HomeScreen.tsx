import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUp,
  Check,
  Clock,
  FolderUp,
  History,
  Play,
  RotateCw,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { FullListeningStats } from '../analytics/statsEngine';
import { ArtistPortrait } from '../components/ArtistPortrait';
import { CoverArt } from '../components/CoverArt';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { getPurpleShadeByIntensity } from '../components/SounderCharts';
import { formatRelativeTimePt, USER_PROFILE_DATA } from '../data/musicData';
import type { AppScreen, ListeningEvent, Track, UserPlaylist } from '../types/music';
import { PlaylistCollage } from './PlaylistDetailScreen';

interface HomeScreenProps {
  tracks: Track[];
  events: ListeningEvent[];
  stats: FullListeningStats;
  currentTrackId: string | null;
  isPlaying: boolean;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onCreatePlaylist: (name: string, trackIds: string[]) => UserPlaylist;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
}

interface ProceduralPlaylistCard {
  id: 'time-of-day' | 'long-unheard' | 'never-heard';
  badge: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  gradientClass: string;
  accentTextClass: string;
  icon: 'clock' | 'history' | 'sparkles';
}

function seededScore(id: string, seed: number): number {
  let hash = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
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
  currentTrackId,
  isPlaying,
  onNavigate,
  onPlayTrack,
  onCreatePlaylist,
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
  const [procSeed, setProcSeed] = useState(0);
  const [spinProc, setSpinProc] = useState(false);
  const [savedProcIds, setSavedProcIds] = useState<Record<string, string>>({});

  const dailyMixTracks =
    tracks.length > 0
      ? Array.from({ length: Math.min(4, tracks.length) }, (_, i) => {
          const ordered = stats.topTracks.length > 0 ? stats.topTracks : tracks;
          return ordered[(mixOffset + i) % ordered.length];
        })
      : [];

  const handleRefreshMix = () => {
    if (tracks.length <= 1) return;
    setSpinRefresh(true);
    setMixOffset((prev) => (prev + 2) % tracks.length);
    window.setTimeout(() => setSpinRefresh(false), 380);
  };

  const handleRefreshProcedural = () => {
    if (tracks.length <= 1) return;
    setSpinProc(true);
    setProcSeed((prev) => prev + 1);
    setSavedProcIds({});
    window.setTimeout(() => setSpinProc(false), 380);
  };

  const proceduralPlaylists = useMemo<ProceduralPlaylistCard[]>(() => {
    if (tracks.length === 0) return [];
    const cards: ProceduralPlaylistCard[] = [];
    const maxTracks = Math.min(10, tracks.length);

    // 1) Suggested playlist for the current time of day based on listening history around this hour
    const nowHour = new Date().getHours();
    const hourStr = String(nowHour).padStart(2, '0');
    const hourWindowTrackPlays = new Map<string, number>();
    const hourWindowGenrePlays = new Map<string, number>();
    let windowEventCount = 0;

    for (const ev of events) {
      const evDate = new Date(ev.playedAtIso);
      if (Number.isNaN(evDate.getTime())) continue;
      const evHour = evDate.getHours();
      const diff = Math.abs(evHour - nowHour);
      const circularDiff = Math.min(diff, 24 - diff);
      if (circularDiff <= 2) {
        windowEventCount += 1;
        hourWindowTrackPlays.set(ev.trackId, (hourWindowTrackPlays.get(ev.trackId) ?? 0) + 1);
        hourWindowGenrePlays.set(ev.genre, (hourWindowGenrePlays.get(ev.genre) ?? 0) + 1);
      }
    }

    const hourTitle =
      nowHour >= 5 && nowHour <= 11
        ? `Trilha da manhã · ${hourStr}h`
        : nowHour >= 12 && nowHour <= 17
          ? `Ritmo da tarde · ${hourStr}h`
          : nowHour >= 18 && nowHour <= 22
            ? `Para ouvir às ${hourStr}h`
            : `Madrugada · ${hourStr}h`;

    const hourScoredTracks = [...tracks]
      .sort((a, b) => {
        const jitterA = seededScore(a.id, procSeed + 11) * 1.4;
        const jitterB = seededScore(b.id, procSeed + 11) * 1.4;
        if (windowEventCount > 0) {
          const scoreA =
            (hourWindowTrackPlays.get(a.id) ?? 0) * 6 +
            (hourWindowGenrePlays.get(a.genre) ?? 0) * 2 +
            jitterA;
          const scoreB =
            (hourWindowTrackPlays.get(b.id) ?? 0) * 6 +
            (hourWindowGenrePlays.get(b.genre) ?? 0) * 2 +
            jitterB;
          return scoreB - scoreA;
        }
        // Fallback by time-of-day audio profile when no events were recorded in this hour window yet
        const moodScore = (t: Track) => {
          const p = t.audioProfile;
          if (nowHour >= 5 && nowHour <= 11) return p.humor * 0.6 + p.energia * 0.4;
          if (nowHour >= 12 && nowHour <= 17) return p.energia * 0.6 + p.dancabilidade * 0.4;
          if (nowHour >= 18 && nowHour <= 22) return p.humor * 0.5 + p.repeticao * 0.5;
          return (100 - p.energia) * 0.6 + p.descoberta * 0.4;
        };
        return moodScore(b) + jitterB * 18 - (moodScore(a) + jitterA * 18);
      })
      .slice(0, maxTracks);

    cards.push({
      id: 'time-of-day',
      badge: `Horário · ${hourStr}h`,
      title: hourTitle,
      subtitle:
        windowEventCount > 0
          ? 'Baseado no que você mais ouve nesse horário'
          : `Selecionada para o clima das ${hourStr}h`,
      tracks: hourScoredTracks,
      gradientClass: 'from-[#2A256A] via-[#191834] to-[#12121B]',
      accentTextClass: 'text-[#A99CFF]',
      icon: 'clock',
    });

    // 2) Tracks not listened to in a long time (oldest lastPlayedIso among played tracks)
    const playedTracks = tracks.filter((t) => t.plays > 0);
    if (playedTracks.length > 0) {
      const sortedOldestPlayed = [...playedTracks].sort((a, b) => {
        const timeA = a.lastPlayedIso ? new Date(a.lastPlayedIso).getTime() : 0;
        const timeB = b.lastPlayedIso ? new Date(b.lastPlayedIso).getTime() : 0;
        if (timeA !== timeB) return timeA - timeB;
        return seededScore(a.id, procSeed + 23) - seededScore(b.id, procSeed + 23);
      });
      const rotation =
        sortedOldestPlayed.length > 3
          ? (procSeed * 2) % Math.max(1, sortedOldestPlayed.length - 2)
          : 0;
      const rotated = [
        ...sortedOldestPlayed.slice(rotation),
        ...sortedOldestPlayed.slice(0, rotation),
      ].slice(0, maxTracks);
      const oldestRef = rotated[0]?.lastPlayedIso;

      cards.push({
        id: 'long-unheard',
        badge: 'Redescoberta',
        title: 'Faz tempo que não ouve',
        subtitle: oldestRef
          ? `Sem ouvir desde ${formatRelativeTimePt(oldestRef)}`
          : 'Faixas paradas há mais tempo na biblioteca',
        tracks: rotated,
        gradientClass: 'from-[#1B3A39] via-[#132227] to-[#12121B]',
        accentTextClass: 'text-[#6FE7C2]',
        icon: 'history',
      });
    } else {
      const oldestAdded = [...tracks]
        .sort((a, b) => {
          const timeA = new Date(a.addedAtIso).getTime() || 0;
          const timeB = new Date(b.addedAtIso).getTime() || 0;
          if (timeA !== timeB) return timeA - timeB;
          return seededScore(a.id, procSeed + 29) - seededScore(b.id, procSeed + 29);
        })
        .slice(0, maxTracks);

      cards.push({
        id: 'long-unheard',
        badge: 'Redescoberta',
        title: 'Faz tempo que não ouve',
        subtitle: 'Faixas mais antigas da sua biblioteca',
        tracks: oldestAdded,
        gradientClass: 'from-[#1B3A39] via-[#132227] to-[#12121B]',
        accentTextClass: 'text-[#6FE7C2]',
        icon: 'history',
      });
    }

    // 3) Tracks never listened to yet (plays === 0), or least-played if all tracks have plays
    const unplayedTracks = tracks.filter((t) => t.plays === 0);
    if (unplayedTracks.length > 0) {
      const pickedUnplayed = [...unplayedTracks]
        .sort(
          (a, b) => seededScore(a.id, procSeed + 41) - seededScore(b.id, procSeed + 41)
        )
        .slice(0, maxTracks);

      cards.push({
        id: 'never-heard',
        badge: 'Inéditas',
        title: 'Ainda não ouviu',
        subtitle: `${unplayedTracks.length} ${
          unplayedTracks.length === 1 ? 'faixa esperando' : 'faixas esperando'
        } o primeiro play`,
        tracks: pickedUnplayed,
        gradientClass: 'from-[#47243C] via-[#231728] to-[#12121B]',
        accentTextClass: 'text-[#F39686]',
        icon: 'sparkles',
      });
    } else {
      const leastPlayed = [...tracks]
        .sort((a, b) => {
          if (a.plays !== b.plays) return a.plays - b.plays;
          return seededScore(a.id, procSeed + 53) - seededScore(b.id, procSeed + 53);
        })
        .slice(0, maxTracks);

      cards.push({
        id: 'never-heard',
        badge: 'Explorar',
        title: 'Pouco exploradas',
        subtitle: 'Suas faixas com menos reproduções',
        tracks: leastPlayed,
        gradientClass: 'from-[#47243C] via-[#231728] to-[#12121B]',
        accentTextClass: 'text-[#F39686]',
        icon: 'sparkles',
      });
    }

    return cards;
  }, [tracks, events, procSeed]);

  const statCells = [
    { value: tracks.length, label: 'Músicas', tab: 'Músicas' as const },
    { value: stats.derivedAlbums.length, label: 'Álbuns', tab: 'Álbuns' as const },
    { value: stats.derivedArtists.length, label: 'Artistas', tab: 'Artistas' as const },
    { value: stats.uniqueGenresCount, label: 'Gêneros', tab: 'Gêneros' as const },
  ];

  // Top 3 genres from real imported tracks for "OUÇA AGORA"
  const topGenres = stats.tagCloud.slice(0, 3);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="px-4 pt-5 pb-40 space-y-7"
    >
      {/* Top Bar: Home + Avatar + Settings */}
      <header className="flex items-center justify-between">
        <h1 className="text-[26px] font-semibold tracking-tight text-white">Home</h1>
        <div className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => onNavigate({ type: 'profile', initialTab: 'Diário' })}
            className="w-9 h-9 rounded-full overflow-hidden border border-white/15 shrink-0 active:scale-95 transition-transform"
            aria-label="Abrir perfil"
          >
            <img
              src={USER_PROFILE_DATA.avatarUrl}
              alt={USER_PROFILE_DATA.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'settings' })}
            className="w-9 h-9 rounded-full bg-[#171722] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white active:scale-95 transition-all"
            aria-label="Abrir definições"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 4-column Real Library Stats Ribbon */}
      <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl grid grid-cols-4 divide-x divide-white/[0.06] py-2.5">
        {statCells.map((cell) => (
          <button
            key={cell.label}
            type="button"
            onClick={() => onNavigate({ type: 'library', initialTab: cell.tab })}
            className="px-2.5 py-0.5 text-left hover:bg-white/[0.02] transition-colors flex flex-col gap-0"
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
          onClick={() => onNavigate({ type: 'stats-overview' })}
          className="text-left group block"
        >
          <div className="flex items-start gap-1">
            <span className="font-mono text-[56px] leading-none font-medium tracking-tight text-white tabular-nums group-hover:text-[#A497FF] transition-colors">
              {stats.streakDays}
            </span>
            <ArrowUp className="w-6 h-6 text-[#7C6CF6] mt-1" strokeWidth={2.5} />
          </div>
          <p className="text-sm text-[#9A9BB2] mt-1">Dias ouvindo música sem parar</p>
        </button>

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
                <button
                  key={item.dateKey}
                  type="button"
                  onClick={() => setSelectedDateKey(item.dateKey)}
                  style={selected ? { backgroundColor: dayPurple } : undefined}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
            <button
              type="button"
              onClick={onTriggerImportFiles}
              className="w-full py-3.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
            >
              <Upload className="w-4 h-4" />
              <span>Importar arquivos de música</span>
            </button>

            <button
              type="button"
              onClick={onTriggerImportFolder}
              className="w-full py-3 rounded-full bg-[#191926] hover:bg-[#222234] border border-white/[0.06] text-[#C8C9DA] hover:text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <FolderUp className="w-4 h-4 text-[#5EE0B5]" />
              <span>Importar pasta inteira</span>
            </button>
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
              <button
                type="button"
                onClick={handleRefreshMix}
                className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors shrink-0"
                aria-label="Atualizar Mix Diário"
              >
                <RotateCw
                  className={`w-4 h-4 transition-transform duration-300 ${
                    spinRefresh ? 'rotate-180 text-[#7C6CF6]' : ''
                  }`}
                />
              </button>
            </div>

            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-4 flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  {dailyMixTracks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayTrack(t, dailyMixTracks)}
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

                <button
                  type="button"
                  onClick={() =>
                    dailyMixTracks[0] && onPlayTrack(dailyMixTracks[0], dailyMixTracks)
                  }
                  className="inline-flex items-center gap-1.5 self-start px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold transition-colors active:scale-95"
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
              </button>
            </div>
          </section>

          {/* PLAYLISTS PARA VOCÊ (Geradas proceduralmente com base no histórico e biblioteca) */}
          {proceduralPlaylists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                    PLAYLISTS PARA VOCÊ
                  </h2>
                  <p className="text-[11px] text-[#73748B] mt-0.5">
                    Geradas automaticamente com seus hábitos
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshProcedural}
                  className="w-8 h-8 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors shrink-0"
                  aria-label="Gerar novas playlists sugeridas"
                >
                  <RotateCw
                    className={`w-3.5 h-3.5 transition-transform duration-300 ${
                      spinProc ? 'rotate-180 text-[#7C6CF6]' : ''
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
                {proceduralPlaylists.map((pl) => {
                  const savedPlaylistId = savedProcIds[pl.id];
                  const isActiveCard =
                    currentTrackId !== null &&
                    pl.tracks.some((t) => t.id === currentTrackId);

                  return (
                    <div
                      key={pl.id}
                      className={`w-[254px] shrink-0 rounded-[22px] p-3.5 bg-gradient-to-br ${pl.gradientClass} border border-white/[0.07] flex flex-col justify-between gap-3`}
                    >
                      {/* Top Badge + Save button */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${pl.accentTextClass}`}
                        >
                          {pl.icon === 'clock' && <Clock className="w-3.5 h-3.5" />}
                          {pl.icon === 'history' && <History className="w-3.5 h-3.5" />}
                          {pl.icon === 'sparkles' && <Sparkles className="w-3.5 h-3.5" />}
                          <span>{pl.badge}</span>
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            if (savedPlaylistId) {
                              onNavigate({
                                type: 'playlist-detail',
                                playlistId: savedPlaylistId,
                              });
                              return;
                            }
                            const created = onCreatePlaylist(
                              pl.title,
                              pl.tracks.map((t) => t.id)
                            );
                            setSavedProcIds((prev) => ({ ...prev, [pl.id]: created.id }));
                          }}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-medium inline-flex items-center gap-1 transition-colors ${
                            savedPlaylistId
                              ? 'bg-[#5EE0B5]/20 text-[#5EE0B5]'
                              : 'bg-black/35 text-white/85 hover:bg-black/55'
                          }`}
                        >
                          {savedPlaylistId ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Ver salva</span>
                            </>
                          ) : (
                            <span>Salvar</span>
                          )}
                        </button>
                      </div>

                      {/* Collage + Title + Subtitle */}
                      <div className="flex items-center gap-3">
                        <PlaylistCollage
                          tracks={pl.tracks}
                          className="w-[62px] h-[62px] rounded-xl shrink-0 border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-[14px] font-semibold text-white leading-snug line-clamp-1">
                            {pl.title}
                          </h3>
                          <p className="text-[11px] text-white/70 leading-snug line-clamp-2 mt-0.5">
                            {pl.subtitle}
                          </p>
                          <p className="text-[10px] font-mono text-white/50 mt-1 tabular-nums">
                            {pl.tracks.length}{' '}
                            {pl.tracks.length === 1 ? 'música' : 'músicas'}
                          </p>
                        </div>
                      </div>

                      {/* Track preview + Play CTA */}
                      <div className="flex items-end justify-between gap-2 pt-0.5 border-t border-white/[0.06]">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {pl.tracks.slice(0, 2).map((t) => (
                            <p
                              key={t.id}
                              className={`text-[11px] truncate ${
                                t.id === currentTrackId
                                  ? 'text-[#A99CFF] font-medium'
                                  : 'text-white/60'
                              }`}
                            >
                              {t.title}
                            </p>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => pl.tracks[0] && onPlayTrack(pl.tracks[0], pl.tracks)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 transition-colors active:scale-95 ${
                            isActiveCard && isPlaying
                              ? 'bg-white text-[#12121B]'
                              : 'bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white'
                          }`}
                          aria-label={`Tocar ${pl.title}`}
                        >
                          <Play className="w-3 h-3" fill="currentColor" />
                          <span>Tocar</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* ÚLTIMAS FAIXAS (Real Listening Events) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
                ÚLTIMAS FAIXAS
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ type: 'profile', initialTab: 'Histórico' })}
                className="px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white transition-colors"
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
                  onClick={() => tracks[0] && onPlayTrack(tracks[0])}
                  className="px-3.5 py-1.5 rounded-full bg-[#7C6CF6] text-white text-xs font-medium shrink-0"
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
                      onClick={() => matched && onPlayTrack(matched)}
                      className="w-full flex items-center gap-3 py-1 text-left group"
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
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Artistas' })}
                  className="px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white transition-colors"
                >
                  Ver tudo
                </button>
              </div>

              <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                {stats.derivedArtists.slice(0, 6).map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => onNavigate({ type: 'artist-detail', artistId: artist.id })}
                    className="flex flex-col items-center gap-2 shrink-0 w-[96px] group"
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
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Álbuns' })}
                  className="px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white transition-colors"
                >
                  Ver tudo
                </button>
              </div>

              <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                {stats.derivedAlbums.slice(0, 6).map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => onNavigate({ type: 'album-detail', albumId: album.id })}
                    className="text-left shrink-0 w-[132px] group"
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
                  onClick={onTriggerImportFiles}
                  className="px-3 py-1 rounded-full bg-[#171722] text-[11px] text-[#7C6CF6] hover:text-white transition-colors"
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
                    <button
                      key={tag.genre}
                      type="button"
                      onClick={() =>
                        matchTrack &&
                        onPlayTrack(matchTrack, genreTracks.length > 0 ? genreTracks : undefined)
                      }
                      className={`relative rounded-2xl p-3 min-h-[108px] text-left flex flex-col justify-between bg-gradient-to-br ${
                        GENRE_GRADIENTS[idx % GENRE_GRADIENTS.length]
                      } active:scale-[0.98] transition-transform`}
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
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </motion.div>
  );
}
