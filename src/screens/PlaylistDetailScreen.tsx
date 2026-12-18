import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  Download,
  Info,
  MoreHorizontal,
  Play,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { buildTimelineForEvents } from '../analytics/statsEngine';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import { exportPlaylistAsM3u } from '../audio/m3uPlaylist';
import { summarizeTracksAudioProfile } from '../audio/moodAnalyzer';
import { BottomSheet, PopoverMenu } from '../components/AnimatedOverlays';
import { TrackQualityPill } from '../components/AudioQualityBadge';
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
        <div className="w-full h-full bg-gradient-to-br from-[#26262C] via-[#18181D] to-[#0E0E12] flex items-center justify-center">
          <div className="grid grid-cols-2 gap-1.5 -rotate-12 opacity-40">
            <div className="w-12 h-12 rounded-xl bg-white/25" />
            <div className="w-12 h-12 rounded-xl bg-white/15" />
            <div className="w-12 h-12 rounded-xl bg-white/15" />
            <div className="w-12 h-12 rounded-xl bg-white/10" />
          </div>
        </div>
      ) : (
        <div className="w-full h-full grid grid-cols-2 gap-1.5 p-1 -rotate-12 scale-[1.22]">
          {covers.slice(0, 4).map((trk, idx) => (
            <div
              key={`${trk.id}-${idx}`}
              className="w-full h-full rounded-[10px] overflow-hidden bg-[#181924]"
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
  onOpenTrackMenu,
  onNavigate,
  onUpdatePlaylistTracks,
  onRenamePlaylist,
  onDeletePlaylist,
  onBookmarkDynamic,
}: PlaylistDetailScreenProps & { onOpenTrackMenu?: (track: Track) => void }) {
  const { tr } = useI18n();
  const isDynamicMode = Boolean(dynamicPlaylist && !playlist);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addingModalOpen, setAddingModalOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(playlist?.name ?? dynamicPlaylist?.title ?? '');
  const [sectionView, setSectionView] = useState<'Músicas' | 'Stats'>('Músicas');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [bookmarkPop, setBookmarkPop] = useState(0);

  const activeName = playlist?.name ?? dynamicPlaylist?.title ?? '';
  const activeTrackIds = useMemo(
    () => playlist?.trackIds ?? dynamicPlaylist?.trackIds ?? [],
    [playlist, dynamicPlaylist]
  );
  const activeReasonText = playlist?.reasonText ?? dynamicPlaylist?.reasonText;
  const activeCreatedLabel =
    playlist?.createdAtLabel ?? tr('Sugestão da casa · Hoje', 'House suggestion · Today');

  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(addingModalOpen, () => setAddingModalOpen(false));
  const trackLongPress = useListLongPress(onOpenTrackMenu);

  useEffect(() => {
    setMenuOpen(false);
    setAddingModalOpen(false);
  }, [playlist?.id, dynamicPlaylist?.id]);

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
        : `Com ${totalPlays} reproduções em ${playlistTracks.length} faixas, "${activeName}" combina ${moodHint} com ${traits
            .map((t) => t.toLowerCase())
            .join(', ')}.`;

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
    const colors = ['#E87564', '#5EE0B5', '#E4E4E7'];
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
          <span>{tr('Voltar', 'Back')}</span>
        </button>
        <p className="text-sm text-[#8E8FA6]">{tr('Playlist não encontrada.', 'Playlist not found.')}</p>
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

  const handleExportM3u = async () => {
    setMenuOpen(false);
    if (!playlist || playlistTracks.length === 0) {
      setExportNotice('Adicione pelo menos uma música antes de exportar.');
      window.setTimeout(() => setExportNotice(null), 3200);
      return;
    }
    triggerHaptic('success');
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
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: EASE_IOS }}
      className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-6"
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
          className="inline-flex items-center gap-2.5 text-white hover:text-zinc-300 transition-colors"
        >
          <span className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <span className="text-lg font-medium">{tr('Voltar', 'Back')}</span>
        </motion.button>

        {isDynamicMode && dynamicPlaylist && onBookmarkDynamic ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            animate={bookmarkPop > 0 ? { scale: iconPopKeyframes } : undefined}
            transition={springSnappy}
            onClick={() => {
              setBookmarkPop((c) => c + 1);
              triggerHaptic('light');
              onBookmarkDynamic(dynamicPlaylist, featuredCoverUrl);
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold transition-colors ${
              isDynamicSaved
                ? 'mono-cta'
                : 'liquid-glass-surface text-zinc-200 hover:text-white'
            }`}
            aria-label={
              isDynamicSaved
                ? tr('Salva na Biblioteca', 'Saved in Library')
                : tr('Salvar na Biblioteca', 'Save to Library')
            }
          >
            <Bookmark className="w-3.5 h-3.5" fill={isDynamicSaved ? 'currentColor' : 'none'} />
            <span>{isDynamicSaved ? tr('Salva', 'Saved') : tr('Salvar', 'Save')}</span>
          </motion.button>
        ) : (
          <>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                setMenuOpen((o) => !o);
              }}
              className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
              aria-label={tr('Opções da playlist', 'Playlist options')}
            >
              <MoreHorizontal className="w-4 h-4" />
            </motion.button>

            <PopoverMenu open={menuOpen} onClose={() => setMenuOpen(false)} widthClass="w-56">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMenuOpen(false);
                  setAddingModalOpen(true);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
              >
                <Plus className="w-3.5 h-3.5 cover-accent-icon" />
                <span>{tr('Adicionar / remover faixas', 'Add / remove tracks')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportM3u()}
                className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
              >
                <Download className="w-3.5 h-3.5 cover-accent-icon" />
                <span>{tr('Exportar playlist (.m3u)', 'Export playlist (.m3u)')}</span>
              </button>
              {playlist && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setMenuOpen(false);
                      setDraftName(playlist.name);
                      setRenaming(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.08]"
                  >
                    {tr('Renomear playlist', 'Rename playlist')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('medium');
                      setMenuOpen(false);
                      onDeletePlaylist(playlist.id);
                      onBack();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-zinc-300 hover:text-white hover:bg-white/[0.08] flex items-center gap-2.5"
                  >
                    <Trash2 className="w-3.5 h-3.5 cover-accent-icon" />
                    <span>{tr('Excluir playlist', 'Delete playlist')}</span>
                  </button>
                </>
              )}
            </PopoverMenu>
          </>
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

      {/* Split Hero Card */}
      <div className="flex items-start gap-4">
        <div className="w-[136px] h-[136px] rounded-[18px] overflow-hidden shrink-0">
          {featuredCoverUrl && (isDynamicMode || playlist?.coverUrl) ? (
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
                  className="w-full bg-[#121216] border border-white/35 rounded-lg px-2.5 py-1 text-sm font-semibold text-white focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('success');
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
                text={activeName}
                className="text-[22px] font-medium text-white leading-tight"
              />
            )}
            <p className="text-sm text-zinc-300 mt-0.5">
              {playlistTracks.length}{' '}
              {playlistTracks.length === 1 ? tr('Faixa', 'Track') : tr('Faixas', 'Tracks')}
            </p>
            <div className="font-mono text-[11px] text-zinc-400 leading-snug mt-1.5">
              <p>{formatDuration(totalSec)} min</p>
              <p>{activeCreatedLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.93 }}
              transition={springSnappy}
              onClick={() => {
                if (playlistTracks[0]) {
                  triggerHaptic('light');
                  onPlayTrack(playlistTracks[0], playlistTracks);
                }
              }}
              disabled={playlistTracks.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full mono-cta disabled:opacity-40 text-xs font-semibold transition-colors"
            >
              <Play className="w-3.5 h-3.5" fill="currentColor" />
              <span>{tr('Tocar', 'Play')}</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              onClick={handlePlayShuffle}
              disabled={playlistTracks.length === 0}
              className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full disabled:opacity-40 flex items-center justify-center transition-colors"
              aria-label={tr('Aleatório', 'Shuffle')}
            >
              <Shuffle className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        </div>
      </div>

      {/* House Suggestion Justification Pill */}
      {activeReasonText && (
        <div className="editorial-reason-pill rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5">
          <Info className="w-4 h-4 text-zinc-400 shrink-0" />
          <p className="text-xs leading-snug">{activeReasonText}</p>
        </div>
      )}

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
          isDynamicMode ? (
            <span className="text-[12px] font-medium tracking-wider uppercase text-zinc-400">
              {tr('FAIXAS DA SUGESTÃO', 'HOUSE MIX TRACKS')}
            </span>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                setAddingModalOpen(true);
              }}
              className="liquid-glass-surface inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5 cover-accent-icon" />
              <span>{tr('Adicionar faixas', 'Add tracks')}</span>
            </motion.button>
          )
        ) : (
          <span className="text-[12px] font-medium tracking-wider uppercase text-zinc-400">
            {tr('ESTATÍSTICAS DA PLAYLIST', 'PLAYLIST STATS')}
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
                className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  active
                    ? 'mono-cta font-semibold'
                    : 'liquid-glass-surface text-zinc-400 hover:text-white'
                }`}
              >
                {tab === 'Músicas' ? tr('Músicas', 'Songs') : 'Stats'}
              </motion.button>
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
                    {...trackLongPress.bindRow(track, () => {
                      triggerHaptic('light');
                      onPlayTrack(track, playlistTracks);
                    })}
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
                          triggerHaptic('light');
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
                      <TrackQualityPill track={track} />
                      <div>
                        <p className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {track.plays}
                        </p>
                        <p className="font-mono text-[10px] text-zinc-500 tabular-nums">
                          {(() => {
                            const q = analyzeTrackAudioQuality(track);
                            return q.isHiRes || q.isLossless
                              ? formatDuration(track.durationSec)
                              : `${formatDuration(track.durationSec)} | ${track.formatLabel}`;
                          })()}
                        </p>
                      </div>
                      {onOpenTrackMenu && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerHaptic('light');
                            onOpenTrackMenu(track);
                          }}
                          className="p-1 text-zinc-400 hover:text-white transition-colors"
                          aria-label={`Opções de ${track.title}`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      )}
                      {!isDynamicMode && (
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
                      )}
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
            subjectName={activeName}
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

      {/* Pick Tracks Bottom Sheet */}
      <BottomSheet
        open={addingModalOpen && !isDynamicMode}
        onClose={() => setAddingModalOpen(false)}
        ariaLabel={tr('Selecionar músicas', 'Select songs')}
      >
        <div className="flex flex-col gap-4 max-h-[70vh]">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">
              {tr('Selecionar músicas', 'Select songs')}
            </h3>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('light');
                setAddingModalOpen(false);
              }}
              className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full flex items-center justify-center"
              aria-label={tr('Fechar', 'Close')}
            >
              <X className="w-4 h-4" />
            </motion.button>
          </div>

          <div className="overflow-y-auto no-scrollbar space-y-2.5 flex-1">
