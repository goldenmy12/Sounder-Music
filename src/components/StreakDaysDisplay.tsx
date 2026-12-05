import { useId } from 'react';
import { motion } from 'motion/react';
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

export function StreakDaysDisplay({ days, animatedCount = true }: StreakDaysDisplayProps) {
  const tier = getStreakHeatTier(days);
  const isHeated = tier >= 5;
  const gradId = useId().replace(/:/g, '');

  return (
    <div className={`streak-tier-${tier} relative inline-flex items-start gap-1.5`}>
      {/* Restrained breathing ambient glow behind number + icon (only active from day 5+) */}
      {isHeated && (
        <motion.span
          aria-hidden="true"
          initial={{ opacity: 0.25, scale: 0.94 }}
          animate={{ opacity: [0.28, 0.52, 0.28], scale: [0.96, 1.04, 0.96] }}
          transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
          className="streak-glow-aura pointer-events-none absolute -inset-x-3 -inset-y-1.5 rounded-full blur-xl"
        />
      )}

      {/* Streak Number */}
      <span
        className={`relative font-mono text-[56px] leading-none font-medium tracking-tight tabular-nums ${
          isHeated
            ? 'streak-number-heated animate-gradient-text'
            : 'text-white group-hover:text-[#A497FF] transition-colors'
        }`}
      >
        {animatedCount ? <AnimatedNumber value={days} duration={0.75} /> : days}
      </span>

      {/* Matching Gradient Upward Arrow Icon with subtle motion */}
      <motion.span
        initial={{ opacity: 0, y: 6 }}
        animate={
          isHeated
            ? { opacity: 1, y: [0, -2, 0] }
            : { opacity: 1, y: 0 }
        }
        transition={
          isHeated
            ? {
                opacity: { duration: 0.4 },
                y: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
              }
            : { duration: 0.45, delay: 0.12 }
        }
        className={`relative mt-1 inline-flex items-center justify-center ${
          isHeated ? 'streak-icon-heated' : ''
        }`}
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
              <stop offset="0%" style={{ stopColor: 'var(--streak-c1)' }}>
                {isHeated && (
                  <animate
                    attributeName="stop-opacity"
                    values="0.9;1;0.9"
                    dur="4s"
                    repeatCount="indefinite"
                  />
                )}
              </stop>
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
      </motion.span>
    </div>
  );
}
