import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  Info,
  MoreHorizontal,
  Play,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { buildTimelineForEvents } from '../analytics/statsEngine';
import { BottomSheet, PopoverMenu } from '../components/AnimatedOverlays';
import { CoverArt } from '../components/CoverArt';
import {
  AlbumDonutChart,
  AnimatedNumber,
  MusicalRadarChart,
  PeakHourClockChart,
  TimelineBarChart,
} from '../components/SounderCharts';
import { formatDuration, formatRelativeTimePt, toLocalDateKey } from '../data/musicData';
import type { DynamicPlaylist } from '../services/dynamicPlaylists';
import type {
  AppScreen,
  AudioProfile,
  ListeningEvent,
  Track,
  UserPlaylist,
} from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { EASE_IOS, iconPopKeyframes, springSnappy } from '../utils/motion';

interface PlaylistDetailScreenProps {
  playlist: UserPlaylist | null;
  dynamicPlaylist?: DynamicPlaylist | null;
  isDynamicSaved?: boolean;
  allTracks: Track[];
  events: ListeningEvent[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onNavigate: (screen: AppScreen) => void;
  onUpdatePlaylistTracks: (playlistId: string, trackIds: string[]) => void;
  onRenamePlaylist: (playlistId: string, name: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onBookmarkDynamic?: (dynamicPl: DynamicPlaylist, coverUrl: string) => void;
}

export function PlaylistCollage({
  tracks,
  className = 'w-full aspect-square',
}: {
  tracks: Track[];
  className?: string;
}) {
  const covers = useMemo(() => {
    const unique: Track[] = [];
    const seen = new Set<string>();
    for (const t of tracks) {
      const key = t.coverUrl || t.albumId;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(t);
      }
      if (unique.length >= 4) break;
    }
    while (unique.length < 4 && tracks.length > 0) {
      unique.push(tracks[unique.length % tracks.length]);
    }
    return unique;
  }, [tracks]);

  return (
    <div className={`relative overflow-hidden bg-[#0E0F17] ${className}`}>
      {covers.length === 0 ? (
        <div className="w-full h-full bg-gradient-to-br from-[#2B2560] via-[#171726] to-[#0D0D14] flex items-center justify-center">
          <div className="grid grid-cols-2 gap-1.5 -rotate-12 opacity-40">
            <div className="w-12 h-12 rounded-xl bg-[#7C6CF6]/50" />
            <div className="w-12 h-12 rounded-xl bg-[#5EE0B5]/40" />
            <div className="w-12 h-12 rounded-xl bg-[#E87564]/40" />
            <div className="w-12 h-12 rounded-xl bg-[#7C6CF6]/30" />
          </div>
        </div>
      ) : (
        <div className="w-full h-full grid grid-cols-2 gap-1.5 p-1 -rotate-12 scale-[1.22]">
          {covers.slice(0, 4).map((trk, idx) => (
            <div
              key={`${trk.id}-${idx}`}
              className="w-full h-full rounded-[10px] overflow-hidden bg-[#181924] shadow-md"
            >
              <CoverArt
                src={trk.coverUrl}
                alt={trk.title}
                accentColor={trk.accentColor}
                sizeClass="w-full h-full"
                roundedClass="rounded-[10px]"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PlaylistDetailScreen({
  playlist,
  dynamicPlaylist = null,
  isDynamicSaved = false,
  allTracks,
  events,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayTrack,
  onNavigate,
  onUpdatePlaylistTracks,
  onRenamePlaylist,
  onDeletePlaylist,
  onBookmarkDynamic,
}: PlaylistDetailScreenProps) {
  const isDynamicMode = Boolean(dynamicPlaylist && !playlist);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addingModalOpen, setAddingModalOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(playlist?.name ?? dynamicPlaylist?.title ?? '');
  const [sectionView, setSectionView] = useState<'Músicas' | 'Stats'>('Músicas');
  const [bookmarkPop, setBookmarkPop] = useState(0);

  const activeName = playlist?.name ?? dynamicPlaylist?.title ?? '';
  const activeTrackIds = useMemo(
    () => playlist?.trackIds ?? dynamicPlaylist?.trackIds ?? [],
    [playlist, dynamicPlaylist]
  );
  const activeReasonText = playlist?.reasonText ?? dynamicPlaylist?.reasonText;
  const activeCreatedLabel = playlist?.createdAtLabel ?? 'Sugestão da casa · Hoje';

  const playlistTracks = useMemo(() => {
    const byId = new Map(allTracks.map((t) => [t.id, t]));
    return activeTrackIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [activeTrackIds, allTracks]);

  const featuredCoverUrl = useMemo(() => {
    if (playlist?.coverUrl) return playlist.coverUrl;
    if (dynamicPlaylist) {
      const cov = allTracks.find((t) => t.id === dynamicPlaylist.coverTrackId);
      if (cov?.coverUrl) return cov.coverUrl;
    }
    return playlistTracks.find((t) => Boolean(t.coverUrl))?.coverUrl ?? '';
  }, [playlist?.coverUrl, dynamicPlaylist, allTracks, playlistTracks]);

  const playlistTrackIdSet = useMemo(
    () => new Set(playlistTracks.map((t) => t.id)),
    [playlistTracks]
  );

  const playlistEvents = useMemo(
    () => events.filter((ev) => playlistTrackIdSet.has(ev.trackId)),
    [events, playlistTrackIdSet]
  );

  const totalSec = useMemo(
    () => playlistTracks.reduce((sum, t) => sum + t.durationSec, 0),
    [playlistTracks]
  );

  const totalPlays = useMemo(
    () => playlistTracks.reduce((sum, t) => sum + t.plays, 0),
    [playlistTracks]
  );

  const totalListenedMinutes = useMemo(() => {
    const evSec = playlistEvents.reduce((s, e) => s + e.listenedSec, 0);
    if (evSec > 0) return Math.max(1, Math.round(evSec / 60));
    const approxSec = playlistTracks.reduce((s, t) => s + t.plays * t.durationSec, 0);
    return approxSec > 0 ? Math.max(1, Math.round(approxSec / 60)) : 0;
  }, [playlistEvents, playlistTracks]);

  const lastPlayedLabel = useMemo(() => {
    if (playlistEvents.length > 0) {
      return formatRelativeTimePt(playlistEvents[0].playedAtIso);
    }
    const latestTrackIso = playlistTracks
      .map((t) => t.lastPlayedIso)
      .filter((x): x is string => Boolean(x))
      .sort()
      .reverse()[0];
    return latestTrackIso ? formatRelativeTimePt(latestTrackIso) : 'Nunca';
  }, [playlistEvents, playlistTracks]);

  const timelineByFilter = useMemo(
    () => buildTimelineForEvents(playlistEvents),
    [playlistEvents]
  );

  const peakData = useMemo(() => {
    const hourlyCounts = new Array<number>(24).fill(0);
    const activeDates = new Set<string>();

    playlistEvents.forEach((ev) => {
      const dt = new Date(ev.playedAtIso);
      const h = dt.getHours();
      if (h >= 0 && h < 24) hourlyCounts[h] += 1;
      activeDates.add(toLocalDateKey(dt));
    });

    const maxCount = Math.max(...hourlyCounts);
    const peakHour = maxCount > 0 ? hourlyCounts.indexOf(maxCount) : null;
    const avgPerDay =
      playlistEvents.length > 0
        ? Math.max(1, Math.round(playlistEvents.length / Math.max(1, activeDates.size)))
        : 0;

    const pName = activeName || 'esta playlist';
    let insight = `Toque as faixas de "${pName}" para revelar em quais horas do dia essa playlist mais acompanha você.`;
    if (peakHour !== null) {
      const hFmt = `${String(peakHour).padStart(2, '0')}h`;
      if (peakHour >= 0 && peakHour <= 5) {
        insight = `Trilha de madrugada: às ${hFmt}, "${pName}" assume o comando das suas sessões silenciosas.`;
      } else if (peakHour >= 6 && peakHour <= 11) {
        insight = `Ritual da manhã: às ${hFmt} é quando "${pName}" mais embala o começo do seu dia.`;
      } else if (peakHour >= 12 && peakHour <= 17) {
        insight = `Companhia da tarde: o pico às ${hFmt} mostra que "${pName}" mantém seu ritmo ativo.`;
      } else {
        insight = `Clima noturno: às ${hFmt} você volta para "${pName}" com mais intensidade.`;
      }
    }

    return { hourlyCounts, peakHour, avgPerDay, insight };
  }, [playlistEvents, activeName]);

  const radarData = useMemo(() => {
    if (playlistTracks.length === 0) {
      return {
        profile: { repeticao: 0, humor: 0, energia: 0, dancabilidade: 0, descoberta: 0 } as AudioProfile,
        traits: ['Playlist vazia'],
        insight: 'Adicione músicas à playlist para analisar o perfil sonoro dela.',
      };
    }

    const totalWeight = playlistTracks.reduce((s, t) => s + Math.max(1, t.plays), 0);
    const avg = (key: keyof AudioProfile) =>
      Math.round(
        playlistTracks.reduce((s, t) => s + t.audioProfile[key] * Math.max(1, t.plays), 0) /
          Math.max(1, totalWeight)
      );

    const uniqueArtists = new Set(playlistTracks.map((t) => t.artistId)).size;
    const repeatScore =
      totalPlays > 0
        ? Math.min(96, Math.round((totalPlays / Math.max(1, playlistTracks.length)) * 22 + 28))
        : 20;

    const profile: AudioProfile = {
      repeticao: repeatScore,
      humor: avg('humor'),
      energia: avg('energia'),
      dancabilidade: avg('dancabilidade'),
      descoberta: Math.min(95, Math.round((uniqueArtists / Math.max(1, playlistTracks.length)) * 80 + 18)),
    };

    const traits: string[] = [];
    if (profile.energia >= 68) traits.push('Energética');
    else if (profile.energia <= 52) traits.push('Introspectiva');
    else traits.push('Equilibrada');

    if (profile.dancabilidade >= 66) traits.push('Groove');
    else traits.push('Atmosférica');

    if (uniqueArtists >= 3) traits.push('Variada');
    else traits.push('Focada');

    const insight =
      totalPlays === 0
        ? `Esta playlist reúne ${playlistTracks.length} faixas de ${uniqueArtists} ${
            uniqueArtists === 1 ? 'artista' : 'artistas'
          } — dê play para refinar as métricas.`
        : `Com ${totalPlays} reproduções em ${playlistTracks.length} faixas, "${activeName}" combina ${traits
            .map((t) => t.toLowerCase())
            .join(', ')} em uma identidade bem definida.`;

    return { profile, traits, insight };
  }, [playlistTracks, totalPlays, activeName]);

  const donutData = useMemo(() => {
    const artistMap = new Map<string, number>();
    playlistTracks.forEach((t) => {
      const weight = totalPlays > 0 ? t.plays : 1;
      if (weight > 0) {
        artistMap.set(t.artist, (artistMap.get(t.artist) ?? 0) + weight);
      }
    });
    const sorted = Array.from(artistMap.entries()).sort((a, b) => b[1] - a[1]);
    const denom = sorted.reduce((s, [, v]) => s + v, 0) || 1;
    const colors = ['#E87564', '#5EE0B5', '#7C6CF6'];
    const segments = sorted.slice(0, 3).map(([label, val], idx) => ({
      label,
      pct: Math.max(1, Math.round((val / denom) * 100)),
      color: colors[idx % colors.length],
    }));
    return { total: totalPlays > 0 ? totalPlays : playlistTracks.length, segments };
  }, [playlistTracks, totalPlays]);

  if (!playlist && !dynamicPlaylist) {
    return (
      <div className="px-4 pt-6 pb-36 space-y-4">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          className="inline-flex items-center gap-2 text-sm text-[#9A9BB2] hover:text-white"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Voltar</span>
        </button>
        <p className="text-sm text-[#8E8FA6]">Playlist não encontrada.</p>
      </div>
    );
  }

  const handleToggleTrackInPlaylist = (trackId: string) => {
    if (!playlist) return;
    triggerHaptic('selection');
    const exists = playlist.trackIds.includes(trackId);
    const next = exists
      ? playlist.trackIds.filter((id) => id !== trackId)
      : [...playlist.trackIds, trackId];
    onUpdatePlaylistTracks(playlist.id, next);
  };

  const handlePlayShuffle = () => {
    if (playlistTracks.length === 0) return;
    triggerHaptic('light');
    const shuffled = [...playlistTracks].sort(() => Math.random() - 0.5);
    onPlayTrack(shuffled[0], shuffled);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_IOS }}
      className="px-4 pt-5 pb-40 space-y-6"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between relative">
        <motion.button
          type="button"
          whileTap={{ scale: 0.93 }}
          transition={springSnappy}
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          className="inline-flex items-center gap-2.5 text-white hover:text-[#9688FF] transition-colors"
        >
          <span className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <span className="text-lg font-medium">Voltar</span>
        </motion.button>

        {playlist ? (
          <div className="relative">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                setMenuOpen((o) => !o);
              }}
              className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
              aria-label="Opções da playlist"
            >
              <MoreHorizontal className="w-4 h-4" />
            </motion.button>

            <PopoverMenu open={menuOpen} onClose={() => setMenuOpen(false)}>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMenuOpen(false);
                  setAddingModalOpen(true);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
              >
                <Plus className="w-3.5 h-3.5 text-[#7C6CF6]" />
                <span>Adicionar / remover faixas</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMenuOpen(false);
                  setDraftName(playlist.name);
                  setRenaming(true);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.06]"
              >
                Renomear playlist
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  setMenuOpen(false);
                  onDeletePlaylist(playlist.id);
                  onBack();
                }}
                className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-[#E87564] hover:bg-white/[0.06] flex items-center gap-2.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Excluir playlist</span>
              </button>
            </PopoverMenu>
          </div>
        ) : (
          <span className="px-3 py-1 rounded-full bg-[#151520] border border-white/[0.06] text-[11px] font-medium text-[#B8B9CC]">
            Sugestão da casa
          </span>
        )}
      </header>

      {/* Monochromatic Reason Banner at Top for Dynamic / House Suggestion Playlists */}
      {activeReasonText && (
        <div className="editorial-reason-pill rounded-2xl px-3.5 py-3 flex items-start gap-2.5">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#9A9BB2]" />
          <p className="text-xs leading-relaxed">{activeReasonText}</p>
        </div>
      )}

      {/* Split Hero Card */}
      <div className="flex items-start gap-4">
        <div className="w-[136px] h-[136px] rounded-[18px] overflow-hidden border border-white/[0.08] shadow-xl shrink-0">
          {(isDynamicMode || playlist?.coverUrl) && featuredCoverUrl ? (
            <CoverArt
              src={featuredCoverUrl}
              alt={activeName}
              sizeClass="w-full h-full"
              roundedClass="rounded-[18px]"
            />
          ) : (
            <PlaylistCollage tracks={playlistTracks} className="w-full h-full" />
          )}
        </div>

        <div className="min-w-0 flex-1 flex flex-col justify-between min-h-[136px] py-0.5">
          <div>
            {renaming && playlist ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full bg-[#14141F] border border-[#7C6CF6] rounded-lg px-2.5 py-1 text-sm font-semibold text-white focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => {
                    if (draftName.trim()) {
                      triggerHaptic('success');
                      onRenamePlaylist(playlist.id, draftName.trim());
                    }
                    setRenaming(false);
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#7C6CF6] text-[11px] font-semibold text-white shrink-0"
                >
                  OK
                </button>
              </div>
            ) : (
              <h1
                className={`text-[21px] text-white leading-tight line-clamp-2 ${
                  isDynamicMode ? 'font-inter font-extrabold uppercase tracking-[-0.02em]' : 'font-medium'
                }`}
              >
                {activeName}
              </h1>
            )}
            <p className="text-sm text-[#B8B9CC] mt-0.5">
              {playlistTracks.length} {playlistTracks.length === 1 ? 'Faixa' : 'Faixas'}
            </p>
            <div className="font-mono text-[11px] text-[#7E7F96] leading-snug mt-1.5">
              <p>{formatDuration(totalSec)} min</p>
              <p>{activeCreatedLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2 flex-wrap">
            <motion.button
              type="button"
              whileTap={{ scale: 0.93 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                if (playlistTracks[0]) onPlayTrack(playlistTracks[0], playlistTracks);
              }}
              disabled={playlistTracks.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#1C1D27] hover:bg-[#7C6CF6] disabled:opacity-40 text-white text-xs font-medium transition-colors"
            >
              <Play className="w-3.5 h-3.5" fill="currentColor" />
              <span>Tocar</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88, rotate: 12 }}
              transition={springSnappy}
              onClick={handlePlayShuffle}
              disabled={playlistTracks.length === 0}
              className="w-8 h-8 rounded-full bg-[#181924] hover:bg-[#232436] disabled:opacity-40 flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors"
              aria-label="Aleatório"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </motion.button>

            {isDynamicMode && dynamicPlaylist && onBookmarkDynamic && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                animate={bookmarkPop > 0 ? { scale: iconPopKeyframes } : undefined}
                transition={springSnappy}
                onClick={() => {
                  setBookmarkPop((c) => c + 1);
                  triggerHaptic('light');
                  onBookmarkDynamic(dynamicPlaylist, featuredCoverUrl);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors ${
                  isDynamicSaved
                    ? 'bg-white text-[#101118] border-white'
                    : 'bg-[#181924] hover:bg-[#242538] text-white border-white/[0.08]'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" fill={isDynamicSaved ? 'currentColor' : 'none'} />
                <span>{isDynamicSaved ? 'Salva' : 'Salvar'}</span>
              </motion.button>
            )}
          </div>
        </div>
      </div>

      {/* Metric Triplet */}
      <div className="grid grid-cols-3 gap-2.5">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.04, ease: EASE_IOS }}
          className="bg-[#12121B] border border-white/[0.04] rounded-2xl px-3 py-3"
        >
          <p className="font-mono text-lg font-medium text-white tabular-nums leading-tight truncate">
            <AnimatedNumber value={totalListenedMinutes} duration={0.7} />
            <span className="text-[11px] font-sans font-normal text-[#7E7F96] ml-0.5">min</span>
          </p>
          <p className="text-[11px] text-[#6F7085] mt-1 truncate">Tempo total</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.1, ease: EASE_IOS }}
          className="bg-[#12121B] border border-white/[0.04] rounded-2xl px-3 py-3"
        >
          <p className="text-lg font-medium text-[#5EE0B5] leading-tight truncate">
            {lastPlayedLabel}
          </p>
          <p className="text-[11px] text-[#6F7085] mt-1 truncate">Última repro.</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.16, ease: EASE_IOS }}
          className="bg-[#12121B] border border-white/[0.04] rounded-2xl px-3 py-3"
        >
          <p className="font-mono text-lg font-medium text-white tabular-nums leading-tight truncate">
            <AnimatedNumber value={totalPlays} duration={0.7} />
            <span className="text-[11px] font-sans font-normal text-[#7E7F96] ml-0.5">/Vezes</span>
          </p>
          <p className="text-[11px] text-[#6F7085] mt-1 truncate">Repro total</p>
        </motion.div>
      </div>

