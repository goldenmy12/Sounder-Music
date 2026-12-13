import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  Download,
  MoreHorizontal,
  Play,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { buildTimelineForEvents } from '../analytics/statsEngine';
import { exportPlaylistAsM3u } from '../audio/m3uPlaylist';
import { CoverArt } from '../components/CoverArt';
import { MarqueeText } from '../components/MarqueeText';
import {
  AlbumDonutChart,
  AnimatedNumber,
  MusicalRadarChart,
  PeakHourClockChart,
  TimelineBarChart,
} from '../components/SounderCharts';
import { formatDuration, formatRelativeTimePt, toLocalDateKey } from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import { useListLongPress } from '../hooks/useLongPress';
import { useI18n } from '../i18n/translations';
import type {
  AppScreen,
  AudioProfile,
  ListeningEvent,
  Track,
  UserPlaylist,
} from '../types/music';

interface PlaylistDetailScreenProps {
  playlist: UserPlaylist | null;
  allTracks: Track[];
  events: ListeningEvent[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track) => void;
  onNavigate: (screen: AppScreen) => void;
  onUpdatePlaylistTracks: (playlistId: string, trackIds: string[]) => void;
  onRenamePlaylist: (playlistId: string, name: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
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
  allTracks,
  events,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayTrack,
  onOpenTrackMenu,
  onNavigate,
  onUpdatePlaylistTracks,
  onRenamePlaylist,
  onDeletePlaylist,
}: PlaylistDetailScreenProps & { onOpenTrackMenu?: (track: Track) => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [addingModalOpen, setAddingModalOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(playlist?.name ?? '');
  const [sectionView, setSectionView] = useState<'Músicas' | 'Stats'>('Músicas');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(addingModalOpen, () => setAddingModalOpen(false));
  const trackLongPress = useListLongPress(onOpenTrackMenu);

  useEffect(() => {
    setMenuOpen(false);
    setAddingModalOpen(false);
  }, [playlist?.id]);

  const playlistTracks = useMemo(() => {
    if (!playlist) return [];
    const byId = new Map(allTracks.map((t) => [t.id, t]));
    return playlist.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [playlist, allTracks]);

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

    const pName = playlist?.name ?? 'esta playlist';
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
  }, [playlistEvents, playlist?.name]);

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
        : `Com ${totalPlays} reproduções em ${playlistTracks.length} faixas, "${playlist?.name}" combina ${traits
            .map((t) => t.toLowerCase())
            .join(', ')} em uma identidade bem definida.`;

    return { profile, traits, insight };
  }, [playlistTracks, totalPlays, playlist?.name]);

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

  if (!playlist) {
    return (
      <div className="px-4 pt-6 pb-36 space-y-4">
        <button
          type="button"
          onClick={onBack}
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
    const exists = playlist.trackIds.includes(trackId);
    const next = exists
      ? playlist.trackIds.filter((id) => id !== trackId)
      : [...playlist.trackIds, trackId];
    onUpdatePlaylistTracks(playlist.id, next);
  };

  const handlePlayShuffle = () => {
    if (playlistTracks.length === 0) return;
    const pick = playlistTracks[Math.floor(Math.random() * playlistTracks.length)];
    onPlayTrack(pick);
  };

  const handleExportM3u = async () => {
    setMenuOpen(false);
    if (!playlist || playlistTracks.length === 0) {
      setExportNotice('Adicione pelo menos uma música antes de exportar.');
      window.setTimeout(() => setExportNotice(null), 3200);
      return;
    }
    const res = await exportPlaylistAsM3u(playlist, playlistTracks);
    if (res.cancelled) return;
    setExportNotice(
      res.saved
        ? `Playlist exportada: ${res.filename} (${playlistTracks.length} faixas)`
        : 'Não foi possível exportar o arquivo .m3u.'
    );
    window.setTimeout(() => setExportNotice(null), 4000);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-40 space-y-6"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between relative">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2.5 text-white hover:text-[#9688FF] transition-colors"
        >
          <span className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <span className="text-lg font-medium">Voltar</span>
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
          aria-label="Opções da playlist"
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

        {menuOpen && (
          <div className="absolute right-0 top-11 w-56 bg-[#181825] border border-white/10 rounded-xl shadow-2xl py-1.5 z-30">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setAddingModalOpen(true);
              }}
              className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
            >
              <Plus className="w-3.5 h-3.5 text-[#7C6CF6]" />
              <span>Adicionar / remover faixas</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportM3u()}
              className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
            >
              <Download className="w-3.5 h-3.5 text-[#5EE0B5]" />
              <span>Exportar playlist (.m3u)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setDraftName(playlist.name);
                setRenaming(true);
              }}
              className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06]"
            >
              Renomear playlist
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onDeletePlaylist(playlist.id);
                onBack();
              }}
              className="w-full px-3.5 py-2.5 text-left text-xs text-[#E87564] hover:bg-white/[0.06] flex items-center gap-2.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir playlist</span>
            </button>
          </div>
        )}
      </header>

      {exportNotice && (
        <div className="px-3.5 py-2.5 rounded-2xl bg-[#152925] border border-[#5EE0B5]/30 text-xs text-[#7FF0CA] flex items-center justify-between gap-2">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-[#7FF0CA]/75 hover:text-white shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Split Hero Card (Matches image_21a44531.png) */}
      <div className="flex items-start gap-4">
        <div className="w-[136px] h-[136px] rounded-[18px] overflow-hidden border border-white/[0.08] shadow-xl shrink-0">
          <PlaylistCollage tracks={playlistTracks} className="w-full h-full" />
        </div>

        <div className="min-w-0 flex-1 flex flex-col justify-between min-h-[136px] py-0.5">
          <div>
            {renaming ? (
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
              <MarqueeText
                as="h1"
                text={playlist.name}
                className="text-[22px] font-medium text-white leading-tight"
              />
            )}
            <p className="text-sm text-[#B8B9CC] mt-0.5">
              {playlistTracks.length} {playlistTracks.length === 1 ? 'Faixa' : 'Faixas'}
            </p>
            <div className="font-mono text-[11px] text-[#7E7F96] leading-snug mt-1.5">
              <p>{formatDuration(totalSec)} min</p>
              <p>{playlist.createdAtLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => playlistTracks[0] && onPlayTrack(playlistTracks[0])}
              disabled={playlistTracks.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#1C1D27] hover:bg-[#7C6CF6] disabled:opacity-40 text-white text-xs font-medium transition-colors active:scale-95"
            >
              <Play className="w-3.5 h-3.5" fill="currentColor" />
              <span>Tocar</span>
            </button>
            <button
              type="button"
              onClick={handlePlayShuffle}
              disabled={playlistTracks.length === 0}
              className="w-8 h-8 rounded-full bg-[#181924] hover:bg-[#232436] disabled:opacity-40 flex items-center justify-center text-[#9A9BB2] hover:text-white transition-colors"
              aria-label="Aleatório"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Metric Triplet (Tempo total | Última repro. | Repro total) */}
      <div className="grid grid-cols-3 gap-2.5">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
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
          transition={{ duration: 0.42, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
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
          transition={{ duration: 0.42, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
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
        {sectionView === 'Músicas' ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => setAddingModalOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#151520] border border-white/[0.06] text-xs text-[#A396FF] hover:text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar faixas</span>
          </motion.button>
        ) : (
          <span className="text-[12px] font-medium tracking-wider uppercase text-[#8E8FA6]">
            ESTATÍSTICAS DA PLAYLIST
          </span>
        )}

        <div className="flex items-center gap-2">
          {(['Músicas', 'Stats'] as const).map((tab) => {
            const active = sectionView === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setSectionView(tab)}
                className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#7C6CF6] text-white'
                    : 'bg-[#171723] text-[#8E8FA6] hover:text-white'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </div>

      {/* Track List (hidden when Stats filter is selected so user jumps straight to stats) */}
      {sectionView === 'Músicas' && (
        <section className="space-y-3">
          {playlistTracks.length === 0 ? (
            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-white font-medium">Nenhuma faixa nesta playlist</p>
              <button
                type="button"
                onClick={() => setAddingModalOpen(true)}
                className="px-4 py-2 rounded-full bg-[#7C6CF6] text-white text-xs font-semibold"
              >
                Escolher músicas da biblioteca
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {playlistTracks.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <div
                    key={track.id}
                    {...trackLongPress.bindRow(track, () => onPlayTrack(track))}
                    className="track-row-opt flex items-center gap-3 py-0.5 cursor-pointer group select-none"
                  >
                    <CoverArt
                      src={track.coverUrl}
                      alt={track.title}
                      accentColor={track.accentColor}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-lg"
                      isPlaying={isCurrent && isPlaying}
                      showEqualizer={isCurrent && isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigate({ type: 'track-stats', trackId: track.id });
                        }}
                        className="block text-left max-w-full hover:underline"
                      >
                        <MarqueeText
                          as="span"
                          text={track.title}
                          className={`text-sm font-semibold ${
                            isCurrent ? 'text-[#7C6CF6]' : 'text-white group-hover:text-[#A59BFF]'
                          }`}
                        />
                      </button>
                      <MarqueeText
                        as="p"
                        text={track.artist}
                        className="text-xs text-[#7E7F96]"
                      />
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-1.5">
                      <div>
                        <p className="font-mono text-[11px] text-[#C6C7D6] tabular-nums">
                          {track.plays}
                        </p>
                        <p className="font-mono text-[10px] text-[#6F7085] tabular-nums">
                          {formatDuration(track.durationSec)} | {track.formatLabel}
                        </p>
                      </div>
                      {onOpenTrackMenu && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTrackMenu(track);
                          }}
                          className="p-1 text-[#7E7F96] hover:text-white transition-colors"
                          aria-label={`Opções de ${track.title}`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      )}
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
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Real Playlist Statistics (Timeline + Peak Hour + Radar + Donut) */}
      <div className="space-y-7 pt-2 border-t border-white/[0.06]">
        <TimelineBarChart timelineByFilter={timelineByFilter} />

        <div className="pt-2 border-t border-white/[0.06]">
          <PeakHourClockChart
            hourlyValues={peakData.hourlyCounts}
            peakHour={peakData.peakHour}
            avgPerDay={peakData.avgPerDay}
            insight={peakData.insight}
            events={playlistEvents}
            subjectName={playlist?.name}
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

      {/* Pick Tracks Modal */}
      {addingModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/78 flex items-end sm:items-center justify-center p-4"
          onClick={() => setAddingModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[368px] max-h-[75vh] bg-[#13131C] border border-white/10 rounded-3xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Selecionar músicas</h3>
              <button
                type="button"
                onClick={() => setAddingModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto no-scrollbar space-y-2.5 flex-1">
              {allTracks.map((trk) => {
                const selected = playlistTrackIdSet.has(trk.id);
                return (
                  <button
                    key={trk.id}
                    type="button"
                    onClick={() => handleToggleTrackInPlaylist(trk.id)}
                    className={`track-row-opt w-full flex items-center gap-3 p-2 rounded-xl border text-left transition-colors ${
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
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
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

            <button
              type="button"
              onClick={() => setAddingModalOpen(false)}
              className="w-full py-2.5 rounded-full bg-[#7C6CF6] text-white text-xs font-semibold"
            >
              Concluir
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}

interface SmartPlaylistDetailScreenProps {
  title: string;
  subtitle: string;
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onSaveAsPlaylist?: (name: string, trackIds: string[]) => UserPlaylist;
  onNavigate?: (screen: AppScreen) => void;
}

export function SmartPlaylistDetailScreen({
  title,
  subtitle,
  tracks,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayTrack,
  onOpenTrackMenu,
  onSaveAsPlaylist,
  onNavigate,
}: SmartPlaylistDetailScreenProps) {
  const { tr } = useI18n();
  const [savedNotice, setSavedNotice] = useState(false);
  const trackLongPress = useListLongPress(onOpenTrackMenu);

  const totalSec = useMemo(
    () => tracks.reduce((sum, t) => sum + t.durationSec, 0),
    [tracks]
  );

  const handleSave = () => {
    if (!onSaveAsPlaylist || tracks.length === 0) return;
    const created = onSaveAsPlaylist(
      title,
      tracks.map((t) => t.id)
    );
    setSavedNotice(true);
    window.setTimeout(() => {
      setSavedNotice(false);
      onNavigate?.({ type: 'playlist-detail', playlistId: created.id });
    }, 600);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-40 space-y-6"
    >
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2.5 text-white hover:text-[#9688FF] transition-colors"
        >
          <span className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <span className="text-lg font-medium">{tr('Voltar', 'Back')}</span>
        </button>

        {onSaveAsPlaylist && tracks.length > 0 && (
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#151522] border border-white/[0.08] text-xs font-medium text-[#C8C0FF] hover:text-white transition-colors"
          >
            {savedNotice ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#5EE0B5]" />
                <span>{tr('Salva!', 'Saved!')}</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5 text-[#7C6CF6]" />
                <span>{tr('Salvar playlist', 'Save playlist')}</span>
              </>
            )}
          </button>
        )}
      </header>

      <div className="flex items-start gap-4">
        <div className="w-[132px] h-[132px] rounded-[18px] overflow-hidden border border-white/[0.08] shadow-xl shrink-0">
          <PlaylistCollage tracks={tracks} className="w-full h-full" />
        </div>

        <div className="min-w-0 flex-1 flex flex-col justify-between min-h-[132px] py-0.5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#7C6CF6]">
              {tr('Ouça Agora', 'Listen Now')}
            </p>
            <MarqueeText
              as="h1"
              text={title}
              className="text-xl font-semibold text-white tracking-tight mt-0.5"
            />
            <p className="text-xs text-[#8E8FA6] mt-0.5 line-clamp-2">{subtitle}</p>
            <p className="font-mono text-[11px] text-[#7E7F96] mt-1.5 tabular-nums">
              {tracks.length} {tracks.length === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')} ·{' '}
              {formatDuration(totalSec)}
            </p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => tracks[0] && onPlayTrack(tracks[0], tracks)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold transition-colors active:scale-95"
            >
              <Play className="w-3.5 h-3.5" fill="currentColor" />
              <span>{tr('Tocar tudo', 'Play all')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (tracks.length === 0) return;
                const shuffled = [...tracks].sort(() => Math.random() - 0.5);
                onPlayTrack(shuffled[0], shuffled);
              }}
              className="w-9 h-9 rounded-full bg-[#171724] border border-white/[0.06] text-[#B5B6C9] hover:text-white flex items-center justify-center transition-colors"
              aria-label={tr('Aleatório', 'Shuffle')}
            >
              <Shuffle className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <section className="space-y-2.5">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[#8E8FA6]">
          {tr('MÚSICAS NA LISTA', 'TRACKS IN LIST')}
        </h2>

        {tracks.length === 0 ? (
          <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center">
            <p className="text-xs text-[#8E8FA6]">
              {tr('Nenhuma música disponível nesta lista.', 'No tracks available in this list.')}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {tracks.map((trk, idx) => {
              const isCurrent = trk.id === currentTrackId;
              return (
                <div
                  key={trk.id}
                  {...trackLongPress.bindRow(trk, () => onPlayTrack(trk, tracks))}
                  className="track-row-opt flex items-center gap-3 py-1.5 cursor-pointer group select-none"
                >
                  <span className="font-mono text-xs text-[#6F7085] tabular-nums w-5 text-center shrink-0">
                    {idx + 1}
                  </span>
                  <CoverArt
                    src={trk.coverUrl}
                    alt={trk.title}
                    accentColor={trk.accentColor}
                    sizeClass="w-11 h-11"
                    roundedClass="rounded-lg"
                    isPlaying={isCurrent && isPlaying}
                    showEqualizer={isCurrent && isPlaying}
                  />
                  <div className="min-w-0 flex-1">
                    <MarqueeText
                      as="p"
                      text={trk.title}
                      className={`text-sm font-semibold ${
                        isCurrent ? 'text-[#7C6CF6]' : 'text-white group-hover:text-[#A59BFF]'
                      }`}
                    />
                    <MarqueeText
                      as="p"
                      text={`${trk.artist} · ${trk.album}`}
                      className="text-xs text-[#7E7F96]"
                    />
                  </div>
                  <span className="font-mono text-[11px] text-[#7E7F96] tabular-nums shrink-0">
                    {formatDuration(trk.durationSec)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}

