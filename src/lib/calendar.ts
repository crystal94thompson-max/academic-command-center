import type {
  Assignment,
  AssignmentSubtask,
  CalendarEvent,
  ClassSchedule,
  ClinicalRotation,
  Course,
  CustomCalendar,
  EventCategory,
  EventRecurrence,
  Exam,
  ISODate,
  Instructor,
  LearningItem,
  PersonalSchedule,
  Recurrence,
  ScheduleException,
  StudySession,
  Term,
  TimeBlockType,
} from '../db/schema';
import { addDays, assignmentProgress, dateKey, isDone, parseDateKey, remainingWork, startOfDay } from './academics';
import { expandRecurrence } from './conflicts';

/**
 * Academic Calendar — one model for everything with a time.
 *
 * Nothing here is copied into the database: class meetings, repeating events
 * and clinical shifts are worked out from their patterns each time, so there
 * is a single source of truth and nothing can be duplicated.
 */

/* ───────────────────────── Calendars ───────────────────────── */

export type BuiltInCalendarKey =
  | 'class'
  | 'deadline'
  | 'exam'
  | 'clinical'
  | 'lab'
  | 'study'
  | 'appointment'
  | 'holiday'
  | 'registration'
  | 'personal'
  | 'work'
  | 'military'
  | 'milestone';

export interface CalendarDef {
  key: string;
  label: string;
  color: string;
  builtIn: boolean;
  /** Event category new events on this calendar get. */
  category: EventCategory;
}

/** Soft, on-brand colours; every calendar also has a name so colour is never the only cue. */
export const BUILT_IN_CALENDARS: CalendarDef[] = [
  { key: 'class', label: 'Classes & lectures', color: '#D8A7B4', builtIn: true, category: 'class' },
  { key: 'deadline', label: 'Assignment deadlines', color: '#B78FA3', builtIn: true, category: 'deadline' },
  { key: 'exam', label: 'Exams & quizzes', color: '#8E5A6B', builtIn: true, category: 'exam' },
  { key: 'clinical', label: 'Clinical rotations', color: '#A9BCCB', builtIn: true, category: 'clinical' },
  { key: 'lab', label: 'Lab sessions', color: '#C7B6DA', builtIn: true, category: 'lab' },
  { key: 'study', label: 'Study & time blocks', color: '#B8C7B1', builtIn: true, category: 'study' },
  { key: 'appointment', label: 'Academic appointments', color: '#E6C2A3', builtIn: true, category: 'appointment' },
  { key: 'holiday', label: 'School holidays & breaks', color: '#EFC7D3', builtIn: true, category: 'holiday' },
  { key: 'registration', label: 'Registration & term deadlines', color: '#C9A96E', builtIn: true, category: 'registration' },
  { key: 'personal', label: 'Personal commitments', color: '#C8B8AE', builtIn: true, category: 'personal' },
  { key: 'work', label: 'Work', color: '#9FB0A0', builtIn: true, category: 'work' },
  { key: 'military', label: 'Military', color: '#8A9A7B', builtIn: true, category: 'military' },
  { key: 'milestone', label: 'Graduation & milestones', color: '#D4B483', builtIn: true, category: 'milestone' },
];

/** Built-in calendar for an event category (older categories fold into the closest calendar). */
export function calendarForCategory(c: EventCategory): BuiltInCalendarKey {
  switch (c) {
    case 'class':
    case 'exam':
    case 'deadline':
    case 'study':
    case 'work':
    case 'military':
    case 'clinical':
    case 'appointment':
    case 'lab':
    case 'holiday':
    case 'registration':
    case 'milestone':
      return c;
    case 'school_date':
      return 'registration';
    default:
      return 'personal';
  }
}

export const eventCalendarKey = (ev: Pick<CalendarEvent, 'calendarId' | 'category'>) => (ev.calendarId ? `custom:${ev.calendarId}` : calendarForCategory(ev.category));

export function allCalendars(custom: CustomCalendar[], colors: Record<string, string> = {}): CalendarDef[] {
  return [
    ...BUILT_IN_CALENDARS.map((c) => ({ ...c, color: colors[c.key] ?? c.color })),
    ...custom.filter((c) => c.archived === 0).map((c) => ({ key: `custom:${c.id}`, label: c.name, color: c.color, builtIn: false, category: 'personal' as EventCategory })),
  ];
}