<VirtualList items={allTracks} itemHeight={56} gap={10} overscan={5} getItemKey={(trk) => trk.id} renderItem={(trk) => {
              const selected = playlistTrackIdSet.has(trk.id);
              return (
                <button
                  key={trk.id}
                  type="button"
                  onClick={() => handleToggleTrackInPlaylist(trk.id)}
                  className={`press-spring track-row-opt w-full flex items-center gap-3 p-2 rounded-xl text-left transition-colors ${
                    selected
                      ? 'bg-white/[0.14]'
                      : 'bg-white/[0.04] hover:bg-white/[0.08]'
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
                        : 'bg-white/[0.08] text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
}} />
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('success');
              setAddingModalOpen(false);
            }}
            className="w-full py-2.5 rounded-full mono-cta text-xs font-semibold"
          >
            {tr('Concluir', 'Done')}
          </motion.button>
        </div>
      </BottomSheet>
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
          className="inline-flex items-center gap-2.5 text-white hover:text-zinc-300 transition-colors"
        >
          <span className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center">
            <ChevronLeft className="w-4 h-4" />
          </span>
          <span className="text-lg font-medium">{tr('Voltar', 'Back')}</span>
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

      <div className="flex items-start gap-4">
        <div className="w-[132px] h-[132px] rounded-[18px] overflow-hidden shrink-0">
          <PlaylistCollage tracks={tracks} className="w-full h-full" />
        </div>

        <div className="min-w-0 flex-1 flex flex-col justify-between min-h-[132px] py-0.5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              {tr('Ouça Agora', 'Listen Now')}
            </p>
            <MarqueeText
              as="h1"
              text={title}
              className="text-xl font-semibold text-white tracking-tight mt-0.5"
            />
            <p className="text-xs text-zinc-400 mt-0.5 line-clamp-2">{subtitle}</p>
            <p className="font-mono text-[11px] text-zinc-400 mt-1.5 tabular-nums">
              {tracks.length} {tracks.length === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')} ·{' '}
              {formatDuration(totalSec)}
            </p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => tracks[0] && onPlayTrack(tracks[0], tracks)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full mono-cta text-xs font-semibold transition-colors active:scale-95"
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
              className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center transition-colors"
              aria-label={tr('Aleatório', 'Shuffle')}
            >
              <Shuffle className="w-4 h-4" />
            </button>
          </div>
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
<VirtualList items={tracks} itemHeight={56} gap={8} overscan={5} getItemKey={(trk) => trk.id} renderItem={(trk, idx) => {
              const isCurrent = trk.id === currentTrackId;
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
                    <TrackQualityPill track={trk} />
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {formatDuration(trk.durationSec)}
                    </span>
                  </div>
                </div>
              );
}} />
          </div>
        )}
      </section>
    </motion.div>
  );
}

