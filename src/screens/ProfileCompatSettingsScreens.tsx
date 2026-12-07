import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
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
  Download,
  EyeOff,
  FastForward,
  FileUp,
  Filter,
  Folder,
  FolderSearch,
  FolderUp,
  Globe,
  Lightbulb,
  MessageSquarePlus,
  Moon,
  Play,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Reply,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  authenticateLastFmMobileSession,
  disconnectLastFm,
  isLastFmConnected,
  loadLastFmConfig,
  loadLastFmQueue,
  saveLastFmConfig,
  subscribeLastFmState,
  syncLastFmQueue,
} from '../analytics/lastFmScrobbler';
import {
  validateStatsBackupJson,
  type SounderStatsBackup,
  type StatsBackupPreview,
} from '../analytics/statsBackup';
import { optimizeCoverBlobToDataUrl } from '../audio/metadataParser';
import {
  getInstalledScrobblerAppsNative,
  isNativeAndroidApp,
  openScrobblerAppNative,
  pickAndScanFolderNative,
  requestAllFilesAccessNative,
  scanDirectPathNative,
} from '../audio/nativeBridge';
import type { FullListeningStats } from '../analytics/statsEngine';
import { CoverArt } from '../components/CoverArt';
import { ProfileIllustration } from '../components/ProfileIllustration';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { CompatibilityGauge, InsightCallout } from '../components/SounderCharts';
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
  CompatibilityRecord,
  DiaryEntry,
  DiaryMood,
  ListeningEvent,
  Track,
} from '../types/music';

/* ============================================================================
 * 1. COMPATIBILITY SCREEN
 * ============================================================================ */
interface CompatibilityScreenProps {
  records: CompatibilityRecord[];
  onBack: () => void;
  onOpenResult: (id: string) => void;
  onScanNewFriend: () => void;
  onExportProfileFile: () => void;
}

const QR_DOT_MATRIX: Array<[number, number]> = [
  [8, 1], [10, 1], [11, 1], [13, 1], [15, 1],
  [9, 2], [12, 2], [14, 2],
  [8, 3], [10, 3], [11, 3], [13, 3], [15, 3],
  [9, 4], [10, 4], [13, 4], [14, 4],
  [8, 5], [12, 5], [15, 5],
  [9, 6], [11, 6], [13, 6], [15, 6],
  [1, 8], [3, 8], [5, 8], [7, 8], [9, 8], [12, 8], [14, 8], [17, 8], [19, 8], [21, 8],
  [2, 9], [4, 9], [8, 9], [10, 9], [13, 9], [16, 9], [18, 9], [20, 9], [22, 9],
  [1, 10], [5, 10], [6, 10], [9, 10], [11, 10], [14, 10], [15, 10], [19, 10], [21, 10],
  [3, 11], [4, 11], [7, 11], [10, 11], [12, 11], [13, 11], [17, 11], [20, 11], [22, 11],
  [2, 12], [5, 12], [8, 12], [9, 12], [11, 12], [15, 12], [16, 12], [18, 12], [21, 12],
  [1, 13], [3, 13], [6, 13], [10, 13], [13, 13], [14, 13], [17, 13], [19, 13], [22, 13],
  [2, 14], [4, 14], [7, 14], [8, 14], [11, 14], [12, 14], [16, 14], [20, 14],
  [8, 15], [10, 15], [13, 15], [15, 15], [18, 15], [21, 15], [22, 15],
  [9, 16], [11, 16], [14, 16], [16, 16], [19, 16], [20, 16],
  [8, 17], [12, 17], [13, 17], [15, 17], [17, 17], [22, 17],
  [9, 18], [10, 18], [14, 18], [18, 18], [20, 18], [21, 18],
  [8, 19], [11, 19], [13, 19], [16, 19], [17, 19], [19, 19], [22, 19],
  [10, 20], [12, 20], [15, 20], [18, 20], [21, 20],
  [8, 21], [9, 21], [13, 21], [14, 21], [16, 21], [19, 21], [22, 21],
  [11, 22], [12, 22], [15, 22], [17, 22], [20, 22],
];

