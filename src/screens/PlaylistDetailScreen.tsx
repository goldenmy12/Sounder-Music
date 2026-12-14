import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Download,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import { buildTimelineForEvents } from '../analytics/statsEngine';
import {
  GlyphChevronLeft,
  GlyphHiResPill,
  GlyphMoreDots,
  GlyphMoreVert,
  GlyphPlay,
  GlyphShuffle,
} from '../components/AppleGlassIcons';
import { exportPlaylistAsM3u } from '../audio/m3uPlaylist';
import { summarizeTracksAudioProfile } from '../audio/moodAnalyzer';
import { CoverArt } from '../components/CoverArt';
import { MarqueeText } from '../components/MarqueeText';
import { VirtualList } from '../components/VirtualWindow';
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
  const { tr } = useI18n();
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
        profile: { energia: 0, alegria: 0, melancolia: 0, dancabilidade: 0, atmosfera: 0 } as AudioProfile,
        traits: ['Playlist vazia'],
        insight: 'Adicione músicas à playlist para analisar o perfil sonoro dela.',
      };
    }

    const summary = summarizeTracksAudioProfile(playlistTracks);
    const profile = summary.radarProfile;
    const uniqueArtists = new Set(playlistTracks.map((t) => t.artistId)).size;

    const traits: string[] = [];
    if (profile.melancolia >= 58 && profile.melancolia > profile.alegria) traits.push('Melancólica');
    else if (profile.alegria >= 64) traits.push('Alegre & Vibrante');
    else if (profile.energia >= 68) traits.push('Energética');
    else traits.push('Equilibrada');

    if (profile.dancabilidade >= 66) traits.push('Dançante');
    else if (profile.atmosfera >= 60) traits.push('Atmosférica');
    else traits.push('Melódica');

    if (uniqueArtists >= 3) traits.push('Variada');
    else traits.push('Focada');

    const moodHint =
      profile.melancolia >= 58 && profile.melancolia > profile.alegria
        ? 'clima mais melancólico e introspectivo'
        : profile.alegria >= 64
          ? 'clima alegre e envolvente'
          : 'sonoridade equilibrada';

    const insight =
      totalPlays === 0
        ? `Esta playlist reúne ${playlistTracks.length} faixas de ${uniqueArtists} ${
            uniqueArtists === 1 ? 'artista' : 'artistas'
          } com ${moodHint}.`
        : `Com ${totalPlays} reproduções em ${playlistTracks.length} faixas, "${playlist?.name}" combina ${moodHint} com ${traits
            .map((t) => t.toLowerCase())
            .join(', ')}.`;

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
          <GlyphChevronLeft className="w-4 h-4" />
          <span>{tr('Voltar', 'Back')}</span>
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
      className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-6"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between relative">
        <button
          type="button"
          onClick={onBack}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
          aria-label={tr('Voltar', 'Back')}
        >
          <GlyphChevronLeft className="w-[18px] h-[18px]" />
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
          aria-label="Opções da playlist"
        >
          <GlyphMoreDots className="w-[18px] h-[18px]" />
        </button>

        {menuOpen && (
          <div
            className="fixed inset-0 z-20"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
        )}

        {menuOpen && (
          <div className="liquid-glass-modal absolute right-0 top-11 w-56 rounded-xl py-1.5 z-30">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setAddingModalOpen(true);
              }}
              className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
            >
              <Plus className="w-3.5 h-3.5 cover-accent-icon" />
              <span>Adicionar / remover faixas</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportM3u()}
              className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
            >
              <Download className="w-3.5 h-3.5 cover-accent-icon" />
              <span>Exportar playlist (.m3u)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setDraftName(playlist.name);
                setRenaming(true);
              }}
              className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08]"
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
              className="w-full px-3.5 py-2.5 text-left text-xs text-zinc-300 hover:text-white hover:bg-white/[0.08] flex items-center gap-2.5"
            >
              <Trash2 className="w-3.5 h-3.5 cover-accent-icon" />
              <span>Excluir playlist</span>
            </button>
          </div>
        )}
      </header>

      {exportNotice && (
        <div className="liquid-glass-surface px-3.5 py-2.5 rounded-2xl text-xs text-white flex items-center justify-between gap-2">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-zinc-400 hover:text-white shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Centered Hero Artwork + Identity + Dual Action Pills */}
      <div className="space-y-4">
        <div className="w-[64%] max-w-[232px] aspect-square mx-auto rounded-[22px] overflow-hidden border border-white/[0.1] shadow-[0_22px_50px_rgba(0,0,0,0.6)]">
          <PlaylistCollage tracks={playlistTracks} className="w-full h-full" />
        </div>

        <div className="text-center space-y-1 px-2">
          {renaming ? (
            <div className="flex items-center justify-center gap-1.5 max-w-[260px] mx-auto">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="w-full bg-[#121216] border border-white/35 rounded-lg px-2.5 py-1 text-sm font-semibold text-white focus:outline-none text-center"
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
                className="px-2.5 py-1 rounded-full mono-cta text-[11px] font-semibold shrink-0"
              >
                OK
              </button>
            </div>
          ) : (
            <MarqueeText
              as="h1"
              text={playlist.name}
              className="text-[22px] font-bold text-white leading-tight text-center"
            />
          )}
          <p className="text-[13px] font-medium text-white/75">
            {playlistTracks.length} {playlistTracks.length === 1 ? 'Faixa' : 'Faixas'} ·{' '}
            {formatDuration(totalSec)} min
          </p>
          <p className="font-mono text-[11px] text-zinc-400">
            {playlist.createdAtLabel}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => playlistTracks[0] && onPlayTrack(playlistTracks[0])}
            disabled={playlistTracks.length === 0}
            className="h-11 rounded-full mono-cta disabled:opacity-40 text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
          >
            <GlyphPlay className="w-4 h-4" />
            <span>{tr('Tocar', 'Play')}</span>
          </button>
          <button
            type="button"
            onClick={handlePlayShuffle}
            disabled={playlistTracks.length === 0}
            className="liquid-glass-surface h-11 rounded-full disabled:opacity-40 text-[15px] font-semibold text-white inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
            aria-label={tr('Aleatório', 'Shuffle')}
          >
            <GlyphShuffle className="w-4 h-4 cover-accent-icon" />
            <span>{tr('Aleatório', 'Shuffle')}</span>
          </button>
        </div>
      </div>

      {/* Metric Triplet (Tempo total | Última repro. | Repro total) */}
      <div className="grid grid-cols-3 gap-2.5">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
          className="liquid-glass-surface rounded-2xl px-3 py-3"
        >
          <p className="font-mono text-lg font-medium text-white tabular-nums leading-tight truncate">
            <AnimatedNumber value={totalListenedMinutes} duration={0.7} />
            <span className="text-[11px] font-sans font-normal text-zinc-400 ml-0.5">min</span>
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 truncate">Tempo total</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          className="liquid-glass-surface rounded-2xl px-3 py-3"
        >
          <p className="text-lg font-medium text-white leading-tight truncate">
            {lastPlayedLabel}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 truncate">Última repro.</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.42, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="liquid-glass-surface rounded-2xl px-3 py-3"
        >
          <p className="font-mono text-lg font-medium text-white tabular-nums leading-tight truncate">
            <AnimatedNumber value={totalPlays} duration={0.7} />
            <span className="text-[11px] font-sans font-normal text-zinc-400 ml-0.5">/Vezes</span>
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 truncate">Repro total</p>
        </motion.div>
      </div>

      {/* Músicas / Stats Toggle Pill Row */}
      <div className="flex items-center justify-between">
        {sectionView === 'Músicas' ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => setAddingModalOpen(true)}
            className="liquid-glass-surface inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5 cover-accent-icon" />
            <span>Adicionar faixas</span>
          </motion.button>
        ) : (
          <span className="text-[12px] font-medium tracking-wider uppercase text-zinc-400">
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
                    ? 'mono-cta font-semibold'
                    : 'bg-[#16161B] text-zinc-400 hover:text-white border border-white/[0.06]'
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
            <div className="liquid-glass-surface rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-white font-medium">Nenhuma faixa nesta playlist</p>
              <button
                type="button"
                onClick={() => setAddingModalOpen(true)}
                className="px-4 py-2 rounded-full mono-cta text-xs font-semibold"
              >
                Escolher músicas da biblioteca
              </button>
            </div>
          ) : (
            <VirtualList
              items={playlistTracks}
              itemHeight={58}
              gap={10}
              overscan={6}
              getItemKey={(track) => track.id}
              renderItem={(track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <div
                    {...trackLongPress.bindRow(track, () => onPlayTrack(track))}
                    className="track-row-opt h-full flex items-center gap-3 py-0.5 cursor-pointer group select-none"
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
                            isCurrent ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                          }`}
                        />
                      </button>
                      <MarqueeText
                        as="p"
                        text={track.artist}
                        className="text-xs text-zinc-400"
                      />
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-1.5">
                      {(() => {
                        const quality = analyzeTrackAudioQuality(track);
                        return quality.isHiRes || quality.isLossless ? (
                          <GlyphHiResPill label={quality.isHiRes ? 'Hi-Res' : 'Lossless'} />
                        ) : null;
                      })()}
                      <div>
                        <p className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {track.plays}
                        </p>
                        <p className="font-mono text-[10px] text-zinc-500 tabular-nums">
                          {formatDuration(track.durationSec)}
                        </p>
                      </div>
                      {onOpenTrackMenu && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTrackMenu(track);
                          }}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                          aria-label={`Opções de ${track.title}`}
                        >
                          <GlyphMoreVert className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleTrackInPlaylist(track.id);
                        }}
                        className="p-1 text-zinc-500 hover:text-white transition-colors"
                        aria-label={`Remover ${track.title} da playlist`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }}
            />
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
          className="fixed inset-0 z-50 modal-backdrop-blur bg-black/52 flex items-end sm:items-center justify-center p-4"
          onClick={() => setAddingModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-[368px] max-h-[75vh] rounded-3xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Selecionar músicas</h3>
              <button
                type="button"
                onClick={() => setAddingModalOpen(false)}
                className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full flex items-center justify-center"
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
                        ? 'bg-white/[0.12] border-white/35'
                        : 'bg-[#0E0E12] border-white/[0.06] hover:border-white/15'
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
                      <p className="text-[11px] text-zinc-400 truncate">{trk.artist}</p>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-white text-black'
                          : 'bg-[#18181D] border border-white/15 text-transparent'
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
              className="w-full py-2.5 rounded-full mono-cta text-xs font-semibold"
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
          className="inline-flex items-center gap-2 text-white hover:text-zinc-300 transition-colors"
        >
          <span className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center">
            <GlyphChevronLeft className="w-[18px] h-[18px]" />
          </span>
          <span className="text-base font-medium">{tr('Voltar', 'Back')}</span>
        </button>

        {onSaveAsPlaylist && tracks.length > 0 && (
          <button
            type="button"
            onClick={handleSave}
            className="liquid-glass-surface inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-white transition-colors"
          >
            {savedNotice ? (
              <>
                <Check className="w-3.5 h-3.5 cover-accent-icon" />
                <span>{tr('Salva!', 'Saved!')}</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5 cover-accent-icon" />
                <span>{tr('Salvar playlist', 'Save playlist')}</span>
              </>
            )}
          </button>
        )}
      </header>

      <div className="space-y-4">
        <div className="w-[64%] max-w-[232px] aspect-square mx-auto rounded-[22px] overflow-hidden border border-white/[0.1] shadow-[0_22px_50px_rgba(0,0,0,0.6)]">
          <PlaylistCollage tracks={tracks} className="w-full h-full" />
        </div>

        <div className="text-center space-y-1 px-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            {tr('Ouça Agora', 'Listen Now')}
          </p>
          <MarqueeText
            as="h1"
            text={title}
            className="text-[22px] font-bold text-white tracking-tight text-center"
          />
          <p className="text-xs text-zinc-400 line-clamp-2">{subtitle}</p>
          <p className="font-mono text-[11px] text-zinc-400 pt-0.5 tabular-nums">
            {tracks.length} {tracks.length === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')} ·{' '}
            {formatDuration(totalSec)}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => tracks[0] && onPlayTrack(tracks[0], tracks)}
            className="h-11 rounded-full mono-cta text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
          >
            <GlyphPlay className="w-4 h-4" />
            <span>{tr('Tocar', 'Play')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (tracks.length === 0) return;
              const shuffled = [...tracks].sort(() => Math.random() - 0.5);
              onPlayTrack(shuffled[0], shuffled);
            }}
            className="liquid-glass-surface h-11 rounded-full text-[15px] font-semibold text-white inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
            aria-label={tr('Aleatório', 'Shuffle')}
          >
            <GlyphShuffle className="w-4 h-4 cover-accent-icon" />
            <span>{tr('Aleatório', 'Shuffle')}</span>
          </button>
        </div>
      </div>

      <section className="space-y-2.5">
        <h2 className="text-xs font-medium tracking-wider uppercase text-zinc-400">
          {tr('MÚSICAS NA LISTA', 'TRACKS IN LIST')}
        </h2>

        {tracks.length === 0 ? (
          <div className="liquid-glass-surface rounded-2xl p-6 text-center">
            <p className="text-xs text-zinc-400">
              {tr('Nenhuma música disponível nesta lista.', 'No tracks available in this list.')}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {tracks.map((trk, idx) => {
              const isCurrent = trk.id === currentTrackId;
              const quality = analyzeTrackAudioQuality(trk);
              return (
                <div
                  key={trk.id}
                  {...trackLongPress.bindRow(trk, () => onPlayTrack(trk, tracks))}
                  className="track-row-opt flex items-center gap-3 py-1.5 cursor-pointer group select-none"
                >
                  <span className="font-mono text-xs text-zinc-500 tabular-nums w-5 text-center shrink-0">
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
                        isCurrent ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                      }`}
                    />
                    <MarqueeText
                      as="p"
                      text={`${trk.artist} · ${trk.album}`}
                      className="text-xs text-zinc-400"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(quality.isHiRes || quality.isLossless) && (
                      <GlyphHiResPill label={quality.isHiRes ? 'Hi-Res' : 'Lossless'} />
                    )}
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {formatDuration(trk.durationSec)}
                    </span>
                    {onOpenTrackMenu && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenTrackMenu(trk);
                        }}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                        aria-label={tr(`Opções de ${trk.title}`, `Options for ${trk.title}`)}
                      >
                        <GlyphMoreVert className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}

