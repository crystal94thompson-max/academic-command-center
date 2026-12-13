import { addDays, dateKey, parseDateKey } from '../lib/academics';
import { findDuplicateEvent, normalize } from '../lib/courses';
import type { IcsEvent } from '../lib/ics';
import { looksLikePatientInfo } from '../lib/scheduling';
import { DuplicateError } from './actions';
import { ValidationError } from './assignmentActions';
import { db } from './database';
import { createRecord, deleteRecord, newId, nowISO, updateRecord } from './repository';
import type {
  CalendarEvent,
  ClassFormat,
  ClassSchedule,
  ClinicalRotation,
  EventCategory,
  EventOverride,
  EventRecurrence,
  ID,
  ISODate,
  PersonalSchedule,
  Recurrence,
  ScheduleException,
  StudySession,
  TimeBlockType,
  WeeklyGoal,
} from './schema';

/**
 * Phase 5 writes: calendar events, repeating-event edits, time blocks, class
 * patterns, clinical rotations and hours, calendars, .ics import and weekly
 * plans. Official assignment deadlines are never changed here — that only
 * happens through updateAssignment after you confirm it.
 */

const MIN = 60000;
const isTime = (s: string | undefined | null) => !!s && /^\d{2}:\d{2}$/.test(s);
const isDate = (s: string | undefined | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const validOffsets = (o?: number[]) => [...new Set((o ?? []).filter((n) => Number.isFinite(n) && n >= 0 && n <= 60 * 24 * 30))].sort((a, b) => b - a);

/* ───────────────────────── Calendar events ───────────────────────── */

export interface EventInput {
  title: string;
  category: EventCategory;
  calendarId?: ID | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  courseId?: ID | null;
  location?: string;
  meetingUrl?: string;
  notes?: string;
  recurrence?: EventRecurrence | null;
  reminderOffsets?: number[];
  timeZone?: string;
}

export function validateEvent(v: Partial<EventInput>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.title?.trim()) e.title = 'Give the event a title.';
  else if (v.title.trim().length > 200) e.title = 'Keep the title under 200 characters.';
  const s = v.startsAt ? new Date(v.startsAt) : null;
  if (!s || Number.isNaN(s.getTime())) e.startsAt = 'Add a valid start.';
  if (s && v.endsAt) {
    const en = new Date(v.endsAt);
    if (Number.isNaN(en.getTime())) e.endsAt = 'Add a valid end.';
    else if (v.allDay ? dateKey(en) < dateKey(s) : en <= s) e.endsAt = v.allDay ? 'The last day cannot be before the first day.' : 'The end needs to be after the start.';
    else if (!v.allDay && en.getTime() - s.getTime() > 7 * 864e5) e.endsAt = 'A timed event can last at most a week. Use all-day for longer spans.';
  }
  const r = v.recurrence;
  if (r) {
    if ((r.frequency === 'weekly' || r.frequency === 'biweekly') && r.daysOfWeek && r.daysOfWeek.length === 0) e.recurrence = 'Pick at least one day.';
    if (r.until && s && r.until < dateKey(s)) e.until = 'The repeat cannot end before the first date.';
    if (r.count != null && (!Number.isInteger(r.count) || r.count < 1 || r.count > 1000)) e.count = 'Use a whole number from 1 to 1000.';
  }
  return e;
}

export async function saveEvent(input: EventInput, id?: ID): Promise<CalendarEvent> {
  const errors = validateEvent(input);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const data = {
    title: input.title.trim(),
    category: input.category,
    calendarId: input.calendarId ?? null,
    startsAt: new Date(input.startsAt).toISOString(),
    endsAt: input.endsAt ? new Date(input.endsAt).toISOString() : null,
    allDay: (input.allDay ? 1 : 0) as 0 | 1,
    courseId: input.courseId ?? null,
    location: input.location?.trim() || undefined,
    meetingUrl: input.meetingUrl?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    recurrence: input.recurrence ?? null,
    reminderOffsets: validOffsets(input.reminderOffsets),
    timeZone: input.timeZone,
  };
  const all = await db.calendarEvents.where('archived').equals(0).toArray();
  const dup = findDuplicateEvent(all.filter((e) => e.id !== id && e.cancelled !== 1), { title: data.title, startsAt: data.startsAt });
  if (dup) throw new DuplicateError(`“${dup.title}” is already on your calendar at that time. Nothing was saved.`, dup.id);
  if (id) {
    await updateRecord('calendarEvents', id, data);
    return (await db.calendarEvents.get(id))!;
  }
  return createRecord('calendarEvents', data);
}

