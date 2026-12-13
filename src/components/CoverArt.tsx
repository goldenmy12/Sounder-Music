import { memo, useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

interface CoverArtProps {
  src: string;
  alt: string;
  accentColor?: string;
  sizeClass?: string;
  roundedClass?: string;
  isPlaying?: boolean;
  showEqualizer?: boolean;
  eager?: boolean;
}

export const CoverArt = memo(
  function CoverArt({
    src,
    alt,
    accentColor = '#FF5A36',
    sizeClass = 'w-12 h-12',
    roundedClass = 'rounded-lg',
    isPlaying = false,
    showEqualizer = false,
    eager = false,
  }: CoverArtProps) {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      setFailed(false);
    }, [src]);

    return (
      <div
        className={`relative overflow-hidden shrink-0 bg-[#171A23] border transition-all ${sizeClass} ${roundedClass} ${
          isPlaying
            ? 'border-[#7C6CF6]/80 ring-2 ring-[#7C6CF6]/45'
            : 'border-white/[0.06]'
        }`}
      >
        {!failed && src ? (
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover transition-transform duration-500 ${
              isPlaying ? 'scale-[1.04]' : ''
            }`}
          />
        ) : (
          <div
            className="w-full h-full flex items-center justify-center"
            style={{
              background: `radial-gradient(circle at 30% 25%, ${accentColor}44, #141720 75%)`,
            }}
          >
            <Disc3 className="w-1/2 h-1/2 text-white/50" />
          </div>
        )}

        {showEqualizer && isPlaying && (
          <div
            aria-hidden="true"
            className="theme-keep-dark pointer-events-none absolute inset-0 bg-black/40 flex items-center justify-center"
          >
            <span className="inline-flex items-end gap-[2.5px] h-3.5 px-1.5 py-0.5 rounded-full bg-black/55 border border-white/15">
              <span
                className="artist-eq-bar w-[2.5px] rounded-full bg-[#5EE0B5]"
                style={{ animationDelay: '0ms' }}
              />
              <span
                className="artist-eq-bar w-[2.5px] rounded-full bg-[#7C6CF6]"
                style={{ animationDelay: '160ms' }}
              />
              <span
                className="artist-eq-bar w-[2.5px] rounded-full bg-[#B7A9FF]"
                style={{ animationDelay: '320ms' }}
              />
            </span>
          </div>
        )}
      </div>
    );
  },
  (prev, next) =>
    prev.src === next.src &&
    prev.alt === next.alt &&
    prev.accentColor === next.accentColor &&
    prev.sizeClass === next.sizeClass &&
    prev.roundedClass === next.roundedClass &&
    prev.isPlaying === next.isPlaying &&
    prev.showEqualizer === next.showEqualizer &&
    prev.eager === next.eager
);
