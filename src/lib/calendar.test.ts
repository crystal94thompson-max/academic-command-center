import { describe, expect, it } from 'vitest';
import { defaultPlanning } from '../db/preferences';
import type { Assignment, CalendarEvent, ClassSchedule, ClinicalLog, ClinicalRotation, Course, Exam, ScheduleException, StudySession, Term } from '../db/schema';
import { addDays, dateKey } from './academics';
import { classSessionCount, collectOccurrences, eventOccurrences, filterOccurrences, layoutDay, noClassDates, recurrenceDates, viewRange, type CalendarData } from './calendar';
import { buildIcs, parseIcs, parseIcsDate, zonedToDate } from './ics';
import { computeReminders, inQuietHours } from './reminders';
import { clinicalHours, detectIssues, freeWindows, looksLikePatientInfo, scheduleStats, suggestStudyBlocks, termTimeline } from './scheduling';

const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archived: 0 as const, isDemo: 0 as const };
let n = 0;
const id = () => `id${++n}`;
/** Local time on a date in September 2026 (Mon 7 Sep). */
const T = (day: number, h: number, m = 0) => new Date(2026, 8, day, h, m);
const iso = (day: number, h: number, m = 0) => T(day, h, m).toISOString();

const course: Course = { ...base, id: 'c1', schoolId: 's1', termId: 't1', code: 'NUR 210', title: 'Pharmacology', deliveryMode: 'in_person', status: 'active', color: '#D8A7B4' };
const term: Term = {
  ...base,
  id: 't1',
  schoolId: 's1',
  name: 'Fall 2026',
  termType: 'semester',
  startDate: '2026-09-01',
  endDate: '2026-12-18',
  status: 'current',
  addDropDeadline: '2026-09-08',
  breaks: [{ id: 'b1', name: 'Fall break', startDate: '2026-09-14', endDate: '2026-09-18' }],
};
const cls = (p: Partial<ClassSchedule> = {}): ClassSchedule => ({
  ...base,
  id: id(),
  courseId: 'c1',
  meetingType: 'lecture',
  recurrence: { frequency: 'weekly', daysOfWeek: [1, 3], startTime: '09:00', endTime: '10:15', startDate: '2026-09-01', endDate: '2026-12-18' },
  ...p,
});
const ev = (p: Partial<CalendarEvent>): CalendarEvent => ({ ...base, id: id(), title: 'Event', category: 'personal', startsAt: iso(7, 12), endsAt: iso(7, 13), allDay: 0, ...p });
const empty = (): CalendarData => ({ courses: [course], terms: [term], classSchedules: [], personalSchedules: [], exceptions: [], events: [], sessions: [], assignments: [], steps: [], exams: [], rotations: [] });

describe('repeating events', () => {
  it('weekly on chosen days until an end date', () => {
    const days = recurrenceDates(T(7, 0), { frequency: 'weekly', daysOfWeek: [1, 3], until: '2026-09-21' }, T(1, 0), T(30, 0));
    expect(days.map(dateKey)).toEqual(['2026-09-07', '2026-09-09', '2026-09-14', '2026-09-16', '2026-09-21']);
  });
  it('every other week, monthly, and a count limit', () => {
    expect(recurrenceDates(T(7, 0), { frequency: 'biweekly', daysOfWeek: [1] }, T(1, 0), T(30, 0)).map(dateKey)).toEqual(['2026-09-07', '2026-09-21']);
    expect(recurrenceDates(T(7, 0), { frequency: 'monthly' }, T(1, 0), new Date(2026, 11, 31)).map(dateKey)).toEqual(['2026-09-07', '2026-10-07', '2026-11-07', '2026-12-07']);
    expect(recurrenceDates(T(7, 0), { frequency: 'daily', count: 3 }, T(1, 0), T(30, 0)).length).toBe(3);
  });
  it('applies one-occurrence moves and cancellations without touching the series', () => {
    const e = ev({ startsAt: iso(7, 12), endsAt: iso(7, 13), recurrence: { frequency: 'weekly', daysOfWeek: [1] }, overrides: { '2026-09-14': { cancelled: true }, '2026-09-21': { startsAt: iso(22, 15), endsAt: iso(22, 16) } } });
    const occ = eventOccurrences(e, T(1, 0), T(29, 0));
    expect(occ.map((o) => [o.date, o.cancelled, o.start.getHours(), o.start.getDate()])).toEqual([
      ['2026-09-07', false, 12, 7],
      ['2026-09-14', true, 12, 14],
      ['2026-09-21', false, 15, 22],
      ['2026-09-28', false, 12, 28],
    ]);
  });
  it('all-day multi-day events end at midnight after the last day', () => {
    const e = ev({ allDay: 1, startsAt: T(7, 0).toISOString(), endsAt: T(9, 0).toISOString() });
    const [o] = eventOccurrences(e, T(1, 0), T(30, 0));
    expect(o.end.getTime()).toBe(T(10, 0).getTime());
  });
});

