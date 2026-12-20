import { useId } from 'react';
import { analyzeTrackAudioQuality } from '../audio/audioQuality';
import type { Track } from '../types/music';

/**
 * Exact 3-wave overlapping Lossless logo matching Apple_Lossless_logo.svg.webp.
 * Uses React useId() for unique SVG mask IDs so virtualized track lists never collide.
 */
export function LosslessWaveIcon({ className = 'w-[18px] h-[11px]' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const maskW1 = `sounder-lossless-w1-${uid}`;
  const maskW2 = `sounder-lossless-w2-${uid}`;

  return (
    <svg viewBox="0 0 40 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <mask id={maskW1}>
          <rect width="40" height="24" fill="white" />
          <path
            d="M2.2 13.4C4.2 1.2 10.6 1.2 13.6 12C15.8 19.8 19.6 21.8 21.8 19.4"
            stroke="black"
            strokeWidth="5.8"
            strokeLinecap="round"
          />
        </mask>
        <mask id={maskW2}>
          <rect width="40" height="24" fill="white" />
          <path
            d="M10.0 13.4C12.0 1.2 18.4 1.2 21.4 12C23.6 19.8 27.4 21.8 29.6 19.4"
            stroke="black"
            strokeWidth="5.8"
            strokeLinecap="round"
          />
        </mask>
      </defs>
      {/* Wave 3 (rightmost): carved cleanly behind Wave 2 */}
      <path
        d="M17.8 13.4C19.8 1.2 26.2 1.2 29.2 12C32.2 22.8 36.8 22.6 38.4 10.4"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        mask={`url(#${maskW2})`}
      />
      {/* Wave 2 (middle): carved cleanly behind Wave 1 */}
      <path
        d="M10.0 13.4C12.0 1.2 18.4 1.2 21.4 12C24.4 22.8 29.0 22.6 30.8 10.4"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        mask={`url(#${maskW1})`}
      />
      {/* Wave 1 (leftmost foreground) */}
      <path
        d="M2.2 13.4C4.2 1.2 10.6 1.2 13.6 12C15.8 19.8 19.4 21.6 21.5 19.4"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Compact borderless Hi-Res / Lossless badge shown inline on track rows across lists.
 * Returns null for lossy formats (MP3/AAC/OGG/etc.).
 */
export function TrackQualityPill({
  track,
  className = '',
}: {
  track: Track;
  className?: string;
}) {
  const quality = analyzeTrackAudioQuality(track);
  // In lists only the exception earns a badge: with a mostly lossless library, "Lossless" on every
  // row stops saying anything. The player and the track details still show the full quality.
  if (!quality.isHiRes) return null;

  return (
    <span
      className={`track-quality-pill inline-flex items-center gap-1 px-1.5 py-[2.5px] rounded-full text-[10px] font-semibold tracking-tight shrink-0 leading-none ${className}`}
      title={quality.technicalSummary}
    >
      <LosslessWaveIcon className="w-[12.5px] h-[7.5px] shrink-0" />
      <span>{quality.isHiRes ? 'Hi-Res' : 'Lossless'}</span>
    </span>
  );
}