export function CompatibilityScreen({
  records,
  onBack,
  onOpenResult,
  onScanNewFriend,
  onExportProfileFile,
}: CompatibilityScreenProps) {
  const [mode, setMode] = useState<'qr' | 'file' | 'bluetooth'>('qr');
  const [exportedToast, setExportedToast] = useState(false);

  const handleExport = () => {
    onExportProfileFile();
    setExportedToast(true);
    window.setTimeout(() => setExportedToast(false), 2400);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-36 space-y-6"
    >
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]"
          aria-label="Voltar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h1 className="text-xl font-semibold text-white">Compatibilidade</h1>
      </header>

      <div className="grid grid-cols-3 gap-2.5">
        {[
          { key: 'qr' as const, icon: QrCode, title: 'QR Code', sub: 'Gerar e escanear' },
          { key: 'file' as const, icon: Reply, title: 'Ficheiro', sub: 'Exportar perfil' },
          { key: 'bluetooth' as const, icon: Bluetooth, title: 'Bluetooth', sub: 'Proximidade' },
        ].map((card) => {
          const Icon = card.icon;
          const active = mode === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setMode(card.key)}
              className={`rounded-2xl py-4 px-2.5 flex flex-col items-center text-center transition-colors border ${
                active
                  ? 'bg-[#151524] border-[#7C6CF6] text-white'
                  : 'bg-[#13131C] border-white/[0.05] text-[#8E8FA6] hover:text-white'
              }`}
            >
              <Icon className={`w-5 h-5 mb-2 ${active ? 'text-[#7C6CF6]' : 'text-[#8E8FA6]'}`} />
              <span className="text-xs font-medium text-white">{card.title}</span>
              <span className="text-[10px] text-[#6F7085] mt-0.5 leading-tight">{card.sub}</span>
            </button>
          );
        })}
      </div>

      <section className="space-y-4">
        <p className="text-xs font-medium tracking-wider uppercase text-[#8E8FA6] pl-2">
          TEU CÓDIGO
        </p>

        <div className="flex justify-center py-2">
          <svg
            viewBox="0 0 240 240"
            className="w-[248px] h-[248px]"
            role="img"
            aria-label="QR Code do perfil musical Sounder"
          >
            {[
              [8, 8],
              [172, 8],
              [8, 172],
            ].map(([x, y], i) => (
              <g key={i}>
                <rect
                  x={x}
                  y={y}
                  width="60"
                  height="60"
                  rx="16"
                  fill="none"
                  stroke="#7C6CF6"
                  strokeWidth="10"
                />
                <rect x={x + 18} y={y + 18} width="24" height="24" rx="7" fill="#7C6CF6" />
              </g>
            ))}

            {QR_DOT_MATRIX.map(([gx, gy], idx) => (
              <circle
                key={idx}
                cx={gx * 10 + 5}
                cy={gy * 10 + 5}
                r="3.2"
                fill={mode === 'bluetooth' ? '#5EE0B5' : '#63657B'}
              />
            ))}
          </svg>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onScanNewFriend}
            className="w-full py-3.5 rounded-full bg-[#7C6CF6] hover:bg-[#8E80FA] text-white text-sm font-medium transition-colors active:scale-[0.99]"
          >
            Escanear código de alguém
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="w-full py-3.5 rounded-full bg-[#14141E] hover:bg-[#1C1C2A] border border-white/[0.05] text-[#9A9BB2] hover:text-white text-sm font-medium transition-colors"
          >
            {exportedToast
              ? 'Perfil .json real exportado com sucesso!'
              : 'Exportar perfil como ficheiro'}
          </button>
        </div>
      </section>

      <section className="space-y-3 pt-2 border-t border-white/[0.06]">
        <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
          HISTÓRICO
        </h2>

        {records.length === 0 ? (
          <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-5 text-center">
            <p className="text-xs text-[#8E8FA6]">
              Escaneie o código de um amigo para comparar seus gostos musicais reais.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {records.map((rec) => {
              const scoreColor =
                rec.scorePct >= 70
                  ? 'text-[#5EE0B5]'
                  : rec.scorePct >= 55
                    ? 'text-[#7C6CF6]'
                    : 'text-[#E87564]';
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onOpenResult(rec.id)}
                  className="w-full flex items-center justify-between gap-3 py-3 text-left hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex items-center -space-x-2 shrink-0">
                      <span className="w-10 h-10 rounded-full bg-[#13131E] border border-white/[0.06] flex items-center justify-center text-sm font-medium text-[#A0A1B8]">
                        {rec.userInitial}
                      </span>
                      <span className="w-10 h-10 rounded-full bg-[#1B1B2A] border border-white/[0.08] flex items-center justify-center text-sm font-medium text-[#C8C9DA]">
                        {rec.peerInitial}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{rec.label}</p>
                      <p className="text-xs text-[#6F7085] truncate">{rec.methodLabel}</p>
                    </div>
                  </div>
                  <span
                    className={`font-mono text-base font-medium tabular-nums shrink-0 ${scoreColor}`}
                  >
                    {rec.scorePct}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}

/* ============================================================================
 * 2. COMPATIBILITY RESULT SCREEN
 * ============================================================================ */
interface CompatibilityResultScreenProps {
  record: CompatibilityRecord | null;
  onBack: () => void;
}

export function CompatibilityResultScreen({
  record,
  onBack,
}: CompatibilityResultScreenProps) {
  if (!record) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      className="px-4 pt-5 pb-36 space-y-6"
    >
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]"
          aria-label="Voltar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h1 className="text-xl font-semibold text-white">Resultado</h1>
      </header>

      <div className="flex items-center gap-3.5">
        <div className="flex items-center -space-x-2">
          <span className="w-12 h-12 rounded-full bg-[#13131E] border border-white/[0.06] flex items-center justify-center text-lg text-[#A0A1B8]">
            {record.userInitial}
          </span>
          <span className="w-12 h-12 rounded-full bg-[#1B1B2A] border border-white/[0.08] flex items-center justify-center text-lg text-[#C8C9DA]">
            {record.peerInitial}
          </span>
        </div>
        <p className="text-base font-medium text-white">{record.label}</p>
      </div>

      <CompatibilityGauge
        scorePct={record.scorePct}
        peerName={record.peerName}
        verdict={record.verdict}
      />

      <section className="space-y-4">
        <h2 className="text-[13px] font-medium tracking-wider uppercase text-[#8E8FA6]">
          POR CATEGORIA
        </h2>

        <div className="space-y-3.5">
          {record.categories.map((cat) => (
            <div key={cat.label} className="grid grid-cols-12 items-center gap-3">
              <span className="col-span-3 text-xs text-[#9A9BB2]">{cat.label}</span>
              <div className="col-span-7 h-2 rounded-full bg-[#1B1B29] overflow-hidden">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: cat.pct / 100 }}
                  transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full w-full origin-left rounded-full"
                  style={{ backgroundColor: cat.color }}
                />
              </div>
              <span
                className="col-span-2 text-right font-mono text-xs font-medium tabular-nums"
                style={{ color: cat.color }}
              >
                {cat.pct}%
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.06]">
        {record.sharedTags.map((tag, idx) => (
          <span
            key={tag}
            className={`px-4 py-1.5 rounded-full bg-[#151522] border border-white/[0.05] text-xs font-medium ${
              idx === 3 ? 'text-[#9A9BB2]' : 'text-[#8475F8]'
            }`}
          >
            {tag}
          </span>
        ))}
      </div>

      <div className="space-y-3">
        {record.insights.map((text, idx) => (
          <InsightCallout key={idx} text={text} />
        ))}
      </div>
    </motion.div>
  );
}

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
  onSaveDiary: (entry: Omit<DiaryEntry, 'id'>) => void;
  onDeleteDiary: (entryId: string) => void;
  onBack: () => void;
  onPlayTrack: (track: Track) => void;
  onNavigate: (screen: AppScreen) => void;
}

