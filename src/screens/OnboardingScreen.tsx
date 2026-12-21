import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  ChartNoAxesColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderSearch,
  FolderUp,
  Hand,
  House,
  ListMusic,
  Lock,
  type LucideIcon,
  MicVocal,
  Music,
  NotebookPen,
  Rewind,
  Search,
  ShieldCheck,
  Smile,
  WifiOff,
} from 'lucide-react';
import {
  getPermissionStatusNative,
  isNativeAndroidApp,
  openAppSettingsNative,
  requestAllFilesAccessNative,
  requestNotificationsNative,
  scanDirectPathNative,
  type NativePermissionStatus,
} from '../audio/nativeBridge';
import { useBackHandler } from '../hooks/useBackHandler';
import { useI18n, type AppLanguage } from '../i18n/translations';
import '../styles/onboarding.css';
import { triggerHaptic } from '../utils/haptics';
import { springSnappy } from '../utils/motion';

interface OnboardingScreenProps {
  importedCount: number;
  /** A scan is reading songs right now */
  importing: boolean;
  /** Opened again from Settings: it can go back from the first page */
  onBack?: () => void;
  onChangeLanguage: (language: AppLanguage) => void;
  onTriggerImportFiles: () => void;
  onTriggerImportFolder: () => void;
  onComplete: () => void;
}

interface Slide {
  art: ReactNode;
  title: string;
  points: Array<{ icon: LucideIcon; title: string; text: string }>;
}

const css = (vars: Record<string, string | number>) => vars as CSSProperties;

function SongMock({ cover, widths }: { cover: string; widths: [number, number] }) {
  return (
    <div className="ob-song liquid-glass-surface text-white">
      <span className="ob-cover" style={{ background: cover }} />
      <span className="flex-1 space-y-2">
        <span className="ob-line block" style={{ width: `${widths[0]}%` }} />
        <span className="ob-line block opacity-30" style={{ width: `${widths[1]}%` }} />
      </span>
      <svg width="16" height="18" viewBox="0 0 32 36" aria-hidden="true">
        <path
          d="M3 5.2C3 3.1 5.3 1.8 7.1 2.9L27.9 15.6C29.6 16.7 29.6 19.3 27.9 20.4L7.1 33.1C5.3 34.2 3 32.9 3 30.8Z"
          fill="currentColor"
        />
      </svg>
    </div>
  );
}

