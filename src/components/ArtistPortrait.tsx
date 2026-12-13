import { memo, useEffect, useState } from 'react';
import { User } from 'lucide-react';
import {
  getCachedArtistProfile,
  getCachedArtistProfileSync,
  resolveArtistProfileOfflineFirst,
} from '../audio/artistMetadataStore';

// Fast in-memory portrait cache so scrolling lists never flicker or refetch
const portraitMemoryCache = new Map<string, string | null>();

interface ArtistPortraitProps {
  artistName: string;
  sizeClass?: string;
  roundedClass?: string;
  className?: string;
  isPlaying?: boolean;
}

/**
 * Displays ONLY a real photograph of the artist/group resolved offline-first
 * from IndexedDB / Deezer / Wikipedia (never falls back to an album cover).
 */
export const ArtistPortrait = memo(function ArtistPortrait({
  artistName,
  sizeClass = 'w-full aspect-square',
  roundedClass = 'rounded-full',
  className = '',
  isPlaying = false,
}: ArtistPortraitProps) {
  const cacheKey = artistName.trim().toLowerCase();
  const [photoUrl, setPhotoUrl] = useState<string | null>(() => {
    if (portraitMemoryCache.has(cacheKey)) return portraitMemoryCache.get(cacheKey) ?? null;
    const syncProfile = getCachedArtistProfileSync(artistName);
    if (syncProfile?.photoDataUrl) {
      portraitMemoryCache.set(cacheKey, syncProfile.photoDataUrl);
      return syncProfile.photoDataUrl;
    }
    return null;
  });
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    setImgError(false);

    if (portraitMemoryCache.has(cacheKey)) {
      setPhotoUrl(portraitMemoryCache.get(cacheKey) ?? null);
      return;
    }

    const syncProfile = getCachedArtistProfileSync(artistName);
    if (syncProfile?.photoDataUrl) {
      portraitMemoryCache.set(cacheKey, syncProfile.photoDataUrl);
      setPhotoUrl(syncProfile.photoDataUrl);
      return;
    }

    void (async () => {
      const cached = await getCachedArtistProfile(artistName);
      if (active && cached?.photoDataUrl) {
        portraitMemoryCache.set(cacheKey, cached.photoDataUrl);
        setPhotoUrl(cached.photoDataUrl);
        return;
      }

      const resolved = await resolveArtistProfileOfflineFirst(artistName, [], false);
      if (active) {
        const url = resolved?.photoDataUrl ?? null;
        portraitMemoryCache.set(cacheKey, url);
        setPhotoUrl(url);
      }
    })();

    const onProfileUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ artistName?: string; photoDataUrl?: string | null }>).detail;
      if (!detail?.artistName) return;
      if (detail.artistName.trim().toLowerCase() !== cacheKey) return;
      const nextUrl = detail.photoDataUrl ?? null;
      portraitMemoryCache.set(cacheKey, nextUrl);
      if (active) {
        setImgError(false);
        setPhotoUrl(nextUrl);
      }
    };
    window.addEventListener('sounder-artist-profile-updated', onProfileUpdated);

    return () => {
      active = false;
      window.removeEventListener('sounder-artist-profile-updated', onProfileUpdated);
    };
  }, [artistName, cacheKey]);

  const showImg = Boolean(photoUrl && !imgError);

  return (
    <div className={`relative shrink-0 ${sizeClass} ${isPlaying ? 'p-[3px]' : ''}`}>
      {isPlaying && (
        <div
          className={`artist-playing-ring pointer-events-none absolute inset-0 ${roundedClass} border-2 border-[#7C6CF6]`}
          aria-hidden="true"
        />
      )}
      <div
        className={`relative overflow-hidden bg-[#151521] border w-full h-full flex items-center justify-center ${roundedClass} ${
          isPlaying ? 'border-transparent' : 'border-white/[0.06]'
        } ${className}`}
      >
        {showImg ? (
          <img
            src={photoUrl!}
            alt={artistName}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover object-top transition-transform duration-500 ${
              isPlaying ? 'scale-[1.04]' : ''
            }`}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#23203D] via-[#171726] to-[#0F0F17]">
            <User className="w-1/3 h-1/3 text-[#7C6CF6]/70" />
          </div>
        )}

        {isPlaying && (
          <div
            aria-hidden="true"
            className="theme-keep-dark pointer-events-none absolute inset-x-0 bottom-0 py-1.5 bg-gradient-to-t from-black/75 to-transparent flex items-center justify-center"
          >
            <span className="inline-flex items-end gap-[2px] h-3 px-1.5 py-0.5 rounded-full bg-black/55 border border-white/15">
              <span className="artist-eq-bar w-[2px] rounded-full bg-[#5EE0B5]" style={{ animationDelay: '0ms' }} />
              <span className="artist-eq-bar w-[2px] rounded-full bg-[#7C6CF6]" style={{ animationDelay: '160ms' }} />
              <span className="artist-eq-bar w-[2px] rounded-full bg-[#B7A9FF]" style={{ animationDelay: '320ms' }} />
            </span>
          </div>
        )}
      </div>
    </div>
  );
});
