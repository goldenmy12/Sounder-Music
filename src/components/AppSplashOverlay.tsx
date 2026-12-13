import { useEffect } from 'react';
import { motion } from 'motion/react';
import { useI18n } from '../i18n/translations';

interface AppSplashOverlayProps {
  onFinish: () => void;
}

/**
 * Animated launch splash displaying the Sounder Music orb, title, and tagline
 * every time the application opens (matches image_1aa0ee22.png).
 */
export function AppSplashOverlay({ onFinish }: AppSplashOverlayProps) {
  const { tr } = useI18n();
  useEffect(() => {
    const timer = window.setTimeout(onFinish, 1950);
    return () => window.clearTimeout(timer);
  }, [onFinish]);

  return (
    <motion.button
      type="button"
      onClick={onFinish}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.03 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="theme-keep-dark absolute inset-0 z-50 bg-[#07070C] flex items-center justify-center px-6 text-left cursor-pointer focus:outline-none"
      aria-label={tr('Sounder Music — Entrar', 'Sounder Music — Enter')}
    >
      <div className="flex items-center gap-4">
        {/* Animated Glowing Concentric Play Orb */}
        <div className="relative w-[72px] h-[72px] flex items-center justify-center shrink-0">
          <motion.span
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: [0.65, 1.12, 1], opacity: [0, 0.3, 0.22] }}
            transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 rounded-full bg-[#685BF6] blur-md"
          />
          <motion.span
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.7, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0.5 rounded-full bg-[#685BF6]/18"
          />
          <motion.span
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.62, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-2 rounded-full bg-[#685BF6]/30"
          />
          <motion.span
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.52, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-3.5 rounded-full bg-[#6F62F6]/55"
          />
          <motion.span
            initial={{ scale: 0.3, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 20, delay: 0.12 }}
            className="relative w-9 h-9 rounded-full bg-[#776AF8] flex items-center justify-center shadow-[0_0_24px_rgba(119,106,248,0.85)]"
          >
            <svg width="14" height="15" viewBox="0 0 13 14" fill="none" aria-hidden="true">
              <path d="M2.2 1.8L11.6 7L2.2 12.2V1.8Z" fill="#FFFFFF" />
            </svg>
          </motion.span>
        </div>

        {/* Animated App Title + Tagline */}
        <div className="overflow-hidden">
          <motion.h1
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.55, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="text-[31px] font-normal tracking-tight leading-none"
          >
            <span className="text-[#5C54E8]">Sounder</span>{' '}
            <span className="text-white">Music</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.42, ease: [0.16, 1, 0.3, 1] }}
            className="text-[13px] text-[#C6C7D6]/85 mt-1.5"
          >
            {tr('Ouça música como nunca', 'Hear music like never before')}
          </motion.p>
        </div>
      </div>
    </motion.button>
  );
}
