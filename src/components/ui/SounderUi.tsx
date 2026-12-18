import { useEffect, useRef, type ReactNode } from 'react';
import { LayoutGroup, motion, type Transition } from 'motion/react';
import { triggerHaptic } from '../../utils/haptics';

/**
 * Sounder design system building blocks, shared by every screen: segmented pills whose
 * active background morphs between options (shared layoutId), spring reveals on scroll,
 * glass metric cards and share bars. Everything animates transform/opacity only, so it
 * stays smooth on low-end Android.
 */

/** Indicator morph: quick, soft-landing spring (iOS segmented control feel) */
export const SEGMENT_SPRING: Transition = { type: 'spring', stiffness: 520, damping: 40, mass: 0.85 };
/** Content swap when a tab/segment changes (short, no bounce: it must not feel laggy) */
export const TAB_SWAP_TRANSITION: Transition = { duration: 0.24, ease: [0.22, 1, 0.36, 1] };
/** Card / section reveal spring */
export const REVEAL_SPRING: Transition = { type: 'spring', stiffness: 170, damping: 24, mass: 1 };

const REVEAL_VIEWPORT = { once: true, amount: 0.15 } as const;

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
}

/**
 * Row of pills with one sliding "active" background. With `scrollable`, the row scrolls
 * horizontally and keeps the active pill in view (e.g. when the scroll-spy changes it).
 */
export function SegmentedPills<T extends string>({
  id,
  options,
  value,
  onChange,
  scrollable = false,
  size = 'md',
  className = '',
  accent,
}: {
  id: string;
  options: SegmentOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  scrollable?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  /**
   * Tint taken from the artwork (artist/album pages): the indicator uses `fill` with `ink`
   * text, and idle pills become glass tinted with `glass`.
   */
  accent?: { fill: string; ink: string; glass: string };
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!scrollable || value === null) return;
    const row = rowRef.current;
    const active = row?.querySelector<HTMLElement>(`[data-seg-value="${CSS.escape(value)}"]`);
    if (!row || !active) return;
    const target = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
    row.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }, [value, scrollable]);

  const pad = size === 'sm' ? 'px-3.5 py-1.5' : 'px-4 py-[7px]';

  return (
    <LayoutGroup id={id}>
      <div
        ref={rowRef}
        role="tablist"
        className={`ui-seg flex items-center gap-1.5 ${
          scrollable ? 'overflow-x-auto no-scrollbar carousel-scroll' : 'flex-wrap'
        } ${className}`}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <motion.button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              data-seg-value={opt.value}
              whileTap={{ scale: 0.94 }}
              transition={SEGMENT_SPRING}
              onClick={() => {
                if (!active) triggerHaptic('selection');
                onChange(opt.value);
              }}
              style={
                accent
                  ? active
                    ? { color: accent.ink }
                    : {
                        ['--glass-bg' as string]: accent.glass,
                        ['--glass-bg-light' as string]: accent.glass,
                      }
                  : undefined
              }
              className={`relative ${pad} rounded-full text-xs font-medium whitespace-nowrap shrink-0 isolate ${
                accent
                  ? active
                    ? 'font-semibold'
                    : 'liquid-glass liquid-glass-pill text-zinc-300 hover:text-white'
                  : active
                    ? 'ui-seg-on'
                    : 'ui-seg-off'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="seg-indicator"
                  transition={SEGMENT_SPRING}
                  style={accent ? { backgroundColor: accent.fill } : undefined}
                  className="ui-seg-indicator absolute inset-0 rounded-full -z-10"
                />
              )}
              <span className="relative inline-flex items-center gap-1.5">
                {opt.icon}
                {opt.label}
              </span>
            </motion.button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

/**
 * Drop-in sliding background for hand-built segmented controls: render it inside the active
 * option (which needs `relative isolate` and the `ui-seg-on` text color). Options sharing a
 * `layoutId` hand the indicator over with a spring.
 */
export function ActiveIndicator({ layoutId, className = 'rounded-full' }: { layoutId: string; className?: string }) {
  return (
    <motion.span
      layoutId={layoutId}
      transition={SEGMENT_SPRING}
      className={`ui-seg-indicator absolute inset-0 -z-10 ${className}`}
    />
  );
}

/** Section that rises and fades in (spring) the first time it scrolls into view. */
export function Reveal({
  children,
  className,
  delay = 0,
  as = 'div',
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  as?: 'div' | 'section';
}) {
  const Comp = as === 'section' ? motion.section : motion.div;
  return (
    <Comp
      initial={{ opacity: 0, y: 26, scale: 0.985 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={REVEAL_VIEWPORT}
      transition={{ ...REVEAL_SPRING, delay }}
      className={className}
    >
      {children}
    </Comp>
  );
}

/** Small uppercase heading used above every block of the stats screen. */
export function SectionTitle({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="ui-section-title">{children}</h2>
      {trailing}
    </div>
  );
}

/** Glass metric card: icon chip + label on top, big number below; pops in with a stagger. */
export function InsightCard({
  icon,
  label,
  children,
  index = 0,
  className = '',
}: {
  icon: ReactNode;
  label: ReactNode;
  children: ReactNode;
  index?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={REVEAL_VIEWPORT}
      transition={{ ...REVEAL_SPRING, delay: 0.04 + index * 0.05 }}
      whileTap={{ scale: 0.97 }}
      className={`ui-card relative overflow-hidden rounded-[22px] px-3.5 pt-3 pb-3.5 flex flex-col gap-2.5 ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="ui-icon-chip w-7 h-7 rounded-full flex items-center justify-center shrink-0">
          {icon}
        </span>
        <p className="text-[11.5px] ui-muted leading-tight line-clamp-2">{label}</p>
      </div>
      {children}
    </motion.div>
  );
}

/** Horizontal share bar (0..1) that grows from the left when it appears. */
export function ShareBar({ ratio, delay = 0 }: { ratio: number; delay?: number }) {
  const r = Math.max(0.04, Math.min(1, ratio));
  return (
    <span className="ui-bar-track block h-[3px] w-full rounded-full overflow-hidden">
      <motion.span
        className="ui-bar-fill block h-full rounded-full origin-left"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: r }}
        transition={{ ...REVEAL_SPRING, delay }}
      />
    </span>
  );
}
