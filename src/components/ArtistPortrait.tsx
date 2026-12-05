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

    return () => {
      active = false;
    };
  }, [artistName, cacheKey]);

  const showImg = Boolean(photoUrl && !imgError);

  return (
    <div
      className={`relative overflow-hidden bg-[#151521] border border-white/[0.06] shrink-0 flex items-center justify-center ${sizeClass} ${roundedClass} ${className}`}
    >
      {showImg ? (
        <img
          src={photoUrl!}
          alt={artistName}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#23203D] via-[#171726] to-[#0F0F17]">
          <User className="w-1/3 h-1/3 text-[#7C6CF6]/70" />
        </div>
      )}
    </div>
  );
});
