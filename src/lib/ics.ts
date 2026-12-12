import type { EventRecurrence, Weekday } from '../db/schema';
import { addDays, dateKey } from './academics';
import type { Occ } from './calendar';

/**
 * iCalendar (.ics, RFC 5545) reading and writing. Works offline — files are
 * read and written on this device. Live sync with Google or Outlook needs
 * sign-in and API access that this app does not have yet (see integrations/).
 */

/* ───────────────────────── Time zones ───────────────────────── */

/** Offset (minutes east of UTC) of an IANA zone at an instant, using the browser's zone data. */
export function zoneOffsetMinutes(timeZone: string, at: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(dtf.formatToParts(at).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return Math.round((asUTC - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** Wall-clock time in a zone → instant. Falls back to device time for unknown zones. */
export function zonedToDate(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): Date {
  try {
    const guess = Date.UTC(y, mo - 1, d, h, mi, s);
    let off = zoneOffsetMinutes(timeZone, new Date(guess));
    let t = guess - off * 60000;
    const off2 = zoneOffsetMinutes(timeZone, new Date(t));
    if (off2 !== off) {
      off = off2;
      t = guess - off * 60000;
    }
    return new Date(t);
  } catch {
    return new Date(y, mo - 1, d, h, mi, s);
  }
}

export const isValidTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/* ───────────────────────── Parsing ───────────────────────── */

export interface IcsEvent {
  uid: string;
  /** Set on a changed single occurrence of a repeating event. */
  recurrenceId: string | null;
  /** Stable identity used to prevent duplicate imports. */
  key: string;
  title: string;
  start: Date;
  /** Exclusive for timed events; for all-day events, the last day (inclusive). */
  end: Date | null;
  allDay: boolean;
  location: string;
  description: string;
  url: string;
  recurrence: EventRecurrence | null;
  /** Dates (YYYY-MM-DD) excluded from a repeating event. */
  exdates: string[];
  cancelled: boolean;
  timeZone: string | null;
  /** Parts of the repeat rule this app cannot represent (shown as a warning). */
  unsupported: string[];
}

export interface IcsParseResult {
  events: IcsEvent[];
  warnings: string[];
  calendarName: string | null;
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter((l) => l.length > 0);
}

function parseLine(line: string): Prop | null {
  // NAME;PARAM=VALUE;PARAM="quoted:value":VALUE
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const parts = head.match(/(?:[^;"]|"[^"]*")+/g) ?? [head];
  const name = parts[0].toUpperCase();
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

export const unescapeText = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
export const escapeText = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Parses DATE or DATE-TIME values (UTC "Z", TZID, or floating local time). */
export function parseIcsDate(value: string, params: Record<string, string> = {}): { date: Date; allDay: boolean; timeZone: string | null } | null {
  const v = value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h || params.VALUE === 'DATE') return { date: new Date(Number(y), Number(mo) - 1, Number(d)), allDay: true, timeZone: null };
  if (z) return { date: new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0))), allDay: false, timeZone: 'UTC' };
  const tz = params.TZID && isValidTimeZone(params.TZID) ? params.TZID : null;
  if (tz) return { date: zonedToDate(Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s ?? 0), tz), allDay: false, timeZone: tz };
  return { date: new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0)), allDay: false, timeZone: null };
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export function parseRRule(rule: string): { recurrence: EventRecurrence | null; unsupported: string[] } {
  const parts = Object.fromEntries(
    rule
      .split(';')
      .map((p) => p.split('='))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k.toUpperCase(), v]),
  );
  const unsupported: string[] = [];
  const interval = Number(parts.INTERVAL ?? 1);
  let frequency: EventRecurrence['frequency'] | null = null;
  switch (parts.FREQ) {
    case 'DAILY':
      frequency = 'daily';
      if (interval !== 1) unsupported.push(`every ${interval} days`);
      break;
    case 'WEEKLY':
      frequency = interval === 2 ? 'biweekly' : 'weekly';
      if (interval > 2) unsupported.push(`every ${interval} weeks`);
      break;
    case 'MONTHLY':
      frequency = 'monthly';
      if (interval !== 1) unsupported.push(`every ${interval} months`);
      if (parts.BYDAY || parts.BYSETPOS) unsupported.push('monthly by weekday');
      break;
    case 'YEARLY':
      frequency = 'yearly';
      break;
    default:
      unsupported.push(`repeat rule ${parts.FREQ ?? 'unknown'}`);
  }
  if (!frequency) return { recurrence: null, unsupported };
  const days = (parts.BYDAY ?? '')
    .split(',')
    .map((d: string) => DAY_CODES.indexOf(d.replace(/^[+-]?\d+/, '')))
    .filter((d: number) => d >= 0) as Weekday[];
  let until: string | null = null;
  if (parts.UNTIL) {
    const u = parseIcsDate(parts.UNTIL);
    if (u) until = dateKey(u.date);
  }
  return {
    recurrence: { frequency, daysOfWeek: frequency === 'weekly' || frequency === 'biweekly' ? days : undefined, until, count: parts.COUNT ? Number(parts.COUNT) : null },
    unsupported,
  };
}

