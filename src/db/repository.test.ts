import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './database';
import { archiveRecord, createRecord, deleteRecord, describeImpact, getImpact, listActive, restoreRecord, updateRecord } from './repository';
import { getPreferences, updatePreferences } from './preferences';
import { hasDemoData, loadDemoData, removeDemoData } from './demoData';
import { createBackup, parseBackup, restoreBackup, serializeBackup, eraseAllData, BackupError } from './backup';
import { saveDraft, loadDraft, clearDraft } from './drafts';

async function seed() {
  const school = await createRecord('schools', { name: 'Test School' });
  const term = await createRecord('terms', { schoolId: school.id, name: 'Fall', termType: 'semester', startDate: '2026-08-24', endDate: '2026-12-12', status: 'current' });
  const instructor = await createRecord('instructors', { schoolId: school.id, name: 'Prof A' });
  const course = await createRecord('courses', { schoolId: school.id, termId: term.id, instructorId: instructor.id, code: 'BIO 101', title: 'Biology', deliveryMode: 'in_person', status: 'active' });
  const assignment = await createRecord('assignments', { courseId: course.id, title: 'Essay', status: 'not_started', priority: 'normal' });
  const step = await createRecord('assignmentSubtasks', { assignmentId: assignment.id, title: 'Outline', sortOrder: 0, done: 0 });
  const grade = await createRecord('grades', { courseId: course.id, assignmentId: assignment.id, label: 'Essay', pointsEarned: 9, pointsPossible: 10, isProjection: 0 });
  const reminder = await createRecord('reminders', { targetTable: 'assignments', targetId: assignment.id, title: 'Essay soon', remindAt: '2026-10-01T12:00:00Z', status: 'scheduled' });
  const doc = await createRecord('documents', { title: 'Syllabus', kind: 'syllabus', courseId: course.id });
  return { school, term, instructor, course, assignment, step, grade, reminder, doc };
}

beforeEach(async () => {
  await eraseAllData();
});

describe('records', () => {
  it('creates records with stable ids, timestamps and flags', async () => {
    const s = await createRecord('schools', { name: 'A' });
    expect(s.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.archived).toBe(0);
    expect(s.isDemo).toBe(0);
    await updateRecord('schools', s.id, { name: 'B' });
    expect((await db.schools.get(s.id))!.name).toBe('B');
  });

  it('previews and applies delete impact: cascades children, unlinks independent records', async () => {
    const r = await seed();
    const impact = await getImpact('assignments', r.assignment.id);
    expect(impact.cascade.assignmentSubtasks).toEqual([r.step.id]);
    expect(impact.cascade.reminders).toEqual([r.reminder.id]);
    expect(impact.unlink.find((u) => u.table === 'grades')?.ids).toEqual([r.grade.id]);
    expect(describeImpact('assignments', impact).join(' ')).toContain('1 grade will be kept');

    await deleteRecord('assignments', r.assignment.id);
    expect(await db.assignments.get(r.assignment.id)).toBeUndefined();
    expect(await db.assignmentSubtasks.count()).toBe(0);
    expect(await db.reminders.count()).toBe(0);
    const g = await db.grades.get(r.grade.id);
    expect(g?.assignmentId).toBeNull(); // grade history kept
  });

  it('deleting a school removes its academic tree but keeps documents and unlinks instructors', async () => {
    const r = await seed();
    await deleteRecord('schools', r.school.id);
    expect(await db.courses.count()).toBe(0);
    expect(await db.terms.count()).toBe(0);
    expect(await db.grades.count()).toBe(0);
    expect((await db.instructors.get(r.instructor.id))?.schoolId).toBeNull();
    expect((await db.documents.get(r.doc.id))?.courseId).toBeNull();
  });

  it('archives a term with its courses as a batch and restores them together', async () => {
    const r = await seed();
    await archiveRecord('terms', r.term.id);
    expect((await listActive('courses')).length).toBe(0);
    expect((await db.assignments.get(r.assignment.id))?.archived).toBe(1);
    expect((await db.courses.get(r.course.id))?.archived).toBe(1); // nothing deleted
    const n = await restoreRecord('terms', r.term.id);
    expect(n).toBeGreaterThanOrEqual(5);
    expect((await listActive('courses')).length).toBe(1);
  });

  it('does not restore records that were archived separately earlier', async () => {
    const r = await seed();
    await archiveRecord('assignments', r.assignment.id);
    await archiveRecord('courses', r.course.id);
    await restoreRecord('courses', r.course.id);
    expect((await db.assignments.get(r.assignment.id))?.archived).toBe(1);
  });
});

describe('preferences and drafts', () => {
  it('persists preferences with defaults for new fields', async () => {
    expect((await getPreferences()).interfaceMode).toBe('standard');
    await updatePreferences({ interfaceMode: 'simple', reminders: { maxPerDay: 1 } as never });
    const p = await getPreferences();
    expect(p.interfaceMode).toBe('simple');
    expect(p.reminders.maxPerDay).toBe(1);
    expect(p.reminders.quietHoursStart).toBe('21:00');
  });
  it('saves and clears drafts', async () => {
    await saveDraft('form.x', { name: 'half typed' });
    expect(await loadDraft('form.x')).toEqual({ name: 'half typed' });
    await clearDraft('form.x');
    expect(await loadDraft('form.x')).toBeUndefined();
  });
});

describe('demo data', () => {
  it('loads and removes demo data without touching real records', async () => {
    const mine = await createRecord('schools', { name: 'My real school' });
    await loadDemoData();
    expect(await hasDemoData()).toBe(true);
    const demoCourse = (await db.courses.toArray())[0];
    const myAssignment = await createRecord('assignments', { courseId: demoCourse.id, title: 'Mine', status: 'not_started', priority: 'normal' });
    await removeDemoData();
    expect(await hasDemoData()).toBe(false);
    expect(await db.schools.get(mine.id)).toBeDefined();
    expect((await db.assignments.get(myAssignment.id))?.courseId).toBeNull();
    expect((await getPreferences()).demoDataLoaded).toBe(false);
  });
});

describe('backup', () => {
  it('round-trips a plain backup', async () => {
    await seed();
    await updatePreferences({ displayName: 'Sam' });
    const text = await serializeBackup(await createBackup());
    await eraseAllData();
    expect(await db.courses.count()).toBe(0);
    await restoreBackup(await parseBackup(text));
    expect(await db.courses.count()).toBe(1);
    expect((await getPreferences()).displayName).toBe('Sam');
  });

  it('round-trips an encrypted backup and rejects a wrong passphrase', async () => {
    await seed();
    const text = await serializeBackup(await createBackup(), 'correct horse');
    expect(text).not.toContain('Biology');
    await expect(parseBackup(text, 'wrong')).rejects.toBeInstanceOf(BackupError);
    const b = await parseBackup(text, 'correct horse');
    expect(b.tables.courses?.[0]).toMatchObject({ title: 'Biology' });
  });

  it('rejects files that are not backups', async () => {
    await expect(parseBackup('{"hello":1}')).rejects.toThrow(/not made by/);
    await expect(parseBackup('nope')).rejects.toThrow(/not valid JSON/);
  });
});
