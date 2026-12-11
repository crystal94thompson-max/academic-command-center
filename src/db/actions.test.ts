import { beforeEach, describe, expect, it } from 'vitest';
import { eraseAllData } from './backup';
import { db } from './database';
import { getPreferences } from './preferences';
import { createRecord } from './repository';
import {
  addAssignment,
  addCourse,
  ensureDefaultRoutines,
  finishFocus,
  parseCategories,
  pauseFocus,
  pauseRoutine,
  recordGrade,
  rescheduleRoutine,
  resumeRoutine,
  saveRoutine,
  setAssignmentProgress,
  setAssignmentStatus,
  setFocusMode,
  startFocus,
  toggleRoutineStep,
  toggleStep,
  uploadDocument,
} from './actions';

beforeEach(eraseAllData);

async function course() {
  const school = await createRecord('schools', { name: 'S' });
  const term = await createRecord('terms', { schoolId: school.id, name: 'T', termType: 'semester', startDate: '2026-08-24', endDate: '2026-12-12', status: 'current' });
  return addCourse({
    schoolId: school.id, termId: term.id, code: 'BIO 101', title: 'Biology', deliveryMode: 'in_person', credits: 4, color: '#EFC7D3',
    instructorName: 'Dr. A', instructorEmail: '', currentUnit: '', categoriesText: 'Exams 50\nLabs: 30%\nParticipation - 20\nExtra credit',
    meeting: { days: [1, 3], startTime: '09:00', endTime: '10:15', location: 'Hall' },
  });
}

describe('actions', () => {
  it('parses grading categories', () => {
    expect(parseCategories('Exams 40\nHomework: 25%\nQuizzes – 10\nOther')).toEqual([
      { name: 'Exams', weight: 40 }, { name: 'Homework', weight: 25 }, { name: 'Quizzes', weight: 10 }, { name: 'Other', weight: null },
    ]);
  });

  it('adds a course with instructor, categories and meeting pattern from term dates', async () => {
    const c = await course();
    expect(c.instructorId).toBeTruthy();
    expect(await db.gradingCategories.where('courseId').equals(c.id).count()).toBe(4);
    const cls = await db.classSchedules.where('courseId').equals(c.id).first();
    expect(cls?.recurrence).toMatchObject({ daysOfWeek: [1, 3], startDate: '2026-08-24', endDate: '2026-12-12' });
  });

  it('adds assignments with steps and tracks progress', async () => {
    const c = await course();
    const a = await addAssignment({ courseId: c.id, title: 'Essay', kind: 'paper', dueAt: null, priority: 'normal', estimatedMinutes: 120, pointsPossible: 100, categoryId: null, description: '', stepsText: 'Outline\n\nDraft\n' });
    const steps = await db.assignmentSubtasks.where('assignmentId').equals(a.id).sortBy('sortOrder');
    expect(steps.map((s) => s.title)).toEqual(['Outline', 'Draft']);
    await toggleStep(steps[0].id);
    expect((await db.assignments.get(a.id))?.status).toBe('in_progress');
    await setAssignmentStatus(a.id, 'submitted');
    expect((await db.assignments.get(a.id))?.submittedAt).toBeTruthy();
    const b = await addAssignment({ courseId: c.id, title: 'Quiz', kind: 'quiz', dueAt: null, priority: 'normal', estimatedMinutes: null, pointsPossible: null, categoryId: null, description: '', stepsText: '' });
    await setAssignmentProgress(b.id, 140);
    expect(await db.assignments.get(b.id)).toMatchObject({ progressPercent: 100, status: 'in_progress' });
  });

  it('recording a grade marks the assignment graded', async () => {
    const c = await course();
    const a = await addAssignment({ courseId: c.id, title: 'Lab', kind: 'lab', dueAt: null, priority: 'normal', estimatedMinutes: null, pointsPossible: 10, categoryId: null, description: '', stepsText: '' });
    await recordGrade({ courseId: c.id, assignmentId: a.id, examId: null, categoryId: null, label: 'Lab', pointsEarned: 9, pointsPossible: 10, gradedAt: '2026-09-10', feedback: '' });
    expect((await db.assignments.get(a.id))?.status).toBe('graded');
    expect(await db.grades.count()).toBe(1);
  });

  it('focus sessions survive leaving focus mode and log actual minutes', async () => {
    await startFocus({ key: 'x', title: 'Study' });
    let p = await getPreferences();
    expect(p.focusMode).toBe(true);
    // Pretend 25 minutes have passed.
    await db.preferences.update('user', { focusSession: { ...p.focusSession!, runningSince: new Date(Date.now() - 25 * 60000).toISOString() } });
    await setFocusMode(false);
    p = await getPreferences();
    expect(p.focusMode).toBe(false);
    expect(p.focusSession?.runningSince).toBeNull();
    expect(p.focusSession!.accumulatedSec).toBeGreaterThanOrEqual(25 * 60);
    await startFocus({ key: 'other', title: 'ignored' }); // resumes, does not start a new one
    expect(await db.studySessions.count()).toBe(1);
    await pauseFocus();
    expect(await finishFocus()).toBe(25);
    expect(await db.studySessions.toArray()).toMatchObject([{ status: 'completed', actualMinutes: 25 }]);
    expect((await getPreferences()).focusSession).toBeNull();
  });

  it('routines: seeded once, ticked, paused, resumed and rescheduled without losing progress', async () => {
    await ensureDefaultRoutines();
    await ensureDefaultRoutines();
    const all = await db.routineTemplates.toArray();
    expect(all.map((r) => r.name).sort()).toEqual(['Daily academic check-in', 'Weekly academic review']);
    const daily = all.find((r) => r.cadence === 'daily')!;
    await toggleRoutineStep(daily.id, daily.steps[0].id);
    await pauseRoutine(daily.id);
    await resumeRoutine(daily.id);
    await rescheduleRoutine(daily.id, '2099-01-01');
    const run = await db.routineRuns.where('routineId').equals(daily.id).first();
    expect(run).toMatchObject({ completedStepIds: [daily.steps[0].id], rescheduledTo: '2099-01-01', status: 'open' });
    for (const s of daily.steps.slice(1)) await toggleRoutineStep(daily.id, s.id);
    expect((await db.routineRuns.get(run!.id))?.status).toBe('completed');
    // Editing keeps ids of unchanged steps.
    await saveRoutine({ id: daily.id, name: 'Daily', cadence: 'daily', stepsText: `${daily.steps[0].title}\nNew step` });
    expect((await db.routineTemplates.get(daily.id))!.steps[0].id).toBe(daily.steps[0].id);
    await db.routineTemplates.clear();
    await ensureDefaultRoutines();
    expect(await db.routineTemplates.count()).toBe(0); // deleted starters stay deleted
  });

  it('uploads documents and rejects files over the size limit', async () => {
    const doc = await uploadDocument({ file: new File(['hello'], 'syllabus.txt', { type: 'text/plain' }), title: '', kind: 'syllabus', courseId: null });
    expect(doc).toMatchObject({ title: 'syllabus.txt', sizeBytes: 5 });
    expect(await db.documentBlobs.get(doc.id)).toBeDefined();
    const big = { size: 26 * 1024 * 1024, type: 'x', name: 'big' } as unknown as File;
    await expect(uploadDocument({ file: big, title: 'b', kind: 'other', courseId: null })).rejects.toThrow(/25 MB/);
  });
});