export const BLOCK_TYPES: { value: TimeBlockType; label: string; study: boolean }[] = [
  { value: 'study', label: 'Study', study: true },
  { value: 'assignment', label: 'Assignment work', study: true },
  { value: 'exam_prep', label: 'Exam prep', study: true },
  { value: 'reading', label: 'Reading', study: true },
  { value: 'clinical_prep', label: 'Clinical prep', study: true },
  { value: 'meal', label: 'Meal', study: false },
  { value: 'exercise', label: 'Exercise', study: false },
  { value: 'break', label: 'Break', study: false },
  { value: 'personal', label: 'Personal', study: false },
  { value: 'travel', label: 'Travel', study: false },
];
export const blockTypeOf = (s: Pick<StudySession, 'blockType' | 'assignmentId' | 'examId'>): TimeBlockType => s.blockType ?? (s.assignmentId ? 'assignment' : s.examId ? 'exam_prep' : 'study');
export const isStudyBlock = (s: Pick<StudySession, 'blockType' | 'assignmentId' | 'examId'>) => BLOCK_TYPES.find((b) => b.value === blockTypeOf(s))!.study;
export const blockLabel = (t: TimeBlockType) => BLOCK_TYPES.find((b) => b.value === t)?.label ?? 'Block';

const PERSONAL_CALENDAR: Record<PersonalSchedule['category'], BuiltInCalendarKey> = {
  work: 'work',
  military: 'military',
  clinical: 'clinical',
  exercise: 'personal',
  rest: 'personal',
  personal: 'personal',
  family: 'personal',
  commute: 'personal',
  appointment: 'appointment',
  other: 'personal',
};

/* ───────────────────────── Occurrences ───────────────────────── */

export type OccKind = 'event' | 'class' | 'clinical' | 'commitment' | 'block' | 'assignment' | 'target' | 'exam' | 'term' | 'break' | 'session';

export interface Occ {
  /** Unique within a range: "<table>:<id>@<date>" for repeating items. */
  key: string;
  kind: OccKind;
  calendar: string;
  title: string;
  start: Date;
  /** Exclusive end. All-day items end at midnight after their last day. Deadlines end when they start. */
  end: Date;
  allDay: boolean;
  /** A moment rather than a span (deadlines and targets). */
  point?: boolean;
  courseId?: string | null;
  location?: string;
  url?: string;
  source: { table: string; id: string; date?: ISODate };
  recurring: boolean;
  /** Fixed commitments are never suggested to move. */
  fixed: boolean;
  cancelled?: boolean;
  /** "Moved for this day", "Extra session"… */
  changed?: string;
  done?: boolean;
  travelMinutes?: number | null;
  prepMinutes?: number | null;
  reminderOffsets?: number[];
  /** Assignment details shown on the calendar card. */
  assignment?: { progress: number | null; priority: string; status: string; remainingMinutes: number | null; dueAt: string | null; targetAt: string | null };
  blockType?: TimeBlockType;
  /** Study-type block (counts toward study time). */
  study?: boolean;
  /** Planned and actual minutes for blocks. */
  plannedMinutes?: number;
  actualMinutes?: number | null;
  status?: string;
  examType?: string;
  arrival?: string | null;
}

export interface CalendarData {
  courses: Course[];
  terms: Term[];
  instructors?: Instructor[];
  classSchedules: ClassSchedule[];
  personalSchedules: PersonalSchedule[];
  exceptions: ScheduleException[];
  events: CalendarEvent[];
  sessions: StudySession[];
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  exams: Exam[];
  learningItems?: LearningItem[];
  rotations?: ClinicalRotation[];
}

const MIN = 60000;
const atLocal = (day: Date, from: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), from.getHours(), from.getMinutes(), from.getSeconds());
const overlaps = (s: Date, e: Date, from: Date, to: Date) => (e.getTime() === s.getTime() ? s >= from && s < to : e > from && s < to);

/** Every date (YYYY-MM-DD) inside [first, last], inclusive. */
export function datesBetween(first: ISODate, last: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = parseDateKey(first), end = parseDateKey(last); d <= end && out.length < 3700; d = addDays(d, 1)) out.push(dateKey(d));
  return out;
}

