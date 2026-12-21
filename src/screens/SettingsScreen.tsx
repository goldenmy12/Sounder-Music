import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  AudioLines,
  AudioWaveform,
  BookOpen,
  Blend,
  Bluetooth,
  Bug,
  ChartNoAxesColumn,
  Check,
  ChevronLeft,
  CircleHelp,
  Copy,
  Crown,
  Disc3,
  Download,
  EyeOff,
  FastForward,
  FileUp,
  Filter,
  Folder,
  FolderPlus,
  FolderSync,
  FolderUp,
  Globe,
  ImageDown,
  Library,
  Lightbulb,
  Lock,
  MessageSquarePlus,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  SlidersVertical,
  Smile,
  Sun,
  Tag,
  Trash2,
  Upload,
  Vibrate,
  Volume2,
  X,
  Image as ImageIcon,
} from 'lucide-react';
import type { BillingState } from '../audio/billingService';
import {
  isNativeAndroidApp,
  pickAndScanFolderNative,
  requestAllFilesAccessNative,
  scanDirectPathNative,
} from '../audio/nativeBridge';
import {
  LIBRARY_FORMATS,
  libraryFormatLabel,
  trackLibraryFormat,
  type LibraryFormat,
} from '../audio/trackFormat';
import {
  validateStatsBackupJson,
  type SounderStatsBackup,
  type StatsBackupPreview,
} from '../analytics/statsBackup';
import { PrivacyPolicy } from '../components/settings/PrivacyPolicy';
import { SettingsChoice, SettingsGroup, SettingsLink, SettingsSwitch } from '../components/settings/SettingsRows';
import { settingsResume } from '../components/settings/settingsResume';
import { ActiveIndicator } from '../components/ui/SounderUi';
import { UnlimitedBadge } from '../components/UnlimitedPaywallModal';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n } from '../i18n/translations';
import type { AppSettings, Track } from '../types/music';
import { setHapticsEnabled, triggerHaptic } from '../utils/haptics';
import { springSnappy } from '../utils/motion';
import { setUserName, useUserName } from '../utils/userName';

const BLACKLIST_FOLDER_PRESETS = [
  'WhatsApp Audio',
  'Recordings',
  'Notifications',
  'Ringtones',
  'Alarms',
  'Voice Recorder',
];

const SHORT_AUDIO_SECONDS = [0, 15, 30, 60];

