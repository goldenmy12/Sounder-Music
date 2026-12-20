import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { computeListeningCalendar } from '../../analytics/insightStats';
import type { ListeningEvent } from '../../types/music';
import { useI18n } from '../../i18n/translations';
import { triggerHaptic } from '../../utils/haptics';
import { REVEAL_SPRING } from '../ui/SounderUi';

/**
 * Listening calendar for the Stats screen: 26-week heatmap. Laid out like the other Sounder
 * charts (uppercase title, chart on the page background with no container).
 */

const CELL = 13;
const GAP = 3;

export function ListeningCalendarCard({ events }: { events: ListeningEvent[] }) {
  const { tr, lang } = useI18n();
  const locale = lang === 'en' ? 'en-US' : 'pt-BR';
  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale, opts);
  const cal = useMemo(() => computeListeningCalendar(events, 26), [events]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  // Open on the most recent weeks
  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);

  const selected = useMemo(() => {
    if (!selectedKey) return null;
    for (const w of cal.weeks) for (const d of w) if (d.key === selectedKey) return d;
    return null;
  }, [cal, selectedKey]);

  // Month label over the week that contains the 1st of that month
  const monthLabels = cal.weeks.map((w) => {
    const first = w.find((d) => d.date.getDate() === 1);
    return first ? fmt(first.date, { month: 'short' }).replace('.', '') : null;
  });

  const playsLabel = (n: number) => `${n} ${n === 1 ? tr('reprodução', 'play') : tr('reproduções', 'plays')}`;

  return (
    <section className="space-y-4">
      {/* Header: title + tapped-day readout */}
      <div className="min-w-0">
        <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
          {tr('Calendário de escuta', 'Listening calendar')}
        </h3>
        <div className="h-5 mt-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={selected ? selected.key : 'hint'}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="text-[11.5px] text-[#8E8FA6] truncate"
            >
              {selected ? (
                <>
                  <span className="text-white first-letter:uppercase inline-block">
                    {fmt(selected.date, { weekday: 'short', day: 'numeric', month: 'short' })}
                  </span>
                  {' · '}
                  {selected.plays > 0 ? playsLabel(selected.plays) : tr('nenhuma reprodução', 'no plays')}
                </>
              ) : (
                tr('Últimos 6 meses · toque num dia', 'Last 6 months · tap a day')
              )}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>

      {/* Heatmap: columns = weeks (Monday on top), scrolls sideways, opens on the latest weeks */}
      <div ref={scrollerRef} className="-mx-4 px-4 overflow-x-auto no-scrollbar">
        <div className="inline-flex flex-col" style={{ gap: GAP + 3 }}>
          <div className="flex" style={{ gap: GAP }}>
            {monthLabels.map((label, idx) => (
              <span key={idx} className="text-[11px] text-[#8E8FA6] whitespace-nowrap" style={{ width: CELL, height: 12 }}>
                {label ?? ''}
              </span>
            ))}
          </div>
          <div className="flex" style={{ gap: GAP }}>
            {cal.weeks.map((week, wIdx) => (
              <motion.div
                key={week[0].key}
                className="flex flex-col"
                style={{ gap: GAP }}
                initial={{ opacity: 0, y: 6 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ ...REVEAL_SPRING, delay: Math.min(0.5, (cal.weeks.length - 1 - wIdx) * 0.025) }}
              >
                {week.map((day) => (
                  <button
                    key={day.key}
                    type="button"
                    disabled={day.future}
                    data-level={day.level}
                    data-future={day.future ? 'true' : undefined}
                    data-selected={selectedKey === day.key ? 'true' : undefined}
                    onClick={() => {
                      triggerHaptic('selection');
                      setSelectedKey((prev) => (prev === day.key ? null : day.key));
                    }}
                    className="ui-heat rounded-[4px] transition-transform active:scale-90"
                    style={{ width: CELL, height: CELL }}
                    aria-label={`${fmt(day.date, { day: 'numeric', month: 'long' })}: ${playsLabel(day.plays)}`}
                  />
                ))}
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer: totals on the left, intensity legend on the right */}
      <div className="flex items-center justify-between gap-3 text-[11px] text-[#8E8FA6]">
        <div className="flex items-center gap-3 min-w-0 tabular-nums">
          <span>
            <span className="font-mono text-white">{cal.activeDays}</span> {tr('dias com música', 'days with music')}
          </span>
          {cal.busiestDay && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setSelectedKey(cal.busiestDay!.key);
              }}
              className="truncate hover:text-white transition-colors"
            >
              {tr('pico', 'peak')}{' '}
              <span className="font-mono text-white">
                {fmt(cal.busiestDay.date, { day: '2-digit', month: '2-digit' })}
              </span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} data-level={l} className="ui-heat rounded-[3px]" style={{ width: 9, height: 9 }} />
          ))}
        </div>
      </div>
    </section>
  );
}
