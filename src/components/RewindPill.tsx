import { useMemo, useSyncExternalStore } from 'react';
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

let seenCache: string[] | null = null;
const seenListeners = new Set<() => void>();
const seenNow = () => (seenCache ??= loadSeen());

/** Called whenever a Rewind opens, wherever from (Home, Stats or Profile) */
export function markRewindSeen(id: string): void {
  if (seenNow().includes(id)) return;
  seenCache = [...seenNow(), id].slice(-40);
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(seenCache));
  } catch {
    // seen state is only cosmetic
  }
  seenListeners.forEach((fn) => fn());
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
  const seen = useSyncExternalStore((fn) => {
    seenListeners.add(fn);
    return () => seenListeners.delete(fn);
  }, seenNow);
  return { offers, seen };
}

/** Small pill next to the Home title. Opens the newest Rewind, one not opened yet first. */
export function RewindHomePill({ onOpen }: { onOpen: (period: RewindPeriod) => void }) {
  const { tr } = useI18n();
  const { offers, seen } = useRewindOffers();
  const fresh = offers.find((o) => !seen.includes(o.id));
  const offer = fresh ?? offers[0];
  if (!offer) return null;
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={() => {
        triggerHaptic('light');
        onOpen(offer.period);
      }}
      className="rewind-cta-pill relative inline-flex items-center gap-1.5 rounded-full h-8 pl-3 pr-3.5 text-[13px] font-bold"
      aria-label={fresh ? tr('Abrir o seu Rewind novo', 'Open your new Rewind') : tr('Abrir o seu Rewind', 'Open your Rewind')}
    >
      <Rewind className="w-3.5 h-3.5 fill-current" />
      Rewind
      {fresh && <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#ff5a36]" />}
    </motion.button>
  );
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
      <span className="rewind-cta-reel w-10 h-10 rounded-full flex items-center justify-center shrink-0">
        <Rewind className="w-4 h-4 fill-current" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold leading-tight truncate">{title}</span>
        <span className="rewind-cta-sub block text-[11.5px] leading-tight truncate mt-0.5">{subtitle}</span>
      </span>
      <span className="shrink-0 inline-flex items-center gap-0.5 pr-2 text-[13px] font-bold">
        {seen ? tr('Rever', 'Replay') : tr('Ver', 'View')}
        <ChevronRight className="w-4 h-4" />
      </span>
    </motion.button>
  );
}
