import { beforeEach, describe, expect, it } from 'vitest';
import { parseIcs } from '../lib/ics';
import { eventOccurrences } from '../lib/calendar';
import { DuplicateError } from './actions';
import { ValidationError } from './assignmentActions';
import { eraseAllData } from './backup';
import {
  acceptSuggestions,
  addWeeklyGoal,
  cancelPatternDay,
  completeBlock,
  deleteEvent,
  dismissReminder,
  duplicateEvent,
  editRecurring,
  importIcsEvents,
  importStatus,
  logClinicalHours,
  moveBlock,
  movePatternDay,
  restorePatternDay,
  saveBlock,
  saveCalendar,
  saveClassSchedule,
  saveEvent,
  saveRotation,
  setOccurrenceCancelled,
} from './calendarActions';
import { db } from './database';
import { createRecord, deleteRecord } from './repository';

beforeEach(eraseAllData);

const L = (d: number, h: number, m = 0) => new Date(2026, 8, d, h, m).toISOString();

async function weekly() {
  return saveEvent({ title: 'Study group', category: 'study', startsAt: L(7, 18), endsAt: L(7, 19), allDay: false, recurrence: { frequency: 'weekly', daysOfWeek: [1] } });
}

describe('calendar events', () => {
  it('validates and refuses a duplicate at the same time', async () => {
    await expect(saveEvent({ title: '', category: 'personal', startsAt: L(7, 9), endsAt: L(7, 8), allDay: false })).rejects.toBeInstanceOf(ValidationError);
    await saveEvent({ title: 'Advising', category: 'appointment', startsAt: L(7, 9), endsAt: L(7, 10), allDay: false });
    await expect(saveEvent({ title: ' advising ', category: 'appointment', startsAt: L(7, 9), endsAt: L(7, 10), allDay: false })).rejects.toBeInstanceOf(DuplicateError);
  });

  it('edits this occurrence, this and following, or the whole series', async () => {
    const ev = await weekly();
    const range = [new Date(2026, 8, 1), new Date(2026, 9, 6)] as const;
    // This occurrence only.
    await editRecurring(ev.id, '2026-09-14', { startsAt: L(15, 17), endsAt: L(15, 18) }, 'this');
    let cur = (await db.calendarEvents.get(ev.id))!;
    expect(eventOccurrences(cur, ...range).map((o) => o.start.getDate())).toEqual([7, 15, 21, 28, 5]);
    // This and following from the 28th: an hour later.
    const newId = await editRecurring(ev.id, '2026-09-28', { startsAt: L(28, 19), endsAt: L(28, 20) }, 'future');
    cur = (await db.calendarEvents.get(ev.id))!;
    const next = (await db.calendarEvents.get(newId))!;
    expect(cur.recurrence?.until).toBe('2026-09-27');
    expect(eventOccurrences(cur, ...range).map((o) => o.start.getDate())).toEqual([7, 15, 21]);
    expect(eventOccurrences(next, ...range).map((o) => [o.start.getDate(), o.start.getHours()])).toEqual([
      [28, 19],
      [5, 19],
    ]);
    // Whole series: rename.
    await editRecurring(ev.id, '2026-09-21', { title: 'Pharm study group' }, 'all');
    expect((await db.calendarEvents.get(ev.id))!.title).toBe('Pharm study group');
    // The moved occurrence keeps its own change.
    expect(eventOccurrences((await db.calendarEvents.get(ev.id))!, ...range)[1].start.getHours()).toBe(17);
  });

  it('cancels one occurrence, duplicates, and deletes', async () => {
    const ev = await weekly();
    await setOccurrenceCancelled(ev.id, '2026-09-14', true);
    const occ = eventOccurrences((await db.calendarEvents.get(ev.id))!, new Date(2026, 8, 1), new Date(2026, 8, 20));
    expect(occ.map((o) => o.cancelled)).toEqual([false, true]);
    const copy = await duplicateEvent(ev.id);
    expect(new Date(copy.startsAt).getDate()).toBe(14);
    expect(copy.overrides).toEqual({});
    await deleteEvent(ev.id);
    expect(await db.calendarEvents.get(ev.id)).toBeUndefined();
    expect(await db.calendarEvents.get(copy.id)).toBeDefined();
  });

  it('custom calendars: unique names; deleting one keeps its events', async () => {
    const cal = await saveCalendar({ name: 'Volunteering', color: '#B8C7B1' });
    await expect(saveCalendar({ name: 'volunteering', color: '#fff' })).rejects.toBeInstanceOf(DuplicateError);
    const ev = await saveEvent({ title: 'Food bank', category: 'personal', calendarId: cal, startsAt: L(8, 9), endsAt: L(8, 11), allDay: false });
    await deleteRecord('calendars', cal);
    expect((await db.calendarEvents.get(ev.id))!.calendarId).toBeNull();
  });
});

