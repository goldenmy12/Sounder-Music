import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useMotionValue, animate, type PanInfo } from 'motion/react';
import { triggerHaptic } from '../utils/haptics';
import { EASE_IOS, popoverSpring, springSheet, springSnappy } from '../utils/motion';

/* ============================================================================
 * SHEET DEPTH CONTEXT — Gives the background viewport a subtle iOS scale(0.97)
 * recoil whenever any BottomSheet is mounted and open.
 * ============================================================================ */
interface SheetDepthContextValue {
  activeSheets: number;
  registerSheet: () => () => void;
}

const SheetDepthContext = createContext<SheetDepthContextValue>({
  activeSheets: 0,
  registerSheet: () => () => undefined,
});

export function SheetDepthProvider({ children }: { children: ReactNode }) {
  const [activeSheets, setActiveSheets] = useState(0);

  const registerSheet = useCallback(() => {
    setActiveSheets((c) => c + 1);
    return () => {
      setActiveSheets((c) => Math.max(0, c - 1));
    };
  }, []);

  return (
    <SheetDepthContext.Provider value={{ activeSheets, registerSheet }}>
      {children}
    </SheetDepthContext.Provider>
  );
}

export function useSheetDepthCount(): number {
  return useContext(SheetDepthContext).activeSheets;
}

/* ============================================================================
 * BOTTOM SHEET — AnimatePresence + springSheet + 1:1 Swipe-to-Dismiss Handle
 * Optimized for 60fps Android WebView (no animated backdrop-filter during drag)
 * ============================================================================ */
interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
  contentClassName?: string;
  ariaLabel?: string;
  showHandle?: boolean;
  /** Optional custom z-index class (default z-50) */
  zIndexClass?: string;
}

export function BottomSheet({
  open,
  onClose,
  children,
  maxWidthClass = 'max-w-[412px]',
  contentClassName = 'bg-[#12121B] border-t border-white/[0.09] rounded-t-[28px] px-5 pt-3 pb-8 max-h-[84vh] overflow-y-auto no-scrollbar',
  ariaLabel = 'Painel deslizante',
  showHandle = true,
  zIndexClass = 'z-50',
}: BottomSheetProps) {
  const { registerSheet } = useContext(SheetDepthContext);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const y = useMotionValue(0);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!open) return;
    y.set(0);
    const unregister = registerSheet();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        triggerHaptic('light');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [open, registerSheet, onClose, y]);

  const handleDragStart = () => {
    setIsDragging(true);
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    setIsDragging(false);
    const sheetHeight = sheetRef.current?.offsetHeight || 380;
    const shouldClose = info.offset.y > sheetHeight * 0.28 || info.velocity.y > 480;

    if (shouldClose) {
      triggerHaptic('medium');
      onClose();
    } else {
      void animate(y, 0, springSheet);
    }
  };

  const overlay = (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: EASE_IOS }}
          onClick={() => {
            triggerHaptic('light');
            onClose();
          }}
          className={`fixed inset-0 ${zIndexClass} bg-black/68 flex items-end justify-center`}
        >
          <motion.div
            ref={sheetRef}
            style={{ y }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={springSheet}
            drag="y"
            dragDirectionLock
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.45 }}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onClick={(e) => e.stopPropagation()}
            data-dragging={isDragging ? 'true' : 'false'}
            className={`w-full ${maxWidthClass} shadow-[0_-18px_50px_rgba(0,0,0,0.72)] will-change-transform ${contentClassName}`}
          >
            {showHandle && (
              <div className="flex justify-center pt-1 pb-3.5 cursor-grab active:cursor-grabbing touch-none">
                <div className="w-10 h-1 rounded-full bg-white/25" />
              </div>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined') {
    return createPortal(overlay, document.body);
  }
  return overlay;
}

/* ============================================================================
 * POPOVER MENU — Origin-anchored scale(0.88) -> 1 + opacity with springSnappy
 * ============================================================================ */
interface PopoverMenuProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  originClass?: string;
  positionClass?: string;
  widthClass?: string;
}

export function PopoverMenu({
  open,
  onClose,
  children,
  originClass = 'origin-top-right',
  positionClass = 'right-0 top-11',
  widthClass = 'w-54',
}: PopoverMenuProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <div
            className="fixed inset-0 z-30 cursor-default"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-hidden="true"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.88, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.88, y: -4 }}
            transition={popoverSpring}
            onClick={(e) => e.stopPropagation()}
            className={`absolute ${positionClass} ${originClass} ${widthClass} bg-[#161623] border border-white/[0.1] rounded-2xl shadow-[0_18px_46px_rgba(0,0,0,0.7)] p-1.5 z-40 will-change-transform`}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

/* ============================================================================
 * TOAST BANNER — Discreet spring-animated feedback toast with optional actions
 * ============================================================================ */
export interface ToastState {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastState | null;
  onDismiss: () => void;
}) {
  return (
    <div className="pointer-events-none absolute bottom-[142px] inset-x-0 z-40 flex justify-center px-4">
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={springSnappy}
            className="pointer-events-auto max-w-[368px] w-full rounded-2xl bg-[#181822]/96 border border-white/[0.1] px-4 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.68)] flex items-center justify-between gap-3"
          >
            <p className="text-xs font-medium text-white leading-snug">{toast.message}</p>
            <div className="flex items-center gap-1.5 shrink-0">
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    toast.onAction?.();
                    onDismiss();
                  }}
                  className="px-2.5 py-1 rounded-full bg-white text-[#101118] text-[11px] font-semibold active:scale-95 transition-transform"
                >
                  {toast.actionLabel}
                </button>
              )}
              {toast.secondaryLabel && toast.onSecondary && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    toast.onSecondary?.();
                    onDismiss();
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/[0.1] text-white/85 text-[11px] font-medium active:scale-95 transition-transform"
                >
                  {toast.secondaryLabel}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