      {/* Músicas / Stats Toggle Pill Row */}
      <div className="flex items-center justify-between">
        {sectionView === 'Músicas' && playlist ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setAddingModalOpen(true);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#151520] border border-white/[0.06] text-xs text-[#A396FF] hover:text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar faixas</span>
          </motion.button>
        ) : (
          <span className="text-[12px] font-medium tracking-wider uppercase text-[#8E8FA6]">
            {sectionView === 'Músicas' ? 'FAIXAS SELECIONADAS' : 'ESTATÍSTICAS DA PLAYLIST'}
          </span>
        )}

        <div className="flex items-center gap-2">
          {(['Músicas', 'Stats'] as const).map((tab) => {
            const active = sectionView === tab;
            return (
              <motion.button
                key={tab}
                type="button"
                whileTap={{ scale: 0.93 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('selection');
                  setSectionView(tab);
                }}
                className={`relative px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  active ? 'text-white' : 'bg-[#171723] text-[#8E8FA6] hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="playlistSectionPill"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-full bg-[#7C6CF6]"
                  />
                )}
                <span className="relative z-10">{tab}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Track List */}
      {sectionView === 'Músicas' && (
        <section className="space-y-3">
          {playlistTracks.length === 0 ? (
            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-white font-medium">Nenhuma faixa nesta playlist</p>
              {playlist && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setAddingModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-full bg-[#7C6CF6] text-white text-xs font-semibold"
                >
                  Escolher músicas da biblioteca
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {playlistTracks.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <div
                    key={track.id}
                    onClick={() => {
                      triggerHaptic('light');
                      onPlayTrack(track, playlistTracks);
                    }}
                    className="press-spring-card flex items-center gap-3 py-0.5 cursor-pointer group"
                  >
                    <CoverArt
                      src={track.coverUrl}
                      alt={track.title}
                      accentColor={track.accentColor}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-lg"
                      isPlaying={isCurrent && isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('light');
                          onNavigate({ type: 'track-stats', trackId: track.id });
                        }}
                        className={`block text-left text-sm font-semibold truncate max-w-full hover:underline ${
                          isCurrent ? 'text-[#7C6CF6]' : 'text-white group-hover:text-[#A59BFF]'
                        }`}
                      >
                        {track.title}
                      </button>
                      <p className="text-xs text-[#7E7F96] truncate">{track.artist}</p>
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-2">
                      <div>
                        <p className="font-mono text-[11px] text-[#C6C7D6] tabular-nums">
                          {track.plays}
                        </p>
                        <p className="font-mono text-[10px] text-[#6F7085] tabular-nums">
                          {formatDuration(track.durationSec)} | {track.formatLabel}
                        </p>
                      </div>
                      {playlist && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleTrackInPlaylist(track.id);
                          }}
                          className="p-1 text-[#6F7085] hover:text-[#E87564] transition-colors"
                          aria-label={`Remover ${track.title} da playlist`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Real Playlist Statistics */}
      <div className="space-y-7 pt-2 border-t border-white/[0.06]">
        <TimelineBarChart timelineByFilter={timelineByFilter} />

        <div className="pt-2 border-t border-white/[0.06]">
          <PeakHourClockChart
            hourlyValues={peakData.hourlyCounts}
            peakHour={peakData.peakHour}
            avgPerDay={peakData.avgPerDay}
            insight={peakData.insight}
          />
        </div>

        <div className="pt-2 border-t border-white/[0.06]">
          <MusicalRadarChart
            profile={radarData.profile}
            traits={radarData.traits}
            insight={radarData.insight}
          />
        </div>

        {donutData.segments.length > 0 && (
          <div className="pt-2 border-t border-white/[0.06]">
            <AlbumDonutChart
              total={donutData.total}
              segments={donutData.segments}
              title="DIVISÃO DA PLAYLIST"
              subtitle="Participação por faixa"
            />
          </div>
        )}
      </div>

      {/* Animated Pick Tracks Bottom Sheet */}
      {playlist && (
        <BottomSheet
          open={addingModalOpen}
          onClose={() => setAddingModalOpen(false)}
          ariaLabel="Selecionar músicas"
          contentClassName="bg-[#13131C] border-t border-white/10 rounded-t-[28px] px-5 pt-2.5 pb-8 max-h-[82vh] flex flex-col gap-4"
        >
          <div className="flex items-center justify-between shrink-0">
            <h3 className="text-base font-semibold text-white">Selecionar músicas</h3>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                setAddingModalOpen(false);
              }}
              className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
              aria-label="Fechar"
            >
              <X className="w-4 h-4" />
            </motion.button>
          </div>

          <div className="overflow-y-auto no-scrollbar space-y-2.5 flex-1 min-h-0">
            {allTracks.map((trk) => {
              const selected = playlist.trackIds.includes(trk.id);
              return (
                <button
                  key={trk.id}
                  type="button"
                  onClick={() => handleToggleTrackInPlaylist(trk.id)}
                  className={`press-spring w-full flex items-center gap-3 p-2 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-[#1D1B35] border-[#7C6CF6]/60'
                      : 'bg-[#0E0E16] border-white/[0.04] hover:border-white/10'
                  }`}
                >
                  <CoverArt
                    src={trk.coverUrl}
                    alt={trk.title}
                    accentColor={trk.accentColor}
                    sizeClass="w-10 h-10"
                    roundedClass="rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">{trk.title}</p>
                    <p className="text-[11px] text-[#7E7F96] truncate">{trk.artist}</p>
                  </div>
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      selected
                        ? 'bg-[#7C6CF6] text-white'
                        : 'bg-[#1A1A28] border border-white/10 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setAddingModalOpen(false);
            }}
            className="w-full py-2.5 rounded-full bg-[#7C6CF6] text-white text-xs font-semibold shrink-0"
          >
            Concluir
          </motion.button>
        </BottomSheet>
      )}
    </motion.div>
  );
}