/** Original start dates of a repeating event inside [from, to), honouring until and count. */
export function recurrenceDates(startDay: Date, rec: EventRecurrence, from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const first = startOfDay(startDay);
  const until = rec.until ? parseDateKey(rec.until) : null;
  const days = rec.daysOfWeek && rec.daysOfWeek.length ? rec.daysOfWeek : [first.getDay()];
  let n = 0;
  const weekStart = addDays(first, -first.getDay());
  for (let d = first, i = 0; i < 20000; d = addDays(d, 1), i++) {
    if (until && d > until) break;
    if (d >= to) break;
    let hit = false;
    switch (rec.frequency) {
      case 'daily':
        hit = true;
        break;
      case 'weekly':
        hit = days.includes(d.getDay() as never);
        break;
      case 'biweekly': {
        const wk = Math.floor(Math.round((startOfDay(d).getTime() - weekStart.getTime()) / 864e5) / 7);
        hit = wk % 2 === 0 && days.includes(d.getDay() as never);
        break;
      }
      case 'monthly':
        hit = d.getDate() === first.getDate();
        break;
      case 'yearly':
        hit = d.getDate() === first.getDate() && d.getMonth() === first.getMonth();
        break;
    }
    if (!hit) continue;
    n++;
    if (rec.count && n > rec.count) break;
    if (d >= startOfDay(from)) out.push(d);
  }
  return out;
}

/** Concrete occurrences of a calendar event (one, or many for a repeating one) overlapping [from, to). */
export function eventOccurrences(ev: CalendarEvent, from: Date, to: Date): { start: Date; end: Date; date: ISODate; cancelled: boolean; changed?: string; title: string; location?: string; notes?: string }[] {
  const s0 = new Date(ev.startsAt);
  const allDay = ev.allDay === 1;
  // All-day ends are stored as the last day (inclusive); timed ends are exact.
  const e0 = allDay ? addDays(startOfDay(ev.endsAt ? new Date(ev.endsAt) : s0), 1) : ev.endsAt ? new Date(ev.endsAt) : new Date(s0.getTime() + 60 * MIN);
  const durMs = Math.max(0, e0.getTime() - (allDay ? startOfDay(s0) : s0).getTime());
  const out: ReturnType<typeof eventOccurrences> = [];
  const push = (origDay: Date) => {
    const date = dateKey(origDay);
    const o = ev.overrides?.[date];
    let start = allDay ? startOfDay(origDay) : atLocal(origDay, s0);
    let end = allDay ? addDays(startOfDay(origDay), Math.max(1, Math.round(durMs / 864e5))) : new Date(start.getTime() + durMs);
    if (o?.startsAt) {
      start = allDay ? startOfDay(new Date(o.startsAt)) : new Date(o.startsAt);
      end = o.endsAt ? (allDay ? addDays(startOfDay(new Date(o.endsAt)), 1) : new Date(o.endsAt)) : new Date(start.getTime() + durMs);
    }
    if (!overlaps(start, end, from, to)) return;
    out.push({ start, end, date, cancelled: !!o?.cancelled || ev.cancelled === 1, changed: o?.startsAt ? 'Moved for this day' : o?.cancelled ? 'Cancelled for this day' : undefined, title: o?.title ?? ev.title, location: o?.location ?? ev.location, notes: o?.notes ?? ev.notes });
  };
  if (!ev.recurrence) {
    push(startOfDay(s0));
    return out;
  }
  // Look a month either side so occurrences moved into (or out of) the range are caught.
  for (const d of recurrenceDates(s0, ev.recurrence, addDays(from, -31), addDays(to, 31))) push(d);
  return out;
}

/** Dates inside breaks and school holidays — classes skip these. */
export function noClassDates(terms: Term[], events: CalendarEvent[]): Set<ISODate> {
  const out = new Set<ISODate>();
  for (const t of terms) for (const b of t.breaks ?? []) if (b.startDate && b.endDate && b.endDate >= b.startDate) for (const d of datesBetween(b.startDate, b.endDate)) out.add(d);
  for (const ev of events) {
    if (ev.archived || ev.category !== 'holiday' || ev.cancelled === 1) continue;
    const first = dateKey(new Date(ev.startsAt));
    const last = ev.endsAt ? dateKey(new Date(ev.endsAt)) : first;
    if (ev.allDay === 1 && !ev.recurrence) for (const d of datesBetween(first, last < first ? first : last)) out.add(d);
  }
  return out;
}

/** Holidays relevant to one course: its own term's breaks plus every holiday event. */
export function noClassDatesFor(course: Course | undefined, terms: Term[], events: CalendarEvent[]) {
  const t = terms.filter((x) => x.id === course?.termId);
  return noClassDates(t, events);
}

