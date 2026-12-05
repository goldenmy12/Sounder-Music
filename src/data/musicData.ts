export const USER_PROFILE_DATA = {
  name: 'Mauro',
  avatarUrl: '/src/assets/images/avatar_listener_profile_1796362530248.jpg',
};

const PT_MONTHS_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export interface DayStripItem {
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  isToday: boolean;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDayStripAroundToday(): DayStripItem[] {
  const today = new Date();
  const offsets = [-2, -1, 0, 1, 2, 3];
  return offsets.map((delta) => {
    const dt = new Date(today);
    dt.setDate(today.getDate() + delta);
    const dayNum = String(dt.getDate());
    const monthStr = PT_MONTHS_SHORT[dt.getMonth()];
    return {
      dateKey: toLocalDateKey(dt),
      shortLabel: dayNum,
      fullLabel: delta === 0 ? `Hoje, ${dayNum} de ${monthStr}` : `${dayNum} de ${monthStr}`,
      isToday: delta === 0,
    };
  });
}

export function slugifyId(prefix: string, raw: string): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${prefix}-${clean || 'desconhecido'}`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatRelativeTimePt(iso?: string): string {
  if (!iso) return 'Nunca';
  const diffMs = Date.now() - new Date(iso).getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Agora';
  if (diffMins < 60) return `Há ${diffMins} min`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `Há ${diffHours}h`;
  if (diffHours < 48) return 'Ontem';
  const diffDays = Math.floor(diffHours / 24);
  return `Há ${diffDays}d`;
}

export const ACCENT_PALETTE = [
  '#7C6CF6',
  '#5EE0B5',
  '#E87564',
  '#5B8DEF',
  '#E5A93C',
  '#C084FC',
];

export function pickAccentForString(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return ACCENT_PALETTE[Math.abs(hash) % ACCENT_PALETTE.length];
}
