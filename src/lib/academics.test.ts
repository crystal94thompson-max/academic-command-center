import { defaultPlanning } from '../db/preferences';
import { describe, expect, it } from 'vitest';
import type { Assignment, AssignmentSubtask, ClassSchedule, Exam, Grade, GradingCategory, PersonalSchedule, ScheduleException, StudySession } from '../db/schema';
import {
  addDays,
  applyOverride,
  assignmentProgress,
  buildDay,
  courseGrade,
  courseProgress,
  dateKey,
  forecast,
  gradableItems,
  gradingWeight,
  loadLevel,
  nextStep,
  remainingWork,
  routinePeriodKey,
  scorePriorities,
  startOfWeek,
  weekSummary,
} from './academics';

const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archived: 0 as const, isDemo: 0 as const };
let n = 0;
const id = () => `id${++n}`;
const NOW = new Date(2026, 8, 7, 9, 0); // Mon 7 Sep 2026, 09:00 local
const at = (dayOffset: number, h: number, m = 0) => {
  const d = addDays(new Date(2026, 8, 7), dayOffset);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const A = (p: Partial<Assignment>): Assignment => ({ ...base, id: id(), courseId: 'c1', title: 'A', status: 'not_started', priority: 'normal', ...p });
const S = (assignmentId: string, p: Partial<AssignmentSubtask>): AssignmentSubtask => ({ ...base, id: id(), assignmentId, title: 's', sortOrder: 0, done: 0, ...p });
const C = (p: Partial<GradingCategory>): GradingCategory => ({ ...base, id: id(), courseId: 'c1', name: 'cat', sortOrder: 0, ...p });
const G = (p: Partial<Grade>): Grade => ({ ...base, id: id(), courseId: 'c1', label: 'g', isProjection: 0, ...p });
const E = (p: Partial<Exam>): Exam => ({ ...base, id: id(), courseId: 'c1', title: 'Exam', examType: 'midterm', status: 'upcoming', ...p });

describe('progress and remaining work', () => {
  it('uses steps first, then manual percentage, then status', () => {
    const a = A({});
    expect(assignmentProgress(a, [S(a.id, { done: 1 }), S(a.id, {}), S(a.id, {}), S(a.id, { done: 1 })])).toBe(50);
    expect(assignmentProgress(A({ status: 'in_progress', progressPercent: 30 }), [])).toBe(30);
    expect(assignmentProgress(A({ status: 'in_progress' }), [])).toBeNull();
    expect(assignmentProgress(A({ status: 'submitted' }), [])).toBe(100);
  });

  it('never invents remaining work when nothing was estimated', () => {
    expect(remainingWork(A({}), [])).toEqual({ minutes: null, partial: false });
    expect(remainingWork(A({ estimatedMinutes: 120, progressPercent: 25, status: 'in_progress' }), [])).toEqual({ minutes: 90, partial: false });
    const a = A({});
    expect(remainingWork(a, [S(a.id, { estimatedMinutes: 30 }), S(a.id, { estimatedMinutes: 45, done: 1 }), S(a.id, { estimatedMinutes: 20 })]).minutes).toBe(50);
    const b = A({});
    expect(remainingWork(b, [S(b.id, { estimatedMinutes: 30 }), S(b.id, {})])).toEqual({ minutes: 30, partial: true });
    expect(remainingWork(A({ status: 'submitted', estimatedMinutes: 60 }), []).minutes).toBe(0);
  });

  it('finds the next unfinished step in order', () => {
    const a = A({});
    const steps = [S(a.id, { title: 'third', sortOrder: 2 }), S(a.id, { title: 'first', sortOrder: 0, done: 1 }), S(a.id, { title: 'second', sortOrder: 1 })];
    expect(nextStep(a, steps)?.title).toBe('second');
  });
});

describe('grading weight', () => {
  it('splits a weighted category by points', () => {
    const cat = C({ weight: 40 });
    const a1 = A({ categoryId: cat.id, pointsPossible: 30 });
    const a2 = A({ categoryId: cat.id, pointsPossible: 10 });
    const items = gradableItems([a1, a2], []);
    expect(gradingWeight(items[0], [cat], items)).toBe(30);
    expect(gradingWeight(items[1], [cat], items)).toBe(10);
  });
  it('splits evenly without points, and falls back to points for unweighted courses', () => {
    const cat = C({ weight: 30 });
    const items = gradableItems([A({ categoryId: cat.id }), A({ categoryId: cat.id }), A({ categoryId: cat.id })], []);
    expect(gradingWeight(items[0], [cat], items)).toBe(10);
    const pts = gradableItems([A({ pointsPossible: 25 })], [E({ pointsPossible: 75 })]);
    expect(gradingWeight(pts[0], [], pts)).toBe(25);
  });
  it('returns null when the weight cannot be known', () => {
    const items = gradableItems([A({})], []);
    expect(gradingWeight(items[0], [], items)).toBeNull();
    const cat = C({ weight: 50 });
    const it2 = gradableItems([A({})], []); // no category on a weighted course
    expect(gradingWeight(it2[0], [cat], it2)).toBeNull();
  });
});

describe('course grade', () => {
  it('weights categories and normalises over categories with grades', () => {
    const exams = C({ weight: 60 });
    const hw = C({ weight: 40 });
    const grades = [G({ categoryId: exams.id, pointsEarned: 80, pointsPossible: 100 }), G({ categoryId: hw.id, pointsEarned: 10, pointsPossible: 10 })];
    expect(courseGrade('c1', grades, [exams, hw]).percent).toBe(88);
    expect(courseGrade('c1', [grades[1]], [exams, hw]).percent).toBe(100); // no exam yet — not counted as zero
  });
  it('ignores projections, ungraded work and drops the lowest when asked', () => {
    const hw = C({ weight: 100, dropLowest: 1 });
    const grades = [
      G({ categoryId: hw.id, pointsEarned: 2, pointsPossible: 10 }),
      G({ categoryId: hw.id, pointsEarned: 9, pointsPossible: 10 }),
      G({ categoryId: hw.id, pointsEarned: 0, pointsPossible: 10, isProjection: 1 }),
      G({ categoryId: hw.id, pointsEarned: null, pointsPossible: 10 }),
    ];
    expect(courseGrade('c1', grades, [hw])).toMatchObject({ percent: 90, count: 1 });
    expect(courseGrade('c1', [], [hw]).percent).toBeNull();
  });
  it('submitted but ungraded assignments do not lower the grade', () => {
    const g = [G({ pointsEarned: 45, pointsPossible: 50 })];
    expect(courseGrade('c1', g, []).percent).toBe(90); // a submitted assignment has no grade record → no zero
  });
});

describe('course progress', () => {
  it('counts finished coursework and the current week', () => {
    const course = { ...base, id: 'c1', schoolId: 's', code: 'X', title: 'X', deliveryMode: 'in_person' as const, status: 'active' as const, startDate: '2026-08-24', endDate: '2026-12-12' };
    const p = courseProgress(course, undefined, [A({ status: 'graded' }), A({}), A({ status: 'excused' })], [E({ status: 'completed' })], NOW);
    expect(p).toMatchObject({ done: 2, total: 3, percent: 67 });
    expect(p.week).toEqual({ n: 3, of: 16 });
  });
});

describe('priorities', () => {
  const ctx = (assignments: Assignment[], exams: Exam[] = [], steps: AssignmentSubtask[] = []) => ({ assignments, exams, steps, categories: [], now: NOW, availableTodayMinutes: 180 });

  it('puts overdue work first, then by urgency, and skips finished work', () => {
    const later = A({ title: 'later', dueAt: at(10, 23) });
    const soon = A({ title: 'soon', dueAt: at(1, 23) });
    const overdue = A({ title: 'overdue', dueAt: at(-1, 23) });
    const done = A({ title: 'done', dueAt: at(0, 23), status: 'submitted' });
    const out = scorePriorities(ctx([later, soon, overdue, done]));
    expect(out.map((i) => i.title)).toEqual(['overdue', 'soon', 'later']);
    expect(out[0].reasons[0]).toMatch(/Past due/);
  });

  it('importance, effort and exams change the order with explained reasons', () => {
    const plain = A({ title: 'plain', dueAt: at(4, 12) });
    const big = A({ title: 'big', dueAt: at(4, 12), priority: 'high', estimatedMinutes: 1800 });
    const exam = E({ title: 'Midterm', startsAt: at(2, 10) });
    const out = scorePriorities(ctx([plain, big], [exam]));
    expect(out.map((i) => i.title)).toEqual(['big', 'Prepare for Midterm', 'plain']);
    expect(out[0].reasons.join(' ')).toMatch(/important/);
    expect(out[0].reasons.join(' ')).toMatch(/start soon/);
    expect(out[1].reasons[0]).toBe('Exam in 2 days');
  });

  it('applies a manual order for today only', () => {
    const a = A({ title: 'a', dueAt: at(1, 9) });
    const b = A({ title: 'b', dueAt: at(5, 9) });
    const c = A({ title: 'c', dueAt: at(6, 9) });
    const items = scorePriorities(ctx([a, b, c]));
    const today = dateKey(NOW);
    const mine = applyOverride(items, { date: today, order: [`assignment:${c.id}`, `assignment:${b.id}`, 'assignment:gone'] }, today);
    expect(mine.map((i) => i.title)).toEqual(['c', 'b', 'a']);
    expect(mine[0].pinned).toBe(true);
    expect(applyOverride(items, { date: '2020-01-01', order: [`assignment:${c.id}`] }, today).map((i) => i.title)).toEqual(['a', 'b', 'c']);
  });
});

describe('daily schedule', () => {
  const planning = { ...defaultPlanning(), dayStart: '08:00', dayEnd: '21:00', minBlockMinutes: 25 };
  const rec = (days: number[], s: string, e: string) => ({ frequency: 'weekly' as const, daysOfWeek: days as never, startTime: s, endTime: e, startDate: '2026-08-01', endDate: null });
  const cls: ClassSchedule = { ...base, id: 'cls', courseId: 'c1', meetingType: 'lecture', recurrence: rec([1], '09:00', '11:00') };
  const work: PersonalSchedule = { ...base, id: 'work', title: 'Shift', category: 'work', flexibility: 'fixed', recurrence: rec([1], '10:00', '16:00') };
  const gym: PersonalSchedule = { ...base, id: 'gym', title: 'Gym', category: 'exercise', flexibility: 'flexible', recurrence: rec([1], '17:00', '18:00') };
  const study: StudySession = { ...base, id: 'st', title: 'Review', status: 'planned', plannedStart: at(0, 18, 30), plannedEnd: at(0, 19, 30) };
  const data = (exceptions: ScheduleException[] = []) => ({
    courses: [{ ...base, id: 'c1', schoolId: 's', code: 'BIO 101', title: 'Biology', deliveryMode: 'in_person' as const, status: 'active' as const }],
    classSchedules: [cls],
    personalSchedules: [work, gym],
    exceptions,
    events: [],
    studySessions: [study],
    exams: [],
    assignments: [A({ title: 'Lab', dueAt: at(0, 23, 59) })],
  });

  it('merges every source, marks fixed vs flexible and reports conflicts without changing anything', () => {
    const plan = buildDay(new Date(2026, 8, 7), data(), planning);
    expect(plan.items.map((i) => i.kind)).toEqual(['class', 'work', 'exercise', 'study', 'deadline']);
    expect(plan.items.find((i) => i.kind === 'exercise')!.fixed).toBe(false);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0].overlapMinutes).toBe(60);
    // Window 08–21 minus fixed class+work 09–16 → 08–09 (60) + 16–21 (300)
    expect(plan.availableMinutes).toBe(360);
    expect(plan.plannedStudyMinutes).toBe(60);
  });

  it('applies one-day changes: cancelled and moved classes', () => {
    const cancelled = buildDay(new Date(2026, 8, 7), data([{ ...base, id: 'x', targetTable: 'classSchedules', targetId: 'cls', date: '2026-09-07', change: 'cancelled' }]), planning);
    expect(cancelled.items[0].cancelled).toBe(true);
    expect(cancelled.conflicts).toHaveLength(0);
    const moved = data([{ ...base, id: 'y', targetTable: 'classSchedules', targetId: 'cls', date: '2026-09-07', change: 'moved', newStart: at(1, 13), newEnd: at(1, 15) }]);
    expect(buildDay(new Date(2026, 8, 7), moved, planning).items.some((i) => i.kind === 'class')).toBe(false);
    expect(buildDay(new Date(2026, 8, 8), moved, planning).items.find((i) => i.kind === 'class')?.changed).toBe('Moved for this day');
  });

  it('counts only time from now on for today', () => {
    const plan = buildDay(new Date(2026, 8, 7), data(), planning, new Date(2026, 8, 7, 17, 0));
    expect(plan.availableMinutes).toBe(240);
  });
});