const meetingLabel: Record<ClassSchedule['meetingType'], string> = {
  lecture: 'Lecture',
  lab: 'Lab',
  clinical: 'Clinical',
  seminar: 'Seminar',
  online_live: 'Live online',
  office_hours: 'Office hours',
  other: 'Class',
};
export const meetingTypeLabel = (t: ClassSchedule['meetingType']) => meetingLabel[t];

export const courseLabel = (c?: Pick<Course, 'code' | 'title'> | null) => (c ? `${c.code}${c.title ? ` · ${c.title}` : ''}` : 'Class');

interface Repeating {
  table: 'classSchedules' | 'personalSchedules' | 'clinicalRotations';
  id: string;
  recurrence: Recurrence;
  skip?: Set<ISODate>;
}

/** Occurrences of a weekly pattern, minus skipped dates, with one-day changes applied. */
export function patternOccurrences(p: Repeating, exceptions: ScheduleException[], from: Date, to: Date) {
  const ex = exceptions.filter((e) => e.archived === 0 && e.targetTable === p.table && e.targetId === p.id);
  const out: { start: Date; end: Date; date: ISODate; cancelled: boolean; skipped: boolean; changed?: string; exceptionId?: string }[] = [];
  for (const occ of expandRecurrence(p.recurrence, from, to)) {
    const date = dateKey(occ.start);
    const change = ex.find((e) => e.date === date && e.change !== 'added');
    if (change?.change === 'moved') continue;
    if (p.skip?.has(date) && !change) {
      out.push({ ...occ, date, cancelled: true, skipped: true, changed: 'No class — break or holiday' });
      continue;
    }
    out.push({ ...occ, date, cancelled: change?.change === 'cancelled', skipped: false, changed: change?.change === 'cancelled' ? change.note || 'Cancelled for this day' : undefined, exceptionId: change?.id });
  }
  for (const e of ex) {
    if ((e.change !== 'moved' && e.change !== 'added') || !e.newStart) continue;
    const start = new Date(e.newStart);
    const end = e.newEnd ? new Date(e.newEnd) : new Date(start.getTime() + 60 * MIN);
    if (!overlaps(start, end, from, to)) continue;
    out.push({ start, end, date: e.date, cancelled: false, skipped: false, changed: e.note || (e.change === 'moved' ? 'Moved for this day' : 'Extra session'), exceptionId: e.id });
  }
  return out;
}

/** How many sessions a class pattern produces within its dates, and how many fall on breaks/holidays. */
export function classSessionCount(cs: Pick<ClassSchedule, 'recurrence' | 'skipBreaks'>, skip: Set<ISODate>) {
  const r = cs.recurrence;
  if (!r.startDate || !r.endDate) return null;
  const all = expandRecurrence(r, parseDateKey(r.startDate), addDays(parseDateKey(r.endDate), 1));
  const skipped = cs.skipBreaks === 0 ? 0 : all.filter((o) => skip.has(dateKey(o.start))).length;
  return { total: all.length - skipped, skipped };
}

export interface CollectOptions {
  /** Include finished assignments and completed/skipped blocks. */
  showDone?: boolean;
  /** Include cancelled and skipped occurrences (shown struck through). */
  showCancelled?: boolean;
}