/** One thing to set up: what it is for, its state, and the button that does it */
function SetupCard({
  icon: Icon,
  title,
  text,
  done,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  done: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="liquid-glass-surface rounded-3xl p-4 space-y-4">
      <div className="flex items-start gap-3.5">
        <span
          className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
            done ? 'mono-cta' : 'liquid-glass-surface text-white'
          }`}
        >
          {done ? <Check className="w-5 h-5" aria-hidden="true" /> : <Icon className="w-5 h-5" aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <p className="text-[13px] text-zinc-400 leading-snug mt-0.5" aria-live="polite">
            {text}
          </p>
        </div>
      </div>
      {children}
    </section>
  );
}

function SetupButton({
  icon: Icon,
  children,
  primary,
  disabled,
  onClick,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      transition={springSnappy}
      disabled={disabled}
      onClick={onClick}
      className={`w-full min-h-12 px-4 py-2.5 rounded-full text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 ${
        primary ? 'mono-cta' : 'liquid-glass-surface text-white'
      }`}
    >
      {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </motion.button>
  );
}

export function OnboardingScreen({
  importedCount,
  importing,
  onBack,
  onChangeLanguage,
  onTriggerImportFiles,
  onTriggerImportFolder,
  onComplete,
}: OnboardingScreenProps) {
  const { tr, lang } = useI18n();
  const isNative = isNativeAndroidApp();
  const [nav, setNav] = useState({ step: 0, from: 0 });
  const [permissions, setPermissions] = useState<NativePermissionStatus | null>(null);
  const [scanFailed, setScanFailed] = useState(false);

  const slides: Slide[] = [
    {
      art: (
        <div className="ob-wave text-white" aria-hidden="true">
          {[182, 143, 104, 65, 30].map((h, n) => (
            <i key={h} style={css({ '--h': h, '--n': n })} />
          ))}
        </div>
      ),
      title: tr('Sua música, do jeito que ela merece', 'Your music, the way it deserves'),
      points: [
        {
          icon: WifiOff,
          title: tr('Funciona sem internet', 'Works offline'),
          text: tr('Toca os arquivos que já estão no seu aparelho.', 'Plays the files already on your device.'),
        },
        {
          icon: Music,
          title: tr('Som sem perdas', 'Lossless sound'),
          text: tr('FLAC e WAV em alta resolução, com equalizador.', 'High resolution FLAC and WAV, with an equalizer.'),
        },
        {
          icon: Lock,
          title: tr('Sem conta', 'No account'),
          text: tr('Seu histórico fica só com você, no aparelho.', 'Your history stays with you, on the device.'),
        },
      ],
    },
    {
      art: (
        <div className="ob-swipe" aria-hidden="true">
          <SongMock cover="linear-gradient(140deg,#f6a06b,#b4456c 60%,#3f2a78)" widths={[72, 44]} />
          <SongMock cover="linear-gradient(140deg,#7fd3c4,#2f7f9d 60%,#1c2f5e)" widths={[54, 62]} />
          <span className="ob-finger" />
        </div>
      ),
      title: tr('O player segue o seu dedo', 'The player follows your finger'),
      points: [
        {
          icon: Hand,
          title: tr('Deslize para trocar de música', 'Swipe to change songs'),
          text: tr(
            'No player pequeno, para os lados. Toque nele para abrir e puxe para baixo para fechar.',
            'Sideways on the small player. Tap it to open, pull down to close.'
          ),
        },
        {
          icon: MicVocal,
          title: tr('Letras que acompanham', 'Lyrics that follow along'),
          text: tr('Aparecem no tempo da música, dentro do player.', 'They move in time with the song, inside the player.'),
        },
        {
          icon: ListMusic,
          title: tr('Fila e timer', 'Queue and timer'),
          text: tr('Mude o que vem a seguir ou programe para parar sozinho.', 'Change what comes next or set it to stop on its own.'),
        },
      ],
    },
    {
      art: (
        <div className="ob-stack" aria-hidden="true">
          <span style={{ ...css({ '--x': '-44px', '--r': '-11deg', '--n': 0 }), background: 'linear-gradient(150deg,#3f6f8f,#1b2440)' }} />
          <span style={{ ...css({ '--x': '44px', '--r': '11deg', '--n': 1 }), background: 'linear-gradient(150deg,#8a5a9c,#2b1d3f)' }} />
          <span style={{ ...css({ '--x': '0px', '--r': '0deg', '--n': 2 }), background: 'linear-gradient(150deg,#e08a5b,#7a2f4a)' }}>
            {tr('Para o seu agora', 'For right now')}
          </span>
        </div>
      ),
      title: tr('Sempre tem algo para ouvir', 'There is always something to play'),
      points: [
        {
          icon: House,
          title: tr('O Início se monta sozinho', 'Home builds itself'),
          text: tr('Playlists feitas a partir do que você escuta.', 'Playlists made from what you listen to.'),
        },
        {
          icon: Smile,
          title: tr('Diga como você está', 'Say how you feel'),
          text: tr('O check-in cria uma playlist para o momento.', 'The check-in makes a playlist for the moment.'),
        },
        {
          icon: Search,
          title: tr('Tudo organizado', 'Everything in order'),
          text: tr('Músicas, álbuns, artistas e pastas, com busca.', 'Songs, albums, artists and folders, with search.'),
        },
      ],
    },
    {
      art: (
        <div className="ob-week text-white" aria-hidden="true">
          {[42, 66, 50, 100, 58, 78, 34].map((h, n) => (
            <i key={h} data-top={h === 100 || undefined} style={css({ '--h': h, '--n': n })} />
          ))}
        </div>
      ),
      title: tr('Descubra como você escuta', 'Find out how you listen'),
      points: [
        {
          icon: ChartNoAxesColumn,
          title: tr('Estatísticas', 'Stats'),
          text: tr('Seus artistas, horários e hábitos, conforme você ouve.', 'Your artists, hours and habits, as you listen.'),
        },
        {
          icon: Rewind,
          title: 'Rewind',
          text: tr('Um resumo do seu mês e do seu ano em música.', 'Your month and your year in music.'),
        },
        {
          icon: NotebookPen,
          title: tr('Diário', 'Diary'),
          text: tr('Guarde o que uma música fez você sentir.', 'Keep what a song made you feel.'),
        },
      ],
    },
  ];

  const last = slides.length;
  const { step } = nav;
  const goTo = (next: number) => {
    if (next < 0 || next > last || next === step) return;
    triggerHaptic('selection');
    setNav({ step: next, from: next > step ? 1 : -1 });
  };
  useBackHandler(step > 0, () => goTo(step - 1));

  // Each page starts at its top
  useEffect(() => {
    document.querySelector('.ob')?.closest('.screen-scroll')?.scrollTo({ top: 0 });
  }, [step]);

  // What Android really granted: read again on return, since it can change in the system settings
  const refreshPermissions = useCallback(() => {
    void getPermissionStatusNative().then((status) => status && setPermissions(status));
  }, []);
  useEffect(() => {
    refreshPermissions();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshPermissions();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshPermissions]);

  const audioBlocked = permissions?.audio === 'denied';
  const handleScanDevice = async () => {
    setScanFailed(false);
    if (audioBlocked) {
      void openAppSettingsNative('app');
      return;
    }
    const granted = await requestAllFilesAccessNative();
    refreshPermissions();
    if (!granted) return;
    const res = await scanDirectPathNative('/storage/emulated/0').catch(() => null);
    if (!res?.started) setScanFailed(true);
  };

  const notifications = permissions?.notifications ?? 'prompt';
  const handleNotifications = async () => {
    if (notifications === 'denied') {
      void openAppSettingsNative('notifications');
      return;
    }
    const status = await requestNotificationsNative();
    if (status) setPermissions(status);
  };

  const songs = `${importedCount} ${importedCount === 1 ? tr('música', 'song') : tr('músicas', 'songs')}`;
  const slide = slides[step];

  return (
    <motion.div
      className="ob text-white"
      onPanEnd={(_, info) => {
        if (Math.abs(info.offset.x) < 60 || Math.abs(info.offset.x) < Math.abs(info.offset.y) * 1.5) return;
        goTo(step + (info.offset.x < 0 ? 1 : -1));
      }}
    >
      <header className="flex items-center gap-4 min-h-11">
        <div
          role="progressbar"
          aria-label={tr('Introdução', 'Intro')}
          aria-valuemin={1}
          aria-valuemax={last + 1}
          aria-valuenow={step + 1}
          className="flex-1 flex gap-1.5"
        >
          {Array.from({ length: last + 1 }, (_, n) => (
            <span key={n} className="flex-1 h-1 rounded-full bg-white/[0.14] overflow-hidden">
              <motion.span
                className="block h-full origin-left rounded-full bg-white"
                initial={false}
                animate={{ scaleX: n <= step ? 1 : 0 }}
                transition={{ duration: 0.3 }}
              />
            </span>
          ))}
        </div>
        {step < last && (
          <button type="button" onClick={() => goTo(last)} className="text-sm font-medium text-zinc-400 py-2.5 pl-1">
            {tr('Pular', 'Skip')}
          </button>
        )}
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          initial={{ opacity: 0, x: nav.from * 28 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: nav.from * -28 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="ob-body"
          data-slide={slide ? '' : undefined}
        >
          {slide ? (
            <>
              <div className="ob-stage">{slide.art}</div>
              <div className="space-y-6 pb-7">
                <h1 className="text-[28px] font-semibold tracking-tight leading-[1.15] text-balance">{slide.title}</h1>
                <ul className="space-y-4">
                  {slide.points.map(({ icon: Icon, title, text }) => (
                    <li key={title} className="flex gap-3.5">
                      <span className="liquid-glass-surface w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                      </span>
                      <span>
                        <span className="block text-[15px] font-semibold">{title}</span>
                        <span className="block text-[13.5px] text-zinc-400 leading-snug mt-0.5">{text}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                {step === 0 && (
                  <div role="group" aria-label={tr('Idioma', 'Language')} className="flex gap-2 pt-1">
                    {(['pt', 'en'] as const).map((id) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={lang === id}
                        onClick={() => {
                          triggerHaptic('selection');
                          onChangeLanguage(id);
                        }}
                        className={`px-4 min-h-10 rounded-full text-[13px] font-semibold ${
                          lang === id ? 'mono-cta' : 'liquid-glass-surface text-zinc-300'
                        }`}
                      >
                        {id === 'pt' ? 'Português' : 'English'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4 pt-6 pb-7">
              <div className="pb-2">
                <h1 className="text-[28px] font-semibold tracking-tight leading-[1.15]">
                  {tr('Vamos achar sua música', "Let's find your music")}
                </h1>
                <p className="text-[15px] text-zinc-400 mt-2 leading-snug">
                  {tr('Você pode mudar tudo isto depois, em Configurações.', 'You can change all of this later, in Settings.')}
                </p>
              </div>

              <SetupCard
                icon={Music}
                title={tr('Suas músicas', 'Your songs')}
                done={importedCount > 0}
                text={
                  importing
                    ? tr(`Procurando… ${songs} até agora. Pode continuar.`, `Looking… ${songs} so far. You can move on.`)
                    : scanFailed
                      ? tr('Não deu para procurar no aparelho. Escolha uma pasta.', 'The device could not be searched. Choose a folder.')
                      : importedCount > 0
                        ? tr(`${songs} na biblioteca.`, `${songs} in your library.`)
                        : !isNative
                          ? tr('Escolha a pasta ou os arquivos que quer ouvir.', 'Choose the folder or files you want to hear.')
                          : audioBlocked
                            ? tr(
                                'O Android bloqueou o acesso. Libere em Permissões, ou escolha uma pasta, que não precisa dele.',
                                'Android blocked access. Allow it under Permissions, or choose a folder, which does not need it.'
                              )
                            : tr(
                                'Escolha a pasta onde elas ficam, ou deixe o Sounder procurar no aparelho todo. Para procurar, o Android pede sua permissão.',
                                'Choose the folder they are in, or let Sounder search the whole device. To search, Android asks for your permission.'
                              )
                }
              >
                <div className="space-y-2">
                  <SetupButton icon={FolderUp} primary={importedCount === 0} disabled={importing} onClick={onTriggerImportFolder}>
                    {importedCount > 0 ? tr('Adicionar outra pasta', 'Add another folder') : tr('Escolher a pasta', 'Choose the folder')}
                  </SetupButton>
                  {isNative ? (
                    <SetupButton icon={FolderSearch} disabled={importing} onClick={() => void handleScanDevice()}>
                      {audioBlocked
                        ? tr('Abrir as permissões do app', 'Open app permissions')
                        : tr('Procurar no aparelho todo', 'Search the whole device')}
                    </SetupButton>
                  ) : (
                    <SetupButton icon={Music} disabled={importing} onClick={onTriggerImportFiles}>
                      {tr('Escolher arquivos', 'Choose files')}
                    </SetupButton>
                  )}
                </div>
              </SetupCard>

              {isNative && permissions && (
                <SetupCard
                  icon={Bell}
                  title={tr('Controles fora do app', 'Controls outside the app')}
                  done={notifications === 'granted'}
                  text={
                    notifications === 'granted'
                      ? tr(
                          'Ativados: a música aparece nas notificações e na tela bloqueada.',
                          'On: your music shows in notifications and on the lock screen.'
                        )
                      : notifications === 'denied'
                        ? tr(
                            'As notificações estão desligadas no Android. Ligue para pausar e trocar de música sem abrir o app.',
                            'Notifications are off in Android. Turn them on to pause and skip without opening the app.'
                          )
                        : tr(
                            'Com as notificações, você pausa e troca de música sem abrir o app.',
                            'With notifications, you pause and skip songs without opening the app.'
                          )
                  }
                >
                  {notifications !== 'granted' && (
                    <SetupButton icon={Bell} onClick={() => void handleNotifications()}>
                      {notifications === 'denied'
                        ? tr('Abrir as notificações do app', 'Open app notifications')
                        : tr('Permitir notificações', 'Allow notifications')}
                    </SetupButton>
                  )}
                </SetupCard>
              )}

              <p className="flex gap-2.5 text-[13px] text-zinc-400 leading-snug px-1">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                {tr(
                  'O Sounder não pede localização, contatos, câmera nem microfone.',
                  'Sounder never asks for location, contacts, camera or microphone.'
                )}
              </p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <footer className="flex items-center gap-3">
        {(step > 0 || onBack) && (
          <button
            type="button"
            onClick={() => (step > 0 ? goTo(step - 1) : onBack?.())}
            className="liquid-glass-surface w-13 h-13 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            aria-label={tr('Voltar', 'Back')}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={springSnappy}
          onClick={() => (step < last ? goTo(step + 1) : onComplete())}
          className="mono-cta flex-1 h-13 rounded-full text-[15px] font-semibold flex items-center justify-center gap-1.5"
        >
          {step < last
            ? tr('Continuar', 'Continue')
            : importedCount > 0 || importing
              ? tr('Começar a ouvir', 'Start listening')
              : tr('Entrar sem músicas', 'Enter without music')}
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </motion.button>
      </footer>
    </motion.div>
  );
}
