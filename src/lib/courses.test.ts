import { describe, expect, it } from 'vitest';
import type { Course, CourseUnit, Grade, GradingCategory, GradingPolicy, Term } from '../db/schema';
import {
  academicHistory,
  courseStanding,
  currentUnit,
  findDuplicateAssignment,
  findDuplicateCourse,
  findDuplicateInstructor,
  letterFor,
  registeredCredits,
  targetPercent,
  termOverlaps,
  timing,
  unitName,
  unitProgress,
  weeklyUnitPlan,
} from './courses';

const base = { createdAt: '', updatedAt: '', archived: 0 as const, isDemo: 0 as const };
const term = (id: string, start: string, end: string | null, extra: Partial<Term> = {}): Term => ({ ...base, id, schoolId: 's', name: id, termType: 'semester', startDate: start, endDate: end, status: 'planned', ...extra });
const course = (id: string, extra: Partial<Course> = {}): Course => ({ ...base, id, schoolId: 's', termId: 't', code: id.toUpperCase(), title: id, deliveryMode: 'online', status: 'active', ...extra });
const grade = (pe: number | null, pp: number | null, extra: Partial<Grade> = {}): Grade => ({ ...base, id: Math.random().toString(36), courseId: 'c', label: 'g', pointsEarned: pe, pointsPossible: pp, isProjection: 0, ...extra });
const cat = (id: string, weight: number | null, dropLowest = 0): GradingCategory => ({ ...base, id, courseId: 'c', name: id, weight, dropLowest, sortOrder: 0 });
const policy = (extra: Partial<GradingPolicy> = {}): GradingPolicy => ({ ...base, id: 'p', courseId: 'c', method: 'points', display: 'both', scale: [], ...extra });
const SCALE = [
  { letter: 'A', min: 90, points: 4 },
  { letter: 'B', min: 80, points: 3 },
  { letter: 'C', min: 70, points: 2 },
  { letter: 'F', min: 0, points: 0 },
];

describe('term timing', () => {
  it('counts elapsed and remaining days, and break days ahead', () => {
    const t = timing({ startDate: '2027-01-11', endDate: '2027-01-31', breaks: [{ startDate: '2027-01-25', endDate: '2027-01-27' }] }, new Date(2027, 0, 21, 15));
    expect(t).toMatchObject({ phase: 'in_progress', totalDays: 21, elapsedDays: 10, remainingDays: 11, percent: 48, breakDaysRemaining: 3, instructionalDaysRemaining: 8 });
  });
  it('handles upcoming, ended and open-ended (rolling / self-paced) terms', () => {
    expect(timing({ startDate: '2027-02-01', endDate: '2027-03-01' }, new Date(2027, 0, 25))).toMatchObject({ phase: 'upcoming', startsInDays: 7, elapsedDays: 0 });
    expect(timing({ startDate: '2026-09-01', endDate: '2026-12-15' }, new Date(2027, 0, 25))).toMatchObject({ phase: 'ended', remainingDays: 0, percent: 100 });
    expect(timing({ startDate: '2027-01-01', endDate: null }, new Date(2027, 0, 11))).toMatchObject({ phase: 'open_ended', elapsedDays: 10, remainingDays: null, percent: null });
  });
  it('finds overlapping terms, including open-ended ones', () => {
    const map = termOverlaps([term('fall', '2026-08-24', '2026-12-12'), term('eight', '2026-10-19', '2026-12-13'), term('spring', '2027-01-11', '2027-05-01'), term('self', '2026-12-01', null)]);
    expect(map.get('fall')!.map((t) => t.id).sort()).toEqual(['eight', 'self']);
    expect(map.get('spring')!.map((t) => t.id)).toEqual(['self']);
  });
  it('totals registered credits without guessing missing values', () => {
    const r = registeredCredits('t', [course('a', { credits: 3 }), course('b', { credits: 4 }), course('c', { credits: null }), course('d', { credits: 3, status: 'withdrawn' })]);
    expect(r).toEqual({ credits: 7, courses: 3, missing: 1 });
  });
});

