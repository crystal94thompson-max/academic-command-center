import type { EntityTable } from '../db/schema';

export function formatDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  if (!iso) return '';
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  return d.toLocaleDateString(undefined, opts);
}

export function formatTime(iso: string, timeFormat: '12h' | '24h') {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: timeFormat === '12h' });
}

/** Calm relative phrasing: "today", "tomorrow", "in 3 days", "4 days ago". */
export function relativeDay(iso: string, now = new Date()) {
  const a = new Date(iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(a) - start(now)) / 864e5);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

/** A readable name for any record, used in previews and confirmations. */
export function recordTitle(table: EntityTable, r: Record<string, unknown>): string {
  const s = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : '');
  switch (table) {
    case 'courses':
      return [s('code'), s('title')].filter(Boolean).join(' · ');
    case 'routineTemplates':
    case 'schools':
    case 'programs':
    case 'terms':
    case 'instructors':
      return s('name');
    case 'grades':
      return s('label');
    default:
      return s('title') || s('name') || s('label') || 'Untitled';
  }
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** "a course" / "an exam". */
export const withArticle = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
