import type { ReactNode } from 'react';
import policy from '../../../docs/privacy-policy.md?raw';
import { useI18n } from '../../i18n/translations';
import { SettingsGroup } from './SettingsRows';

/** **bold** is the only inline mark the policy uses */
function inline(text: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/).map((part, i) =>
    i % 2 ? (
      <strong key={i} className="font-semibold text-white">
        {part}
      </strong>
    ) : (
      part
    )
  );
}

/** The published policy (docs/privacy-policy.md), so the app and the web page never differ */
export function PrivacyPolicy() {
  const { isEn } = useI18n();
  const [pt, en] = policy.replace(/\r/g, '').split('\n---\n');
  const lines = (isEn ? en : pt).split('\n').filter((l) => l.trim() && !l.startsWith('# '));

  return (
    <SettingsGroup>
      <div className="py-4 space-y-3 text-[13px] leading-relaxed text-[#B4B5C4] select-text break-words">
        {lines.map((line, i) => {
          if (line.startsWith('## ')) {
            return (
              <h2 key={i} className="pt-2 text-[15px] font-semibold text-white">
                {line.slice(3)}
              </h2>
            );
          }
          if (line.startsWith('- ')) {
            return (
              <p key={i} className="pl-3 border-l-2 border-white/15">
                {inline(line.slice(2))}
              </p>
            );
          }
          if (/^_.+_$/.test(line)) {
            return (
              <p key={i} className="text-xs text-[#8E8FA6]">
                {line.slice(1, -1)}
              </p>
            );
          }
          return <p key={i}>{inline(line)}</p>;
        })}
      </div>
    </SettingsGroup>
  );
}