describe('units', () => {
  const unit = (id: string, n: number, s: string | null, e: string | null, extra: Partial<CourseUnit> = {}): CourseUnit => ({ ...base, id, courseId: 'c', number: n, title: `Week ${n}`, startDate: s, endDate: e, sortOrder: n, ...extra });
  const units = [unit('u1', 1, '2027-01-11', '2027-01-17'), unit('u2', 2, '2027-01-18', '2027-01-24'), unit('u3', 3, '2027-02-01', '2027-02-07')];
  it('finds the current unit from dates, honours a manual choice, and reports gaps', () => {
    expect(currentUnit({ currentUnitId: null }, units, new Date(2027, 0, 19)).unit?.id).toBe('u2');
    expect(currentUnit({ currentUnitId: 'u3' }, units, new Date(2027, 0, 19))).toMatchObject({ how: 'manual', unit: { id: 'u3' } });
    const gap = currentUnit({ currentUnitId: null }, units, new Date(2027, 0, 27));
    expect(gap.unit).toBeNull();
    expect(gap.next?.id).toBe('u3');
  });
  it('measures unit progress from its own requirements, with manual status winning', () => {
    const a = [
      { ...base, id: 'a1', courseId: 'c', unitId: 'u1', title: 'x', status: 'submitted', priority: 'normal' },
      { ...base, id: 'a2', courseId: 'c', unitId: 'u1', title: 'y', status: 'not_started', priority: 'normal' },
    ] as never[];
    const items = [{ ...base, id: 'r', courseId: 'c', unitId: 'u1', kind: 'reading', title: 'Ch 1', required: 1, done: 1 }, { ...base, id: 'o', courseId: 'c', unitId: 'u1', kind: 'reading', title: 'opt', required: 0, done: 0 }] as never[];
    expect(unitProgress(units[0], a, [], items)).toMatchObject({ done: 2, total: 3, percent: 67, status: 'in_progress', manual: false });
    expect(unitProgress({ ...units[0], manualStatus: 'completed' }, a, [], items).status).toBe('completed');
    expect(unitProgress(units[1], a, [], items)).toMatchObject({ total: 0, percent: null, status: 'not_started' });
  });
  it('plans weekly units across course dates and names them with the course’s word', () => {
    const plan = weeklyUnitPlan('2027-01-11', '2027-01-27', 'Module');
    expect(plan.map((p) => [p.title, p.startDate, p.endDate])).toEqual([
      ['Module 1', '2027-01-11', '2027-01-17'],
      ['Module 2', '2027-01-18', '2027-01-24'],
      ['Module 3', '2027-01-25', '2027-01-27'],
    ]);
    expect(unitName({ unitLabel: 'module' }, { number: 2, title: 'Cells' })).toBe('Module 2: Cells');
    expect(unitName({ unitLabel: 'week' }, { number: 2, title: 'Week 2' })).toBe('Week 2');
  });
});

describe('grading under each course’s own policy', () => {
  it('uses the course scale for letters — and gives none without a scale', () => {
    expect(letterFor(85, SCALE)).toBe('B');
    expect(letterFor(85, [])).toBeNull();
    expect(targetPercent('B', SCALE)).toBe(80);
    expect(targetPercent('92%', [])).toBe(92);
    expect(targetPercent('B', [])).toBeNull();
  });
  it('points-based: extra credit adds earned points but not possible points', () => {
    const s = courseStanding('c', policy({ scale: SCALE }), [grade(80, 100), grade(5, 0, { extraCredit: 1 })], []);
    expect(s).toMatchObject({ percent: 85, letter: 'B', basis: 'points', extraCreditPoints: 5 });
  });
  it('weighted: drops the lowest and never counts ungraded work', () => {
    const cats = [cat('exams', 60), cat('quizzes', 40, 1)];
    const g = [grade(90, 100, { categoryId: 'exams' }), grade(5, 10, { categoryId: 'quizzes' }), grade(10, 10, { categoryId: 'quizzes' }), grade(null, 10, { categoryId: 'quizzes' })];
    expect(courseStanding('c', policy({ method: 'weighted' }), g, cats)).toMatchObject({ percent: 94, basis: 'weighted', letter: null });
  });
  it('weighted with no weights entered says so instead of guessing', () => {
    const s = courseStanding('c', policy({ method: 'weighted' }), [grade(9, 10)], [cat('x', null)]);
    expect(s.percent).toBeNull();
    expect(s.notes.join(' ')).toMatch(/no category weights/);
  });
  it('pass/fail uses outcomes and the stated pass mark', () => {
    const pf = policy({ method: 'pass_fail', passThreshold: 75 });
    expect(courseStanding('c', pf, [grade(null, null, { outcome: 'pass' }), grade(null, null, { outcome: 'competent' })], [])).toMatchObject({ passFail: { passed: 2, failed: 0 }, passing: true });
    expect(courseStanding('c', pf, [grade(70, 100)], []).passing).toBe(false);
    expect(courseStanding('c', pf, [grade(null, null, { outcome: 'not_yet_competent' })], []).passing).toBe(false);
  });
  it('ignores what-if projections', () => {
    expect(courseStanding('c', policy(), [grade(10, 100, { isProjection: 1 })], []).percent).toBeNull();
  });
});

