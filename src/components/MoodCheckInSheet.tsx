import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import {
  BatteryLow,
  BookOpen,
  Briefcase,
  ChevronLeft,
  CloudRain,
  Dumbbell,
  HeartHandshake,
  Leaf,
  ListMusic,
  Moon,
  Play,
  RotateCw,
  Smile,
  Sofa,
  SprayCan,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { useI18n } from '../i18n/translations';
import type { DynamicPlaylist } from '../services/dynamicPlaylists';
import {
  buildMoodPlaylist,
  MOOD_ACTIVITIES,
  MOOD_FEELINGS,
  type MoodActivity,
  type MoodChoice,
  type MoodFeeling,
} from '../services/moodPlaylist';
import type { ListeningEvent, Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { useUserName } from '../utils/userName';
import { CoverArt } from './CoverArt';

type IconType = ComponentType<{ className?: string; style?: React.CSSProperties }>;

const FEELING_META: Record<MoodFeeling, { icon: IconType; color: string; pt: string; en: string }> = {
  animado: { icon: Zap, color: '#ffd84a', pt: 'Animado', en: 'Pumped' },
  feliz: { icon: Smile, color: '#86f29d', pt: 'Feliz', en: 'Happy' },
  tranquilo: { icon: Leaf, color: '#7fd6ff', pt: 'Tranquilo', en: 'Calm' },
  cansado: { icon: BatteryLow, color: '#c4a8ff', pt: 'Cansado', en: 'Tired' },
  triste: { icon: CloudRain, color: '#8fa8ff', pt: 'Triste', en: 'Sad' },
  ansioso: { icon: Wind, color: '#ff9f8a', pt: 'Ansioso', en: 'Anxious' },
};

const ACTIVITY_META: Record<MoodActivity, { icon: IconType; pt: string; en: string }> = {
  estudar: { icon: BookOpen, pt: 'Estudar ou focar', en: 'Study or focus' },
  trabalhar: { icon: Briefcase, pt: 'Trabalhar', en: 'Work' },
  limpar: { icon: SprayCan, pt: 'Arrumar a casa', en: 'Clean the house' },
  treinar: { icon: Dumbbell, pt: 'Treinar', en: 'Work out' },
  relaxar: { icon: Sofa, pt: 'Relaxar', en: 'Relax' },
  dormir: { icon: Moon, pt: 'Dormir', en: 'Sleep' },
  nada: { icon: HeartHandshake, pt: '', en: '' },
};

const STEP_SPRING = { type: 'spring' as const, stiffness: 380, damping: 34 };

interface MoodCheckInSheetProps {
  open: boolean;
  tracks: Track[];
  events: ListeningEvent[];
  onClose: () => void;
  /** The playlist is ready: the app keeps it in the Playlist da casa for today */
  onReady: (playlist: DynamicPlaylist, choice: MoodChoice) => void;
  onPlay: (playlist: DynamicPlaylist) => void;
  onOpenPlaylist: (playlist: DynamicPlaylist) => void;
}

export function MoodCheckInSheet(props: MoodCheckInSheetProps) {
  return <AnimatePresence>{props.open && <MoodCheckInInner key="mood-sheet" {...props} />}</AnimatePresence>;
}

type Step = 'feeling' | 'activity' | 'building' | 'result';

function MoodCheckInInner({ tracks, events, onClose, onReady, onPlay, onOpenPlaylist }: MoodCheckInSheetProps) {
  const { tr, isEn } = useI18n();
  const name = useUserName();
  const [step, setStep] = useState<Step>('feeling');
  const [direction, setDirection] = useState(1);
  const [feeling, setFeeling] = useState<MoodFeeling | null>(null);
  const [activity, setActivity] = useState<MoodActivity | null>(null);
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState<DynamicPlaylist | null>(null);
  const buildTimer = useRef<number | null>(null);
  // Only the top bar drags the sheet down, so the content can still scroll on small screens
  const dragControls = useDragControls();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (buildTimer.current !== null) window.clearTimeout(buildTimer.current);
    };
  }, [onClose]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const resultTracks = useMemo(
    () => (result ? result.trackIds.map((id) => trackById.get(id)).filter((t): t is Track => Boolean(t)) : []),
    [result, trackById]
  );

  const go = (next: Step, dir: number) => {
    setDirection(dir);
    setStep(next);
  };

  const build = (choice: MoodChoice, nextSeed: number) => {
    go('building', 1);
    if (buildTimer.current !== null) window.clearTimeout(buildTimer.current);
    // A short pause so "preparing" reads as care, not as a glitch
    buildTimer.current = window.setTimeout(() => {
      buildTimer.current = null;
      const pl = buildMoodPlaylist(tracks, events, choice, { isEn, seed: nextSeed });
      setResult(pl);
      if (pl) {
        onReady(pl, choice);
        triggerHaptic('success');
      }
      go('result', 1);
    }, 750);
  };

  const heavy = feeling === 'triste' || feeling === 'ansioso' || feeling === 'cansado';
  const activityQuestion = (() => {
    switch (feeling) {
      case 'triste':
        return {
          title: tr('Poxa. Quer que eu te ajude com algo?', 'Oh no. Can I help with something?'),
          sub: tr('Me conta o que vem agora, ou deixa eu só tentar te animar.', "Tell me what's next, or just let me try to cheer you up."),
        };
      case 'ansioso':
        return {
          title: tr('Tá tudo bem. O que você precisa fazer agora?', "It's okay. What do you need to do now?"),
          sub: tr('Eu monto algo que ajude, sem pressa.', "I'll put together something that helps, no rush."),
        };
      case 'cansado':
        return {
          title: tr('Entendi. E o que vem agora?', 'Got it. What comes next?'),
          sub: tr('Dá para descansar ou ganhar um gás. Você escolhe.', 'Rest or get a boost. Your call.'),
        };
      default:
        return {
          title: tr('Boa! E o que você vai fazer?', 'Nice! What are you up to?'),
          sub: tr('Assim eu acerto no ritmo das músicas.', 'So I can get the pace of the songs right.'),
        };
    }
  })();

  const nothingLabel = heavy
    ? tr('Só quero me sentir melhor', 'I just want to feel better')
    : tr('Só curtir o momento', 'Just enjoy the moment');

  return (
    <motion.div
      className="absolute inset-0 z-[96] flex items-end justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22 }}
    >
      <div className="absolute inset-0 bg-black/55" onClick={onClose} aria-hidden="true" />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={tr('Como você está?', 'How are you?')}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 300, damping: 32 }}
        drag="y"
        dragControls={dragControls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.5 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 120 || info.velocity.y > 700) onClose();
        }}
        className="mood-sheet liquid-glass-modal relative w-full max-w-md rounded-t-[30px] text-white max-h-[92%] overflow-hidden flex flex-col pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div className="mood-sheet-glow pointer-events-none absolute inset-x-0 top-0 h-48" aria-hidden="true" />
        <div
          className="relative flex items-center justify-between px-4 pt-3 pb-1 touch-none"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            dragControls.start(e);
          }}
        >
          <div className="w-9 h-9 flex items-center justify-center">
            {(step === 'activity' || step === 'result') && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  go(step === 'result' ? 'activity' : 'feeling', -1);
                }}
                className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
                aria-label={tr('Voltar', 'Back')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
          <span className="w-10 h-1.5 rounded-full bg-white/25" aria-hidden="true" />
          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-surface cover-accent-icon w-9 h-9 rounded-full flex items-center justify-center"
            aria-label={tr('Fechar', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-3 pb-6">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            {step === 'feeling' && (
              <motion.div
                key="feeling"
                custom={direction}
                initial={{ opacity: 0, x: 40 * direction }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -40 * direction }}
                transition={STEP_SPRING}
              >
                <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/55">
                  {tr('Check-in', 'Check-in')}
                </p>
                <h2 className="mt-1.5 text-[25px] font-bold tracking-[-0.03em] leading-[1.12]">
                  {name
                    ? tr(`Oi, ${name}! Como você está agora?`, `Hi, ${name}! How are you right now?`)
                    : tr('Oi! Como você está agora?', 'Hi! How are you right now?')}
                </h2>
                <p className="mt-1.5 text-[14px] text-white/65 leading-snug">
                  {tr('Não tem resposta certa. É só para eu escolher melhor as músicas.', "There's no wrong answer. It just helps me pick the songs.")}
                </p>
                <div className="mt-5 grid grid-cols-3 gap-2.5">
                  {MOOD_FEELINGS.map((f, i) => {
                    const meta = FEELING_META[f];
                    const Icon = meta.icon;
                    const active = feeling === f;
                    return (
                      <motion.button
                        key={f}
                        type="button"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...STEP_SPRING, delay: 0.04 * i }}
                        whileTap={{ scale: 0.94 }}
                        onClick={() => {
                          triggerHaptic('light');
                          setFeeling(f);
                          window.setTimeout(() => go('activity', 1), 140);
                        }}
                        className={`mood-option rounded-[20px] py-4 px-2 flex flex-col items-center gap-2 ${active ? 'mood-option-active' : ''}`}
                        style={{ ['--mood-color' as string]: meta.color }}
                      >
                        <span className="mood-option-icon w-11 h-11 rounded-full flex items-center justify-center">
                          <Icon className="w-5 h-5" style={{ color: meta.color }} />
                        </span>
                        <span className="text-[13px] font-semibold">{isEn ? meta.en : meta.pt}</span>
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {step === 'activity' && feeling && (
              <motion.div
                key="activity"
                custom={direction}
                initial={{ opacity: 0, x: 40 * direction }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -40 * direction }}
                transition={STEP_SPRING}
              >
                <p className="text-[12px] font-semibold uppercase tracking-[0.14em]" style={{ color: FEELING_META[feeling].color }}>
                  {isEn ? FEELING_META[feeling].en : FEELING_META[feeling].pt}
                </p>
                <h2 className="mt-1.5 text-[25px] font-bold tracking-[-0.03em] leading-[1.12]">{activityQuestion.title}</h2>
                <p className="mt-1.5 text-[14px] text-white/65 leading-snug">{activityQuestion.sub}</p>
                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  {MOOD_ACTIVITIES.map((a, i) => {
                    const meta = ACTIVITY_META[a];
                    const Icon = meta.icon;
                    const label = a === 'nada' ? nothingLabel : isEn ? meta.en : meta.pt;
                    return (
                      <motion.button
                        key={a}
                        type="button"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...STEP_SPRING, delay: 0.035 * i }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => {
                          triggerHaptic('light');
                          setActivity(a);
                          setSeed(0);
                          build({ feeling, activity: a }, 0);
                        }}
                        className={`mood-option rounded-[18px] px-3.5 py-3.5 flex items-center gap-3 text-left ${
                          a === 'nada' ? 'col-span-2' : ''
                        } ${activity === a ? 'mood-option-active' : ''}`}
                        style={{ ['--mood-color' as string]: FEELING_META[feeling].color }}
                      >
                        <span className="mood-option-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0">
                          <Icon className="w-[18px] h-[18px] text-white/90" />
                        </span>
                        <span className="text-[14px] font-semibold leading-tight">{label}</span>
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {step === 'building' && (
              <motion.div
                key="building"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={STEP_SPRING}
                className="py-14 flex flex-col items-center text-center"
              >
                <div className="mood-building-orb w-20 h-20 rounded-full" aria-hidden="true" />
                <p className="mt-6 text-[18px] font-semibold">{tr('Montando sua trilha…', 'Putting your soundtrack together…')}</p>
                <p className="mt-1 text-[13.5px] text-white/60">
                  {tr('Escolhendo entre as músicas que você já tem', 'Picking from the songs you already have')}
                </p>
              </motion.div>
            )}

            {step === 'result' && (
              <motion.div
                key="result"
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -40 }}
                transition={STEP_SPRING}
              >
                {result ? (
                  <>
                    <div className="flex items-center gap-4">
                      <div className="grid grid-cols-2 gap-1 w-[104px] h-[104px] shrink-0 rounded-[20px] overflow-hidden shadow-[0_12px_30px_rgba(0,0,0,0.35)]">
                        {[0, 1, 2, 3].map((i) => {
                          const t = resultTracks[i];
                          return t ? (
                            <CoverArt key={t.id} src={t.coverUrl} alt="" sizeClass="w-full h-full" roundedClass="rounded-none" eager />
                          ) : (
                            <span key={i} className="w-full h-full bg-white/10" />
                          );
                        })}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-white/55">
                          {tr('Feita para você agora', 'Made for you, right now')}
                        </p>
                        <h2 className="mt-1 text-[22px] font-extrabold uppercase tracking-[-0.02em] leading-[1.05]">{result.title}</h2>
                        <p className="mt-1 text-[12.5px] text-white/60">
                          {tr(`${resultTracks.length} músicas da sua biblioteca`, `${resultTracks.length} songs from your library`)}
                        </p>
                      </div>
                    </div>
                    <p className="mt-4 text-[15px] leading-[1.45] text-white/85">{result.reasonText}</p>
                    <ol className="mt-4 space-y-2">
                      {resultTracks.slice(0, 4).map((t, i) => (
                        <li key={t.id} className="flex items-center gap-3 min-w-0">
                          <span className="w-4 text-[12px] tabular-nums text-white/45 text-right">{i + 1}</span>
                          <span className="min-w-0 flex-1 truncate text-[13.5px]">
                            <span className="font-semibold text-white">{t.title}</span>
                            <span className="text-white/55"> · {t.artist}</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                    <div className="mt-5 grid grid-cols-2 gap-2.5">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          triggerHaptic('medium');
                          onPlay(result);
                          onClose();
                        }}
                        className="mono-cta h-12 rounded-full font-semibold text-[14.5px] flex items-center justify-center gap-2"
                      >
                        <Play className="w-4 h-4" fill="currentColor" />
                        {tr('Tocar agora', 'Play now')}
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          triggerHaptic('light');
                          onOpenPlaylist(result);
                          onClose();
                        }}
                        className="liquid-glass-surface h-12 rounded-full font-semibold text-[14.5px] flex items-center justify-center gap-2"
                      >
                        <ListMusic className="w-4 h-4" />
                        {tr('Ver músicas', 'See songs')}
                      </motion.button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!feeling || !activity) return;
                        triggerHaptic('selection');
                        const next = seed + 1;
                        setSeed(next);
                        build({ feeling, activity }, next);
                      }}
                      className="mt-3 w-full h-10 rounded-full text-[13.5px] font-semibold text-white/70 flex items-center justify-center gap-2 active:text-white"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      {tr('Fazer outra versão', 'Make another version')}
                    </button>
                  </>
                ) : (
                  <div className="py-10 text-center">
                    <p className="text-[18px] font-semibold">{tr('Ainda faltam músicas', 'Not enough songs yet')}</p>
                    <p className="mt-2 text-[14px] text-white/65 leading-snug">
                      {tr(
                        'Preciso de pelo menos 6 músicas na biblioteca para montar uma trilha. Adicione uma pasta e tente de novo.',
                        'I need at least 6 songs in your library to build a soundtrack. Add a folder and try again.'
                      )}
                    </p>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>
  );
}
