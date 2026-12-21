import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  ChevronLeft,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BottomSheet } from '../components/AnimatedOverlays';
import { UnlimitedBadge } from '../components/UnlimitedPaywallModal';
import { triggerHaptic } from '../utils/haptics';
import { springSnappy } from '../utils/motion';
import { SegmentedPills } from '../components/ui/SounderUi';
import { optimizeCoverBlobToDataUrl } from '../audio/metadataParser';
import type { RewindPeriod } from '../analytics/rewindEngine';
import type { FullListeningStats } from '../analytics/statsEngine';
import { CoverArt } from '../components/CoverArt';
import { RewindShelf } from '../components/rewind/RewindShelf';
import { ProfileIllustration } from '../components/ProfileIllustration';
import { InsightCallout } from '../components/SounderCharts';
import {
  formatDuration,
  formatRelativeTimePt,
  toLocalDateKey,
  USER_PROFILE_DATA,
} from '../data/musicData';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';
import type { AppScreen, DiaryEntry, DiaryMood, ListeningEvent, Track } from '../types/music';

/* ============================================================================
 * 3. PROFILE SCREEN (Real Listening Events, Real Diary, Dynamic Memories)
 * ============================================================================ */
interface ProfileScreenProps {
  initialTab?: 'Histórico' | 'Diário' | 'Memórias';
  events: ListeningEvent[];
  diaryEntries: DiaryEntry[];
  tracks: Track[];
  stats: FullListeningStats;
  bannerUrl: string | null;
  onUpdateBannerUrl: (dataUrl: string) => void;
  onOpenRewind?: (period: RewindPeriod) => void;
  onSaveDiary: (entry: Omit<DiaryEntry, 'id'>) => void;
  onDeleteDiary: (entryId: string) => void;
  onBack: () => void;
  onPlayTrack: (track: Track) => void;
  onNavigate: (screen: AppScreen) => void;
  isUnlimited?: boolean;
}