export type EditScope = 'this' | 'future' | 'all';

export interface OccurrencePatch {
  /** New start / end of the occurrence being edited. */
  startsAt?: string;
  endsAt?: string | null;
  title?: string;
  location?: string;
  notes?: string;
}

/**
 * Changes one occurrence, this and later ones, or the whole series of a
 * repeating event. `date` is the occurrence's original date.
 */
export async function editRecurring(eventId: ID, date: ISODate, patch: OccurrencePatch, scope: EditScope): Promise<ID> {
  const ev = await db.calendarEvents.get(eventId);
  if (!ev) throw new Error('That event no longer exists.');
  if (patch.startsAt && patch.endsAt) {
    const errs = validateEvent({ title: patch.title ?? ev.title, startsAt: patch.startsAt, endsAt: patch.endsAt, allDay: ev.allDay === 1 });
    if (Object.keys(errs).length) throw new ValidationError(errs);
  }
  if (!ev.recurrence) {
    await updateRecord('calendarEvents', eventId, clean({ startsAt: patch.startsAt, endsAt: patch.endsAt, title: patch.title?.trim(), location: patch.location, notes: patch.notes }));
    return eventId;
  }
  const s0 = new Date(ev.startsAt);
  const origStart = new Date(parseDateKey(date).setHours(s0.getHours(), s0.getMinutes(), 0, 0));
  const durMs = ev.endsAt ? new Date(ev.endsAt).getTime() - s0.getTime() : 60 * MIN;
  const firstDate = dateKey(s0);

  if (scope === 'this') {
    const prev = ev.overrides?.[date] ?? {};
    const o: EventOverride = { ...prev, ...clean({ startsAt: patch.startsAt, endsAt: patch.endsAt, title: patch.title?.trim(), location: patch.location, notes: patch.notes }) };
    await updateRecord('calendarEvents', eventId, { overrides: { ...(ev.overrides ?? {}), [date]: o } });
    return eventId;
  }

  // Time change expressed as a shift from the occurrence's original start.
  const delta = patch.startsAt ? new Date(patch.startsAt).getTime() - origStart.getTime() : 0;
  const newDur = patch.startsAt && patch.endsAt ? new Date(patch.endsAt).getTime() - new Date(patch.startsAt).getTime() : durMs;
  const shifted = (base: Date) => new Date(base.getTime() + delta);
  const textPatch = clean({ title: patch.title?.trim(), location: patch.location, notes: patch.notes });

  if (scope === 'all' || date <= firstDate) {
    const ns = shifted(s0);
    await updateRecord('calendarEvents', eventId, { ...textPatch, startsAt: ns.toISOString(), endsAt: ev.endsAt || patch.endsAt ? new Date(ns.getTime() + newDur).toISOString() : null });
    return eventId;
  }

  // This and following: end the old series the day before, start a new one here.
  return db.transaction('rw', db.calendarEvents, async () => {
    const before: Record<string, EventOverride> = {};
    const after: Record<string, EventOverride> = {};
    for (const [k, v] of Object.entries(ev.overrides ?? {})) (k < date ? before : after)[k] = v;
    const until = dateKey(addDays(parseDateKey(date), -1));
    await updateRecord('calendarEvents', eventId, { recurrence: { ...ev.recurrence!, until, count: null }, overrides: before });
    const ns = shifted(origStart);
    const created = await createRecord('calendarEvents', {
      ...strip(ev),
      ...textPatch,
      startsAt: ns.toISOString(),
      endsAt: ev.endsAt || patch.endsAt ? new Date(ns.getTime() + newDur).toISOString() : null,
      recurrence: { ...ev.recurrence!, count: null },
      overrides: after,
      icsKey: null,
    });
    return created.id;
  });
}

