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
          <stop offset="0%" stopColor="#202026" />
          <stop offset="52%" stopColor="#141418" />
          <stop offset="100%" stopColor="#0B0B0E" />
        </linearGradient>
        <radialGradient id="profGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(180 96) rotate(90) scale(110 150)">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="60%" stopColor="#A1A1AA" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#09090B" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="profHood" x1="120" y1="115" x2="240" y2="195" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3F3F46" />
          <stop offset="100%" stopColor="#18181B" />
        </linearGradient>
        <linearGradient id="profPhone" x1="126" y1="36" x2="234" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FAFAFA" />
          <stop offset="100%" stopColor="#A1A1AA" />
        </linearGradient>
      </defs>

      <rect width="360" height="192" fill="url(#profBg)" />
      <rect width="360" height="192" fill="url(#profGlow)" />

      {/* Ambient Soundwave Rings */}
      <circle cx="180" cy="94" r="76" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="1.5" strokeDasharray="5 6" />
      <circle cx="180" cy="94" r="56" stroke="#D4D4D8" strokeOpacity="0.18" strokeWidth="1.5" />

      {/* Floating Equalizer Bars Left & Right */}
      <rect x="44" y="84" width="6" height="28" rx="3" fill="#E4E4E7" fillOpacity="0.32" />
      <rect x="56" y="70" width="6" height="42" rx="3" fill="#FFFFFF" fillOpacity="0.55" />
      <rect x="68" y="92" width="6" height="20" rx="3" fill="#A1A1AA" fillOpacity="0.45" />

      <rect x="286" y="88" width="6" height="24" rx="3" fill="#A1A1AA" fillOpacity="0.45" />
      <rect x="298" y="68" width="6" height="44" rx="3" fill="#FFFFFF" fillOpacity="0.55" />
      <rect x="310" y="82" width="6" height="30" rx="3" fill="#D4D4D8" fillOpacity="0.38" />

      {/* Floating Music Notes */}
      <path d="M92 52V32L108 28V46" stroke="#E4E4E7" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="88" cy="53" r="4.5" fill="#E4E4E7" />
      <circle cx="104" cy="48" r="4.5" fill="#A1A1AA" />

      <path d="M262 50V34L274 31" stroke="#D4D4D8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="258.5" cy="51" r="4" fill="#D4D4D8" />

      {/* Stylized Listener Silhouette */}
      <path d="M122 192C122 152 146 130 180 130C214 130 238 152 238 192H122Z" fill="url(#profHood)" />
      <circle cx="180" cy="92" r="31" fill="#1F1F24" stroke="#E4E4E7" strokeOpacity="0.28" strokeWidth="2" />

      {/* Headphones Band & Earcups */}
      <path d="M142 92C142 66 159 48 180 48C201 48 218 66 218 92" stroke="url(#profPhone)" strokeWidth="6" strokeLinecap="round" />
      <rect x="133" y="80" width="14" height="30" rx="7" fill="#E4E4E7" stroke="#FFFFFF" strokeWidth="1.5" />
      <rect x="213" y="80" width="14" height="30" rx="7" fill="#D4D4D8" stroke="#FFFFFF" strokeWidth="1.5" />

      {/* Visor / Eyes */}
      <rect x="160" y="84" width="40" height="14" rx="7" fill="#09090B" />
      <circle cx="171" cy="91" r="2.6" fill="#FFFFFF" />
      <circle cx="189" cy="91" r="2.6" fill="#D4D4D8" />
    </svg>
  );
}
