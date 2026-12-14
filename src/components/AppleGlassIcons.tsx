/**
 * Crisp, rounded, Apple Music / iOS 26 Liquid Glass inspired glyphs
 * used across the floating dock, mini-player, headers, hero buttons, and Now Playing.
 */

export function GlyphHome({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M10.8 3.3C11.5 2.75 12.5 2.75 13.2 3.3L19.8 8.55C20.42 9.04 20.8 9.79 20.8 10.58V18.6C20.8 19.93 19.73 21 18.4 21H15.2C14.65 21 14.2 20.55 14.2 20V16.1C14.2 14.94 13.26 14 12.1 14H11.9C10.74 14 9.8 14.94 9.8 16.1V20C9.8 20.55 9.35 21 8.8 21H5.6C4.27 21 3.2 19.93 3.2 18.6V10.58C3.2 9.79 3.58 9.04 4.2 8.55L10.8 3.3Z"
        fill="currentColor"
        opacity={active ? 1 : 0.72}
      />
    </svg>
  );
}

export function GlyphLibrary({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="7"
        y="3.2"
        width="10"
        height="1.8"
        rx="0.9"
        fill="currentColor"
        opacity={active ? 0.92 : 0.6}
      />
      <rect
        x="5"
        y="6.1"
        width="14"
        height="1.9"
        rx="0.95"
        fill="currentColor"
        opacity={active ? 0.96 : 0.68}
      />
      <rect
        x="3.5"
        y="9.2"
        width="17"
        height="11.6"
        rx="2.6"
        fill="currentColor"
        opacity={active ? 1 : 0.74}
      />
    </svg>
  );
}

export function GlyphStats({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="3"
        y="4.2"
        width="18"
        height="15.8"
        rx="3.2"
        fill="currentColor"
        opacity={active ? 1 : 0.74}
      />
      <rect x="6.6" y="13.2" width="2.3" height="3.8" rx="1.15" fill="var(--nav-cutout, #141418)" />
      <rect x="10.85" y="8.4" width="2.3" height="8.6" rx="1.15" fill="var(--nav-cutout, #141418)" />
      <rect x="15.1" y="10.8" width="2.3" height="6.2" rx="1.15" fill="var(--nav-cutout, #141418)" />
    </svg>
  );
}

export function GlyphSearch({ active }: { active: boolean }) {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle
        cx="10.8"
        cy="10.8"
        r="6.4"
        stroke="currentColor"
        strokeWidth={active ? '2.6' : '2.3'}
        opacity={active ? 1 : 0.76}
      />
      <path
        d="M15.6 15.6L20.2 20.2"
        stroke="currentColor"
        strokeWidth={active ? '2.6' : '2.3'}
        strokeLinecap="round"
        opacity={active ? 1 : 0.76}
      />
    </svg>
  );
}

export function GlyphChevronLeft({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M14.8 5.5L8.3 12L14.8 18.5"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GlyphSortLines({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="6.2" width="16" height="2.1" rx="1.05" fill="currentColor" />
      <rect x="4" y="11" width="11.5" height="2.1" rx="1.05" fill="currentColor" />
      <rect x="4" y="15.8" width="7" height="2.1" rx="1.05" fill="currentColor" />
    </svg>
  );
}

export function GlyphMoreDots({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="6.2" cy="12" r="1.75" fill="currentColor" />
      <circle cx="12" cy="12" r="1.75" fill="currentColor" />
      <circle cx="17.8" cy="12" r="1.75" fill="currentColor" />
    </svg>
  );
}

export function GlyphMoreVert({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="6.2" r="1.65" fill="currentColor" />
      <circle cx="12" cy="12" r="1.65" fill="currentColor" />
      <circle cx="12" cy="17.8" r="1.65" fill="currentColor" />
    </svg>
  );
}