/** Cancel (or bring back) one occurrence of a repeating event. */
export async function setOccurrenceCancelled(eventId: ID, date: ISODate, cancelled: boolean) {
  const ev = await db.calendarEvents.get(eventId);
  if (!ev) throw new Error('That event no longer exists.');
  const o: EventOverride = { ...(ev.overrides?.[date] ?? {}), cancelled };
  if (!cancelled) delete o.cancelled;
  const overrides = { ...(ev.overrides ?? {}), [date]: o };
  if (Object.keys(o).length === 0) delete overrides[date];
  await updateRecord('calendarEvents', eventId, { overrides });
}

/** Undo every change to one occurrence. */
export async function resetOccurrence(eventId: ID, date: ISODate) {
  const ev = await db.calendarEvents.get(eventId);
  if (!ev) return;
  const overrides = { ...(ev.overrides ?? {}) };
  delete overrides[date];
  await updateRecord('calendarEvents', eventId, { overrides });
}

export const setEventCancelled = (id: ID, cancelled: boolean) => updateRecord('calendarEvents', id, { cancelled: cancelled ? 1 : 0 });

/** A copy one week later (or at a chosen start), so it never lands on top of the original. */
export async function duplicateEvent(id: ID, startsAt?: string): Promise<CalendarEvent> {
  const ev = await db.calendarEvents.get(id);
  if (!ev) throw new Error('That event no longer exists.');
  const s = startsAt ? new Date(startsAt) : addDays(new Date(ev.startsAt), 7);
  const shift = s.getTime() - new Date(ev.startsAt).getTime();
  return createRecord('calendarEvents', {
    ...strip(ev),
    title: ev.title,
    startsAt: s.toISOString(),
    endsAt: ev.endsAt ? new Date(new Date(ev.endsAt).getTime() + shift).toISOString() : null,
    overrides: {},
    cancelled: 0,
    icsKey: null,
    recurrence: ev.recurrence ? { ...ev.recurrence, until: ev.recurrence.until ? dateKey(new Date(parseDateKey(ev.recurrence.until).getTime() + shift)) : null } : null,
  });
}

export const deleteEvent = (id: ID) => deleteRecord('calendarEvents', id);

/** Move or resize a one-off event. Repeating events go through editRecurring. */
export async function moveEvent(id: ID, startsAt: Date, endsAt: Date | null) {
  const ev = await db.calendarEvents.get(id);
  if (!ev) throw new Error('That event no longer exists.');
  if (ev.allDay === 1) {
    const days = Math.round((startOfLocal(startsAt).getTime() - startOfLocal(new Date(ev.startsAt)).getTime()) / 864e5);
    await updateRecord('calendarEvents', id, { startsAt: addDays(new Date(ev.startsAt), days).toISOString(), endsAt: ev.endsAt ? addDays(new Date(ev.endsAt), days).toISOString() : null });
    return;
  }
  const errs = validateEvent({ title: ev.title, startsAt: startsAt.toISOString(), endsAt: endsAt?.toISOString() ?? null, allDay: false });
  if (Object.keys(errs).length) throw new ValidationError(errs);
  await updateRecord('calendarEvents', id, { startsAt: startsAt.toISOString(), endsAt: endsAt ? endsAt.toISOString() : null });
}

const startOfLocal = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/* ───────────────────────── Time blocks (study sessions) ───────────────────────── */

export interface BlockInput {
  title: string;
  blockType: TimeBlockType;
  start: string;
  end: string;
  courseId?: ID | null;
  assignmentId?: ID | null;
  examId?: ID | null;
  conceptId?: ID | null;
  location?: string;
  notes?: string;
  reminderOffsets?: number[];
}

export function validateBlock(v: Partial<BlockInput>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.title?.trim()) e.title = 'Give the block a title.';
  const s = v.start ? new Date(v.start) : null;
  const en = v.end ? new Date(v.end) : null;
  if (!s || Number.isNaN(s.getTime())) e.start = 'Add a start time.';
  if (!en || Number.isNaN(en.getTime())) e.end = 'Add an end time.';
  else if (s && en <= s) e.end = 'The end needs to be after the start.';
  else if (s && en.getTime() - s.getTime() > 12 * 3600000) e.end = 'A block can be at most 12 hours.';
  return e;
}

