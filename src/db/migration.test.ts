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
    expect(db.verno).toBe(4);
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
});
