import { useEffect, useId, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, useInView } from 'motion/react';
import { Info } from 'lucide-react';
import type {
  DecadeBarItem,
  ImpressionLevel,
  TagCloudItem,
} from '../analytics/statsEngine';
import type { AudioProfile, TimelineFilter } from '../types/music';

const STAT_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const STAT_VIEWPORT = { once: true, amount: 0.22 } as const;

export function AnimatedNumber({
  value,
  decimals = 0,
  duration = 0.72,
  padZero = 0,
}: {
  value: number;
  decimals?: number;
  duration?: number;
  padZero?: number;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(spanRef, { once: true, amount: 0.3 });
  const prevValueRef = useRef(0);
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!inView) return;
    const from = prevValueRef.current;
    const controls = animate(from, value, {
      duration,
      ease: STAT_EASE,
      onUpdate: (latest) => setDisplay(latest),
    });
    prevValueRef.current = value;
    return () => controls.stop();
  }, [inView, value, duration]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : padZero > 0
        ? String(Math.round(display)).padStart(padZero, '0')
        : String(Math.round(display));

  return <span ref={spanRef}>{formatted}</span>;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): string {
  const k = clamp01(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r}, ${g}, ${bl})`;
}

/**
 * Quantity-responsive signature purple:
 * Lower count (0) -> standard brand purple (#7C6CF6)
 * Higher count (1) -> progressively deeper, darker violet (#352599)
 */
export function getPurpleShadeByIntensity(intensity: number): string {
  const t = clamp01(intensity);
  const stops: Array<[number, [number, number, number]]> = [
    [0, [124, 108, 246]], // #7C6CF6 standard brand purple
    [0.45, [96, 80, 219]], // #6050DB medium-deep violet
    [0.75, [71, 55, 186]], // #4737BA deep violet
    [1, [50, 35, 148]], // #322394 darkest rich purple
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i];
    const [p1, c1] = stops[i + 1];
    if (t >= p0 && t <= p1) {
      return lerpRgb(c0, c1, (t - p0) / (p1 - p0));
    }
  }
  return lerpRgb(stops[stops.length - 1][1], stops[stops.length - 1][1], 1);
}

/**
 * Thermal peak-hour gradient:
 * Low listening (0) -> brand identity purple (#7C6CF6)
 * Growing intensity -> violet-magenta -> warm coral -> hot red (#E5383B)
 */
function getPeakThermalColor(heat: number): string {
  const t = clamp01(heat);
  const stops: Array<[number, [number, number, number]]> = [
    [0, [124, 108, 246]], // #7C6CF6 identity purple
    [0.25, [166, 94, 236]], // #A65EEC warm violet
    [0.5, [220, 91, 162]], // #DC5BA2 magenta
    [0.76, [242, 107, 86]], // #F26B56 warm coral-orange
    [1, [229, 53, 59]], // #E5353B hot red
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i];
    const [p1, c1] = stops[i + 1];
    if (t >= p0 && t <= p1) {
      return lerpRgb(c0, c1, (t - p0) / (p1 - p0));
    }
  }
  return 'rgb(229, 53, 59)';
}

function formatInsightText(text: string) {
  const tokenRegex =
    /("[^"]+"|\b\d+(?:[.,]\d+)?(?:%|x|h\b|min\b)?|\b(?:músicas?|faixas?|álbu(?:m|ns)|artistas?)\b)/gi;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('"') && part.endsWith('"')) {
      return (
        <strong key={idx} className="font-semibold text-[#C4BCFF]">
          {part}
        </strong>
      );
    }
    if (/^\d/.test(part)) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part}
        </strong>
      );
    }
    if (/^(?:músicas?|faixas?|álbu(?:m|ns)|artistas?)$/i.test(part)) {
      return (
        <strong key={idx} className="font-semibold text-[#A497FF]">
          {part}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function InsightCallout({ text }: { text: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.45, delay: 0.14, ease: STAT_EASE }}
      className="bg-[#12121B] border border-white/[0.05] rounded-2xl px-4 py-3.5 flex items-start gap-3"
    >
      <Info className="w-4 h-4 text-[#7C6CF6] shrink-0 mt-0.5" />
      <p className="text-xs leading-relaxed text-[#A6A7BD]">{formatInsightText(text)}</p>
    </motion.div>
  );
}

/* ============================================================================
 * 1. TIMELINE BAR CHART (Seg..Dom with Hoje / Ontem / Tudo)
 * ============================================================================ */
interface TimelineBarChartProps {
  timelineByFilter: Record<TimelineFilter, Array<{ day: string; value: number }>>;
}

export function TimelineBarChart({ timelineByFilter }: TimelineBarChartProps) {
  const [filter, setFilter] = useState<TimelineFilter>('Hoje');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const data = timelineByFilter[filter];
  const rawMax = Math.max(...data.map((d) => d.value), 0);
  const scaleMax = Math.max(10, Math.ceil(rawMax / 5) * 5);
  const yTicks = [
    scaleMax,
    Math.round(scaleMax * 0.7),
    Math.round(scaleMax * 0.5),
    Math.round(scaleMax * 0.3),
    0,
  ];

  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.22 });

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.48, ease: STAT_EASE }}
      className="space-y-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
          LINHA DO TEMPO
        </h3>
        <AnimatePresence mode="wait">
          {selectedDay && (
            <motion.span
              key={selectedDay}
              initial={{ opacity: 0, y: -4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.96 }}
              transition={{ duration: 0.2, ease: STAT_EASE }}
              className="font-mono text-xs text-[#7C6CF6] tabular-nums"
            >
              {selectedDay}: {data.find((d) => d.day === selectedDay)?.value ?? 0} reprod.
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-2">
        {(['Hoje', 'Ontem', 'Tudo'] as TimelineFilter[]).map((tab) => {
          const active = filter === tab;
          return (
            <motion.button
              key={tab}
              type="button"
              whileTap={{ scale: 0.93 }}
              onClick={() => {
                setFilter(tab);
                setSelectedDay(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#7C6CF6] text-white'
                  : 'bg-[#171722] text-[#8E8FA6] hover:text-white'
              }`}
            >
              {tab}
            </motion.button>
          );
        })}
      </div>

      <div className="pt-2">
        <div className="relative h-[168px] flex">
          <div className="flex flex-col justify-between pr-3 pb-6 text-[11px] font-mono text-[#6F7085] tabular-nums select-none">
            {yTicks.map((t, idx) => (
              <span key={`${t}-${idx}`}>{t}</span>
            ))}
          </div>

          <div className="relative flex-1 flex flex-col">
            <div className="relative flex-1 flex items-end justify-between gap-2.5 px-1">
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                {yTicks.map((t, idx) => (
                  <div
                    key={`grid-${t}-${idx}`}
                    className="w-full border-b border-dashed border-white/[0.06]"
                  />
                ))}
              </div>

              {data.map((item, idx) => {
                const heightPct =
                  item.value === 0 ? 4 : Math.max(12, Math.min(100, (item.value / scaleMax) * 100));
                const isZero = item.value === 0;
                const isSelected = selectedDay === item.day;
                // Less plays = standard purple (#7C6CF6), more plays = progressively darker purple
                const purpleIntensity =
                  item.value <= 1
                    ? 0
                    : rawMax <= 1
                      ? 0
                      : Math.min(1, (item.value - 1) / Math.max(1, rawMax - 1));
                const barFill = isZero
                  ? 'var(--chart-bar-zero)'
                  : getPurpleShadeByIntensity(purpleIntensity);

                return (
                  <motion.button
                    key={item.day}
                    type="button"
                    whileTap={{ scaleY: 0.94, scaleX: 1.04 }}
                    onClick={() => setSelectedDay(isSelected ? null : item.day)}
                    className="relative z-10 flex-1 h-full flex items-end justify-center group"
                    aria-label={`${item.day}: ${item.value} reproduções`}
                  >
                    <motion.div
                      initial={{ height: '0%', opacity: 0.35 }}
                      animate={{
                        height: inView ? `${heightPct}%` : '0%',
                        opacity: inView ? 1 : 0.35,
                        backgroundColor: barFill,
                      }}
                      transition={{
                        duration: 0.52,
                        delay: idx * 0.04,
                        ease: STAT_EASE,
                      }}
                      className={`w-full max-w-[34px] rounded-t-xl rounded-b-sm origin-bottom ${
                        isSelected
                          ? 'ring-2 ring-[#A99CFF]/80 brightness-110'
                          : 'group-hover:brightness-110'
                      }`}
                    />
                  </motion.button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2.5 px-1 pt-2.5">
              {data.map((item) => (
                <span
                  key={item.day}
                  className={`flex-1 text-center text-[11px] transition-colors ${
                    selectedDay === item.day ? 'text-white font-medium' : 'text-[#6F7085]'
                  }`}
                >
                  {item.day}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
}

/* ============================================================================
 * 2. COEFICIENTE MUSICAL (3 Concentric Thick Rings with Cap Icons)
 * ============================================================================ */
interface MusicalCoefficientChartProps {
  score: number;
  tracksCount: number;
  artistsCount: number;
  albumsCount: number;
  rings: {
    tracksPct: number;
    albumsPct: number;
    artistsPct: number;
  };
  insight: string;
}

export function MusicalCoefficientChart({
  score,
  tracksCount,
  artistsCount,
  albumsCount,
  rings,
  insight,
}: MusicalCoefficientChartProps) {
  const cx = 120;
  const cy = 120;

  const ringDefs = [
    { key: 'tracks', r: 96, pct: rings.tracksPct, color: '#E86A65', icon: 'disc' as const },
    { key: 'albums', r: 74, pct: rings.albumsPct, color: '#56CEB2', icon: 'note' as const },
    {
      key: 'artists',
      r: 52,
      pct: rings.artistsPct,
      color: getPurpleShadeByIntensity(rings.artistsPct / 100),
      icon: 'mic' as const,
    },
  ];

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-5"
    >
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
        COEFICIENTE MUSICAL
      </h3>

      <div className="flex justify-center">
        <div className="relative w-full aspect-square flex items-center justify-center">
          <svg viewBox="12 12 216 216" className="w-full h-full">
            {ringDefs.map((ring, idx) => {
              const circ = 2 * Math.PI * ring.r;
              const visiblePct = ring.pct > 0 ? Math.max(8, ring.pct) : 0;
              const dashOffset = circ * (1 - visiblePct / 100);
              return (
                <g key={ring.key}>
                  {/* Background ring track */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={ring.r}
                    fill="none"
                    stroke="var(--chart-track)"
                    strokeWidth="17"
                  />
                  {/* Active progress arc rotated so 0% starts at 12 o'clock */}
                  {visiblePct > 0 && (
                    <motion.circle
                      cx={cx}
                      cy={cy}
                      r={ring.r}
                      fill="none"
                      stroke={ring.color}
                      strokeWidth="17"
                      strokeLinecap="round"
                      strokeDasharray={circ}
                      initial={{ strokeDashoffset: circ }}
                      whileInView={{ strokeDashoffset: dashOffset }}
                      viewport={STAT_VIEWPORT}
                      transition={{
                        duration: 0.95,
                        delay: 0.06 + idx * 0.11,
                        ease: STAT_EASE,
                      }}
                      transform={`rotate(-90 ${cx} ${cy})`}
                    />
                  )}
                </g>
              );
            })}

            {/* Crisp miniature dark icons centered inside the 12-o'clock start cap of each ring */}
            {/* Outer cap: vinyl disc icon */}
            <g transform="translate(120, 24)" opacity={rings.tracksPct > 0 ? 0.85 : 0.35}>
              <circle cx="0" cy="0" r="4.2" fill="none" stroke="var(--chart-cap-icon)" strokeWidth="1.4" />
              <circle cx="0" cy="0" r="1.2" fill="var(--chart-cap-icon)" />
            </g>
            {/* Middle cap: music note icon */}
            <g transform="translate(120, 46)" opacity={rings.albumsPct > 0 ? 0.85 : 0.35}>
              <path
                d="M-2.5 2.5V-3L3-4V1.8M-2.5 2.5A1.5 1.5 0 1 1-4 1A1.5 1.5 0 0 1-2.5 2.5ZM3 1.8A1.5 1.5 0 1 1 1.5 0.3A1.5 1.5 0 0 1 3 1.8Z"
                fill="none"
                stroke="var(--chart-cap-icon)"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
            {/* Inner cap: microphone icon */}
            <g transform="translate(120, 68)" opacity={rings.artistsPct > 0 ? 0.85 : 0.35}>
              <line x1="-2.8" y1="2.8" x2="2.2" y2="-2.2" stroke="var(--chart-cap-icon)" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="2.5" cy="-2.5" r="1.8" fill="var(--chart-cap-icon)" />
            </g>
          </svg>

          {/* Center Score Number */}
          <motion.span
            initial={{ opacity: 0, scale: 0.84 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.55, delay: 0.12, ease: STAT_EASE }}
            className="absolute font-mono text-5xl font-medium text-white tabular-nums"
          >
            <AnimatedNumber value={score} duration={0.9} />
          </motion.span>
        </div>
      </div>

      {/* 3-Column Real Counts */}
      <div className="grid grid-cols-3 gap-3 text-center">
        {[
          { label: 'Faixas', val: tracksCount },
          { label: 'Artistas', val: artistsCount },
          { label: 'Álbuns', val: albumsCount },
        ].map((item, idx) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.42, delay: 0.14 + idx * 0.06, ease: STAT_EASE }}
          >
            <p className="font-mono text-2xl font-medium text-white tabular-nums">
              <AnimatedNumber value={item.val} duration={0.75} />
            </p>
            <p className="text-xs text-[#7E7F96] mt-0.5">{item.label}</p>
          </motion.div>
        ))}
      </div>

      <InsightCallout text={insight} />
    </motion.section>
  );
}

/* ============================================================================
 * 3. HORÁRIO DE PICO (24h Circular Polar Clock)
 * ============================================================================ */
interface PeakHourClockChartProps {
  hourlyValues: number[];
  peakHour: number | null;
  avgPerDay: number;
  insight: string;
}

export function PeakHourClockChart({
  hourlyValues,
  peakHour,
  avgPerDay,
  insight,
}: PeakHourClockChartProps) {
  const [activeHour, setActiveHour] = useState<number | null>(null);

  const cx = 130;
  const cy = 130;
  const rInner = 46;
  const rOuterBg = 114;
  const maxVal = Math.max(...hourlyValues, 0);

  const createWedgePath = (index: number, innerR: number, outerR: number): string => {
    const startAngle = ((index * 15 - 90) * Math.PI) / 180;
    const endAngle = (((index + 1) * 15 - 90) * Math.PI) / 180;
    const x1 = cx + innerR * Math.cos(startAngle);
    const y1 = cy + innerR * Math.sin(startAngle);
    const x2 = cx + outerR * Math.cos(startAngle);
    const y2 = cy + outerR * Math.sin(startAngle);
    const x3 = cx + outerR * Math.cos(endAngle);
    const y3 = cy + outerR * Math.sin(endAngle);
    const x4 = cx + innerR * Math.cos(endAngle);
    const y4 = cy + innerR * Math.sin(endAngle);
    return `M ${x1} ${y1} L ${x2} ${y2} A ${outerR} ${outerR} 0 0 1 ${x3} ${y3} L ${x4} ${y4} A ${innerR} ${innerR} 0 0 0 ${x1} ${y1} Z`;
  };

  const displayHour = activeHour !== null ? activeHour : peakHour;
  const displayCount =
    activeHour !== null ? hourlyValues[activeHour] ?? 0 : avgPerDay;

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-5"
    >
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
        HORÁRIO DE PICO
      </h3>

      <div className="flex justify-center">
        <svg
          viewBox="12 12 236 236"
          className="w-full aspect-square overflow-visible select-none"
          role="img"
          aria-label="Relógio polar de horário de pico de audição"
        >
          <defs>
            {maxVal > 0 &&
              hourlyValues.map((val, hourIdx) => {
                if (val <= 0) return null;
                const midAngle = (((hourIdx + 0.5) * 15 - 90) * Math.PI) / 180;
                const norm = val / maxVal;
                const outerR = rInner + Math.max(16, norm * (rOuterBg - rInner));
                const volumeHeat = Math.min(1, (val - 1) / 7);
                const relativeHeat = maxVal > 1 ? (val - 1) / (maxVal - 1) : 0;
                const heat =
                  maxVal >= 5 ? relativeHeat * 0.65 + volumeHeat * 0.35 : volumeHeat;

                const x1 = cx + rInner * Math.cos(midAngle);
                const y1 = cy + rInner * Math.sin(midAngle);
                const x2 = cx + outerR * Math.cos(midAngle);
                const y2 = cy + outerR * Math.sin(midAngle);

                return (
                  <linearGradient
                    key={`peak-grad-${hourIdx}`}
                    id={`peakSliceGrad-${hourIdx}`}
                    gradientUnits="userSpaceOnUse"
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                  >
                    <stop offset="0%" stopColor={getPeakThermalColor(heat * 0.35)} />
                    <stop offset="55%" stopColor={getPeakThermalColor(heat * 0.78)} />
                    <stop offset="100%" stopColor={getPeakThermalColor(heat)} />
                  </linearGradient>
                );
              })}
          </defs>

          {hourlyValues.map((_, hourIdx) => (
            <path
              key={`bg-${hourIdx}`}
              d={createWedgePath(hourIdx, rInner, rOuterBg)}
              fill="var(--chart-wedge-bg)"
              stroke="var(--chart-stroke)"
              strokeWidth="1.2"
              className="cursor-pointer transition-opacity hover:opacity-90"
              onClick={() => setActiveHour(activeHour === hourIdx ? null : hourIdx)}
            />
          ))}

          {maxVal > 0 &&
            hourlyValues.map((val, hourIdx) => {
              if (val <= 0) return null;
              const norm = val / maxVal;
              const outerR = rInner + Math.max(16, norm * (rOuterBg - rInner));
              const isSelected = activeHour === hourIdx;
              return (
                <motion.path
                  key={`val-${hourIdx}`}
                  initial={{ opacity: 0, scale: 0.48 }}
                  whileInView={{ opacity: isSelected ? 1 : 0.94, scale: isSelected ? 1.03 : 1 }}
                  viewport={STAT_VIEWPORT}
                  transition={{
                    duration: 0.56,
                    delay: 0.04 + hourIdx * 0.018,
                    ease: STAT_EASE,
                  }}
                  d={createWedgePath(hourIdx, rInner, outerR)}
                  fill={`url(#peakSliceGrad-${hourIdx})`}
                  stroke={isSelected ? 'var(--chart-selected-stroke)' : 'var(--chart-stroke)'}
                  strokeWidth={isSelected ? '1.6' : '1.2'}
                  style={{ transformOrigin: `${cx}px ${cy}px` }}
                  className="cursor-pointer"
                  onClick={() => setActiveHour(activeHour === hourIdx ? null : hourIdx)}
                />
              );
            })}

          <circle cx={cx} cy={cy} r={rInner} fill="var(--chart-center)" />
          <circle cx={cx} cy={cy} r={20} fill="var(--chart-center-inner)" />

          <text
            x={cx}
            y={cy - 28}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px]"
          >
            00
          </text>
          <text
            x={cx + 31}
            y={cy + 1}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px]"
          >
            06
          </text>
          <text
            x={cx}
            y={cy + 31}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px]"
          >
            12
          </text>
          <text
            x={cx - 31}
            y={cy + 1}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[#9A9BB2] font-mono text-[11px]"
          >
            18
          </text>
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-4 text-center pt-1">
        <div>
          <p className="font-mono text-3xl font-medium text-white tabular-nums">
            {displayHour !== null ? (
              <>
                <AnimatedNumber value={displayHour} padZero={2} duration={0.55} />
                <span className="text-xl font-normal text-[#C6C7D6]">h</span>
              </>
            ) : (
              '--'
            )}
          </p>
          <p className="text-xs text-[#7E7F96] mt-1">
            {activeHour !== null ? 'Hora selecionada' : 'Pico de escuta'}
          </p>
        </div>
        <div>
          <p className="font-mono text-3xl font-medium text-white tabular-nums">
            <AnimatedNumber value={displayCount} duration={0.55} />
          </p>
          <p className="text-xs text-[#7E7F96] mt-1">
            {activeHour !== null ? 'Plays nessa hora' : 'Você ouve em média'}
          </p>
        </div>
      </div>

      <InsightCallout text={insight} />
    </motion.section>
  );
}

