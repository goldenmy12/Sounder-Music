import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlignLeft,
  BarChart2,
  Check,
  ChevronLeft,
  Disc3,
  FastForward,
  Heart,
  ListMusic,
  ListPlus,
  Moon,
  MoreHorizontal,
  Music2,
  Pause,
  Pencil,
  Play,
  Rewind,
  Shuffle,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { formatDuration, toLocalDateKey } from '../data/musicData';
import type { AppScreen, DiaryEntry, DiaryMood, ListeningEvent, Track } from '../types/music';
import { CoverArt } from '../components/CoverArt';

interface PlayerScreenProps {
  track: Track;
  queue: Track[];
  events: ListeningEvent[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  shuffle: boolean;
  inPlaylist: boolean;
  eqEnabled: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onSelectTrack: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onTogglePlaylist: (trackId: string) => void;
  onUpdateTrackMeta: (
    trackId: string,
    patch: { title: string; artist: string; album: string; genre: string; releaseYear: number }
  ) => void;
  onDeleteTrack: (trackId: string) => void;
  onSaveDiary: (entry: Omit<DiaryEntry, 'id'>) => void;
  onNavigate: (screen: AppScreen) => void;
}

const MOOD_OPTIONS: DiaryMood[] = ['Nostálgico', 'Calmo', 'Melancólico', 'Energético'];

export function PlayerScreen({
  track,
  queue,
  events,
  isPlaying,
  currentTime,
  duration,
  shuffle,
  inPlaylist,
  eqEnabled,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  onSelectTrack,
  onToggleLike,
  onTogglePlaylist,
  onUpdateTrackMeta,
  onDeleteTrack,
  onSaveDiary,
  onNavigate,
}: PlayerScreenProps) {
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [diarySavedEntry, setDiarySavedEntry] = useState<Omit<DiaryEntry, 'id'> | null>(null);
  const [selectedMood, setSelectedMood] = useState<DiaryMood>('Nostálgico');
  const [noteText, setNoteText] = useState('');
  const [privateOnly, setPrivateOnly] = useState(true);
  const [queueOpen, setQueueOpen] = useState(false);
  const [sleepTimerMin, setSleepTimerMin] = useState<number | null>(null);
  const [infoModeIdx, setInfoModeIdx] = useState(0);

  // Album cover click -> morph into miniature + quick actions / tag editor
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [tagViewOpen, setTagViewOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Editable tag draft fields
  const [tagTitle, setTagTitle] = useState(track.title);
  const [tagArtist, setTagArtist] = useState(track.artist);
  const [tagAlbum, setTagAlbum] = useState(track.album);
  const [tagGenre, setTagGenre] = useState(track.genre);
  const [tagYear, setTagYear] = useState(String(track.releaseYear));

  // Swipe-down to Músicas page gesture state
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);

  useEffect(() => {
    setAlbumMenuOpen(false);
    setTagViewOpen(false);
    setConfirmDelete(false);
    setTagTitle(track.title);
    setTagArtist(track.artist);
    setTagAlbum(track.album);
    setTagGenre(track.genre);
    setTagYear(String(track.releaseYear));
  }, [track.id, track.title, track.artist, track.album, track.genre, track.releaseYear]);

  const safeDuration = Math.max(1, duration || track.durationSec);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const remainingSec = Math.max(0, safeDuration - currentTime);

  const currentIdx = useMemo(
    () => Math.max(0, queue.findIndex((t) => t.id === track.id)),
    [queue, track.id]
  );
  const nextTrack = queue.length > 1 ? queue[(currentIdx + 1) % queue.length] : null;

  // Ending countdown notice in "Tocando agora" pill during final 15 seconds
  const showUpNextCountdown =
    Boolean(nextTrack) && currentTime > 1 && remainingSec > 0 && remainingSec <= 15;
  const countdownSecs = Math.max(1, Math.ceil(remainingSec));

  // Build interactive cycling info pill slides from real playback, queue & listening events
  const infoSlides = useMemo(() => {
    const nowMs = Date.now();
    const todayKey = toLocalDateKey(new Date(nowMs));
    const ms7d = 7 * 24 * 60 * 60 * 1000;
    const ms14d = 14 * 24 * 60 * 60 * 1000;

    let totalPlaysToday = 0;
    let trackPlaysToday = 0;
    let artistThisWeek = 0;
    let artistPrevWeek = 0;
    let artistTotalSec = 0;

    events.forEach((ev) => {
      const evDate = new Date(ev.playedAtIso);
      const ageMs = nowMs - evDate.getTime();
      if (toLocalDateKey(evDate) === todayKey) {
        totalPlaysToday += 1;
        if (ev.trackId === track.id) trackPlaysToday += 1;
      }
      if (ev.artist.toLowerCase() === track.artist.toLowerCase()) {
        artistTotalSec += ev.listenedSec;
        if (ageMs <= ms7d) artistThisWeek += 1;
        else if (ageMs <= ms14d) artistPrevWeek += 1;
      }
    });

    let artistWeeklyInsight: string;
    if (artistThisWeek > artistPrevWeek && artistPrevWeek > 0) {
      const pctMore = Math.round(((artistThisWeek - artistPrevWeek) / artistPrevWeek) * 100);
      artistWeeklyInsight = `Você ouviu +${pctMore}% mais ${track.artist} que na semana passada`;
    } else if (artistThisWeek > 0 && artistPrevWeek === 0) {
      artistWeeklyInsight = `Você ouviu mais ${track.artist} esta semana (${artistThisWeek}x)`;
    } else if (artistPrevWeek > artistThisWeek) {
      artistWeeklyInsight = `${track.artist}: ${artistThisWeek}x esta semana vs ${artistPrevWeek}x na anterior`;
    } else {
      const mins = Math.round(artistTotalSec / 60);
      artistWeeklyInsight =
        mins > 0
          ? `${mins} min ouvindo ${track.artist} na sua biblioteca`
          : `Primeiras audições de ${track.artist} no dispositivo`;
    }

    const sortedByPlays = [...queue].sort((a, b) => b.plays - a.plays);
    const rankInLibrary = sortedByPlays.findIndex((t) => t.id === track.id) + 1;

    const slides: Array<{ label?: string; text: string }> = [
      { text: track.qualityLine },
      { label: 'Faixa', text: `${currentIdx + 1} de ${queue.length} no dispositivo` },
      { label: 'Pasta:', text: track.folderName || track.album },
      nextTrack
        ? { label: 'A seguir:', text: `${nextTrack.title} · ${nextTrack.artist}` }
        : { label: 'Fila:', text: 'Única faixa na fila atual' },
      { label: 'Hoje:', text: `${trackPlaysToday}x esta faixa · ${totalPlaysToday} no dia` },
      { label: 'Semana:', text: artistWeeklyInsight },
      {
        label: `#${rankInLibrary}`,
        text: `mais ouvida · ${track.genre} · ${track.releaseYear}`,
      },
      {
        label: 'Restam',
        text: `${formatDuration(remainingSec)} · ${track.plays} ${
          track.plays === 1 ? 'play total' : 'plays totais'
        }`,
      },
    ];
    return slides;
  }, [queue, track, events, currentIdx, nextTrack, remainingSec]);

  const activeInfoSlide = infoSlides[infoModeIdx % infoSlides.length];

  const openDiary = () => {
    setDiarySavedEntry(null);
    setNoteText('');
    setSelectedMood('Nostálgico');
    setDiaryOpen(true);
  };

  const handleSaveDiary = () => {
    const cleanNote =
      noteText.trim() ||
      `Ouvindo ${track.title} no momento ${formatDuration(currentTime)} — atmosfera marcante.`;
    const timestamp = `${formatDuration(currentTime)} - Agora`;
    const newEntry: Omit<DiaryEntry, 'id'> = {
      trackId: track.id,
      trackTitle: track.title,
      timestampLabel: timestamp,
      createdAtLabel: 'Hoje - Agora',
      mood: selectedMood,
      note: cleanNote,
      privateOnly,
    };
    onSaveDiary(newEntry);
    setDiarySavedEntry(newEntry);
  };

  const cycleSleepTimer = () => {
    setSleepTimerMin((prev) => (prev === null ? 15 : prev === 15 ? 30 : prev === 30 ? 45 : null));
  };

  const handleSaveInlineTags = () => {
    const parsedYear = Number(tagYear);
    onUpdateTrackMeta(track.id, {
      title: tagTitle.trim() || track.title,
      artist: tagArtist.trim() || 'Artista desconhecido',
      album: tagAlbum.trim() || 'Single',
      genre: tagGenre.trim() || 'Alternativo',
      releaseYear:
        Number.isFinite(parsedYear) && parsedYear >= 1950 && parsedYear <= 2030
          ? parsedYear
          : track.releaseYear,
    });
    setTagViewOpen(false);
  };

  // Swipe-down gesture handlers (works on both touch & mouse, ignores range slider and open sheets)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (diaryOpen || queueOpen || tagViewOpen) return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, [data-no-swipe="true"]')) return;
    dragStartYRef.current = e.clientY;
    dragStartXRef.current = e.clientX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || dragStartXRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    const dx = Math.abs(e.clientX - dragStartXRef.current);
    if (dy > 14 && dy > dx * 1.2) {
      setDragOffsetY(Math.min(150, dy * 0.65));
    } else if (dy <= 0) {
      setDragOffsetY(0);
    }
  };

