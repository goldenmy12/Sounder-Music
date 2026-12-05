export function ProfileIllustration({ className = 'w-full h-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 360 192"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Ilustração de perfil Sounder Music"
    >
      <defs>
        <linearGradient id="profBg" x1="0" y1="0" x2="360" y2="192" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B1638" />
          <stop offset="52%" stopColor="#121324" />
          <stop offset="100%" stopColor="#0C1720" />
        </linearGradient>
        <radialGradient id="profGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(180 96) rotate(90) scale(110 150)">
          <stop offset="0%" stopColor="#7C6CF6" stopOpacity="0.45" />
          <stop offset="60%" stopColor="#5EE0B5" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#0C0C14" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="profHood" x1="120" y1="115" x2="240" y2="195" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C6CF6" />
          <stop offset="100%" stopColor="#4639B8" />
        </linearGradient>
        <linearGradient id="profPhone" x1="126" y1="36" x2="234" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A599FF" />
          <stop offset="100%" stopColor="#5EE0B5" />
        </linearGradient>
      </defs>

      <rect width="360" height="192" fill="url(#profBg)" />
      <rect width="360" height="192" fill="url(#profGlow)" />

      {/* Ambient Soundwave Rings */}
      <circle cx="180" cy="94" r="76" stroke="#7C6CF6" strokeOpacity="0.18" strokeWidth="1.5" strokeDasharray="5 6" />
      <circle cx="180" cy="94" r="56" stroke="#5EE0B5" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* Floating Equalizer Bars Left & Right */}
      <rect x="44" y="84" width="6" height="28" rx="3" fill="#7C6CF6" fillOpacity="0.45" />
      <rect x="56" y="70" width="6" height="42" rx="3" fill="#7C6CF6" fillOpacity="0.7" />
      <rect x="68" y="92" width="6" height="20" rx="3" fill="#5EE0B5" fillOpacity="0.6" />

      <rect x="286" y="88" width="6" height="24" rx="3" fill="#5EE0B5" fillOpacity="0.55" />
      <rect x="298" y="68" width="6" height="44" rx="3" fill="#7C6CF6" fillOpacity="0.7" />
      <rect x="310" y="82" width="6" height="30" rx="3" fill="#E87564" fillOpacity="0.55" />

      {/* Floating Music Notes */}
      <path d="M92 52V32L108 28V46" stroke="#A599FF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="88" cy="53" r="4.5" fill="#A599FF" />
      <circle cx="104" cy="48" r="4.5" fill="#5EE0B5" />

      <path d="M262 50V34L274 31" stroke="#5EE0B5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="258.5" cy="51" r="4" fill="#5EE0B5" />

      {/* Stylized Listener Silhouette */}
      <path d="M122 192C122 152 146 130 180 130C214 130 238 152 238 192H122Z" fill="url(#profHood)" />
      <circle cx="180" cy="92" r="31" fill="#23223A" stroke="#A599FF" strokeOpacity="0.35" strokeWidth="2" />

      {/* Headphones Band & Earcups */}
      <path d="M142 92C142 66 159 48 180 48C201 48 218 66 218 92" stroke="url(#profPhone)" strokeWidth="6" strokeLinecap="round" />
      <rect x="133" y="80" width="14" height="30" rx="7" fill="#7C6CF6" stroke="#D5CEFF" strokeWidth="1.5" />
      <rect x="213" y="80" width="14" height="30" rx="7" fill="#5EE0B5" stroke="#D7FFF1" strokeWidth="1.5" />

      {/* Visor / Eyes */}
      <rect x="160" y="84" width="40" height="14" rx="7" fill="#0B0B14" />
      <circle cx="171" cy="91" r="2.6" fill="#5EE0B5" />
      <circle cx="189" cy="91" r="2.6" fill="#A599FF" />
    </svg>
  );
}
