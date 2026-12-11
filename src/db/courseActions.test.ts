import SAMPLE_TEXT from '../../tests/fixtures/sample-syllabus.txt?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { eraseAllData } from './backup';
import { db } from './database';
import { addAssignment, addEvent, DuplicateError, uploadDocument } from './actions';
import {
  applySyllabusImport,
  ensurePolicy,
  findExisting,
  finishCourse,
  generateWeeklyUnits,
  previousImports,
  repeatCourse,
  saveCategories,
  saveCourse,
  saveInstructor,
  saveItem,
  saveSchool,
  saveTerm,
  saveUnit,
  setCurrentUnit,
  suggestCourseForFile,
  toggleItem,
  validateTerm,
  type SyllabusSelection,
} from './courseActions';
import { archiveRecord, restoreRecord, createRecord } from './repository';
import { parseSyllabus } from '../lib/syllabus/parse';
import { currentUnit, termOverlaps, unitProgress } from '../lib/courses';

beforeEach(eraseAllData);

async function setup() {
  const schoolId = await saveSchool({ name: 'Riverside College', studentId: 'R123', advisorName: 'Pat Lee', advisorEmail: 'pat@r.edu', enrollmentStatus: 'enrolled' });
  const termId = await saveTerm({ schoolId, name: 'Spring 2027', termType: 'semester', startDate: '2027-01-11', endDate: '2027-05-10', status: 'current', withdrawalDeadline: '2027-03-20', breaks: [{ id: '', name: 'Spring break', startDate: '2027-03-15', endDate: '2027-03-19' }] });
  const courseId = await saveCourse({ schoolId, termId, code: 'BIO 210', title: '', deliveryMode: 'hybrid', status: 'active' });
  return { schoolId, termId, courseId };
}

describe('schools, terms and courses', () => {
  it('stores the full school record and refuses a second copy', async () => {
    const { schoolId } = await setup();
    expect(await db.schools.get(schoolId)).toMatchObject({ studentId: 'R123', advisorName: 'Pat Lee', enrollmentStatus: 'enrolled' });
    await expect(saveSchool({ name: 'riverside college' })).rejects.toBeInstanceOf(DuplicateError);
  });

  it('allows overlapping terms (also across schools) and open-ended self-paced terms', async () => {
    const { schoolId } = await setup();
    const online = await saveSchool({ name: 'Online U' });
    await saveTerm({ schoolId, name: 'Late-start 8 weeks', termType: 'accelerated', startDate: '2027-03-01', endDate: '2027-04-25', status: 'planned' });
    await saveTerm({ schoolId: online, name: 'Self-paced', termType: 'self_paced', startDate: '2027-02-01', endDate: null, status: 'current' });
    const terms = await db.terms.toArray();
    const overlaps = termOverlaps(terms);
    expect(overlaps.get(terms.find((t) => t.name === 'Spring 2027')!.id)!.map((t) => t.name).sort()).toEqual(['Late-start 8 weeks', 'Self-paced']);
    expect(validateTerm({ schoolId, name: 'X', termType: 'semester', startDate: '2027-01-01', endDate: null })).toHaveProperty('endDate');
    expect(validateTerm({ schoolId, name: 'X', termType: 'semester', startDate: '2027-01-01', endDate: '2027-02-01', breaks: [{ id: 'b', name: 'B', startDate: '2027-01-10', endDate: '2027-01-05' }] })).toHaveProperty('breaks');
  });

  it('creates a course from minimal fields, with an empty grading policy (nothing assumed)', async () => {
    const { courseId } = await setup();
    const c = await db.courses.get(courseId);
    expect(c).toMatchObject({ code: 'BIO 210', title: 'BIO 210', status: 'active' });
    expect(await db.gradingPolicies.where('courseId').equals(courseId).toArray()).toMatchObject([{ method: 'points', scale: [] }]);
  });

  it('prevents duplicate courses, instructors, assignments and calendar events', async () => {
    const { schoolId, termId, courseId } = await setup();
    await expect(saveCourse({ schoolId, termId, code: 'bio210', title: 'Micro', deliveryMode: 'online', status: 'active' })).rejects.toBeInstanceOf(DuplicateError);
    // same course in a different term is fine (e.g. a repeat)
    const t2 = await saveTerm({ schoolId, name: 'Fall 2027', termType: 'semester', startDate: '2027-08-20', endDate: '2027-12-10', status: 'planned' });
    await saveCourse({ schoolId, termId: t2, code: 'BIO 210', title: 'Micro', deliveryMode: 'online', status: 'planned' });

    await saveInstructor({ name: 'Jordan Ellis', schoolId, email: 'je@r.edu' });
    await expect(saveInstructor({ name: 'Dr. Jordan Ellis', schoolId })).rejects.toBeInstanceOf(DuplicateError);
    // typing the same name on a course reuses the directory entry
    const c3 = await saveCourse({ schoolId, termId, code: 'CHEM 101', title: 'Chem', deliveryMode: 'in_person', status: 'active', instructorName: 'jordan ellis' });
    expect(await db.instructors.count()).toBe(1);
    expect((await db.courses.get(c3))!.instructorId).toBe((await db.instructors.toArray())[0].id);

    const input = { courseId, title: 'Lab report 1', kind: 'lab' as const, dueAt: '2027-02-05T23:59:00', priority: 'normal' as const, estimatedMinutes: null, pointsPossible: null, categoryId: null, description: '', stepsText: '' };
    await addAssignment(input);
    await expect(addAssignment({ ...input, title: 'lab report 1' })).rejects.toBeInstanceOf(DuplicateError);
    const ev = { title: 'Advising', category: 'appointment' as const, startsAt: '2027-02-01T15:00:00.000Z', endsAt: null, allDay: false, courseId: null, location: '' };
    await addEvent(ev);
    await expect(addEvent(ev)).rejects.toBeInstanceOf(DuplicateError);
  });
});