/** Everything on the calendar overlapping [from, to). */
export function collectOccurrences(data: CalendarData, from: Date, to: Date, opts: CollectOptions = {}): Occ[] {
  const out: Occ[] = [];
  const courses = new Map(data.courses.map((c) => [c.id, c]));
  const live = <T extends { archived: 0 | 1 }>(rows: T[] | undefined) => (rows ?? []).filter((r) => r.archived === 0);
  const events = live(data.events);
  const holidaysAll = noClassDates([], events);

  for (const cs of live(data.classSchedules)) {
    const course = courses.get(cs.courseId);
    if (!course || course.archived) continue;
    const skip = cs.skipBreaks === 0 ? new Set<ISODate>() : new Set([...noClassDatesFor(course, data.terms, []), ...holidaysAll]);
    const room = [cs.building, cs.room].filter(Boolean).join(' ') || cs.location;
    const isLab = cs.meetingType === 'lab';
    for (const o of patternOccurrences({ table: 'classSchedules', id: cs.id, recurrence: cs.recurrence, skip }, data.exceptions, from, to)) {
      if (o.cancelled && !opts.showCancelled) continue;
      out.push({
        key: `classSchedules:${cs.id}@${o.date}${o.exceptionId ? `:${o.exceptionId}` : ''}`,
        kind: 'class',
        calendar: isLab ? 'lab' : cs.meetingType === 'clinical' ? 'clinical' : 'class',
        title: `${course.code}${cs.meetingType !== 'lecture' ? ` ${meetingLabel[cs.meetingType]}` : ''}${course.title ? ` · ${course.title}` : ''}`,
        start: o.start,
        end: o.end,
        allDay: false,
        courseId: cs.courseId,
        location: room,
        url: cs.meetingUrl,
        source: { table: 'classSchedules', id: cs.id, date: o.date },
        recurring: true,
        fixed: true,
        cancelled: o.cancelled,
        changed: o.changed,
        travelMinutes: cs.travelMinutes,
        prepMinutes: cs.prepMinutes,
        reminderOffsets: cs.reminderOffsets,
      });
    }
  }

  for (const p of live(data.personalSchedules)) {
    for (const o of patternOccurrences({ table: 'personalSchedules', id: p.id, recurrence: p.recurrence }, data.exceptions, from, to)) {
      if (o.cancelled && !opts.showCancelled) continue;
      out.push({
        key: `personalSchedules:${p.id}@${o.date}${o.exceptionId ? `:${o.exceptionId}` : ''}`,
        kind: 'commitment',
        calendar: PERSONAL_CALENDAR[p.category],
        title: p.title,
        start: o.start,
        end: o.end,
        allDay: false,
        location: p.location,
        source: { table: 'personalSchedules', id: p.id, date: o.date },
        recurring: true,
        fixed: p.flexibility === 'fixed',
        cancelled: o.cancelled,
        changed: o.changed,
      });
    }
  }

  for (const r of live(data.rotations)) {
    for (const o of patternOccurrences({ table: 'clinicalRotations', id: r.id, recurrence: r.schedule }, data.exceptions, from, to)) {
      if (o.cancelled && !opts.showCancelled) continue;
      out.push({
        key: `clinicalRotations:${r.id}@${o.date}${o.exceptionId ? `:${o.exceptionId}` : ''}`,
        kind: 'clinical',
        calendar: 'clinical',
        title: `${r.title}${r.facility ? ` · ${r.facility}` : ''}`,
        start: o.start,
        end: o.end,
        allDay: false,
        courseId: r.courseId,
        location: [r.facility, r.unit].filter(Boolean).join(', '),
        source: { table: 'clinicalRotations', id: r.id, date: o.date },
        recurring: true,
        fixed: true,
        cancelled: o.cancelled,
        changed: o.changed,
        travelMinutes: r.travelMinutes,
        arrival: r.arrivalTime ?? null,
        reminderOffsets: r.reminderOffsets,
      });
    }
  }

  for (const ev of events) {
    for (const o of eventOccurrences(ev, from, to)) {
      if (o.cancelled && !opts.showCancelled) continue;
      out.push({
        key: ev.recurrence ? `calendarEvents:${ev.id}@${o.date}` : `calendarEvents:${ev.id}`,
        kind: 'event',
        calendar: eventCalendarKey(ev),
        title: o.title,
        start: o.start,
        end: o.end,
        allDay: ev.allDay === 1,
        courseId: ev.courseId,
        location: o.location,
        url: ev.meetingUrl,
        source: { table: 'calendarEvents', id: ev.id, date: ev.recurrence ? o.date : undefined },
        recurring: !!ev.recurrence,
        fixed: !['study', 'personal', 'exercise', 'rest'].includes(ev.category),
        cancelled: o.cancelled,
        changed: o.changed,
        reminderOffsets: ev.reminderOffsets,
      });
    }
  }

  for (const li of live(data.learningItems)) {
    if ((li.kind !== 'seminar' && li.kind !== 'lecture') || !li.startsAt) continue;
    const start = new Date(li.startsAt);
    const end = new Date(start.getTime() + (li.durationMinutes ?? 60) * MIN);
    if (!overlaps(start, end, from, to)) continue;
    if (li.done === 1 && !opts.showDone) continue;
    out.push({ key: `learningItems:${li.id}`, kind: 'session', calendar: 'class', title: li.title, start, end, allDay: false, courseId: li.courseId, source: { table: 'learningItems', id: li.id }, recurring: false, fixed: true, done: li.done === 1 });
  }

  for (const s of live(data.sessions)) {
    if (!s.plannedStart) continue;
    if ((s.status === 'completed' || s.status === 'skipped') && !opts.showDone) continue;
    const start = new Date(s.plannedStart);
    const end = s.plannedEnd ? new Date(s.plannedEnd) : new Date(start.getTime() + 50 * MIN);
    if (!overlaps(start, end, from, to)) continue;
    const bt = blockTypeOf(s);
    out.push({
      key: `studySessions:${s.id}`,
      kind: 'block',
      calendar: 'study',
      title: s.title,
      start,
      end,
      allDay: false,
      courseId: s.courseId,
      location: s.location,
      source: { table: 'studySessions', id: s.id },
      recurring: false,
      fixed: false,
      done: s.status === 'completed',
      cancelled: s.status === 'skipped',
      blockType: bt,
      study: isStudyBlock(s),
      plannedMinutes: Math.round((end.getTime() - start.getTime()) / MIN),
      actualMinutes: s.actualMinutes ?? null,
      status: s.status,
      reminderOffsets: s.reminderOffsets,
    });
  }

  for (const a of live(data.assignments)) {
    if (a.inbox === 1 && !a.dueAt) continue;
    const done = isDone(a);
    if (done && !opts.showDone) continue;
    const steps = data.steps.filter((s) => s.assignmentId === a.id && s.archived === 0);
    const rem = remainingWork(a, steps);
    const info = {
      progress: assignmentProgress(a, steps),
      priority: a.priorityOverride ?? a.priority,
      status: a.status,
      remainingMinutes: rem.minutes,
      dueAt: a.dueAt ?? null,
      targetAt: a.targetAt ?? null,
    };
    if (a.dueAt) {
      const due = new Date(a.dueAt);
      if (due >= from && due < to)
        out.push({ key: `assignments:${a.id}`, kind: 'assignment', calendar: 'deadline', title: a.title, start: due, end: due, point: true, allDay: false, courseId: a.courseId, source: { table: 'assignments', id: a.id }, recurring: false, fixed: true, done, assignment: info });
    }
    if (a.targetAt && !done) {
      const t = new Date(a.targetAt);
      if (t >= from && t < to)
        out.push({ key: `assignments:${a.id}:target`, kind: 'target', calendar: 'deadline', title: `Your target: ${a.title}`, start: t, end: t, point: true, allDay: false, courseId: a.courseId, source: { table: 'assignments', id: a.id }, recurring: false, fixed: false, assignment: info });
    }
  }

  for (const e of live(data.exams)) {
    if (!e.startsAt || e.status === 'cancelled') continue;
    if (e.status === 'completed' && !opts.showDone) continue;
    const start = new Date(e.startsAt);
    const end = new Date(start.getTime() + (e.durationMinutes ?? 60) * MIN);
    if (!overlaps(start, end, from, to)) continue;
    out.push({ key: `exams:${e.id}`, kind: 'exam', calendar: 'exam', title: e.title, start, end, allDay: false, courseId: e.courseId, location: e.location, source: { table: 'exams', id: e.id }, recurring: false, fixed: true, done: e.status === 'completed', examType: e.examType });
  }

  for (const t of live(data.terms)) {
    for (const k of termDates(t)) {
      const start = parseDateKey(k.date);
      const end = addDays(start, 1);
      if (!overlaps(start, end, from, to)) continue;
      out.push({ key: `terms:${t.id}:${k.label}`, kind: 'term', calendar: 'registration', title: `${t.name}: ${k.label}`, start, end, allDay: true, source: { table: 'terms', id: t.id }, recurring: false, fixed: true });
    }
    for (const b of t.breaks ?? []) {
      if (!b.startDate || !b.endDate || b.endDate < b.startDate) continue;
      const start = parseDateKey(b.startDate);
      const end = addDays(parseDateKey(b.endDate), 1);
      if (!overlaps(start, end, from, to)) continue;
      out.push({ key: `terms:${t.id}:break:${b.id}`, kind: 'break', calendar: 'holiday', title: `${b.name || 'Break'} (${t.name})`, start, end, allDay: true, source: { table: 'terms', id: t.id }, recurring: false, fixed: true });
    }
  }

  return sortOccurrences(out);
}

