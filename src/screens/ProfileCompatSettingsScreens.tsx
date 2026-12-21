import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { setUserName, useUserName } from '../utils/userName';
import {
  AlertCircle,
  Bluetooth,
  Bug,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Download,
  EyeOff,
  FastForward,
  FileUp,
  Filter,
  Folder,
  FolderSearch,
  FolderUp,
  Globe,
  Smile,
  Lightbulb,
  Lock,
  MessageSquarePlus,
  Moon,
  Disc3,
  Tag,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  X,
} from 'lucide-react';
import type { BillingState } from '../audio/billingService';
import { BottomSheet } from '../components/AnimatedOverlays';
import { UnlimitedBadge } from '../components/UnlimitedPaywallModal';
import { setHapticsEnabled, triggerHaptic } from '../utils/haptics';
import {
  LIBRARY_FORMATS,
  libraryFormatLabel,
  trackLibraryFormat,
  type LibraryFormat,
} from '../audio/trackFormat';
import { springSnappy } from '../utils/motion';
import { ActiveIndicator, Reveal, SegmentedPills } from '../components/ui/SounderUi';
import {
  validateStatsBackupJson,
  type SounderStatsBackup,
  type StatsBackupPreview,
} from '../analytics/statsBackup';
import { optimizeCoverBlobToDataUrl } from '../audio/metadataParser';
import {
  isNativeAndroidApp,
  pickAndScanFolderNative,
  requestAllFilesAccessNative,
  scanDirectPathNative,
} from '../audio/nativeBridge';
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
import type {
  AppScreen,
  AppSettings,
  DiaryEntry,
  DiaryMood,
  ListeningEvent,
  Track,
} from '../types/music';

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

/* ============================================================================
 * 4. SETTINGS SCREEN (Real Library Import + Stats Reset)
 * ============================================================================ */
const BLACKLIST_FOLDER_PRESETS = [
  'WhatsApp Audio',
  'Recordings',
  'Notifications',
  'Ringtones',
  'Alarms',
  'Voice Recorder',
];

const SHORT_AUDIO_OPTIONS = [
  { label: 'Desativado', sec: 0 },
  { label: '< 15s', sec: 15 },
  { label: '< 30s', sec: 30 },
  { label: '< 60s', sec: 60 },
];

interface SettingsScreenProps {
  settings: AppSettings;
  songCount: number;
  availableFolders: Array<{ name: string; count: number }>;
  /** Whole library, before filters (for the per-format counts) */
  tracks: Track[];
  hiddenByFilterCount: number;
  playsCount: number;
  diaryCount: number;
  incompleteMetaCount: number;
  metadataScanStatus: {
    running: boolean;
    done: number;
    total: number;
    updated: number;
    finishedMessage?: string;
  };
  onBack: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
  onEnrichMissingMetadata: () => void;
  onExportStatsBackup: () => Promise<{ saved: boolean; cancelled?: boolean; filename: string }>;
  onImportStatsBackup: (backup: SounderStatsBackup) => void;
  onClearStats: () => void;
  onOpenOnboarding: () => void;
  onOpenAudioPipeline?: () => void;
  billing?: BillingState;
  onOpenPaywall?: () => void;
}

/** "Como te chamamos?": the name used in greetings and small notes around the app */
function UserNameSetting() {
  const { tr } = useI18n();
  const name = useUserName();
  const [draft, setDraft] = useState(name);
  const dirty = draft.trim() !== name;
  return (
    <form
      className="liquid-glass-surface rounded-2xl p-4 flex items-center gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        setUserName(draft);
        triggerHaptic('success');
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
        <Smile className="w-4 h-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-white">{tr('Como te chamamos', 'What we call you')}</p>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={24}
          enterKeyHint="done"
          autoComplete="given-name"
          placeholder={tr('Seu nome ou apelido', 'Your name or nickname')}
          className="mt-0.5 w-full bg-transparent text-xs text-[#9A9BB2] placeholder:text-[#8E8FA6] focus:outline-none focus:text-white"
        />
      </div>
      {dirty && (
        <button type="submit" className="mono-cta h-8 px-3.5 rounded-full text-[12.5px] font-semibold shrink-0">
          {tr('Salvar', 'Save')}
        </button>
      )}
    </form>
  );
}