  const handlePointerEnd = () => {
    if (dragStartYRef.current === null) return;
    const shouldDismiss = dragOffsetY >= 72;
    dragStartYRef.current = null;
    dragStartXRef.current = null;
    setDragOffsetY(0);
    if (shouldDismiss) {
      onNavigate({ type: 'library', initialTab: 'Músicas' });
    }
  };

  return (
    <motion.div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      animate={{
        y: dragOffsetY,
        opacity: dragOffsetY > 0 ? Math.max(0.68, 1 - dragOffsetY / 360) : 1,
      }}
      transition={{
        type: 'spring',
        stiffness: 420,
        damping: 36,
      }}
      className="relative min-h-full bg-[#08080C] px-5 pt-3.5 pb-24 flex flex-col justify-between overflow-hidden select-none touch-pan-y"
    >
      {/* Smooth High-Gaussian-Blur Album Cover Ambient Backdrop (diffused color wash, dark bottom) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        {track.coverUrl ? (
          <motion.img
            key={track.coverUrl}
            src={track.coverUrl}
            alt=""
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.62 }}
            transition={{ duration: 0.55 }}
            className="absolute -top-14 inset-x-0 w-full h-[74%] object-cover scale-150 blur-[92px] saturate-[1.4]"
          />
        ) : (
          <div
            className="absolute -top-14 inset-x-0 h-[66%] blur-[90px] opacity-[0.42]"
            style={{
              background: `radial-gradient(ellipse at 50% 22%, ${track.accentColor}, transparent 72%)`,
            }}
          />
        )}
        {/* Smooth vertical scrim: diffused top atmosphere -> guaranteed deep dark bottom */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(8,8,12,0.16) 0%, rgba(8,8,12,0.48) 42%, rgba(8,8,12,0.92) 68%, #08080C 82%, #08080C 100%)',
          }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col justify-between flex-1">
        {/* Subtle Android Swipe-Down Handle */}
        <div className="flex justify-center pb-2.5">
          <div className="w-9 h-1 rounded-full bg-white/20" />
        </div>

        {/* Top Action Row with Up-Next Countdown inside "Tocando agora" pill */}
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate({ type: 'library', initialTab: 'Músicas' })}
            className={`px-3.5 py-1.5 rounded-full backdrop-blur-md border text-xs transition-colors max-w-[218px] truncate ${
              showUpNextCountdown
                ? 'bg-[#7C6CF6]/25 border-[#7C6CF6]/55 text-white font-medium'
                : 'bg-black/28 border-white/[0.06] text-white/75 hover:text-white hover:bg-black/40'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={showUpNextCountdown ? `next-${nextTrack?.id}` : 'now'}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.18 }}
                className="block truncate"
              >
                {showUpNextCountdown && nextTrack
                  ? `Daqui a ${countdownSecs}s vai tocar ${nextTrack.title}`
                  : 'Tocando agora'}
              </motion.span>
            </AnimatePresence>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onNavigate({ type: 'equalizer' })}
              className={`relative w-9 h-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                eqEnabled
                  ? 'bg-[#7C6CF6]/28 border-[#7C6CF6]/60 text-white'
                  : 'bg-black/28 border-white/[0.06] text-white/75 hover:text-white hover:bg-black/40'
              }`}
              aria-label="Abrir equalizador"
              title="Equalizador de áudio"
            >
              <BarChart2 className="w-4 h-4" />
              {eqEnabled && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#5EE0B5]" />
              )}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => onNavigate({ type: 'lyrics', trackId: track.id })}
              className="w-9 h-9 rounded-full bg-black/28 backdrop-blur-md border border-white/[0.06] flex items-center justify-center text-white/75 hover:text-white hover:bg-black/40 transition-colors"
              aria-label="Abrir letra da música"
              title="Letra sincronizada"
            >
              <AlignLeft className="w-4 h-4" />
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              onClick={() => {
                setAlbumMenuOpen((open) => !open);
                setTagViewOpen(false);
                setConfirmDelete(false);
              }}
              className={`w-9 h-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                albumMenuOpen
                  ? 'bg-[#7C6CF6]/30 border-[#7C6CF6]/60 text-white'
                  : 'bg-black/28 border-white/[0.06] text-white/75 hover:text-white hover:bg-black/40'
              }`}
              aria-label="Mais opções da faixa"
              title="Opções da faixa"
            >
              <MoreHorizontal className="w-4 h-4" />
            </motion.button>
          </div>
        </header>

        {/* Album Artwork Slot with Play/Pause Spring Scaling + Morph-to-Thumbnail Options Card */}
        <div className="my-4 w-full aspect-square relative">
          {!albumMenuOpen ? (
            <motion.button
              type="button"
              onClick={() => {
                setAlbumMenuOpen(true);
                setTagViewOpen(false);
                setConfirmDelete(false);
              }}
              animate={{
                scale: isPlaying ? 1 : 0.91,
              }}
              transition={{ type: 'spring', stiffness: 280, damping: 24 }}
              className="w-full h-full block text-left focus:outline-none"
              aria-label="Abrir opções da faixa"
            >
              <motion.div
                layoutId={`player-cover-${track.id}`}
                transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                className="w-full h-full rounded-[24px] overflow-hidden shadow-2xl shadow-black/60"
              >
                <CoverArt
                  src={track.coverUrl}
                  alt={track.title}
                  accentColor={track.accentColor}
                  sizeClass="w-full h-full"
                  roundedClass="rounded-[24px]"
                />
              </motion.div>
            </motion.button>
          ) : (
            <motion.div
              data-no-swipe="true"
              initial={{ opacity: 0.4 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}
              className="w-full h-full rounded-[24px] bg-black/52 backdrop-blur-xl border border-white/[0.09] p-4 flex flex-col justify-between overflow-y-auto no-scrollbar shadow-2xl shadow-black/60"
            >
              {/* Morphed Miniature Album Header */}
              <div className="flex items-center gap-3 pb-3 border-b border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setAlbumMenuOpen(false);
                    setTagViewOpen(false);
                    setConfirmDelete(false);
                  }}
                  className="shrink-0"
                  aria-label="Voltar capa ao tamanho normal"
                >
                  <motion.div
                    layoutId={`player-cover-${track.id}`}
                    transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                    className="w-14 h-14 rounded-xl overflow-hidden shadow-lg"
                  >
                    <CoverArt
                      src={track.coverUrl}
                      alt={track.title}
                      accentColor={track.accentColor}
                      sizeClass="w-14 h-14"
                      roundedClass="rounded-xl"
                    />
                  </motion.div>
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">{track.title}</p>
                  <p className="text-xs text-white/60 truncate">
                    {track.artist} · {track.album}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAlbumMenuOpen(false);
                    setTagViewOpen(false);
                    setConfirmDelete(false);
                  }}
                  className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 shrink-0"
                  aria-label="Fechar opções"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Action List OR Inline Tag Info Editor */}
              {!tagViewOpen ? (
                <div className="flex-1 flex flex-col justify-center gap-0.5 pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAlbumMenuOpen(false);
                      onNavigate({ type: 'track-stats', trackId: track.id });
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <Music2 className="w-4 h-4 text-[#9B8EFF] shrink-0" />
                    <span className="text-xs font-medium text-white/95 truncate">
                      Ir para a música
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAlbumMenuOpen(false);
                      onNavigate({ type: 'album-detail', albumId: track.albumId });
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <Disc3 className="w-4 h-4 text-[#7C6CF6] shrink-0" />
                    <span className="text-xs font-medium text-white/90 truncate">
                      Ir para o álbum
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAlbumMenuOpen(false);
                      onNavigate({ type: 'artist-detail', artistId: track.artistId });
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <User className="w-4 h-4 text-[#5EE0B5] shrink-0" />
                    <span className="text-xs font-medium text-white/90 truncate">
                      Ir para o artista
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleLike(track.id)}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Heart
                        className={`w-4 h-4 shrink-0 ${
                          track.liked ? 'text-[#E87564]' : 'text-white/75'
                        }`}
                        fill={track.liked ? 'currentColor' : 'none'}
                      />
                      <span className="text-xs font-medium text-white/90 truncate">
                        {track.liked ? 'Favoritada' : 'Favoritar'}
                      </span>
                    </span>
                    {track.liked && <Check className="w-3.5 h-3.5 text-[#5EE0B5] shrink-0" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => onTogglePlaylist(track.id)}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <ListPlus
                        className={`w-4 h-4 shrink-0 ${
                          inPlaylist ? 'text-[#5EE0B5]' : 'text-white/75'
                        }`}
                      />
                      <span className="text-xs font-medium text-white/90 truncate">
                        {inPlaylist ? 'Na lista de reprodução' : 'Adicionar à lista de reprodução'}
                      </span>
                    </span>
                    {inPlaylist && <Check className="w-3.5 h-3.5 text-[#5EE0B5] shrink-0" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setTagViewOpen(true)}
                    className="w-full flex items-center gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <Tag className="w-4 h-4 text-[#A598FF] shrink-0" />
                    <span className="text-xs font-medium text-white/90 truncate">
                      Informações de tag
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmDelete) {
                        setConfirmDelete(true);
                        return;
                      }
                      setAlbumMenuOpen(false);
                      onDeleteTrack(track.id);
                      if (queue.length <= 1) {
                        onNavigate({ type: 'library', initialTab: 'Músicas' });
                      }
                    }}
                    className={`w-full flex items-center gap-3 px-2.5 py-1.5 rounded-xl text-left transition-colors ${
                      confirmDelete
                        ? 'bg-[#E87564]/20 text-[#FF9B8C]'
                        : 'hover:bg-[#E87564]/15 text-[#E87564]'
                    }`}
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-medium truncate">
                      {confirmDelete ? 'Toque novamente para excluir' : 'Excluir música'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex-1 flex flex-col justify-between pt-2.5 gap-2">
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={tagTitle}
                        onChange={(e) => setTagTitle(e.target.value)}
                        placeholder="Título"
                        className="col-span-2 bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={tagArtist}
                        onChange={(e) => setTagArtist(e.target.value)}
                        placeholder="Artista"
                        className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={tagAlbum}
                        onChange={(e) => setTagAlbum(e.target.value)}
                        placeholder="Álbum"
                        className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={tagGenre}
                        onChange={(e) => setTagGenre(e.target.value)}
                        placeholder="Gênero"
                        className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
                      />
                      <input
                        type="number"
                        value={tagYear}
                        onChange={(e) => setTagYear(e.target.value)}
                        placeholder="Ano"
                        className="bg-white/[0.06] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:border-[#7C6CF6] focus:outline-none"
                      />
                    </div>
                    <p className="font-mono text-[10px] text-white/50 truncate pt-0.5">
                      {track.qualityLine} · {formatDuration(track.durationSec)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setTagViewOpen(false)}
                      className="px-3 py-1.5 rounded-full bg-white/[0.08] text-[11px] text-white/80 hover:text-white"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveInlineTags}
                      className="px-4 py-1.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-[11px] font-semibold text-white"
                    >
                      Salvar tags
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </div>

        {/* Track Title (clickable -> Song page) + Sleep Timer Moon */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'track-stats', trackId: track.id })}
              className="text-[22px] font-semibold tracking-tight text-white hover:text-[#A599FF] transition-colors truncate block max-w-full text-left"
              title="Abrir página da música"
            >
              {track.title}
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'artist-detail', artistId: track.artistId })}
              className="text-xs tracking-wide uppercase text-white/55 hover:text-white transition-colors truncate block max-w-full text-left mt-0.5"
            >
              {track.artist} · {track.album}
            </button>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.85, rotate: -14 }}
            transition={{ type: 'spring', stiffness: 460, damping: 22 }}
            onClick={cycleSleepTimer}
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 backdrop-blur-sm transition-colors ${
              sleepTimerMin
                ? 'bg-[#7C6CF6]/25 text-[#A599FF] border border-[#7C6CF6]/50'
                : 'bg-white/[0.06] text-white/70 hover:text-white hover:bg-white/[0.11]'
            }`}
            aria-label="Temporizador noturno"
            title={sleepTimerMin ? `Timer: ${sleepTimerMin} min` : 'Ativar timer de sono'}
          >
            {sleepTimerMin ? (
              <span className="font-mono text-[11px] font-semibold">{sleepTimerMin}m</span>
            ) : (
              <Moon className="w-4 h-4" fill="currentColor" />
            )}
          </motion.button>
        </div>

        {/* Bolder Scrubber & Monospace Timestamps */}
        <div className="mt-5 space-y-2">
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.5}
            value={currentTime}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Progresso da música"
            className="sounder-scrubber w-full"
            style={{
              background: `linear-gradient(to right, #FFFFFF ${progressPct}%, rgba(255,255,255,0.11) ${progressPct}%)`,
              borderRadius: '9999px',
              height: '7px',
            }}
          />
          <div className="flex items-center justify-between font-mono text-[11px] text-white/50 tabular-nums">
            <span>{formatDuration(currentTime)}</span>
            <span>{formatDuration(safeDuration)}</span>
          </div>
        </div>

        {/* Compact Interactive Tappable Info Pill with Bold Prefix */}
        <div className="flex justify-center mt-1.5">
          <button
            type="button"
            onClick={() => setInfoModeIdx((prev) => (prev + 1) % infoSlides.length)}
            className="max-w-full px-3 py-1 rounded-full bg-white/[0.045] hover:bg-white/[0.085] backdrop-blur-md border border-white/[0.05] active:scale-[0.98] transition-all"
            title="Toque para alternar informações da faixa"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={infoModeIdx}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.15 }}
                className="block font-mono text-[10px] text-white/65 tabular-nums truncate max-w-[276px]"
              >
                {activeInfoSlide.label && (
                  <strong className="font-bold text-white/95 mr-1">
                    {activeInfoSlide.label}
                  </strong>
                )}
                <span>{activeInfoSlide.text}</span>
              </motion.span>
            </AnimatePresence>
          </button>
        </div>

        {/* Subtle, Compact Diário Musical CTA */}
        <div className="mt-2.5 flex justify-center">
          <button
            type="button"
            onClick={openDiary}
            className="w-fit max-w-[228px] rounded-full border border-white/[0.08] hover:border-[#7C6CF6]/35 bg-white/[0.025] hover:bg-white/[0.06] backdrop-blur-xs px-3 py-1.5 flex items-center gap-1.5 text-left transition-all active:scale-[0.98] opacity-75 hover:opacity-100"
          >
            <Pencil className="w-3 h-3 text-[#9B8EFF]/75 shrink-0" />
            <span className="text-[10.5px] font-medium text-white/65 shrink-0">
              Diário Musical
            </span>
            <span className="text-[10px] text-white/25 shrink-0">·</span>
            <span className="text-[10px] text-white/40 truncate">
              O que te faz sentir?
            </span>
          </button>
        </div>

        {/* Primary Transport Row with tactile spring micro-interactions */}
        <div className="mt-4 flex items-center justify-between px-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.85 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            onClick={() => setQueueOpen(true)}
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] backdrop-blur-sm flex items-center justify-center text-white/70 hover:text-white transition-colors"
            aria-label="Abrir fila de reprodução"
          >
            <ListMusic className="w-4 h-4" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.84, x: -3 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            onClick={onPrev}
            className="p-2 text-[#2B2D3E] hover:text-white transition-colors"
            aria-label="Faixa anterior"
          >
            <Rewind className="w-9 h-9" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.07 }}
            whileTap={{ scale: 0.84 }}
            transition={{ type: 'spring', stiffness: 460, damping: 22 }}
            onClick={onTogglePlay}
            className="w-15 h-15 flex items-center justify-center text-white"
            aria-label={isPlaying ? 'Pausar' : 'Tocar'}
          >
            <motion.span
              key={isPlaying ? 'pause' : 'play'}
              initial={{ scale: 0.72, opacity: 0.45 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              className="inline-flex items-center justify-center"
            >
              {isPlaying ? (
                <Pause className="w-12 h-12" fill="currentColor" />
              ) : (
                <Play className="w-12 h-12 ml-1" fill="currentColor" />
              )}
            </motion.span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.84, x: 3 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            onClick={onNext}
            className="p-2 text-[#2B2D3E] hover:text-white transition-colors"
            aria-label="Próxima faixa"
          >
            <FastForward className="w-9 h-9" fill="currentColor" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.85, rotate: 12 }}
            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
            onClick={onToggleShuffle}
            className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
              shuffle
                ? 'bg-[#7C6CF6]/25 text-[#9C8FFF] border border-[#7C6CF6]/40'
                : 'bg-white/[0.06] text-white/70 hover:text-white hover:bg-white/[0.12]'
            }`}
            aria-label="Ordem aleatória"
          >
            <Shuffle className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      {/* DIÁRIO MUSICAL BOTTOM SHEET (Matching Player-1 & Player-2 screenshots) */}
      <AnimatePresence>
        {diaryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 bg-black/60 backdrop-blur-xs flex flex-col justify-end"
            onClick={() => setDiaryOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 290 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#0C0C13] border-t border-white/[0.08] rounded-t-[28px] px-5 pt-6 pb-24 space-y-5 max-h-[82%] overflow-y-auto"
            >
              {/* Header */}
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold text-white">Diário Musical</h2>
                {!diarySavedEntry ? (
                  <button
                    type="button"
                    onClick={handleSaveDiary}
                    className="text-base font-medium text-[#7C6CF6] hover:text-[#988BFF] transition-colors"
                  >
                    Guardar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDiaryOpen(false)}
                    className="text-sm font-medium text-[#7C6CF6] hover:text-white transition-colors"
                  >
                    Fechar
                  </button>
                )}
              </div>

              {!diarySavedEntry ? (
                <>
                  {/* Track Snippet Card */}
                  <div className="bg-[#14141E] border border-white/[0.05] rounded-2xl p-3.5 flex items-center gap-3.5">
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      className="w-10 h-10 rounded-full bg-[#0A0A10] flex items-center justify-center text-[#7C6CF6] shrink-0"
                      aria-label={isPlaying ? 'Pausar trecho' : 'Ouvir trecho'}
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4" fill="currentColor" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white uppercase truncate">
                        {track.title}
                      </p>
                      <p className="font-mono text-xs text-[#7E7F96] tabular-nums">
                        {formatDuration(currentTime)} - Agora
                      </p>
                    </div>
                  </div>

                  {/* Mood Chips */}
                  <div className="space-y-2.5">
                    <p className="text-sm text-[#8E8FA6]">Como te sentes?</p>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                      {MOOD_OPTIONS.map((mood) => {
                        const active = selectedMood === mood;
                        return (
                          <button
                            key={mood}
                            type="button"
                            onClick={() => setSelectedMood(mood)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-[#19182D] border border-[#7C6CF6] text-white'
                                : 'bg-[#151520] border border-transparent text-[#8E8FA6] hover:text-white'
                            }`}
                          >
                            {mood}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Note Textarea */}
                  <div className="space-y-2">
                    <label htmlFor="diary-note-input" className="text-sm text-[#8E8FA6] block">
                      Nota
                    </label>
                    <textarea
                      id="diary-note-input"
                      rows={5}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Escreve o que esta música te lembra ou faz sentir..."
                      className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none resize-none leading-relaxed"
                    />
                  </div>

                  {/* Private Checkbox */}
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={privateOnly}
                      onClick={() => setPrivateOnly((p) => !p)}
                      className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
                        privateOnly
                          ? 'bg-[#26234B] border-[#7C6CF6] text-[#7C6CF6]'
                          : 'bg-[#14141E] border-white/20 text-transparent'
                      }`}
                    >
                      <Check className="w-4 h-4" strokeWidth={3} />
                    </button>
                    <span className="text-sm text-[#8E8FA6]">Apenas para mim</span>
                  </label>
                </>
              ) : (
                /* Saved Confirmation State matching Player_-_Here_comes_the_sun-2_9ee04be5.png */
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-5"
                >
                  <div className="rounded-3xl bg-[#11241E] border border-[#2C7A61] px-6 py-8 flex flex-col items-center text-center">
                    <div className="w-16 h-16 rounded-full bg-[#1C3D33] flex items-center justify-center text-[#5EE0B5] mb-4">
                      <Check className="w-8 h-8" strokeWidth={3} />
                    </div>
                    <h3 className="text-xl font-semibold text-[#5EE0B5]">Nota guardada</h3>
                    <p className="text-xs text-[#8BA39B] mt-1.5">
                      Associada a {diarySavedEntry.trackTitle} -{' '}
                      {diarySavedEntry.timestampLabel.split(' - ')[0]}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-sm text-[#8E8FA6]">A tua nota</p>
                    <div className="bg-[#14141E] border border-white/[0.05] rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="px-3 py-0.5 rounded-full bg-[#221F3B] text-[#8F80FF] text-xs font-medium">
                          {diarySavedEntry.mood}
                        </span>
                        <span className="text-xs text-[#7E7F96]">Agora</span>
                      </div>
                      <p className="text-sm text-white leading-relaxed">{diarySavedEntry.note}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDiaryOpen(false);
                      onNavigate({ type: 'profile', initialTab: 'Diário' });
                    }}
                    className="w-full py-3.5 px-4 rounded-2xl bg-[#14141E] hover:bg-[#1C1C2A] border border-white/[0.05] flex items-center gap-3 text-sm text-[#9A9BB2] hover:text-white transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Ver todos os diários</span>
                  </button>
                </motion.div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Queue Drawer */}
      <AnimatePresence>
        {queueOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 bg-black/60 backdrop-blur-xs flex flex-col justify-end"
            onClick={() => setQueueOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 290 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#0F0F17] border-t border-white/[0.08] rounded-t-[28px] px-5 pt-5 pb-24 max-h-[70%] overflow-y-auto space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">A seguir na fila</h3>
                <button
                  type="button"
                  onClick={() => setQueueOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
                  aria-label="Fechar fila"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                {queue.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTrack(item);
                      setQueueOpen(false);
                    }}
                    className="w-full flex items-center gap-3 text-left"
                  >
                    <CoverArt
                      src={item.coverUrl}
                      alt={item.title}
                      sizeClass="w-10 h-10"
                      roundedClass="rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium truncate ${
                          item.id === track.id ? 'text-[#7C6CF6]' : 'text-white'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-[#7E7F96] truncate">{item.artist}</p>
                    </div>
                    <span className="font-mono text-xs text-[#7E7F96] tabular-nums">
                      {formatDuration(item.durationSec)}
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

interface LyricsScreenProps {
  track: Track;
  currentTime: number;
  onBack: () => void;
  onSeek: (sec: number) => void;
  onNavigate: (screen: AppScreen) => void;
  onSaveLyrics: (trackId: string, rawText: string) => void;
}

export function LyricsScreen({
  track,
  currentTime,
  onBack,
  onSeek,
  onNavigate,
  onSaveLyrics,
}: LyricsScreenProps) {
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(track.lyrics.map((l) => l.text).join('\n'));
  const lines = track.lyrics;

  let activeIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    if (currentTime >= lines[i].timeSec) {
      activeIndex = i;
    }
  }
  const displayActiveIdx =
    lines.length === 0 ? 0 : currentTime < 1 ? Math.min(2, lines.length - 1) : activeIndex;

  const handleSave = () => {
    onSaveLyrics(track.id, draftText);
    setEditing(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="px-5 pt-5 pb-40 space-y-6"
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white shrink-0"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-white truncate">{track.title}</h1>
            <p className="text-xs text-[#7E7F96] truncate">
              {track.artist} - {track.album}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setDraftText(track.lyrics.map((l) => l.text).join('\n'));
              setEditing((e) => !e);
            }}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Editar letra"
            title="Adicionar ou editar letra"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ type: 'track-stats', trackId: track.id })}
            className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2] hover:text-white"
            aria-label="Estatísticas da faixa"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {editing ? (
        <div className="space-y-4">
          <p className="text-xs text-[#8E8FA6]">
            Cole a letra abaixo (uma estrofe ou verso por linha) para sincronizar com a duração desta música.
          </p>
          <textarea
            rows={10}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Cole ou digite a letra da música aqui..."
            className="w-full rounded-2xl bg-[#13131C] border border-white/15 px-4 py-3.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none leading-relaxed"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 py-2 rounded-full bg-[#171722] text-xs text-[#9A9BB2] hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
            >
              Salvar letra
            </button>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <div className="bg-[#13131C] border border-white/[0.05] rounded-3xl p-7 text-center space-y-4 mt-8">
          <p className="text-base font-semibold text-white">Sem letra cadastrada</p>
          <p className="text-xs text-[#8E8FA6] leading-relaxed">
            Esta faixa local ainda não possui letra sincronizada. Você pode colar a letra para acompanhar durante a reprodução.
          </p>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="px-5 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-xs font-semibold text-white"
          >
            Adicionar letra
          </button>
        </div>
      ) : (
        <div className="space-y-6 pt-3">
          {lines.map((line, idx) => {
            const isActive = idx === displayActiveIdx;
            const nextTime = lines[idx + 1]?.timeSec ?? track.durationSec;
            const segLen = Math.max(1, nextTime - line.timeSec);
            const segProgress = isActive
              ? currentTime < 1
                ? 35
                : Math.min(100, Math.max(8, ((currentTime - line.timeSec) / segLen) * 100))
              : idx < displayActiveIdx
                ? 100
                : 0;

            return (
              <div key={`${line.timeSec}-${idx}`} className="space-y-5">
                <button
                  type="button"
                  onClick={() => onSeek(line.timeSec)}
                  className={`block w-full text-left text-[26px] leading-[1.28] tracking-tight transition-all duration-300 ${
                    isActive
                      ? 'text-white font-semibold'
                      : 'text-[#67687D] font-normal hover:text-[#9A9BB2]'
                  }`}
                >
                  {line.text}
                </button>

                {idx < lines.length - 1 && (
                  <div className="w-28 h-[3px] mx-auto rounded-full bg-white/[0.12] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isActive ? 'bg-white' : 'bg-white/20'
                      }`}
                      style={{ width: `${isActive ? segProgress : 0}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}