export function termDates(t: Term): { label: string; date: ISODate }[] {
  const out: { label: string; date: ISODate }[] = [];
  const add = (label: string, d?: string | null) => d && out.push({ label, date: d });
  add('Term starts', t.startDate);
  add('Term ends', t.endDate);
  add('Registration opens', t.registrationOpens);
  add('Registration closes', t.registrationCloses);
  add('Add/drop deadline', t.addDropDeadline);
  add('Tuition due', t.tuitionDeadline);
  add('Last day to withdraw', t.withdrawalDeadline);
  return out;
}

export const sortOccurrences = (rows: Occ[]) => rows.sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title));

export interface OccFilter {
  hidden: string[];
  courseId?: string | null;
  q?: string;
}

/** Hidden calendars, course and text search. */
export function filterOccurrences(rows: Occ[], f: OccFilter): Occ[] {
  const q = f.q?.trim().toLowerCase();
  return rows.filter((o) => !f.hidden.includes(o.calendar) && (!f.courseId || o.courseId === f.courseId) && (!q || `${o.title} ${o.location ?? ''}`.toLowerCase().includes(q)));
}

/** Items on one day (all-day items spanning it included). */
export const onDay = (rows: Occ[], day: Date) => {
  const d0 = startOfDay(day);
  const d1 = addDays(d0, 1);
  return rows.filter((o) => overlaps(o.start, o.end, d0, d1));
};