describe('weekly summary and forecast', () => {
  const ws = startOfWeek(NOW, 1);
  it('summarises the week, separating planned from actual study', () => {
    const sessions: StudySession[] = [
      { ...base, id: 's1', title: 'a', status: 'completed', plannedStart: at(0, 10), plannedEnd: at(0, 11), actualMinutes: 50 },
      { ...base, id: 's2', title: 'b', status: 'planned', plannedStart: at(2, 10), plannedEnd: at(2, 12) },
      { ...base, id: 's3', title: 'c', status: 'completed', plannedStart: at(-8, 10), plannedEnd: at(-8, 11), actualMinutes: 60 },
    ];
    const s = weekSummary({
      assignments: [A({ status: 'submitted', submittedAt: at(0, 8) }), A({ dueAt: at(3, 23) }), A({ dueAt: at(-3, 23) })],
      exams: [E({ startsAt: at(4, 9) })],
      sessions,
      weekStart: ws,
      now: NOW,
    });
    expect(s).toEqual({ completed: 1, remaining: 1, plannedMinutes: 180, actualMinutes: 50, upcomingDeadlines: 1, examsThisWeek: 1 });
  });

  it('forecasts by due week using only recorded estimates', () => {
    const f = forecast({
      assignments: [A({ dueAt: at(2, 9), estimatedMinutes: 120 }), A({ dueAt: at(3, 9) }), A({ dueAt: at(9, 9), estimatedMinutes: 600 }), A({ dueAt: at(-2, 9), estimatedMinutes: 60 })],
      steps: [],
      exams: [E({ startsAt: at(9, 9) })],
      weekStart: ws,
      weeks: 3,
      now: NOW,
      availableOn: () => 60,
    });
    expect(f.weeks[0]).toMatchObject({ estimatedMinutes: 180, unestimated: 1, deadlines: 3, availableMinutes: 420 });
    expect(f.weeks[1]).toMatchObject({ estimatedMinutes: 600, exams: 1, load: 'over' });
    expect(f.weeks[2].load).toBe('none');
    expect(f.busyDays.map((d) => dateKey(d.date))).toEqual(['2026-09-16']);
  });

  it('labels load honestly', () => {
    expect(loadLevel(0, 600, 2, 2)).toBe('unknown');
    expect(loadLevel(100, 600, 0, 1)).toBe('light');
    expect(loadLevel(500, 600, 0, 3)).toBe('heavy');
  });

  it('uses daily and weekly routine periods', () => {
    expect(routinePeriodKey('daily', NOW, 1)).toBe('2026-09-07');
    expect(routinePeriodKey('weekly', new Date(2026, 8, 10), 1)).toBe('week-of-2026-09-07');
    expect(routinePeriodKey('weekly', new Date(2026, 8, 10), 0)).toBe('week-of-2026-09-06');
  });
});
