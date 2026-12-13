import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { AcademicDB, SCHEMA_V1 } from './database';

/** A database saved by the Phase 3 app (schema version 3) opens in Phase 4 with nothing lost. */
describe('upgrading saved data', () => {
  it('keeps Phase 3 assignments and steps when opening with schema v4', async () => {
    const name = 'migration-test';
    const COMMON = 'id, createdAt, updatedAt, archived, isDemo';
    const old = new Dexie(name);
    old.version(1).stores(SCHEMA_V1);
    old.version(2).stores({ routineRuns: `${COMMON}, routineId, periodKey, [routineId+periodKey]` });
    old.version(3).stores({ assignments: `${COMMON}, courseId, categoryId, dueAt, status, unitId`, units: `${COMMON}, courseId, startDate` });
    await old.open();
    const ts = '2026-09-01T00:00:00.000Z';
    const rec = { createdAt: ts, updatedAt: ts, archived: 0, isDemo: 0 };
    await old.table('assignments').add({ ...rec, id: 'a1', courseId: 'c1', title: 'Old essay', status: 'in_progress', priority: 'high', dueAt: '2026-09-20T23:59:00.000Z' });
    await old.table('assignmentSubtasks').add({ ...rec, id: 's1', assignmentId: 'a1', title: 'Outline', sortOrder: 0, done: 1 });
    old.close();

    const db = new AcademicDB(name);
    await db.open();
    expect(db.verno).toBe(6);
    expect(await db.assignments.get('a1')).toMatchObject({ title: 'Old essay', status: 'in_progress', priority: 'high' });
    expect(await db.assignmentSubtasks.where('assignmentId').equals('a1').count()).toBe(1);
    // New indexes work on old rows; nothing is invented for missing Phase 4 fields.
    expect(await db.assignments.where('recurrenceId').equals('x').count()).toBe(0);
    const a = (await db.assignments.get('a1'))!;
    expect(a.inbox ?? null).toBeNull();
    expect(a.targetAt ?? null).toBeNull();
    expect(await db.recurrenceRules.count()).toBe(0);
    db.close();
    await Dexie.delete(name);
  });

  it('keeps Phase 4 events, sessions and schedules when opening with schema v5', async () => {
    const name = 'migration-test-v5';
    const COMMON = 'id, createdAt, updatedAt, archived, isDemo';
    const old = new Dexie(name);
    old.version(1).stores(SCHEMA_V1);
    old.version(2).stores({ routineRuns: `${COMMON}, routineId, periodKey, [routineId+periodKey]` });
    old.version(3).stores({ assignments: `${COMMON}, courseId, categoryId, dueAt, status, unitId`, units: `${COMMON}, courseId, startDate` });
    old.version(4).stores({ recurrenceRules: `${COMMON}, courseId, categoryId`, taskTemplates: `${COMMON}, kind` });
    await old.open();
    const ts = '2026-09-01T00:00:00.000Z';
    const rec = { createdAt: ts, updatedAt: ts, archived: 0, isDemo: 0 };
    await old.table('calendarEvents').add({ ...rec, id: 'e1', title: 'Advising', category: 'appointment', startsAt: '2026-09-10T15:00:00.000Z', endsAt: '2026-09-10T15:30:00.000Z', allDay: 0 });
    await old.table('studySessions').add({ ...rec, id: 's1', title: 'Review', status: 'completed', actualMinutes: 40, plannedStart: ts, plannedEnd: ts });
    await old.table('classSchedules').add({ ...rec, id: 'k1', courseId: 'c1', meetingType: 'lecture', recurrence: { frequency: 'weekly', daysOfWeek: [1], startTime: '09:00', endTime: '10:00', startDate: '2026-09-01', endDate: null } });
    old.close();

    const db = new AcademicDB(name);
    await db.open();
    expect(db.verno).toBe(6);
    expect(await db.calendarEvents.get('e1')).toMatchObject({ title: 'Advising', category: 'appointment' });
    expect(await db.studySessions.get('s1')).toMatchObject({ actualMinutes: 40, status: 'completed' });
    expect((await db.classSchedules.get('k1'))?.recurrence.daysOfWeek).toEqual([1]);
    expect(await db.calendarEvents.where('icsKey').equals('x').count()).toBe(0);
    expect(await db.clinicalRotations.count()).toBe(0);
    const ev = (await db.calendarEvents.get('e1'))!;
    expect(ev.recurrence ?? null).toBeNull();
    expect(ev.calendarId ?? null).toBeNull();
    db.close();
    await Dexie.delete(name);
  });

  it('keeps Phase 5 clinicals, blocks and calendars when opening with schema v6', async () => {
    const name = 'migration-test-v6';
    const COMMON = 'id, createdAt, updatedAt, archived, isDemo';
    const old = new Dexie(name);
    old.version(1).stores(SCHEMA_V1);
    old.version(2).stores({ routineRuns: `${COMMON}, routineId, periodKey, [routineId+periodKey]` });
    old.version(3).stores({ assignments: `${COMMON}, courseId, categoryId, dueAt, status, unitId`, units: `${COMMON}, courseId, startDate` });
    old.version(4).stores({ recurrenceRules: `${COMMON}, courseId, categoryId`, taskTemplates: `${COMMON}, kind` });
    old.version(5).stores({ calendars: `${COMMON}, name`, clinicalRotations: `${COMMON}, courseId, termId`, clinicalLogs: `${COMMON}, rotationId, date`, weeklyPlans: `${COMMON}, weekKey` });
    await old.open();
    const ts = '2026-10-01T00:00:00.000Z';
    const rec = { createdAt: ts, updatedAt: ts, archived: 0, isDemo: 0 };
    await old.table('studySessions').add({ ...rec, id: 's1', title: 'Pharm review', status: 'planned', blockType: 'exam_prep', plannedStart: ts, plannedEnd: ts });
    await old.table('clinicalLogs').add({ ...rec, id: 'l1', rotationId: 'r1', date: '2026-10-01', hours: 8 });
    await old.table('exams').add({ ...rec, id: 'x1', courseId: 'c1', title: 'Unit 2 exam', examType: 'quiz', status: 'upcoming' });
    old.close();

    const db = new AcademicDB(name);
    await db.open();
    expect(db.verno).toBe(6);
    expect(await db.studySessions.get('s1')).toMatchObject({ title: 'Pharm review', blockType: 'exam_prep' });
    expect(await db.clinicalLogs.get('l1')).toMatchObject({ hours: 8 });
    // New indexes and tables work; nothing is invented for missing Phase 6 fields.
    expect(await db.studySessions.where('conceptId').equals('x').count()).toBe(0);
    expect(await db.concepts.count()).toBe(0);
    expect(await db.learningQuestions.count()).toBe(0);
    expect((await db.exams.get('x1'))!.conceptIds ?? null).toBeNull();
    db.close();
    await Dexie.delete(name);
  });
});