describe('units', () => {
  it('generates weekly units once, finds the current one, and tracks requirements', async () => {
    const { courseId } = await setup();
    expect(await generateWeeklyUnits(courseId)).toBe(18);
    expect(await generateWeeklyUnits(courseId)).toBe(0); // no duplicates on a second run
    const units = await db.units.where('courseId').equals(courseId).toArray();
    expect(currentUnit({ currentUnitId: null }, units, new Date(2027, 0, 20)).unit?.title).toBe('Week 2');
    await setCurrentUnit(courseId, units[5].id);
    expect(currentUnit((await db.courses.get(courseId))!, units, new Date(2027, 0, 20)).how).toBe('manual');

    const u1 = units.find((u) => u.number === 1)!;
    const reading = await saveItem({ courseId, unitId: u1.id, kind: 'reading', title: 'Chapter 1' });
    await saveItem({ courseId, unitId: u1.id, kind: 'material', title: 'Slides' }); // not required
    const a = await addAssignment({ courseId, unitId: u1.id, title: 'Intro post', kind: 'discussion', dueAt: null, priority: 'normal', estimatedMinutes: null, pointsPossible: null, categoryId: null, description: '', stepsText: '' });
    const prog = async () => unitProgress((await db.units.get(u1.id))!, await db.assignments.toArray(), [], await db.learningItems.toArray());
    expect(await prog()).toMatchObject({ done: 0, total: 2, status: 'not_started' });
    await toggleItem(reading);
    await db.assignments.update(a.id, { status: 'submitted' });
    expect(await prog()).toMatchObject({ done: 2, total: 2, status: 'completed' });
    await expect(saveUnit({ courseId, number: 1, title: 'Another week one' })).rejects.toBeInstanceOf(DuplicateError);
  });
});

describe('syllabus import', () => {
  const SAMPLE = SAMPLE_TEXT;

  function selectAll(text: string): SyllabusSelection {
    const d = parseSyllabus(text, { rangeStart: '2027-01-11', rangeEnd: '2027-05-10' });
    return {
      course: { title: d.course.title?.value, credits: d.course.credits?.value, description: d.course.description?.value, objectives: d.objectives.map((o) => o.value) },
      instructor: { name: d.instructor.name!.value, email: d.instructor.email?.value, officeHours: d.instructor.officeHours?.value },
      categories: d.categories.map((c) => c.value),
      method: 'weighted',
      scale: d.scale.map((s) => s.value),
      textbooks: d.textbooks.map((t) => t.value),
      attendance: d.attendance?.value,
      latePolicy: d.latePolicy?.value,
      unitLabel: 'week',
      units: d.units.map((u) => u.value),
      items: d.items.map((i) => ({ ...i.value, date: i.value.date! })),
    };
  }

  it('imports confirmed details, keeps the original file, and never duplicates on re-import', async () => {
    const { courseId } = await setup();
    const doc = await uploadDocument({ file: Object.assign(new Blob([SAMPLE], { type: 'text/plain' }), { name: 'BIO210-syllabus.txt' }), title: 'Syllabus', kind: 'syllabus', courseId });
    const fp = parseSyllabus(SAMPLE).fingerprint;
    const r1 = await applySyllabusImport({ courseId, documentId: doc.id, fingerprint: fp, selection: selectAll(SAMPLE) });
    expect(r1.created).toEqual({ assignments: 3, exams: 2, units: 3, categories: 4, textbooks: 2 });

    const c = (await db.courses.get(courseId))!;
    expect(c).toMatchObject({ title: 'Microbiology for Health Sciences', credits: 4, unitLabel: 'week' });
    expect(c.objectives!.split('\n')).toHaveLength(3);
    const policy = await ensurePolicy(courseId);
    expect(policy).toMatchObject({ method: 'weighted', display: 'both' });
    expect(policy.scale).toHaveLength(8);
    expect(policy.latePolicy).toMatch(/10% per day/);
    const ins = await db.instructors.toArray();
    expect(ins).toHaveLength(1);
    expect(c.instructorId).toBe(ins[0].id);

    // Items are linked to the right category and unit, keep the stated time, and note when none was stated.
    const disc = (await db.assignments.toArray()).find((a) => a.title === 'Discussion 1')!;
    const week2 = (await db.units.toArray()).find((u) => u.number === 2)!;
    expect(disc.unitId).toBe(week2.id);
    expect((await db.gradingCategories.get(disc.categoryId!))!.name).toBe('Discussions');
    expect(disc.notes).toMatch(/No time was stated/);
    const quiz = (await db.assignments.toArray()).find((a) => a.title === 'Quiz 1')!;
    expect(new Date(quiz.dueAt!).getHours()).toBe(23);
    expect(quiz.notes).toBeUndefined();
    expect(quiz.source?.kind).toBe('syllabus');

    // Second import of the same syllabus: recognised, and nothing is created twice.
    expect(await previousImports(courseId, fp)).toHaveLength(1);
    const sel = selectAll(SAMPLE);
    expect((await findExisting(courseId, sel.items, sel.units)).items.every(Boolean)).toBe(true);
    const r2 = await applySyllabusImport({ courseId, documentId: doc.id, fingerprint: fp, selection: sel });
    expect(r2.created).toEqual({ assignments: 0, exams: 0, units: 0, categories: 0, textbooks: 0 });
    expect(await db.assignments.count()).toBe(3);
    expect(await db.exams.count()).toBe(2);
    expect(await db.instructors.count()).toBe(1);
    expect((await db.courses.get(courseId))!.objectives!.split('\n')).toHaveLength(3);
    expect(await db.documentBlobs.get(doc.id)).toBeTruthy(); // original kept
  });

  it('suggests a course for a document from its file name (only when unambiguous)', () => {
    const courses = [{ id: 'a', code: 'BIO 210' }, { id: 'b', code: 'ENG 102' }];
    expect(suggestCourseForFile('BIO210 lecture 3.pdf', courses)).toBe('a');
    expect(suggestCourseForFile('notes.pdf', courses)).toBeNull();
  });
});

