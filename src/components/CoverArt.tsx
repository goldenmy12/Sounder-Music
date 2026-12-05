import { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface CoverArtProps {
  src: string;
  alt: string;
  accentColor?: string;
  sizeClass?: string;
  roundedClass?: string;
  isPlaying?: boolean;
  showEqualizer?: boolean;
}

export function CoverArt({
  src,
  alt,
  accentColor = '#FF5A36',
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-lg',
}: CoverArtProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative overflow-hidden shrink-0 bg-[#171A23] border border-white/[0.06] ${sizeClass} ${roundedClass}`}
    >
      {!failed && src ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover transition-transform duration-300 ease-out"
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
}
