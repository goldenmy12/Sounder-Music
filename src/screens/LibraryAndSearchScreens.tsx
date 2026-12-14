import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  ChevronRight,
  FileUp,
  Folder,
  FolderUp,
  Heart,
  ImagePlus,
  ListMusic,
  ListPlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import { parseM3uAndMatchTracks } from '../audio/m3uPlaylist';
import {
  GlyphChevronLeft,
  GlyphHiResPill,
  GlyphMoreDots,
  GlyphMoreVert,
  GlyphPlay,
  GlyphSearch,
  GlyphShuffle,
  GlyphSortLines,
} from '../components/AppleGlassIcons';
import {
  extractTrackArtists,
  getGenreGroupKey,
  normalizeGenreLabel,
  optimizeCoverBlobToDataUrl,
  splitGenreNames,
  trackHasGenreKey,
} from '../audio/metadataParser';
import { formatDuration, slugifyId } from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import { useListLongPress } from '../hooks/useLongPress';
import { useI18n } from '../i18n/translations';
import type {
  AppScreen,
  DerivedAlbum,
  DerivedArtist,
  Track,
  UserPlaylist,
} from '../types/music';
import { ArtistPortrait } from '../components/ArtistPortrait';
import { CoverArt } from '../components/CoverArt';
import { MarqueeText } from '../components/MarqueeText';
import { SwipeToQueueRow } from '../components/SwipeToQueueRow';
import { VirtualGrid, VirtualList } from '../components/VirtualWindow';
import { PlaylistCollage } from './PlaylistDetailScreen';

interface LibraryTrackRowProps {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (track: Track) => void;
  onPlay: (track: Track) => void;
  onOpenStats: (trackId: string) => void;
  onLongPress: (track: Track) => void;
  onQueueNext?: (track: Track) => void;
}

const LibraryTrackRow = memo(function LibraryTrackRow({
  track,
  isCurrent,
  isPlaying,
  selectionMode = false,
  isSelected = false,
  onToggleSelect,
  onPlay,
  onOpenStats,
  onLongPress,
  onQueueNext,
}: LibraryTrackRowProps) {
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => cancelLongPress, []);

  return (
    <SwipeToQueueRow onQueueNext={!selectionMode && onQueueNext ? () => onQueueNext(track) : undefined}>
      <div
        onPointerDown={(e) => {
          if (selectionMode) return;
          longPressTriggeredRef.current = false;
          cancelLongPress();
          longPressOriginRef.current = { x: e.clientX, y: e.clientY };
          longPressTimerRef.current = window.setTimeout(() => {
            longPressTimerRef.current = null;
            longPressTriggeredRef.current = true;
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(18);
            }
            onLongPress(track);
          }, 430);
        }}
        onPointerMove={(e) => {
          if (!longPressOriginRef.current) return;
          const dx = Math.abs(e.clientX - longPressOriginRef.current.x);
          const dy = Math.abs(e.clientY - longPressOriginRef.current.y);
          if (dx > 10 || dy > 10) {
            cancelLongPress();
          }
        }}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelLongPress();
          if (!selectionMode) onLongPress(track);
        }}
        onClick={() => {
          if (selectionMode) {
            onToggleSelect?.(track);
            return;
          }
          if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
          }
          onPlay(track);
        }}
        className={`track-row-opt flex items-center gap-3 py-1.5 cursor-pointer group select-none rounded-xl transition-colors ${
          selectionMode && isSelected ? 'bg-white/[0.12] px-2 -mx-2' : ''
        }`}
      >
        {selectionMode && (
          <span
            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
              isSelected
                ? 'bg-white border-white text-black'
                : 'border-white/25 bg-white/[0.04] text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
          </span>
        )}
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
              if (longPressTriggeredRef.current) {
                longPressTriggeredRef.current = false;
                return;
              }
              onOpenStats(track.id);
            }}
            className="block text-left max-w-full hover:underline"
          >
            <MarqueeText
              as="span"
              text={track.title}
              className={`text-[15px] font-semibold ${
                isCurrent ? 'text-white' : 'text-zinc-200 group-hover:text-white'
              }`}
            />
          </button>
          <MarqueeText
            as="p"
            text={`${track.artist} · ${track.album}`}
            className="text-[13px] text-[#8E8FA6] mt-0.5"
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(() => {
            const quality = analyzeTrackAudioQuality(track);
            return quality.isHiRes || quality.isLossless ? (
              <GlyphHiResPill label={quality.isHiRes ? 'Hi-Res' : 'Lossless'} />
            ) : null;
          })()}
          <span className="font-mono text-[11px] text-[#7E7F96] tabular-nums whitespace-nowrap">
            {formatDuration(track.durationSec)}
          </span>
          {!selectionMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onLongPress(track);
              }}
              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
              aria-label={`Opções de ${track.title}`}
            >
              <GlyphMoreVert className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </SwipeToQueueRow>
  );
});