/* ============================================================================
 * 4. RADAR MUSICAL (5-Axis Pentagon)
 * ============================================================================ */
interface MusicalRadarChartProps {
  profile: AudioProfile;
  traits: string[];
  insight: string;
}

export function MusicalRadarChart({ profile, traits, insight }: MusicalRadarChartProps) {
  const axes: Array<{ label: string; value: number }> = [
    { label: 'Repetição', value: profile.repeticao },
    { label: 'Humor', value: profile.humor },
    { label: 'Energia', value: profile.energia },
    { label: 'Dançabilidade', value: profile.dancabilidade },
    { label: 'Descoberta', value: profile.descoberta },
  ];

  const cx = 170;
  const cy = 140;
  const maxR = 90;
  const levels = [0.25, 0.5, 0.75, 1];
  const hasValues = axes.some((a) => a.value > 0);

  const pointAt = (index: number, radius: number) => {
    const angle = ((index * 72 - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  };

  const polygonPoints = axes
    .map((a, idx) => {
      const p = pointAt(idx, (Math.max(12, a.value) / 100) * maxR);
      return `${p.x},${p.y}`;
    })
    .join(' ');

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
        RADAR MUSICAL
      </h3>

      <div className="flex justify-center">
        <svg viewBox="0 0 340 268" className="w-full h-auto">
          {levels.map((lvl) => {
            const pts = axes
              .map((_, idx) => {
                const p = pointAt(idx, maxR * lvl);
                return `${p.x},${p.y}`;
              })
              .join(' ');
            return (
              <polygon
                key={lvl}
                points={pts}
                fill={lvl === 0.5 ? 'rgba(124,108,246,0.06)' : 'none'}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
            );
          })}

          {axes.map((_, idx) => {
            const p = pointAt(idx, maxR);
            return (
              <line
                key={`spoke-${idx}`}
                x1={cx}
                y1={cy}
                x2={p.x}
                y2={p.y}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
            );
          })}

          {hasValues && (
            <>
              {(() => {
                const avgVal =
                  axes.reduce((sum, a) => sum + a.value, 0) / Math.max(1, axes.length);
                const radarStroke = getPurpleShadeByIntensity(avgVal / 100);
                return (
                  <>
                    <motion.polygon
                      initial={{ opacity: 0, scale: 0.25 }}
                      whileInView={{ opacity: 1, scale: 1 }}
                      viewport={STAT_VIEWPORT}
                      transition={{ duration: 0.72, delay: 0.08, ease: STAT_EASE }}
                      points={polygonPoints}
                      fill={radarStroke}
                      fillOpacity={0.25}
                      stroke={radarStroke}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      style={{ transformOrigin: `${cx}px ${cy}px` }}
                    />

                    {axes.map((a, idx) => {
                      const p = pointAt(idx, (Math.max(12, a.value) / 100) * maxR);
                      return (
                        <motion.circle
                          key={`dot-${idx}`}
                          cx={p.x}
                          cy={p.y}
                          r="3.8"
                          fill={getPurpleShadeByIntensity(a.value / 100)}
                          initial={{ opacity: 0, scale: 0 }}
                          whileInView={{ opacity: 1, scale: 1 }}
                          viewport={STAT_VIEWPORT}
                          transition={{
                            duration: 0.36,
                            delay: 0.24 + idx * 0.055,
                            ease: STAT_EASE,
                          }}
                          style={{ transformOrigin: `${p.x}px ${p.y}px` }}
                        />
                      );
                    })}
                  </>
                );
              })()}
            </>
          )}

          {axes.map((a, idx) => {
            const labelRadius = idx === 0 ? maxR + 16 : idx === 2 || idx === 3 ? maxR + 18 : maxR + 14;
            const p = pointAt(idx, labelRadius);
            const anchor = idx === 0 ? 'middle' : idx === 1 || idx === 2 ? 'start' : 'end';
            const adjustedX =
              idx === 1 ? Math.min(282, p.x) : idx === 4 ? Math.max(66, p.x) : idx === 3 ? Math.max(92, p.x) : p.x;
            const adjustedY = idx === 2 || idx === 3 ? p.y + 4 : p.y;
            return (
              <text
                key={a.label}
                x={adjustedX}
                y={adjustedY}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="fill-[#9A9BB2] text-[10.5px]"
              >
                {a.label}
              </text>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {traits.map((trait, idx) => (
          <motion.span
            key={trait}
            initial={{ opacity: 0, y: 8, scale: 0.94 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.36, delay: 0.12 + idx * 0.05, ease: STAT_EASE }}
            className="px-4 py-1.5 rounded-full bg-[#171722] border border-white/[0.05] text-xs text-[#C6C7D6]"
          >
            {trait}
          </motion.span>
        ))}
      </div>

      <InsightCallout text={insight} />
    </motion.section>
  );
}

/* ============================================================================
 * 5. MÚSICA POR DÉCADA (Horizontal Pill Bars)
 * ============================================================================ */
interface DecadeBarsChartProps {
  decades: DecadeBarItem[];
  insight: string;
}

export function DecadeBarsChart({ decades, insight }: DecadeBarsChartProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.08 });

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.48, ease: STAT_EASE }}
      className="space-y-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
          MÚSICA POR DÉCADA
        </h3>
        <AnimatePresence mode="wait">
          {selectedKey && (
            <motion.span
              key={selectedKey}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.18, ease: STAT_EASE }}
              className="decade-top-label font-mono text-xs tabular-nums"
            >
              {decades.find((d) => d.decadeKey === selectedKey)?.count ?? 0} registros
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="space-y-2.5">
        {decades.map((item, idx) => {
          const isSelected = selectedKey === item.decadeKey;
          const barColor = item.isTop
            ? 'var(--chart-decade-top)'
            : getPurpleShadeByIntensity(item.pct / 100);
          const targetWidth = item.pct > 0 ? `${Math.max(8, item.pct)}%` : '0%';
          return (
            <motion.button
              key={item.decadeKey}
              type="button"
              whileTap={{ scale: 0.985 }}
              onClick={() => setSelectedKey(isSelected ? null : item.decadeKey)}
              className="w-full grid grid-cols-12 items-center gap-3 text-left group"
            >
              <span
                className={`col-span-3 text-right text-[11px] font-mono tabular-nums transition-colors ${
                  item.isTop
                    ? 'decade-top-label font-semibold'
                    : isSelected
                      ? 'text-white font-medium'
                      : 'text-[#8E8FA6]'
                }`}
              >
                {item.label}
              </span>
              <div className="col-span-9 h-4 rounded-md bg-[#1A1B26] overflow-hidden">
                {item.pct > 0 && (
                  <motion.div
                    initial={{ width: '0%', opacity: 0.4 }}
                    animate={{
                      width: inView ? targetWidth : '0%',
                      opacity: inView ? 1 : 0.4,
                    }}
                    transition={{
                      duration: 0.62,
                      delay: 0.04 + idx * 0.05,
                      ease: STAT_EASE,
                    }}
                    className={`h-full rounded-md ${
                      isSelected ? 'brightness-110' : 'group-hover:brightness-110'
                    }`}
                    style={{ backgroundColor: barColor }}
                  />
                )}
              </div>
            </motion.button>
          );
        })}
      </div>

      <InsightCallout text={insight} />
    </motion.section>
  );
}

