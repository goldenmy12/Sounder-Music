import { memo, useId } from 'react';
import { AnimatedNumber } from './SounderCharts';

export type StreakHeatTier = 0 | 5 | 10 | 15 | 20 | 30;

export function getStreakHeatTier(days: number): StreakHeatTier {
  if (days >= 30) return 30;
  if (days >= 20) return 20;
  if (days >= 15) return 15;
  if (days >= 10) return 10;
  if (days >= 5) return 5;
  return 0;
}

interface StreakDaysDisplayProps {
  days: number;
  animatedCount?: boolean;
}

export const StreakDaysDisplay = memo(function StreakDaysDisplay({
  days,
  animatedCount = true,
}: StreakDaysDisplayProps) {
  const tier = getStreakHeatTier(days);
  const isHeated = tier >= 5;
  const gradId = useId().replace(/:/g, '');

  return (
    <div className={`streak-tier-${tier} relative inline-flex items-start gap-1.5`}>
      {/* Lightweight static radial ambient aura (zero blur filter, zero continuous repaint) */}
      {isHeated && (
        <span
          aria-hidden="true"
          className="streak-glow-aura pointer-events-none absolute -inset-x-5 -inset-y-3 rounded-full opacity-90"
        />
      )}

      {/* Streak Number */}
      <span
        className={`relative font-mono text-[56px] leading-none font-medium tracking-tight tabular-nums ${
          isHeated
            ? 'streak-number-heated'
            : 'text-white group-hover:text-[#A497FF] transition-colors'
        }`}
      >
        {animatedCount ? <AnimatedNumber value={days} duration={0.75} /> : days}
      </span>

      {/* Matching Gradient Upward Arrow Icon */}
      <span className="relative mt-1 inline-flex items-center justify-center">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="w-6 h-6 overflow-visible"
        >
          <defs>
            <linearGradient
              id={`streak-arrow-${gradId}`}
              x1="0%"
              y1="100%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" style={{ stopColor: 'var(--streak-c1)' }} />
              <stop offset="52%" style={{ stopColor: 'var(--streak-c2)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--streak-c3)' }} />
            </linearGradient>
          </defs>
          <path
            d="M12 19V5M5 12l7-7 7 7"
            stroke={isHeated ? `url(#streak-arrow-${gradId})` : '#7C6CF6'}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  );
});
