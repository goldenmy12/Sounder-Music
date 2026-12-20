import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Cake, HeartHandshake, Play, PartyPopper, Smile, X } from 'lucide-react';
import {
  ensureMilestoneBaseline,
  loadMomentState,
  pickHomeMoment,
  saveMomentState,
  type HomeMoment,
} from '../analytics/homeMoments';
import { useI18n } from '../i18n/translations';
import type { ListeningEvent, Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { setUserName, useUserName } from '../utils/userName';
import { CoverArt } from './CoverArt';

interface HomeMomentCardProps {
  tracks: Track[];
  events: ListeningEvent[];
  onPlayTrack: (track: Track) => void;
  onOpenStats: () => void;
}

/** A small personal note at the top of the Home (one at a time, easy to dismiss) */
export function HomeMomentCard({ tracks, events, onPlayTrack, onOpenStats }: HomeMomentCardProps) {
  const { tr, isEn } = useI18n();
  const name = useUserName();
  const [state, setState] = useState(loadMomentState);
  const [nameDraft, setNameDraft] = useState('');

  useEffect(() => {
    setState((prev) => ensureMilestoneBaseline(prev, tracks));
  }, [tracks]);

  const moment = useMemo(
    () => pickHomeMoment(tracks, events, state, Boolean(name)),
    [tracks, events, state, name]
  );

  const dismiss = (m: HomeMoment) => {
    triggerHaptic('selection');
    setState((prev) => {
      const next = { ...prev, dismissed: [...prev.dismissed, m.id] };
      saveMomentState(next);
      return next;
    });
  };

  const fmt = (n: number) => n.toLocaleString(isEn ? 'en-US' : 'pt-BR');
  const comma = name ? `, ${name}` : '';

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {moment && (
        <motion.section
          key={moment.id}
          layout
          initial={{ opacity: 0, y: -10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.18 } }}
          transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          className="home-moment relative rounded-[24px] p-4 pr-11"
          aria-live="polite"
        >
          <button
            type="button"
            onClick={() => dismiss(moment)}
            className="absolute top-3 right-3 w-7 h-7 rounded-full flex items-center justify-center text-white/55 active:text-white"
            aria-label={tr('Dispensar', 'Dismiss')}
          >
            <X className="w-4 h-4" />
          </button>

          {moment.kind === 'welcome-back' && (
            <div className="flex gap-3.5">
              <MomentIcon tone="pink">
                <HeartHandshake className="w-5 h-5" />
              </MomentIcon>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-semibold text-white leading-snug">
                  {tr(`Que bom te ver de novo${comma}!`, `So good to see you again${comma}!`)}
                </p>
                <p className="mt-1 text-[13px] ui-muted leading-snug">
                  {moment.track
                    ? tr(
                        `Faz ${moment.days} dias desde a sua última música. Que tal recomeçar com “${moment.track.title}”?`,
                        `It's been ${moment.days} days since your last song. Start again with “${moment.track.title}”?`
                      )
                    : tr(`Faz ${moment.days} dias desde a sua última música. Senti sua falta.`, `It's been ${moment.days} days since your last song. Missed you.`)}
                </p>
                {moment.track && (
                  <MomentTrackButton track={moment.track} label={tr('Recomeçar', 'Start again')} onPlay={onPlayTrack} />
                )}
              </div>
            </div>
          )}

          {moment.kind === 'milestone' && (
            <div className="flex gap-3.5">
              <MomentIcon tone="gold">
                <PartyPopper className="w-5 h-5" />
              </MomentIcon>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-semibold text-white leading-snug">
                  {tr(`${fmt(moment.plays)} músicas ouvidas!`, `${fmt(moment.plays)} songs played!`)}
                </p>
                <p className="mt-1 text-[13px] ui-muted leading-snug">
                  {tr(
                    `Obrigado por deixar o Sounder fazer parte dos seus dias${comma}. Que venham as próximas.`,
                    `Thanks for letting Sounder be part of your days${comma}. Here's to the next ones.`
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenStats();
                  }}
                  className="mt-2.5 h-8 px-3.5 rounded-full liquid-glass-surface text-[12.5px] font-semibold text-white"
                >
                  {tr('Ver seus stats', 'See your stats')}
                </button>
              </div>
            </div>
          )}

          {moment.kind === 'anniversary' && (
            <div className="flex gap-3.5">
              <MomentIcon tone="violet">
                <Cake className="w-5 h-5" />
              </MomentIcon>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-semibold text-white leading-snug">
                  {moment.years === 1
                    ? tr('Hoje faz 1 ano que sua música mora aqui', 'Your music has lived here for 1 year today')
                    : tr(`Hoje faz ${moment.years} anos que sua música mora aqui`, `Your music has lived here for ${moment.years} years today`)}
                </p>
                <p className="mt-1 text-[13px] ui-muted leading-snug">
                  {tr(`Obrigado por cada play${comma}. Bora para mais um ano?`, `Thanks for every play${comma}. On to another year?`)}
                </p>
              </div>
            </div>
          )}

          {moment.kind === 'memory' && (
            <div className="flex gap-3.5">
              <CoverArt
                src={moment.track.coverUrl}
                alt={moment.track.title}
                accentColor={moment.track.accentColor}
                sizeClass="w-12 h-12"
                roundedClass="rounded-[14px]"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-semibold text-white leading-snug">{tr('Lembra dessa?', 'Remember this one?')}</p>
                <p className="mt-1 text-[13px] ui-muted leading-snug">
                  {tr(
                    `Há um mês você não parava de ouvir “${moment.track.title}”: foram ${moment.plays} vezes em poucos dias.`,
                    `A month ago you couldn't stop playing “${moment.track.title}”: ${moment.plays} times in a few days.`
                  )}
                </p>
                <MomentTrackButton track={moment.track} label={tr('Ouvir de novo', 'Play it again')} onPlay={onPlayTrack} />
              </div>
            </div>
          )}

          {moment.kind === 'ask-name' && (
            <div className="flex gap-3.5">
              <MomentIcon tone="green">
                <Smile className="w-5 h-5" />
              </MomentIcon>
              <form
                className="min-w-0 flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!nameDraft.trim()) return;
                  triggerHaptic('success');
                  setUserName(nameDraft);
                }}
              >
                <p className="text-[15.5px] font-semibold text-white leading-snug">{tr('Como posso te chamar?', 'What should I call you?')}</p>
                <p className="mt-1 text-[13px] ui-muted leading-snug">
                  {tr('Assim o Sounder fala com você do seu jeito.', 'So Sounder can talk to you your way.')}
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    maxLength={24}
                    autoComplete="given-name"
                    enterKeyHint="done"
                    placeholder={tr('Seu nome ou apelido', 'Your name or nickname')}
                    className="home-moment-input min-w-0 flex-1 h-9 rounded-full px-3.5 text-[13.5px] text-white placeholder:text-white/40 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!nameDraft.trim()}
                    className="mono-cta h-9 px-4 rounded-full text-[13px] font-semibold disabled:opacity-40"
                  >
                    {tr('Salvar', 'Save')}
                  </button>
                </div>
              </form>
            </div>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function MomentIcon({ tone, children }: { tone: 'pink' | 'gold' | 'violet' | 'green'; children: React.ReactNode }) {
  return (
    <span className={`home-moment-icon home-moment-icon-${tone} w-12 h-12 rounded-full flex items-center justify-center shrink-0 text-white`}>
      {children}
    </span>
  );
}

function MomentTrackButton({ track, label, onPlay }: { track: Track; label: string; onPlay: (t: Track) => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onPlay(track);
      }}
      className="mt-2.5 h-8 pl-2.5 pr-3.5 rounded-full mono-cta inline-flex items-center gap-1.5 text-[12.5px] font-semibold"
    >
      <Play className="w-3.5 h-3.5" fill="currentColor" />
      {label}
    </button>
  );
}