export async function saveBlock(input: BlockInput, id?: ID): Promise<StudySession> {
  const errors = validateBlock(input);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const data = {
    title: input.title.trim(),
    blockType: input.blockType,
    plannedStart: new Date(input.start).toISOString(),
    plannedEnd: new Date(input.end).toISOString(),
    courseId: input.courseId ?? null,
    assignmentId: input.assignmentId ?? null,
    examId: input.examId ?? null,
    conceptId: input.conceptId ?? null,
    location: input.location?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    reminderOffsets: validOffsets(input.reminderOffsets),
  };
  if (id) {
    const cur = await db.studySessions.get(id);
    if (!cur) throw new Error('That block no longer exists.');
    const moved = cur.plannedStart && new Date(cur.plannedStart).getTime() !== new Date(data.plannedStart).getTime();
    await updateRecord('studySessions', id, { ...data, rescheduledCount: (cur.rescheduledCount ?? 0) + (moved ? 1 : 0) });
    return (await db.studySessions.get(id))!;
  }
  return createRecord('studySessions', { ...data, status: 'planned', method: 'deep_work' });
}

/** Reschedule a block. Never touches the linked assignment's official deadline. */
export async function moveBlock(id: ID, start: Date, end: Date) {
  const cur = await db.studySessions.get(id);
  if (!cur) throw new Error('That block no longer exists.');
  const errors = validateBlock({ title: cur.title, start: start.toISOString(), end: end.toISOString() });
  if (Object.keys(errors).length) throw new ValidationError(errors);
  await updateRecord('studySessions', id, { plannedStart: start.toISOString(), plannedEnd: end.toISOString(), rescheduledCount: (cur.rescheduledCount ?? 0) + 1, status: cur.status === 'skipped' ? 'planned' : cur.status });
}

export async function completeBlock(id: ID, actualMinutes: number | null) {
  const cur = await db.studySessions.get(id);
  if (!cur) throw new Error('That block no longer exists.');
  const planned = cur.plannedStart && cur.plannedEnd ? Math.round((new Date(cur.plannedEnd).getTime() - new Date(cur.plannedStart).getTime()) / MIN) : null;
  const m = actualMinutes ?? planned;
  if (m != null && (m < 0 || m > 24 * 60)) throw new ValidationError({ actualMinutes: 'Use a number of minutes between 0 and 1440.' });
  await updateRecord('studySessions', id, { status: 'completed', actualMinutes: m });
}

export const skipBlock = (id: ID) => updateRecord('studySessions', id, { status: 'skipped' });
export const reopenBlock = (id: ID) => updateRecord('studySessions', id, { status: 'planned' });

export async function acceptSuggestions(list: { title: string; start: Date; end: Date; assignmentId: ID | null; examId: ID | null; courseId: ID | null; blockType: TimeBlockType }[]): Promise<number> {
  return db.transaction('rw', db.studySessions, async () => {
    for (const s of list)
      await createRecord('studySessions', {
        title: s.title,
        blockType: s.blockType,
        plannedStart: s.start.toISOString(),
        plannedEnd: s.end.toISOString(),
        assignmentId: s.assignmentId,
        examId: s.examId,
        courseId: s.courseId,
        status: 'planned',
        method: 'deep_work',
      });
    return list.length;
  });
}

/* ───────────────────────── Repeating patterns: one-day changes ───────────────────────── */

type PatternTable = ScheduleException['targetTable'];

async function replaceException(targetTable: PatternTable, targetId: ID, date: ISODate, data: Partial<ScheduleException> & Pick<ScheduleException, 'change'>) {
  return db.transaction('rw', db.scheduleExceptions, async () => {
    const existing = await db.scheduleExceptions.where('[targetTable+targetId]').equals([targetTable, targetId]).toArray();
    for (const e of existing) if (e.date === date && e.change !== 'added' && e.archived === 0) await db.scheduleExceptions.delete(e.id);
    return createRecord('scheduleExceptions', { targetTable, targetId, date, newStart: null, newEnd: null, ...data });
  });
}