/* ============================================================================
 * 6. NUVEM DE ETIQUETAS (Typographic Genre Cloud)
 * ============================================================================ */
interface TagCloudChartProps {
  tags: TagCloudItem[];
  onSelectGenre: (genre: string) => void;
}

export function TagCloudChart({ tags, onSelectGenre }: TagCloudChartProps) {
  const tierClasses: Record<TagCloudItem['tier'], string> = {
    primary: 'text-[28px] sm:text-[32px] font-medium text-[#56CEB2] leading-[1.05]',
    secondary: 'text-[19px] sm:text-[21px] font-normal text-[#F2F3F8] leading-[1.15]',
    muted: 'text-[13px] font-normal text-[#8E8FA6] leading-[1.2]',
    subtle: 'text-[11px] font-normal text-[#5E6075] leading-[1.2]',
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
        NUVEM DE ETIQUETAS
      </h3>

      {tags.length === 0 ? (
        <div className="bg-[#12121B] border border-white/[0.05] rounded-2xl p-6 text-center">
          <p className="text-xs text-[#8E8FA6]">
            Os gêneros das suas faixas importadas formarão sua nuvem sonora aqui.
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-baseline justify-center gap-x-3.5 gap-y-2 py-3 px-2">
          {tags.map((item, idx) => (
            <motion.button
              key={item.genre}
              type="button"
              initial={{ opacity: 0, y: 10, scale: 0.92 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={STAT_VIEWPORT}
              transition={{ duration: 0.38, delay: Math.min(0.45, idx * 0.032), ease: STAT_EASE }}
              whileTap={{ scale: 0.92 }}
              onClick={() => onSelectGenre(item.genre)}
              className={`${tierClasses[item.tier]} hover:text-[#7C6CF6] transition-colors tracking-tight`}
              title={`${item.genre} (${item.count})`}
            >
              {item.genre}
            </motion.button>
          ))}
        </div>
      )}
    </motion.section>
  );
}

/* ============================================================================
 * 7. IMPRESSÃO MUSICAL (Circular 5-Axis Spider + 2x2 Level Cards)
 * ============================================================================ */
interface MusicalImpressionChartProps {
  axes: {
    consistencia: number;
    taxaDescoberta: number;
    variacao: number;
    foco: number;
    taxaRepeticao: number;
  };
  cards: {
    consistencia: ImpressionLevel;
    repeticao: ImpressionLevel;
    descoberta: ImpressionLevel;
    foco: ImpressionLevel;
  };
  leadText: string;
  insight: string;
}

export function MusicalImpressionChart({
  axes,
  cards,
  leadText,
  insight,
}: MusicalImpressionChartProps) {
  const axisList = [
    { label: 'Consistência', value: axes.consistencia },
    { label: 'Taxa de\ndescoberta', value: axes.taxaDescoberta },
    { label: 'Variação', value: axes.variacao },
    { label: 'Foco', value: axes.foco },
    { label: 'Taxa de\nrepetição', value: axes.taxaRepeticao },
  ];

  const cx = 170;
  const cy = 142;
  const maxR = 86;
  const hasData = axisList.some((a) => a.value > 0);

  const pointAt = (index: number, radius: number) => {
    const angle = ((index * 72 - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  };

  const polyPoints = axisList
    .map((a, idx) => {
      const p = pointAt(idx, (Math.max(10, a.value) / 100) * maxR);
      return `${p.x},${p.y}`;
    })
    .join(' ');

  const cardRows = [
    { title: 'Consistência', data: cards.consistencia },
    { title: 'Taxa de repetição', data: cards.repeticao },
    { title: 'Descoberta', data: cards.descoberta },
    { title: 'Foco', data: cards.foco },
  ];

  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.08 });

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
        IMPRESSÃO MUSICAL
      </h3>

      <div className="flex justify-center">
        <svg viewBox="0 0 340 272" className="w-full h-auto">
          {/* Concentric circular webs matching image_42c53e8b.png */}
          {[0.48, 1].map((lvl) => (
            <circle
              key={lvl}
              cx={cx}
              cy={cy}
              r={maxR * lvl}
              fill="none"
              stroke="var(--chart-grid)"
              strokeWidth="1"
            />
          ))}

          {axisList.map((_, idx) => {
            const p = pointAt(idx, maxR);
            return (
              <line
                key={`imp-spoke-${idx}`}
                x1={cx}
                y1={cy}
                x2={p.x}
                y2={p.y}
                stroke="var(--chart-grid)"
                strokeWidth="1"
              />
            );
          })}

          {hasData && (
            <>
              {(() => {
                const avgImp =
                  axisList.reduce((sum, a) => sum + a.value, 0) / Math.max(1, axisList.length);
                const impPurple = getPurpleShadeByIntensity(avgImp / 100);
                return (
                  <>
                    <motion.polygon
                      initial={{ opacity: 0, scale: 0.25 }}
                      animate={{ opacity: inView ? 1 : 0, scale: inView ? 1 : 0.25 }}
                      transition={{ duration: 0.72, delay: 0.08, ease: STAT_EASE }}
                      points={polyPoints}
                      fill={impPurple}
                      fillOpacity={0.3}
                      stroke={impPurple}
                      strokeWidth="2"
                      strokeLinejoin="round"
                      style={{ transformOrigin: `${cx}px ${cy}px` }}
                    />
                    {axisList.map((a, idx) => {
                      const p = pointAt(idx, (Math.max(10, a.value) / 100) * maxR);
                      return (
                        <motion.circle
                          key={`imp-dot-${idx}`}
                          cx={p.x}
                          cy={p.y}
                          r="4.8"
                          fill={getPurpleShadeByIntensity(a.value / 100)}
                          initial={{ opacity: 0, scale: 0 }}
                          animate={{ opacity: inView ? 1 : 0, scale: inView ? 1 : 0 }}
                          transition={{
                            duration: 0.36,
                            delay: 0.22 + idx * 0.055,
                            ease: STAT_EASE,
                          }}
                          style={{ transformOrigin: `${p.x}px ${p.y}px` }}
                        />
                      );
                    })}
                  </>
                );
              })()}
            </>
          )}

          {axisList.map((a, idx) => {
            const labelRadius = idx === 0 ? maxR + 18 : idx === 2 || idx === 3 ? maxR + 18 : maxR + 14;
            const p = pointAt(idx, labelRadius);
            const anchor = idx === 0 ? 'middle' : idx === 1 || idx === 2 ? 'start' : 'end';
            const adjustedX =
              idx === 1 ? Math.min(272, p.x) : idx === 4 ? Math.max(68, p.x) : p.x;
            const lines = a.label.split('\n');
            return (
              <text
                key={a.label}
                x={adjustedX}
                y={p.y}
                textAnchor={anchor}
                className="fill-[#7E7F96] text-[10.5px]"
              >
                {lines.map((ln, lnIdx) => (
                  <tspan key={ln} x={adjustedX} dy={lnIdx === 0 ? 0 : 12}>
                    {ln}
                  </tspan>
                ))}
              </text>
            );
          })}
        </svg>
      </div>

      {/* 2x2 Metric Level Cards */}
      <div className="grid grid-cols-2 gap-3">
        {cardRows.map((card, idx) => {
          const isPurpleCard = card.data.color === '#7C6CF6';
          const barColor = isPurpleCard
            ? getPurpleShadeByIntensity(card.data.score / 100)
            : card.data.color;
          const barWidth = `${Math.max(8, card.data.score)}%`;
          return (
            <motion.div
              key={card.title}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: inView ? 1 : 0, y: inView ? 0 : 12 }}
              transition={{ duration: 0.42, delay: 0.08 + idx * 0.06, ease: STAT_EASE }}
              className="bg-[#13131C] border border-white/[0.05] rounded-2xl p-3.5 space-y-2.5"
            >
              <p className="text-xs text-[#9A9BB2]">{card.title}</p>
              <div className="h-2.5 w-full rounded-full bg-[#1E1F2E] overflow-hidden">
                <motion.div
                  initial={{ width: '0%' }}
                  animate={{ width: inView ? barWidth : '0%' }}
                  transition={{ duration: 0.68, delay: 0.14 + idx * 0.07, ease: STAT_EASE }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: barColor }}
                />
              </div>
              <p className="text-xs font-medium" style={{ color: barColor }}>
                {card.data.score === 0 ? 'Sem dados' : card.data.label}
              </p>
            </motion.div>
          );
        })}
      </div>

      <InsightCallout text={insight || leadText} />
    </motion.section>
  );
}