describe('time blocks', () => {
  it('moving or completing a study block never changes the official deadline', async () => {
    const school = await createRecord('schools', { name: 'S' });
    const course = await createRecord('courses', { schoolId: school.id, code: 'NUR 210', title: 'Pharm', deliveryMode: 'in_person', status: 'active' } as never);
    const a = await createRecord('assignments', { courseId: course.id, title: 'Care plan', status: 'not_started', priority: 'normal', dueAt: L(20, 23, 59) });
    const b = await saveBlock({ title: 'Work on care plan', blockType: 'assignment', start: L(10, 9), end: L(10, 10), assignmentId: a.id, courseId: course.id });
    await moveBlock(b.id, new Date(L(11, 14)), new Date(L(11, 15)));
    const moved = (await db.studySessions.get(b.id))!;
    expect(moved.plannedStart).toBe(L(11, 14));
    expect(moved.rescheduledCount).toBe(1);
    await completeBlock(b.id, 45);
    expect((await db.studySessions.get(b.id))!).toMatchObject({ status: 'completed', actualMinutes: 45 });
    expect((await db.assignments.get(a.id))!.dueAt).toBe(L(20, 23, 59));
    await expect(saveBlock({ title: 'x', blockType: 'study', start: L(10, 9), end: L(10, 8) })).rejects.toBeInstanceOf(ValidationError);
    expect(await acceptSuggestions([{ title: 'Prep', start: new Date(L(12, 9)), end: new Date(L(12, 10)), assignmentId: a.id, examId: null, courseId: course.id, blockType: 'assignment' }])).toBe(1);
  });
});

describe('class schedules and one-day changes', () => {
  it('saves a full class schedule, refuses an identical pattern, and keeps one-day changes separate', async () => {
    const school = await createRecord('schools', { name: 'S' });
    const course = await createRecord('courses', { schoolId: school.id, code: 'BIO 101', title: 'Biology', deliveryMode: 'in_person', status: 'active' } as never);
    const input = {
      courseId: course.id,
      meetingType: 'lecture' as const,
      format: 'in_person' as const,
      recurrence: { frequency: 'weekly' as const, daysOfWeek: [1, 3] as (1 | 3)[], startTime: '09:00', endTime: '10:15', startDate: '2026-09-01', endDate: '2026-12-18' },
      building: 'Science Hall',
      room: '204',
      materials: 'Lab manual',
      travelMinutes: 20,
      prepMinutes: 15,
      skipBreaks: true,
    };
    const id = await saveClassSchedule(input);
    await expect(saveClassSchedule(input)).rejects.toBeInstanceOf(DuplicateError);
    await expect(saveClassSchedule({ ...input, recurrence: { ...input.recurrence, daysOfWeek: [] } })).rejects.toBeInstanceOf(ValidationError);
    await cancelPatternDay('classSchedules', id, '2026-09-07', 'Instructor away');
    await movePatternDay('classSchedules', id, '2026-09-07', new Date(L(8, 13)), new Date(L(8, 14)));
    expect(await db.scheduleExceptions.count()).toBe(1); // the move replaced the cancellation
    await restorePatternDay('classSchedules', id, '2026-09-07');
    expect(await db.scheduleExceptions.count()).toBe(0);
    expect((await db.classSchedules.get(id))!.recurrence.daysOfWeek).toEqual([1, 3]);
  });
});