export const cancelPatternDay = (t: PatternTable, id: ID, date: ISODate, note?: string) => replaceException(t, id, date, { change: 'cancelled', note: note?.trim() || undefined });

export async function movePatternDay(t: PatternTable, id: ID, date: ISODate, start: Date, end: Date, note?: string) {
  if (end <= start) throw new ValidationError({ end: 'The end needs to be after the start.' });
  return replaceException(t, id, date, { change: 'moved', newStart: start.toISOString(), newEnd: end.toISOString(), note: note?.trim() || undefined });
}

/** Remove one-day changes for a date (the session goes back to normal). */
export async function restorePatternDay(t: PatternTable, id: ID, date: ISODate) {
  const existing = await db.scheduleExceptions.where('[targetTable+targetId]').equals([t, id]).toArray();
  for (const e of existing) if (e.date === date && e.change !== 'added') await db.scheduleExceptions.delete(e.id);
}

export async function addExtraSession(t: PatternTable, id: ID, start: Date, end: Date, note?: string) {
  if (end <= start) throw new ValidationError({ end: 'The end needs to be after the start.' });
  return createRecord('scheduleExceptions', { targetTable: t, targetId: id, date: dateKey(start), change: 'added', newStart: start.toISOString(), newEnd: end.toISOString(), note: note?.trim() || undefined });
}

export const deleteException = (id: ID) => deleteRecord('scheduleExceptions', id);

/* ───────────────────────── Class schedules ───────────────────────── */

export function validatePattern(r: Partial<Recurrence>, opts: { needEnd?: boolean } = {}): Record<string, string> {
  const e: Record<string, string> = {};
  if (!r.daysOfWeek?.length) e.days = 'Pick at least one day.';
  if (!isTime(r.startTime)) e.startTime = 'Add a start time.';
  if (!isTime(r.endTime)) e.endTime = 'Add an end time.';
  else if (isTime(r.startTime) && r.endTime === r.startTime) e.endTime = 'The end needs to be different from the start.';
  if (!isDate(r.startDate)) e.startDate = 'Add the first date.';
  if (opts.needEnd && !isDate(r.endDate)) e.endDate = 'Add the last date.';
  if (r.endDate && r.startDate && r.endDate < r.startDate) e.endDate = 'The last date cannot be before the first.';
  return e;
}

export interface ClassScheduleInput {
  courseId: ID;
  meetingType: ClassSchedule['meetingType'];
  format: ClassFormat;
  recurrence: Recurrence;
  instructorId?: ID | null;
  building?: string;
  room?: string;
  meetingUrl?: string;
  materials?: string;
  travelMinutes?: number | null;
  prepMinutes?: number | null;
  notes?: string;
  reminderOffsets?: number[];
  skipBreaks: boolean;
}