/* ============================================================================
 * 8. DISTRIBUIÇÃO DE ESCUTA (Interactive Precision Ring) & COMPATIBILITY GAUGE
 * ============================================================================ */
interface AlbumDonutChartProps {
  total: number;
  segments: Array<{ label: string; pct: number; color: string }>;
  title?: string;
  subtitle?: string;
}

const DIAL_TICK_ANGLES = Array.from({ length: 24 }, (_, i) => i * 15);

export function AlbumDonutChart({
  total,
  segments,
  title = 'DISTRIBUIÇÃO DE ESCUTA',
  subtitle,
}: AlbumDonutChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.08 });
  const chartId = useId().replace(/:/g, '');

  const cx = 130;
  const cy = 130;
  const radius = 92;
  const circumference = 2 * Math.PI * radius;

  const resolvedSegments = segments.map((seg) => ({
    ...seg,
    resolvedColor:
      seg.color === '#7C6CF6' ? getPurpleShadeByIntensity(seg.pct / 100) : seg.color,
  }));

  const sumPct = resolvedSegments.reduce((s, item) => s + Math.max(1, item.pct), 0) || 100;
  const gapPx = resolvedSegments.length > 1 ? 16 : 0;
  const usableCirc = Math.max(40, circumference - gapPx * resolvedSegments.length);

  // Pre-compute non-overlapping arc lengths & offsets around the full 360° ring
  let runningOffset = 0;
  const arcs = resolvedSegments.map((seg, idx) => {
    const rawLen = (Math.max(1, seg.pct) / sumPct) * usableCirc;
    const dashLength =
      resolvedSegments.length === 1
        ? circumference * 0.995
        : Math.max(14, rawLen);
    const offset = runningOffset;
    runningOffset += dashLength + gapPx;
    const estPlays = total > 0 ? Math.max(1, Math.round((seg.pct / 100) * total)) : 0;
    return {
      ...seg,
      idx,
      dashLength,
      offset,
      estPlays,
    };
  });

  const activeArc =
    selectedIdx !== null && selectedIdx < arcs.length ? arcs[selectedIdx] : null;
  const topArc = arcs[0] ?? null;

  return (
    <motion.section
      ref={sectionRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="space-y-4"
    >
      {/* Header with meaningful title + interactive status pill */}
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-medium tracking-wider uppercase text-[#9A9BB2]">
            {title}
          </h3>
          {subtitle && (
            <p className="text-[11px] text-[#6F7085] mt-0.5 truncate">{subtitle}</p>
          )}
        </div>

        {activeArc ? (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            whileTap={{ scale: 0.92 }}
            onClick={() => setSelectedIdx(null)}
            className="px-2.5 py-1 rounded-full bg-[#171722] border border-white/[0.07] text-[10.5px] font-medium text-[#A497FF] hover:text-white shrink-0"
          >
            Ver total
          </motion.button>
        ) : (
          arcs.length > 0 && (
            <span className="text-[10.5px] text-[#6F7085] shrink-0">
              Toque nas fatias
            </span>
          )
        )}
      </div>

      {/* Clean Borderless Visualization matching other Stats charts */}
      <div className="space-y-5">
        <div className="flex justify-center">
          <div className="relative w-full max-w-[308px] aspect-square flex items-center justify-center">
            {/* Soft contextual center aura that shifts color on slice selection */}
            <motion.div
              aria-hidden="true"
              animate={{
                opacity: total > 0 ? (activeArc ? 0.16 : 0.09) : 0,
                backgroundColor: activeArc?.resolvedColor ?? topArc?.resolvedColor ?? '#7C6CF6',
              }}
              transition={{ duration: 0.35 }}
              className="pointer-events-none absolute w-36 h-36 rounded-full blur-2xl"
            />

            <svg
              viewBox="12 12 236 236"
              className="w-full h-full -rotate-90 overflow-visible select-none"
              role="img"
              aria-label={title}
            >
              <defs>
                {arcs.map((arc) => (
                  <linearGradient
                    key={`grad-${arc.idx}`}
                    id={`donut-seg-${chartId}-${arc.idx}`}
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor={arc.resolvedColor} stopOpacity="1" />
                    <stop offset="100%" stopColor={arc.resolvedColor} stopOpacity="0.72" />
                  </linearGradient>
                ))}
              </defs>

              {/* Outer delicate architectural guide hairline */}
              <circle
                cx={cx}
                cy={cy}
                r={108}
                fill="none"
                stroke="var(--chart-grid)"
                strokeWidth="0.9"
                strokeDasharray="2 5"
              />

              {/* Inner precision radial dial ticks */}
              {DIAL_TICK_ANGLES.map((deg) => {
                const rad = (deg * Math.PI) / 180;
                const isMajor = deg % 90 === 0;
                const r1 = isMajor ? 68 : 70;
                const r2 = 74;
                return (
                  <line
                    key={deg}
                    x1={cx + r1 * Math.cos(rad)}
                    y1={cy + r1 * Math.sin(rad)}
                    x2={cx + r2 * Math.cos(rad)}
                    y2={cy + r2 * Math.sin(rad)}
                    stroke="var(--chart-grid)"
                    strokeWidth={isMajor ? '1.6' : '1'}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* Base ring well */}
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke="var(--chart-track)"
                strokeWidth="22"
              />

              {/* Interactive proportional arcs */}
              {total > 0 &&
                arcs.map((arc) => {
                  const isSelected = selectedIdx === arc.idx;
                  const isDimmed = selectedIdx !== null && !isSelected;
                  return (
                    <motion.circle
                      key={`${arc.label}-${arc.idx}`}
                      cx={cx}
                      cy={cy}
                      r={radius}
                      fill="none"
                      stroke={`url(#donut-seg-${chartId}-${arc.idx})`}
                      strokeLinecap="round"
                      strokeDashoffset={-arc.offset}
                      initial={{
                        strokeDasharray: `0 ${circumference}`,
                        opacity: 0,
                        strokeWidth: 22,
                      }}
                      animate={{
                        strokeDasharray: inView
                          ? `${arc.dashLength} ${circumference}`
                          : `0 ${circumference}`,
                        opacity: inView ? (isDimmed ? 0.28 : 1) : 0,
                        strokeWidth: isSelected ? 28 : 22,
                      }}
                      transition={{
                        strokeDasharray: {
                          duration: 0.85,
                          delay: 0.06 + arc.idx * 0.09,
                          ease: STAT_EASE,
                        },
                        opacity: { duration: 0.25 },
                        strokeWidth: { type: 'spring', stiffness: 360, damping: 24 },
                      }}
                      className="cursor-pointer"
                      onClick={() =>
                        setSelectedIdx((prev) => (prev === arc.idx ? null : arc.idx))
                      }
                    />
                  );
                })}
            </svg>

            {/* Dynamic Center Hub Readout (Total Plays OR Selected Slice Breakdown) */}
            <button
              type="button"
              onClick={() => activeArc && setSelectedIdx(null)}
              className="absolute inset-0 m-auto w-[124px] h-[124px] rounded-full flex flex-col items-center justify-center text-center px-2 focus:outline-none"
              aria-label={activeArc ? 'Voltar ao total de reproduções' : `Total: ${total}`}
            >
              <AnimatePresence mode="wait">
                {activeArc ? (
                  <motion.div
                    key={`sel-${activeArc.idx}`}
                    initial={{ opacity: 0, scale: 0.9, y: 4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: -4 }}
                    transition={{ duration: 0.18, ease: STAT_EASE }}
                    className="flex flex-col items-center"
                  >
                    <span
                      className="font-mono text-4xl font-semibold leading-none tabular-nums"
                      style={{ color: activeArc.resolvedColor }}
                    >
                      {activeArc.pct}%
                    </span>
                    <span className="text-[11px] font-semibold text-white line-clamp-2 leading-tight mt-1.5 max-w-[106px]">
                      {activeArc.label}
                    </span>
                    <span className="font-mono text-[10px] text-[#7E7F96] mt-0.5 tabular-nums">
                      ~{activeArc.estPlays} {activeArc.estPlays === 1 ? 'play' : 'plays'}
                    </span>
                  </motion.div>
                ) : (
                  <motion.div
                    key="total"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.2, ease: STAT_EASE }}
                    className="flex flex-col items-center"
                  >
                    <span className="font-mono text-[46px] leading-none font-semibold text-white tabular-nums">
                      <AnimatedNumber value={total} duration={0.8} />
                    </span>
                    <span className="text-[10px] font-medium uppercase tracking-widest text-[#7E7F96] mt-1.5">
                      {total === 1 ? 'reprodução' : 'reproduções'}
                    </span>
                    {topArc && total > 0 && (
                      <span
                        className="mt-1.5 px-2 py-0.5 rounded-full bg-white/[0.06] font-mono text-[10px] font-medium tabular-nums"
                        style={{ color: topArc.resolvedColor }}
                      >
                        Líder · {topArc.pct}%
                      </span>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </button>
          </div>
        </div>

        {/* Interactive Breakdown Rows with Proportional Progress Bars */}
        {arcs.length > 0 && (
          <div className="pt-3.5 border-t border-white/[0.06] space-y-2">
            {arcs.map((arc) => {
              const isSelected = selectedIdx === arc.idx;
              const isDimmed = selectedIdx !== null && !isSelected;
              return (
                <motion.button
                  key={`row-${arc.label}-${arc.idx}`}
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  onClick={() =>
                    setSelectedIdx((prev) => (prev === arc.idx ? null : arc.idx))
                  }
                  animate={{ opacity: isDimmed ? 0.45 : 1 }}
                  transition={{ duration: 0.2 }}
                  className={`w-full rounded-xl px-2.5 py-2 text-left transition-colors space-y-1.5 ${
                    isSelected
                      ? 'bg-white/[0.07] border border-white/[0.09]'
                      : 'hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: arc.resolvedColor }}
                      />
                      <span
                        className={`truncate font-medium ${
                          isSelected ? 'text-white' : 'text-[#C8C9DA]'
                        }`}
                      >
                        {arc.label}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5 shrink-0 font-mono tabular-nums">
                      <span className="text-[10.5px] text-[#6F7085]">
                        {arc.estPlays}x
                      </span>
                      <span
                        className="text-xs font-semibold min-w-[34px] text-right"
                        style={{ color: arc.resolvedColor }}
                      >
                        {arc.pct}%
                      </span>
                    </div>
                  </div>

                  {/* Mini proportional bar */}
                  <div className="h-1.5 w-full rounded-full bg-[#1B1C29] overflow-hidden">
                    <motion.div
                      initial={{ width: '0%' }}
                      animate={{ width: inView ? `${Math.max(5, arc.pct)}%` : '0%' }}
                      transition={{
                        duration: 0.65,
                        delay: 0.1 + arc.idx * 0.06,
                        ease: STAT_EASE,
                      }}
                      className="h-full rounded-full"
                      style={{ backgroundColor: arc.resolvedColor }}
                    />
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
    </motion.section>
  );
}

interface CompatibilityGaugeProps {
  scorePct: number;
  peerName: string;
  verdict: string;
}

export function CompatibilityGauge({ scorePct, peerName, verdict }: CompatibilityGaugeProps) {
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const ringColor = scorePct >= 70 ? '#5EE0B5' : scorePct >= 50 ? '#7C6CF6' : '#E87564';
  const strokeDashoffset = circumference * (1 - scorePct / 100);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={STAT_VIEWPORT}
      transition={{ duration: 0.5, ease: STAT_EASE }}
      className="bg-[#13131C] border border-white/[0.05] rounded-3xl px-6 py-8 flex flex-col items-center text-center"
    >
      <div className="relative w-full max-w-[280px] aspect-square flex items-center justify-center">
        <svg viewBox="8 8 144 144" className="w-full h-full -rotate-90">
          <circle cx="80" cy="80" r={radius} fill="none" stroke="var(--chart-track)" strokeWidth="11" />
          <motion.circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="11"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            whileInView={{ strokeDashoffset }}
            viewport={STAT_VIEWPORT}
            transition={{ duration: 0.95, delay: 0.08, ease: STAT_EASE }}
          />
        </svg>
        <span
          className="absolute font-mono text-5xl font-semibold tabular-nums"
          style={{ color: ringColor }}
        >
          <AnimatedNumber value={scorePct} duration={0.9} />%
        </span>
      </div>

      <p className="text-sm text-[#9A9BB2] mt-5 max-w-[230px] leading-relaxed">
        Sua compatibilidade com {peerName} é{' '}
        <span className="font-semibold" style={{ color: ringColor }}>
          {verdict}
        </span>
      </p>
    </motion.div>
  );
}
