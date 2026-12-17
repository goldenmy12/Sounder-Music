import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownWideNarrow,
  Check,
  ChevronLeft,
  FolderUp,
  ImagePlus,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { optimizeCoverBlobToDataUrl } from '../audio/metadataParser';
import { BottomSheet, PopoverMenu } from '../components/AnimatedOverlays';
import { formatDuration } from '../data/musicData';
import type {
  AppScreen,
  DerivedAlbum,
  DerivedArtist,
  Track,
  UserPlaylist,
} from '../types/music';
import { ArtistPortrait } from '../components/ArtistPortrait';
import { CoverArt } from '../components/CoverArt';
import { triggerHaptic } from '../utils/haptics';
import { springSnappy } from '../utils/motion';
import { PlaylistCollage } from './PlaylistDetailScreen';

interface LibraryScreenProps {
  tracks: Track[];
  albums: DerivedAlbum[];
  artists: DerivedArtist[];
  playlists: UserPlaylist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  initialTab?: 'Músicas' | 'Álbuns' | 'Artistas' | 'Playlist' | 'Gêneros';
  genreFilter?: string;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
  onUpdateTrackMeta: (
    trackId: string,
    patch: {
      title: string;
      artist: string;
      album: string;
      genre: string;
      releaseYear: number;
      coverUrl?: string;
      applyCoverToAlbum?: boolean;
    }
  ) => void;
  onDeleteTrack: (trackId: string) => void;
  onCreatePlaylist: (name: string, trackIds: string[]) => UserPlaylist;
}

const WEEKDAY_NAMES_PT = [
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
];