describe('class schedules', () => {
  it('generates sessions within the term and skips breaks and holidays', () => {
    const holiday = ev({ category: 'holiday', allDay: 1, startsAt: T(23, 0).toISOString(), endsAt: null, title: 'Campus closed' });
    const data = { ...empty(), classSchedules: [cls()], events: [holiday] };
    const rows = collectOccurrences(data, T(7, 0), T(28, 0));
    const classes = rows.filter((o) => o.kind === 'class');
    // Mon/Wed from 7–27 Sep = 6 sessions; the 14th and 16th are fall break, the 23rd is a holiday.
    expect(classes.map((o) => o.start.getDate())).toEqual([7, 9, 21]);
    const withCancelled = collectOccurrences(data, T(7, 0), T(28, 0), { showCancelled: true }).filter((o) => o.kind === 'class');
    expect(withCancelled.filter((o) => o.cancelled).length).toBe(3);
    expect(classSessionCount(cls(), noClassDates([term], [holiday]))).toEqual({ total: 28, skipped: 3 });
  });
  it('one-day changes: cancelled and moved sessions', () => {
    const c = cls();
    const exceptions: ScheduleException[] = [
      { ...base, id: 'x1', targetTable: 'classSchedules', targetId: c.id, date: '2026-09-07', change: 'cancelled' },
      { ...base, id: 'x2', targetTable: 'classSchedules', targetId: c.id, date: '2026-09-09', change: 'moved', newStart: iso(10, 13), newEnd: iso(10, 14) },
    ];
    const rows = collectOccurrences({ ...empty(), classSchedules: [c], exceptions }, T(7, 0), T(12, 0)).filter((o) => o.kind === 'class');
    expect(rows.map((o) => [o.start.getDate(), o.start.getHours(), o.changed])).toEqual([[10, 13, 'Moved for this day']]);
  });
});