export function SettingsScreen({
  settings,
  songCount,
  availableFolders,
  tracks: libraryTracks,
  hiddenByFilterCount,
  playsCount,
  diaryCount,
  incompleteMetaCount,
  metadataScanStatus,
  onBack,
  onUpdateSettings,
  onTriggerImportFiles,
  onTriggerImportFolder,
  onEnrichMissingMetadata,
  onExportStatsBackup,
  onImportStatsBackup,
  onClearStats,
  onOpenOnboarding,
  onOpenAudioPipeline,
  billing,
  onOpenPaywall,
}: SettingsScreenProps) {
  const { tr } = useI18n();
  const [scanning, setScanning] = useState(false);
  const [scanDone, setScanDone] = useState(false);
  const [clearedToast, setClearedToast] = useState(false);
  const [confirmClearStatsOpen, setConfirmClearStatsOpen] = useState(false);
  const [showBlacklistManager, setShowBlacklistManager] = useState(false);
  const [customIgnoredFolder, setCustomIgnoredFolder] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackKind, setFeedbackKind] = useState<'bug' | 'suggestion'>('bug');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackCopied, setFeedbackCopied] = useState(false);
  const [showAndroidPathPanel, setShowAndroidPathPanel] = useState(false);
  const [androidFolderPath, setAndroidFolderPath] = useState('Android/data/com.symfonium.app');
  const [androidPathBusy, setAndroidPathBusy] = useState(false);
  const [androidPathStatus, setAndroidPathStatus] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  useBackHandler(feedbackOpen, () => setFeedbackOpen(false));
  useBackHandler(confirmClearStatsOpen, () => setConfirmClearStatsOpen(false));

  const isNative = isNativeAndroidApp();

  const handleScanDirectAndroidPath = async () => {
    const clean = androidFolderPath.trim();
    if (!clean) return;
    setAndroidPathBusy(true);
    setAndroidPathStatus(null);
    try {
      let res = await scanDirectPathNative(clean);
      if (res?.needsAllFilesPermission) {
        const granted = await requestAllFilesAccessNative();
        if (!granted) {
          setAndroidPathStatus({
            tone: 'warn',
            text:
              settings.language === 'en'
                ? 'Allow Sounder Music to access music and audio, then try again.'
                : 'Permita que o Sounder Music acesse músicas e áudio e tente novamente.',
          });
          return;
        }
        res = await scanDirectPathNative(clean);
      }

      if (res?.started) {
        setAndroidPathStatus({
          tone: 'ok',
          text:
            settings.language === 'en'
              ? `Scanning ${res.resolvedPath ?? clean}...`
              : `Escaneando ${res.resolvedPath ?? clean}...`,
        });
      } else if (res?.blockedByScopedStorage) {
        setAndroidPathStatus({
          tone: 'err',
          text:
            settings.language === 'en'
              ? 'Android 13+ blocks direct reads inside Android/data for other apps. Try "Open picker in folder" below or move/copy the music to Music/ or Download/.'
              : 'O Android 13+ bloqueia leitura direta em Android/data por outros apps. Tente "Abrir seletor nessa pasta" abaixo ou copie as músicas para Music/ ou Download/.',
        });
      } else if (res?.notFound) {
        setAndroidPathStatus({
          tone: 'warn',
          text:
            settings.language === 'en'
              ? `Folder not found: ${res.resolvedPath ?? clean}`
              : `Pasta não encontrada: ${res.resolvedPath ?? clean}`,
        });
      }
    } finally {
      setAndroidPathBusy(false);
    }
  };

  const handleOpenPickerAtAndroidPath = async () => {
    const clean = androidFolderPath.trim();
    setAndroidPathBusy(true);
    setAndroidPathStatus(null);
    try {
      const res = await pickAndScanFolderNative(clean || undefined);
      if (res?.started) {
        setAndroidPathStatus({
          tone: 'ok',
          text:
            settings.language === 'en'
              ? 'Folder selected! Importing tracks...'
              : 'Pasta selecionada! Importando faixas...',
        });
      }
    } finally {
      setAndroidPathBusy(false);
    }
  };

  const buildFeedbackReport = () => {
    const typeLabel = feedbackKind === 'bug' ? 'Bug' : 'Sugestão / Suggestion';
    return [
      `Tipo: ${typeLabel}`,
      `App: Sounder Music v1.0`,
      `Tema: ${settings.theme ?? 'dark'} | Idioma: ${settings.language ?? 'pt'}`,
      `Biblioteca: ${songCount} músicas | ${playsCount} plays`,
      '',
      feedbackMessage.trim() || '(sem descrição adicional)',
    ].join('\n');
  };

  const ignoredFolders = settings.ignoredFolders ?? [];
  const minTrackDurationSec = settings.minTrackDurationSec ?? 0;

  const excludedFormats = settings.excludedFormats ?? [];
  const formatCounts = useMemo(() => {
    const counts = new Map<LibraryFormat, number>();
    for (const t of libraryTracks) {
      const f = trackLibraryFormat(t);
      counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    return LIBRARY_FORMATS.filter((f) => (counts.get(f) ?? 0) > 0 || excludedFormats.includes(f)).map(
      (f) => ({ format: f, count: counts.get(f) ?? 0 })
    );
  }, [libraryTracks, excludedFormats]);
  const toggleExcludedFormat = (format: LibraryFormat) => {
    triggerHaptic('selection');
    const next = excludedFormats.includes(format)
      ? excludedFormats.filter((f) => f !== format)
      : [...excludedFormats, format];
    onUpdateSettings({ excludedFormats: next });
  };
  const isFolderIgnored = (name: string) => {
    const norm = name.trim().toLowerCase();
    return ignoredFolders.some((f) => f.trim().toLowerCase() === norm);
  };

  const toggleIgnoredFolder = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    const exists = ignoredFolders.some((f) => f.trim().toLowerCase() === norm);
    const next = exists
      ? ignoredFolders.filter((f) => f.trim().toLowerCase() !== norm)
      : [...ignoredFolders, clean];
    onUpdateSettings({ ignoredFolders: next });
  };

  const handleAddCustomIgnoredFolder = () => {
    const clean = customIgnoredFolder.trim();
    if (!clean) return;
    if (!isFolderIgnored(clean)) {
      onUpdateSettings({ ignoredFolders: [...ignoredFolders, clean] });
    }
    setCustomIgnoredFolder('');
  };

  const customOnlyIgnoredFolders = useMemo(() => {
    const known = new Set<string>([
      ...BLACKLIST_FOLDER_PRESETS.map((p) => p.toLowerCase()),
      ...availableFolders.map((f) => f.name.toLowerCase()),
    ]);
    return ignoredFolders.filter((f) => !known.has(f.trim().toLowerCase()));
  }, [ignoredFolders, availableFolders]);

  // Backup & Restore state
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    filename: string;
    backup: SounderStatsBackup;
    preview: StatsBackupPreview;
  } | null>(null);

  useBackHandler(Boolean(pendingRestore), () => setPendingRestore(null));

  const handleExportClick = async () => {
    try {
      const res = await onExportStatsBackup();
      if (res.cancelled) return;
      if (res.saved) {
        setBackupNotice({
          kind: 'success',
          message: `Backup salvo com sucesso: ${res.filename}`,
        });
        window.setTimeout(() => setBackupNotice(null), 4500);
      } else {
        setBackupNotice({
          kind: 'error',
          message: 'Não foi possível salvar o arquivo de backup.',
        });
      }
    } catch {
      setBackupNotice({
        kind: 'error',
        message: 'Não foi possível gerar o arquivo de backup.',
      });
    }
  };

  const handleBackupFileSelected = async (file: File) => {
    setBackupNotice(null);
    if (file.size > 25 * 1024 * 1024) {
      setBackupNotice({
        kind: 'error',
        message: 'Arquivo muito grande (máximo 25 MB). Selecione um backup JSON válido.',
      });
      return;
    }
    try {
      const rawText = await file.text();
      const result = validateStatsBackupJson(rawText);
      if (!result.ok) {
        setBackupNotice({ kind: 'error', message: result.error });
        return;
      }
      setPendingRestore({
        filename: file.name,
        backup: result.backup,
        preview: result.preview,
      });
    } catch {
      setBackupNotice({
        kind: 'error',
        message: 'Erro ao ler o arquivo selecionado. Verifique as permissões e tente novamente.',
      });
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    onImportStatsBackup(pendingRestore.backup);
    const restoredPlays = pendingRestore.preview.totalEvents;
    setPendingRestore(null);
    setBackupNotice({
      kind: 'success',
      message: `Backup aplicado com sucesso (${restoredPlays} ${
        restoredPlays === 1 ? 'reprodução restaurada' : 'reproduções restauradas'
      }).`,
    });
    window.setTimeout(() => setBackupNotice(null), 4500);
  };

  const handleRefreshLibrary = () => {
    setScanning(true);
    setScanDone(false);
    window.setTimeout(() => {
      setScanning(false);
      setScanDone(true);
      window.setTimeout(() => setScanDone(false), 2000);
    }, 650);
  };

  // Player customization lives on its own page inside Settings
  const coverShape = settings.playerCoverShape ?? 'soft';
  const playerBg = settings.playerBackground ?? 'artwork';
  const playerTimeline = settings.playerTimeline ?? 'regular';
  const playerSummary = [
    { square: tr('Bordas retas', 'Square corners'), soft: tr('Bordas suaves', 'Soft corners'), round: tr('Bordas redondas', 'Round corners') }[coverShape],
    { artwork: tr('fundo da capa', 'artwork background'), gradient: tr('gradiente', 'gradient'), solid: tr('cor sólida', 'solid color') }[playerBg],
    { thin: tr('barra fina', 'thin bar'), regular: tr('barra padrão', 'regular bar'), thick: tr('barra grossa', 'thick bar'), wave: tr('barra em ondas', 'wave bar') }[playerTimeline],
  ].join(' · ');
  const [playerPageOpen, setPlayerPageOpen] = useState(false);
  const settingsRootRef = useRef<HTMLDivElement | null>(null);
  const settingsScrollTopRef = useRef(0);
  const scrollHost = () => settingsRootRef.current?.closest<HTMLElement>('.screen-scroll') ?? null;
  const openPlayerPage = () => {
    settingsScrollTopRef.current = scrollHost()?.scrollTop ?? 0;
    setPlayerPageOpen(true);
  };
  const closePlayerPage = () => setPlayerPageOpen(false);
  useBackHandler(playerPageOpen, closePlayerPage);
  // Sub-page starts at the top; going back returns to where Settings was
  useLayoutEffect(() => {
    const host = scrollHost();
    if (host) host.scrollTop = playerPageOpen ? 0 : settingsScrollTopRef.current;
  }, [playerPageOpen]);

  if (playerPageOpen) {
    const previewRadius = { square: 6, soft: 24, round: 44 }[coverShape] * 0.5;
    return (
      <motion.div
        ref={settingsRootRef}
        key="settings-player"
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 38 }}
        className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-6"
      >
        <header className="flex items-center gap-3">
          <button
            type="button"
            onClick={closePlayerPage}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
            aria-label={tr('Voltar', 'Back')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h1 className="text-xl font-semibold tracking-wide text-white uppercase">
            {tr('Player', 'Player')}
          </h1>
        </header>

        {/* Live preview of the Now Playing look */}
        <div
          className="relative overflow-hidden rounded-3xl p-5 flex items-center gap-4"
          style={{
            background:
              playerBg === 'solid'
                ? 'rgb(52, 40, 58)'
                : playerBg === 'gradient'
                  ? 'linear-gradient(160deg, rgb(92, 62, 104), rgb(28, 22, 40))'
                  : 'radial-gradient(circle at 25% 20%, rgba(214, 120, 160, 0.55), transparent 60%), radial-gradient(circle at 80% 90%, rgba(90, 120, 220, 0.5), transparent 55%), rgb(30, 24, 40)',
          }}
        >
          <div
            className="w-[88px] h-[88px] shrink-0 shadow-[0_10px_30px_rgba(0,0,0,0.35)] transition-[border-radius] duration-300"
            style={{
              borderRadius: previewRadius,
              background: 'linear-gradient(135deg, rgb(236, 150, 120), rgb(150, 70, 140) 55%, rgb(60, 60, 150))',
            }}
          />
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <p className="text-sm font-semibold text-white truncate">{tr('Prévia', 'Preview')}</p>
              <p className="text-xs text-white/60 truncate">{tr('Como o player vai ficar', 'How the player will look')}</p>
            </div>
            <svg viewBox="0 0 200 16" className="w-full h-4 overflow-visible" aria-hidden="true">
              {playerTimeline === 'wave' ? (
                <path
                  d={`M2 8 ${Array.from({ length: 24 }, (_, i) => `Q ${2 + i * 5 + 2.5} ${i % 2 ? 11 : 5} ${2 + (i + 1) * 5} 8`).join(' ')}`}
                  fill="none"
                  stroke="white"
                  strokeWidth={2.6}
                  strokeLinecap="round"
                />
              ) : (
                <line x1="2" y1="8" x2="122" y2="8" stroke="white" strokeLinecap="round"
                  strokeWidth={playerTimeline === 'thin' ? 2.2 : playerTimeline === 'thick' ? 5.6 : 3.4} />
              )}
              <line x1="122" y1="8" x2="198" y2="8" stroke="rgba(255,255,255,0.28)" strokeLinecap="round"
                strokeWidth={playerTimeline === 'thin' ? 2.2 : playerTimeline === 'thick' ? 5.6 : playerTimeline === 'wave' ? 2.6 : 3.4} />
              <circle cx="122" cy="8" r={playerTimeline === 'thick' ? 6 : playerTimeline === 'thin' ? 4 : 5} fill="white" />
            </svg>
          </div>
        </div>

        <div className="liquid-glass-surface rounded-2xl p-4 space-y-4">          {(
            [
              {
                key: 'playerCoverShape',
                title: tr('Bordas da capa', 'Artwork corners'),
                value: settings.playerCoverShape ?? 'soft',
                options: [
                  { id: 'square', label: tr('Retas', 'Square') },
                  { id: 'soft', label: tr('Suaves', 'Soft') },
                  { id: 'round', label: tr('Redondas', 'Round') },
                ],
              },
              {
                key: 'playerBackground',
                title: tr('Fundo', 'Background'),
                value: settings.playerBackground ?? 'artwork',
                options: [
                  { id: 'artwork', label: tr('Capa', 'Artwork') },
                  { id: 'gradient', label: tr('Gradiente', 'Gradient') },
                  { id: 'solid', label: tr('Sólido', 'Solid') },
                ],
              },
              {
                key: 'playerTimeline',
                title: tr('Barra de progresso', 'Progress bar'),
                value: settings.playerTimeline ?? 'regular',
                options: [
                  { id: 'thin', label: tr('Fina', 'Thin') },
                  { id: 'regular', label: tr('Padrão', 'Regular') },
                  { id: 'thick', label: tr('Grossa', 'Thick') },
                  { id: 'wave', label: tr('Ondas', 'Wave') },
                ],
              },
            ] as const
          ).map((row) => (
            <div key={row.key} className="space-y-2">
              <p className="text-[11px] font-medium text-[#9A9BB2]">{row.title}</p>
              <div
                className="liquid-glass-surface grid gap-1 p-1 rounded-full"
                style={{ gridTemplateColumns: `repeat(${row.options.length}, minmax(0, 1fr))` }}
              >
                {row.options.map((opt) => {
                  const active = row.value === opt.id;
                  return (
                    <motion.button
                      key={opt.id}
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={springSnappy}
                      aria-pressed={active}
                      onClick={() => {
                        triggerHaptic('selection');
                        onUpdateSettings({ [row.key]: opt.id } as Partial<AppSettings>);
                      }}
                      className={`relative isolate py-2 px-2 rounded-full text-[11.5px] font-semibold flex items-center justify-center transition-colors ${
                        active ? 'ui-seg-on' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {active && <ActiveIndicator layoutId={`settings-player-${row.key}`} />}
                      <span className="truncate">{opt.label}</span>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      ref={settingsRootRef}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-7"
    >
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
          aria-label={tr('Voltar', 'Back')}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h1 className="text-xl font-semibold tracking-wide text-white uppercase">
          {tr('DEFINIÇÕES', 'SETTINGS')}
        </h1>
        {billing?.isUnlimited && <UnlimitedBadge compact />}
      </header>

      {/* SOUNDER UNLIMITED & LICENÇA */}
      <Reveal as="section" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 pb-0.5">
          <h2 className="ui-section-title">
            SOUNDER UNLIMITED
          </h2>
          {billing?.isUnlimited && <UnlimitedBadge compact />}
        </div>

        <div className="liquid-glass-surface rounded-2xl p-4 space-y-3">
          {billing?.isUnlimited ? (
            <div className="flex items-center gap-3">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <Crown className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">
                  {tr('Sounder Unlimited ativo (Licença Fundador)', 'Sounder Unlimited Active (Founder License)')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 font-mono">
                  ID: {billing.deviceId} · {tr('Chave', 'Key')}: {billing.activatedKey ?? 'PRO-ACTIVE'}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">
                    {billing?.trial.isInTrial
                      ? tr(
                          `Teste grátis: ${billing.trial.daysRemaining} ${
                            billing.trial.daysRemaining === 1 ? 'dia restante' : 'dias restantes'
                          }`,
                          `Free trial: ${billing.trial.daysRemaining} ${
                            billing.trial.daysRemaining === 1 ? 'day left' : 'days left'
                          }`
                        )
                      : tr('Período de teste de 14 dias encerrado', '14-day free trial ended')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5">
                    {tr('ID do aparelho:', 'Device ID:')}{' '}
                    <span className="font-mono text-white/90">{billing?.deviceId}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenPaywall?.()}
                className="w-full py-2.5 px-3.5 rounded-xl mono-cta text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>{tr('Desbloquear / Inserir Chave Fundador', 'Unlock / Enter Founder Key')}</span>
              </button>
            </>
          )}
        </div>
      </Reveal>

      {/* APARÊNCIA & SENSAÇÃO: Tema Claro / Escuro + Idioma + Feedback Tátil */}
      <Reveal as="section" className="space-y-2.5">
        <h2 className="ui-section-title pb-0.5">
          {tr('APARÊNCIA & SENSAÇÃO', 'APPEARANCE & FEEL')}
        </h2>

        <div className="liquid-glass-surface rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center gap-3.5">
            <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
              {(settings.theme ?? 'dark') === 'light' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white">
                {tr('Tema do aplicativo', 'App theme')}
              </p>
              <p className="text-xs text-[#8E8FA6] mt-0.5">
                {(settings.theme ?? 'dark') === 'light'
                  ? tr('Modo claro suave ativado', 'Soft light mode enabled')
                  : tr('Modo escuro padrão ativado', 'Default dark mode enabled')}
              </p>
            </div>
          </div>

          <div className="liquid-glass-surface grid grid-cols-2 gap-1.5 p-1 rounded-full">
            {(
              [
                { id: 'dark', label: tr('Escuro', 'Dark'), Icon: Moon },
                { id: 'light', label: tr('Claro', 'Light'), Icon: Sun },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = (settings.theme ?? 'dark') === id;
              return (
                <motion.button
                  key={id}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={springSnappy}
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateSettings({ theme: id });
                  }}
                  className={`relative isolate py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'ui-seg-on'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {active && <ActiveIndicator layoutId="settings-theme" />}
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Player customization: its own page */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          transition={springSnappy}
          onClick={() => {
            triggerHaptic('selection');
            openPlayerPage();
          }}
          className="liquid-glass-surface rounded-2xl p-4 w-full flex items-center gap-3.5 text-left"
        >
          <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
            <Disc3 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white">{tr('Personalizar player', 'Customize player')}</p>
            <p className="text-xs text-[#8E8FA6] mt-0.5 truncate">{playerSummary}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-[#8E8FA6] shrink-0" />
        </motion.button>
        {/* How the app calls the user (greetings, check-in, little notes) */}
        <UserNameSetting />
        {/* Idioma / Language Selector */}
        <div className="liquid-glass-surface rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center gap-3.5">
            <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white">
                {tr('Idioma', 'Language')}
              </p>
              <p className="text-xs text-[#8E8FA6] mt-0.5">
                {(settings.language ?? 'pt') === 'en'
                  ? 'English selected'
                  : 'Português selecionado'}
              </p>
            </div>
          </div>

          <div className="liquid-glass-surface grid grid-cols-2 gap-1.5 p-1 rounded-full">
            {(
              [
                { id: 'pt', label: 'Português' },
                { id: 'en', label: 'English' },
              ] as const
            ).map(({ id, label }) => {
              const active = (settings.language ?? 'pt') === id;
              return (
                <motion.button
                  key={id}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={springSnappy}
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateSettings({ language: id });
                  }}
                  className={`relative isolate py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'ui-seg-on'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {active && <ActiveIndicator layoutId="settings-language" />}
                  <span>{label}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Feedback Tátil (Haptics) Toggle */}
        {(() => {
          const hapticsOn = settings.hapticsEnabled ?? true;
          return (
            <div className="liquid-glass-surface rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                  <Vibrate className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {tr('Feedback tátil', 'Haptic feedback')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                    {tr(
                      'Vibrações curtas e sutis em botões, gestos e menus',
                      'Subtle tactile vibrations on buttons, gestures, and menus'
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={hapticsOn}
                onClick={() => {
                  const next = !hapticsOn;
                  setHapticsEnabled(next);
                  onUpdateSettings({ hapticsEnabled: next });
                  if (next) triggerHaptic('selection');
                }}
                className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                  hapticsOn ? 'bg-white' : 'bg-white/15'
                }`}
                aria-label={tr('Alternar feedback tátil', 'Toggle haptic feedback')}
              >
                <span
                  className={`block w-5 h-5 rounded-full transition-transform duration-200 ${
                    hapticsOn ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                  }`}
                />
              </button>
            </div>
          );
        })()}
      </Reveal>

      <Reveal as="section" className="space-y-2 pt-2 border-t border-white/[0.06]">
        <h2 className="ui-section-title pb-1">
          {tr('BIBLIOTECA', 'LIBRARY')}
        </h2>

        <div className="divide-y divide-white/[0.05]">
          <button
            type="button"
            onClick={onTriggerImportFiles}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <Upload className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Importar arquivos de música', 'Import music files')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5">
                  {songCount}{' '}
                  {songCount === 1 ? tr('música importada', 'song imported') : tr('músicas importadas', 'songs imported')}{' '}
                  (MP3, FLAC, WAV)
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#8E8FA6] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onTriggerImportFolder}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                <FolderUp className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Pastas de música', 'Music folders')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5">
                  {settings.foldersCount}{' '}
                  {settings.foldersCount === 1 ? tr('importação', 'import') : tr('importações', 'imports')} ·{' '}
                  {tr('importar pasta inteira', 'import entire folder')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#8E8FA6] shrink-0" />
          </button>

          {isNative && (() => {
            const writeOn = settings.writeTagsToFiles !== false;
            return (
              <div className="w-full flex items-center justify-between gap-3 py-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                    <Tag className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      {tr('Gravar tags nos arquivos', 'Save tags into files')}
                    </p>
                    <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                      {tr(
                        'Edições do editor de tags ficam no arquivo (FLAC e MP3) e aparecem em outros players',
                        'Tag editor changes go into the file (FLAC and MP3) and show in other players'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={writeOn}
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateSettings({ writeTagsToFiles: !writeOn });
                  }}
                  className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                    writeOn ? 'bg-white' : 'bg-white/15'
                  }`}
                  aria-label={tr('Alternar gravação de tags nos arquivos', 'Toggle saving tags into files')}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform duration-200 ${
                      writeOn ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                    }`}
                  />
                </button>
              </div>
            );
          })()}
          {isNative && (() => {
            const watchOn = settings.autoRescanFolders !== false;
            return (
              <div className="w-full flex items-center justify-between gap-3 py-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                    <RefreshCw className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      {tr('Escanear pastas automaticamente', 'Watch folders automatically')}
                    </p>
                    <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                      {tr(
                        'Músicas novas nas suas pastas entram na biblioteca sozinhas',
                        'New songs in your folders join the library on their own'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={watchOn}
                  onClick={() => {
                    triggerHaptic('selection');
                    onUpdateSettings({ autoRescanFolders: !watchOn });
                  }}
                  className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                    watchOn ? 'bg-white' : 'bg-white/15'
                  }`}
                  aria-label={tr('Alternar escaneamento automático', 'Toggle automatic folder scan')}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform duration-200 ${
                      watchOn ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white/75'
                    }`}
                  />
                </button>
              </div>
            );
          })()}
          {isNative && (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setShowAndroidPathPanel((v) => !v)}
                className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                    <FolderSearch className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      {settings.language === 'en'
                        ? 'Android/data or custom path'
                        : 'Pasta Android/data ou caminho'}
                    </p>
                    <p className="text-xs text-[#8E8FA6] mt-0.5 truncate">
                      {settings.language === 'en'
                        ? 'Direct folder scan or folder shortcut'
                        : 'Escaneamento direto da pasta ou atalho do seletor'}
                    </p>
                  </div>
                </div>
                <ChevronRight
                  className={`w-4 h-4 text-[#8E8FA6] shrink-0 transition-transform ${
                    showAndroidPathPanel ? 'rotate-90' : ''
                  }`}
                />
              </button>

              {showAndroidPathPanel && (
                <div className="mb-3 rounded-2xl border border-white/[0.08] bg-[#121216] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {['Android/data/com.symfonium.app', 'Music', 'Download'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAndroidFolderPath(preset)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          androidFolderPath === preset
                            ? 'bg-white/[0.16] border-white/40 text-white'
                            : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    value={androidFolderPath}
                    onChange={(e) => setAndroidFolderPath(e.target.value)}
                    placeholder="Android/data/com.symfonium.app"
                    className="w-full rounded-xl bg-[#0C0C0F] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={androidPathBusy || !androidFolderPath.trim()}
                      onClick={() => void handleScanDirectAndroidPath()}
                      className="px-3 py-2 rounded-xl mono-cta text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition-opacity"
                    >
                      {androidPathBusy
                        ? settings.language === 'en'
                          ? 'Checking...'
                          : 'Verificando...'
                        : settings.language === 'en'
                          ? 'Scan direct path'
                          : 'Escanear direto'}
                    </button>
                    <button
                      type="button"
                      disabled={androidPathBusy}
                      onClick={() => void handleOpenPickerAtAndroidPath()}
                      className="px-3 py-2 rounded-xl bg-white/[0.07] border border-white/[0.09] text-white text-xs font-medium hover:bg-white/[0.11] disabled:opacity-50 transition-colors"
                    >
                      {settings.language === 'en' ? 'Open picker here' : 'Abrir seletor aqui'}
                    </button>
                  </div>

                  {androidPathStatus && (
                    <p
                      className={`text-[11px] leading-relaxed rounded-xl px-3 py-2 border ${
                        androidPathStatus.tone === 'ok'
                          ? 'bg-white/[0.08] border-white/25 text-white'
                          : androidPathStatus.tone === 'warn'
                            ? 'bg-white/[0.06] border-white/20 text-zinc-200'
                            : 'bg-white/[0.05] border-white/20 text-zinc-300'
                      }`}
                    >
                      {androidPathStatus.text}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleRefreshLibrary}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                {scanning ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : scanDone ? (
                  <Check className="w-4 h-4 text-white" />
                ) : (
                  <Folder className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {scanning
                    ? 'A sincronizar índices...'
                    : scanDone
                      ? 'Biblioteca verificada'
                      : 'Atualizar Biblioteca'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#8E8FA6] shrink-0" />
          </button>

          <button
            type="button"
            disabled={metadataScanStatus.running}
            onClick={onEnrichMissingMetadata}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors disabled:opacity-75"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                {metadataScanStatus.running ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {metadataScanStatus.running
                    ? `Buscando capas e metadados (${metadataScanStatus.done}/${metadataScanStatus.total})...`
                    : 'Buscar capas e metadados online'}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                  {metadataScanStatus.running
                    ? `${metadataScanStatus.updated} atualizadas · salvando em cache offline`
                    : metadataScanStatus.finishedMessage
                      ? metadataScanStatus.finishedMessage
                      : incompleteMetaCount > 0
                        ? `${incompleteMetaCount} ${
                            incompleteMetaCount === 1 ? 'faixa' : 'faixas'
                          } sem capa, ano ou gênero completo (MusicBrainz / Cover Art)`
                        : 'Todas as faixas com capa e metadados preenchidos'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#8E8FA6] shrink-0" />
          </button>

          {/* Filtro / Lista Negra de Pastas & Áudios Curtos */}
          <div className="py-4 space-y-3.5">
            <button
              type="button"
              onClick={() => setShowBlacklistManager((v) => !v)}
              className="w-full flex items-center justify-between gap-3 text-left"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                  <Filter className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {tr('Filtros da biblioteca', 'Library filters')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                    {ignoredFolders.length === 0 && minTrackDurationSec === 0 && excludedFormats.length === 0
                      ? tr(
                          'Formatos, pastas como WhatsApp Audio e áudios curtos',
                          'Formats, folders like WhatsApp Audio, and short clips'
                        )
                      : [
                          ignoredFolders.length > 0
                            ? `${ignoredFolders.length} ${
                                ignoredFolders.length === 1
                                  ? tr('pasta oculta', 'hidden folder')
                                  : tr('pastas ocultas', 'hidden folders')
                              }`
                            : null,
                          minTrackDurationSec > 0 ? `${tr('ignorar', 'ignore')} < ${minTrackDurationSec}s` : null,
                          excludedFormats.length > 0
                            ? `${tr('sem', 'no')} ${excludedFormats.map((f) => libraryFormatLabel(f as LibraryFormat)).join(', ')}`
                            : null,
                          hiddenByFilterCount > 0
                            ? `${hiddenByFilterCount} ${
                                hiddenByFilterCount === 1
                                  ? tr('faixa filtrada', 'filtered track')
                                  : tr('faixas filtradas', 'filtered tracks')
                              }`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                  </p>
                </div>
              </div>
              <ChevronRight
                className={`w-4 h-4 text-[#8E8FA6] shrink-0 transition-transform duration-200 ${
                  showBlacklistManager ? 'rotate-90 text-white' : ''
                }`}
              />
            </button>

            {showBlacklistManager && (
              <div className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3.5 space-y-4">
                {/* 1. Filtro de duração mínima */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-white">
                      {tr('Ignorar áudios curtos', 'Ignore short audio clips')}
                    </p>
                    <span className="text-[11px] text-[#9A9BB2]">
                      {minTrackDurationSec > 0
                        ? tr(`Mínimo ${minTrackDurationSec}s`, `Min ${minTrackDurationSec}s`)
                        : tr('Desativado', 'Off')}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SHORT_AUDIO_OPTIONS.map((opt) => {
                      const active = minTrackDurationSec === opt.sec;
                      return (
                        <button
                          key={opt.sec}
                          type="button"
                          onClick={() => onUpdateSettings({ minTrackDurationSec: opt.sec })}
                          className={`relative isolate py-2 px-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                            active
                              ? 'ui-seg-on'
                              : 'ui-seg-off'
                          }`}
                        >
                          {active && (
                            <ActiveIndicator layoutId="settings-min-duration" className="rounded-xl" />
                          )}
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Formatos de arquivo incluídos na biblioteca */}
                {formatCounts.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-white/[0.05]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-white">
                        {tr('Formatos de arquivo', 'File formats')}
                      </p>
                      <span className="text-[11px] text-[#9A9BB2]">
                        {excludedFormats.length > 0
                          ? tr(`${excludedFormats.length} oculto(s)`, `${excludedFormats.length} hidden`)
                          : tr('Todos incluídos', 'All included')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#9A9BB2] leading-snug">
                      {tr(
                        'Toque para tirar um formato da biblioteca. Os arquivos não são apagados.',
                        'Tap to leave a format out of the library. Files are not deleted.'
                      )}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {formatCounts.map(({ format, count }) => {
                        const off = excludedFormats.includes(format);
                        return (
                          <button
                            key={format}
                            type="button"
                            onClick={() => toggleExcludedFormat(format)}
                            aria-pressed={!off}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                              off
                                ? 'bg-[#1A1A20] border-white/[0.08] text-zinc-500 line-through'
                                : 'bg-white/[0.14] border-white/35 text-white'
                            }`}
                          >
                            {off ? <EyeOff className="w-3 h-3 shrink-0" /> : null}
                            <span>{libraryFormatLabel(format, settings.language === 'en' ? 'en' : 'pt')}</span>
                            <span className="text-[11px] opacity-60 tabular-nums">{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {/* 2. Presets comuns de lista negra */}
                <div className="space-y-2 pt-2 border-t border-white/[0.05]">
                  <p className="text-xs font-medium text-white">
                    Pastas comuns para ignorar (Lista Negra)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {BLACKLIST_FOLDER_PRESETS.map((preset) => {
                      const ignored = isFolderIgnored(preset);
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => toggleIgnoredFolder(preset)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                            ignored
                              ? 'bg-white/[0.14] border-white/35 text-white'
                              : 'bg-[#1A1A20] border-white/[0.08] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {ignored && <EyeOff className="w-3 h-3 shrink-0" />}
                          <span>{preset}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Pastas detectadas na biblioteca */}
                {availableFolders.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-white/[0.05]">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-white">Pastas da sua biblioteca</p>
                      <span className="text-[11px] text-[#9A9BB2]">
                        {availableFolders.length}{' '}
                        {availableFolders.length === 1 ? 'pasta' : 'pastas'}
                      </span>
                    </div>
                    <div className="max-h-52 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                      {availableFolders.map((folder) => {
                        const ignored = isFolderIgnored(folder.name);
                        return (
                          <div
                            key={folder.name}
                            className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#1A1A20] border border-white/[0.06]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Folder
                                className={`w-4 h-4 shrink-0 ${
                                  ignored ? 'text-zinc-500' : 'text-white'
                                }`}
                              />
                              <div className="min-w-0">
                                <p
                                  className={`text-xs font-medium truncate ${
                                    ignored ? 'text-zinc-500 line-through' : 'text-white'
                                  }`}
                                >
                                  {folder.name}
                                </p>
                                <p className="text-[11px] text-[#8E8FA6]">
                                  {folder.count} {folder.count === 1 ? 'faixa' : 'faixas'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleIgnoredFolder(folder.name)}
                              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                                ignored
                                  ? 'bg-white/[0.06] text-zinc-400 border border-white/15'
                                  : 'bg-white/[0.14] text-white border border-white/25'
                              }`}
                            >
                              {ignored ? tr('Oculta', 'Hidden') : tr('Incluída', 'Included')}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 4. Adicionar pasta personalizada */}
                <div className="space-y-2 pt-2 border-t border-white/[0.05]">
                  <p className="text-xs font-medium text-white">
                    {tr('Ignorar pasta por nome', 'Ignore folder by name')}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customIgnoredFolder}
                      onChange={(e) => setCustomIgnoredFolder(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomIgnoredFolder();
                        }
                      }}
                      placeholder={tr('Ex: Telegram Audio, Podcasts...', 'E.g. Telegram Audio, Podcasts...')}
                      className="flex-1 min-w-0 bg-[#0C0C0F] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/40"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomIgnoredFolder}
                      disabled={!customIgnoredFolder.trim()}
                      className="w-9 h-9 rounded-xl mono-cta flex items-center justify-center shrink-0 disabled:opacity-40"
                      aria-label={tr('Adicionar pasta à lista negra', 'Add folder to blacklist')}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {customOnlyIgnoredFolders.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {customOnlyIgnoredFolders.map((name) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.1] border border-white/25 text-[11px] text-zinc-200"
                        >
                          <EyeOff className="w-3 h-3 shrink-0" />
                          <span className="truncate max-w-[160px]">{name}</span>
                          <button
                            type="button"
                            onClick={() => toggleIgnoredFolder(name)}
                            className="hover:text-white"
                            aria-label={tr(`Remover ${name} da lista negra`, `Remove ${name} from blacklist`)}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Auto atualização', 'Auto update')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                  {tr(
                    'Atualiza estatísticas em tempo real ao reproduzir',
                    'Updates stats in real time while playing'
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.autoUpdate}
              onClick={() => onUpdateSettings({ autoUpdate: !settings.autoUpdate })}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                settings.autoUpdate ? 'bg-white' : 'bg-[#1D1D22]'
              }`}
              aria-label={tr('Alternar auto atualização', 'Toggle auto update')}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  settings.autoUpdate ? 'translate-x-5 bg-black' : 'translate-x-0 bg-zinc-400'
                }`}
              />
            </button>
          </div>
        </div>
      </Reveal>

      <Reveal as="section" className="space-y-2 pt-2 border-t border-white/[0.06]">
        <h2 className="ui-section-title pb-1">
          {tr('REPRODUÇÕES', 'PLAYBACK')}
        </h2>

        <div className="divide-y divide-white/[0.05]">
          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {tr('Áudio Hi-Res & Bit-Perfect (Direct PCM)', 'Hi-Res & Bit-Perfect Audio (Direct PCM)')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                    {(settings.hiResDirectMode ?? true)
                      ? tr(
                          'Camada nativa ativa · toca FLAC/WAV 24-bit e até 192 kHz sem reamostragem',
                          'Native compatibility active · plays 24-bit/192 kHz lossless without WebView resampling'
                        )
                      : tr(
                          'Modo padrão WebView · reamostragem pelo mixer do sistema',
                          'Standard WebView mode · resampled via system mixer'
                        )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.hiResDirectMode ?? true}
                onClick={() =>
                  onUpdateSettings({ hiResDirectMode: !(settings.hiResDirectMode ?? true) })
                }
                className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                  (settings.hiResDirectMode ?? true) ? 'bg-white' : 'bg-[#1D1D22]'
                }`}
                aria-label={tr('Alternar Hi-Res Direct PCM', 'Toggle Hi-Res Direct PCM')}
              >
                <span
                  className={`block w-5 h-5 rounded-full transition-transform ${
                    (settings.hiResDirectMode ?? true) ? 'translate-x-5 bg-black' : 'translate-x-0 bg-zinc-400'
                  }`}
                />
              </button>
            </div>

            {onOpenAudioPipeline && (
              <button
                type="button"
                onClick={onOpenAudioPipeline}
                className="w-full py-2 px-3 rounded-xl liquid-glass-surface flex items-center justify-between text-xs text-white font-medium hover:bg-white/[0.08] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 cover-accent-icon" />
                  <span>{tr('Ver Motor de Áudio na ilha (DAC & Codec)', 'Open Audio Engine in island (DAC & Codec)')}</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                <FastForward className="w-4 h-4" fill="currentColor" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Reprodução sem pausas (Gapless)', 'Gapless playback')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                  {(settings.gaplessPlayback ?? true)
                    ? tr(
                        `Pré-carregamento ativo · ${songCount} ${songCount === 1 ? 'faixa' : 'faixas'}`,
                        `Preloading active · ${songCount} ${songCount === 1 ? 'track' : 'tracks'}`
                      )
                    : tr(
                        'Desativado · pequena pausa natural entre faixas',
                        'Off · subtle natural pause between tracks'
                      )}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.gaplessPlayback ?? true}
              onClick={() =>
                onUpdateSettings({ gaplessPlayback: !(settings.gaplessPlayback ?? true) })
              }
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                (settings.gaplessPlayback ?? true) ? 'bg-white' : 'bg-[#1D1D22]'
              }`}
              aria-label={tr('Alternar reprodução sem pausas (Gapless)', 'Toggle gapless playback')}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  (settings.gaplessPlayback ?? true) ? 'translate-x-5 bg-black' : 'translate-x-0 bg-zinc-400'
                }`}
              />
            </button>
          </div>

          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                  <Sliders className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {tr('Crossfade entre faixas', 'Track crossfade')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                    {settings.fadeSeconds === 0
                      ? tr(
                          'Desativado (usa Gapless quando ativo)',
                          'Off (uses Gapless when enabled)'
                        )
                      : tr(
                          `Mistura suave de ${settings.fadeSeconds}s entre músicas`,
                          `Smooth ${settings.fadeSeconds}s blend between songs`
                        )}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-white tabular-nums shrink-0">
                {settings.fadeSeconds === 0 ? 'OFF' : `${settings.fadeSeconds}s`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap pl-[54px]">
              {([0, 2, 4, 6, 8] as const).map((sec) => {
                const active = settings.fadeSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdateSettings({ fadeSeconds: sec })}
                    className={`relative isolate px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                      active
                        ? 'ui-seg-on'
                        : 'ui-seg-off'
                    }`}
                  >
                    {active && <ActiveIndicator layoutId="settings-fade" />}
                    {sec === 0 ? tr('Desativado', 'Off') : `${sec}s`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                <Bluetooth className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Tocar ao conectar Bluetooth / fone', 'Play on Bluetooth / headset connect')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                  {tr(
                    'Retoma ao conectar fone ou Bluetooth (pausa automática ao desconectar sempre ativa)',
                    'Resumes when headset or Bluetooth connects (auto-pause on disconnect always active)'
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.autoPlayOnBluetoothConnect)}
              onClick={() =>
                onUpdateSettings({
                  autoPlayOnBluetoothConnect: !settings.autoPlayOnBluetoothConnect,
                })
              }
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                settings.autoPlayOnBluetoothConnect ? 'bg-white' : 'bg-[#1D1D22]'
              }`}
              aria-label={tr(
                'Alternar tocar automaticamente ao conectar Bluetooth ou fone',
                'Toggle auto-play on Bluetooth or headset connect'
              )}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  settings.autoPlayOnBluetoothConnect ? 'translate-x-5 bg-black' : 'translate-x-0 bg-zinc-400'
                }`}
              />
            </button>
          </div>

          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
                  <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {tr('Contabilizar reprodução', 'Play count threshold')}
                  </p>
                  <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                    {tr(
                      `Conta nas estatísticas ao atingir ${settings.playCountThresholdPct ?? 90}% da música`,
                      `Counts towards stats once ${settings.playCountThresholdPct ?? 90}% of track is played`
                    )}
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold text-white tabular-nums shrink-0">
                {settings.playCountThresholdPct ?? 90}%
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap pl-[54px]">
              {[50, 70, 80, 90, 95].map((pct) => {
                const active = (settings.playCountThresholdPct ?? 90) === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => onUpdateSettings({ playCountThresholdPct: pct })}
                    className={`relative isolate px-3 py-1 rounded-full text-[11px] font-mono font-semibold transition-colors ${
                      active
                        ? 'ui-seg-on'
                        : 'ui-seg-off'
                    }`}
                  >
                    {active && <ActiveIndicator layoutId="settings-play-threshold" />}
                    {pct}%
                  </button>
                );
              })}
            </div>

            <div className="pl-[54px] pr-1">
              <input
                type="range"
                min={30}
                max={100}
                step={5}
                value={settings.playCountThresholdPct ?? 90}
                onChange={(e) =>
                  onUpdateSettings({ playCountThresholdPct: Number(e.target.value) })
                }
                aria-label={tr(
                  'Porcentagem mínima para contabilizar reprodução',
                  'Minimum percentage to count playback'
                )}
                className="w-full accent-white h-1.5 bg-white/[0.12] rounded-full cursor-pointer"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Replay gain</p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                  {tr(
                    'Normaliza o volume entre faixas automaticamente',
                    'Automatically normalizes loudness across tracks'
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.replayGain}
              onClick={() => onUpdateSettings({ replayGain: !settings.replayGain })}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                settings.replayGain ? 'bg-white' : 'bg-[#1D1D22]'
              }`}
              aria-label={tr('Alternar Replay gain', 'Toggle Replay gain')}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  settings.replayGain ? 'translate-x-5 bg-black' : 'translate-x-0 bg-zinc-400'
                }`}
              />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenOnboarding}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Ver introdução e permissões', 'View intro & permissions')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5">
                  {tr('Reabrir boas-vindas e configuração inicial', 'Reopen welcome & initial setup')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#8E8FA6] shrink-0" />
          </button>

        </div>
      </Reveal>

      {/* BACKUP E RESTAURAÇÃO DE ESTATÍSTICAS */}
      <Reveal as="section" className="space-y-2.5 pt-2 border-t border-white/[0.06]">
        <h2 className="ui-section-title pb-0.5">
          {tr('ESTATÍSTICAS E BACKUP', 'STATISTICS & BACKUP')}
        </h2>

        <input
          ref={backupFileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleBackupFileSelected(file);
            e.target.value = '';
          }}
        />

        {backupNotice && (
          <div
            role="status"
            className="liquid-glass-surface rounded-2xl px-3.5 py-3 flex items-start gap-2.5 text-xs leading-relaxed text-zinc-200"
          >
            {backupNotice.kind === 'success' ? (
              <ShieldCheck className="w-4 h-4 cover-accent-icon shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
            )}
            <span className="flex-1">{backupNotice.message}</span>
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              className="opacity-70 hover:opacity-100 shrink-0"
              aria-label={tr('Fechar aviso', 'Close notice')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="divide-y divide-white/[0.05]">
          <button
            type="button"
            onClick={() => {
              if (billing && !billing.hasFullAccess) {
                onOpenPaywall?.();
                return;
              }
              void handleExportClick();
            }}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                {billing && !billing.hasFullAccess ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Exportar backup das estatísticas', 'Export statistics backup')}
                </p>
                <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">
                  {billing && !billing.hasFullAccess
                    ? tr(
                        'Disponível no Sounder Unlimited · Toque para desbloquear',
                        'Available in Sounder Unlimited · Tap to unlock'
                      )
                    : tr(
                        `Salva histórico (${playsCount} plays), diário (${diaryCount}) e preferências em JSON`,
                        `Saves history (${playsCount} plays), diary (${diaryCount}), and preferences as JSON`
                      )}
                </p>
              </div>
            </div>
            {billing && !billing.hasFullAccess ? (
              <Lock className="w-4 h-4 text-zinc-300 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (billing && !billing.hasFullAccess) {
                onOpenPaywall?.();
                return;
              }
              backupFileInputRef.current?.click();
            }}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                {billing && !billing.hasFullAccess ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <FileUp className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {tr('Importar e restaurar backup', 'Import & restore backup')}
                </p>
                <p className="text-xs text-zinc-400 mt-0.5 leading-snug">
                  {billing && !billing.hasFullAccess
                    ? tr(
                        'Disponível no Sounder Unlimited · Toque para desbloquear',
                        'Available in Sounder Unlimited · Tap to unlock'
                      )
                    : tr(
                        'Valida o arquivo .json antes de substituir seus dados atuais',
                        'Validates the .json file before replacing your current data'
                      )}
                </p>
              </div>
            </div>
            {billing && !billing.hasFullAccess ? (
              <Lock className="w-4 h-4 text-zinc-300 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setConfirmClearStatsOpen(true)}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {clearedToast
                    ? tr('Estatísticas zeradas!', 'Statistics cleared!')
                    : tr('Zerar histórico de estatísticas', 'Clear statistics history')}
                </p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {tr(
                    `Mantém suas músicas importadas (${playsCount} plays registrados)`,
                    `Keeps your imported music (${playsCount} plays recorded)`
                  )}
                </p>
              </div>
            </div>
          </button>

          {confirmClearStatsOpen && (
            <div
              className="fixed inset-0 z-50 modal-backdrop-blur flex items-center justify-center bg-black/52 px-5"
              onClick={() => setConfirmClearStatsOpen(false)}
            >
              <div
                className="liquid-glass-modal w-full max-w-sm rounded-3xl p-5 space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-white">
                    {tr('Zerar todas as estatísticas?', 'Clear all statistics?')}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {tr(
                      'Tem certeza de que deseja apagar todo o seu histórico de reprodução, sequências e métricas? Suas músicas e playlists serão mantidas.',
                      'Are you sure you want to delete all your listening history, streaks, and metrics? Your imported songs and playlists will be kept.'
                    )}
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmClearStatsOpen(false)}
                    className="px-4 py-2 rounded-full bg-white/[0.08] text-xs font-medium text-zinc-200 hover:bg-white/[0.14] transition-colors"
                  >
                    {tr('Cancelar', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearStatsOpen(false);
                      onClearStats();
                      setClearedToast(true);
                      window.setTimeout(() => setClearedToast(false), 2200);
                    }}
                    className="px-4 py-2 rounded-full mono-cta text-xs font-semibold transition-all"
                  >
                    {tr('Apagar tudo', 'Delete all')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </Reveal>

      {/* FEEDBACK E SUPORTE (Bugs e Sugestões) */}
      <Reveal as="section" className="space-y-2.5 pt-2 border-t border-white/[0.06]">
        <h2 className="ui-section-title pb-0.5">
          {tr('FEEDBACK E SUPORTE', 'FEEDBACK & SUPPORT')}
        </h2>

        <button
          type="button"
          onClick={() => {
            setFeedbackCopied(false);
            setFeedbackOpen(true);
          }}
          className="w-full liquid-glass-surface hover:border-white/25 rounded-2xl p-4 flex items-center justify-between gap-3 text-left transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/[0.1] text-white flex items-center justify-center shrink-0">
              <MessageSquarePlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">
                {tr('Enviar bug ou sugestão', 'Report a bug or suggestion')}
              </p>
              <p className="text-xs text-zinc-400 mt-0.5 leading-snug">
                {tr(
                  'Ajude a melhorar o Sounder Music com ideias ou relatos de erros',
                  'Help improve Sounder Music with ideas or issue reports'
                )}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
        </button>
      </Reveal>

      <footer className="pt-4 pb-2 text-center">
        <p className="text-xs text-zinc-400">
          {tr('Feito com', 'Made with')} <span className="text-white">♥</span>{' '}
          {tr('por', 'by')}{' '}
          <strong className="font-semibold text-white">Mauro Vemba</strong>{' '}
          {tr('em', 'in')}{' '}
          <strong className="font-semibold text-white">Angola</strong>
        </p>
      </footer>

      {/* Bug / Suggestion Feedback Modal */}
      {feedbackOpen && (
        <div
          onClick={() => setFeedbackOpen(false)}
          className="fixed inset-0 z-50 modal-backdrop-blur flex items-end sm:items-center justify-center p-4"
        >
          <motion.div
            initial={{ y: 20, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass liquid-glass-modal w-full max-w-[400px] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-xl flex items-center justify-center shrink-0">
                  {feedbackKind === 'bug' ? (
                    <Bug className="w-4 h-4" />
                  ) : (
                    <Lightbulb className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-white">
                    {tr('Enviar feedback', 'Send feedback')}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {tr('Sounder Music v1.0', 'Sounder Music v1.0')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackOpen(false)}
                className="w-8 h-8 rounded-full bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                aria-label={tr('Fechar', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#121216] border border-white/[0.08]">
              {(
                [
                  { id: 'bug', label: tr('Reportar bug', 'Report bug'), Icon: Bug },
                  { id: 'suggestion', label: tr('Sugestão', 'Suggestion'), Icon: Lightbulb },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = feedbackKind === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFeedbackKind(id)}
                    className={`relative isolate py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'ui-seg-on'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {active && <ActiveIndicator layoutId="settings-feedback-kind" />}
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-zinc-400 block">
                {feedbackKind === 'bug'
                  ? tr('Descreva o problema encontrado', 'Describe the issue you found')
                  : tr('Descreva sua ideia ou sugestão', 'Describe your idea or suggestion')}
              </label>
              <textarea
                rows={4}
                value={feedbackMessage}
                onChange={(e) => setFeedbackMessage(e.target.value)}
                placeholder={
                  feedbackKind === 'bug'
                    ? tr(
                        'Ex.: Ao abrir a aba X, aconteceu Y...',
                        'E.g.: When opening tab X, Y happened...'
                      )
                    : tr(
                        'Ex.: Seria legal poder fazer X...',
                        'E.g.: It would be great to have X...'
                      )
                }
                className="w-full rounded-2xl bg-[#0C0C0F] border border-white/[0.1] px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40 resize-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const report = buildFeedbackReport();
                  try {
                    await navigator.clipboard.writeText(report);
                    setFeedbackCopied(true);
                    window.setTimeout(() => setFeedbackCopied(false), 2400);
                  } catch {
                    // ignore clipboard fallback errors
                  }
                }}
                className="flex-1 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {feedbackCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-white" />
                    <span>{tr('Copiado!', 'Copied!')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{tr('Copiar texto', 'Copy report')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  const title =
                    feedbackKind === 'bug'
                      ? `[Bug] ${(feedbackMessage.trim().slice(0, 60) || 'Relato de bug')}`
                      : `[Sugestão] ${(feedbackMessage.trim().slice(0, 60) || 'Nova sugestão')}`;
                  const body = buildFeedbackReport();
                  const label = feedbackKind === 'bug' ? 'bug' : 'enhancement';
                  const url = `https://github.com/goldenmy12/Sounder-Music/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}&labels=${encodeURIComponent(label)}`;
                  window.open(url, '_blank', 'noopener,noreferrer');
                  setFeedbackMessage('');
                  setFeedbackOpen(false);
                }}
                className="flex-1 py-2.5 rounded-full mono-cta text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{tr('Enviar', 'Send')}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Validated Backup Restore Confirmation Modal */}
      {pendingRestore && (
        <div
          onClick={() => setPendingRestore(null)}
          className="fixed inset-0 z-50 modal-backdrop-blur flex items-end sm:items-center justify-center p-4"
        >
          <motion.div
            initial={{ y: 20, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass liquid-glass-modal w-full max-w-[400px] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-xl flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-white">
                    {tr('Backup validado', 'Backup validated')}
                  </h3>
                  <p className="text-[11px] text-zinc-400 truncate">{pendingRestore.filename}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="w-8 h-8 rounded-full bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                aria-label={tr('Fechar', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-white/[0.06] border border-white/[0.06] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalEvents}
                </p>
                <p className="text-[11px] text-zinc-400">{tr('Reproduções', 'Plays')}</p>
              </div>
              <div className="rounded-xl bg-white/[0.06] border border-white/[0.06] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalDiaryEntries}
                </p>
                <p className="text-[11px] text-zinc-400">{tr('Notas no Diário', 'Diary notes')}</p>
              </div>
              <div className="rounded-xl bg-white/[0.06] border border-white/[0.06] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalTracksWithStats}
                </p>
                <p className="text-[11px] text-zinc-400">{tr('Faixas com dados', 'Tracks with data')}</p>
              </div>
              <div className="rounded-xl bg-white/[0.06] border border-white/[0.06] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalPlaylists}
                </p>
                <p className="text-[11px] text-zinc-400">Playlists</p>
              </div>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              {tr('Exportado em ', 'Exported on ')}
              <strong className="text-white font-medium">
                {new Date(pendingRestore.preview.exportedAtIso).toLocaleString(
                  tr('pt-BR', 'en-US'),
                  {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }
                )}
              </strong>
              {tr(
                '. Ao aplicar, suas estatísticas e histórico atuais serão substituídos pelos dados deste backup. Suas músicas locais serão mantidas.',
                '. Applying will replace your current stats and history with this backup. Your local music files will be kept.'
              )}
            </p>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="flex-1 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-200 transition-colors"
              >
                {tr('Cancelar', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="flex-1 py-2.5 rounded-full mono-cta text-xs font-semibold transition-colors"
              >
                {tr('Aplicar backup', 'Apply backup')}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}
