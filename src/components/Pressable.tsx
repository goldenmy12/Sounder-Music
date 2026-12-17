import type { ReactNode } from 'react';
import { motion, type HTMLMotionProps } from 'motion/react';
import { triggerHaptic, type HapticKind } from '../utils/haptics';
import { springSnappy } from '../utils/motion';

interface PressableProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  children: ReactNode;
  variant?: 'icon' | 'button' | 'card';
  haptic?: HapticKind;
}

/**
 * Tactile spring button with subtle immediate compression on touch and crisp
 * iOS-style spring return on release.
 */
export function Pressable({
  children,
  variant = 'button',
  haptic,
  onClick,
  disabled,
  className = '',
  type = 'button',
  ...rest
}: PressableProps) {
  const tapScale = variant === 'icon' ? 0.91 : variant === 'card' ? 0.97 : 0.94;

  return (
    <motion.button
      type={type}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: tapScale }}
      transition={springSnappy}
      onClick={(e) => {
        if (!disabled && haptic) {
          triggerHaptic(haptic);
        }
        onClick?.(e);
      }}
      className={className}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