describe('clinical rotations', () => {
  const rotation = {
    title: 'Med-surg',
    facility: 'General Hospital',
    unit: '4 West',
    schedule: { frequency: 'weekly' as const, daysOfWeek: [4] as 4[], startTime: '07:00', endTime: '19:00', startDate: '2026-09-03', endDate: '2026-10-29' },
    arrivalTime: '06:30',
    requiredHours: 96,
  };
  it('refuses likely patient information unless you confirm it is not', async () => {
    await expect(saveRotation({ ...rotation, notes: 'Mrs Jones in bed 4' })).rejects.toBeInstanceOf(ValidationError);
    const id = await saveRotation({ ...rotation, notes: 'Bring badge' });
    await expect(logClinicalHours({ rotationId: id, date: '2026-09-03', hours: 11, note: 'MRN 123456' })).rejects.toBeInstanceOf(ValidationError);
    await logClinicalHours({ rotationId: id, date: '2026-09-03', hours: 11, note: 'Practised assessments' });
    await expect(logClinicalHours({ rotationId: id, date: '2026-09-03', hours: 14 })).rejects.toThrow(/25 hours/);
    await expect(logClinicalHours({ rotationId: id, date: '2026-09-03', hours: 0 })).rejects.toBeInstanceOf(ValidationError);
    // Deleting a rotation removes its hours log too.
    await deleteRecord('clinicalRotations', id);
    expect(await db.clinicalLogs.count()).toBe(0);
  });
});

describe('.ics import', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:u1',
    'DTSTART:20260914T130000Z',
    'DTEND:20260914T141500Z',
    'RRULE:FREQ=WEEKLY;BYDAY=MO',
    'SUMMARY:Lecture',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:u1',
    'RECURRENCE-ID:20260921T130000Z',
    'DTSTART:20260922T130000Z',
    'DTEND:20260922T141500Z',
    'SUMMARY:Lecture (moved)',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:u2',
    'DTSTART;VALUE=DATE:20261126',
    'SUMMARY:Thanksgiving',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  it('imports once; importing the same file again adds nothing', async () => {
    const parsed = parseIcs(ics).events;
    expect(Object.values(await importStatus(parsed))).toEqual(['new', 'new', 'new']);
    const first = await importIcsEvents(parsed, { category: 'class' });
    expect(first).toMatchObject({ added: 2, changed: 1, skipped: 0 });
    const lecture = (await db.calendarEvents.where('icsKey').equals('u1').first())!;
    expect(lecture.source?.kind).toBe('ics');
    expect(Object.values(lecture.overrides ?? {})[0]).toMatchObject({ title: 'Lecture (moved)' });
    const again = await importIcsEvents(parsed, { category: 'class' });
    expect(again).toMatchObject({ added: 0, changed: 0, skipped: 3 });
    expect(await db.calendarEvents.count()).toBe(2);
    expect((await importStatus(parsed))[parsed[2].key]).toBe('duplicate');
  });
});

describe('weekly plans and reminders', () => {
  it('keeps goals unique and remembers dismissed reminders', async () => {
    await addWeeklyGoal('2026-09-07', 'Finish care plan draft');
    await expect(addWeeklyGoal('2026-09-07', 'finish care plan draft')).rejects.toBeInstanceOf(ValidationError);
    expect((await db.weeklyPlans.where('weekKey').equals('2026-09-07').first())!.goals).toHaveLength(1);
    await dismissReminder('k1', 'Class', new Date());
    await dismissReminder('k1', 'Class', new Date());
    expect(await db.reminders.where('key').equals('k1').count()).toBe(1);
  });
});