export async function saveClassSchedule(input: ClassScheduleInput, id?: ID): Promise<ID> {
  const e = validatePattern(input.recurrence);
  if (!input.courseId) e.courseId = 'Pick a course.';
  if (input.meetingUrl && !/^https?:\/\//i.test(input.meetingUrl.trim())) e.meetingUrl = 'Links start with https://';
  for (const k of ['travelMinutes', 'prepMinutes'] as const) if (input[k] != null && (input[k]! < 0 || input[k]! > 600)) e[k] = 'Use minutes between 0 and 600.';
  if (Object.keys(e).length) throw new ValidationError(e);
  const data = {
    courseId: input.courseId,
    meetingType: input.meetingType,
    format: input.format,
    recurrence: { ...input.recurrence, endDate: input.recurrence.endDate || null },
    instructorId: input.instructorId ?? null,
    building: input.building?.trim() || undefined,
    room: input.room?.trim() || undefined,
    meetingUrl: input.meetingUrl?.trim() || undefined,
    materials: input.materials?.trim() || undefined,
    travelMinutes: input.travelMinutes ?? null,
    prepMinutes: input.prepMinutes ?? null,
    notes: input.notes?.trim() || undefined,
    reminderOffsets: validOffsets(input.reminderOffsets),
    skipBreaks: (input.skipBreaks ? 1 : 0) as 0 | 1,
  };
  if (id) {
    await updateRecord('classSchedules', id, data);
    return id;
  }
  const same = (await db.classSchedules.where('courseId').equals(input.courseId).toArray()).find(
    (c) => c.archived === 0 && c.recurrence.startTime === data.recurrence.startTime && [...c.recurrence.daysOfWeek].sort().join() === [...data.recurrence.daysOfWeek].sort().join() && c.meetingType === data.meetingType,
  );
  if (same) throw new DuplicateError('This course already has that meeting pattern. Nothing was added.', same.id);
  return (await createRecord('classSchedules', data)).id;
}

export interface CommitmentInput {
  title: string;
  category: PersonalSchedule['category'];
  flexibility: PersonalSchedule['flexibility'];
  recurrence: Recurrence;
  location?: string;
  notes?: string;
}

export async function saveCommitment(input: CommitmentInput, id?: ID): Promise<ID> {
  const e = validatePattern(input.recurrence);
  if (!input.title.trim()) e.title = 'Give it a name.';
  if (Object.keys(e).length) throw new ValidationError(e);
  const data = { title: input.title.trim(), category: input.category, flexibility: input.flexibility, recurrence: { ...input.recurrence, endDate: input.recurrence.endDate || null }, location: input.location?.trim() || undefined, notes: input.notes?.trim() || undefined };
  if (id) {
    await updateRecord('personalSchedules', id, data);
    return id;
  }
  return (await createRecord('personalSchedules', data)).id;
}

/* ───────────────────────── Clinical rotations ───────────────────────── */

export interface RotationInput extends Omit<ClinicalRotation, keyof import('./schema').BaseRecord> {}

const PATIENT_FIELDS = ['title', 'unit', 'specialty', 'prepRequirements', 'documentation', 'postClinical', 'notes'] as const;

export async function saveRotation(input: RotationInput, id?: ID, opts: { confirmedNoPatientInfo?: boolean } = {}): Promise<ID> {
  const e = validatePattern(input.schedule, { needEnd: true });
  if (!input.title?.trim()) e.title = 'Give the rotation a name.';
  if (!input.facility?.trim()) e.facility = 'Add the facility.';
  if (input.arrivalTime && !isTime(input.arrivalTime)) e.arrivalTime = 'Use a time like 06:30.';
  if (input.requiredHours != null && (input.requiredHours < 0 || input.requiredHours > 5000)) e.requiredHours = 'Use hours between 0 and 5000.';
  if (input.travelMinutes != null && (input.travelMinutes < 0 || input.travelMinutes > 600)) e.travelMinutes = 'Use minutes between 0 and 600.';
  if (!opts.confirmedNoPatientInfo)
    for (const f of PATIENT_FIELDS) {
      const why = looksLikePatientInfo(String(input[f] ?? ''));
      if (why) e[f] = `This may contain patient information. ${why} Remove it, or confirm it is not about a patient.`;
    }
  if (Object.keys(e).length) throw new ValidationError(e);
  const data = { ...input, title: input.title.trim(), facility: input.facility.trim(), reminderOffsets: validOffsets(input.reminderOffsets) };
  if (id) {
    await updateRecord('clinicalRotations', id, data);
    return id;
  }
  return (await createRecord('clinicalRotations', data)).id;
}

export async function logClinicalHours(input: { rotationId: ID; date: ISODate; hours: number; note?: string }, opts: { confirmedNoPatientInfo?: boolean } = {}) {
  const e: Record<string, string> = {};
  if (!isDate(input.date)) e.date = 'Add the date.';
  if (!Number.isFinite(input.hours) || input.hours <= 0 || input.hours > 24) e.hours = 'Use hours between 0.25 and 24.';
  const why = !opts.confirmedNoPatientInfo && input.note ? looksLikePatientInfo(input.note) : null;
  if (why) e.note = `This may contain patient information. ${why} Remove it, or confirm it is not about a patient.`;
  if (Object.keys(e).length) throw new ValidationError(e);
  const sameDay = (await db.clinicalLogs.where('rotationId').equals(input.rotationId).toArray()).filter((l) => l.archived === 0 && l.date === input.date);
  const total = sameDay.reduce((n, l) => n + l.hours, 0) + input.hours;
  if (total > 24) throw new ValidationError({ hours: `That would make ${total} hours on one day. Check the entries for ${input.date}.` });
  return createRecord('clinicalLogs', { rotationId: input.rotationId, date: input.date, hours: Math.round(input.hours * 100) / 100, note: input.note?.trim() || undefined });
}

/* ───────────────────────── Custom calendars ───────────────────────── */

export async function saveCalendar(input: { name: string; color: string; description?: string }, id?: ID): Promise<ID> {
  const name = input.name.trim();
  if (!name) throw new ValidationError({ name: 'Give the calendar a name.' });
  const existing = (await db.calendars.toArray()).find((c) => c.archived === 0 && c.id !== id && normalize(c.name) === normalize(name));
  if (existing) throw new DuplicateError(`You already have a calendar called “${existing.name}”.`, existing.id);
  if (id) {
    await updateRecord('calendars', id, { name, color: input.color, description: input.description?.trim() || undefined });
    return id;
  }
  return (await createRecord('calendars', { name, color: input.color, description: input.description?.trim() || undefined })).id;
}

/* ───────────────────────── .ics import ───────────────────────── */

export interface ImportSummary {
  added: number;
  skipped: number;
  changed: number;
  titles: string[];
}

/**
 * Adds events from a parsed .ics file. Events already imported (same UID) or
 * already on the calendar (same title and start) are skipped, so importing the
 * same file twice changes nothing.
 */
export async function importIcsEvents(events: IcsEvent[], opts: { category: EventCategory; calendarId?: ID | null; courseId?: ID | null; fileName?: string; selected?: string[] }): Promise<ImportSummary> {
  const chosen = opts.selected ? events.filter((e) => opts.selected!.includes(e.key)) : events;
  return db.transaction('rw', db.calendarEvents, async () => {
    const all = await db.calendarEvents.toArray();
    const byKey = new Map(all.filter((e) => e.icsKey).map((e) => [e.icsKey!, e]));
    const live = all.filter((e) => e.archived === 0);
    const summary: ImportSummary = { added: 0, skipped: 0, changed: 0, titles: [] };
    const importedAt = nowISO();
    // Masters first so changed occurrences can attach to them.
    const ordered = [...chosen].sort((a, b) => Number(!!a.recurrenceId) - Number(!!b.recurrenceId));
    for (const ev of ordered) {
      if (ev.recurrenceId) {
        const master = byKey.get(ev.uid);
        if (master && master.recurrence) {
          const cur = master.overrides?.[ev.recurrenceId];
          const o: EventOverride = ev.cancelled ? { cancelled: true } : { startsAt: ev.start.toISOString(), endsAt: ev.end ? ev.end.toISOString() : null, title: ev.title, location: ev.location || undefined };
          if (cur && JSON.stringify(cur) === JSON.stringify(o)) {
            summary.skipped++;
            continue;
          }
          master.overrides = { ...(master.overrides ?? {}), [ev.recurrenceId]: o };
          await db.calendarEvents.update(master.id, { overrides: master.overrides, updatedAt: nowISO() });
          summary.changed++;
          continue;
        }
      }
      if (byKey.has(ev.key) || findDuplicateEvent(live, { title: ev.title, startsAt: ev.start.toISOString() })) {
        summary.skipped++;
        continue;
      }
      const overrides: Record<string, EventOverride> = {};
      for (const d of ev.exdates) overrides[d] = { cancelled: true };
      const rec = await createRecord('calendarEvents', {
        title: ev.title,
        category: opts.category,
        calendarId: opts.calendarId ?? null,
        courseId: opts.courseId ?? null,
        startsAt: ev.start.toISOString(),
        endsAt: ev.end ? ev.end.toISOString() : null,
        allDay: ev.allDay ? 1 : 0,
        location: ev.location || undefined,
        notes: ev.description || undefined,
        meetingUrl: /^https?:\/\//.test(ev.url) ? ev.url : undefined,
        recurrence: ev.recurrence,
        overrides,
        cancelled: ev.cancelled ? 1 : 0,
        timeZone: ev.timeZone ?? undefined,
        icsKey: ev.key,
        source: { kind: 'ics', externalId: ev.uid || undefined, importedAt, provider: opts.fileName },
      });
      byKey.set(ev.key, rec);
      live.push(rec);
      summary.added++;
      if (summary.titles.length < 5) summary.titles.push(ev.title);
    }
    return summary;
  });
}

/** Which parsed events are already here (for the import preview). */
export async function importStatus(events: IcsEvent[]): Promise<Record<string, 'new' | 'duplicate' | 'change'>> {
  const all = await db.calendarEvents.toArray();
  const keys = new Set(all.filter((e) => e.icsKey).map((e) => e.icsKey!));
  const live = all.filter((e) => e.archived === 0);
  const out: Record<string, 'new' | 'duplicate' | 'change'> = {};
  for (const ev of events) {
    if (ev.recurrenceId && keys.has(ev.uid)) out[ev.key] = 'change';
    else out[ev.key] = keys.has(ev.key) || findDuplicateEvent(live, { title: ev.title, startsAt: ev.start.toISOString() }) ? 'duplicate' : 'new';
  }
  return out;
}

/* ───────────────────────── Weekly plans ───────────────────────── */

export async function ensureWeeklyPlan(weekKey: ISODate) {
  const existing = (await db.weeklyPlans.where('weekKey').equals(weekKey).toArray()).find((p) => p.archived === 0);
  if (existing) return existing;
  return createRecord('weeklyPlans', { weekKey, goals: [], completedSteps: [] });
}

export async function addWeeklyGoal(weekKey: ISODate, text: string) {
  const t = text.trim();
  if (!t) throw new ValidationError({ goal: 'Write the goal first.' });
  const plan = await ensureWeeklyPlan(weekKey);
  if (plan.goals.some((g) => normalize(g.text) === normalize(t))) throw new ValidationError({ goal: 'That goal is already on this week’s list.' });
  await updateRecord('weeklyPlans', plan.id, { goals: [...plan.goals, { id: newId(), text: t, done: false }] });
}

export async function updateWeeklyGoals(weekKey: ISODate, fn: (goals: WeeklyGoal[]) => WeeklyGoal[]) {
  const plan = await ensureWeeklyPlan(weekKey);
  await updateRecord('weeklyPlans', plan.id, { goals: fn(plan.goals) });
}

export async function setPlanStep(weekKey: ISODate, step: string, done: boolean) {
  const plan = await ensureWeeklyPlan(weekKey);
  const steps = new Set(plan.completedSteps);
  if (done) steps.add(step);
  else steps.delete(step);
  await updateRecord('weeklyPlans', plan.id, { completedSteps: [...steps] });
}

export async function completeWeeklyPlan(weekKey: ISODate, done: boolean) {
  const plan = await ensureWeeklyPlan(weekKey);
  await updateRecord('weeklyPlans', plan.id, { completedAt: done ? nowISO() : null });
}

/* ───────────────────────── In-app reminders ───────────────────────── */

export async function dismissReminder(key: string, title: string, remindAt: Date) {
  const existing = await db.reminders.where('key').equals(key).first();
  if (existing) return updateRecord('reminders', existing.id, { status: 'dismissed', snoozedUntil: null });
  return createRecord('reminders', { key, title, remindAt: remindAt.toISOString(), status: 'dismissed' });
}

export async function snoozeReminder(key: string, title: string, remindAt: Date, minutes: number) {
  const until = new Date(Date.now() + minutes * MIN).toISOString();
  const existing = await db.reminders.where('key').equals(key).first();
  if (existing) return updateRecord('reminders', existing.id, { status: 'snoozed', snoozedUntil: until });
  return createRecord('reminders', { key, title, remindAt: remindAt.toISOString(), status: 'snoozed', snoozedUntil: until });
}

/* ───────────────────────── helpers ───────────────────────── */

function clean<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function strip(ev: CalendarEvent) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, createdAt, updatedAt, archived, archivedAt, archiveBatchId, ...rest } = ev;
  return { ...rest, source: { kind: 'manual' as const } };
}