export function LibraryScreen({
  tracks,
  albums,
  artists,
  playlists,
  currentTrackId,
  isPlaying,
  initialTab = 'Músicas',
  genreFilter,
  onBack,
  onNavigate,
  onPlayTrack,
  onTriggerImportFiles,
  onTriggerImportFolder,
  onUpdateTrackMeta,
  onDeleteTrack,
  onCreatePlaylist,
}: LibraryScreenProps) {
  const [tab, setTab] = useState<'Músicas' | 'Álbuns' | 'Artistas' | 'Playlist' | 'Gêneros'>(
    initialTab
  );
  const [activeGenre, setActiveGenre] = useState<string | null>(genreFilter ?? null);
  const [sortMode, setSortMode] = useState<'A-Z' | 'Plays'>('A-Z');
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedPersonalizedIds, setSavedPersonalizedIds] = useState<Record<string, boolean>>({});

  // Create Playlist Modal
  const [createPlOpen, setCreatePlOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlTrackIds, setNewPlTrackIds] = useState<string[]>([]);

  // Quick metadata editor modal
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbum, setEditAlbum] = useState('');
  const [editGenre, setEditGenre] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState<string>('');
  const [applyCoverToAlbum, setApplyCoverToAlbum] = useState<boolean>(true);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // Long-press on a track row to open metadata editor
  const [pressingTrackId, setPressingTrackId] = useState<string | null>(null);
  const trackLongPressTimerRef = useRef<number | null>(null);
  const trackLongPressTriggeredRef = useRef(false);
  const trackLongPressOriginRef = useRef<{ x: number; y: number } | null>(null);

  const cancelTrackLongPress = () => {
    if (trackLongPressTimerRef.current !== null) {
      window.clearTimeout(trackLongPressTimerRef.current);
      trackLongPressTimerRef.current = null;
    }
    trackLongPressOriginRef.current = null;
    setPressingTrackId(null);
  };

  useEffect(() => {
    return () => {
      if (trackLongPressTimerRef.current !== null) {
        window.clearTimeout(trackLongPressTimerRef.current);
      }
    };
  }, []);

  const openEditor = (t: Track) => {
    setEditingTrack(t);
    setEditTitle(t.title);
    setEditArtist(t.artist);
    setEditAlbum(t.album);
    setEditGenre(t.genre);
    setEditYear(String(t.releaseYear));
    setEditCoverUrl(t.coverUrl);
    setApplyCoverToAlbum(true);
  };

  const handleCoverPick = async (file: File) => {
    const optimized = await optimizeCoverBlobToDataUrl(file);
    if (optimized) {
      setEditCoverUrl(optimized);
    }
  };

  const saveEditor = () => {
    if (!editingTrack) return;
    const yr = Number(editYear);
    onUpdateTrackMeta(editingTrack.id, {
      title: editTitle.trim() || editingTrack.title,
      artist: editArtist.trim() || 'Artista desconhecido',
      album: editAlbum.trim() || 'Single',
      genre: editGenre.trim() || 'Alternativo',
      releaseYear: Number.isFinite(yr) && yr >= 1950 && yr <= 2030 ? yr : editingTrack.releaseYear,
      coverUrl: editCoverUrl !== editingTrack.coverUrl ? editCoverUrl : undefined,
      applyCoverToAlbum: editCoverUrl !== editingTrack.coverUrl && applyCoverToAlbum,
    });
    setEditingTrack(null);
  };

  const sortedTracks = useMemo(() => {
    const filtered = activeGenre
      ? tracks.filter((t) => t.genre.toLowerCase() === activeGenre.toLowerCase())
      : tracks;
    const copy = [...filtered];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.plays - a.plays);
    }
    return copy;
  }, [tracks, activeGenre, sortMode]);

  const sortedAlbums = useMemo(() => {
    const genreAlbumIds = activeGenre
      ? new Set(
          tracks
            .filter((t) => t.genre.toLowerCase() === activeGenre.toLowerCase())
            .map((t) => t.albumId)
        )
      : null;
    const filtered = genreAlbumIds ? albums.filter((a) => genreAlbumIds.has(a.id)) : albums;
    const copy = [...filtered];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.totalPlays - a.totalPlays || a.title.localeCompare(b.title, 'pt-BR'));
    }
    return copy;
  }, [albums, tracks, activeGenre, sortMode]);

  const topArtists = useMemo(
    () => [...artists].sort((a, b) => b.totalPlays - a.totalPlays || b.trackIds.length - a.trackIds.length),
    [artists]
  );

  const sortedArtists = useMemo(() => {
    const filtered = activeGenre
      ? artists.filter((a) => a.primaryGenre.toLowerCase() === activeGenre.toLowerCase())
      : artists;
    const copy = [...filtered];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.totalPlays - a.totalPlays || a.name.localeCompare(b.name, 'pt-BR'));
    }
    return copy;
  }, [artists, activeGenre, sortMode]);

  const sortedPlaylists = useMemo(() => {
    const copy = [...playlists];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.trackIds.length - a.trackIds.length);
    }
    return copy;
  }, [playlists, sortMode]);

  // Dynamic personalized playlists computed from the user's real imported tracks
  const personalizedPlaylists = useMemo(() => {
    if (tracks.length === 0) return [];
    const weekday = WEEKDAY_NAMES_PT[new Date().getDay()] ?? 'segunda';
    const byPlays = [...tracks].sort((a, b) => b.plays - a.plays);
    const byRecent = [...tracks].sort((a, b) => b.addedAtIso.localeCompare(a.addedAtIso));
    const mixOne = byPlays.slice(0, Math.min(8, tracks.length));
    const mixTwoPool = [...byRecent].reverse();
    const mixTwo = mixTwoPool.slice(0, Math.min(8, tracks.length));

    return [
      {
        id: `pers-weekday-${weekday}`,
        title: `Playlist de ${weekday}`,
        tracks: mixOne,
        gradient: 'from-[#4F4AE8] via-[#312EB4] to-[#1A1678]',
      },
      {
        id: 'pers-vibe',
        title: tracks.some((t) => t.plays > 0) ? 'Descobertas do dia' : 'Sessão inicial',
        tracks: mixTwo,
        gradient: 'from-[#DF5D6E] via-[#7A3F93] to-[#231C7A]',
      },
    ];
  }, [tracks]);

  const handleSavePersonalized = (pers: { id: string; title: string; tracks: Track[] }) => {
    if (savedPersonalizedIds[pers.id]) return;
    onCreatePlaylist(
      pers.title,
      pers.tracks.map((t) => t.id)
    );
    setSavedPersonalizedIds((prev) => ({ ...prev, [pers.id]: true }));
  };

  const handleShuffleAllArtists = () => {
    if (tracks.length === 0) return;
    const pick = tracks[Math.floor(Math.random() * tracks.length)];
    onPlayTrack(pick);
  };

  const handleConfirmCreatePlaylist = () => {
    const cleanName = newPlName.trim();
    if (!cleanName) return;
    const created = onCreatePlaylist(cleanName, newPlTrackIds);
    setNewPlName('');
    setNewPlTrackIds([]);
    setCreatePlOpen(false);
    onNavigate({ type: 'playlist-detail', playlistId: created.id });
  };

  const genreCards = useMemo(() => {
    const map = new Map<string, Track[]>();
    tracks.forEach((t) => {
      const label = (t.genre || 'Alternativo').trim();
      const bucket = map.get(label) ?? [];
      bucket.push(t);
      map.set(label, bucket);
    });
    const list = Array.from(map.entries()).map(([genre, genreTracks]) => {
      const sorted = [...genreTracks].sort((a, b) => b.plays - a.plays);
      const rep = sorted.find((t) => Boolean(t.coverUrl)) ?? sorted[0];
      const totalPlays = genreTracks.reduce((s, t) => s + t.plays, 0);
      return {
        genre,
        tracks: sorted,
        count: genreTracks.length,
        totalPlays,
        coverUrl: rep?.coverUrl ?? '',
        accentColor: rep?.accentColor ?? '#7C6CF6',
      };
    });
    if (sortMode === 'A-Z') {
      list.sort((a, b) => a.genre.localeCompare(b.genre, 'pt-BR'));
    } else {
      list.sort((a, b) => b.count - a.count || b.totalPlays - a.totalPlays);
    }
    return list;
  }, [tracks, sortMode]);

  const tabs: Array<'Músicas' | 'Álbuns' | 'Artistas' | 'Playlist' | 'Gêneros'> = [
    'Músicas',
    'Álbuns',
    'Artistas',
    'Playlist',
    'Gêneros',
  ];

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  return (
    <div className="px-4 pt-5 pb-40 space-y-5">
      {/* Top Bar */}
      <header className="flex items-center justify-between relative">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h1 className="text-xl font-semibold text-white">
            {tab === 'Playlist' ? 'Playlist' : tab === 'Gêneros' ? 'Gêneros' : 'Biblioteca'}
          </h1>
        </div>

        <div className="flex items-center gap-2 relative">
          {tab === 'Playlist' ? (
            <button
              type="button"
              onClick={() => setCreatePlOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onTriggerImportFiles}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-medium transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importar</span>
            </button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setMenuOpen((o) => !o);
            }}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Mais opções da biblioteca"
          >
            <MoreHorizontal className="w-4 h-4" />
          </motion.button>

          <PopoverMenu open={menuOpen} onClose={() => setMenuOpen(false)}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setMenuOpen(false);
                setCreatePlOpen(true);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
            >
              <Plus className="w-3.5 h-3.5 text-[#7C6CF6]" />
              <span>Criar nova playlist</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setMenuOpen(false);
                onTriggerImportFiles();
              }}
              className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
            >
              <Upload className="w-3.5 h-3.5 text-[#7C6CF6]" />
              <span>Importar músicas (MP3/WAV)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setMenuOpen(false);
                onTriggerImportFolder();
              }}
              className="w-full px-3.5 py-2.5 rounded-xl text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
            >
              <FolderUp className="w-3.5 h-3.5 text-[#5EE0B5]" />
              <span>Importar pasta de músicas</span>
            </button>
          </PopoverMenu>
        </div>
      </header>

      {/* Filter Pills with Spring Sliding Indicator */}
      <div className="carousel-scroll flex items-center gap-2 overflow-x-auto no-scrollbar">
        {tabs.map((item) => {
          const active = tab === item;
          return (
            <motion.button
              key={item}
              type="button"
              whileTap={{ scale: 0.93 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('selection');
                setTab(item);
              }}
              className={`relative px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active ? 'text-white' : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="libraryTabActivePill"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-full bg-[#7C6CF6]"
                />
              )}
              <span className="relative z-10">{item}</span>
            </motion.button>
          );
        })}
      </div>

      {/* Active Genre Filter Banner */}
      {activeGenre && (
        <div className="flex items-center justify-between bg-[#181828] border border-[#7C6CF6]/40 rounded-xl px-3.5 py-2">
          <span className="text-xs text-[#C6C7D6]">
            Filtrando por gênero: <strong className="text-white">{activeGenre}</strong>
          </span>
          <button
            type="button"
            onClick={() => setActiveGenre(null)}
            className="text-xs text-[#7C6CF6] hover:text-white"
          >
            Limpar
          </button>
        </div>
      )}

      {/* Sub-header Count & Sort */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-[#7E7F96]">
          {tab === 'Músicas' &&
            `${sortedTracks.length} ${sortedTracks.length === 1 ? 'música' : 'músicas'}`}
          {tab === 'Álbuns' &&
            `${sortedAlbums.length} ${sortedAlbums.length === 1 ? 'álbum' : 'álbuns'}`}
          {tab === 'Artistas' &&
            `${tracks.length} ${tracks.length === 1 ? 'música' : 'músicas'} · ${sortedArtists.length} ${
              sortedArtists.length === 1 ? 'artista' : 'artistas'
            }`}
          {tab === 'Playlist' &&
            `${playlists.length} ${playlists.length === 1 ? 'Playlist' : 'Playlists'}`}
          {tab === 'Gêneros' &&
            `${genreCards.length} ${genreCards.length === 1 ? 'gênero' : 'gêneros'}`}
        </span>

        {tracks.length > 0 && (
          <button
            type="button"
            onClick={() => setSortMode((s) => (s === 'A-Z' ? 'Plays' : 'A-Z'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151520] border border-white/[0.05] text-xs text-[#B5B6C9] hover:text-white transition-colors"
          >
            <ArrowDownWideNarrow className="w-3.5 h-3.5" />
            <span>
              {sortMode === 'A-Z'
                ? 'A-Z'
                : tab === 'Playlist' || tab === 'Gêneros'
                  ? 'Mais faixas'
                  : 'Mais ouvidos'}
            </span>
          </button>
        )}
      </div>

      {/* Empty Library State */}
      {tracks.length === 0 ? (
        <div className="bg-[#13131C] border border-white/[0.06] rounded-3xl p-7 text-center space-y-4">
          <p className="text-base font-semibold text-white">Sua biblioteca está vazia</p>
          <p className="text-xs text-[#8E8FA6] leading-relaxed">
            Importe suas próprias músicas em MP3, FLAC, WAV ou M4A para ouvir e acompanhar estatísticas reais.
          </p>
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={onTriggerImportFiles}
              className="w-full py-3 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>Selecionar músicas</span>
            </button>
            <button
              type="button"
              onClick={onTriggerImportFolder}
              className="w-full py-2.5 rounded-full bg-[#191926] text-[#C6C7D6] text-xs font-medium inline-flex items-center justify-center gap-2"
            >
              <FolderUp className="w-4 h-4 text-[#5EE0B5]" />
              <span>Importar pasta inteira</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {tab === 'Músicas' && (
            <div className="space-y-3">
              {sortedTracks.map((track) => {
                const isCurrent = track.id === currentTrackId;
                const isPressing = pressingTrackId === track.id;
                return (
                  <div
                    key={track.id}
                    onPointerDown={(e) => {
                      trackLongPressTriggeredRef.current = false;
                      cancelTrackLongPress();
                      trackLongPressOriginRef.current = { x: e.clientX, y: e.clientY };
                      setPressingTrackId(track.id);
                      trackLongPressTimerRef.current = window.setTimeout(() => {
                        trackLongPressTimerRef.current = null;
                        trackLongPressTriggeredRef.current = true;
                        setPressingTrackId(null);
                        triggerHaptic('medium');
                        openEditor(track);
                      }, 400);
                    }}
                    onPointerMove={(e) => {
                      if (!trackLongPressOriginRef.current) return;
                      const dx = Math.abs(e.clientX - trackLongPressOriginRef.current.x);
                      const dy = Math.abs(e.clientY - trackLongPressOriginRef.current.y);
                      if (dx > 10 || dy > 10) {
                        cancelTrackLongPress();
                      }
                    }}
                    onPointerUp={cancelTrackLongPress}
                    onPointerCancel={cancelTrackLongPress}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (trackLongPressTriggeredRef.current) {
                        trackLongPressTriggeredRef.current = false;
                        return;
                      }
                      triggerHaptic('light');
                      onPlayTrack(track, sortedTracks);
                    }}
                    style={{
                      transform: isPressing ? 'scale(0.968)' : 'scale(1)',
                      transition: 'transform 180ms var(--ease-ios)',
                    }}
                    className="track-row-opt flex items-center gap-3.5 py-1.5 cursor-pointer group select-none will-change-transform"
                  >
                    <CoverArt
                      src={track.coverUrl}
                      alt={track.title}
                      accentColor={track.accentColor}
                      sizeClass="w-13 h-13"
                      roundedClass="rounded-xl"
                      isPlaying={isCurrent && isPlaying}
                      showEqualizer={isCurrent && isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (trackLongPressTriggeredRef.current) {
                            trackLongPressTriggeredRef.current = false;
                            return;
                          }
                          onNavigate({ type: 'track-stats', trackId: track.id });
                        }}
                        className={`block text-left text-[15px] font-semibold truncate max-w-full hover:underline ${
                          isCurrent ? 'text-[#7C6CF6]' : 'text-white group-hover:text-[#A59BFF]'
                        }`}
                      >
                        {track.title}
                      </button>
                      <p className="text-[13px] text-[#8E8FA6] truncate mt-0.5">
                        {track.artist} · {track.album}
                      </p>
                    </div>

                    <div className="flex items-center shrink-0">
                      <span className="font-mono text-xs text-[#7E7F96] tabular-nums whitespace-nowrap">
                        {formatDuration(track.durationSec)} | {track.formatLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'Álbuns' && (
            <div className="grid grid-cols-2 gap-4">
              {sortedAlbums.map((album) => (
                <button
                  key={album.id}
                  type="button"
                  onClick={() => onNavigate({ type: 'album-detail', albumId: album.id })}
                  className="text-left group"
                >
                  <CoverArt
                    src={album.coverUrl}
                    alt={album.title}
                    sizeClass="w-full aspect-square"
                    roundedClass="rounded-2xl"
                  />
                  <p className="text-sm font-semibold text-white truncate mt-2 group-hover:text-[#7C6CF6]">
                    {album.title}
                  </p>
                  <p className="text-xs text-[#7E7F96] truncate">
                    {album.artist} · {album.year}
                  </p>
                </button>
              ))}
            </div>
          )}

          {/* ARTISTAS TAB (Matches image_60afe9f6.png) */}
          {tab === 'Artistas' && (
            <div className="space-y-7">
              {/* PRINCIPAIS ARTISTAS horizontal circular carousel */}
              {topArtists.length > 0 && (
                <section className="space-y-3.5">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                    PRINCIPAIS ARTISTAS
                  </h2>

                  <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                    {topArtists.slice(0, 6).map((artist, idx) => (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => onNavigate({ type: 'artist-detail', artistId: artist.id })}
                        className="flex flex-col items-center shrink-0 w-[154px] group"
                      >
                        <ArtistPortrait
                          artistName={artist.name}
                          sizeClass="w-[154px] h-[154px]"
                          roundedClass="rounded-full"
                          className="group-hover:border-[#7C6CF6]/60 transition-colors"
                        />
                        <div className="mt-2.5 flex items-baseline justify-center gap-1.5 max-w-full px-1">
                          <span className="font-mono text-sm font-semibold text-[#7C6CF6] shrink-0">
                            #{idx + 1}
                          </span>
                          <span className="text-sm font-medium text-[#E4E5F0] group-hover:text-white truncate">
                            {artist.name}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* TODOS OS ARTISTAS 2-column circular grid with shuffle button */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                    TODOS OS ARTISTAS
                  </h2>
                  <button
                    type="button"
                    onClick={handleShuffleAllArtists}
                    className="w-8 h-8 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white active:scale-95 transition-all"
                    aria-label="Reproduzir artistas aleatoriamente"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-x-5 gap-y-6">
                  {sortedArtists.map((artist) => (
                    <button
                      key={artist.id}
                      type="button"
                      onClick={() => onNavigate({ type: 'artist-detail', artistId: artist.id })}
                      className="flex flex-col items-center group"
                    >
                      <ArtistPortrait
                        artistName={artist.name}
                        sizeClass="w-full aspect-square"
                        roundedClass="rounded-full"
                        className="group-hover:border-[#7C6CF6]/60 transition-colors"
                      />
                      <p className="mt-2.5 text-[15px] font-semibold text-white group-hover:text-[#A59BFF] truncate max-w-full text-center transition-colors">
                        {artist.name}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* PLAYLIST TAB (Matches image_6bca2db4.png) */}
          {tab === 'Playlist' && (
            <div className="space-y-7">
              {/* PLAYLISTS PERSONALIZADAS */}
              {personalizedPlaylists.length > 0 && (
                <section className="space-y-3.5">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                    PLAYLISTS PERSONALIZADAS
                  </h2>

                  <div className="grid grid-cols-2 gap-3.5">
                    {personalizedPlaylists.map((pers) => {
                      const isSaved = Boolean(savedPersonalizedIds[pers.id]);
                      return (
                        <div
                          key={pers.id}
                          className={`theme-keep-dark relative rounded-[20px] p-4 min-h-[196px] flex flex-col justify-between bg-gradient-to-br ${pers.gradient} shadow-lg overflow-hidden`}
                        >
                          <div className="flex items-start justify-between">
                            <button
                              type="button"
                              onClick={() => handleSavePersonalized(pers)}
                              className={`px-3.5 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                                isSaved
                                  ? 'bg-[#10261F] text-[#5EE0B5]'
                                  : 'bg-[#0C0C12]/85 hover:bg-[#0C0C12] text-white'
                              }`}
                            >
                              {isSaved ? 'Salva ✓' : 'Salvar'}
                            </button>
                          </div>

                          <div className="space-y-1 pr-9 mt-5">
                            <p className="text-[11px] leading-tight text-white/70">
                              Playlist
                              <br />
                              Personalizada
                            </p>
                            <p className="text-[17px] font-semibold leading-snug text-white pt-1">
                              {pers.title}
                            </p>
                            <p className="text-[11px] text-white/75 pt-0.5">
                              {pers.tracks.length}{' '}
                              {pers.tracks.length === 1 ? 'música' : 'músicas'}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              pers.tracks[0] && onPlayTrack(pers.tracks[0], pers.tracks)
                            }
                            className="absolute bottom-3.5 right-3.5 w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-xs flex items-center justify-center text-white active:scale-95 transition-all"
                            aria-label={`Tocar ${pers.title}`}
                          >
                            <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* SUAS PLAYLISTS */}
              <section className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                    SUAS PLAYLISTS
                  </h2>
                  <button
                    type="button"
                    onClick={() => setCreatePlOpen(true)}
                    className="text-xs text-[#7C6CF6] hover:text-white font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Criar</span>
                  </button>
                </div>

                {sortedPlaylists.length === 0 ? (
                  <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-3">
                    <p className="text-sm font-medium text-white">Nenhuma playlist criada ainda</p>
                    <p className="text-xs text-[#8E8FA6] leading-relaxed">
                      Salve uma playlist personalizada acima ou crie sua própria coleção de faixas.
                    </p>
                    <button
                      type="button"
                      onClick={() => setCreatePlOpen(true)}
                      className="px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold"
                    >
                      Criar playlist
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3.5">
                    {sortedPlaylists.map((pl) => {
                      const plTracks = pl.trackIds
                        .map((id) => trackById.get(id))
                        .filter((t): t is Track => Boolean(t));
                      return (
                        <div
                          key={pl.id}
                          onClick={() => {
                            triggerHaptic('light');
                            onNavigate({ type: 'playlist-detail', playlistId: pl.id });
                          }}
                          className="press-spring-card rounded-[20px] bg-[#12131B] border border-white/[0.05] overflow-hidden cursor-pointer group hover:border-[#7C6CF6]/40 transition-colors"
                        >
                          <div className="relative">
                            {pl.coverUrl ? (
                              <CoverArt
                                src={pl.coverUrl}
                                alt={pl.name}
                                sizeClass="w-full aspect-square"
                                roundedClass="rounded-none"
                              />
                            ) : (
                              <PlaylistCollage
                                tracks={plTracks}
                                className="w-full aspect-square"
                              />
                            )}
                            {pl.isHouseSuggestion && (
                              <span
                                className="theme-keep-dark absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[9.5px] font-medium text-white border border-white/15"
                                style={{ backgroundColor: 'rgba(10,10,16,0.62)' }}
                              >
                                Sugestão da casa
                              </span>
                            )}
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.88 }}
                              transition={springSnappy}
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerHaptic('light');
                                if (plTracks[0]) onPlayTrack(plTracks[0], plTracks);
                              }}
                              className="absolute -bottom-4 right-3 w-10 h-10 rounded-full bg-[#7C6CF6] hover:bg-[#8D7FF8] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(124,108,246,0.45)] z-10"
                              aria-label={`Tocar ${pl.name}`}
                            >
                              <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                            </motion.button>
                          </div>

                          <div className="px-3.5 pt-4 pb-3.5">
                            <p className="text-[16px] font-semibold text-white group-hover:text-[#A59BFF] truncate transition-colors">
                              {pl.name}
                            </p>
                            <p className="font-mono text-[11px] text-[#7E7F96] mt-1">
                              {pl.createdAtLabel}
                            </p>
                            <p className="font-mono text-[11px] text-[#7E7F96] mt-0.5">
                              {plTracks.length} {plTracks.length === 1 ? 'Faixa' : 'Faixas'}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* GÊNEROS TAB (Matches image_4697f09d.png) */}
          {tab === 'Gêneros' && (
            <div className="space-y-3.5">
              {genreCards.map((item) => (
                <div
                  key={item.genre}
                  onClick={() => {
                    setActiveGenre(item.genre);
                    setTab('Músicas');
                  }}
                  className="bg-[#12131B] border border-white/[0.05] hover:border-[#7C6CF6]/45 rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-4 cursor-pointer group transition-colors"
                >
                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-[21px] font-medium text-white group-hover:text-[#A59BFF] truncate leading-tight transition-colors">
                        {item.genre}
                      </p>
                      <p className="text-xs text-[#8E8FA6] mt-0.5">
                        {item.count} {item.count === 1 ? 'Música' : 'Músicas'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (item.tracks[0]) onPlayTrack(item.tracks[0], item.tracks);
                      }}
                      className="self-start inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#22232F] hover:bg-[#7C6CF6] text-white text-xs font-medium transition-colors active:scale-95"
                    >
                      <Play className="w-3.5 h-3.5" fill="currentColor" />
                      <span>Tocar</span>
                    </button>
                  </div>

                  <CoverArt
                    src={item.coverUrl}
                    alt={item.genre}
                    accentColor={item.accentColor}
                    sizeClass="w-[92px] h-[92px]"
                    roundedClass="rounded-[14px]"
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Create Playlist Bottom Sheet */}
      <BottomSheet
        open={createPlOpen}
        onClose={() => setCreatePlOpen(false)}
        ariaLabel="Nova Playlist"
        contentClassName="bg-[#13131C] border-t border-white/10 rounded-t-[28px] px-5 pt-2.5 pb-10 max-h-[82vh] flex flex-col gap-4"
      >
        <div className="flex items-center justify-between shrink-0">
          <h3 className="text-base font-semibold text-white">Nova Playlist</h3>
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            transition={springSnappy}
            onClick={() => {
              triggerHaptic('light');
              setCreatePlOpen(false);
            }}
            className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </motion.button>
        </div>

        <div>
          <label className="text-[11px] text-[#8E8FA6] block mb-1.5">Nome da playlist</label>
          <input
            type="text"
            value={newPlName}
            onChange={(e) => setNewPlName(e.target.value)}
            placeholder="Ex: Walk Night, Madrugada..."
            className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none"
            autoFocus
          />
        </div>

        {tracks.length > 0 && (
          <div className="flex-1 min-h-0 flex flex-col gap-2">
            <span className="text-[11px] text-[#8E8FA6]">
              Selecionar faixas ({newPlTrackIds.length})
            </span>
            <div className="overflow-y-auto no-scrollbar space-y-2 max-h-[240px]">
              {tracks.map((trk) => {
                const checked = newPlTrackIds.includes(trk.id);
                return (
                  <button
                    key={trk.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setNewPlTrackIds((prev) =>
                        checked ? prev.filter((id) => id !== trk.id) : [...prev, trk.id]
                      );
                    }}
                    className={`press-spring w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors ${
                      checked
                        ? 'bg-[#1D1B35] border-[#7C6CF6]/60'
                        : 'bg-[#0D0D15] border-white/[0.04]'
                    }`}
                  >
                    <CoverArt
                      src={trk.coverUrl}
                      alt={trk.title}
                      accentColor={trk.accentColor}
                      sizeClass="w-9 h-9"
                      roundedClass="rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-white truncate">{trk.title}</p>
                      <p className="text-[10px] text-[#7E7F96] truncate">{trk.artist}</p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-[#7C6CF6] text-white'
                          : 'bg-[#1A1A28] border border-white/10 text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={springSnappy}
          onClick={() => {
            triggerHaptic('success');
            handleConfirmCreatePlaylist();
          }}
          disabled={!newPlName.trim()}
          className="w-full py-3 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] disabled:opacity-40 text-white text-xs font-semibold transition-colors shrink-0"
        >
          Criar playlist
        </motion.button>
      </BottomSheet>

      {/* Tag Editor / Track Options Bottom Sheet */}
      <BottomSheet
        open={Boolean(editingTrack)}
        onClose={() => setEditingTrack(null)}
        ariaLabel="Dados da música"
        contentClassName="bg-[#13131C] border-t border-white/10 rounded-t-[28px] px-5 pt-2.5 pb-10 space-y-4 max-h-[84vh] overflow-y-auto no-scrollbar"
      >
        {editingTrack && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Dados da música</h3>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('light');
                  setEditingTrack(null);
                }}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            <div className="flex items-center gap-3.5 bg-[#0B0B11] border border-white/10 rounded-2xl p-3">
              <CoverArt
                src={editCoverUrl}
                alt={editTitle || editingTrack.title}
                accentColor={editingTrack.accentColor}
                sizeClass="w-14 h-14"
                roundedClass="rounded-xl"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void handleCoverPick(f);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    coverInputRef.current?.click();
                  }}
                  className="press-spring px-3 py-1.5 rounded-full bg-[#7C6CF6]/20 border border-[#7C6CF6]/45 text-xs font-medium text-[#B9B0FF] hover:bg-[#7C6CF6]/30 inline-flex items-center gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Adicionar / alterar capa</span>
                </button>
                <label className="flex items-center gap-2 text-[11px] text-[#8E8FA6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyCoverToAlbum}
                    onChange={(e) => {
                      triggerHaptic('selection');
                      setApplyCoverToAlbum(e.target.checked);
                    }}
                    className="rounded accent-[#7C6CF6]"
                  />
                  <span>Aplicar capa a todo o álbum</span>
                </label>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-[#8E8FA6] block mb-1">Título</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-[#7C6CF6]"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#8E8FA6] block mb-1">Artista</label>
                <input
                  type="text"
                  value={editArtist}
                  onChange={(e) => setEditArtist(e.target.value)}
                  className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-[#7C6CF6]"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#8E8FA6] block mb-1">Álbum</label>
                <input
                  type="text"
                  value={editAlbum}
                  onChange={(e) => setEditAlbum(e.target.value)}
                  className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-[#7C6CF6]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-[#8E8FA6] block mb-1">Gênero</label>
                  <input
                    type="text"
                    value={editGenre}
                    onChange={(e) => setEditGenre(e.target.value)}
                    placeholder="Ex: Rock, Jazz..."
                    className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-[#7C6CF6]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#8E8FA6] block mb-1">Ano</label>
                  <input
                    type="number"
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    placeholder="1995"
                    className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-mono focus:border-[#7C6CF6]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  onDeleteTrack(editingTrack.id);
                  setEditingTrack(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-[#E87564] hover:text-white transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remover</span>
              </button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('success');
                  saveEditor();
                }}
                className="px-5 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold"
              >
                Salvar tags
              </motion.button>
            </div>
          </>
        )}
      </BottomSheet>
    </div>
  );
}

interface SearchScreenProps {
  tracks: Track[];
  albums: DerivedAlbum[];
  currentTrackId: string | null;
  isPlaying: boolean;
  initialQuery?: string;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track) => void;
  onTriggerImportFiles: () => void;
}

export function SearchScreen({
  tracks,
  albums,
  currentTrackId,
  isPlaying,
  initialQuery = '',
  onBack,
  onNavigate,
  onPlayTrack,
  onTriggerImportFiles,
}: SearchScreenProps) {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<'Tudo' | 'Músicas' | 'Artistas' | 'Álbuns' | 'Gêneros'>('Tudo');

  const q = query.trim().toLowerCase();

  const matchingTracks = useMemo(() => {
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q)
    );
  }, [tracks, q]);

  const matchingAlbums = useMemo(() => {
    if (!q) return albums;
    return albums.filter(
      (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
    );
  }, [albums, q]);

  const matchingArtists = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    tracks.forEach((t) => {
      if (q && !t.artist.toLowerCase().includes(q)) return;
      const existing = map.get(t.artistId);
      if (existing) existing.count += 1;
      else map.set(t.artistId, { id: t.artistId, name: t.artist, count: 1 });
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [tracks, q]);

  const matchingGenres = useMemo(() => {
    const map = new Map<string, number>();
    tracks.forEach((t) => {
      if (q && !t.genre.toLowerCase().includes(q)) return;
      map.set(t.genre, (map.get(t.genre) ?? 0) + 1);
    });
    return Array.from(map.entries())
      .map(([genre, count]) => ({ genre, count }))
      .sort((a, b) => b.count - a.count);
  }, [tracks, q]);

  const totalCount =
    scope === 'Músicas'
      ? matchingTracks.length
      : scope === 'Artistas'
        ? matchingArtists.length
        : scope === 'Álbuns'
          ? matchingAlbums.length
          : scope === 'Gêneros'
            ? matchingGenres.length
            : matchingTracks.length + matchingAlbums.length + matchingArtists.length;

  return (
    <div className="px-4 pt-5 pb-40 space-y-5">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h1 className="text-xl font-semibold text-white">Pesquisa</h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ type: 'settings' })}
          className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
          aria-label="Definições"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </header>

      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#8E8FA6] absolute left-4 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar músicas, artistas, álbuns ou gêneros..."
          className="w-full bg-[#13131C] border border-[#7C6CF6]/70 rounded-xl pl-11 pr-10 py-3 text-sm text-white placeholder:text-[#6F7085] focus:border-[#7C6CF6] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="w-6 h-6 rounded-full bg-[#242434] flex items-center justify-center text-[#9A9BB2] hover:text-white absolute right-3"
            aria-label="Limpar busca"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="carousel-scroll flex items-center gap-2 overflow-x-auto no-scrollbar">
        {(['Tudo', 'Músicas', 'Artistas', 'Álbuns', 'Gêneros'] as const).map((item) => {
          const active = scope === item;
          return (
            <motion.button
              key={item}
              type="button"
              whileTap={{ scale: 0.93 }}
              transition={springSnappy}
              onClick={() => {
                triggerHaptic('selection');
                setScope(item);
              }}
              className={`relative px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active ? 'text-white' : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="searchScopeActivePill"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-full bg-[#7C6CF6]"
                />
              )}
              <span className="relative z-10">{item}</span>
            </motion.button>
          );
        })}
      </div>

      <p className="text-xs text-[#7E7F96]">
        <span className="text-[#7C6CF6] font-medium">{totalCount} resultados</span>{' '}
        {query ? `para "${query}"` : 'na sua biblioteca'}
      </p>

      {tracks.length === 0 ? (
        <div className="bg-[#13131C] rounded-2xl p-6 text-center space-y-3">
          <p className="text-sm text-white font-medium">Nenhuma música importada ainda</p>
          <button
            type="button"
            onClick={onTriggerImportFiles}
            className="px-4 py-2 rounded-full bg-[#7C6CF6] text-white text-xs font-semibold"
          >
            Importar minhas músicas
          </button>
        </div>
      ) : (
        <>
          {(scope === 'Tudo' || scope === 'Artistas') && matchingArtists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-[#9A9BB2]">Artistas</h2>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Artistas' })}
                  className="px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white"
                >
                  Ver tudo
                </button>
              </div>
              <div className="space-y-2.5">
                {(scope === 'Artistas' ? matchingArtists : matchingArtists.slice(0, 4)).map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onNavigate({ type: 'artist-detail', artistId: art.id })}
                    className="w-full flex items-center gap-3 text-left group"
                  >
                    <ArtistPortrait
                      artistName={art.name}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-full"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white group-hover:text-[#7C6CF6] truncate">
                        {art.name}
                      </p>
                      <p className="text-xs text-[#7E7F96] truncate">
                        {art.count} {art.count === 1 ? 'música' : 'músicas'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(scope === 'Tudo' || scope === 'Álbuns') && matchingAlbums.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-[#9A9BB2]">Álbuns</h2>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Álbuns' })}
                  className="px-2.5 py-1 rounded-full bg-[#171722] text-[11px] text-[#9A9BB2] hover:text-white"
                >
                  Ver tudo
                </button>
              </div>
              <div className="space-y-3">
                {(scope === 'Álbuns' ? matchingAlbums : matchingAlbums.slice(0, 3)).map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => onNavigate({ type: 'album-detail', albumId: alb.id })}
                    className="w-full flex items-center gap-3 text-left group"
                  >
                    <CoverArt
                      src={alb.coverUrl}
                      alt={alb.title}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white group-hover:text-[#7C6CF6] truncate">
                        {alb.title}
                      </p>
                      <p className="text-xs text-[#7E7F96] truncate">{alb.artist}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[#7E7F96] tabular-nums shrink-0">
                      {alb.year} | álbum
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(scope === 'Tudo' || scope === 'Gêneros') && matchingGenres.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-medium text-[#9A9BB2]">Gêneros</h2>
              <div className="flex flex-wrap gap-2">
                {matchingGenres.slice(0, 12).map((g) => (
                  <button
                    key={g.genre}
                    type="button"
                    onClick={() =>
                      onNavigate({ type: 'library', initialTab: 'Músicas', genreFilter: g.genre })
                    }
                    className="px-3.5 py-1.5 rounded-full bg-[#151520] border border-white/[0.06] text-xs text-white/85 hover:border-[#7C6CF6]/50"
                  >
                    {g.genre} <span className="text-[#7E7F96] ml-1">{g.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(scope === 'Tudo' || scope === 'Músicas') && (
            <section className="space-y-3">
              <h2 className="text-sm font-medium text-[#9A9BB2]">Músicas</h2>
              {matchingTracks.length === 0 ? (
                <div className="bg-[#13131C] rounded-2xl p-6 text-center">
                  <p className="text-sm text-white font-medium">Nenhum resultado encontrado</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {matchingTracks.map((track) => {
                    const isCurrent = track.id === currentTrackId;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => onPlayTrack(track)}
                        className="track-row-opt w-full flex items-center gap-3 text-left group"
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
                          <p
                            className={`text-sm font-semibold truncate ${
                              isCurrent ? 'text-[#7C6CF6]' : 'text-white group-hover:text-[#A59BFF]'
                            }`}
                          >
                            {track.title}
                          </p>
                          <p className="text-xs text-[#7E7F96] truncate">
                            {track.artist} · {track.album}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-[#7E7F96] tabular-nums shrink-0">
                          {formatDuration(track.durationSec)} | {track.formatLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
