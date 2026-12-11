import type { Recurrence } from '../db/schema';

/**
 * Schedule conflict detection. It only *reports* overlaps — it never moves,
 * edits or cancels a commitment. Deciding what to do stays with you.
 */

export interface TimedItem {
  id: string;
  title: string;
  kind: string; // e.g. 'class', 'work', 'military'
  start: Date;
  end: Date;
  fixed?: boolean;
}

export interface Conflict {
  a: TimedItem;
  b: TimedItem;
  overlapMinutes: number;
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const parseDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Expands a recurrence into concrete occurrences inside [from, to). Local time. */
export function expandRecurrence(r: Recurrence, from: Date, to: Date): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  const first = parseDate(r.startDate);
  const last = r.endDate ? parseDate(r.endDate) : null;
  const startMin = toMinutes(r.startTime);
  let endMin = toMinutes(r.endTime);
  if (endMin <= startMin) endMin += 24 * 60; // overnight shift

  const cursor = new Date(Math.max(first.getTime(), from.getTime()));
  cursor.setHours(0, 0, 0, 0);
  // Include a day before `from` so an overnight occurrence can spill into the range.
  cursor.setDate(cursor.getDate() - 1);
  const weekOf = (d: Date) => Math.floor((d.getTime() - first.getTime()) / (7 * 864e5));

  for (; cursor < to; cursor.setDate(cursor.getDate() + 1)) {
    if (cursor < first) continue;
    if (last && cursor > last) break;
    const dow = cursor.getDay() as Recurrence['daysOfWeek'][number];
    let matches = false;
    switch (r.frequency) {
      case 'once':
        matches = cursor.getTime() === first.getTime();
        break;
      case 'weekly':
        matches = r.daysOfWeek.includes(dow);
        break;
      case 'biweekly':
        matches = r.daysOfWeek.includes(dow) && weekOf(cursor) % 2 === 0;
        break;
      case 'monthly':
        // The first matching weekday(s) in each month, e.g. a monthly drill weekend.
        matches = r.daysOfWeek.includes(dow) && cursor.getDate() <= 7;
        break;
    }
    if (!matches) continue;
    const start = new Date(cursor);
    start.setMinutes(startMin);
    const end = new Date(cursor);
    end.setMinutes(endMin);
    if (end > from && start < to) out.push({ start, end });
  }
  return out;
}

/** Finds every pair of overlapping items. Sweep over start times: O(n log n + k). */
export function findConflicts(items: TimedItem[]): Conflict[] {
  const sorted = [...items].sort((x, y) => x.start.getTime() - y.start.getTime());
  const conflicts: Conflict[] = [];
  const active: TimedItem[] = [];
  for (const item of sorted) {
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i].end <= item.start) active.splice(i, 1);
    }
    for (const other of active) {
      const overlap = Math.min(other.end.getTime(), item.end.getTime()) - item.start.getTime();
      if (overlap > 0) conflicts.push({ a: other, b: item, overlapMinutes: Math.round(overlap / 60000) });
    }
    active.push(item);
  }
  return conflicts;
}
