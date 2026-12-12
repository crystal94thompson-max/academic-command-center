import { beforeEach, describe, expect, it } from 'vitest';
import { eraseAllData } from './backup';
import { db } from './database';
import { createRecord } from './repository';
import { DuplicateError, recordGrade } from './actions';
import {
  addSubtask,
  applyTemplate,
  createAssignment,
  deleteAssignment,
  deleteRecurrenceRule,
  fileFromInbox,
  generateOccurrences,
  moveSubtask,
  quickCapture,
  saveRecurrenceRule,
  saveTaskTemplate,
  setPriorityOverride,
  setStage,
  updateAssignment,
  ValidationError,
} from './assignmentActions';
import { BUILT_IN_TEMPLATES } from '../lib/assignments';
import { assignmentProgress, isDone } from '../lib/academics';

beforeEach(eraseAllData);

async function course(code = 'NUR 210') {
  const school = await createRecord('schools', { name: 'S' });
  return createRecord('courses', { schoolId: school.id, termId: null, code, title: 'Pharmacology', status: 'active', color: '#EFC7D3' } as never);
}

const NOW = new Date(2026, 8, 1, 9, 0); // Tue 1 Sep 2026

describe('saving assignments', () => {
  it('creates with every field, validates, and refuses duplicates', async () => {
    const c = await course();
    const a = await createAssignment({
      courseId: c.id, title: '  Care plan  ', kind: 'clinical', dueAt: '2026-09-10T23:59:00.000Z', availableAt: '2026-09-01T00:00:00.000Z',
      estimatedMinutes: 180, pointsPossible: 50, weightPercent: 10, submissionUrl: 'https://canvas.example.edu/a/1', rubric: 'Criteria', notes: 'Mine',
      steps: [{ title: 'Gather notes', minutes: 30 }, { title: 'gather notes' }],
    });
    expect(a.title).toBe('Care plan');
    expect(a.inbox).toBe(0);
    expect(await db.assignmentSubtasks.where('assignmentId').equals(a.id).count()).toBe(1);
    await expect(createAssignment({ courseId: c.id, title: 'care plan', dueAt: '2026-09-10T20:00:00.000Z' })).rejects.toBeInstanceOf(DuplicateError);
    await expect(createAssignment({ courseId: c.id, title: '' })).rejects.toBeInstanceOf(ValidationError);
    await expect(createAssignment({ courseId: c.id, title: 'X', submissionUrl: 'canvas' })).rejects.toThrow(/https/);
    await expect(createAssignment({ courseId: c.id, title: 'X', weightPercent: 140 })).rejects.toThrow(/0 to 100/);
    await expect(createAssignment({ courseId: c.id, title: 'X', availableAt: '2026-09-11T00:00:00Z', dueAt: '2026-09-10T00:00:00Z' })).rejects.toThrow(/opens after/);
  });

  it('autosaves single fields, keeps importance in step with an override, and blocks self-dependency', async () => {
    const c = await course();
    const a = await createAssignment({ courseId: c.id, title: 'Quiz 1', kind: 'quiz', dueAt: '2026-09-05T23:59:00.000Z' });
    await updateAssignment(a.id, { notes: 'Chapters 1–3' });
    await setPriorityOverride(a.id, 'critical');
    let got = await db.assignments.get(a.id);
    expect(got).toMatchObject({ notes: 'Chapters 1–3', priorityOverride: 'critical', priority: 'high' });
    await setPriorityOverride(a.id, null);
    got = await db.assignments.get(a.id);
    expect(got).toMatchObject({ priorityOverride: null, priority: 'normal' });
    await expect(updateAssignment(a.id, { dependsOn: [a.id] })).rejects.toThrow(/itself/);
    await expect(updateAssignment(a.id, { title: ' ' })).rejects.toThrow(/title/);
  });
});