describe('grading structure, completion and history', () => {
  it('saves categories and moves grades off removed ones without deleting them', async () => {
    const { courseId } = await setup();
    await saveCategories(courseId, [{ name: 'Exams', weight: 60, dropLowest: null }, { name: 'Labs', weight: 40, dropLowest: 1 }]);
    const cats = await db.gradingCategories.where('courseId').equals(courseId).toArray();
    const labs = cats.find((c) => c.name === 'Labs')!;
    expect(labs.dropLowest).toBe(1);
    const g = await createRecord('grades', { courseId, categoryId: labs.id, label: 'Lab 1', pointsEarned: 9, pointsPossible: 10, isProjection: 0 });
    await saveCategories(courseId, [{ id: cats.find((c) => c.name === 'Exams')!.id, name: 'Exams', weight: 100, dropLowest: null }]);
    expect(await db.gradingCategories.where('courseId').equals(courseId).count()).toBe(1);
    expect((await db.grades.get(g.id))!.categoryId).toBeNull();
  });

  it('finishing, repeating and archiving a course keep its full history', async () => {
    const { courseId, termId, schoolId } = await setup();
    const a = await addAssignment({ courseId, title: 'Paper', kind: 'paper', dueAt: null, priority: 'normal', estimatedMinutes: null, pointsPossible: 100, categoryId: null, description: '', stepsText: '' });
    const grade = await createRecord('grades', { courseId, assignmentId: a.id, label: 'Paper', pointsEarned: 50, pointsPossible: 100, isProjection: 0 });
    const doc = await uploadDocument({ file: new Blob(['x'], { type: 'text/plain' }), title: 'Notes', kind: 'notes', courseId });
    const session = await createRecord('studySessions', { courseId, title: 'Study', status: 'completed', actualMinutes: 30 });
    await finishCourse(courseId, { status: 'completed', finalGrade: 'F', finalPercent: 50, creditEarned: false });
    expect(await db.courses.get(courseId)).toMatchObject({ status: 'completed', creditEarned: 0, finalGrade: 'F' });

    const t2 = await saveTerm({ schoolId, name: 'Summer 2027', termType: 'summer', startDate: '2027-06-01', endDate: '2027-07-30', status: 'planned' });
    const again = await repeatCourse(courseId, t2);
    expect(await db.courses.get(again)).toMatchObject({ repeatOfCourseId: courseId, status: 'planned', termId: t2 });
    expect(await db.assignments.where('courseId').equals(again).count()).toBe(0);

    await archiveRecord('courses', courseId);
    expect(await db.assignments.get(a.id)).toMatchObject({ archived: 1 });
    expect(await db.grades.get(grade.id)).toMatchObject({ archived: 1, pointsEarned: 50 });
    expect(await db.documents.get(doc.id)).toMatchObject({ courseId, archived: 0 });
    expect(await db.studySessions.get(session.id)).toMatchObject({ courseId, actualMinutes: 30 });
    expect(await db.courses.get(again)).toMatchObject({ repeatOfCourseId: courseId });
    await restoreRecord('courses', courseId);
    expect(await db.assignments.get(a.id)).toMatchObject({ archived: 0 });
    expect(await db.terms.get(termId)).toBeTruthy();
  });
});