export function GlyphPlay({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7.2 4.65C5.9 3.87 4.25 4.81 4.25 6.33V17.67C4.25 19.19 5.9 20.13 7.2 19.35L17.1 13.68C18.38 12.95 18.38 11.05 17.1 10.32L7.2 4.65Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function GlyphPause({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="5.4" y="4.5" width="4.7" height="15" rx="1.8" fill="currentColor" />
      <rect x="13.9" y="4.5" width="4.7" height="15" rx="1.8" fill="currentColor" />
    </svg>
  );
}

export function GlyphRewind({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12.6 5.95C13.68 5.29 15.05 6.07 15.05 7.33V16.67C15.05 17.93 13.68 18.71 12.6 18.05L4.65 13.38C3.61 12.77 3.61 11.23 4.65 10.62L12.6 5.95Z"
        fill="currentColor"
      />
      <path
        d="M23.55 5.95C24.63 5.29 26 6.07 26 7.33V16.67C26 17.93 24.63 18.71 23.55 18.05L15.6 13.38C14.56 12.77 14.56 11.23 15.6 10.62L23.55 5.95Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function GlyphFastForward({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4.45 5.95C3.37 5.29 2 6.07 2 7.33V16.67C2 17.93 3.37 18.71 4.45 18.05L12.4 13.38C13.44 12.77 13.44 11.23 12.4 10.62L4.45 5.95Z"
        fill="currentColor"
      />
      <path
        d="M15.4 5.95C14.32 5.29 12.95 6.07 12.95 7.33V16.67C12.95 17.93 14.32 18.71 15.4 18.05L23.35 13.38C24.39 12.77 24.39 11.23 23.35 10.62L15.4 5.95Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function GlyphShuffle({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M16 4.5H20V8.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 17.5H7.2C8.4 17.5 9.5 16.9 10.2 15.9L14.1 10.1C14.8 9.1 15.9 8.5 17.1 8.5H20"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M16 19.5H20V15.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 6.5H7.2C8.4 6.5 9.5 7.1 10.2 8.1L11.2 9.6M13.5 13.1L14.1 13.9C14.8 14.9 15.9 15.5 17.1 15.5H20"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function GlyphLyricsBubble({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M5.5 4.2H18.5C19.88 4.2 21 5.32 21 6.7V15.3C21 16.68 19.88 17.8 18.5 17.8H10.2L6.3 20.6C5.65 21.06 4.75 20.6 4.75 19.8V17.8C3.75 17.6 3 16.56 3 15.3V6.7C3 5.32 4.12 4.2 5.5 4.2Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <circle cx="9.6" cy="10.4" r="1.15" fill="currentColor" />
      <circle cx="14.4" cy="10.4" r="1.15" fill="currentColor" />
      <path d="M9.6 11.1L8.9 13.2M14.4 11.1L13.7 13.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function GlyphAudioOutput({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="3.5"
        y="4.8"
        width="17"
        height="12.2"
        rx="2.3"
        stroke="currentColor"
        strokeWidth="1.85"
      />
      <path d="M12 14.5L16.2 19.5H7.8L12 14.5Z" fill="currentColor" />
      <path
        d="M8.5 10.8C9.6 9.3 11.1 9.3 12 10.8C12.9 12.3 14.4 12.3 15.5 10.8"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function GlyphQueueLines({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="5.2" cy="7" r="1.35" fill="currentColor" />
      <circle cx="5.2" cy="12" r="1.35" fill="currentColor" />
      <circle cx="5.2" cy="17" r="1.35" fill="currentColor" />
      <rect x="8.8" y="6" width="11.2" height="2" rx="1" fill="currentColor" />
      <rect x="8.8" y="11" width="11.2" height="2" rx="1" fill="currentColor" />
      <rect x="8.8" y="16" width="11.2" height="2" rx="1" fill="currentColor" />
    </svg>
  );
}

export function GlyphHiResPill({ label = 'Hi-Res' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-[1.5px] rounded-full border border-white/25 text-[9px] font-semibold tracking-tight text-zinc-300 shrink-0 leading-none">
      <svg viewBox="0 0 14 10" fill="none" className="w-2.5 h-2 shrink-0" aria-hidden="true">
        <path
          d="M1 5H2.8M4.6 2.5V7.5M7 1V9M9.4 2.5V7.5M11.2 5H13"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
      <span>{label}</span>
    </span>
  );
}