export function parseIcs(text: string): IcsParseResult {
  const lines = unfold(text);
  const events: IcsEvent[] = [];
  const warnings: string[] = [];
  let calendarName: string | null = null;
  let cur: Prop[] | null = null;
  let depth = 0; // nested components inside VEVENT (VALARM)
  if (!lines.some((l) => l.toUpperCase().startsWith('BEGIN:VCALENDAR'))) return { events: [], warnings: ['This file does not look like an iCalendar (.ics) file.'], calendarName: null };

  for (const raw of lines) {
    const p = parseLine(raw);
    if (!p) continue;
    if (p.name === 'X-WR-CALNAME' && !cur) calendarName = unescapeText(p.value);
    if (p.name === 'BEGIN' && p.value.toUpperCase() === 'VEVENT') {
      cur = [];
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (p.name === 'BEGIN') {
      depth++;
      continue;
    }
    if (p.name === 'END' && depth > 0) {
      depth--;
      continue;
    }
    if (p.name === 'END' && p.value.toUpperCase() === 'VEVENT') {
      const ev = toEvent(cur, warnings);
      if (ev) events.push(ev);
      cur = null;
      continue;
    }
    if (depth === 0) cur.push(p);
  }
  return { events, warnings, calendarName };
}

function toEvent(props: Prop[], warnings: string[]): IcsEvent | null {
  const get = (n: string) => props.find((p) => p.name === n);
  const dtstart = get('DTSTART');
  const summary = unescapeText(get('SUMMARY')?.value ?? '').trim() || 'Untitled event';
  if (!dtstart) {
    warnings.push(`“${summary}” has no start time and was skipped.`);
    return null;
  }
  const start = parseIcsDate(dtstart.value, dtstart.params);
  if (!start) {
    warnings.push(`“${summary}” has a start time this app cannot read and was skipped.`);
    return null;
  }
  let end: Date | null = null;
  const dtend = get('DTEND');
  if (dtend) {
    const e = parseIcsDate(dtend.value, dtend.params);
    if (e) end = start.allDay ? addDays(e.date, -1) : e.date; // DTEND is exclusive for all-day events
  } else if (get('DURATION')) {
    const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(get('DURATION')!.value.trim());
    if (m) {
      const [, w, d, h, mi, s] = m.map((x) => Number(x ?? 0));
      const ms = ((w * 7 + d) * 86400 + h * 3600 + mi * 60 + s) * 1000;
      end = start.allDay ? addDays(new Date(start.date.getTime() + ms), -1) : new Date(start.date.getTime() + ms);
    }
  }
  if (start.allDay && end && end < start.date) end = null;
  if (start.allDay && end && dateKey(end) === dateKey(start.date)) end = null;
  const uid = (get('UID')?.value ?? '').trim();
  const rid = get('RECURRENCE-ID');
  const rr = get('RRULE');
  const parsed = rr ? parseRRule(rr.value) : { recurrence: null, unsupported: [] };
  if (parsed.unsupported.length) warnings.push(`“${summary}” repeats in a way this app cannot fully show (${parsed.unsupported.join(', ')}); it was imported with the closest pattern.`);
  const exdates: string[] = [];
  for (const p of props.filter((x) => x.name === 'EXDATE'))
    for (const v of p.value.split(',')) {
      const d = parseIcsDate(v, p.params);
      if (d) exdates.push(dateKey(d.date));
    }
  const ridDate = rid ? parseIcsDate(rid.value, rid.params) : null;
  const recurrenceId = ridDate ? dateKey(ridDate.date) : null;
  const key = uid ? `${uid}${recurrenceId ? `#${recurrenceId}` : ''}` : `nouid:${summary.toLowerCase()}@${start.date.toISOString()}`;
  return {
    uid,
    recurrenceId,
    key,
    title: summary,
    start: start.date,
    end,
    allDay: start.allDay,
    location: unescapeText(get('LOCATION')?.value ?? ''),
    description: unescapeText(get('DESCRIPTION')?.value ?? ''),
    url: get('URL')?.value ?? '',
    recurrence: parsed.recurrence,
    exdates,
    cancelled: (get('STATUS')?.value ?? '').toUpperCase() === 'CANCELLED',
    timeZone: start.timeZone,
    unsupported: parsed.unsupported,
  };
}

/* ───────────────────────── Writing ───────────────────────── */

const pad = (n: number) => String(n).padStart(2, '0');
export const icsUtc = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
export const icsDate = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

/** Folds lines at 75 octets as the standard requires. */
export function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 75) {
    let cut = 75;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

export interface IcsOut {
  uid: string;
  title: string;
  start: Date;
  /** Exclusive end (for all-day, midnight after the last day). */
  end: Date | null;
  allDay: boolean;
  location?: string;
  description?: string;
  url?: string;
  recurrence?: EventRecurrence | null;
  exdates?: string[];
  /** For a changed occurrence of a repeating event. */
  recurrenceId?: Date | null;
  cancelled?: boolean;
  categories?: string;
}

export function rruleOf(r: EventRecurrence): string {
  const parts: string[] = [];
  switch (r.frequency) {
    case 'daily':
      parts.push('FREQ=DAILY');
      break;
    case 'weekly':
      parts.push('FREQ=WEEKLY');
      break;
    case 'biweekly':
      parts.push('FREQ=WEEKLY', 'INTERVAL=2');
      break;
    case 'monthly':
      parts.push('FREQ=MONTHLY');
      break;
    case 'yearly':
      parts.push('FREQ=YEARLY');
      break;
  }
  if (r.daysOfWeek?.length && (r.frequency === 'weekly' || r.frequency === 'biweekly')) parts.push(`BYDAY=${r.daysOfWeek.map((d) => DAY_CODES[d]).join(',')}`);
  if (r.until) {
    const [y, m, d] = r.until.split('-').map(Number);
    parts.push(`UNTIL=${icsUtc(new Date(y, m - 1, d, 23, 59, 59))}`);
  } else if (r.count) parts.push(`COUNT=${r.count}`);
  return parts.join(';');
}

export function buildIcs(events: IcsOut[], opts: { name?: string; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Academic Command Center//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (opts.name) lines.push(`X-WR-CALNAME:${escapeText(opts.name)}`);
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${icsUtc(now)}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(e.start)}`);
      lines.push(`DTEND;VALUE=DATE:${icsDate(e.end && e.end > e.start ? e.end : addDays(e.start, 1))}`);
    } else {
      lines.push(`DTSTART:${icsUtc(e.start)}`);
      lines.push(`DTEND:${icsUtc(e.end && e.end > e.start ? e.end : new Date(e.start.getTime() + 15 * 60000))}`);
    }
    if (e.recurrenceId) lines.push(e.allDay ? `RECURRENCE-ID;VALUE=DATE:${icsDate(e.recurrenceId)}` : `RECURRENCE-ID:${icsUtc(e.recurrenceId)}`);
    if (e.recurrence) lines.push(`RRULE:${rruleOf(e.recurrence)}`);
    for (const x of e.exdates ?? []) {
      const [y, m, d] = x.split('-').map(Number);
      if (e.allDay) lines.push(`EXDATE;VALUE=DATE:${x.replace(/-/g, '')}`);
      else lines.push(`EXDATE:${icsUtc(new Date(y, m - 1, d, e.start.getHours(), e.start.getMinutes()))}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    if (e.categories) lines.push(`CATEGORIES:${escapeText(e.categories)}`);
    if (e.cancelled) lines.push('STATUS:CANCELLED');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Worked-out calendar items → .ics events (one VEVENT per occurrence, stable UIDs). */
export function occurrencesToIcs(rows: Occ[], calendarLabel: (key: string) => string): IcsOut[] {
  return rows
    .filter((o) => !o.cancelled)
    .map((o) => ({
      uid: `${o.key.replace(/[^A-Za-z0-9@:._-]/g, '-')}@academic-command-center`,
      title: o.kind === 'assignment' ? `Due: ${o.title}` : o.title,
      start: o.start,
      end: o.point ? new Date(o.start.getTime() + 15 * 60000) : o.end,
      allDay: o.allDay,
      location: o.location,
      url: o.url,
      categories: calendarLabel(o.calendar),
    }));
}
