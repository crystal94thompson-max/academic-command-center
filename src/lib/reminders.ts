import type { Reminder, ReminderKind, UserPreferences } from '../db/schema';
import { dateKey } from './academics';
import { atTime, type Occ } from './calendar';

/**
 * In-app reminders. They are worked out from your calendar while the app is
 * open and appear in the Reminders tray. They are NOT phone, email or desktop
 * notifications — those need a notification service this app does not have yet.
 */

export interface ReminderItem {
  key: string;
  kind: ReminderKind;
  title: string;
  /** When the reminder is for (the class, deadline, exam…). */
  at: Date;
  remindAt: Date;
  occ?: Occ;
  /** "in 15 min", "due tomorrow"… */
  detail: string;
}

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  classes: 'Classes',
  deadlines: 'Assignment deadlines',
  exams: 'Exams & quizzes',
  clinicals: 'Clinical shifts',
  study: 'Study & time blocks',
  registration: 'Registration & term dates',
  weeklyPlanning: 'Weekly planning',
  events: 'Other calendar events',
};

export function reminderKindOf(o: Occ): ReminderKind | null {
  switch (o.kind) {
    case 'class':
    case 'session':
      return 'classes';
    case 'clinical':
      return 'clinicals';
    case 'block':
      return 'study';
    case 'assignment':
      return 'deadlines';
    case 'exam':
      return 'exams';
    case 'term':
      return 'registration';
    case 'event':
      return o.calendar === 'registration' ? 'registration' : o.calendar === 'exam' ? 'exams' : o.calendar === 'clinical' ? 'clinicals' : o.calendar === 'class' || o.calendar === 'lab' ? 'classes' : 'events';
    default:
      return null;
  }
}

/** Is this moment inside quiet hours (which may run past midnight)? */
export function inQuietHours(d: Date, start: string, end: string): boolean {
  if (!start || !end || start === end) return false;
  const m = d.getHours() * 60 + d.getMinutes();
  const toM = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const s = toM(start);
  const e = toM(end);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

const rel = (at: Date, now: Date) => {
  const m = Math.round((at.getTime() - now.getTime()) / 60000);
  if (m < -1) return `${-m} min ago`;
  if (m <= 1) return 'now';
  if (m < 60) return `in ${m} min`;
  if (m < 60 * 24) return `in ${Math.round(m / 60)} h`;
  const d = Math.round(m / 1440);
  return d === 1 ? 'tomorrow' : `in ${d} days`;
};

export interface ReminderState {
  /** Reminders to show now. */
  due: ReminderItem[];
  /** Due but held back by quiet hours or the daily limit. */
  held: number;
  heldReason: 'quiet' | 'limit' | null;
  /** Coming up in the next 24 hours (for the tray's "later today"). */
  upcoming: ReminderItem[];
}

export function computeReminders(args: { occurrences: Occ[]; prefs: Pick<UserPreferences, 'reminders' | 'planning'>; stored: Reminder[]; now: Date; weeklyPlanDone: boolean }): ReminderState {
  const { prefs, now } = args;
  const r = prefs.reminders;
  if (!r.enabled) return { due: [], held: 0, heldReason: null, upcoming: [] };
  const byKey = new Map(args.stored.filter((s) => s.key).map((s) => [s.key!, s]));
  const items: ReminderItem[] = [];
  for (const o of args.occurrences) {
    if (o.cancelled || o.done) continue;
    const kind = reminderKindOf(o);
    if (!kind || !r.types[kind]) continue;
    const deadlineLike = kind === 'deadlines' || kind === 'exams' || kind === 'registration';
    const offsets = o.reminderOffsets?.length ? o.reminderOffsets : deadlineLike ? r.defaultOffsets : r.eventOffsets;
    for (const off of offsets) {
      const remindAt = new Date(o.start.getTime() - off * 60000);
      const key = `${o.key}:${off}`;
      items.push({ key, kind, title: o.kind === 'assignment' ? `Due: ${o.title}` : o.title, at: o.start, remindAt, occ: o, detail: '' });
    }
  }
  // Weekly planning on your chosen day.
  if (r.types.weeklyPlanning && now.getDay() === prefs.planning.planningDay && !args.weeklyPlanDone) {
    const at = atTime(dateKey(now), prefs.planning.dayStart);
    items.push({ key: `weekly-planning:${dateKey(now)}`, kind: 'weeklyPlanning', title: 'Plan your week', at, remindAt: at, detail: '' });
  }

  const visible = (it: ReminderItem) => {
    const s = byKey.get(it.key);
    if (!s) return true;
    if (s.status === 'dismissed' || s.status === 'shown') return false;
    if (s.status === 'snoozed') return !!s.snoozedUntil && new Date(s.snoozedUntil) <= now;
    return true;
  };
  // Due: reminder time has passed and the thing itself has not ended long ago.
  const due = items
    .filter((it) => it.remindAt <= now && it.at.getTime() > now.getTime() - 60 * 60000 && visible(it))
    // Keep only the most recent offset for each item.
    .sort((a, b) => b.remindAt.getTime() - a.remindAt.getTime())
    .filter((it, i, arr) => arr.findIndex((x) => x.occ?.key === it.occ?.key && x.occ) === i || !it.occ)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((it) => ({ ...it, detail: rel(it.at, now) }));
  const upcoming = items
    .filter((it) => it.remindAt > now && it.remindAt.getTime() < now.getTime() + 24 * 3600000 && visible(it))
    .sort((a, b) => a.remindAt.getTime() - b.remindAt.getTime())
    .map((it) => ({ ...it, detail: rel(it.at, now) }));

  if (inQuietHours(now, r.quietHoursStart, r.quietHoursEnd)) return { due: [], held: due.length, heldReason: due.length ? 'quiet' : null, upcoming };
  const shownToday = args.stored.filter((s) => s.key && s.status !== 'snoozed' && dateKey(new Date(s.updatedAt)) === dateKey(now)).length;
  const room = Math.max(0, r.maxPerDay - shownToday);
  if (due.length > room) return { due: due.slice(0, room), held: due.length - room, heldReason: 'limit', upcoming };
  return { due, held: 0, heldReason: null, upcoming };
}