describe('assignments, exams and term dates on the calendar', () => {
  it('shows the official deadline and your own target separately', () => {
    const a: Assignment = { ...base, id: 'a1', courseId: 'c1', title: 'Care plan', status: 'in_progress', priority: 'high', dueAt: iso(11, 23, 59), targetAt: iso(10, 18), estimatedMinutes: 120, progressPercent: 50 };
    const rows = collectOccurrences({ ...empty(), assignments: [a] }, T(7, 0), T(14, 0));
    const due = rows.find((o) => o.kind === 'assignment')!;
    const target = rows.find((o) => o.kind === 'target')!;
    expect(due.point).toBe(true);
    expect(due.assignment).toMatchObject({ progress: 50, remainingMinutes: 60, priority: 'high' });
    expect(target.start.getDate()).toBe(10);
    const t = rows.filter((o) => o.kind === 'term').map((o) => o.title);
    expect(t).toContain('Fall 2026: Add/drop deadline');
  });
  it('filters by calendar, course and search', () => {
    const rows = collectOccurrences({ ...empty(), classSchedules: [cls()], events: [ev({ title: 'Dentist', category: 'appointment' })] }, T(7, 0), T(8, 0));
    expect(filterOccurrences(rows, { hidden: ['class'] }).map((o) => o.title)).toEqual(['Dentist']);
    expect(filterOccurrences(rows, { hidden: [], q: 'dent' }).map((o) => o.title)).toEqual(['Dentist']);
    expect(filterOccurrences(rows, { hidden: [], courseId: 'c1' }).every((o) => o.courseId === 'c1')).toBe(true);
  });
  it('lays overlapping items side by side', () => {
    const rows = collectOccurrences({ ...empty(), events: [ev({ title: 'A', startsAt: iso(7, 9), endsAt: iso(7, 11) }), ev({ title: 'B', startsAt: iso(7, 10), endsAt: iso(7, 12) }), ev({ title: 'C', startsAt: iso(7, 13), endsAt: iso(7, 14) })] }, T(7, 0), T(8, 0));
    const l = layoutDay(rows);
    expect(l.map((x) => [x.occ.title, x.col, x.cols])).toEqual([
      ['A', 0, 2],
      ['B', 1, 2],
      ['C', 0, 1],
    ]);
  });
  it('view ranges respect the first day of the week', () => {
    const w = viewRange('week', T(9, 12), 1);
    expect(dateKey(w.from)).toBe('2026-09-07');
    expect(dateKey(w.to)).toBe('2026-09-14');
    const m = viewRange('month', T(9, 12), 0);
    expect(dateKey(m.from)).toBe('2026-08-30');
    expect(dateKey(m.to)).toBe('2026-10-04');
  });
});

describe('scheduling assistant', () => {
  const planning = { ...defaultPlanning(), dayStart: '09:00', dayEnd: '17:00', maxBlockMinutes: 60, breakMinutes: 10, minBlockMinutes: 25, maxDailyStudyMinutes: 120 };
  it('finds free windows around commitments, with breaks and travel time', () => {
    const rows = collectOccurrences({ ...empty(), events: [ev({ startsAt: iso(8, 11), endsAt: iso(8, 12) })], classSchedules: [cls({ travelMinutes: 20, recurrence: { frequency: 'weekly', daysOfWeek: [2], startTime: '14:00', endTime: '15:00', startDate: '2026-09-01', endDate: null } })] }, T(8, 0), T(9, 0));
    const w = freeWindows(T(8, 0), rows, planning);
    expect(w.map((x) => [x.start.getHours() * 60 + x.start.getMinutes(), x.end.getHours() * 60 + x.end.getMinutes()])).toEqual([
      [540, 650],
      [730, 810],
      [910, 1020],
    ]);
  });
  it('suggests blocks before the deadline, never on top of anything, within the daily limit', () => {
    const a: Assignment = { ...base, id: 'a1', courseId: 'c1', title: 'Care plan', status: 'not_started', priority: 'high', dueAt: iso(9, 23, 59), estimatedMinutes: 180 };
    const busy = ev({ startsAt: iso(8, 9), endsAt: iso(8, 12) });
    const data = { ...empty(), events: [busy], assignments: [a] };
    const now = T(8, 8);
    const rows = collectOccurrences(data, now, addDays(now, 7));
    const res = suggestStudyBlocks({ occurrences: rows, assignments: [a], steps: [], sessions: [], exams: [], planning, from: now, to: addDays(now, 7), now });
    expect(res.suggestions.reduce((n, s) => n + s.minutes, 0)).toBe(180);
    for (const s of res.suggestions) {
      expect(s.end <= new Date(a.dueAt!)).toBe(true);
      expect(s.start >= T(8, 12, 10) || s.start.getDate() !== 8).toBe(true);
    }
    const perDay = new Map<number, number>();
    for (const s of res.suggestions) perDay.set(s.start.getDate(), (perDay.get(s.start.getDate()) ?? 0) + s.minutes);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(120);
  });
  it('counts planned sessions, skips work with no estimate, and reports what cannot fit', () => {
    const a: Assignment = { ...base, id: 'a1', courseId: 'c1', title: 'Paper', status: 'not_started', priority: 'normal', dueAt: iso(8, 12), estimatedMinutes: 600 };
    const b: Assignment = { ...base, id: 'a2', courseId: 'c1', title: 'Reading', status: 'not_started', priority: 'normal', dueAt: iso(10, 12) };
    const planned: StudySession = { ...base, id: 's1', title: 'w', assignmentId: 'a1', status: 'planned', plannedStart: iso(8, 9), plannedEnd: iso(8, 10) };
    const now = T(8, 8);
    const rows = collectOccurrences({ ...empty(), sessions: [planned], assignments: [a, b] }, now, addDays(now, 3));
    const res = suggestStudyBlocks({ occurrences: rows, assignments: [a, b], steps: [], sessions: [planned], exams: [], planning, from: now, to: addDays(now, 3), now });
    expect(res.needsEstimate.map((x) => x.id)).toEqual(['a2']);
    expect(res.unmet[0]).toMatchObject({ assignmentId: 'a1' });
    expect(res.suggestions.every((s) => s.start >= T(8, 10, 10))).toBe(true);
  });
});