export function ProfileScreen({
  initialTab = 'Diário',
  events,
  diaryEntries,
  tracks,
  stats,
  bannerUrl,
  onUpdateBannerUrl,
  onSaveDiary,
  onDeleteDiary,
  onBack,
  onPlayTrack,
  onNavigate,
}: ProfileScreenProps) {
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
      trackTitle: chosen?.title ?? 'Nota livre',
      timestampLabel: '0:00 - Agora',
      createdAtLabel: `Hoje - ${hourStr}`,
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
      return 'Assim que você ouvir suas primeiras músicas importadas, seu histórico e padrões diários aparecem aqui.';
    }
    if (todayEvents.length > 0 && stats.peakHour !== null) {
      return `Você ouviu ${todayEvents.length} ${
        todayEvents.length === 1 ? 'música' : 'músicas'
      } hoje — seu horário mais forte continua próximo das ${String(stats.peakHour).padStart(
        2,
        '0'
      )}h.`;
    }
    return `Já são ${stats.totalPlays} reproduções registradas em ${stats.uniqueTracksPlayed} faixas distintas da sua coleção.`;
  }, [events.length, todayEvents.length, stats.peakHour, stats.totalPlays, stats.uniqueTracksPlayed]);

  const dynamicMemories = useMemo(() => {
    const items: Array<{ title: string; desc: string; track: Track | null }> = [];
    if (stats.obsessedTrack) {
      items.push({
        title: 'Faixa Inseparável',
        desc: `"${stats.obsessedTrack.title}" de ${stats.obsessedTrack.artist} lidera sua biblioteca com ${stats.obsessedTrack.plays} ${
          stats.obsessedTrack.plays === 1 ? 'reprodução' : 'reproduções'
        }.`,
        track: stats.obsessedTrack,
      });
    }
    if (stats.peakHour !== null) {
      const hFmt = `${String(stats.peakHour).padStart(2, '0')}h`;
      items.push({
        title: stats.peakHour >= 19 || stats.peakHour <= 4 ? 'Ritual Noturno' : 'Pulso do Dia',
        desc: `Seu pico real de audição acontece às ${hFmt}, com média de ${stats.avgTracksPerDay} ${
          stats.avgTracksPerDay === 1 ? 'faixa' : 'faixas'
        } por dia ativo.`,
        track: stats.topTracks[0] ?? null,
      });
    }
    if (stats.favoriteEra !== 'Sem era') {
      items.push({
        title: `Estante dos ${stats.favoriteEra}`,
        desc: `Os ${stats.favoriteEra} dominam o seu acervo atual, guiando o clima da sua escuta.`,
        track: stats.topTracks[1] ?? stats.topTracks[0] ?? null,
      });
    }
    return items;
  }, [stats]);

  const moodBadgeStyle = (mood: DiaryEntry['mood'], index: number) => {
    if (mood === 'Nostálgico') return 'bg-[#1D1B3B] text-[#8E7FF9]';
    if (mood === 'Calmo') {
      return index % 2 === 1
        ? 'bg-[#2C1A1C] text-[#DC6D64]'
        : 'bg-[#152B26] text-[#58CFAF]';
    }
    if (mood === 'Melancólico') return 'bg-[#2C1A1C] text-[#DC6D64]';
    return 'bg-[#1F1D3A] text-[#9C8EFF]';
  };

  const moodLabelPt = (mood: DiaryEntry['mood']) => {
    if (mood === 'Nostálgico') return 'Nostalgia';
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
          <p className="text-sm font-semibold text-white group-hover:text-[#7C6CF6] truncate">
            {ev.title}
          </p>
          <p className="text-xs text-[#7E7F96] truncate">
            {ev.artist} · {ev.album}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="font-mono text-[11px] text-[#7E7F96] tabular-nums">
            {formatDuration(ev.durationSec)}
          </p>
          <p className="text-[10px] text-[#5F6075]">{formatRelativeTimePt(ev.playedAtIso)}</p>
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
          className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]"
          aria-label="Voltar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h1 className="text-xl font-semibold tracking-wide text-white uppercase">PERFIL</h1>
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
      <div className="relative w-full h-[192px] rounded-[24px] overflow-hidden border border-white/[0.06] bg-[#14141E]">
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
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/65 border border-white/15 flex items-center justify-center text-white/85 hover:text-white active:scale-95 transition-colors"
          aria-label="Alterar imagem de capa do perfil"
          title="Alterar imagem do perfil"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2.5">
        {(['Histórico', 'Diário', 'Memórias'] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={`px-5 py-1.5 rounded-full text-xs font-medium transition-colors ${
              tab === item
                ? 'bg-[#7C6CF6] text-white'
                : 'bg-[#151520] text-[#8E8FA6] hover:text-white'
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      {tab === 'Histórico' && (
        <div className="space-y-6">
          {events.length === 0 ? (
            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-medium text-white">Nenhuma reprodução registrada</p>
              <p className="text-xs text-[#8E8FA6]">
                Reproduza suas músicas até atingir a porcentagem configurada nas Definições (padrão 90%) para registrar aqui.
              </p>
            </div>
          ) : (
            <>
              {todayEvents.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-xs font-medium tracking-wider uppercase text-[#8E8FA6]">
                    HOJE
                  </h2>
                  <div className="space-y-3">{todayEvents.slice(0, 12).map(renderEventRow)}</div>
                </section>
              )}

              {yesterdayEvents.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-xs font-medium tracking-wider uppercase text-[#8E8FA6]">
                    ONTEM
                  </h2>
                  <div className="space-y-3">
                    {yesterdayEvents.slice(0, 12).map(renderEventRow)}
                  </div>
                </section>
              )}

              {olderEvents.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-xs font-medium tracking-wider uppercase text-[#8E8FA6]">
                    ANTERIORES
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
            Ver estatísticas completas
          </button>

          <InsightCallout text={historyInsight} />
        </div>
      )}

      {tab === 'Diário' && (
        <div className="space-y-4">
          {diaryEntries.length === 0 ? (
            <div className="bg-[#12131B] border border-white/[0.05] rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm font-medium text-white">Seu Diário Musical está vazio</p>
              <p className="text-xs text-[#8E8FA6] leading-relaxed">
                Registre o que uma música te fez sentir enquanto ouve no Player ou escreva uma nota agora.
              </p>
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Escrever primeira nota</span>
              </button>
            </div>
          ) : (
            <>
              {diaryEntries.map((entry, idx) => {
                const matchedTrack = tracks.find((t) => t.id === entry.trackId);
                return (
                  <div
                    key={entry.id}
                    className="bg-[#12131B] border border-white/[0.05] rounded-[20px] p-4.5 space-y-3.5 relative group"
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
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-[#6F7085] hover:text-[#E87564] transition-opacity"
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
                        className="w-10 h-10 rounded-full bg-[#09090F] flex items-center justify-center text-[#7C6CF6] hover:bg-[#7C6CF6] hover:text-white transition-colors shrink-0 active:scale-95"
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
                        <span className="font-mono text-xs text-[#6F7085] whitespace-nowrap shrink-0">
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
                className="w-full py-3 rounded-full bg-[#151520] hover:bg-[#1D1D2D] border border-white/[0.06] text-xs font-medium text-[#A497FF] inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova entrada no diário</span>
              </button>
            </>
          )}

          {composerOpen && (
            <div
              className="fixed inset-0 z-50 bg-black/78 flex items-end sm:items-center justify-center p-4"
              onClick={() => setComposerOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[364px] bg-[#13131C] border border-white/10 rounded-3xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-white">Diário Musical</h3>
                  <button
                    type="button"
                    onClick={() => setComposerOpen(false)}
                    className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[#9A9BB2]"
                    aria-label="Fechar"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(['Nostálgico', 'Calmo', 'Melancólico', 'Energético'] as DiaryMood[]).map(
                    (m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDiaryMood(m)}
                        className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                          diaryMood === m
                            ? 'bg-[#7C6CF6] text-white'
                            : 'bg-[#1A1A28] text-[#8E8FA6]'
                        }`}
                      >
                        {moodLabelPt(m)}
                      </button>
                    )
                  )}
                </div>

                {tracks.length > 0 && (
                  <div>
                    <label className="text-[11px] text-[#8E8FA6] block mb-1">Música</label>
                    <select
                      value={diaryTrackId}
                      onChange={(e) => setDiaryTrackId(e.target.value)}
                      className="w-full bg-[#0B0B11] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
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
                  placeholder="Esta música faz-me lembrar..."
                  className="w-full bg-[#0B0B11] border border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder:text-[#5F6075] focus:border-[#7C6CF6] focus:outline-none resize-none"
                />

                <button
                  type="button"
                  onClick={handleCreateDiaryNote}
                  disabled={!diaryNote.trim()}
                  className="w-full py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  Salvar no Diário
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'Memórias' && (
        <div className="space-y-3.5">
          {dynamicMemories.length === 0 ? (
            <div className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-medium text-white">Sem memórias formadas ainda</p>
              <p className="text-xs text-[#8E8FA6]">
                Conforme você escuta suas músicas, o Sounder cria marcos reais sobre seus hábitos.
              </p>
            </div>
          ) : (
            dynamicMemories.map((mem) => (
              <button
                key={mem.title}
                type="button"
                onClick={() => mem.track && onPlayTrack(mem.track)}
                className="w-full bg-[#13131C] border border-white/[0.05] hover:border-[#7C6CF6]/50 rounded-2xl p-4 text-left flex items-center gap-3.5 transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-[#1E1B3A] flex items-center justify-center text-[#7C6CF6] shrink-0">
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
}

export function SettingsScreen({
  settings,
  songCount,
  availableFolders,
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
}: SettingsScreenProps) {
  const { tr } = useI18n();
  const [scanning, setScanning] = useState(false);
  const [scanDone, setScanDone] = useState(false);
  const [clearedToast, setClearedToast] = useState(false);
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

  const [lastFmCfg, setLastFmCfg] = useState(() => loadLastFmConfig());
  const [lastFmQueueLen, setLastFmQueueLen] = useState(() => loadLastFmQueue().length);
  const [showLastFmPanel, setShowLastFmPanel] = useState(false);
  const [showLastFmApiAdvanced, setShowLastFmApiAdvanced] = useState(false);
  const [appScrobbleEnabled, setAppScrobbleEnabled] = useState(() => {
    try {
      return localStorage.getItem('sounder_app_scrobble_broadcast') !== '0';
    } catch {
      return true;
    }
  });
  const [installedScrobblers, setInstalledScrobblers] = useState<
    Array<{ packageName: string; label: string }>
  >([]);
  const [lfmApiKey, setLfmApiKey] = useState(() => loadLastFmConfig().apiKey);
  const [lfmApiSecret, setLfmApiSecret] = useState(() => loadLastFmConfig().apiSecret);
  const [lfmUsername, setLfmUsername] = useState(() => loadLastFmConfig().username);
  const [lfmPassword, setLfmPassword] = useState('');
  const [lfmBusy, setLfmBusy] = useState(false);
  const [lfmFeedback, setLfmFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (isNativeAndroidApp()) {
      void getInstalledScrobblerAppsNative().then(setInstalledScrobblers);
    }
    return subscribeLastFmState(() => {
      const next = loadLastFmConfig();
      setLastFmCfg(next);
      setLastFmQueueLen(loadLastFmQueue().length);
    });
  }, []);

  const lfmConnected = isLastFmConnected(lastFmCfg);

  const handleConnectLastFm = async () => {
    setLfmBusy(true);
    setLfmFeedback(null);
    try {
      const res = await authenticateLastFmMobileSession({
        apiKey: lfmApiKey,
        apiSecret: lfmApiSecret,
        username: lfmUsername,
        password: lfmPassword,
      });
      if (res.ok) {
        setLfmPassword('');
        setLfmFeedback({
          tone: 'ok',
          text:
            settings.language === 'en'
              ? `Connected to Last.fm as @${res.username}`
              : `Conectado ao Last.fm como @${res.username}`,
        });
      } else {
        setLfmFeedback({
          tone: 'err',
          text: res.error || (settings.language === 'en' ? 'Connection failed' : 'Falha ao conectar'),
        });
      }
    } finally {
      setLfmBusy(false);
    }
  };

  const handleSyncLastFmNow = async () => {
    setLfmBusy(true);
    setLfmFeedback(null);
    try {
      const res = await syncLastFmQueue();
      if (res.error) {
        setLfmFeedback({ tone: 'err', text: res.error });
      } else {
        setLfmFeedback({
          tone: 'ok',
          text:
            settings.language === 'en'
              ? `Synced ${res.synced} scrobble(s). Pending: ${res.remaining}.`
              : `${res.synced} scrobble(s) sincronizado(s). Pendentes: ${res.remaining}.`,
        });
      }
    } finally {
      setLfmBusy(false);
    }
  };

  useBackHandler(feedbackOpen, () => setFeedbackOpen(false));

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
                ? 'Enable "All files access" for Sounder Music in Android settings and try again.'
                : 'Ative "Acesso a todos os arquivos" para o Sounder Music nas configurações do Android e tente novamente.',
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="px-4 pt-5 pb-36 space-y-7"
    >
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="w-9 h-9 rounded-full bg-[#151520] border border-white/[0.06] flex items-center justify-center text-[#D4D5E2]"
          aria-label={tr('Voltar', 'Back')}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h1 className="text-xl font-semibold tracking-wide text-white uppercase">
          {tr('DEFINIÇÕES', 'SETTINGS')}
        </h1>
      </header>

      {/* APARÊNCIA: Tema Claro / Escuro + Idioma */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[#7E7F96] pb-0.5">
          {tr('APARÊNCIA', 'APPEARANCE')}
        </h2>

        <div className="bg-[#12121B] border border-white/[0.05] rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#1E1D36] text-[#7C6CF6] flex items-center justify-center shrink-0">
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
              <p className="text-xs text-[#6F7085] mt-0.5">
                {(settings.theme ?? 'dark') === 'light'
                  ? tr('Modo claro suave ativado', 'Soft light mode enabled')
                  : tr('Modo escuro padrão ativado', 'Default dark mode enabled')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#171722] border border-white/[0.05]">
            {(
              [
                { id: 'dark', label: tr('Escuro', 'Dark'), Icon: Moon },
                { id: 'light', label: tr('Claro', 'Light'), Icon: Sun },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = (settings.theme ?? 'dark') === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: id })}
                  className={`py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                      : 'text-[#8E8FA6] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Idioma / Language Selector */}
        <div className="bg-[#12121B] border border-white/[0.05] rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#132924] text-[#5EE0B5] flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white">
                {tr('Idioma', 'Language')}
              </p>
              <p className="text-xs text-[#6F7085] mt-0.5">
                {(settings.language ?? 'pt') === 'en'
                  ? 'English selected'
                  : 'Português selecionado'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#171722] border border-white/[0.05]">
            {(
              [
                { id: 'pt', label: 'Português' },
                { id: 'en', label: 'English' },
              ] as const
            ).map(({ id, label }) => {
              const active = (settings.language ?? 'pt') === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onUpdateSettings({ language: id })}
                  className={`py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                      : 'text-[#8E8FA6] hover:text-white'
                  }`}
                >
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="space-y-2 pt-2 border-t border-white/[0.06]">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[#7E7F96] pb-1">
          {tr('BIBLIOTECA', 'LIBRARY')}
        </h2>

        <div className="divide-y divide-white/[0.05]">
          <button
            type="button"
            onClick={onTriggerImportFiles}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#1E1D36] text-[#7C6CF6] flex items-center justify-center shrink-0">
                <Upload className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Importar arquivos de música</p>
                <p className="text-xs text-[#6F7085] mt-0.5">
                  {songCount} {songCount === 1 ? 'música importada' : 'músicas importadas'} (MP3, FLAC, WAV)
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onTriggerImportFolder}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#132924] text-[#5EE0B5] flex items-center justify-center shrink-0">
                <FolderUp className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Pastas de música</p>
                <p className="text-xs text-[#6F7085] mt-0.5">
                  {settings.foldersCount} {settings.foldersCount === 1 ? 'importação' : 'importações'} · importar pasta inteira
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          {isNative && (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setShowAndroidPathPanel((v) => !v)}
                className="w-full flex items-center justify-between gap-3 py-3.5 text-left hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#221A34] text-[#C8C0FF] flex items-center justify-center shrink-0">
                    <FolderSearch className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      {settings.language === 'en'
                        ? 'Android/data or custom path'
                        : 'Pasta Android/data ou caminho'}
                    </p>
                    <p className="text-xs text-[#6F7085] mt-0.5 truncate">
                      {settings.language === 'en'
                        ? 'Direct scan (All files access) or folder shortcut'
                        : 'Acesso direto (Todos os arquivos) ou atalho do seletor'}
                    </p>
                  </div>
                </div>
                <ChevronRight
                  className={`w-4 h-4 text-[#6F7085] shrink-0 transition-transform ${
                    showAndroidPathPanel ? 'rotate-90' : ''
                  }`}
                />
              </button>

              {showAndroidPathPanel && (
                <div className="mb-3 rounded-2xl border border-white/[0.08] bg-[#12121A] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {['Android/data/com.symfonium.app', 'Music', 'Download'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAndroidFolderPath(preset)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          androidFolderPath === preset
                            ? 'bg-[#7C6CF6]/20 border-[#7C6CF6]/50 text-[#D8D0FF]'
                            : 'bg-white/[0.04] border-white/[0.08] text-[#9A9BB0] hover:text-white'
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
                    className="w-full rounded-xl bg-[#0B0B10] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-[#5F6076] focus:outline-none focus:border-[#7C6CF6]/60"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={androidPathBusy || !androidFolderPath.trim()}
                      onClick={() => void handleScanDirectAndroidPath()}
                      className="px-3 py-2 rounded-xl bg-[#7C6CF6] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition-opacity"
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
                          ? 'bg-[#12261F] border-[#5EE0B5]/30 text-[#7CECC6]'
                          : androidPathStatus.tone === 'warn'
                            ? 'bg-[#262012] border-amber-400/30 text-amber-200'
                            : 'bg-[#281418] border-rose-400/30 text-rose-200'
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
              <div className="w-10 h-10 rounded-xl bg-[#1A1B2A] text-[#A293FF] flex items-center justify-center shrink-0">
                {scanning ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : scanDone ? (
                  <Check className="w-4 h-4 text-[#5EE0B5]" />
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
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          <button
            type="button"
            disabled={metadataScanStatus.running}
            onClick={onEnrichMissingMetadata}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors disabled:opacity-75"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#1E1D36] text-[#5EE0B5] flex items-center justify-center shrink-0">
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
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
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
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          {/* Filtro / Lista Negra de Pastas & Áudios Curtos */}
          <div className="py-4 space-y-3.5">
            <button
              type="button"
              onClick={() => setShowBlacklistManager((v) => !v)}
              className="w-full flex items-center justify-between gap-3 text-left"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#271C36] text-[#B7A9FF] flex items-center justify-center shrink-0">
                  <Filter className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    Lista negra de pastas e áudios curtos
                  </p>
                  <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                    {ignoredFolders.length === 0 && minTrackDurationSec === 0
                      ? 'Oculte WhatsApp Audio, gravações ou faixas muito curtas'
                      : [
                          ignoredFolders.length > 0
                            ? `${ignoredFolders.length} ${
                                ignoredFolders.length === 1 ? 'pasta oculta' : 'pastas ocultas'
                              }`
                            : null,
                          minTrackDurationSec > 0 ? `ignorar < ${minTrackDurationSec}s` : null,
                          hiddenByFilterCount > 0
                            ? `${hiddenByFilterCount} ${
                                hiddenByFilterCount === 1 ? 'faixa filtrada' : 'faixas filtradas'
                              }`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                  </p>
                </div>
              </div>
              <ChevronRight
                className={`w-4 h-4 text-[#6F7085] shrink-0 transition-transform duration-200 ${
                  showBlacklistManager ? 'rotate-90 text-[#A99BFF]' : ''
                }`}
              />
            </button>

            {showBlacklistManager && (
              <div className="bg-[#12121B] border border-white/[0.06] rounded-2xl p-3.5 space-y-4">
                {/* 1. Filtro de duração mínima */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-white">Ignorar áudios curtos</p>
                    <span className="text-[11px] text-[#7E7F96]">
                      {minTrackDurationSec > 0 ? `Mínimo ${minTrackDurationSec}s` : 'Desativado'}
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
                          className={`py-2 px-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                              : 'bg-[#191926] text-[#9A9BB2] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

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
                              ? 'bg-[#2C1A24] border-[#E87564]/45 text-[#FF9B8D]'
                              : 'bg-[#171723] border-white/[0.06] text-[#9A9BB2] hover:text-white'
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
                      <span className="text-[11px] text-[#7E7F96]">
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
                            className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#171723] border border-white/[0.04]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Folder
                                className={`w-4 h-4 shrink-0 ${
                                  ignored ? 'text-[#E87564]' : 'text-[#8F80FF]'
                                }`}
                              />
                              <div className="min-w-0">
                                <p
                                  className={`text-xs font-medium truncate ${
                                    ignored ? 'text-[#8E8FA6] line-through' : 'text-white'
                                  }`}
                                >
                                  {folder.name}
                                </p>
                                <p className="text-[10px] text-[#6F7085]">
                                  {folder.count} {folder.count === 1 ? 'faixa' : 'faixas'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleIgnoredFolder(folder.name)}
                              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                                ignored
                                  ? 'bg-[#2C1A24] text-[#FF9B8D] border border-[#E87564]/35'
                                  : 'bg-[#1D2B27] text-[#5EE0B5] border border-[#5EE0B5]/25'
                              }`}
                            >
                              {ignored ? 'Oculta' : 'Incluída'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 4. Adicionar pasta personalizada */}
                <div className="space-y-2 pt-2 border-t border-white/[0.05]">
                  <p className="text-xs font-medium text-white">Ignorar pasta por nome</p>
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
                      placeholder="Ex: Telegram Audio, Podcasts..."
                      className="flex-1 min-w-0 bg-[#171723] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white placeholder-[#5F6075] outline-none focus:border-[#7C6CF6]/60"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomIgnoredFolder}
                      disabled={!customIgnoredFolder.trim()}
                      className="w-9 h-9 rounded-xl bg-[#7C6CF6] theme-keep-dark text-white flex items-center justify-center shrink-0 disabled:opacity-40"
                      aria-label="Adicionar pasta à lista negra"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {customOnlyIgnoredFolders.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {customOnlyIgnoredFolders.map((name) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#2C1A24] border border-[#E87564]/40 text-[11px] text-[#FF9B8D]"
                        >
                          <EyeOff className="w-3 h-3 shrink-0" />
                          <span className="truncate max-w-[160px]">{name}</span>
                          <button
                            type="button"
                            onClick={() => toggleIgnoredFolder(name)}
                            className="hover:text-white"
                            aria-label={`Remover ${name} da lista negra`}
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
              <div className="w-10 h-10 rounded-xl bg-[#2D1A1C] text-[#E87564] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Auto atualização</p>
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                  Atualiza estatísticas em tempo real ao reproduzir
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.autoUpdate}
              onClick={() => onUpdateSettings({ autoUpdate: !settings.autoUpdate })}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                settings.autoUpdate ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
              }`}
              aria-label="Alternar auto atualização"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  settings.autoUpdate ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="space-y-2 pt-2 border-t border-white/[0.06]">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[#7E7F96] pb-1">
          REPRODUÇÕES
        </h2>

        <div className="divide-y divide-white/[0.05]">
          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#1E1D36] text-[#7C6CF6] flex items-center justify-center shrink-0">
                <FastForward className="w-4 h-4" fill="currentColor" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Reprodução sem pausas (Gapless)</p>
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                  {(settings.gaplessPlayback ?? true)
                    ? `Pré-carregamento ativo · ${songCount} ${songCount === 1 ? 'faixa' : 'faixas'}`
                    : 'Desativado · pequena pausa natural entre faixas'}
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
                (settings.gaplessPlayback ?? true) ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
              }`}
              aria-label="Alternar reprodução sem pausas (Gapless)"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  (settings.gaplessPlayback ?? true) ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#221F3B] text-[#8E7FF9] flex items-center justify-center shrink-0">
                  <Sliders className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">Crossfade entre faixas</p>
                  <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                    {settings.fadeSeconds === 0
                      ? 'Desativado (usa Gapless quando ativo)'
                      : `Mistura suave de ${settings.fadeSeconds}s entre músicas`}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-[#A598FF] tabular-nums shrink-0">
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
                    className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                        : 'bg-[#171722] text-[#8E8FA6] hover:text-white'
                    }`}
                  >
                    {sec === 0 ? 'Desativado' : `${sec}s`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#162338] text-[#6AA9FF] flex items-center justify-center shrink-0">
                <Bluetooth className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  Tocar ao conectar Bluetooth / fone
                </p>
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                  Retoma ao conectar fone ou Bluetooth (pausa automática ao desconectar sempre ativa)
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
                settings.autoPlayOnBluetoothConnect ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
              }`}
              aria-label="Alternar tocar automaticamente ao conectar Bluetooth ou fone"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  settings.autoPlayOnBluetoothConnect ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#152925] text-[#5EE0B5] flex items-center justify-center shrink-0">
                  <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">Contabilizar reprodução</p>
                  <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                    Conta nas estatísticas ao atingir {settings.playCountThresholdPct ?? 90}% da música
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold text-[#5EE0B5] tabular-nums shrink-0">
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
                    className={`px-3 py-1 rounded-full text-[11px] font-mono font-semibold transition-colors ${
                      active
                        ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                        : 'bg-[#171722] text-[#8E8FA6] hover:text-white'
                    }`}
                  >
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
                aria-label="Porcentagem mínima para contabilizar reprodução"
                className="w-full accent-[#7C6CF6] h-1.5 bg-[#222234] rounded-full cursor-pointer"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#2D1A1C] text-[#E87564] flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Replay gain</p>
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                  Normaliza o volume entre faixas automaticamente
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.replayGain}
              onClick={() => onUpdateSettings({ replayGain: !settings.replayGain })}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                settings.replayGain ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
              }`}
              aria-label="Alternar Replay gain"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  settings.replayGain ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Last.fm Scrobbler (Conectar aplicativo sem API) */}
          <div className="py-1">
            <button
              type="button"
              onClick={() => setShowLastFmPanel((v) => !v)}
              className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#2E1418] text-[#F4435C] flex items-center justify-center shrink-0">
                  <Radio className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">Last.fm Scrobbler</p>
                  <p className="text-xs text-[#6F7085] mt-0.5 truncate">
                    {lfmConnected
                      ? settings.language === 'en'
                        ? `@${lastFmCfg.username} · ${lastFmQueueLen} offline pending · ${lastFmCfg.totalScrobbled} sent`
                        : `@${lastFmCfg.username} · ${lastFmQueueLen} na fila offline · ${lastFmCfg.totalScrobbled} enviados`
                      : appScrobbleEnabled
                        ? installedScrobblers.length > 0
                          ? settings.language === 'en'
                            ? `App connect active (${installedScrobblers.map((a) => a.label).join(', ')})`
                            : `Conectado via app (${installedScrobblers.map((a) => a.label).join(', ')})`
                          : settings.language === 'en'
                            ? 'App connect active (Last.fm / Pano Scrobbler)'
                            : 'Conectar via app (Last.fm / Pano Scrobbler)'
                        : settings.language === 'en'
                          ? 'Tap to connect Last.fm or Pano Scrobbler'
                          : 'Toque para conectar o aplicativo Last.fm'}
                  </p>
                </div>
              </div>
              <ChevronRight
                className={`w-4 h-4 text-[#6F7085] shrink-0 transition-transform ${
                  showLastFmPanel ? 'rotate-90' : ''
                }`}
              />
            </button>

            {showLastFmPanel && (
              <div className="mb-3 rounded-2xl border border-white/[0.08] bg-[#12121A] p-3.5 space-y-3">
                {/* Primary: App-to-App Connection (Zero API Key, Zero Pro) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {settings.language === 'en'
                          ? 'Connect via Last.fm / Pano Scrobbler app'
                          : 'Conectar via aplicativo (sem API)'}
                      </p>
                      <p className="text-[11px] text-[#8E90A6] leading-relaxed mt-0.5">
                        {settings.language === 'en'
                          ? 'Sends full MediaSession + track duration & scrobble broadcasts to your installed Last.fm or Pano Scrobbler app, which caches offline plays automatically.'
                          : 'Envia os dados completos da faixa (duração, artista, álbum e posição) para o app Last.fm ou Pano Scrobbler no celular, que salva offline e sincroniza com o horário certo.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={appScrobbleEnabled}
                      onClick={() => {
                        const next = !appScrobbleEnabled;
                        setAppScrobbleEnabled(next);
                        try {
                          localStorage.setItem('sounder_app_scrobble_broadcast', next ? '1' : '0');
                        } catch {}
                      }}
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        appScrobbleEnabled ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          appScrobbleEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {installedScrobblers.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {installedScrobblers.map((app) => (
                        <button
                          key={app.packageName}
                          type="button"
                          onClick={() => void openScrobblerAppNative(app.packageName)}
                          className="px-3 py-1.5 rounded-xl bg-[#142921] border border-[#5EE0B5]/30 text-[#7CECC6] text-[11px] font-medium hover:bg-[#19352A] transition-colors"
                        >
                          {settings.language === 'en'
                            ? `Open ${app.label}`
                            : `Abrir ${app.label}`}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void openScrobblerAppNative()}
                      className="w-full px-3 py-2 rounded-xl bg-[#F4435C] text-white text-xs font-semibold hover:opacity-95 transition-opacity"
                    >
                      {settings.language === 'en'
                        ? 'Install / Open Last.fm app'
                        : 'Instalar / Abrir aplicativo Last.fm'}
                    </button>
                  )}
                </div>

                {/* Secondary: Direct Last.fm Account (only if user wants built-in offline queue) */}
                {lfmConnected ? (
                  <div className="pt-2.5 border-t border-white/[0.06] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          @{lastFmCfg.username}
                        </p>
                        <p className="text-[11px] text-[#7E7F96]">
                          {settings.language === 'en'
                            ? `${lastFmQueueLen} queued offline · ${lastFmCfg.totalScrobbled} total scrobbles`
                            : `${lastFmQueueLen} na fila offline · ${lastFmCfg.totalScrobbled} scrobbles enviados`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          disconnectLastFm();
                          setLfmFeedback(null);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.06] text-[11px] text-rose-300 hover:bg-rose-500/15 transition-colors"
                      >
                        {settings.language === 'en' ? 'Disconnect' : 'Desconectar'}
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-xs text-white/85">
                      <span>
                        {settings.language === 'en'
                          ? 'Auto-scrobble tracks'
                          : 'Scrobble automático'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={lastFmCfg.enabled}
                        onClick={() => saveLastFmConfig({ enabled: !lastFmCfg.enabled })}
                        className={`w-10 h-6 rounded-full p-0.5 transition-colors ${
                          lastFmCfg.enabled ? 'bg-[#7C6CF6]' : 'bg-[#232334]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            lastFmCfg.enabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={lfmBusy}
                      onClick={() => void handleSyncLastFmNow()}
                      className="w-full px-3 py-2 rounded-xl bg-[#7C6CF6] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition-opacity"
                    >
                      {lfmBusy
                        ? settings.language === 'en'
                          ? 'Syncing...'
                          : 'Sincronizando...'
                        : settings.language === 'en'
                          ? `Sync offline queue now (${lastFmQueueLen})`
                          : `Sincronizar fila offline agora (${lastFmQueueLen})`}
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => setShowLastFmApiAdvanced((v) => !v)}
                      className="text-[11px] text-[#8E90A6] hover:text-white transition-colors"
                    >
                      {showLastFmApiAdvanced
                        ? settings.language === 'en'
                          ? 'Hide advanced API login'
                          : 'Ocultar login avançado por API'
                        : settings.language === 'en'
                          ? 'Advanced: connect with own API Key'
                          : 'Avançado: conectar com API Key própria'}
                    </button>

                    {showLastFmApiAdvanced && (
                      <div className="mt-2.5 space-y-2">
                        <input
                          type="text"
                          value={lfmApiKey}
                          onChange={(e) => setLfmApiKey(e.target.value)}
                          placeholder="Last.fm API Key"
                          className="w-full rounded-xl bg-[#0B0B10] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-[#5F6076] focus:outline-none focus:border-[#7C6CF6]/60"
                        />
                        <input
                          type="password"
                          value={lfmApiSecret}
                          onChange={(e) => setLfmApiSecret(e.target.value)}
                          placeholder="Last.fm API Secret"
                          className="w-full rounded-xl bg-[#0B0B10] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-[#5F6076] focus:outline-none focus:border-[#7C6CF6]/60"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={lfmUsername}
                            onChange={(e) => setLfmUsername(e.target.value)}
                            placeholder={settings.language === 'en' ? 'Username' : 'Usuário'}
                            className="w-full rounded-xl bg-[#0B0B10] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-[#5F6076] focus:outline-none focus:border-[#7C6CF6]/60"
                          />
                          <input
                            type="password"
                            value={lfmPassword}
                            onChange={(e) => setLfmPassword(e.target.value)}
                            placeholder={settings.language === 'en' ? 'Password' : 'Senha'}
                            className="w-full rounded-xl bg-[#0B0B10] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-[#5F6076] focus:outline-none focus:border-[#7C6CF6]/60"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={lfmBusy}
                          onClick={() => void handleConnectLastFm()}
                          className="w-full px-3 py-2 rounded-xl bg-white/[0.08] text-white text-xs font-semibold hover:bg-white/[0.12] disabled:opacity-50 transition-colors"
                        >
                          {lfmBusy
                            ? settings.language === 'en'
                              ? 'Connecting...'
                              : 'Conectando...'
                            : settings.language === 'en'
                              ? 'Connect Last.fm'
                              : 'Conectar ao Last.fm'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {(lfmFeedback || lastFmCfg.lastError) && (
                  <p
                    className={`text-[11px] leading-relaxed rounded-xl px-3 py-2 border ${
                      lfmFeedback?.tone === 'ok'
                        ? 'bg-[#12261F] border-[#5EE0B5]/30 text-[#7CECC6]'
                        : 'bg-[#281418] border-rose-400/30 text-rose-200'
                    }`}
                  >
                    {lfmFeedback?.text || lastFmCfg.lastError}
                  </p>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenOnboarding}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#1E1B3A] text-[#7C6CF6] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Ver introdução e permissões</p>
                <p className="text-xs text-[#6F7085] mt-0.5">
                  Reabrir boas-vindas e configuração inicial
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          <PWAInstallButton variant="settings" />
        </div>
      </section>

      {/* BACKUP E RESTAURAÇÃO DE ESTATÍSTICAS */}
      <section className="space-y-2.5 pt-2 border-t border-white/[0.06]">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[#7E7F96] pb-0.5">
          ESTATÍSTICAS E BACKUP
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
            className={`rounded-2xl px-3.5 py-3 border flex items-start gap-2.5 text-xs leading-relaxed ${
              backupNotice.kind === 'success'
                ? 'bg-[#122620] border-[#5EE0B5]/35 text-[#A7F3D0]'
                : 'bg-[#2B161B] border-[#E87564]/40 text-[#FCA5A5]'
            }`}
          >
            {backupNotice.kind === 'success' ? (
              <ShieldCheck className="w-4 h-4 text-[#5EE0B5] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#E87564] shrink-0 mt-0.5" />
            )}
            <span className="flex-1">{backupNotice.message}</span>
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              className="opacity-70 hover:opacity-100 shrink-0"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="divide-y divide-white/[0.05]">
          <button
            type="button"
            onClick={handleExportClick}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#132924] text-[#5EE0B5] flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Exportar backup das estatísticas</p>
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                  Salva histórico ({playsCount} plays), diário ({diaryCount}) e preferências em JSON
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => backupFileInputRef.current?.click()}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#1E1D36] text-[#8E7FF9] flex items-center justify-center shrink-0">
                <FileUp className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Importar e restaurar backup</p>
                <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                  Valida o arquivo .json antes de substituir seus dados atuais
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              onClearStats();
              setClearedToast(true);
              window.setTimeout(() => setClearedToast(false), 2200);
            }}
            className="w-full flex items-center justify-between gap-3 py-4 text-left hover:bg-white/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#2B171B] text-[#E87564] flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">
                  {clearedToast ? 'Estatísticas zeradas!' : 'Zerar histórico de estatísticas'}
                </p>
                <p className="text-xs text-[#6F7085] mt-0.5">
                  Mantém suas músicas importadas ({playsCount} plays registrados)
                </p>
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* FEEDBACK E SUPORTE (Bugs e Sugestões) */}
      <section className="space-y-2.5 pt-2 border-t border-white/[0.06]">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[#7E7F96] pb-0.5">
          {tr('FEEDBACK E SUPORTE', 'FEEDBACK & SUPPORT')}
        </h2>

        <button
          type="button"
          onClick={() => {
            setFeedbackCopied(false);
            setFeedbackOpen(true);
          }}
          className="w-full bg-[#12121B] border border-white/[0.06] hover:border-[#7C6CF6]/45 rounded-2xl p-4 flex items-center justify-between gap-3 text-left transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#1E1D36] text-[#A599FF] flex items-center justify-center shrink-0">
              <MessageSquarePlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">
                {tr('Enviar bug ou sugestão', 'Report a bug or suggestion')}
              </p>
              <p className="text-xs text-[#6F7085] mt-0.5 leading-snug">
                {tr(
                  'Ajude a melhorar o Sounder Music com ideias ou relatos de erros',
                  'Help improve Sounder Music with ideas or issue reports'
                )}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#6F7085] shrink-0" />
        </button>
      </section>

      <footer className="pt-4 pb-2 text-center">
        <p className="text-xs text-[#8E8FA6]">
          {tr('Feito com', 'Made with')} <span className="text-[#E87564]">♥</span>{' '}
          {tr('por', 'by')}{' '}
          <strong className="font-semibold text-white">Mauro Vemba</strong>{' '}
          {tr('em', 'in')}{' '}
          <strong className="font-semibold text-[#A599FF]">Angola</strong>
        </p>
      </footer>

      {/* Bug / Suggestion Feedback Modal */}
      {feedbackOpen && (
        <div
          onClick={() => setFeedbackOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] bg-[#14141F] border border-white/[0.08] rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#1E1D36] text-[#A599FF] flex items-center justify-center shrink-0">
                  {feedbackKind === 'bug' ? (
                    <Bug className="w-4 h-4 text-[#E87564]" />
                  ) : (
                    <Lightbulb className="w-4 h-4 text-[#5EE0B5]" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-white">
                    {tr('Enviar feedback', 'Send feedback')}
                  </h3>
                  <p className="text-[11px] text-[#7E7F96]">
                    {tr('Sounder Music v1.0', 'Sounder Music v1.0')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackOpen(false)}
                className="w-8 h-8 rounded-full bg-[#1C1C2A] text-[#9A9BB2] hover:text-white flex items-center justify-center shrink-0"
                aria-label={tr('Fechar', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#171722] border border-white/[0.05]">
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
                    className={`py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#7C6CF6] theme-keep-dark text-white'
                        : 'text-[#8E8FA6] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-[#9A9BB2] block">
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
                className="w-full rounded-2xl bg-[#0E0E16] border border-white/[0.08] px-3.5 py-2.5 text-xs text-white placeholder:text-[#5E6075] focus:outline-none focus:border-[#7C6CF6] resize-none"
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
                className="flex-1 py-2.5 rounded-full bg-[#1C1C2A] hover:bg-[#252538] text-xs font-medium text-[#D2D3E4] inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {feedbackCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#5EE0B5]" />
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
                className="flex-1 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] theme-keep-dark text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors"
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
          className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] bg-[#14141F] border border-white/[0.08] rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#132924] text-[#5EE0B5] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-white">Backup validado</h3>
                  <p className="text-[11px] text-[#7E7F96] truncate">{pendingRestore.filename}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="w-8 h-8 rounded-full bg-[#1C1C2A] text-[#9A9BB2] hover:text-white flex items-center justify-center shrink-0"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-[#191927] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalEvents}
                </p>
                <p className="text-[11px] text-[#7E7F96]">Reproduções</p>
              </div>
              <div className="rounded-xl bg-[#191927] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalDiaryEntries}
                </p>
                <p className="text-[11px] text-[#7E7F96]">Notas no Diário</p>
              </div>
              <div className="rounded-xl bg-[#191927] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalTracksWithStats}
                </p>
                <p className="text-[11px] text-[#7E7F96]">Faixas com dados</p>
              </div>
              <div className="rounded-xl bg-[#191927] py-2.5 px-2">
                <p className="font-mono text-base font-semibold text-white tabular-nums">
                  {pendingRestore.preview.totalPlaylists}
                </p>
                <p className="text-[11px] text-[#7E7F96]">Playlists</p>
              </div>
            </div>

            <p className="text-xs text-[#9A9BB2] leading-relaxed">
              Exportado em{' '}
              <strong className="text-white font-medium">
                {new Date(pendingRestore.preview.exportedAtIso).toLocaleString('pt-BR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </strong>
              . Ao aplicar, suas estatísticas e histórico atuais serão substituídos pelos dados
              deste backup. Suas músicas locais serão mantidas.
            </p>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="flex-1 py-2.5 rounded-full bg-[#1C1C2A] hover:bg-[#252538] text-xs font-medium text-[#B8B9CC] transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="flex-1 py-2.5 rounded-full bg-[#7C6CF6] hover:bg-[#8C7EF8] theme-keep-dark text-xs font-semibold text-white transition-colors"
              >
                Aplicar backup
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}
