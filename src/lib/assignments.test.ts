import { describe, expect, it } from 'vitest';
import type { Assignment, AssignmentFilters, AssignmentSubtask, Course, StudySession, Term } from '../db/schema';
import { addDays } from './academics';
import {
  activeFilterCount,
  actualSpent,
  assignmentStats,
  countdown,
  deadlineInfo,
  groupAssignments,
  importanceFor,
  inView,
  isInbox,
  matchesFilters,
  newSteps,
  occurrenceDates,
  occurrenceTitle,
  parsePasted,
  smartPriority,
  sortAssignments,
  targetInfo,
  workloadWarnings,
  type SmartPriority,
} from './assignments';

const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archived: 0 as const, isDemo: 0 as const };
let n = 0;
const id = () => `a${++n}`;
const NOW = new Date(2026, 8, 7, 9, 0); // Mon 7 Sep 2026, 09:00 local
const at = (dayOffset: number, h: number, m = 0) => {
  const d = addDays(new Date(2026, 8, 7), dayOffset);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const A = (p: Partial<Assignment> = {}): Assignment => ({ ...base, id: id(), courseId: 'c1', title: 'Work', status: 'not_started', priority: 'normal', ...p });
const S = (assignmentId: string, p: Partial<AssignmentSubtask> = {}): AssignmentSubtask => ({ ...base, id: id(), assignmentId, title: 'Step', sortOrder: 0, done: 0, ...p });
const ctx = (assignments: Assignment[], steps: AssignmentSubtask[] = []) => ({ assignments, steps, categories: [], exams: [], now: NOW });

describe('deadlines', () => {
  it('labels each band', () => {
    expect(deadlineInfo(A({ dueAt: at(-2, 9) }), NOW, 1)).toMatchObject({ key: 'overdue', label: 'Overdue · 2 days', tone: 'danger' });
    expect(deadlineInfo(A({ dueAt: at(0, 8) }), NOW, 1)).toMatchObject({ key: 'overdue', label: 'Overdue' });
    expect(deadlineInfo(A({ dueAt: at(0, 23, 59) }), NOW, 1)).toMatchObject({ key: 'today', tone: 'urgent' });
    expect(deadlineInfo(A({ dueAt: at(1, 9) }), NOW, 1).key).toBe('tomorrow');
    expect(deadlineInfo(A({ dueAt: at(3, 9) }), NOW, 1)).toMatchObject({ key: 'soon', label: 'Due in 3 days' });
    expect(deadlineInfo(A({ dueAt: at(5, 9) }), NOW, 1).key).toBe('week'); // Saturday, same Monday-start week
    expect(deadlineInfo(A({ dueAt: at(9, 9) }), NOW, 1).key).toBe('upcoming');
    expect(deadlineInfo(A({}), NOW, 1).key).toBe('none');
    expect(deadlineInfo(A({ dueAt: at(-2, 9), status: 'submitted' }), NOW, 1)).toMatchObject({ key: 'done', label: 'Submitted' });
  });

  it('counts down and up', () => {
    expect(countdown(at(2, 13), NOW)).toBe('2 days 4 h left');
    expect(countdown(at(0, 7), NOW)).toBe('Overdue by 2 h');
    expect(countdown(null, NOW)).toBeNull();
  });

  it('describes a personal target date', () => {
    expect(targetInfo(A({ targetAt: at(-1, 9), dueAt: at(2, 9) }), NOW)).toMatchObject({ passed: true, afterDue: false });
    expect(targetInfo(A({ targetAt: at(4, 9), dueAt: at(2, 9) }), NOW)?.afterDue).toBe(true);
    expect(targetInfo(A({}), NOW)).toBeNull();
  });
});

describe('smart priority', () => {
  it('makes overdue and due-within-a-day work critical, with reasons', () => {
    const p = smartPriority(A({ dueAt: at(-1, 9) }), ctx([]));
    expect(p.level).toBe('critical');
    expect(p.reasons[0]).toMatch(/^Overdue by/);
    expect(smartPriority(A({ dueAt: at(0, 20) }), ctx([])).level).toBe('critical');
  });

  it('rises with weight and tight remaining workload', () => {
    const light = smartPriority(A({ dueAt: at(10, 9) }), ctx([]));
    const heavy = A({ dueAt: at(2, 9), weightPercent: 25, estimatedMinutes: 900 });
    const p = smartPriority(heavy, ctx([heavy]));
    expect(light.level).toBe('low');
    expect(p.level).toBe('critical');
    expect(p.reasons.join(' ')).toMatch(/25% of the grade/);
    expect(p.reasons.join(' ')).toMatch(/tight for the time remaining/);
  });

  it('says what is unknown rather than guessing', () => {
    const p = smartPriority(A({}), ctx([]));
    expect(p.reasons).toContain('No due date yet');
    expect(p.reasons).toContain('No time estimate yet');
    expect(p.weight).toBeNull();
  });

  it('counts completed steps toward progress', () => {
    const a = A({ dueAt: at(5, 9), status: 'in_progress' });
    const steps = [S(a.id, { done: 1, estimatedMinutes: 30 }), S(a.id, { done: 1, estimatedMinutes: 30 }), S(a.id, { done: 1, estimatedMinutes: 30 }), S(a.id, { estimatedMinutes: 30 })];
    const p = smartPriority(a, ctx([a], steps));
    expect(p.progress).toBe(75);
    expect(p.remaining.minutes).toBe(30);
    expect(p.reasons).toContain('Nearly done (75%)');
  });

  it('raises work that another assignment depends on, and names blockers', () => {
    const outline = A({ title: 'Outline', dueAt: at(6, 9) });
    const paper = A({ title: 'Paper', dueAt: at(5, 9), dependsOn: [outline.id] });
    const all = [outline, paper];
    expect(smartPriority(outline, ctx(all)).reasons).toContain('Needed before: Paper');
    expect(smartPriority(paper, ctx(all)).reasons).toContain('Waiting on: Outline');
    const alone = smartPriority({ ...outline }, ctx([outline]));
    expect(smartPriority(outline, ctx(all)).score).toBeGreaterThan(alone.score);
  });

  it('respects a manual override and explains it', () => {
    const p = smartPriority(A({ dueAt: at(20, 9), priorityOverride: 'high' }), ctx([]));
    expect(p.level).toBe('high');
    expect(p.suggested).toBe('low');
    expect(p.overridden).toBe(true);
    expect(p.reasons[0]).toBe('You set this to high (suggested: low)');
    expect(importanceFor('critical')).toBe('high');
    expect(importanceFor('medium')).toBe('normal');
    expect(importanceFor('low')).toBe('low');
  });

  it('treats finished work as low', () => {
    expect(smartPriority(A({ dueAt: at(-1, 9), status: 'graded' }), ctx([])).level).toBe('low');
  });
});

describe('views, filters and sorting', () => {
  const today = A({ title: 'Quiz 1', dueAt: at(0, 22), kind: 'quiz' });
  const week = A({ title: 'Essay draft', dueAt: at(4, 9), kind: 'essay', courseId: 'c2' });
  const later = A({ title: 'Project', dueAt: at(20, 9), kind: 'project' });
  const late = A({ title: 'Reading 2', dueAt: at(-1, 9), kind: 'reading' });
  const done = A({ title: 'Post 1', dueAt: at(-3, 9), status: 'submitted' });
  const inbox = A({ title: 'Something from Canvas', courseId: null, inbox: 1 });
  const all = [today, week, later, late, done, inbox];
  const v = (view: Parameters<typeof inView>[1]) => all.filter((a) => inView(a, view, { now: NOW, weekStartsOn: 1 })).map((a) => a.title);

  it('puts each assignment in the right view', () => {
    expect(v('today')).toEqual(['Quiz 1']);
    expect(v('week')).toEqual(['Quiz 1', 'Essay draft']);
    expect(v('upcoming')).toEqual(['Project', 'Something from Canvas']);
    expect(v('overdue')).toEqual(['Reading 2']);
    expect(v('completed')).toEqual(['Post 1']);
    expect(v('inbox')).toEqual(['Something from Canvas']);
    expect(v('board')).toHaveLength(6);
    expect(isInbox(A({ courseId: null }))).toBe(true);
  });

  const courses = [
    { ...base, id: 'c1', code: 'NUR 210', title: 'Pharmacology', termId: 't1' },
    { ...base, id: 'c2', code: 'ENG 101', title: 'Composition', termId: 't2' },
  ] as Course[];
  const terms = [
    { ...base, id: 't1', name: 'Fall 2026' },
    { ...base, id: 't2', name: 'Fall B 2026' },
  ] as Term[];
  const fctx = { courses, priorities: new Map<string, SmartPriority>() };
  const none: AssignmentFilters = { q: '', courseId: null, termId: null, kind: null, priority: null, status: null };

  it('filters by course, semester, category and search words', () => {
    expect(all.filter((a) => matchesFilters(a, { ...none, courseId: 'c2' }, fctx)).map((a) => a.title)).toEqual(['Essay draft']);
    expect(all.filter((a) => matchesFilters(a, { ...none, termId: 't1' }, fctx))).toHaveLength(4);
    expect(all.filter((a) => matchesFilters(a, { ...none, kind: 'quiz' }, fctx))).toEqual([today]);
    expect(all.filter((a) => matchesFilters(a, { ...none, q: 'pharm quiz' }, fctx))).toEqual([today]);
    expect(activeFilterCount({ ...none, q: ' x ', kind: 'quiz' })).toBe(2);
  });

  it('sorts by due date with finished work last, and groups by course and semester', () => {
    expect(sortAssignments(all, 'due', fctx).map((a) => a.title)).toEqual(['Reading 2', 'Quiz 1', 'Essay draft', 'Project', 'Something from Canvas', 'Post 1']);
    const byCourse = groupAssignments(all, 'course', courses, terms);
    expect(byCourse.map((g) => g.title)).toEqual(['ENG 101 · Composition', 'NUR 210 · Pharmacology', 'Not filed under a course']);
    expect(groupAssignments(all, 'term', courses, terms).map((g) => g.title)).toEqual(['Fall 2026', 'Fall B 2026', 'Not filed under a course']);
  });
});

describe('workload warnings', () => {
  it('flags days with two or more major assignments, and says why', () => {
    const paper = A({ kind: 'paper', dueAt: at(3, 23) });
    const exam = A({ kind: 'homework', dueAt: at(3, 9), weightPercent: 15 });
    const small = A({ kind: 'quiz', dueAt: at(4, 9) });
    const other = A({ kind: 'essay', dueAt: at(4, 9) });
    const w = workloadWarnings([paper, exam, small, other], (a) => a.weightPercent ?? null, NOW);
    expect(w).toHaveLength(1);
    expect(w[0].items.map((i) => i.why)).toEqual(['research paper', 'worth 15% of the grade']);
  });
});

describe('analytics', () => {
  it('counts only real data', () => {
    const a1 = A({ dueAt: at(1, 9), estimatedMinutes: 120 });
    const a2 = A({ dueAt: at(-1, 9) });
    const a3 = A({ dueAt: at(-2, 23), status: 'submitted', submittedAt: at(-2, 20), estimatedMinutes: 60, actualMinutes: 30 });
    const a4 = A({ dueAt: at(-5, 9), status: 'graded', submittedAt: at(-4, 9) });
    const archived = A({ archived: 1, dueAt: at(1, 9) });
    const sessions: StudySession[] = [{ ...base, id: 's1', assignmentId: a3.id, title: 'Focus', actualMinutes: 45, status: 'completed' } as StudySession];
    const s = assignmentStats({ assignments: [a1, a2, a3, a4, archived], steps: [], sessions, now: NOW, weekStartsOn: 1 });
    expect(s).toMatchObject({ active: 2, completed: 2, overdue: 1, dueThisWeek: 1 });
    expect(s.remaining).toEqual({ minutes: 120, unestimated: 1 });
    expect(s.onTime).toEqual({ onTime: 1, late: 1, rate: 50 });
    expect(s.estimateVsActual.count).toBe(1);
    expect(s.estimateVsActual.estimated).toBe(60);
    expect(actualSpent(a3, sessions)).toBe(75);
    expect(s.estimateVsActual.actual).toBe(75);
    expect(s.weekly).toEqual({ due: 1, done: 0, rate: 0 }); // only a1 is due Mon 7 – Sun 13 Sep, still open
  });
});

describe('repeating assignments', () => {
  it('lists each due date from start to end on the chosen weekday', () => {
    const occ = occurrenceDates({ startDate: '2026-09-01', endDate: '2026-09-30', dueWeekday: 0, frequency: 'weekly' });
    expect(occ.map((o) => o.date)).toEqual(['2026-09-06', '2026-09-13', '2026-09-20', '2026-09-27']);
    expect(occ.map((o) => o.key)).toEqual(['1', '2', '3', '4']);
    expect(occurrenceDates({ startDate: '2026-09-01', endDate: '2026-09-30', dueWeekday: 0, frequency: 'biweekly' }).map((o) => o.date)).toEqual(['2026-09-06', '2026-09-20']);
    expect(occurrenceDates({ startDate: '2026-09-30', endDate: '2026-09-01', dueWeekday: 0, frequency: 'weekly' })).toEqual([]);
    expect(occurrenceTitle({ title: 'Discussion post' }, 3)).toBe('Discussion post 3');
  });
});

describe('step templates', () => {
  it('adds only steps that are not there yet', () => {
    const t = ['Review instructions', 'Find sources', 'find  sources', 'Proofread'].map((title) => ({ title }));
    expect(newSteps(['review instructions'], t).map((s) => s.title)).toEqual(['Find sources', 'Proofread']);
  });
});

describe('pasted instructions', () => {
  it('suggests title, due date, availability and points from a Canvas page', () => {
    const text = `Week 3 Discussion: Medication Safety
Due Sep 20 by 11:59pm   Points 25   Submitting a text entry box
Available Sep 14 at 12am - Sep 20 at 11:59pm
Respond to the prompt below…`;
    const f = parsePasted(text, NOW);
    expect(f.title?.value).toBe('Week 3 Discussion: Medication Safety');
    expect(f.due?.value).toEqual({ date: '2026-09-20', time: '23:59' });
    expect(f.points?.value).toBe(25);
    expect(f.available?.value.date).toBe('2026-09-14');
  });

  it('finds nothing when nothing is written', () => {
    const f = parsePasted('Write about what you learned this week.\nUse APA format.', NOW);
    expect(f.due).toBeUndefined();
    expect(f.points).toBeUndefined();
  });
});