describe('quick capture & inbox', () => {
  it('needs only a title, waits in the inbox, and is filed once it has a course and due date', async () => {
    const a = await quickCapture({ title: 'Read chapter 4' });
    expect(a).toMatchObject({ courseId: null, inbox: 1 });
    expect(a.dueAt ?? null).toBeNull();
    expect(a.pointsPossible ?? null).toBeNull();
    await expect(quickCapture({ title: 'read chapter 4' })).rejects.toBeInstanceOf(DuplicateError);
    const c = await course();
    await updateAssignment(a.id, { courseId: c.id });
    expect((await db.assignments.get(a.id))?.inbox).toBe(1); // still missing a due date
    await updateAssignment(a.id, { dueAt: '2026-09-08T23:59:00.000Z' });
    expect((await db.assignments.get(a.id))?.inbox).toBe(0);

    const b = await quickCapture({ title: 'Something', courseId: c.id });
    await fileFromInbox(b.id);
    expect((await db.assignments.get(b.id))?.inbox).toBe(0);
    const d = await quickCapture({ title: 'No course' });
    await expect(fileFromInbox(d.id)).rejects.toThrow(/course/);
  });
});

describe('stages', () => {
  it('moves through every stage; submitted work stops counting as unfinished', async () => {
    const c = await course();
    const a = await createAssignment({ courseId: c.id, title: 'Essay', dueAt: '2026-09-05T23:59:00.000Z' });
    for (const s of ['planning', 'in_progress', 'review', 'ready'] as const) {
      await setStage(a.id, s);
      expect(isDone((await db.assignments.get(a.id))!)).toBe(false);
    }
    await setStage(a.id, 'submitted');
    const sub = await db.assignments.get(a.id);
    expect(sub?.submittedAt).toBeTruthy();
    expect(isDone(sub!)).toBe(true);
    await setStage(a.id, 'graded');
    expect((await db.assignments.get(a.id))?.submittedAt).toBe(sub?.submittedAt);
    await setStage(a.id, 'review');
    expect((await db.assignments.get(a.id))?.submittedAt).toBeNull();
    await recordGrade({ courseId: c.id, assignmentId: a.id, examId: null, categoryId: null, label: 'Essay', pointsEarned: 9, pointsPossible: 10, gradedAt: '2026-09-09', feedback: '' });
    expect((await db.assignments.get(a.id))?.status).toBe('graded');
  });
});

describe('steps & templates', () => {
  it('adds, orders and completes steps; progress follows; templates never duplicate', async () => {
    const c = await course();
    const a = await createAssignment({ courseId: c.id, title: 'Research paper', kind: 'paper' });
    const paper = BUILT_IN_TEMPLATES.find((t) => t.id === 'paper')!;
    expect(await applyTemplate(a.id, paper.steps.map((title) => ({ title })))).toBe(10);
    expect(await applyTemplate(a.id, paper.steps.map((title) => ({ title })))).toBe(0);
    const extra = await addSubtask(a.id, { title: 'Book a writing-centre slot', estimatedMinutes: 15, dueOn: '2026-09-04' });
    expect(extra).toMatchObject({ sortOrder: 10, dueOn: '2026-09-04' });
    await expect(addSubtask(a.id, { title: 'proofread' })).rejects.toBeInstanceOf(DuplicateError);
    await moveSubtask(extra.id, -1);
    const steps = await db.assignmentSubtasks.where('assignmentId').equals(a.id).sortBy('sortOrder');
    expect(steps[9].title).toBe('Book a writing-centre slot');
    for (const s of steps.slice(0, 11)) await db.assignmentSubtasks.update(s.id, { done: s.sortOrder < 5 ? 1 : 0 });
    expect(assignmentProgress((await db.assignments.get(a.id))!, await db.assignmentSubtasks.toArray())).toBe(45);

    await saveTaskTemplate({ name: 'My care plan', kind: 'clinical', steps: [{ title: 'Assess', minutes: 20 }, { title: 'Plan' }] });
    await expect(saveTaskTemplate({ name: 'my care plan', steps: [{ title: 'A' }] })).rejects.toBeInstanceOf(DuplicateError);
    await expect(saveTaskTemplate({ name: 'Empty', steps: [] })).rejects.toThrow(/step/);
  });
});

