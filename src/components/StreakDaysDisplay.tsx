import { memo, useId, useRef } from 'react';
import { usePauseWhenOffscreen } from '../utils/visibility';
import type { StreakTrend } from '../analytics/statsEngine';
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
  trend?: StreakTrend;
  todayPlays?: number;
  previousPlays?: number;
  animatedCount?: boolean;
  monochrome?: boolean;
}

export const StreakDaysDisplay = memo(function StreakDaysDisplay({
  days,
  trend = 'same',
  todayPlays,
  previousPlays,
  animatedCount = true,
  monochrome = false,
}: StreakDaysDisplayProps) {
  const tier = getStreakHeatTier(days);
  const isHeated = tier >= 5;
  const gradId = useId().replace(/:/g, '');
  const numberRef = useRef<HTMLSpanElement | null>(null);
  usePauseWhenOffscreen(numberRef);

  const trendTitle =
    todayPlays !== undefined && previousPlays !== undefined
      ? trend === 'up'
        ? `Mais músicas hoje (${todayPlays}) que antes (${previousPlays})`
        : trend === 'down'
          ? `Menos músicas hoje (${todayPlays}) que antes (${previousPlays})`
          : `Mesma quantidade de músicas (${todayPlays} vs ${previousPlays})`
      : trend === 'up'
        ? 'Mais músicas que no dia anterior'
        : trend === 'down'
          ? 'Menos músicas que no dia anterior'
          : 'Mesma quantidade do dia anterior';

  const iconStroke = monochrome
    ? trend === 'up'
      ? '#FFFFFF'
      : trend === 'down'
        ? '#A1A1AA'
        : '#71717A'
    : trend === 'up'
      ? isHeated
        ? `url(#streak-arrow-${gradId})`
        : '#5EE0B5'
      : trend === 'down'
        ? '#E87564'
        : '#9A9BB2';

  return (
    <div className={`${monochrome ? '' : `streak-tier-${tier} `}relative inline-flex items-start gap-1.5`}>
      {/* Streak Number (no background glow; monochrome on Home, animated gradient tier on Stats) */}
      <span
        ref={numberRef}
        className={`relative font-mono text-[56px] leading-none font-semibold tracking-tight tabular-nums ${
          monochrome
            ? 'text-white group-hover:text-zinc-300 transition-colors'
            : isHeated
              ? 'streak-number-heated animate-gradient-text'
              : 'text-white group-hover:text-zinc-200 transition-colors'
        }`}
      >
        {animatedCount ? <AnimatedNumber value={days} duration={0.75} /> : days}
      </span>

      {/* Dynamic Daily Comparison Indicator: ↑ (more), — (same), ↓ (less) */}
      <span
        className="relative mt-1 inline-flex items-center justify-center"
        title={trendTitle}
        aria-label={trendTitle}
      >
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
          {trend === 'up' && (
            <path
              d="M12 19V5M5 12l7-7 7 7"
              stroke={iconStroke}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {trend === 'same' && (
            <path
              d="M5 12h14"
              stroke={iconStroke}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          )}
          {trend === 'down' && (
            <path
              d="M12 5v14M19 12l-7 7-7-7"
              stroke={iconStroke}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </span>
    </div>
  );
});