describe('academic history', () => {
  it('counts attempted vs earned credits, repeats and withdrawals; GPA only with grade points', () => {
    const t1 = term('t', '2026-01-10', '2026-05-01');
    const courses = [
      course('bio', { credits: 4, status: 'completed', finalGrade: 'A', finalPercent: 94, creditEarned: 1 }),
      course('chem', { credits: 3, status: 'completed', finalGrade: 'F', finalPercent: 52, creditEarned: 0 }),
      course('eng', { credits: 3, status: 'withdrawn' }),
      course('chem2', { termId: null, code: 'CHEM', credits: 3, status: 'active', repeatOfCourseId: 'chem' }),
    ];
    const policies = [policy({ courseId: 'bio', scale: SCALE }), policy({ courseId: 'chem', scale: SCALE })];
    const h = academicHistory({ terms: [t1], courses, policies });
    const spring = h.find((x) => x.term?.id === 't')!;
    expect(spring).toMatchObject({ attempted: 10, earned: 4, averagePercent: 73, gpa: 2.29 });
    expect(spring.courses.find((c) => c.course.id === 'chem')!.repeated).toBe('repeated_later');
    expect(h.find((x) => !x.term)!.courses[0].repeated).toBe('repeat');
    const noPoints = academicHistory({ terms: [t1], courses, policies: [] }).find((x) => x.term)!;
    expect(noPoints.gpa).toBeNull();
    expect(noPoints.gpaNote).toMatch(/grade points/);
  });
});

describe('duplicate detection', () => {
  it('matches assignments by course, title and due day', () => {
    const list = [{ courseId: 'c', title: 'Discussion 1: Cells', dueAt: '2027-01-21T23:59:00' }];
    expect(findDuplicateAssignment(list, { courseId: 'c', title: 'discussion 1 – cells', dueAt: '2027-01-21T12:00:00' })).toBeTruthy();
    expect(findDuplicateAssignment(list, { courseId: 'c', title: 'Discussion 1: Cells', dueAt: '2027-02-21T12:00:00' })).toBeUndefined();
    expect(findDuplicateAssignment(list, { courseId: 'x', title: 'Discussion 1: Cells', dueAt: null })).toBeUndefined();
  });
  it('matches courses by school, term and code', () => {
    const list = [course('a', { code: 'BIO 210' })];
    expect(findDuplicateCourse(list, { schoolId: 's', termId: 't', code: 'bio-210', title: 'Other' })).toBeTruthy();
    expect(findDuplicateCourse(list, { schoolId: 's', termId: 't2', code: 'BIO 210', title: 'x' })).toBeUndefined();
  });
  it('matches instructors by name (ignoring titles) at the same school, or by email', () => {
    const list = [{ ...base, id: 'i', name: 'Jordan Ellis', schoolId: 's', email: 'je@x.edu' }];
    expect(findDuplicateInstructor(list, { name: 'Dr. Jordan Ellis', schoolId: 's' })).toBeTruthy();
    expect(findDuplicateInstructor(list, { name: 'J. Ellis', email: 'JE@x.edu' })).toBeTruthy();
    expect(findDuplicateInstructor(list, { name: 'Jordan Ellis', schoolId: 'other' })).toBeUndefined();
  });
});