describe('repeating assignments', () => {
  const rule = (courseId: string) => ({
    courseId, title: 'Discussion post', kind: 'discussion' as const, frequency: 'weekly' as const, dueWeekday: 4, dueTime: '23:59',
    startDate: '2026-09-01', endDate: '2026-09-30', steps: ['Read the prompt', 'Post it'],
  });

  it('generates each occurrence once, with steps', async () => {
    const c = await course();
    const r = await saveRecurrenceRule(rule(c.id), undefined, NOW);
    expect(r).toMatchObject({ created: 4, updated: 0, removed: 0 });
    const list = await db.assignments.where('recurrenceId').equals(r.id).sortBy('occurrenceKey');
    expect(list.map((a) => a.title)).toEqual(['Discussion post 1', 'Discussion post 2', 'Discussion post 3', 'Discussion post 4']);
    expect(new Date(list[0].dueAt!).getDay()).toBe(4);
    expect(new Date(list[0].dueAt!).getHours()).toBe(23);
    expect(await db.assignmentSubtasks.where('assignmentId').equals(list[0].id).count()).toBe(2);
    expect(await generateOccurrences(r.id, NOW)).toMatchObject({ created: 0, updated: 0 });
    expect(await db.assignments.count()).toBe(4);
    await expect(saveRecurrenceRule(rule(c.id), undefined, NOW)).rejects.toBeInstanceOf(DuplicateError);
  });

  it('skips one entered by hand, remembers deletions, follows schedule changes and leaves started work alone', async () => {
    const c = await course();
    await createAssignment({ courseId: c.id, title: 'Discussion post 2', dueAt: new Date(2026, 8, 10, 20, 0).toISOString() });
    const r = await saveRecurrenceRule(rule(c.id), undefined, NOW);
    expect(r).toMatchObject({ created: 3, alreadyThere: 1 });
    const list = await db.assignments.where('recurrenceId').equals(r.id).sortBy('occurrenceKey');
    await deleteAssignment(list[0].id); // post 1
    await setStage(list[1].id, 'in_progress'); // post 3 started
    expect((await generateOccurrences(r.id, NOW)).created).toBe(0);

    // Move to Fridays and end mid-month.
    const res = await saveRecurrenceRule({ ...rule(c.id), dueWeekday: 5, endDate: '2026-09-20' }, r.id, NOW);
    expect(res.created).toBe(0);
    const after = await db.assignments.where('recurrenceId').equals(r.id).toArray();
    const post3 = after.find((a) => a.occurrenceKey === '3')!;
    const post4 = after.find((a) => a.occurrenceKey === '4')!;
    expect(new Date(post3.dueAt!).getDay()).toBe(4); // started: unchanged
    expect(post4.archived).toBe(1); // untouched, past the new end: archived, not deleted
    expect(res.removed).toBe(1);

    expect(await deleteRecurrenceRule(r.id, { removeUntouchedFuture: true }, NOW)).toBe(1); // post 4 only; started post 3 is kept
    expect((await db.assignments.get(post3.id))?.recurrenceId).toBeNull();
  });

  it('validates the schedule', async () => {
    const c = await course();
    await expect(saveRecurrenceRule({ ...rule(c.id), endDate: '2026-08-01' }, undefined, NOW)).rejects.toThrow(/before the start/);
    await expect(saveRecurrenceRule({ ...rule(c.id), dueTime: '25:00' }, undefined, NOW)).rejects.toThrow(/time/);
  });
});

describe('deleting', () => {
  it('removes the assignment from anything waiting on it', async () => {
    const c = await course();
    const outline = await createAssignment({ courseId: c.id, title: 'Outline' });
    const paper = await createAssignment({ courseId: c.id, title: 'Paper', dependsOn: [outline.id] });
    await deleteAssignment(outline.id);
    expect((await db.assignments.get(paper.id))?.dependsOn).toEqual([]);
  });
});