describe('conflict detection', () => {
  const planning = { ...defaultPlanning(), overloadHours: 3, examPrepMinutes: 120, examPrepDays: 7 };
  it('reports overlaps, double-booked study, travel, overload, exam prep and unscheduled work — and changes nothing', () => {
    const c1 = cls({ recurrence: { frequency: 'weekly', daysOfWeek: [1], startTime: '09:00', endTime: '10:00', startDate: '2026-09-01', endDate: null } });
    const c2 = cls({ travelMinutes: 30, recurrence: { frequency: 'weekly', daysOfWeek: [1], startTime: '09:30', endTime: '11:00', startDate: '2026-09-01', endDate: null } });
    const c3 = cls({ travelMinutes: 30, recurrence: { frequency: 'weekly', daysOfWeek: [1], startTime: '11:10', endTime: '11:50', startDate: '2026-09-01', endDate: null } });
    const block: StudySession = { ...base, id: 'b1', title: 'Study', status: 'planned', plannedStart: iso(7, 10, 30), plannedEnd: iso(7, 12) };
    const shift = ev({ title: 'Shift', category: 'work', startsAt: iso(7, 12), endsAt: iso(7, 14) });
    const exam: Exam = { ...base, id: 'e1', courseId: 'c1', title: 'Midterm', examType: 'midterm', status: 'upcoming', startsAt: iso(9, 9) };
    const a: Assignment = { ...base, id: 'a1', courseId: 'c1', title: 'Quiz prep', status: 'not_started', priority: 'normal', dueAt: iso(10, 23), estimatedMinutes: 60 };
    const data = { ...empty(), classSchedules: [c1, c2, c3], sessions: [block], events: [shift], exams: [exam], assignments: [a] };
    const now = T(7, 7);
    const rows = collectOccurrences(data, T(7, 0), T(14, 0));
    const before = JSON.stringify(data);
    const issues = detectIssues({ occurrences: rows, assignments: [a], steps: [], sessions: [block], exams: [exam], planning, from: T(7, 0), to: T(14, 0), now });
    const kinds = new Set(issues.map((i) => i.kind));
    expect([...kinds].sort()).toEqual(['class_overlap', 'double_booked', 'exam_prep', 'overloaded', 'travel', 'unscheduled']);
    expect(JSON.stringify(data)).toBe(before);
    expect(issues.every((i) => i.suggestion.length > 0)).toBe(true);
  });
});

describe('clinical hours', () => {
  it('keeps scheduled hours apart from completed hours', () => {
    const r: ClinicalRotation = { ...base, id: 'r1', title: 'Med-surg', facility: 'General Hospital', schedule: { frequency: 'weekly', daysOfWeek: [4], startTime: '07:00', endTime: '19:00', startDate: '2026-09-03', endDate: '2026-09-24' }, requiredHours: 60 };
    const ex = [{ ...base, id: 'x', targetTable: 'clinicalRotations' as const, targetId: 'r1', date: '2026-09-17', change: 'cancelled' as const }];
    const logs: ClinicalLog[] = [{ ...base, id: 'l1', rotationId: 'r1', date: '2026-09-03', hours: 11.5 }, { ...base, id: 'l2', rotationId: 'r1', date: '2026-09-10', hours: 12 }];
    const h = clinicalHours(r, logs, ex, T(15, 0));
    expect(h).toEqual({ scheduled: 36, scheduledToDate: 24, completed: 23.5, required: 60, remainingRequired: 36.5 });
  });
  it('warns about patient information in notes', () => {
    expect(looksLikePatientInfo('Practised wound care and charting')).toBeNull();
    expect(looksLikePatientInfo('Mrs Jones in room 12')).not.toBeNull();
    expect(looksLikePatientInfo('MRN 448812')).not.toBeNull();
  });
});