export function ProfileScreen({
  initialTab = 'Diário',
  events,
  diaryEntries,
  tracks,
  stats,
  bannerUrl,
  onUpdateBannerUrl,
  onOpenRewind,
  onSaveDiary,
  onDeleteDiary,
  onBack,
  onPlayTrack,
  onNavigate,
  isUnlimited = false,
}: ProfileScreenProps) {
  const { tr } = useI18n();
  const [tab, setTab] = useState<'Histórico' | 'Diário' | 'Memórias'>(initialTab);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [diaryNote, setDiaryNote] = useState('');
  const [diaryMood, setDiaryMood] = useState<DiaryMood>('Nostálgico');
  const [diaryTrackId, setDiaryTrackId] = useState<string>(() => tracks[0]?.id ?? '');

  useBackHandler(composerOpen, () => setComposerOpen(false));

  const handleBannerChange = async (file: File) => {
    try {
      const optimized = await optimizeCoverBlobToDataUrl(file);
      if (optimized) {
        onUpdateBannerUrl(optimized);
        return;
      }
    } catch {
      // Fallback to FileReader below
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateBannerUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateDiaryNote = () => {
    const clean = diaryNote.trim();
    if (!clean) return;
    const chosen = tracks.find((t) => t.id === diaryTrackId) ?? tracks[0];
    const now = new Date();
    const hourStr = `${String(now.getHours()).padStart(2, '0')}h`;
    onSaveDiary({
      trackId: chosen?.id ?? '',
      trackTitle: chosen?.title ?? tr('Nota livre', 'Free note'),
      timestampLabel: tr('0:00 - Agora', '0:00 - Now'),
      createdAtLabel: tr(`Hoje - ${hourStr}`, `Today - ${hourStr}`),
      mood: diaryMood,
      note: clean,
      privateOnly: true,
    });
    setDiaryNote('');
    setComposerOpen(false);
  };

  const { todayEvents, yesterdayEvents, olderEvents } = useMemo(() => {
    const now = new Date();
    const todayKey = toLocalDateKey(now);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yesterday);

    const today: ListeningEvent[] = [];
    const yest: ListeningEvent[] = [];
    const older: ListeningEvent[] = [];

    events.forEach((ev) => {
      const k = toLocalDateKey(new Date(ev.playedAtIso));
      if (k === todayKey) today.push(ev);
      else if (k === yesterdayKey) yest.push(ev);
      else older.push(ev);
    });
    return { todayEvents: today, yesterdayEvents: yest, olderEvents: older };
  }, [events]);

  const historyInsight = useMemo(() => {
    if (events.length === 0) {
      return tr(
        'Assim que você ouvir suas primeiras músicas importadas, seu histórico e padrões diários aparecem aqui.',
        'As soon as you play your imported tracks, your listening history and daily patterns will appear here.'
      );
    }
    if (todayEvents.length > 0 && stats.peakHour !== null) {
      const hFmt = String(stats.peakHour).padStart(2, '0');
      return tr(
        `Você ouviu ${todayEvents.length} ${
          todayEvents.length === 1 ? 'música' : 'músicas'
        } hoje — seu horário mais forte continua próximo das ${hFmt}h.`,
        `You played ${todayEvents.length} ${
          todayEvents.length === 1 ? 'song' : 'songs'
        } today — your peak listening hour remains around ${hFmt}h.`
      );
    }
    return tr(
      `Já são ${stats.totalPlays} reproduções registradas em ${stats.uniqueTracksPlayed} faixas distintas da sua coleção.`,
      `${stats.totalPlays} plays recorded across ${stats.uniqueTracksPlayed} distinct tracks in your collection.`
    );
  }, [events.length, todayEvents.length, stats.peakHour, stats.totalPlays, stats.uniqueTracksPlayed, tr]);

  const dynamicMemories = useMemo(() => {
    const items: Array<{ title: string; desc: string; track: Track | null }> = [];
    if (stats.obsessedTrack) {
      items.push({
        title: tr('Faixa Inseparável', 'On-Repeat Obsession'),
        desc: tr(
          `"${stats.obsessedTrack.title}" de ${stats.obsessedTrack.artist} lidera sua biblioteca com ${stats.obsessedTrack.plays} ${
            stats.obsessedTrack.plays === 1 ? 'reprodução' : 'reproduções'
          }.`,
          `"${stats.obsessedTrack.title}" by ${stats.obsessedTrack.artist} leads your library with ${stats.obsessedTrack.plays} ${
            stats.obsessedTrack.plays === 1 ? 'play' : 'plays'
          }.`
        ),
        track: stats.obsessedTrack,
      });
    }
    if (stats.peakHour !== null) {
      const hFmt = `${String(stats.peakHour).padStart(2, '0')}h`;
      items.push({
        title:
          stats.peakHour >= 19 || stats.peakHour <= 4
            ? tr('Ritual Noturno', 'Night Ritual')
            : tr('Pulso do Dia', 'Daily Pulse'),
        desc: tr(
          `Seu pico real de audição acontece às ${hFmt}, com média de ${stats.avgTracksPerDay} ${
            stats.avgTracksPerDay === 1 ? 'faixa' : 'faixas'
          } por dia ativo.`,
          `Your real listening peak happens at ${hFmt}, averaging ${stats.avgTracksPerDay} ${
            stats.avgTracksPerDay === 1 ? 'track' : 'tracks'
          } per active day.`
        ),
        track: stats.topTracks[0] ?? null,
      });
    }
    if (stats.favoriteEra !== 'Sem era' && stats.favoriteEra !== 'No era') {
      items.push({
        title: tr(`Estante dos ${stats.favoriteEra}`, `${stats.favoriteEra} Shelf`),
        desc: tr(
          `Os ${stats.favoriteEra} dominam o seu acervo atual, guiando o clima da sua escuta.`,
          `The ${stats.favoriteEra} dominate your current collection, shaping your listening vibe.`
        ),
        track: stats.topTracks[1] ?? stats.topTracks[0] ?? null,
      });
    }
    return items;
  }, [stats, tr]);

  const moodBadgeStyle = (mood: DiaryEntry['mood'], index: number) => {
    if (mood === 'Nostálgico') return 'bg-white/[0.10] text-zinc-200';
    if (mood === 'Calmo') {
      return index % 2 === 1
        ? 'bg-[#2C1A1C] text-[#DC6D64]'
        : 'bg-[#152B26] text-[#58CFAF]';
    }
    if (mood === 'Melancólico') return 'bg-[#2C1A1C] text-[#DC6D64]';
    return 'bg-[#1F1D3A] text-[#9C8EFF]';
  };

  const moodLabelPt = (mood: DiaryEntry['mood']) => {
    if (mood === 'Nostálgico') return tr('Nostalgia', 'Nostalgia');
    if (mood === 'Calmo') return tr('Calmo', 'Calm');
    if (mood === 'Melancólico') return tr('Melancólico', 'Melancholic');
    if (mood === 'Energético') return tr('Energético', 'Energetic');
    return mood;
  };

  const renderEventRow = (ev: ListeningEvent) => {
    const match = tracks.find((t) => t.id === ev.trackId);
    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => match && onPlayTrack(match)}
        className="w-full flex items-center gap-3 text-left group"
      >
        <CoverArt
          src={match?.coverUrl ?? ''}
          alt={ev.title}
          accentColor={match?.accentColor}
          sizeClass="w-11 h-11"
          roundedClass="rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white group-hover:text-zinc-300 truncate">
            {ev.title}
          </p>
          <p className="text-xs text-[#9A9BB2] truncate">
            {ev.artist} · {ev.album}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="font-mono text-[11px] text-[#9A9BB2] tabular-nums">
            {formatDuration(ev.durationSec)}
          </p>
          <p className="text-[11px] text-[#5F6075]">{formatRelativeTimePt(ev.playedAtIso)}</p>
        </div>
      </button>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-40 space-y-6"
    >
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
          aria-label="Voltar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h1 className="text-xl font-semibold tracking-wide text-white uppercase">PERFIL</h1>
        {isUnlimited && <UnlimitedBadge compact />}
      </header>

      <input
        ref={bannerInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleBannerChange(f);
          e.target.value = '';
        }}
      />

      {/* Clean Rounded Profile Banner with Illustration */}
      <div
        className={`relative w-full h-[192px] rounded-[24px] overflow-hidden bg-[#141418] ${
          isUnlimited ? 'ring-2 ring-white/30' : ''
        }`}
      >
        {bannerUrl ? (
          <img
            key={bannerUrl.slice(0, 64)}
            src={bannerUrl}
            alt={USER_PROFILE_DATA.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <ProfileIllustration className="w-full h-full object-cover" />
        )}
        <button
          type="button"
          onClick={() => bannerInputRef.current?.click()}
          className="cover-glass-chip absolute top-3 right-3 w-8 h-8 rounded-full border border-white/15 flex items-center justify-center text-white/85 hover:text-white active:scale-95 transition-colors"
          aria-label="Alterar imagem de capa do perfil"
          title="Alterar imagem do perfil"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>
      </div>

      {onOpenRewind && <RewindShelf tracks={tracks} onOpen={onOpenRewind} />}

      <SegmentedPills
        id="profile-tabs"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'Histórico', label: tr('Histórico', 'History') },
          { value: 'Diário', label: tr('Diário', 'Diary') },
          { value: 'Memórias', label: tr('Memórias', 'Memories') },
        ]}
      />

      {tab === 'Histórico' && (
        <div className="space-y-6">
          {events.length === 0 ? (
            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-medium text-white">
                {tr('Nenhuma reprodução registrada', 'No plays recorded')}
              </p>
              <p className="text-xs text-[#8E8FA6]">
                {tr(
                  'Reproduza suas músicas até atingir a porcentagem configurada nas Definições (padrão 90%) para registrar aqui.',
                  'Listen to your songs until reaching the threshold configured in Settings (default 90%) to record them here.'
                )}
              </p>
            </div>
          ) : (
            <>
              {todayEvents.length > 0 && (
                <section className="space-y-3">
                  <h2 className="ui-section-title">
                    {tr('HOJE', 'TODAY')}
                  </h2>
                  <div className="space-y-3">{todayEvents.slice(0, 12).map(renderEventRow)}</div>
                </section>
              )}

              {yesterdayEvents.length > 0 && (
                <section className="space-y-3">
                  <h2 className="ui-section-title">
                    {tr('ONTEM', 'YESTERDAY')}
                  </h2>
                  <div className="space-y-3">
                    {yesterdayEvents.slice(0, 12).map(renderEventRow)}
                  </div>
                </section>
              )}

              {olderEvents.length > 0 && (
                <section className="space-y-3">
                  <h2 className="ui-section-title">
                    {tr('ANTERIORES', 'EARLIER')}
                  </h2>
                  <div className="space-y-3">{olderEvents.slice(0, 12).map(renderEventRow)}</div>
                </section>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => onNavigate({ type: 'stats-overview' })}
            className="w-full py-2.5 rounded-full bg-[#151520] hover:bg-[#1E1E2E] text-xs text-[#9A9BB2] hover:text-white transition-colors"
          >
            {tr('Ver estatísticas completas', 'View full statistics')}
          </button>

          <InsightCallout text={historyInsight} />
        </div>
      )}

      {tab === 'Diário' && (
        <div className="space-y-4">
          {diaryEntries.length === 0 ? (
            <div className="bg-[#12131B] border border-white/[0.05] rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm font-medium text-white">
                {tr('Seu Diário Musical está vazio', 'Your Music Diary is empty')}
              </p>
              <p className="text-xs text-[#8E8FA6] leading-relaxed">
                {tr(
                  'Registre o que uma música te fez sentir enquanto ouve no Player ou escreva uma nota agora.',
                  'Capture how a song makes you feel while listening in the Player or write a note now.'
                )}
              </p>
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="mono-cta inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Escrever primeira nota', 'Write first note')}</span>
              </button>
            </div>
          ) : (
            <>
              {diaryEntries.map((entry, idx) => {
                const matchedTrack = tracks.find((t) => t.id === entry.trackId);
                return (
                  <div
                    key={entry.id}
                    className="liquid-glass-surface rounded-[20px] p-4.5 space-y-3.5 relative group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-3.5 py-1 rounded-full text-xs font-medium ${moodBadgeStyle(
                          entry.mood,
                          idx
                        )}`}
                      >
                        {moodLabelPt(entry.mood)}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[#8E8FA6]">{entry.createdAtLabel}</span>
                        <button
                          type="button"
                          onClick={() => onDeleteDiary(entry.id)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-zinc-500 hover:text-white transition-opacity"
                          aria-label="Excluir nota"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[14px] text-[#B4B5C8] leading-relaxed">{entry.note}</p>

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => matchedTrack && onPlayTrack(matchedTrack)}
                        className="w-10 h-10 rounded-full bg-white/[0.1] flex items-center justify-center text-white hover:bg-white hover:text-black transition-colors shrink-0 active:scale-95"
                        aria-label={`Tocar ${entry.trackTitle}`}
                      >
                        <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          matchedTrack &&
                          onNavigate({ type: 'track-stats', trackId: matchedTrack.id })
                        }
                        className="flex items-baseline gap-2.5 min-w-0 text-left hover:underline"
                      >
                        <span className="text-sm font-medium text-[#C8C9DA] uppercase truncate">
                          {entry.trackTitle}
                        </span>
                        <span className="font-mono text-xs text-[#8E8FA6] whitespace-nowrap shrink-0">
                          {entry.timestampLabel}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="w-full py-3 rounded-full bg-[#141418] hover:bg-[#1E1E24] border border-white/[0.08] text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Nova entrada no diário', 'New diary entry')}</span>
              </button>
            </>
          )}

          <BottomSheet
            open={composerOpen}
            onClose={() => setComposerOpen(false)}
            ariaLabel={tr('Diário Musical', 'Music Diary')}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">
                  {tr('Diário Musical', 'Music Diary')}
                </h3>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={springSnappy}
                  onClick={() => {
                    triggerHaptic('light');
                    setComposerOpen(false);
                  }}
                  className="liquid-glass-surface cover-accent-icon w-8 h-8 rounded-full flex items-center justify-center"
                  aria-label={tr('Fechar', 'Close')}
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>

              <SegmentedPills
                id="diary-mood"
                size="sm"
                value={diaryMood}
                onChange={setDiaryMood}
                options={(['Nostálgico', 'Calmo', 'Melancólico', 'Energético'] as DiaryMood[]).map(
                  (m) => ({ value: m, label: moodLabelPt(m) })
                )}
              />

              {tracks.length > 0 && (
                <div>
                  <label className="text-[11px] text-[#8E8FA6] block mb-1">
                    {tr('Música', 'Song')}
                  </label>
                  <select
                    value={diaryTrackId}
                    onChange={(e) => setDiaryTrackId(e.target.value)}
                    className="w-full bg-[#0C0C0F] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
                  >
                    {tracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} — {t.artist}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <textarea
                rows={3}
                value={diaryNote}
                onChange={(e) => setDiaryNote(e.target.value)}
                placeholder={tr(
                  'Esta música faz-me lembrar...',
                  'This song reminds me of...'
                )}
                className="w-full bg-[#0C0C0F] border border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none resize-none"
              />

              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={springSnappy}
                onClick={() => {
                  triggerHaptic('success');
                  handleCreateDiaryNote();
                }}
                disabled={!diaryNote.trim()}
                className="w-full py-2.5 rounded-full mono-cta disabled:opacity-40 text-xs font-semibold"
              >
                {tr('Salvar no Diário', 'Save to Diary')}
              </motion.button>
            </div>
          </BottomSheet>
        </div>
      )}

      {tab === 'Memórias' && (
        <div className="space-y-3.5">
          {dynamicMemories.length === 0 ? (
            <div className="liquid-glass-surface rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-medium text-white">
                {tr('Sem memórias formadas ainda', 'No memories formed yet')}
              </p>
              <p className="text-xs text-[#8E8FA6]">
                {tr(
                  'Conforme você escuta suas músicas, o Sounder cria marcos reais sobre seus hábitos.',
                  'As you listen to your songs, Sounder creates real milestones about your habits.'
                )}
              </p>
            </div>
          ) : (
            dynamicMemories.map((mem) => (
              <button
                key={mem.title}
                type="button"
                onClick={() => mem.track && onPlayTrack(mem.track)}
                className="w-full liquid-glass-surface hover:border-white/25 rounded-2xl p-4 text-left flex items-center gap-3.5 transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-white/[0.1] flex items-center justify-center text-white shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">{mem.title}</p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5 leading-relaxed">{mem.desc}</p>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </motion.div>
  );
}
