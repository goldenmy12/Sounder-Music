import { ChevronRight, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { triggerHaptic } from '../../utils/haptics';
import { springSnappy } from '../../utils/motion';
import { ActiveIndicator } from '../ui/SounderUi';

/** Rows that belong together, in one card */
export function SettingsGroup({ children }: { children: ReactNode }) {
  return (
    <div className="liquid-glass-surface rounded-2xl px-4 divide-y divide-white/[0.05] overflow-hidden">{children}</div>
  );
}

interface RowProps {
  icon: LucideIcon;
  title: string;
  text?: ReactNode;
}

function RowText({ icon: Icon, spin, title, text }: RowProps & { spin?: boolean }) {
  return (
    <div className="flex items-center gap-3.5 min-w-0 flex-1">
      <div className="liquid-glass-surface cover-accent-icon w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
        <Icon className={`w-4 h-4 ${spin ? 'animate-spin' : ''}`} aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium text-white">{title}</p>
        {text ? <p className="text-xs text-[#8E8FA6] mt-0.5 leading-snug">{text}</p> : null}
      </div>
    </div>
  );
}

/** Opens a page or does something */
export function SettingsLink({
  onClick,
  spin,
  disabled,
  trailing: Trailing = ChevronRight,
  ...text
}: RowProps & { onClick: () => void; spin?: boolean; disabled?: boolean; trailing?: LucideIcon | null }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full flex items-center justify-between gap-3 py-3.5 text-left active:opacity-70 transition-opacity disabled:opacity-75"
    >
      <RowText {...text} spin={spin} />
      {Trailing && <Trailing className="w-4 h-4 text-[#8E8FA6] shrink-0" aria-hidden="true" />}
    </button>
  );
}

/** The whole row is the switch */
export function SettingsSwitch({ on, onChange, ...text }: RowProps & { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        triggerHaptic('selection');
        onChange(!on);
      }}
      className="w-full flex items-center justify-between gap-3 py-3.5 text-left"
    >
      <RowText {...text} />
      <span className="ui-switch" data-on={on || undefined} aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

/** A row with its choices underneath */
export function SettingsChoice<T extends string | number>({
  id,
  options,
  value,
  onChange,
  ...text
}: RowProps & {
  id: string;
  options: ReadonlyArray<{ id: T; label: string; icon?: LucideIcon }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="py-3.5 space-y-3">
      <RowText {...text} />
      <div
        role="group"
        aria-label={text.title}
        className="liquid-glass-surface grid gap-1 p-1 rounded-full"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map(({ id: option, label, icon: Icon }) => {
          const active = option === value;
          return (
            <motion.button
              key={option}
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              aria-pressed={active}
              onClick={() => {
                triggerHaptic('selection');
                onChange(option);
              }}
              className={`relative isolate py-2 px-1.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                active ? 'ui-seg-on' : 'text-zinc-400'
              }`}
            >
              {active && <ActiveIndicator layoutId={`settings-${id}`} />}
              {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
              <span className="truncate">{label}</span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