describe('analytics and timeline', () => {
  it('uses only recorded data: planned vs actual, adherence, by course', () => {
    const sessions: StudySession[] = [
      { ...base, id: 's1', title: 'a', courseId: 'c1', status: 'completed', actualMinutes: 40, plannedStart: iso(7, 9), plannedEnd: iso(7, 10) },
      { ...base, id: 's2', title: 'b', courseId: 'c1', status: 'skipped', plannedStart: iso(8, 9), plannedEnd: iso(8, 10) },
      { ...base, id: 's3', title: 'c', status: 'planned', blockType: 'meal', plannedStart: iso(8, 12), plannedEnd: iso(8, 13) },
    ];
    const rows = collectOccurrences({ ...empty(), sessions, classSchedules: [cls()] }, T(7, 0), T(14, 0), { showDone: true });
    const s = scheduleStats({ occurrences: rows, sessions, logs: [], assignments: [], steps: [], planning: defaultPlanning(), from: T(7, 0), to: T(14, 0), now: T(10, 0) });
    expect(s.plannedVsActual).toEqual({ planned: 120, actual: 40 });
    expect(s.adherence).toBe(50);
    expect(s.byCourse).toEqual([{ courseId: 'c1', planned: 120, actual: 40 }]);
    expect(s.academicMinutes).toBe(150); // two lectures; fall break starts on the 14th
  });
  it('semester timeline and remaining instructional weeks come from stored dates', () => {
    const exam: Exam = { ...base, id: 'e1', courseId: 'c1', title: 'Final exam', examType: 'final', status: 'upcoming', startsAt: iso(7, 9) };
    const tl = termTimeline(term, { courses: [course], exams: [exam], assignments: [], rotations: [], events: [] }, T(7, 12));
    expect(tl.milestones.map((m) => m.label)).toEqual(['Term starts', 'Final exam', 'Add/drop deadline', 'Fall break', 'Term ends']);
    expect(tl.totalWeeks).toBe(16);
    expect(tl.instructionalWeeksRemaining).toBe(14);
  });
});