/** Every page of Settings and the one it goes back to */
const PARENT = {
  root: null,
  general: 'root',
  look: 'root',
  'look-player': 'look',
  sound: 'root',
  'sound-quality': 'sound',
  'sound-blend': 'sound',
  library: 'root',
  'library-add': 'library',
  'library-filters': 'library',
  'library-tags': 'library',
  stats: 'root',
  help: 'root',
  privacy: 'help',
} as const;
type SettingsPage = keyof typeof PARENT;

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
  onOpenEqualizer: () => void;
  /** Looks for new files in the folders already chosen */
  onRefreshLibrary: () => Promise<void>;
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
  onOpenEqualizer,
  onRefreshLibrary,
  billing,
  onOpenPaywall,
}: SettingsScreenProps) {
  const { tr } = useI18n();

  const [nav, setNav] = useState<{ page: SettingsPage; from: 1 | -1 | 0 }>(() => {
    const page = settingsResume.page in PARENT ? (settingsResume.page as SettingsPage) : 'root';
    settingsResume.page = 'root';
    return { page, from: 0 };
  });
  const page = nav.page;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollTops = useRef<Partial<Record<SettingsPage, number>>>({});
  const scrollHost = () => rootRef.current?.closest<HTMLElement>('.screen-scroll') ?? null;
  const open = (next: SettingsPage) => {
    triggerHaptic('selection');
    scrollTops.current[page] = scrollHost()?.scrollTop ?? 0;
    scrollTops.current[next] = 0;
    setNav({ page: next, from: 1 });
  };
  const goUp = () => {
    const parent = PARENT[page];
    if (parent) setNav({ page: parent, from: -1 });
    else onBack();
  };
  const leaveTo = (go: () => void) => {
    settingsResume.page = page;
    go();
  };
  useBackHandler(page !== 'root', goUp);
  // A page opens at its top; going back returns to where the previous one was
  useLayoutEffect(() => {
    const host = scrollHost();
    if (host && nav.from !== 0) host.scrollTop = scrollTops.current[page] ?? 0;
  }, [page, nav.from]);

  const [refreshState, setRefreshState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [clearedToast, setClearedToast] = useState(false);
  const [confirmClearStatsOpen, setConfirmClearStatsOpen] = useState(false);
  const [customIgnoredFolder, setCustomIgnoredFolder] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackKind, setFeedbackKind] = useState<'bug' | 'suggestion'>('bug');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackCopied, setFeedbackCopied] = useState(false);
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
          message: tr(`Backup salvo: ${res.filename}`, `Backup saved: ${res.filename}`),
        });
        window.setTimeout(() => setBackupNotice(null), 4500);
      } else {
        setBackupNotice({
          kind: 'error',
          message: tr('Não foi possível salvar o arquivo de backup.', 'The backup file could not be saved.'),
        });
      }
    } catch {
      setBackupNotice({
        kind: 'error',
        message: tr('Não foi possível gerar o arquivo de backup.', 'The backup file could not be created.'),
      });
    }
  };

  const handleBackupFileSelected = async (file: File) => {
    setBackupNotice(null);
    if (file.size > 25 * 1024 * 1024) {
      setBackupNotice({
        kind: 'error',
        message: tr('Arquivo muito grande (máximo 25 MB). Escolha um backup válido.', 'File too large (25 MB at most). Choose a valid backup.'),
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
        message: tr('Não deu para ler esse arquivo. Tente de novo.', 'That file could not be read. Try again.'),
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
      message: tr(
        `Backup restaurado, com ${restoredPlays} ${restoredPlays === 1 ? 'reprodução' : 'reproduções'}.`,
        `Backup restored, with ${restoredPlays} ${restoredPlays === 1 ? 'play' : 'plays'}.`
      ),
    });
    window.setTimeout(() => setBackupNotice(null), 4500);
  };

  const handleRefreshLibrary = async () => {
    if (refreshState === 'busy') return;
    setRefreshState('busy');
    try {
      await onRefreshLibrary();
      setRefreshState('done');
      window.setTimeout(() => setRefreshState('idle'), 2400);
    } catch {
      setRefreshState('idle');
    }
  };

  const theme = settings.theme ?? 'dark';
  const language = settings.language ?? 'pt';
  const hiRes = settings.hiResDirectMode ?? true;
  const gapless = settings.gaplessPlayback ?? true;
  const countPct = settings.playCountThresholdPct ?? 90;
  const locked = Boolean(billing && !billing.hasFullAccess);
  const songs = `${songCount} ${songCount === 1 ? tr('música', 'song') : tr('músicas', 'songs')}`;

  const coverShape = settings.playerCoverShape ?? 'soft';
  const playerBg = settings.playerBackground ?? 'artwork';
  const playerTimeline = settings.playerTimeline ?? 'regular';
  const playerSummary = [
    { square: tr('Bordas retas', 'Square corners'), soft: tr('Bordas suaves', 'Soft corners'), round: tr('Bordas redondas', 'Round corners') }[coverShape],
    { artwork: tr('fundo da capa', 'artwork background'), gradient: tr('gradiente', 'gradient'), solid: tr('cor sólida', 'solid color') }[playerBg],
    { thin: tr('barra fina', 'thin bar'), regular: tr('barra padrão', 'regular bar'), thick: tr('barra grossa', 'thick bar'), wave: tr('barra em ondas', 'wave bar') }[playerTimeline],
  ].join(' · ');
  const previewRadius = { square: 6, soft: 24, round: 44 }[coverShape] * 0.5;

  const blendSummary =
    settings.fadeSeconds > 0
      ? tr(`Mistura de ${settings.fadeSeconds}s`, `${settings.fadeSeconds}s blend`)
      : gapless
        ? tr('Sem pausas', 'Gapless')
        : tr('Com pausa natural', 'Natural pause');
  const filterSummary = ignoredFolders.length === 0 && minTrackDurationSec === 0 && excludedFormats.length === 0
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
      .join(' · ');

  const titles: Record<SettingsPage, string> = {
    root: tr('Configurações', 'Settings'),
    general: tr('Geral', 'General'),
    look: tr('Aparência', 'Appearance'),
    'look-player': tr('Visual do player', 'Player look'),
    sound: tr('Som e reprodução', 'Sound and playback'),
    'sound-quality': tr('Qualidade do som', 'Sound quality'),
    'sound-blend': tr('Entre uma música e outra', 'Between songs'),
    library: tr('Biblioteca', 'Library'),
    'library-add': tr('Adicionar músicas', 'Add music'),
    'library-filters': tr('Filtros', 'Filters'),
    'library-tags': tr('Capas e tags', 'Artwork and tags'),
    stats: tr('Estatísticas e backup', 'Stats and backup'),
    help: tr('Ajuda', 'Help'),
    privacy: tr('Política de privacidade', 'Privacy policy'),
  };

  const unlimitedText = billing?.isUnlimited
    ? tr('Seu para sempre', 'Yours forever')
    : billing?.trial.isInTrial
      ? tr(
          `Teste grátis: ${billing.trial.daysRemaining} ${billing.trial.daysRemaining === 1 ? 'dia restante' : 'dias restantes'}`,
          `Free trial: ${billing.trial.daysRemaining} ${billing.trial.daysRemaining === 1 ? 'day left' : 'days left'}`
        )
      : tr('Teste terminado. Desbloqueie ou restaure', 'Trial ended. Unlock or restore');

  const pages: Record<SettingsPage, () => ReactNode> = {
    root: () => (
      <>
        <SettingsGroup>
          <SettingsLink icon={Crown} title="Sounder Unlimited" text={unlimitedText} onClick={() => onOpenPaywall?.()} />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsLink
            icon={SlidersHorizontal}
            title={titles.general}
            text={tr('Seu nome, idioma e vibração', 'Your name, language and vibration')}
            onClick={() => open('general')}
          />
          <SettingsLink
            icon={Palette}
            title={titles.look}
            text={tr('Tema e visual do player', 'Theme and player look')}
            onClick={() => open('look')}
          />
          <SettingsLink
            icon={AudioLines}
            title={titles.sound}
            text={tr('Qualidade, equalizador e transições', 'Quality, equalizer and transitions')}
            onClick={() => open('sound')}
          />
          <SettingsLink
            icon={Library}
            title={titles.library}
            text={`${songs} · ${tr('pastas, filtros e capas', 'folders, filters and artwork')}`}
            onClick={() => open('library')}
          />
          <SettingsLink
            icon={ChartNoAxesColumn}
            title={titles.stats}
            text={tr('Contagem, exportar e restaurar', 'Counting, export and restore')}
            onClick={() => open('stats')}
          />
          <SettingsLink
            icon={CircleHelp}
            title={titles.help}
            text={tr('Introdução, permissões e contato', 'Intro, permissions and contact')}
            onClick={() => open('help')}
          />
        </SettingsGroup>
        <footer className="pt-4 pb-2 text-center">
          <p className="text-xs text-zinc-400">
            {tr('Feito com', 'Made with')} <span className="text-white">♥</span>{' '}
            {tr('por', 'by')}{' '}
            <strong className="font-semibold text-white">Goldenmy12</strong>{' '}
            {tr('em', 'in')}{' '}
            <strong className="font-semibold text-white">Angola</strong>
          </p>
        </footer>
      </>
    ),

    general: () => (
      <>
        <UserNameSetting />
        <SettingsGroup>
          <SettingsChoice
            id="language"
            icon={Globe}
            title={tr('Idioma', 'Language')}
            options={[
              { id: 'pt' as const, label: 'Português' },
              { id: 'en' as const, label: 'English' },
            ]}
            value={language}
            onChange={(id) => onUpdateSettings({ language: id })}
          />
          <SettingsSwitch
            icon={Vibrate}
            title={tr('Vibração ao tocar', 'Vibrate on touch')}
            text={tr('Toques curtos em botões, gestos e menus', 'Short taps on buttons, gestures and menus')}
            on={settings.hapticsEnabled ?? true}
            onChange={(on) => {
              setHapticsEnabled(on);
              onUpdateSettings({ hapticsEnabled: on });
              if (on) triggerHaptic('selection');
            }}
          />
        </SettingsGroup>
      </>
    ),

    look: () => (
      <SettingsGroup>
        <SettingsChoice
          id="theme"
          icon={theme === 'light' ? Sun : Moon}
          title={tr('Tema', 'Theme')}
          options={[
            { id: 'dark' as const, label: tr('Escuro', 'Dark'), icon: Moon },
            { id: 'light' as const, label: tr('Claro', 'Light'), icon: Sun },
          ]}
          value={theme}
          onChange={(id) => onUpdateSettings({ theme: id })}
        />
        <SettingsLink icon={Disc3} title={titles['look-player']} text={playerSummary} onClick={() => open('look-player')} />
      </SettingsGroup>
    ),

    'look-player': () => (
      <>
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

        <div className="liquid-glass-surface rounded-2xl p-4 space-y-4">
          {(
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
      </>
    ),

    sound: () => (
      <>
        <SettingsGroup>
          <SettingsLink
            icon={AudioWaveform}
            title={titles['sound-quality']}
            text={hiRes ? tr('Alta resolução ligada', 'High resolution on') : tr('Modo padrão do sistema', 'System standard mode')}
            onClick={() => open('sound-quality')}
          />
          <SettingsLink
            icon={SlidersVertical}
            title={tr('Equalizador', 'Equalizer')}
            text={tr('Graves, médios e agudos', 'Bass, mids and treble')}
            onClick={() => leaveTo(onOpenEqualizer)}
          />
          <SettingsLink icon={Blend} title={titles['sound-blend']} text={blendSummary} onClick={() => open('sound-blend')} />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsSwitch
            icon={Bluetooth}
            title={tr('Tocar ao conectar o fone', 'Play when headphones connect')}
            text={tr(
              'Com fio ou Bluetooth. Ao desconectar, a música sempre pausa.',
              'Wired or Bluetooth. Music always pauses on disconnect.'
            )}
            on={Boolean(settings.autoPlayOnBluetoothConnect)}
            onChange={(on) => onUpdateSettings({ autoPlayOnBluetoothConnect: on })}
          />
        </SettingsGroup>
      </>
    ),

    'sound-quality': () => (
      <SettingsGroup>
        <SettingsSwitch
          icon={AudioWaveform}
          title={tr('Áudio em alta resolução', 'High resolution audio')}
          text={
            hiRes
              ? tr(
                  'Direct PCM: toca FLAC e WAV de até 24 bits e 192 kHz sem reamostrar',
                  'Direct PCM: plays FLAC and WAV up to 24-bit and 192 kHz without resampling'
                )
              : tr('Desligado: usa o áudio padrão do sistema', 'Off: uses the standard system audio')
          }
          on={hiRes}
          onChange={(on) => onUpdateSettings({ hiResDirectMode: on })}
        />
        <SettingsSwitch
          icon={Volume2}
          title={tr('Nivelar o volume', 'Even out the volume')}
          text={tr('Replay Gain: evita saltos de volume entre músicas', 'Replay Gain: avoids volume jumps between songs')}
          on={settings.replayGain}
          onChange={(on) => onUpdateSettings({ replayGain: on })}
        />
        {onOpenAudioPipeline && (
          <SettingsLink
            icon={ShieldCheck}
            title={tr('Ver o motor de áudio', 'See the audio engine')}
            text={tr('Abre o player com formato, codec e saída', 'Opens the player with format, codec and output')}
            onClick={() => leaveTo(onOpenAudioPipeline)}
          />
        )}
      </SettingsGroup>
    ),

    'sound-blend': () => (
      <SettingsGroup>
        <SettingsSwitch
          icon={FastForward}
          title={tr('Sem pausas', 'Gapless')}
          text={tr('Uma música começa assim que a outra termina', 'One song starts right as the other ends')}
          on={gapless}
          onChange={(on) => onUpdateSettings({ gaplessPlayback: on })}
        />
        <SettingsChoice
          id="fade"
          icon={Blend}
          title={tr('Misturar as músicas', 'Blend songs')}
          text={
            settings.fadeSeconds === 0
              ? tr('Crossfade desligado', 'Crossfade off')
              : tr(
                  `O fim de uma se mistura ao começo da outra por ${settings.fadeSeconds}s`,
                  `The end of one blends into the next for ${settings.fadeSeconds}s`
                )
          }
          options={([0, 2, 4, 6, 8] as const).map((sec) => ({ id: sec, label: sec === 0 ? tr('Não', 'Off') : `${sec}s` }))}
          value={settings.fadeSeconds}
          onChange={(sec) => onUpdateSettings({ fadeSeconds: sec })}
        />
      </SettingsGroup>
    ),

    library: () => (
      <>
        <SettingsGroup>
          <SettingsLink
            icon={FolderPlus}
            title={titles['library-add']}
            text={tr('Arquivos ou pastas inteiras', 'Files or whole folders')}
            onClick={() => open('library-add')}
          />
          <SettingsLink icon={Filter} title={titles['library-filters']} text={filterSummary} onClick={() => open('library-filters')} />
          <SettingsLink
            icon={ImageIcon}
            title={titles['library-tags']}
            text={
              incompleteMetaCount > 0
                ? tr(
                    `${incompleteMetaCount} ${incompleteMetaCount === 1 ? 'música incompleta' : 'músicas incompletas'}`,
                    `${incompleteMetaCount} incomplete ${incompleteMetaCount === 1 ? 'song' : 'songs'}`
                  )
                : tr('Tudo preenchido', 'All filled in')
            }
            onClick={() => open('library-tags')}
          />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsLink
            icon={refreshState === 'done' ? Check : RefreshCw}
            spin={refreshState === 'busy'}
            trailing={null}
            title={tr('Procurar músicas novas', 'Look for new music')}
            text={
              refreshState === 'busy'
                ? tr('Procurando…', 'Looking…')
                : refreshState === 'done'
                  ? isNative
                    ? tr('As novas aparecem na Biblioteca', 'New ones show up in the Library')
                    : tr('Biblioteca verificada', 'Library checked')
                  : tr('Olha de novo as pastas que você já escolheu', 'Checks the folders you already chose')
            }
            onClick={() => void handleRefreshLibrary()}
          />
          {isNative && (
            <SettingsSwitch
              icon={FolderSync}
              title={tr('Procurar sozinho', 'Look automatically')}
              text={tr('Músicas novas entram na biblioteca sem você pedir', 'New music joins the library on its own')}
              on={settings.autoRescanFolders !== false}
              onChange={(on) => onUpdateSettings({ autoRescanFolders: on })}
            />
          )}
        </SettingsGroup>
      </>
    ),

    'library-add': () => (
      <>
        <SettingsGroup>
          <SettingsLink
            icon={FolderUp}
            title={tr('Escolher uma pasta', 'Choose a folder')}
            text={tr('Traz todas as músicas de dentro dela', 'Brings in all the music inside it')}
            onClick={onTriggerImportFolder}
          />
          <SettingsLink
            icon={Upload}
            title={tr('Escolher arquivos', 'Choose files')}
            text="MP3, FLAC, WAV"
            onClick={onTriggerImportFiles}
          />
        </SettingsGroup>
        {isNative && (
          <section className="space-y-2.5">
            <h2 className="ui-section-title">{tr('Pelo caminho da pasta', 'By folder path')}</h2>
            <div className="liquid-glass-surface rounded-2xl p-4 space-y-3">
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
          </section>
        )}
      </>
    ),

    'library-filters': () => (
      <div className="liquid-glass-surface rounded-2xl p-4 space-y-4">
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
            {SHORT_AUDIO_SECONDS.map((sec) => {
              const active = minTrackDurationSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateSettings({ minTrackDurationSec: sec })}
                  className={`relative isolate py-2 px-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                    active
                      ? 'ui-seg-on'
                      : 'ui-seg-off'
                  }`}
                >
                  {active && (
                    <ActiveIndicator layoutId="settings-min-duration" className="rounded-xl" />
                  )}
                  {sec === 0 ? tr('Todos', 'All') : `> ${sec}s`}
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
            {tr('Pastas que costumam atrapalhar', 'Folders that often get in the way')}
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
              <p className="text-xs font-medium text-white">{tr('Pastas da sua biblioteca', 'Folders in your library')}</p>
              <span className="text-[11px] text-[#9A9BB2]">
                {availableFolders.length}{' '}
                {availableFolders.length === 1 ? tr('pasta', 'folder') : tr('pastas', 'folders')}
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
                          {folder.count} {folder.count === 1 ? tr('faixa', 'track') : tr('faixas', 'tracks')}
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
              aria-label={tr('Ignorar esta pasta', 'Ignore this folder')}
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
                    aria-label={tr(`Voltar a mostrar ${name}`, `Show ${name} again`)}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    ),

    'library-tags': () => (
      <SettingsGroup>
        <SettingsLink
          icon={metadataScanStatus.running ? RefreshCw : ImageDown}
          spin={metadataScanStatus.running}
          disabled={metadataScanStatus.running}
          trailing={null}
          title={
            metadataScanStatus.running
              ? tr(
                  `Buscando (${metadataScanStatus.done}/${metadataScanStatus.total})…`,
                  `Searching (${metadataScanStatus.done}/${metadataScanStatus.total})…`
                )
              : tr('Buscar capas e dados na internet', 'Find artwork and details online')
          }
          text={
            metadataScanStatus.running
              ? tr(`${metadataScanStatus.updated} atualizadas`, `${metadataScanStatus.updated} updated`)
              : metadataScanStatus.finishedMessage ||
                (incompleteMetaCount > 0
                  ? tr(
                      `${incompleteMetaCount} sem capa, ano ou gênero`,
                      `${incompleteMetaCount} missing artwork, year or genre`
                    )
                  : tr('Todas as músicas já têm capa e dados', 'Every song already has artwork and details'))
          }
          onClick={onEnrichMissingMetadata}
        />
        {isNative && (
          <SettingsSwitch
            icon={Tag}
            title={tr('Gravar tags nos arquivos', 'Save tags into files')}
            text={tr(
              'O que você edita fica no arquivo (FLAC e MP3) e aparece em outros players',
              'Your edits go into the file (FLAC and MP3) and show in other players'
            )}
            on={settings.writeTagsToFiles !== false}
            onChange={(on) => onUpdateSettings({ writeTagsToFiles: on })}
          />
        )}
      </SettingsGroup>
    ),

    stats: () => (
      <>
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
        <SettingsGroup>
          <SettingsChoice
            id="count"
            icon={Play}
            title={tr('Quando uma música conta', 'When a play counts')}
            text={tr(
              `Entra nas estatísticas depois de ouvir ${countPct}% dela`,
              `Counts in your stats after you hear ${countPct}% of it`
            )}
            // A value chosen before, on the old slider, still shows as chosen
            options={[...new Set([50, 70, 80, 90, 95, countPct])]
              .sort((a, b) => a - b)
              .map((pct) => ({ id: pct, label: `${pct}%` }))}
            value={countPct}
            onChange={(pct) => onUpdateSettings({ playCountThresholdPct: pct })}
          />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsLink
            icon={Download}
            trailing={locked ? Lock : undefined}
            title={tr('Exportar backup', 'Export backup')}
            text={
              locked
                ? tr('Disponível no Sounder Unlimited', 'Available in Sounder Unlimited')
                : tr(
                    `${playsCount} reproduções, diário (${diaryCount}) e preferências`,
                    `${playsCount} plays, diary (${diaryCount}) and preferences`
                  )
            }
            onClick={() => (locked ? onOpenPaywall?.() : void handleExportClick())}
          />
          <SettingsLink
            icon={FileUp}
            trailing={locked ? Lock : undefined}
            title={tr('Restaurar backup', 'Restore backup')}
            text={
              locked
                ? tr('Disponível no Sounder Unlimited', 'Available in Sounder Unlimited')
                : tr('Você confere o conteúdo antes de aplicar', 'You review it before applying')
            }
            onClick={() => (locked ? onOpenPaywall?.() : backupFileInputRef.current?.click())}
          />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsLink
            icon={Trash2}
            trailing={null}
            title={
              clearedToast ? tr('Estatísticas zeradas', 'Stats cleared') : tr('Zerar as estatísticas', 'Clear your stats')
            }
            text={tr('Suas músicas e playlists continuam', 'Your music and playlists stay')}
            onClick={() => setConfirmClearStatsOpen(true)}
          />
        </SettingsGroup>
      </>
    ),

    help: () => (
      <SettingsGroup>
        <SettingsLink
          icon={MessageSquarePlus}
          title={tr('Enviar problema ou sugestão', 'Report a problem or suggestion')}
          text={tr('Conte o que falhou ou o que faz falta', 'Tell what failed or what is missing')}
          onClick={() => {
            setFeedbackCopied(false);
            setFeedbackOpen(true);
          }}
        />
        <SettingsLink
          icon={BookOpen}
          title={tr('Ver a introdução de novo', 'See the intro again')}
          text={tr('Boas-vindas e permissões', 'Welcome and permissions')}
          onClick={() => leaveTo(onOpenOnboarding)}
        />
        <SettingsLink
          icon={ShieldCheck}
          title={titles.privacy}
          text={tr('Quais dados o app usa e para onde vão', 'What data the app uses and where it goes')}
          onClick={() => open('privacy')}
        />
      </SettingsGroup>
    ),

    privacy: () => <PrivacyPolicy />,
  };

  return (
    <div ref={rootRef}>
      <motion.div
        key={page}
        initial={{ opacity: 0, x: nav.from * 24, y: nav.from === 0 ? 8 : 0 }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 38 }}
        className="px-4 pt-5 pb-[calc(11rem+env(safe-area-inset-bottom,0px))] space-y-5"
      >
        <header className="flex items-center gap-3 pb-1">
          <button
            type="button"
            onClick={goUp}
            className="liquid-glass-surface cover-accent-icon w-11 h-11 rounded-full flex items-center justify-center shrink-0"
            aria-label={tr('Voltar', 'Back')}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-semibold text-white min-w-0">{titles[page]}</h1>
          {page === 'root' && billing?.isUnlimited && <UnlimitedBadge compact />}
        </header>
        {pages[page]()}
      </motion.div>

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
    </div>
  );
}
