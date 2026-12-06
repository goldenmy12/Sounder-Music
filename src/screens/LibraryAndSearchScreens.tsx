import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  Check,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Folder,
  FolderUp,
  ImagePlus,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { parseM3uAndMatchTracks } from '../audio/m3uPlaylist';
import {
  getGenreGroupKey,
  normalizeGenreLabel,
  optimizeCoverBlobToDataUrl,
  splitGenreNames,
  trackHasGenreKey,
} from '../audio/metadataParser';
import { formatDuration } from '../data/musicData';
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
import { SwipeToQueueRow } from '../components/SwipeToQueueRow';
import { PlaylistCollage } from './PlaylistDetailScreen';

/**
 * Progressive list windowing via IntersectionObserver.
 * Keeps initial DOM node count small when mounting large libraries (e.g. 500–5,000 tracks)
 * and appends batches automatically as the user scrolls near the sentinel.
 */
const ALPHA_INDEX_CHARS: string[] = [
  '#',
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
];

function getAlphaBucket(label: string): string {
  const clean = (label || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  const first = clean.charAt(0);
  return first >= 'A' && first <= 'Z' ? first : '#';
}

function useProgressiveLimit(
  total: number,
  initialBatch: number,
  step: number,
  resetKey: string
) {
  const [limit, setLimit] = useState(initialBatch);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLimit(initialBatch);
  }, [resetKey, initialBatch]);

  useEffect(() => {
    if (limit >= total) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setLimit((prev) => Math.min(total, prev + step));
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, total, step]);

  const ensureLimit = useCallback(
    (needed: number) => {
      setLimit((prev) => (needed > prev ? Math.min(total, needed) : prev));
    },
    [total]
  );

  return { limit, sentinelRef, ensureLimit };
}

interface LibraryTrackRowProps {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: (track: Track) => void;
  onOpenStats: (trackId: string) => void;
  onLongPress: (track: Track) => void;
  onQueueNext?: (track: Track) => void;
}