/** Side-by-side columns for overlapping timed items in a day view. */
export function layoutDay(rows: Occ[]): { occ: Occ; col: number; cols: number }[] {
  const timed = rows.filter((o) => !o.allDay).sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
  const out: { occ: Occ; col: number; cols: number }[] = [];
  let cluster: { occ: Occ; col: number; cols: number }[] = [];
  let clusterEnd = 0;
  const colEnds: number[] = [];
  const flush = () => {
    const n = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) c.cols = n;
    out.push(...cluster);
    cluster = [];
    colEnds.length = 0;
  };
  for (const occ of timed) {
    const s = occ.start.getTime();
    const e = Math.max(occ.end.getTime(), s + 20 * MIN);
    if (cluster.length && s >= clusterEnd) flush();
    let col = colEnds.findIndex((ce) => ce <= s);
    if (col === -1) col = colEnds.length;
    colEnds[col] = e;
    cluster.push({ occ, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, e);
  }
  flush();
  return out;
}

/* ───────────────────────── Ranges ───────────────────────── */

export function viewRange(view: string, anchor: Date, weekStartsOn: 0 | 1): { from: Date; to: Date } {
  const a = startOfDay(anchor);
  switch (view) {
    case 'day':
      return { from: a, to: addDays(a, 1) };
    case 'week': {
      const s = addDays(a, -((a.getDay() - weekStartsOn + 7) % 7));
      return { from: s, to: addDays(s, 7) };
    }
    case 'month': {
      const first = new Date(a.getFullYear(), a.getMonth(), 1);
      const s = addDays(first, -((first.getDay() - weekStartsOn + 7) % 7));
      const last = new Date(a.getFullYear(), a.getMonth() + 1, 0);
      const e = addDays(last, 7 - (((last.getDay() - weekStartsOn + 7) % 7) + 1) + 1);
      return { from: s, to: e };
    }
    case 'year':
      return { from: new Date(a.getFullYear(), 0, 1), to: new Date(a.getFullYear() + 1, 0, 1) };
    case 'agenda':
      return { from: a, to: addDays(a, 30) };
    default:
      return { from: a, to: addDays(a, 1) };
  }
}

/** Move the anchor one view-length forward or back. */
export function shiftAnchor(view: string, anchor: Date, dir: -1 | 1): Date {
  const a = startOfDay(anchor);
  switch (view) {
    case 'day':
      return addDays(a, dir);
    case 'week':
      return addDays(a, 7 * dir);
    case 'month':
      return new Date(a.getFullYear(), a.getMonth() + dir, Math.min(a.getDate(), 28));
    case 'year':
      return new Date(a.getFullYear() + dir, a.getMonth(), Math.min(a.getDate(), 28));
    case 'agenda':
      return addDays(a, 30 * dir);
    default:
      return addDays(a, 7 * dir);
  }
}

/** Combine a local date and "HH:MM" into a Date. */
export function atTime(date: ISODate, hhmm: string): Date {
  const d = parseDateKey(date);
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}
export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Round to the nearest step in minutes. */
export const snap = (d: Date, step = 15) => new Date(Math.round(d.getTime() / (step * MIN)) * step * MIN);