interface LibraryScreenProps {
  tracks: Track[];
  albums: DerivedAlbum[];
  artists: DerivedArtist[];
  playlists: UserPlaylist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  initialTab?: 'Músicas' | 'Álbuns' | 'Artistas' | 'Pastas' | 'Playlist' | 'Gêneros';
  genreFilter?: string;
  navRequestId?: number;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onQueueTrackNext?: (track: Track) => void;
  onBatchQueueNext?: (tracks: Track[]) => void;
  onBatchAddToQueueEnd?: (tracks: Track[]) => void;
  onBatchToggleLike?: (trackIds: string[]) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onRefreshLibrary?: () => Promise<void> | void;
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
      applyMetadataToAlbum?: boolean;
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
  navRequestId = 0,
  onBack,
  onNavigate,
  onPlayTrack,
  onQueueTrackNext,
  onBatchQueueNext,
  onBatchAddToQueueEnd,
  onBatchToggleLike,
  onOpenTrackMenu,
  onRefreshLibrary,
  onTriggerImportFiles,
  onTriggerImportFolder,
  onUpdateTrackMeta,
  onDeleteTrack,
  onCreatePlaylist,
}: LibraryScreenProps) {
  const { tr } = useI18n();
  const [tab, setTab] = useState<'Músicas' | 'Álbuns' | 'Artistas' | 'Pastas' | 'Playlist' | 'Gêneros'>(
    initialTab
  );
  const [selectedFolderName, setSelectedFolderName] = useState<string | null>(null);
  const [activeGenre, setActiveGenre] = useState<string | null>(genreFilter ?? null);
  const [sortMode, setSortMode] = useState<'A-Z' | 'Plays'>('A-Z');
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedPersonalizedIds, setSavedPersonalizedIds] = useState<Record<string, boolean>>({});
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);

  // Sync deep-link tab & genre filter when LibraryScreen is kept mounted in keep-alive
  const lastNavRequestIdRef = useRef(navRequestId);
  useEffect(() => {
    if (navRequestId !== lastNavRequestIdRef.current) {
      lastNavRequestIdRef.current = navRequestId;
      if (initialTab) setTab(initialTab);
      setActiveGenre(genreFilter ?? null);
    }
  }, [navRequestId, initialTab, genreFilter]);

  // Create Playlist Modal
  const [createPlOpen, setCreatePlOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlTrackIds, setNewPlTrackIds] = useState<string[]>([]);
  const newPlTrackIdSet = useMemo(() => new Set(newPlTrackIds), [newPlTrackIds]);

  // .m3u Playlist Import
  const m3uInputRef = useRef<HTMLInputElement | null>(null);
  const [m3uNotice, setM3uNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  const handleImportM3uFile = async (file: File) => {
    try {
      const text = await file.text();
      const result = parseM3uAndMatchTracks(text, file.name, tracks);
      if (result.totalEntries === 0) {
        setM3uNotice({
          kind: 'error',
          text: 'Arquivo .m3u vazio ou sem faixas reconhecidas.',
        });
        window.setTimeout(() => setM3uNotice(null), 4500);
        return;
      }
      if (result.matchedCount === 0) {
        setM3uNotice({
          kind: 'error',
          text: `Nenhuma das ${result.totalEntries} faixas do arquivo "${file.name}" foi encontrada na sua biblioteca atual.`,
        });
        window.setTimeout(() => setM3uNotice(null), 5000);
        return;
      }
      onCreatePlaylist(result.playlistName, result.matchedTrackIds);
      setM3uNotice({
        kind: 'success',
        text: `Playlist "${result.playlistName}" importada: ${result.matchedCount}/${result.totalEntries} faixas associadas.`,
      });
      window.setTimeout(() => setM3uNotice(null), 5000);
    } catch {
      setM3uNotice({
        kind: 'error',
        text: 'Não foi possível ler o arquivo .m3u selecionado.',
      });
      window.setTimeout(() => setM3uNotice(null), 4500);
    }
  };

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

  const openEditor = useCallback((t: Track) => {
    setEditingTrack(t);
    setEditTitle(t.title);
    setEditArtist(t.artist);
    setEditAlbum(t.album);
    setEditGenre(t.genre);
    setEditYear(t.releaseYear >= 1900 ? String(t.releaseYear) : '');
    setEditCoverUrl(t.coverUrl);
    setApplyCoverToAlbum(true);
  }, []);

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
      releaseYear: Number.isFinite(yr) && yr >= 1900 && yr <= 2035 ? yr : editingTrack.releaseYear,
      coverUrl: editCoverUrl !== editingTrack.coverUrl ? editCoverUrl : undefined,
      applyCoverToAlbum: editCoverUrl !== editingTrack.coverUrl && applyCoverToAlbum,
      applyMetadataToAlbum: applyCoverToAlbum,
    });
    setEditingTrack(null);
  };

  const sortedTracks = useMemo(() => {
    if (tab !== 'Músicas') return [];
    const activeGenreKey = activeGenre ? getGenreGroupKey(activeGenre) : null;
    const filtered = activeGenreKey
      ? tracks.filter((t) => trackHasGenreKey(t.genre, activeGenreKey))
      : tracks;
    const copy = [...filtered];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.plays - a.plays);
    }
    return copy;
  }, [tab, tracks, activeGenre, sortMode]);

  const sortedTracksRef = useRef(sortedTracks);
  sortedTracksRef.current = sortedTracks;

  const handlePlayLibraryTrack = useCallback(
    (track: Track) => {
      onPlayTrack(track, sortedTracksRef.current);
    },
    [onPlayTrack]
  );

  const handleOpenTrackStats = useCallback(
    (trackId: string) => {
      onNavigate({ type: 'track-stats', trackId });
    },
    [onNavigate]
  );

  const sortedAlbums = useMemo(() => {
    if (tab !== 'Álbuns') return [];
    const activeGenreKey = activeGenre ? getGenreGroupKey(activeGenre) : null;
    const genreAlbumIds = activeGenreKey
      ? new Set(
          tracks
            .filter((t) => trackHasGenreKey(t.genre, activeGenreKey))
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
  }, [tab, albums, tracks, activeGenre, sortMode]);

  const topArtists = useMemo(() => {
    if (tab !== 'Artistas') return [];
    return [...artists].sort(
      (a, b) => b.totalPlays - a.totalPlays || b.trackIds.length - a.trackIds.length
    );
  }, [tab, artists]);

  const sortedArtists = useMemo(() => {
    if (tab !== 'Artistas') return [];
    const activeGenreKey = activeGenre ? getGenreGroupKey(activeGenre) : null;
    const filtered = activeGenreKey
      ? artists.filter((a) => trackHasGenreKey(a.primaryGenre, activeGenreKey))
      : artists;
    const copy = [...filtered];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.totalPlays - a.totalPlays || a.name.localeCompare(b.name, 'pt-BR'));
    }
    return copy;
  }, [tab, artists, activeGenre, sortMode]);

  const sortedPlaylists = useMemo(() => {
    if (tab !== 'Playlist') return [];
    const copy = [...playlists];
    if (sortMode === 'A-Z') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    } else {
      copy.sort((a, b) => b.trackIds.length - a.trackIds.length);
    }
    return copy;
  }, [tab, playlists, sortMode]);

  // Dynamic personalized playlists computed lazily only when Playlist sub-tab is active
  const personalizedPlaylists = useMemo(() => {
    if (tab !== 'Playlist' || tracks.length === 0) return [];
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
  }, [tab, tracks]);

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
    if (tab !== 'Gêneros') return [];
    const map = new Map<string, { label: string; tracks: Track[] }>();
    tracks.forEach((t) => {
      const parts = splitGenreNames(t.genre || '');
      const list = parts.length > 0 ? parts : [normalizeGenreLabel(t.genre || '') || 'Alternativo'];
      list.forEach((label) => {
        const key = getGenreGroupKey(label) || 'alternativo';
        const existing = map.get(key);
        if (existing) {
          if (!existing.tracks.some((x) => x.id === t.id)) {
            existing.tracks.push(t);
          }
        } else {
          map.set(key, {
            label,
            tracks: [t],
          });
        }
      });
    });
    const list = Array.from(map.values()).map(({ label: genre, tracks: genreTracks }) => {
      const sorted = [...genreTracks].sort((a, b) => b.plays - a.plays);
      const rep = sorted.find((t) => Boolean(t.coverUrl)) ?? sorted[0];
      const totalPlays = genreTracks.reduce((s, t) => s + t.plays, 0);
      return {
        genre,
        tracks: sorted,
        count: genreTracks.length,
        totalPlays,
        coverUrl: rep?.coverUrl ?? '',
        accentColor: rep?.accentColor ?? '#A1A1AA',
      };
    });
    if (sortMode === 'A-Z') {
      list.sort((a, b) => a.genre.localeCompare(b.genre, 'pt-BR'));
    } else {
      list.sort((a, b) => b.count - a.count || b.totalPlays - a.totalPlays);
    }
    return list;
  }, [tab, tracks, sortMode]);

  const folderGroups = useMemo(() => {
    if (tab !== 'Pastas') return [];
    const map = new Map<string, Track[]>();
    tracks.forEach((t) => {
      const folder = (t.folderName || 'Biblioteca Local').trim() || 'Biblioteca Local';
      const bucket = map.get(folder) ?? [];
      bucket.push(t);
      map.set(folder, bucket);
    });
    const list = Array.from(map.entries()).map(([folder, folderTracks]) => {
      const sorted = [...folderTracks].sort((a, b) => {
        const albumCmp = a.album.localeCompare(b.album, 'pt-BR');
        if (albumCmp !== 0) return albumCmp;
        const nA = a.trackNumber ?? 9999;
        const nB = b.trackNumber ?? 9999;
        if (nA !== nB) return nA - nB;
        return a.title.localeCompare(b.title, 'pt-BR');
      });
      const rep = sorted.find((t) => Boolean(t.coverUrl)) ?? sorted[0];
      const totalSec = sorted.reduce((acc, t) => acc + t.durationSec, 0);
      const totalPlays = sorted.reduce((acc, t) => acc + t.plays, 0);
      return {
        folder,
        tracks: sorted,
        count: sorted.length,
        totalSec,
        totalPlays,
        coverUrl: rep?.coverUrl ?? '',
        accentColor: rep?.accentColor ?? '#A1A1AA',
      };
    });
    if (sortMode === 'A-Z') {
      list.sort((a, b) => a.folder.localeCompare(b.folder, 'pt-BR'));
    } else {
      list.sort((a, b) => b.count - a.count || b.totalPlays - a.totalPlays);
    }
    return list;
  }, [tab, tracks, sortMode]);

  const activeFolderGroup = useMemo(
    () =>
      selectedFolderName
        ? folderGroups.find((f) => f.folder === selectedFolderName) ?? null
        : null,
    [folderGroups, selectedFolderName]
  );

  const tabs: Array<'Músicas' | 'Álbuns' | 'Artistas' | 'Pastas' | 'Playlist' | 'Gêneros'> = [
    'Músicas',
    'Álbuns',
    'Artistas',
    'Pastas',
    'Playlist',
    'Gêneros',
  ];

  const trackById = useMemo(
    () => (tab === 'Playlist' ? new Map(tracks.map((t) => [t.id, t])) : new Map<string, Track>()),
    [tab, tracks]
  );

  useBackHandler(menuOpen, () => setMenuOpen(false));
  useBackHandler(createPlOpen, () => setCreatePlOpen(false));
  useBackHandler(editingTrack !== null, () => setEditingTrack(null));
  useBackHandler(
    tab === 'Pastas' && selectedFolderName !== null,
    () => setSelectedFolderName(null)
  );

  const handleOpenTrackOptions = useCallback(
    (track: Track) => {
      if (onOpenTrackMenu) {
        onOpenTrackMenu(track);
      } else {
        openEditor(track);
      }
    },
    [onOpenTrackMenu, openEditor]
  );

  // Pull-to-refresh at top of Library scroll container (100% GPU translate3d indicator)
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshDoneLabel, setRefreshDoneLabel] = useState<string | null>(null);

  const triggerLibraryRefresh = useCallback(async () => {
    if (isRefreshing || !onRefreshLibrary) return;
    setIsRefreshing(true);
    setRefreshDoneLabel(null);
    try {
      await onRefreshLibrary();
      setRefreshDoneLabel(tr('Biblioteca atualizada', 'Library refreshed'));
      window.setTimeout(() => setRefreshDoneLabel(null), 1800);
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, onRefreshLibrary, tr]);

  const handleTouchStartPtr = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isRefreshing || !onRefreshLibrary) return;
    const scroller = rootRef.current?.parentElement;
    if (scroller && scroller.scrollTop > 2) return;
    pullStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchMovePtr = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || isRefreshing) return;
    const scroller = rootRef.current?.parentElement;
    if (scroller && scroller.scrollTop > 2) {
      pullStartYRef.current = null;
      if (pullDistance !== 0) setPullDistance(0);
      return;
    }
    const currentY = e.touches[0]?.clientY ?? pullStartYRef.current;
    const dy = currentY - pullStartYRef.current;
    if (dy > 8) {
      const damped = Math.min(84, (dy - 8) * 0.48);
      setPullDistance(damped);
    } else if (pullDistance !== 0) {
      setPullDistance(0);
    }
  };

  const handleTouchEndPtr = () => {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    if (pullDistance >= 54) {
      setPullDistance(0);
      void triggerLibraryRefresh();
    } else {
      setPullDistance(0);
    }
  };

  return (
    <div
      ref={rootRef}
      onTouchStart={handleTouchStartPtr}
      onTouchMove={handleTouchMovePtr}
      onTouchEnd={handleTouchEndPtr}
      onTouchCancel={handleTouchEndPtr}
      className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-5 relative"
    >
      {/* Pull-to-refresh Indicator */}
      {(pullDistance > 4 || isRefreshing || refreshDoneLabel) && (
        <div
          className="flex items-center justify-center gap-2 text-xs text-zinc-300 overflow-hidden will-change-transform transition-transform duration-150"
          style={{
            transform: `translate3d(0, ${isRefreshing || refreshDoneLabel ? 0 : Math.min(12, pullDistance * 0.18)}px, 0)`,
          }}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            style={
              !isRefreshing
                ? { transform: `rotate(${Math.round(pullDistance * 3.2)}deg)` }
                : undefined
            }
          />
          <span className="font-medium">
            {isRefreshing
              ? 'Re-escaneando biblioteca...'
              : refreshDoneLabel
                ? refreshDoneLabel
                : pullDistance >= 54
                  ? 'Solte para atualizar'
                  : 'Puxe para atualizar'}
          </span>
        </div>
      )}

      {/* Top Bar */}
      <header className="flex items-center justify-between relative">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
            aria-label="Voltar"
          >
            <GlyphChevronLeft className="w-[18px] h-[18px]" />
          </button>
          <h1 className="text-xl font-semibold text-white">
            {tab === 'Playlist'
              ? tr('Playlist', 'Playlists')
              : tab === 'Gêneros'
                ? tr('Gêneros', 'Genres')
                : tr('Biblioteca', 'Library')}
          </h1>
        </div>

        <div className="flex items-center gap-2 relative">
          {tab === 'Playlist' && (
            <button
              type="button"
              onClick={() => setCreatePlOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full mono-cta text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tr('Nova', 'New')}</span>
            </button>
          )}

          <div className="liquid-glass-surface rounded-full flex items-center h-9 px-1">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'search' })}
              className="w-8 h-8 rounded-full flex items-center justify-center cover-accent-icon hover:bg-white/[0.08] transition-colors"
              aria-label={tr('Pesquisar na biblioteca', 'Search library')}
            >
              <span className="scale-[0.82] inline-flex">
                <GlyphSearch active={false} />
              </span>
            </button>
            <span className="w-px h-4 bg-white/[0.12]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setSortMode((s) => (s === 'A-Z' ? 'Plays' : 'A-Z'))}
              className="w-8 h-8 rounded-full flex items-center justify-center cover-accent-icon hover:bg-white/[0.08] transition-colors"
              aria-label={tr('Alternar ordenação', 'Toggle sort order')}
            >
              <GlyphSortLines className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-white/[0.12]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="w-8 h-8 rounded-full flex items-center justify-center cover-accent-icon hover:bg-white/[0.08] transition-colors"
              aria-label="Mais opções da biblioteca"
            >
              <GlyphMoreDots className="w-[18px] h-[18px]" />
            </button>
          </div>

          {menuOpen && (
            <div
              className="fixed inset-0 z-20"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
          )}

          {menuOpen && (
            <div className="liquid-glass-modal absolute right-0 top-11 w-52 rounded-xl py-1.5 z-30">
              {onRefreshLibrary && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void triggerLibraryRefresh();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
                >
                  <RefreshCw className="w-3.5 h-3.5 cover-accent-icon" />
                  <span>Atualizar / re-escanear</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setCreatePlOpen(true);
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
              >
                <Plus className="w-3.5 h-3.5 cover-accent-icon" />
                <span>Criar playlist</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onTriggerImportFiles();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
              >
                <Upload className="w-3.5 h-3.5 cover-accent-icon" />
                <span>Importar músicas (MP3/WAV)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onTriggerImportFolder();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.08] flex items-center gap-2.5"
              >
                <FolderUp className="w-3.5 h-3.5 cover-accent-icon" />
                <span>Importar pasta de músicas</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {tabs.map((item) => {
          const tabLabelMap: Record<typeof item, string> = {
            Músicas: tr('Músicas', 'Songs'),
            Álbuns: tr('Álbuns', 'Albums'),
            Artistas: tr('Artistas', 'Artists'),
            Pastas: tr('Pastas', 'Folders'),
            Playlist: tr('Playlist', 'Playlists'),
            Gêneros: tr('Gêneros', 'Genres'),
          };
          return (
            <button
              key={item}
              type="button"
              onClick={() => {
                setTab(item);
                if (item !== 'Pastas') setSelectedFolderName(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item
                  ? 'mono-cta font-semibold'
                  : 'liquid-glass-surface text-zinc-400 hover:text-white'
              }`}
            >
              {tabLabelMap[item]}
            </button>
          );
        })}
      </div>

      {/* Active Genre Filter Banner */}
      {activeGenre && (
        <div className="liquid-glass-surface flex items-center justify-between rounded-xl px-3.5 py-2">
          <span className="text-xs text-zinc-300">
            Filtrando por gênero: <strong className="text-white">{activeGenre}</strong>
          </span>
          <button
            type="button"
            onClick={() => setActiveGenre(null)}
            className="text-xs text-white underline-offset-2 hover:underline"
          >
            Limpar
          </button>
        </div>
      )}

      {/* Sub-header Count & Sort */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-400">
          {tab === 'Músicas' &&
            `${sortedTracks.length} ${sortedTracks.length === 1 ? 'música' : 'músicas'}`}
          {tab === 'Álbuns' &&
            `${sortedAlbums.length} ${sortedAlbums.length === 1 ? 'álbum' : 'álbuns'}`}
          {tab === 'Artistas' &&
            `${tracks.length} ${tracks.length === 1 ? 'música' : 'músicas'} · ${sortedArtists.length} ${
              sortedArtists.length === 1 ? 'artista' : 'artistas'
            }`}
          {tab === 'Pastas' &&
            (activeFolderGroup
              ? `${activeFolderGroup.count} ${activeFolderGroup.count === 1 ? 'música' : 'músicas'} nesta pasta`
              : `${folderGroups.length} ${folderGroups.length === 1 ? 'pasta' : 'pastas'}`)}
          {tab === 'Playlist' &&
            `${playlists.length} ${playlists.length === 1 ? 'Playlist' : 'Playlists'}`}
          {tab === 'Gêneros' &&
            `${genreCards.length} ${genreCards.length === 1 ? 'gênero' : 'gêneros'}`}
        </span>

        {tracks.length > 0 && !(tab === 'Pastas' && activeFolderGroup) && (
          <div className="flex items-center gap-2 shrink-0">
            {tab === 'Músicas' && (
              <button
                type="button"
                onClick={() => {
                  setSelectionMode((prev) => {
                    const next = !prev;
                    if (!next) {
                      setSelectedTrackIds([]);
                      setConfirmBatchDelete(false);
                    }
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                  selectionMode
                    ? 'mono-cta border-transparent font-semibold'
                    : 'bg-[#141418] border-white/[0.08] text-zinc-300 hover:text-white'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{selectionMode ? tr('Concluir', 'Done') : tr('Selecionar', 'Select')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSortMode((s) => (s === 'A-Z' ? 'Plays' : 'A-Z'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#141418] border border-white/[0.08] text-xs text-zinc-300 hover:text-white transition-colors"
            >
              <GlyphSortLines className="w-3.5 h-3.5" />
              <span>
                {sortMode === 'A-Z'
                  ? 'A-Z'
                  : tab === 'Playlist' || tab === 'Gêneros' || tab === 'Pastas'
                    ? 'Mais faixas'
                    : 'Mais ouvidos'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Empty Library State */}
      {tracks.length === 0 ? (
        <div className="liquid-glass-surface rounded-3xl p-7 text-center space-y-4">
          <p className="text-base font-semibold text-white">Sua biblioteca está vazia</p>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Importe suas próprias músicas em MP3, FLAC, WAV ou M4A para ouvir e acompanhar estatísticas reais.
          </p>
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={onTriggerImportFiles}
              className="w-full py-3 rounded-full mono-cta text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>Selecionar músicas</span>
            </button>
            <button
              type="button"
              onClick={onTriggerImportFolder}
              className="w-full py-2.5 rounded-full bg-[#18181D] border border-white/[0.08] text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-2"
            >
              <FolderUp className="w-4 h-4 text-white" />
              <span>Importar pasta inteira</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          {tab === 'Músicas' && (
            <div className="space-y-3">
              {!selectionMode && sortedTracks.length > 0 && (
                <div className="grid grid-cols-2 gap-3 pt-0.5 pb-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(sortedTracks[0], sortedTracks)}
                    className="mono-cta h-11 rounded-full text-[15px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                  >
                    <GlyphPlay className="w-4 h-4" />
                    <span>{tr('Tocar', 'Play')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...sortedTracks];
                      for (let i = shuffled.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                      }
                      onPlayTrack(shuffled[0], shuffled);
                    }}
                    className="liquid-glass-surface h-11 rounded-full text-[15px] font-semibold text-white inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                  >
                    <GlyphShuffle className="w-4 h-4 cover-accent-icon" />
                    <span>{tr('Aleatório', 'Shuffle')}</span>
                  </button>
                </div>
              )}

              {selectionMode && (
                <div className="liquid-glass-surface rounded-2xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {selectedTrackIds.length}{' '}
                      {selectedTrackIds.length === 1
                        ? tr('selecionada', 'selected')
                        : tr('selecionadas', 'selected')}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedTrackIds(
                            selectedTrackIds.length === sortedTracks.length
                              ? []
                              : sortedTracks.map((t) => t.id)
                          )
                        }
                        className="text-[11px] font-medium text-zinc-300 hover:text-white"
                      >
                        {selectedTrackIds.length === sortedTracks.length
                          ? tr('Limpar', 'Clear')
                          : tr('Todas', 'Select all')}
                      </button>
                    </div>
                  </div>
                  {selectedTrackIds.length > 0 && (() => {
                    const selectedSet = new Set(selectedTrackIds);
                    const selectedTracks = sortedTracks.filter((t) => selectedSet.has(t.id));
                    return (
                      <div className="flex flex-wrap gap-1.5">
                        {onBatchQueueNext && (
                          <button
                            type="button"
                            onClick={() => {
                              onBatchQueueNext(selectedTracks);
                              setSelectionMode(false);
                              setSelectedTrackIds([]);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl mono-cta text-[11px] font-semibold"
                          >
                            <ListMusic className="w-3.5 h-3.5" />
                            <span>{tr('Tocar a seguir', 'Play next')}</span>
                          </button>
                        )}
                        {onBatchAddToQueueEnd && (
                          <button
                            type="button"
                            onClick={() => {
                              onBatchAddToQueueEnd(selectedTracks);
                              setSelectionMode(false);
                              setSelectedTrackIds([]);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.08] text-white text-[11px] font-medium"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                            <span>{tr('Fila', 'Queue')}</span>
                          </button>
                        )}
                        {onBatchToggleLike && (
                          <button
                            type="button"
                            onClick={() => {
                              onBatchToggleLike(selectedTrackIds);
                              setSelectionMode(false);
                              setSelectedTrackIds([]);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.08] text-white text-[11px] font-medium"
                          >
                            <Heart className="w-3.5 h-3.5" />
                            <span>{tr('Amar', 'Like')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const name = `Seleção (${selectedTracks.length})`;
                            onCreatePlaylist(name, selectedTrackIds);
                            setSelectionMode(false);
                            setSelectedTrackIds([]);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.08] text-white text-[11px] font-medium"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Playlist</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!confirmBatchDelete) {
                              setConfirmBatchDelete(true);
                              return;
                            }
                            selectedTrackIds.forEach((id) => onDeleteTrack(id));
                            setConfirmBatchDelete(false);
                            setSelectionMode(false);
                            setSelectedTrackIds([]);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium ${
                            confirmBatchDelete
                              ? 'bg-white text-black font-semibold'
                              : 'bg-white/[0.1] text-zinc-200 hover:bg-white/[0.18]'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {confirmBatchDelete
                              ? tr('Confirmar?', 'Confirm?')
                              : tr('Excluir', 'Delete')}
                          </span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}
              <VirtualList
                items={sortedTracks}
                itemHeight={64}
                gap={8}
                overscan={6}
                getItemKey={(track) => track.id}
                renderItem={(track) => (
                  <LibraryTrackRow
                    track={track}
                    isCurrent={track.id === currentTrackId}
                    isPlaying={isPlaying}
                    selectionMode={selectionMode}
                    isSelected={selectedTrackIds.includes(track.id)}
                    onToggleSelect={(t) =>
                      setSelectedTrackIds((prev) =>
                        prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                      )
                    }
                    onPlay={handlePlayLibraryTrack}
                    onOpenStats={handleOpenTrackStats}
                    onLongPress={handleOpenTrackOptions}
                    onQueueNext={onQueueTrackNext}
                  />
                )}
              />
            </div>
          )}

          {tab === 'Álbuns' && (
            <VirtualGrid
              items={sortedAlbums}
              columns={2}
              gapPx={16}
              rowGapPx={16}
              overscanRows={3}
              computeRowHeight={(w) => Math.round((w - 16) / 2) + 48}
              getItemKey={(album) => album.id}
              renderItem={(album) => {
                const isAlbumPlaying =
                  isPlaying && Boolean(currentTrackId) && album.trackIds.includes(currentTrackId!);
                return (
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'album-detail', albumId: album.id })}
                    className="grid-card-opt w-full text-left group min-w-0"
                  >
                    <CoverArt
                      src={album.coverUrl}
                      alt={album.title}
                      sizeClass="w-full aspect-square"
                      roundedClass="rounded-2xl"
                      isPlaying={isAlbumPlaying}
                      showEqualizer={isAlbumPlaying}
                    />
                    <MarqueeText
                      as="p"
                      text={album.title}
                      className={`text-sm font-semibold mt-2 ${
                        isAlbumPlaying
                          ? 'text-white'
                          : 'text-zinc-200 group-hover:text-white'
                      }`}
                    />
                    <MarqueeText
                      as="p"
                      text={`${album.artist}${album.year >= 1900 ? ` · ${album.year}` : ''}`}
                      className="text-xs text-zinc-400"
                    />
                  </button>
                );
              }}
            />
          )}

          {/* ARTISTAS TAB */}
          {tab === 'Artistas' && (
            <div className="space-y-7">
              {/* PRINCIPAIS ARTISTAS horizontal circular carousel */}
              {topArtists.length > 0 && (
                <section className="space-y-3.5">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-zinc-400">
                    {tr('PRINCIPAIS ARTISTAS', 'TOP ARTISTS')}
                  </h2>

                  <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pt-1.5 pb-1.5 -mx-4 px-4">
                    {topArtists.slice(0, 6).map((artist, idx) => {
                      const isArtistPlaying =
                        isPlaying &&
                        Boolean(currentTrackId) &&
                        artist.trackIds.includes(currentTrackId!);
                      return (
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
                            className="group-hover:border-white/40 transition-colors"
                            isPlaying={isArtistPlaying}
                          />
                          <div className="mt-2.5 flex items-baseline justify-center gap-1.5 w-full px-1 min-w-0">
                            <span className="font-mono text-sm font-semibold text-zinc-300 shrink-0">
                              #{idx + 1}
                            </span>
                            <MarqueeText
                              as="span"
                              text={artist.name}
                              className={`text-sm font-medium min-w-0 ${
                                isArtistPlaying
                                  ? 'text-white font-semibold'
                                  : 'text-zinc-200 group-hover:text-white'
                              }`}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* TODOS OS ARTISTAS 2-column circular grid with shuffle button */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-zinc-400">
                    {tr('TODOS OS ARTISTAS', 'ALL ARTISTS')}
                  </h2>
                  <button
                    type="button"
                    onClick={handleShuffleAllArtists}
                    className="w-8 h-8 rounded-full bg-[#141418] border border-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white active:scale-95 transition-colors"
                    aria-label={tr('Reproduzir artistas aleatoriamente', 'Shuffle artists')}
                  >
                    <GlyphShuffle className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-x-5 gap-y-6">
                  {sortedArtists.map((artist) => {
                    const isArtistPlaying =
                      isPlaying &&
                      Boolean(currentTrackId) &&
                      artist.trackIds.includes(currentTrackId!);
                    return (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => onNavigate({ type: 'artist-detail', artistId: artist.id })}
                        className="grid-card-opt flex flex-col items-center group min-w-0"
                      >
                        <ArtistPortrait
                          artistName={artist.name}
                          sizeClass="w-full aspect-square"
                          roundedClass="rounded-full"
                          className="group-hover:border-white/40 transition-colors"
                          isPlaying={isArtistPlaying}
                        />
                        <MarqueeText
                          as="p"
                          text={artist.name}
                          className={`mt-2.5 text-[15px] font-semibold w-full text-center transition-colors ${
                            isArtistPlaying
                              ? 'text-white'
                              : 'text-zinc-200 group-hover:text-white'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* PLAYLIST TAB */}
          {tab === 'Playlist' && (
            <div className="space-y-7">
              {/* PLAYLISTS PERSONALIZADAS */}
              {personalizedPlaylists.length > 0 && (
                <section className="space-y-3.5">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-zinc-400">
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
                                  ? 'bg-white text-black'
                                  : 'bg-[#0C0C10]/85 hover:bg-[#0C0C10] text-white'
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
                            className="absolute bottom-3.5 right-3.5 w-9 h-9 rounded-full bg-white/24 hover:bg-white/32 flex items-center justify-center text-white active:scale-95 transition-colors"
                            aria-label={`Tocar ${pers.title}`}
                          >
                            <GlyphPlay className="w-4 h-4 ml-0.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* SUAS PLAYLISTS */}
              <section className="space-y-3.5">
                <input
                  ref={m3uInputRef}
                  type="file"
                  accept=".m3u,.m3u8,audio/x-mpegurl,audio/mpegurl,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportM3uFile(f);
                    e.currentTarget.value = '';
                  }}
                />

                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                    SUAS PLAYLISTS
                  </h2>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => m3uInputRef.current?.click()}
                      className="text-xs text-zinc-300 hover:text-white font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      <span>Importar .m3u</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatePlOpen(true)}
                      className="text-xs text-white hover:text-zinc-300 font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Criar</span>
                    </button>
                  </div>
                </div>

                {m3uNotice && (
                  <div className="liquid-glass-surface px-3.5 py-2.5 rounded-2xl text-xs text-zinc-200 flex items-center justify-between gap-2">
                    <span>{m3uNotice.text}</span>
                    <button
                      type="button"
                      onClick={() => setM3uNotice(null)}
                      className="opacity-75 hover:opacity-100 shrink-0"
                      aria-label="Fechar aviso"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {sortedPlaylists.length === 0 ? (
                  <div className="liquid-glass-surface rounded-2xl p-6 text-center space-y-3">
                    <p className="text-sm font-medium text-white">Nenhuma playlist criada ainda</p>
                    <p className="text-xs text-[#8E8FA6] leading-relaxed">
                      Salve uma playlist personalizada acima, crie uma nova ou importe um arquivo .m3u.
                    </p>
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setCreatePlOpen(true)}
                        className="px-4 py-2 rounded-full mono-cta text-xs font-semibold"
                      >
                        Criar playlist
                      </button>
                      <button
                        type="button"
                        onClick={() => m3uInputRef.current?.click()}
                        className="px-4 py-2 rounded-full bg-white/[0.08] border border-white/20 text-zinc-200 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <FileUp className="w-3.5 h-3.5" />
                        <span>Importar .m3u</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <VirtualGrid
                    items={sortedPlaylists}
                    columns={2}
                    gapPx={14}
                    rowGapPx={14}
                    overscanRows={3}
                    computeRowHeight={(w) => Math.round((w - 14) / 2) + 94}
                    getItemKey={(pl) => pl.id}
                    renderItem={(pl) => {
                      const plTracks = pl.trackIds
                        .map((id) => trackById.get(id))
                        .filter((t): t is Track => Boolean(t));
                      return (
                        <div
                          onClick={() =>
                            onNavigate({ type: 'playlist-detail', playlistId: pl.id })
                          }
                          className="grid-card-opt rounded-[20px] liquid-glass-surface overflow-hidden cursor-pointer group hover:border-white/25 transition-colors"
                        >
                          <div className="relative">
                            <PlaylistCollage
                              tracks={plTracks}
                              className="w-full aspect-square"
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (plTracks[0]) onPlayTrack(plTracks[0]);
                              }}
                              className="absolute -bottom-4 right-3 w-10 h-10 rounded-full mono-cta flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.45)] active:scale-95 transition-colors z-10"
                              aria-label={`Tocar ${pl.name}`}
                            >
                              <GlyphPlay className="w-4 h-4 ml-0.5" />
                            </button>
                          </div>

                          <div className="px-3.5 pt-4 pb-3.5 min-w-0">
                            <MarqueeText
                              as="p"
                              text={pl.name}
                              className="text-[16px] font-semibold text-white group-hover:text-zinc-300 transition-colors"
                            />
                            <p className="font-mono text-[11px] text-[#7E7F96] mt-1">
                              {pl.createdAtLabel}
                            </p>
                            <p className="font-mono text-[11px] text-[#7E7F96] mt-0.5">
                              {plTracks.length} {plTracks.length === 1 ? 'Faixa' : 'Faixas'}
                            </p>
                          </div>
                        </div>
                      );
                    }}
                  />
                )}
              </section>
            </div>
          )}

          {/* GÊNEROS TAB */}
          {tab === 'Gêneros' && (
            <div className="space-y-3.5">
              {genreCards.map((item) => (
                <div
                  key={item.genre}
                  onClick={() => {
                    setActiveGenre(item.genre);
                    setTab('Músicas');
                  }}
                  className="genre-card-opt liquid-glass-surface hover:border-white/25 rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-4 cursor-pointer group transition-colors"
                >
                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <MarqueeText
                        as="p"
                        text={item.genre}
                        className="text-[21px] font-medium text-white group-hover:text-zinc-300 leading-tight transition-colors"
                      />
                      <p className="text-xs text-[#8E8FA6] mt-0.5">
                        {item.count} {item.count === 1 ? tr('Música', 'Song') : tr('Músicas', 'Songs')}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (item.tracks[0]) onPlayTrack(item.tracks[0], item.tracks);
                      }}
                      className="self-start inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/[0.12] hover:bg-white hover:text-black text-white text-xs font-medium transition-colors active:scale-95"
                    >
                      <GlyphPlay className="w-3.5 h-3.5" />
                      <span>{tr('Tocar', 'Play')}</span>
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

          {/* PASTAS TAB — Directory browsing & folder playback */}
          {tab === 'Pastas' && (
            <div className="space-y-3">
              {!activeFolderGroup ? (
                <VirtualList
                  items={folderGroups}
                  itemHeight={78}
                  gap={12}
                  overscan={5}
                  getItemKey={(group) => group.folder}
                  renderItem={(group) => {
                    const totalMins = Math.max(1, Math.round(group.totalSec / 60));
                    return (
                      <div
                        onClick={() => setSelectedFolderName(group.folder)}
                        className="h-full liquid-glass-surface hover:border-white/25 rounded-2xl p-3 flex items-center gap-3.5 cursor-pointer group transition-colors"
                      >
                        <div className="relative shrink-0">
                          {group.coverUrl ? (
                            <CoverArt
                              src={group.coverUrl}
                              alt={group.folder}
                              accentColor={group.accentColor}
                              sizeClass="w-13 h-13"
                              roundedClass="rounded-xl"
                            />
                          ) : (
                            <div className="w-13 h-13 rounded-xl bg-white/[0.1] border border-white/20 flex items-center justify-center text-white">
                              <Folder className="w-6 h-6" />
                            </div>
                          )}
                          <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#141418] border border-white/15 flex items-center justify-center text-white">
                            <Folder className="w-2.5 h-2.5" />
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <MarqueeText
                            as="p"
                            text={group.folder}
                            className="text-[15px] font-semibold text-white group-hover:text-zinc-300 transition-colors"
                          />
                          <p className="text-xs text-[#8E8FA6] mt-0.5 truncate">
                            {group.count} {group.count === 1 ? tr('música', 'song') : tr('músicas', 'songs')} · {totalMins} min
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (group.tracks[0]) onPlayTrack(group.tracks[0], group.tracks);
                            }}
                            className="w-9 h-9 rounded-full bg-white/[0.12] hover:bg-white hover:text-black text-white flex items-center justify-center transition-colors active:scale-90"
                            aria-label={tr(`Tocar pasta ${group.folder}`, `Play folder ${group.folder}`)}
                          >
                            <GlyphPlay className="w-4 h-4 ml-0.5" />
                          </button>
                          <ChevronRight className="w-4 h-4 text-[#6F7085]" />
                        </div>
                      </div>
                    );
                  }}
                />
              ) : (
                <div className="space-y-4">
                  {/* Folder Header Card */}
                  <div className="liquid-glass-surface rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedFolderName(null)}
                        className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                        aria-label={tr('Voltar para pastas', 'Back to folders')}
                      >
                        <GlyphChevronLeft className="w-[18px] h-[18px]" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-zinc-300 font-semibold">
                          <Folder className="w-3 h-3 cover-accent-icon shrink-0" />
                          <span>{tr('Pasta', 'Folder')}</span>
                        </div>
                        <h3 className="text-base font-semibold text-white truncate">
                          {activeFolderGroup.folder}
                        </h3>
                        <p className="text-xs text-[#8E8FA6]">
                          {activeFolderGroup.count}{' '}
                          {activeFolderGroup.count === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')} ·{' '}
                          {Math.max(1, Math.round(activeFolderGroup.totalSec / 60))} min
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (activeFolderGroup.tracks[0]) {
                            onPlayTrack(activeFolderGroup.tracks[0], activeFolderGroup.tracks);
                          }
                        }}
                        className="py-2.5 px-3 rounded-full mono-cta text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <GlyphPlay className="w-3.5 h-3.5" />
                        <span>{tr('Tocar tudo', 'Play all')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const shuffled = [...activeFolderGroup.tracks].sort(
                            () => Math.random() - 0.5
                          );
                          if (shuffled[0]) onPlayTrack(shuffled[0], shuffled);
                        }}
                        className="liquid-glass-surface py-2.5 px-3 rounded-full text-white/90 text-xs font-medium flex items-center justify-center gap-1.5"
                      >
                        <GlyphShuffle className="w-3.5 h-3.5 cover-accent-icon" />
                        <span>{tr('Aleatório', 'Shuffle')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Tracks inside selected folder */}
                  <VirtualList
                    items={activeFolderGroup.tracks}
                    itemHeight={64}
                    gap={8}
                    overscan={6}
                    getItemKey={(track) => track.id}
                    renderItem={(track) => (
                      <LibraryTrackRow
                        track={track}
                        isCurrent={track.id === currentTrackId}
                        isPlaying={isPlaying}
                        onPlay={(t) => onPlayTrack(t, activeFolderGroup.tracks)}
                        onOpenStats={handleOpenTrackStats}
                        onLongPress={handleOpenTrackOptions}
                        onQueueNext={onQueueTrackNext}
                      />
                    )}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Playlist Modal */}
      {createPlOpen && (
        <div
          className="fixed inset-0 z-50 modal-backdrop-blur bg-black/52 flex items-end sm:items-center justify-center p-4"
          onClick={() => setCreatePlOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-[368px] max-h-[80vh] rounded-3xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Nova Playlist</h3>
              <button
                type="button"
                onClick={() => setCreatePlOpen(false)}
                className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full flex items-center justify-center"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-[11px] text-zinc-400 block mb-1.5">Nome da playlist</label>
              <input
                type="text"
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder="Ex: Walk Night, Madrugada..."
                className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
                autoFocus
              />
            </div>

            {tracks.length > 0 && (
              <div className="flex-1 min-h-0 flex flex-col gap-2">
                <span className="text-[11px] text-zinc-400">
                  Selecionar faixas ({newPlTrackIds.length})
                </span>
                <div className="overflow-y-auto no-scrollbar space-y-2 max-h-[240px]">
                  {tracks.map((trk) => {
                    const checked = newPlTrackIdSet.has(trk.id);
                    return (
                      <button
                        key={trk.id}
                        type="button"
                        onClick={() =>
                          setNewPlTrackIds((prev) =>
                            checked ? prev.filter((id) => id !== trk.id) : [...prev, trk.id]
                          )
                        }
                        className={`track-row-opt w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors ${
                          checked
                            ? 'bg-white/[0.12] border-white/35'
                            : 'bg-[#0D0D11] border-white/[0.06]'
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
                          <p className="text-[10px] text-zinc-400 truncate">{trk.artist}</p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-white text-black'
                              : 'bg-[#18181D] border border-white/15 text-transparent'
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

            <button
              type="button"
              onClick={handleConfirmCreatePlaylist}
              disabled={!newPlName.trim()}
              className="w-full py-3 rounded-full mono-cta disabled:opacity-40 text-xs font-semibold transition-colors"
            >
              Criar playlist
            </button>
          </div>
        </div>
      )}

      {/* Tag Editor Modal */}
      {editingTrack && (
        <div
          className="fixed inset-0 z-50 modal-backdrop-blur bg-black/52 flex items-center justify-center p-4"
          onClick={() => setEditingTrack(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-[360px] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                {tr('Editar informações', 'Edit info')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full flex items-center justify-center"
                aria-label={tr('Fechar', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3.5 bg-[#0C0C0F] border border-white/10 rounded-2xl p-3">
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
                  onClick={() => coverInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-full bg-white/[0.12] border border-white/25 text-xs font-medium text-white hover:bg-white/[0.2] inline-flex items-center gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{tr('Adicionar / alterar capa', 'Add / change cover')}</span>
                </button>
                <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyCoverToAlbum}
                    onChange={(e) => setApplyCoverToAlbum(e.target.checked)}
                    className="rounded accent-white"
                  />
                  <span>
                    {tr(
                      'Aplicar metadados e capa a todo o álbum',
                      'Apply metadata & cover to entire album'
                    )}
                  </span>
                </label>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">
                  {tr('Título', 'Title')}
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-white/40 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">
                  {tr('Artista', 'Artist')}
                </label>
                <input
                  type="text"
                  value={editArtist}
                  onChange={(e) => setEditArtist(e.target.value)}
                  className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-white/40 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">
                  {tr('Álbum', 'Album')}
                </label>
                <input
                  type="text"
                  value={editAlbum}
                  onChange={(e) => setEditAlbum(e.target.value)}
                  className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-white/40 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">
                    {tr('Gênero', 'Genre')}
                  </label>
                  <input
                    type="text"
                    value={editGenre}
                    onChange={(e) => setEditGenre(e.target.value)}
                    placeholder={tr('Ex: Rock, Jazz...', 'E.g. Rock, Jazz...')}
                    className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:border-white/40 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">
                    {tr('Ano', 'Year')}
                  </label>
                  <input
                    type="number"
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    placeholder="1995"
                    className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-mono focus:border-white/40 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  onDeleteTrack(editingTrack.id);
                  setEditingTrack(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remover</span>
              </button>

              <button
                type="button"
                onClick={saveEditor}
                className="px-5 py-2 rounded-full mono-cta text-xs font-semibold"
              >
                Salvar tags
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface SearchScreenProps {
  tracks: Track[];
  albums: DerivedAlbum[];
  currentTrackId: string | null;
  isPlaying: boolean;
  initialQuery?: string;
  navRequestId?: number;
  onBack: () => void;
  onNavigate: (screen: AppScreen) => void;
  onPlayTrack: (track: Track) => void;
  onOpenTrackMenu?: (track: Track) => void;
  onTriggerImportFiles: () => void;
}

export function SearchScreen({
  tracks,
  albums,
  currentTrackId,
  isPlaying,
  initialQuery = '',
  navRequestId = 0,
  onBack,
  onNavigate,
  onPlayTrack,
  onOpenTrackMenu,
  onTriggerImportFiles,
}: SearchScreenProps) {
  const { tr } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<'Tudo' | 'Músicas' | 'Artistas' | 'Álbuns' | 'Gêneros'>('Tudo');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const trackLongPress = useListLongPress(onOpenTrackMenu);

  // Defer expensive list filtering so tapping the input & typing never blocks keyboard opening
  const deferredQuery = useDeferredValue(query);

  const lastNavRequestIdRef = useRef(navRequestId);
  useEffect(() => {
    if (navRequestId !== lastNavRequestIdRef.current) {
      lastNavRequestIdRef.current = navRequestId;
      if (initialQuery) setQuery(initialQuery);
    }
  }, [navRequestId, initialQuery]);

  // Pre-compute lowercase search keys once when library changes (not on every keystroke)
  const indexedTracks = useMemo(
    () =>
      tracks.map((t) => ({
        track: t,
        hay: `${t.title}\0${t.artist}\0${t.album}\0${t.genre}`.toLowerCase(),
        artistLower: t.artist.toLowerCase(),
        genreLower: t.genre.toLowerCase(),
      })),
    [tracks]
  );

  const indexedAlbums = useMemo(
    () =>
      albums.map((a) => ({
        album: a,
        hay: `${a.title}\0${a.artist}`.toLowerCase(),
      })),
    [albums]
  );

  const q = deferredQuery.trim().toLowerCase();

  const matchingTracks = useMemo(() => {
    if (scope !== 'Tudo' && scope !== 'Músicas') return [];
    if (!q) return tracks;
    const out: Track[] = [];
    for (let i = 0; i < indexedTracks.length; i++) {
      if (indexedTracks[i].hay.includes(q)) {
        out.push(indexedTracks[i].track);
      }
    }
    return out;
  }, [scope, tracks, indexedTracks, q]);

  const matchingAlbums = useMemo(() => {
    if (scope !== 'Tudo' && scope !== 'Álbuns') return [];
    if (!q) return albums;
    const out: DerivedAlbum[] = [];
    for (let i = 0; i < indexedAlbums.length; i++) {
      if (indexedAlbums[i].hay.includes(q)) {
        out.push(indexedAlbums[i].album);
      }
    }
    return out;
  }, [scope, albums, indexedAlbums, q]);

  const matchingArtists = useMemo(() => {
    if (scope !== 'Tudo' && scope !== 'Artistas') return [];
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (let i = 0; i < indexedTracks.length; i++) {
      const entry = indexedTracks[i];
      if (q && !entry.artistLower.includes(q)) continue;
      const t = entry.track;
      const names = extractTrackArtists(t.artist, t.title);
      for (const name of names) {
        if (q && !name.toLowerCase().includes(q)) continue;
        const id = slugifyId('art', name);
        const existing = map.get(id);
        if (existing) existing.count += 1;
        else map.set(id, { id, name, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scope, indexedTracks, q]);

  const matchingGenres = useMemo(() => {
    if (scope !== 'Tudo' && scope !== 'Gêneros') return [];
    const map = new Map<string, number>();
    for (let i = 0; i < indexedTracks.length; i++) {
      const entry = indexedTracks[i];
      if (q && !entry.genreLower.includes(q)) continue;
      const g = entry.track.genre;
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([genre, count]) => ({ genre, count }))
      .sort((a, b) => b.count - a.count);
  }, [scope, indexedTracks, q]);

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
    <div className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-5">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
            aria-label={tr('Voltar', 'Back')}
          >
            <GlyphChevronLeft className="w-[18px] h-[18px]" />
          </button>
          <h1 className="text-xl font-semibold text-white">{tr('Pesquisa', 'Search')}</h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ type: 'settings' })}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
          aria-label={tr('Definições', 'Settings')}
        >
          <GlyphMoreDots className="w-[18px] h-[18px]" />
        </button>
      </header>

      <div
        className="relative flex items-center"
        onClick={() => searchInputRef.current?.focus()}
      >
        <Search className="w-4 h-4 cover-accent-icon opacity-85 absolute left-4 pointer-events-none z-10" />
        <input
          ref={searchInputRef}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr(
            'Buscar músicas, artistas, álbuns ou gêneros...',
            'Search songs, artists, albums, or genres...'
          )}
          className="liquid-glass-surface w-full rounded-xl pl-11 pr-10 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-white/50 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setQuery('');
              searchInputRef.current?.focus();
            }}
            className="w-6 h-6 rounded-full bg-white/[0.12] flex items-center justify-center text-zinc-300 hover:text-white absolute right-3"
            aria-label={tr('Limpar busca', 'Clear search')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {(['Tudo', 'Músicas', 'Artistas', 'Álbuns', 'Gêneros'] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setScope(item)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              scope === item
                ? 'mono-cta font-semibold'
                : 'bg-[#141418] text-zinc-400 hover:text-white border border-white/[0.06]'
            }`}
          >
            {item === 'Tudo'
              ? tr('Tudo', 'All')
              : item === 'Músicas'
                ? tr('Músicas', 'Songs')
                : item === 'Artistas'
                  ? tr('Artistas', 'Artists')
                  : item === 'Álbuns'
                    ? tr('Álbuns', 'Albums')
                    : tr('Gêneros', 'Genres')}
          </button>
        ))}
      </div>

      <p className="text-xs text-zinc-400">
        <span className="text-white font-semibold">
          {totalCount} {tr('resultados', 'results')}
        </span>{' '}
        {query ? tr(`para "${query}"`, `for "${query}"`) : tr('na sua biblioteca', 'in your library')}
      </p>

      {tracks.length === 0 ? (
        <div className="liquid-glass-surface rounded-2xl p-6 text-center space-y-3">
          <p className="text-sm text-white font-medium">
            {tr('Nenhuma música importada ainda', 'No music imported yet')}
          </p>
          <button
            type="button"
            onClick={onTriggerImportFiles}
            className="px-4 py-2 rounded-full mono-cta text-xs font-semibold"
          >
            {tr('Importar minhas músicas', 'Import my music')}
          </button>
        </div>
      ) : (
        <>
          {(scope === 'Tudo' || scope === 'Artistas') && matchingArtists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-zinc-400">{tr('Artistas', 'Artists')}</h2>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Artistas' })}
                  className="px-2.5 py-1 rounded-full bg-[#16161B] border border-white/[0.06] text-[11px] text-zinc-400 hover:text-white"
                >
                  {tr('Ver tudo', 'See all')}
                </button>
              </div>
              <div className="space-y-2.5">
                {(scope === 'Artistas' ? matchingArtists : matchingArtists.slice(0, 4)).map((art) => {
                  const isArtPlaying =
                    isPlaying &&
                    Boolean(currentTrackId) &&
                    tracks.some((t) => t.id === currentTrackId && t.artistId === art.id);
                  return (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => onNavigate({ type: 'artist-detail', artistId: art.id })}
                      className="track-row-opt w-full flex items-center gap-3 text-left group min-w-0"
                    >
                      <ArtistPortrait
                        artistName={art.name}
                        sizeClass="w-11 h-11"
                        roundedClass="rounded-full"
                        isPlaying={isArtPlaying}
                      />
                      <div className="min-w-0 flex-1">
                        <MarqueeText
                          as="p"
                          text={art.name}
                          className={`text-sm font-semibold ${
                            isArtPlaying
                              ? 'text-white'
                              : 'text-zinc-200 group-hover:text-white'
                          }`}
                        />
                        <p className="text-xs text-zinc-400 truncate">
                          {art.count} {art.count === 1 ? tr('música', 'song') : tr('músicas', 'songs')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {(scope === 'Tudo' || scope === 'Álbuns') && matchingAlbums.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-zinc-400">{tr('Álbuns', 'Albums')}</h2>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'library', initialTab: 'Álbuns' })}
                  className="px-2.5 py-1 rounded-full bg-[#16161B] border border-white/[0.06] text-[11px] text-zinc-400 hover:text-white"
                >
                  {tr('Ver tudo', 'See all')}
                </button>
              </div>
              <div className="space-y-3">
                {(scope === 'Álbuns' ? matchingAlbums : matchingAlbums.slice(0, 3)).map((alb) => {
                  const isAlbPlaying =
                    isPlaying && Boolean(currentTrackId) && alb.trackIds.includes(currentTrackId!);
                  return (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => onNavigate({ type: 'album-detail', albumId: alb.id })}
                      className="track-row-opt w-full flex items-center gap-3 text-left group min-w-0"
                    >
                      <CoverArt
                        src={alb.coverUrl}
                        alt={alb.title}
                        sizeClass="w-11 h-11"
                        roundedClass="rounded-lg"
                        isPlaying={isAlbPlaying}
                        showEqualizer={isAlbPlaying}
                      />
                      <div className="min-w-0 flex-1">
                        <MarqueeText
                          as="p"
                          text={alb.title}
                          className={`text-sm font-semibold ${
                            isAlbPlaying
                              ? 'text-white'
                              : 'text-zinc-200 group-hover:text-white'
                          }`}
                        />
                        <MarqueeText
                          as="p"
                          text={alb.artist}
                          className="text-xs text-zinc-400"
                        />
                      </div>
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums shrink-0">
                        {alb.year >= 1900
                          ? `${alb.year} | ${tr('álbum', 'album')}`
                          : tr('álbum', 'album')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {(scope === 'Tudo' || scope === 'Gêneros') && matchingGenres.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-medium text-zinc-400">{tr('Gêneros', 'Genres')}</h2>
              <div className="flex flex-wrap gap-2">
                {matchingGenres.slice(0, 12).map((g) => (
                  <button
                    key={g.genre}
                    type="button"
                    onClick={() =>
                      onNavigate({ type: 'library', initialTab: 'Músicas', genreFilter: g.genre })
                    }
                    className="px-3.5 py-1.5 rounded-full bg-[#141418] border border-white/[0.08] text-xs text-zinc-200 hover:border-white/30 hover:text-white transition-colors"
                  >
                    {g.genre} <span className="text-zinc-500 ml-1">{g.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(scope === 'Tudo' || scope === 'Músicas') && (
            <section className="space-y-3">
              <h2 className="text-sm font-medium text-zinc-400">{tr('Músicas', 'Songs')}</h2>
              {matchingTracks.length === 0 ? (
                <div className="liquid-glass-surface rounded-2xl p-6 text-center">
                  <p className="text-sm text-white font-medium">
                    {tr('Nenhum resultado encontrado', 'No results found')}
                  </p>
                </div>
              ) : (
                <VirtualList
                  items={matchingTracks}
                  itemHeight={58}
                  gap={10}
                  overscan={6}
                  getItemKey={(track) => track.id}
                  renderItem={(track) => {
                    const isCurrent = track.id === currentTrackId;
                    return (
                      <div
                        {...trackLongPress.bindRow(track, () => onPlayTrack(track))}
                        className="track-row-opt h-full w-full flex items-center gap-3 text-left group cursor-pointer select-none min-w-0"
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
                          <MarqueeText
                            as="p"
                            text={track.title}
                            className={`text-sm font-semibold ${
                              isCurrent ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                            }`}
                          />
                          <MarqueeText
                            as="p"
                            text={`${track.artist} · ${track.album}`}
                            className="text-xs text-zinc-400"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(() => {
                            const quality = analyzeTrackAudioQuality(track);
                            return quality.isHiRes || quality.isLossless ? (
                              <GlyphHiResPill label={quality.isHiRes ? 'Hi-Res' : 'Lossless'} />
                            ) : null;
                          })()}
                          <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                            {formatDuration(track.durationSec)}
                          </span>
                          {onOpenTrackMenu && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenTrackMenu(track);
                              }}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                              aria-label={tr(`Opções de ${track.title}`, `Options for ${track.title}`)}
                            >
                              <GlyphMoreVert className="w-4 h-4" />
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
        </>
      )}
    </div>
  );
}
