import { useCallback, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Rewind } from 'lucide-react';
import { useRewindArchiveVersion } from '../analytics/rewindArchive';
import { availableRewinds, type RewindOffer, type RewindPeriod } from '../analytics/rewindEngine';
import { toLocalDateKey } from '../data/musicData';
import { useI18n } from '../i18n/translations';
import { triggerHaptic } from '../utils/haptics';

const SEEN_KEY = 'sounder_rewind_seen_v1';
const MONTHS_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function loadSeen(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** Rewinds ready today and which were already opened (the pill says "chegou" until then). */
export function useRewindOffers() {
  const archiveVersion = useRewindArchiveVersion();
  const dayKey = toLocalDateKey(new Date());
  const offers = useMemo(
    () => availableRewinds(),
    // A new month (or December) brings new Rewinds; new plays can cross the minimum
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [archiveVersion, dayKey]
  );
  const [seen, setSeen] = useState<string[]>(loadSeen);
  const markSeen = useCallback((id: string) => {
    setSeen((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id].slice(-40);
      try {
        window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch {
        // seen state is only cosmetic
      }
      return next;
    });
  }, []);
  return { offers, seen, markSeen };
}

interface RewindPillProps {
  offer: RewindOffer;
  seen: boolean;
  onOpen: (period: RewindPeriod) => void;
}

/** Fully rounded pill: "Seu Rewind de novembro chegou · Ver" */
export function RewindPill({ offer, seen, onOpen }: RewindPillProps) {
  const { tr, isEn } = useI18n();
  const p = offer.period;
  const monthName = p.kind === 'month' ? (isEn ? MONTHS_EN : MONTHS_PT)[p.month] : '';

  const title =
    p.kind === 'month'
      ? seen
        ? tr(`Seu Rewind de ${monthName}`, `Your ${monthName} Rewind`)
        : tr(`Seu Rewind de ${monthName} chegou`, `Your ${monthName} Rewind is here`)
      : seen
        ? tr(`Seu Rewind ${p.year}`, `Your Rewind ${p.year}`)
        : tr(`Seu Rewind ${p.year} chegou`, `Your Rewind ${p.year} is here`);
  const subtitle =
    p.kind === 'month'
      ? tr(`${offer.plays} músicas no mês · veja o resumo`, `${offer.plays} plays that month · see the recap`)
      : offer.inProgress
        ? tr('O seu ano em música, até agora', 'Your year in music so far')
        : tr('O resumo do seu ano em música', 'Your year in music');

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      onClick={() => {
        triggerHaptic('light');
        onOpen(p);
      }}
      className="rewind-cta-pill relative w-full rounded-full p-1.5 pr-2 flex items-center gap-3 text-left"
      aria-label={title}
    >
      <span className="rewind-pill relative w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white">
        <Rewind className="w-4 h-4 fill-current" />
        {!seen && (
          <span
            aria-hidden="true"
            className="rewind-cta-dot absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#c6ff4a] ring-2 ring-[#120f1c]"
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-white leading-tight truncate">{title}</span>
        <span className="block text-[11.5px] ui-muted leading-tight truncate mt-0.5">{subtitle}</span>
      </span>
      <span
        className="shrink-0 inline-flex items-center gap-0.5 rounded-full pl-3 pr-2 py-1.5 text-[12px] font-bold"
        style={{ background: '#c6ff4a', color: '#120a1c' }}
      >
        {seen ? tr('Rever', 'Replay') : tr('Ver', 'View')}
        <ChevronRight className="w-3.5 h-3.5" />
      </span>
    </motion.button>
  );
}
