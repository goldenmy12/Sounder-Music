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
    eager = false,
  }: CoverArtProps) {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      setFailed(false);
    }, [src]);

    return (
      <div
        className={`relative overflow-hidden shrink-0 bg-[#171A23] border border-white/[0.06] ${sizeClass} ${roundedClass}`}
      >
        {!failed && src ? (
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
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
      </div>
    );
  },
  (prev, next) =>
    prev.src === next.src &&
    prev.alt === next.alt &&
    prev.accentColor === next.accentColor &&
    prev.sizeClass === next.sizeClass &&
    prev.roundedClass === next.roundedClass &&
    prev.eager === next.eager
);