const LibraryTrackRow = memo(function LibraryTrackRow({
  track,
  isCurrent,
  isPlaying,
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
    <SwipeToQueueRow onQueueNext={onQueueNext ? () => onQueueNext(track) : undefined}>
      <div
        onPointerDown={(e) => {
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
          onLongPress(track);
        }}
        onClick={() => {
          if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
          }
          onPlay(track);
        }}
        className="track-row-opt flex items-center gap-3 py-1.5 cursor-pointer group select-none"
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
              if (longPressTriggeredRef.current) {
                longPressTriggeredRef.current = false;
                return;
              }
              onOpenStats(track.id);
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

  const {
    limit: tracksRenderLimit,
    sentinelRef: tracksSentinelRef,
    ensureLimit: ensureTracksLimit,
  } = useProgressiveLimit(
    sortedTracks.length,
    80,
    80,
    `${tab}|${activeGenre ?? ''}|${sortMode}`
  );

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
        accentColor: rep?.accentColor ?? '#7C6CF6',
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
        accentColor: rep?.accentColor ?? '#7C6CF6',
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

  // Alphabetical A-Z Fast-Scroll Rail state & handlers
  const alphaRailRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingAlphaRef = useRef(false);
  const scrubHideTimerRef = useRef<number | null>(null);
  const pendingAlphaJumpRef = useRef<string | null>(null);
  const [activeScrubLetter, setActiveScrubLetter] = useState<string | null>(null);

  const activeAlphaLabels = useMemo(() => {
    if (tab === 'Músicas') return sortedTracks.map((t) => t.title);
    if (tab === 'Álbuns') return sortedAlbums.map((a) => a.title);
    if (tab === 'Artistas') return sortedArtists.map((a) => a.name);
    return [];
  }, [tab, sortedTracks, sortedAlbums, sortedArtists]);

  const showAlphaRail =
    (tab === 'Músicas' || tab === 'Álbuns' || tab === 'Artistas') &&
    activeAlphaLabels.length >= 10;

  const availableAlphaSet = useMemo(() => {
    const set = new Set<string>();
    for (const label of activeAlphaLabels) {
      set.add(getAlphaBucket(label));
    }
    return set;
  }, [activeAlphaLabels]);

  const jumpToAlphaLetter = useCallback(
    (requestedLetter: string) => {
      let targetLetter = requestedLetter;
      if (!availableAlphaSet.has(targetLetter)) {
        const reqIdx = ALPHA_INDEX_CHARS.indexOf(requestedLetter);
        let bestDist = Infinity;
        for (const avail of availableAlphaSet) {
          const dist = Math.abs(ALPHA_INDEX_CHARS.indexOf(avail) - reqIdx);
          if (dist < bestDist) {
            bestDist = dist;
            targetLetter = avail;
          }
        }
      }

      setActiveScrubLetter(targetLetter);

      if (sortMode !== 'A-Z') {
        pendingAlphaJumpRef.current = targetLetter;
        setSortMode('A-Z');
        return;
      }

      if (tab === 'Músicas') {
        const targetIdx = sortedTracks.findIndex(
          (t) => getAlphaBucket(t.title) === targetLetter
        );
        if (targetIdx >= 0 && targetIdx + 24 > tracksRenderLimit) {
          ensureTracksLimit(targetIdx + 36);
          pendingAlphaJumpRef.current = targetLetter;
          return;
        }
      }

      const root = rootRef.current;
      const scroller = root?.parentElement;
      const targetEl = root?.querySelector<HTMLElement>(
        `[data-alpha-bucket="${targetLetter}"]`
      );
      if (targetEl && scroller) {
        const scrollerRect = scroller.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        const nextTop = scroller.scrollTop + (elRect.top - scrollerRect.top) - 18;
        scroller.scrollTop = Math.max(0, nextTop);
      }
    },
    [availableAlphaSet, sortMode, tab, sortedTracks, tracksRenderLimit, ensureTracksLimit]
  );

  useEffect(() => {
    const letter = pendingAlphaJumpRef.current;
    if (!letter || sortMode !== 'A-Z') return;
    const raf = window.requestAnimationFrame(() => {
      const root = rootRef.current;
      const scroller = root?.parentElement;
      const targetEl = root?.querySelector<HTMLElement>(
        `[data-alpha-bucket="${letter}"]`
      );
      if (targetEl && scroller) {
        pendingAlphaJumpRef.current = null;
        const scrollerRect = scroller.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        const nextTop = scroller.scrollTop + (elRect.top - scrollerRect.top) - 18;
        scroller.scrollTop = Math.max(0, nextTop);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [sortMode, tracksRenderLimit, tab, sortedTracks, sortedAlbums, sortedArtists]);

  const scrubAlphaAtClientY = useCallback(
    (clientY: number) => {
      const rail = alphaRailRef.current;
      if (!rail) return;
      const rect = rail.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = Math.max(0, Math.min(0.9999, (clientY - rect.top) / rect.height));
      const idx = Math.floor(ratio * ALPHA_INDEX_CHARS.length);
      const letter = ALPHA_INDEX_CHARS[idx] ?? 'A';
      jumpToAlphaLetter(letter);
    },
    [jumpToAlphaLetter]
  );

  const handleAlphaRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    isScrubbingAlphaRef.current = true;
    if (scrubHideTimerRef.current !== null) {
      window.clearTimeout(scrubHideTimerRef.current);
      scrubHideTimerRef.current = null;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    scrubAlphaAtClientY(e.clientY);
  };

  const handleAlphaRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingAlphaRef.current) return;
    e.stopPropagation();
    scrubAlphaAtClientY(e.clientY);
  };

  const handleAlphaRailPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingAlphaRef.current) return;
    e.stopPropagation();
    isScrubbingAlphaRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    scrubHideTimerRef.current = window.setTimeout(() => {
      setActiveScrubLetter(null);
      scrubHideTimerRef.current = null;
    }, 450);
  };

  useEffect(() => {
    return () => {
      if (scrubHideTimerRef.current !== null) {
        window.clearTimeout(scrubHideTimerRef.current);
      }
    };
  }, []);

  const triggerLibraryRefresh = useCallback(async () => {
    if (isRefreshing || !onRefreshLibrary) return;
    setIsRefreshing(true);
    setRefreshDoneLabel(null);
    try {
      await onRefreshLibrary();
      setRefreshDoneLabel('Biblioteca atualizada');
      window.setTimeout(() => setRefreshDoneLabel(null), 1800);
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, onRefreshLibrary]);

  const handleTouchStartPtr = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isRefreshing || !onRefreshLibrary || isScrubbingAlphaRef.current) return;
    const scroller = rootRef.current?.parentElement;
    if (scroller && scroller.scrollTop > 2) return;
    pullStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchMovePtr = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || isRefreshing || isScrubbingAlphaRef.current) return;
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
      className="px-4 pt-5 pb-40 space-y-5 relative"
    >
      {/* Pull-to-refresh Indicator */}
      {(pullDistance > 4 || isRefreshing || refreshDoneLabel) && (
        <div
          className="flex items-center justify-center gap-2 text-xs text-[#A599FF] overflow-hidden will-change-transform transition-transform duration-150"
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
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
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
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tr('Nova', 'New')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Mais opções da biblioteca"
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
            <div className="absolute right-0 top-11 w-52 bg-[#181825] border border-white/10 rounded-xl shadow-2xl py-1.5 z-30">
              {onRefreshLibrary && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void triggerLibraryRefresh();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#5EE0B5]" />
                  <span>Atualizar / re-escanear</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setCreatePlOpen(true);
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
              >
                <Plus className="w-3.5 h-3.5 text-[#7C6CF6]" />
                <span>Criar nova playlist</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onTriggerImportFiles();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
              >
                <Upload className="w-3.5 h-3.5 text-[#7C6CF6]" />
                <span>Importar músicas (MP3/WAV)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onTriggerImportFolder();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white hover:bg-white/[0.06] flex items-center gap-2.5"
              >
                <FolderUp className="w-3.5 h-3.5 text-[#5EE0B5]" />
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
                  ? 'bg-[#7C6CF6] text-white'
                  : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {tabLabelMap[item]}
            </button>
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
          <button
            type="button"
            onClick={() => setSortMode((s) => (s === 'A-Z' ? 'Plays' : 'A-Z'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151520] border border-white/[0.05] text-xs text-[#B5B6C9] hover:text-white transition-colors"
          >
            <ArrowDownWideNarrow className="w-3.5 h-3.5" />
            <span>
              {sortMode === 'A-Z'
                ? 'A-Z'
                : tab === 'Playlist' || tab === 'Gêneros' || tab === 'Pastas'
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
        <div className="relative">
          {/* Sticky A-Z Alphabetical Fast-Scroll Rail (stays pinned inside Library scroll container on mobile & desktop) */}
          {showAlphaRail && (
            <div className="sticky top-[15vh] z-30 h-0 overflow-visible flex justify-end pointer-events-none -mr-2.5">
              <div className="relative flex items-center">
                {/* Floating Letter Bubble Preview while scrubbing */}
                {activeScrubLetter && (
                  <div className="theme-keep-dark pointer-events-none absolute right-9 top-1/2 -translate-y-1/2 w-12 h-12 rounded-2xl bg-[#7C6CF6] text-white font-mono text-xl font-bold shadow-xl shadow-[#7C6CF6]/35 flex items-center justify-center">
                    {activeScrubLetter}
                  </div>
                )}

                <div
                  ref={alphaRailRef}
                  onPointerDown={handleAlphaRailPointerDown}
                  onPointerMove={handleAlphaRailPointerMove}
                  onPointerUp={handleAlphaRailPointerUp}
                  onPointerCancel={handleAlphaRailPointerUp}
                  style={{ touchAction: 'none' }}
                  aria-label={tr('Índice alfabético rápido', 'Fast alphabetical scroll')}
                  className="pointer-events-auto select-none py-1.5 px-1 rounded-full bg-[#13131E]/90 backdrop-blur-md border border-white/[0.08] shadow-lg flex flex-col items-center justify-center gap-[1px]"
                >
                  {ALPHA_INDEX_CHARS.map((ch) => {
                    const hasItems = availableAlphaSet.has(ch);
                    const isActive = activeScrubLetter === ch;
                    return (
                      <span
                        key={ch}
                        className={`w-4 h-[13px] flex items-center justify-center text-[9px] font-mono font-semibold leading-none rounded-full transition-colors ${
                          isActive
                            ? 'bg-[#7C6CF6] theme-keep-dark text-white scale-110'
                            : hasItems
                              ? 'text-[#C6C7D8]'
                              : 'text-[#5E6075] opacity-35'
                        }`}
                      >
                        {ch}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'Músicas' && (
            <div className={`space-y-3 ${showAlphaRail ? 'pr-6' : ''}`}>
              {sortedTracks.slice(0, tracksRenderLimit).map((track, idx) => {
                const bucket = getAlphaBucket(track.title);
                const isBucketHead =
                  sortMode === 'A-Z' &&
                  (idx === 0 || getAlphaBucket(sortedTracks[idx - 1].title) !== bucket);
                return (
                  <div
                    key={track.id}
                    data-alpha-bucket={isBucketHead ? bucket : undefined}
                  >
                    <LibraryTrackRow
                      track={track}
                      isCurrent={track.id === currentTrackId}
                      isPlaying={isPlaying}
                      onPlay={handlePlayLibraryTrack}
                      onOpenStats={handleOpenTrackStats}
                      onLongPress={handleOpenTrackOptions}
                      onQueueNext={onQueueTrackNext}
                    />
                  </div>
                );
              })}
              {tracksRenderLimit < sortedTracks.length && (
                <div ref={tracksSentinelRef} className="h-4" aria-hidden="true" />
              )}
            </div>
          )}

          {tab === 'Álbuns' && (
            <div className={`grid grid-cols-2 gap-4 ${showAlphaRail ? 'pr-6' : ''}`}>
              {sortedAlbums.map((album, idx) => {
                const bucket = getAlphaBucket(album.title);
                const isBucketHead =
                  sortMode === 'A-Z' &&
                  (idx === 0 || getAlphaBucket(sortedAlbums[idx - 1].title) !== bucket);
                return (
                  <button
                    key={album.id}
                    type="button"
                    data-alpha-bucket={isBucketHead ? bucket : undefined}
                    onClick={() => onNavigate({ type: 'album-detail', albumId: album.id })}
                    className="grid-card-opt text-left group"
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
                      {album.artist}
                      {album.year >= 1900 ? ` · ${album.year}` : ''}
                    </p>
                  </button>
                );
              })}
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
              <section className={`space-y-4 ${showAlphaRail ? 'pr-6' : ''}`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
                    TODOS OS ARTISTAS
                  </h2>
                  <button
                    type="button"
                    onClick={handleShuffleAllArtists}
                    className="w-8 h-8 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#9A9BB2] hover:text-white active:scale-95 transition-colors"
                    aria-label="Reproduzir artistas aleatoriamente"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-x-5 gap-y-6">
                  {sortedArtists.map((artist, idx) => {
                    const bucket = getAlphaBucket(artist.name);
                    const isBucketHead =
                      sortMode === 'A-Z' &&
                      (idx === 0 || getAlphaBucket(sortedArtists[idx - 1].name) !== bucket);
                    return (
                      <button
                        key={artist.id}
                        type="button"
                        data-alpha-bucket={isBucketHead ? bucket : undefined}
                        onClick={() => onNavigate({ type: 'artist-detail', artistId: artist.id })}
                        className="grid-card-opt flex flex-col items-center group"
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
                    );
                  })}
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
                            className="absolute bottom-3.5 right-3.5 w-9 h-9 rounded-full bg-white/24 hover:bg-white/32 flex items-center justify-center text-white active:scale-95 transition-colors"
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
                      className="text-xs text-[#5EE0B5] hover:text-white font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      <span>Importar .m3u</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatePlOpen(true)}
                      className="text-xs text-[#7C6CF6] hover:text-white font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Criar</span>
                    </button>
                  </div>
                </div>

                {m3uNotice && (
                  <div
                    className={`px-3.5 py-2.5 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
                      m3uNotice.kind === 'success'
                        ? 'bg-[#152925] border-[#5EE0B5]/30 text-[#7FF0CA]'
                        : 'bg-[#2C1A1E] border-[#E87564]/35 text-[#FF9B8D]'
                    }`}
                  >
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
                  <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-3">
                    <p className="text-sm font-medium text-white">Nenhuma playlist criada ainda</p>
                    <p className="text-xs text-[#8E8FA6] leading-relaxed">
                      Salve uma playlist personalizada acima, crie uma nova ou importe um arquivo .m3u.
                    </p>
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setCreatePlOpen(true)}
                        className="px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold"
                      >
                        Criar playlist
                      </button>
                      <button
                        type="button"
                        onClick={() => m3uInputRef.current?.click()}
                        className="px-4 py-2 rounded-full bg-[#192824] border border-[#5EE0B5]/30 text-[#5EE0B5] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <FileUp className="w-3.5 h-3.5" />
                        <span>Importar .m3u</span>
                      </button>
                    </div>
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
                          onClick={() =>
                            onNavigate({ type: 'playlist-detail', playlistId: pl.id })
                          }
                          className="grid-card-opt rounded-[20px] bg-[#12131B] border border-white/[0.05] overflow-hidden cursor-pointer group hover:border-[#7C6CF6]/40 transition-colors"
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
                              className="absolute -bottom-4 right-3 w-10 h-10 rounded-full bg-[#7C6CF6] hover:bg-[#8D7FF8] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(124,108,246,0.45)] active:scale-95 transition-colors z-10"
                              aria-label={`Tocar ${pl.name}`}
                            >
                              <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                            </button>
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
                  className="genre-card-opt bg-[#12131B] border border-white/[0.05] hover:border-[#7C6CF6]/45 rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-4 cursor-pointer group transition-colors"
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

          {/* PASTAS TAB — Directory browsing & folder playback */}
          {tab === 'Pastas' && (
            <div className="space-y-3">
              {!activeFolderGroup ? (
                folderGroups.map((group) => {
                  const totalMins = Math.max(1, Math.round(group.totalSec / 60));
                  return (
                    <div
                      key={group.folder}
                      onClick={() => setSelectedFolderName(group.folder)}
                      className="bg-[#12131B] border border-white/[0.05] hover:border-[#7C6CF6]/45 rounded-2xl p-3 flex items-center gap-3.5 cursor-pointer group transition-colors"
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
                          <div className="w-13 h-13 rounded-xl bg-[#1B1A30] border border-[#7C6CF6]/30 flex items-center justify-center text-[#A599FF]">
                            <Folder className="w-6 h-6" />
                          </div>
                        )}
                        <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#13131E] border border-white/10 flex items-center justify-center text-[#5EE0B5]">
                          <Folder className="w-2.5 h-2.5" />
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-white group-hover:text-[#A59BFF] truncate transition-colors">
                          {group.folder}
                        </p>
                        <p className="text-xs text-[#8E8FA6] mt-0.5 truncate">
                          {group.count} {group.count === 1 ? 'música' : 'músicas'} · {totalMins} min
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (group.tracks[0]) onPlayTrack(group.tracks[0], group.tracks);
                          }}
                          className="w-9 h-9 rounded-full bg-[#22232F] hover:bg-[#7C6CF6] text-white flex items-center justify-center transition-colors active:scale-90"
                          aria-label={`Tocar pasta ${group.folder}`}
                        >
                          <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                        </button>
                        <ChevronRight className="w-4 h-4 text-[#6F7085]" />
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="space-y-4">
                  {/* Folder Header Card */}
                  <div className="bg-[#12131B] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedFolderName(null)}
                        className="w-9 h-9 rounded-full bg-[#1A1A26] border border-white/[0.07] flex items-center justify-center text-white/85 hover:text-white shrink-0"
                        aria-label="Voltar para pastas"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-[#5EE0B5] font-semibold">
                          <Folder className="w-3 h-3 shrink-0" />
                          <span>Pasta</span>
                        </div>
                        <h3 className="text-base font-semibold text-white truncate">
                          {activeFolderGroup.folder}
                        </h3>
                        <p className="text-xs text-[#8E8FA6]">
                          {activeFolderGroup.count}{' '}
                          {activeFolderGroup.count === 1 ? 'faixa' : 'faixas'} ·{' '}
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
                        className="py-2.5 px-3 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" fill="currentColor" />
                        <span>Tocar tudo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const shuffled = [...activeFolderGroup.tracks].sort(
                            () => Math.random() - 0.5
                          );
                          if (shuffled[0]) onPlayTrack(shuffled[0], shuffled);
                        }}
                        className="py-2.5 px-3 rounded-full bg-[#1C1C2A] hover:bg-[#252538] border border-white/[0.06] text-white/90 text-xs font-medium flex items-center justify-center gap-1.5"
                      >
                        <Shuffle className="w-3.5 h-3.5 text-[#A599FF]" />
                        <span>Aleatório</span>
                      </button>
                    </div>
                  </div>

                  {/* Tracks inside selected folder */}
                  <div className="space-y-3">
                    {activeFolderGroup.tracks.map((track) => (
                      <LibraryTrackRow
                        key={track.id}
                        track={track}
                        isCurrent={track.id === currentTrackId}
                        isPlaying={isPlaying}
                        onPlay={(t) => onPlayTrack(t, activeFolderGroup.tracks)}
                        onOpenStats={handleOpenTrackStats}
                        onLongPress={handleOpenTrackOptions}
                        onQueueNext={onQueueTrackNext}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Playlist Modal */}
      {createPlOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/78 flex items-end sm:items-center justify-center p-4"
          onClick={() => setCreatePlOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[368px] max-h-[80vh] bg-[#13131C] border border-white/10 rounded-3xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Nova Playlist</h3>
              <button
                type="button"
                onClick={() => setCreatePlOpen(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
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

            <button
              type="button"
              onClick={handleConfirmCreatePlaylist}
              disabled={!newPlName.trim()}
              className="w-full py-3 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] disabled:opacity-40 text-white text-xs font-semibold transition-colors"
            >
              Criar playlist
            </button>
          </div>
        </div>
      )}

      {/* Tag Editor Modal */}
      {editingTrack && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setEditingTrack(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[360px] bg-[#13131C] border border-white/10 rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Editar informações</h3>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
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
                  onClick={() => coverInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-full bg-[#7C6CF6]/20 border border-[#7C6CF6]/45 text-xs font-medium text-[#B9B0FF] hover:bg-[#7C6CF6]/30 inline-flex items-center gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Adicionar / alterar capa</span>
                </button>
                <label className="flex items-center gap-2 text-[11px] text-[#8E8FA6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyCoverToAlbum}
                    onChange={(e) => setApplyCoverToAlbum(e.target.checked)}
                    className="rounded accent-[#7C6CF6]"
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
                  onDeleteTrack(editingTrack.id);
                  setEditingTrack(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-[#E87564] hover:text-white transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remover</span>
              </button>

              <button
                type="button"
                onClick={saveEditor}
                className="px-5 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold"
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
      const existing = map.get(t.artistId);
      if (existing) existing.count += 1;
      else map.set(t.artistId, { id: t.artistId, name: t.artist, count: 1 });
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

  const { limit: searchTracksLimit, sentinelRef: searchTracksSentinelRef } = useProgressiveLimit(
    matchingTracks.length,
    60,
    60,
    `${scope}|${q}`
  );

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

      <div
        className="relative flex items-center"
        onClick={() => searchInputRef.current?.focus()}
      >
        <Search className="w-4 h-4 text-[#8E8FA6] absolute left-4 pointer-events-none" />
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
          placeholder="Buscar músicas, artistas, álbuns ou gêneros..."
          className="w-full bg-[#13131C] border border-[#7C6CF6]/70 rounded-xl pl-11 pr-10 py-3 text-sm text-white placeholder:text-[#6F7085] focus:border-[#7C6CF6] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setQuery('');
              searchInputRef.current?.focus();
            }}
            className="w-6 h-6 rounded-full bg-[#242434] flex items-center justify-center text-[#9A9BB2] hover:text-white absolute right-3"
            aria-label="Limpar busca"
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
                ? 'bg-[#7C6CF6] text-white'
                : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
            }`}
          >
            {item}
          </button>
        ))}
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
                    className="track-row-opt w-full flex items-center gap-3 text-left group"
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
                    className="track-row-opt w-full flex items-center gap-3 text-left group"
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
                      {alb.year >= 1900 ? `${alb.year} | álbum` : 'álbum'}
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
                  {matchingTracks.slice(0, searchTracksLimit).map((track) => {
                    const isCurrent = track.id === currentTrackId;
                    return (
                      <div
                        key={track.id}
                        {...trackLongPress.bindRow(track, () => onPlayTrack(track))}
                        className="track-row-opt w-full flex items-center gap-3 text-left group cursor-pointer select-none"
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
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-mono text-[11px] text-[#7E7F96] tabular-nums">
                            {formatDuration(track.durationSec)} | {track.formatLabel}
                          </span>
                          {onOpenTrackMenu && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenTrackMenu(track);
                              }}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-[#7E7F96] hover:text-white hover:bg-white/[0.06] transition-colors"
                              aria-label={`Opções de ${track.title}`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {searchTracksLimit < matchingTracks.length && (
                    <div ref={searchTracksSentinelRef} className="h-4" aria-hidden="true" />
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