describe('.ics import and export', () => {
  const file = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'X-WR-CALNAME:Fall dates',
    'BEGIN:VEVENT',
    'UID:abc-1',
    'DTSTART;TZID=America/New_York:20260914T090000',
    'DTEND;TZID=America/New_York:20260914T101500',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261218T235959Z',
    'EXDATE;TZID=America/New_York:20260921T090000',
    'SUMMARY:Biology\\, lecture',
    'LOCATION:Hall 2',
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:abc-1',
    'RECURRENCE-ID;TZID=America/New_York:20260916T090000',
    'DTSTART;TZID=America/New_York:20260916T130000',
    'DTEND;TZID=America/New_York:20260916T141500',
    'SUMMARY:Biology\\, lecture',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:hol-1',
    'DTSTART;VALUE=DATE:20261126',
    'DTEND;VALUE=DATE:20261128',
    'SUMMARY:Thanksgiving break with a long title that needs folding across more than one line',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  it('reads time zones, repeats, exceptions, all-day spans and escapes', () => {
    const r = parseIcs(file);
    expect(r.calendarName).toBe('Fall dates');
    expect(r.events).toHaveLength(3);
    const [series, moved, hol] = r.events;
    expect(series.title).toBe('Biology, lecture');
    expect(series.start.toISOString()).toBe('2026-09-14T13:00:00.000Z'); // 09:00 EDT
    expect(series.recurrence).toMatchObject({ frequency: 'weekly', daysOfWeek: [1, 3], until: '2026-12-18' });
    expect(series.exdates).toEqual([dateKey(new Date('2026-09-21T13:00:00Z'))]);
    expect(moved.recurrenceId).toBe(dateKey(new Date('2026-09-16T13:00:00Z')));
    expect(moved.key).toBe(`abc-1#${moved.recurrenceId}`);
    expect(hol.allDay).toBe(true);
    expect(dateKey(hol.end!)).toBe('2026-11-27');
  });
  it('round-trips through export', () => {
    const out = buildIcs([{ uid: 'x@y', title: 'Lab; bring goggles, coat', start: new Date('2026-09-14T13:00:00Z'), end: new Date('2026-09-14T15:00:00Z'), allDay: false, recurrence: { frequency: 'biweekly', daysOfWeek: [1], until: '2026-12-01' } }]);
    expect(out.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const back = parseIcs(out).events[0];
    expect(back.title).toBe('Lab; bring goggles, coat');
    expect(back.start.toISOString()).toBe('2026-09-14T13:00:00.000Z');
    expect(back.recurrence).toMatchObject({ frequency: 'biweekly', daysOfWeek: [1] });
  });
  it('handles UTC, floating and DST-boundary times', () => {
    expect(parseIcsDate('20261101T053000Z')!.date.toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(zonedToDate(2026, 11, 1, 1, 30, 0, 'America/New_York').toISOString()).toMatch(/^2026-11-01T0[56]:30:00.000Z$/);
    expect(zonedToDate(2026, 7, 1, 9, 0, 0, 'Europe/London').toISOString()).toBe('2026-07-01T08:00:00.000Z');
    const f = parseIcsDate('20260914T090000')!;
    expect(f.date.getHours()).toBe(9);
    expect(parseIcs('not a calendar').warnings[0]).toMatch(/does not look like/);
  });
});

describe('in-app reminders', () => {
  const prefs = { reminders: { enabled: true, maxPerDay: 2, quietHoursStart: '21:00', quietHoursEnd: '07:00', defaultOffsets: [1440], groupIntoDigest: true, types: { classes: true, deadlines: true, exams: true, clinicals: true, study: true, registration: true, weeklyPlanning: true, events: true }, eventOffsets: [15] }, planning: { ...defaultPlanning(), planningDay: 1 as const } };
  it('shows due reminders, respects dismissals, daily limit and quiet hours', () => {
    const rows = collectOccurrences({ ...empty(), classSchedules: [cls()], events: [ev({ title: 'Advising', category: 'appointment', startsAt: iso(7, 9, 5), endsAt: iso(7, 9, 30) })] }, T(7, 0), T(8, 0));
    const now = T(7, 8, 50);
    const r = computeReminders({ occurrences: rows, prefs, stored: [], now, weeklyPlanDone: false });
    // Weekly planning (Monday), the 9:00 class and the 9:05 appointment are due; the limit is 2.
    expect(r.due.map((x) => x.kind)).toEqual(['weeklyPlanning', 'classes']);
    expect(r.held).toBe(1);
    expect(r.heldReason).toBe('limit');
    const classKey = r.due.find((x) => x.kind === 'classes')!.key;
    const dismissed = [{ ...base, id: 'r', key: classKey, title: '', remindAt: now.toISOString(), status: 'dismissed' as const, updatedAt: T(6, 12).toISOString() }];
    expect(computeReminders({ occurrences: rows, prefs, stored: dismissed, now, weeklyPlanDone: true }).due.map((x) => x.title)).toEqual(['Advising']);
    const quiet = computeReminders({ occurrences: rows, prefs: { ...prefs, reminders: { ...prefs.reminders, quietHoursEnd: '09:00' } }, stored: [], now, weeklyPlanDone: true });
    expect(quiet).toMatchObject({ due: [], held: 2, heldReason: 'quiet' });
    expect(inQuietHours(T(7, 23), '21:00', '07:00')).toBe(true);
    expect(inQuietHours(T(7, 12), '21:00', '07:00')).toBe(false);
  });
});
