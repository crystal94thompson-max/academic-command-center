/**
 * Academic calculations used by the dashboard. Everything here is pure: it
 * takes records from the database and returns numbers and lists, so it can be
 * tested on its own and never changes data.
 *
 * Principles:
 *  - Records are the source of truth. Nothing is hardcoded.
 *  - Missing information stays missing. If an assignment has no time
 *    estimate, its remaining work is `null` ("unknown"), never a guess.
 *  - Submitted-but-ungraded work is never counted as a zero.
 */
import type {
  AcademicGoal,
  Assignment,
  AssignmentSubtask,
  CalendarEvent,
  ClassSchedule,
  ClinicalRotation,
  Course,
  Exam,
  Grade,
  GradingCategory,
  PersonalSchedule,
  PlanningPrefs,
  ScheduleException,
  StudySession,
  LearningItem,
  Term,
} from '../db/schema';
import { eventOccurrences, noClassDates, patternOccurrences } from './calendar';
import { expandRecurrence, findConflicts, type Conflict } from './conflicts';

/* ───────────────────────── Dates ───────────────────────── */

const DAY = 864e5;
export const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export function startOfWeek(d: Date, weekStartsOn: 0 | 1) {
  const s = startOfDay(d);
  const diff = (s.getDay() - weekStartsOn + 7) % 7;
  return addDays(s, -diff);
}
/** Parses "2026-09-01" as a local date (not UTC). */
export const parseDateKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const atTime = (day: Date, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const x = startOfDay(day);
  x.setHours(h, m, 0, 0);
  return x;
};
export const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));

/* ───────────────────────── Assignment status & progress ───────────────────────── */

export const DONE_STATUSES: Assignment['status'][] = ['submitted', 'graded', 'excused', 'skipped'];
export const isDone = (a: Pick<Assignment, 'status'>) => DONE_STATUSES.includes(a.status);
export const isOverdue = (a: Pick<Assignment, 'status' | 'dueAt'>, now: Date) => !isDone(a) && !!a.dueAt && new Date(a.dueAt) < now;

const stepsFor = (a: Assignment, steps: AssignmentSubtask[]) => steps.filter((s) => s.assignmentId === a.id && s.archived === 0);

/**
 * 0–100, or null when there is nothing to base it on (in progress, no steps,
 * no manual percentage).
 */
export function assignmentProgress(a: Assignment, steps: AssignmentSubtask[]): number | null {
  if (isDone(a)) return 100;
  const mine = stepsFor(a, steps);
  if (mine.length) return Math.round((mine.filter((s) => s.done === 1).length / mine.length) * 100);
  if (a.progressPercent != null) return Math.max(0, Math.min(100, Math.round(a.progressPercent)));
  return a.status === 'not_started' ? 0 : null;
}

export interface Remaining {
  /** Minutes of work left, or null when no estimate was recorded. */
  minutes: number | null;
  /** True when only some steps had estimates, so the figure is a minimum. */
  partial: boolean;
}

export function remainingWork(a: Assignment, steps: AssignmentSubtask[]): Remaining {
  if (isDone(a)) return { minutes: 0, partial: false };
  const mine = stepsFor(a, steps);
  const undone = mine.filter((s) => s.done === 0);
  const known = undone.filter((s) => s.estimatedMinutes != null);
  const knownSum = known.reduce((n, s) => n + (s.estimatedMinutes ?? 0), 0);
  if (mine.length && known.length === undone.length) return { minutes: knownSum, partial: false };
  if (a.estimatedMinutes != null) {
    const p = assignmentProgress(a, steps) ?? 0;
    return { minutes: Math.round(a.estimatedMinutes * (1 - p / 100)), partial: false };
  }
  if (known.length) return { minutes: knownSum, partial: true };
  return { minutes: null, partial: false };
}

/** The first unfinished step, in order. */
export function nextStep(a: Assignment, steps: AssignmentSubtask[]) {
  return stepsFor(a, steps)
    .sort((x, y) => x.sortOrder - y.sortOrder)
    .find((s) => s.done === 0);
}

/* ───────────────────────── Grading weight & grades ───────────────────────── */

interface Gradable {
  id: string;
  courseId: string | null;
  categoryId?: string | null;
  pointsPossible?: number | null;
  excluded?: boolean;
}

/** Turns a course's assignments and exams into one list of graded items. */
export function gradableItems(assignments: Assignment[], exams: Exam[]): Gradable[] {
  return [
    ...assignments.map((a) => ({ id: a.id, courseId: a.courseId, categoryId: a.categoryId, pointsPossible: a.pointsPossible, excluded: a.status === 'excused' || a.status === 'skipped' })),
    ...exams.map((e) => ({ id: e.id, courseId: e.courseId, categoryId: e.categoryId, pointsPossible: e.pointsPossible, excluded: e.status === 'cancelled' })),
  ];
}

/**
 * Share of the final course grade this item is worth, in percent, from the
 * syllabus categories or point totals. Null when that cannot be known.
 */
export function gradingWeight(item: Gradable, categories: GradingCategory[], items: Gradable[]): number | null {
  if (!item.courseId) return null; // not filed under a course yet
  const cats = categories.filter((c) => c.courseId === item.courseId && c.archived === 0);
  const peers = items.filter((i) => i.courseId === item.courseId && !i.excluded);
  const weighted = cats.some((c) => (c.weight ?? 0) > 0);
  if (weighted) {
    const cat = cats.find((c) => c.id === item.categoryId);
    if (!cat || !cat.weight) return null;
    const siblings = peers.filter((i) => i.categoryId === cat.id);
    if (!siblings.length) return null;
    if (item.pointsPossible && siblings.every((s) => (s.pointsPossible ?? 0) > 0)) {
      const total = siblings.reduce((n, s) => n + (s.pointsPossible ?? 0), 0);
      return round1((cat.weight * item.pointsPossible) / total);
    }
    return round1(cat.weight / siblings.length);
  }
  if (!item.pointsPossible) return null;
  const total = peers.reduce((n, s) => n + (s.pointsPossible ?? 0), 0);
  return total > 0 ? round1((item.pointsPossible / total) * 100) : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface CourseGrade {
  percent: number | null;
  /** Number of real, scored grades used. */
  count: number;
  basis: 'weighted' | 'points' | 'none';
}

/**
 * Current grade from recorded scores only. Work that is submitted but not yet
 * graded has no grade record, so it simply is not counted (never a zero).
 * "What-if" projections are excluded.
 */
export function courseGrade(courseId: string, grades: Grade[], categories: GradingCategory[]): CourseGrade {
  const real = grades.filter((g) => g.courseId === courseId && g.archived === 0 && g.isProjection === 0 && g.pointsEarned != null && (g.pointsPossible ?? 0) > 0);
  if (!real.length) return { percent: null, count: 0, basis: 'none' };
  const cats = categories.filter((c) => c.courseId === courseId && c.archived === 0 && (c.weight ?? 0) > 0);
  if (cats.length) {
    let sum = 0;
    let weights = 0;
    let used = 0;
    for (const c of cats) {
      let mine = real.filter((g) => g.categoryId === c.id);
      if (!mine.length) continue;
      const drop = Math.min(c.dropLowest ?? 0, mine.length - 1);
      if (drop > 0) mine = [...mine].sort((a, b) => a.pointsEarned! / a.pointsPossible! - b.pointsEarned! / b.pointsPossible!).slice(drop);
      const earned = mine.reduce((n, g) => n + g.pointsEarned!, 0);
      const possible = mine.reduce((n, g) => n + g.pointsPossible!, 0);
      sum += (earned / possible) * c.weight!;
      weights += c.weight!;
      used += mine.length;
    }
    if (weights > 0) return { percent: round1((sum / weights) * 100), count: used, basis: 'weighted' };
  }
  const earned = real.reduce((n, g) => n + g.pointsEarned!, 0);
  const possible = real.reduce((n, g) => n + g.pointsPossible!, 0);
  return { percent: round1((earned / possible) * 100), count: real.length, basis: 'points' };
}

/* ───────────────────────── Course progress ───────────────────────── */

export interface CourseProgress {
  done: number;
  total: number;
  /** Share of recorded coursework finished (0–100), or null with nothing recorded. */
  percent: number | null;
  /** Share of the course's calendar time elapsed, when dates are known. */
  timePercent: number | null;
  week: { n: number; of: number } | null;
}

export function courseProgress(course: Course, term: Term | undefined, assignments: Assignment[], exams: Exam[], now: Date): CourseProgress {
  const a = assignments.filter((x) => x.courseId === course.id && x.status !== 'excused' && x.status !== 'skipped');
  const e = exams.filter((x) => x.courseId === course.id && x.status !== 'cancelled');
  const total = a.length + e.length;
  const done = a.filter(isDone).length + e.filter((x) => x.status === 'completed').length;
  const startK = course.startDate ?? term?.startDate;
  const endK = course.endDate ?? term?.endDate;
  let timePercent: number | null = null;
  let week: CourseProgress['week'] = null;
  if (startK && endK) {
    const start = parseDateKey(startK);
    const end = addDays(parseDateKey(endK), 1);
    const span = end.getTime() - start.getTime();
    if (span > 0) {
      timePercent = Math.max(0, Math.min(100, Math.round(((now.getTime() - start.getTime()) / span) * 100)));
      const of = Math.ceil(span / (7 * DAY));
      const n = Math.floor((startOfDay(now).getTime() - start.getTime()) / (7 * DAY)) + 1;
      week = { n: Math.max(1, Math.min(of, n)), of };
      if (now < start) week = null;
    }
  }
  return { done, total, percent: total ? Math.round((done / total) * 100) : null, timePercent, week };
}

/* ───────────────────────── Priorities ───────────────────────── */

export interface PriorityItem {
  key: string; // 'assignment:<id>' | 'exam:<id>'
  kind: 'assignment' | 'exam';
  refId: string;
  title: string;
  courseId: string | null;
  due: string | null;
  score: number;
  reasons: string[];
  remaining: Remaining;
  progress: number | null;
  weight: number | null;
  overdue: boolean;
  /** True when placed by your own override. */
  pinned?: boolean;
}

export interface PriorityContext {
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  exams: Exam[];
  categories: GradingCategory[];
  now: Date;
  /** Open study minutes left today (null if unknown). */
  availableTodayMinutes: number | null;
}

const fmtHours = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`);

function dueReason(hours: number): [number, string] {
  if (hours < 0) return [100, 'Past due — still worth finishing'];
  const days = Math.floor(hours / 24);
  if (hours < 24 && days === 0) return [50, 'Due within a day'];
  if (hours < 48) return [40, 'Due tomorrow'];
  if (hours < 72) return [32, 'Due in 2 days'];
  if (days < 7) return [20, `Due in ${days} days`];
  if (days < 14) return [9, `Due in ${days} days`];
  return [2, 'Due later'];
}

/**
 * Scores open coursework. The reasons explain each score in plain words so the
 * suggestion is never a mystery.
 */
export function scorePriorities(ctx: PriorityContext): PriorityItem[] {
  const { now } = ctx;
  const items = gradableItems(ctx.assignments, ctx.exams);
  const out: PriorityItem[] = [];

  for (const a of ctx.assignments) {
    if (isDone(a)) continue;
    const reasons: string[] = [];
    let score = 0;
    const remaining = remainingWork(a, ctx.steps);
    const progress = assignmentProgress(a, ctx.steps);
    const weight = gradingWeight({ id: a.id, courseId: a.courseId, categoryId: a.categoryId, pointsPossible: a.pointsPossible }, ctx.categories, items);
    const hours = a.dueAt ? (new Date(a.dueAt).getTime() - now.getTime()) / 36e5 : null;

    if (hours == null) {
      score += 1;
      reasons.push('No due date');
    } else {
      const [s, r] = dueReason(hours);
      score += s;
      reasons.push(r);
    }
    if (a.priority === 'high') {
      score += 15;
      reasons.push('You marked it important');
    } else if (a.priority === 'low') score -= 10;
    if (weight != null) {
      score += Math.min(weight, 30) * 0.8;
      if (weight >= 5) reasons.push(`Worth about ${weight}% of the course grade`);
    }
    if (remaining.minutes != null && remaining.minutes > 0) {
      score += Math.min(remaining.minutes / 60, 5) * 2;
      if (hours != null && hours > 0 && remaining.minutes / 60 > hours * 0.25) {
        score += 12;
        reasons.push(`About ${fmtHours(remaining.minutes)} of work left — best to start soon`);
      }
      if (ctx.availableTodayMinutes != null && hours != null && hours < 72 && remaining.minutes <= ctx.availableTodayMinutes) {
        score += 6;
        reasons.push('Fits in your open time today');
      }
    }
    if (progress != null && progress >= 75 && progress < 100) {
      score += 6;
      reasons.push(`Already ${progress}% done — a quick finish`);
    } else if (a.status === 'in_progress') {
      score += 4;
      reasons.push('Already started');
    }
    out.push({ key: `assignment:${a.id}`, kind: 'assignment', refId: a.id, title: a.title, courseId: a.courseId, due: a.dueAt ?? null, score: Math.round(score), reasons, remaining, progress, weight, overdue: hours != null && hours < 0 });
  }

  for (const e of ctx.exams) {
    if (e.status !== 'upcoming' && e.status !== 'rescheduled') continue;
    if (!e.startsAt) continue;
    const hours = (new Date(e.startsAt).getTime() - now.getTime()) / 36e5;
    if (hours < 0 || hours > 14 * 24) continue;
    const reasons: string[] = [];
    const days = Math.floor(hours / 24);
    let score = hours < 72 ? 35 : hours < 7 * 24 ? 20 : 8;
    reasons.push(hours < 24 ? 'Exam within a day' : `Exam in ${days} day${days === 1 ? '' : 's'}`);
    const weight = gradingWeight({ id: e.id, courseId: e.courseId, categoryId: e.categoryId, pointsPossible: e.pointsPossible }, ctx.categories, items);
    if (weight != null) {
      score += Math.min(weight, 30) * 0.8;
      if (weight >= 5) reasons.push(`Worth about ${weight}% of the course grade`);
    }
    out.push({ key: `exam:${e.id}`, kind: 'exam', refId: e.id, title: `Prepare for ${e.title}`, courseId: e.courseId, due: e.startsAt, score: Math.round(score), reasons, remaining: { minutes: null, partial: false }, progress: null, weight, overdue: false });
  }

  return out.sort((x, y) => y.score - x.score || (x.due ?? '9').localeCompare(y.due ?? '9') || x.title.localeCompare(y.title));
}

/**
 * Applies your own order for today on top of the suggestion. Items you ordered
 * come first, in your order; anything new follows in suggested order. An
 * override from an earlier day is ignored.
 */
export function applyOverride(items: PriorityItem[], override: { date: string; order: string[] } | null, today: string): PriorityItem[] {
  if (!override || override.date !== today) return items;
  const byKey = new Map(items.map((i) => [i.key, i]));
  const pinned = override.order.filter((k) => byKey.has(k)).map((k) => ({ ...byKey.get(k)!, pinned: true }));
  const rest = items.filter((i) => !override.order.includes(i.key));
  return [...pinned, ...rest];
}

/* ───────────────────────── Daily schedule ───────────────────────── */

export type DayKind =
  | 'class'
  | 'clinical'
  | 'work'
  | 'military'
  | 'study'
  | 'assignment_work'
  | 'exam'
  | 'personal'
  | 'exercise'
  | 'rest'
  | 'event'
  | 'deadline';

export interface DayItem {
  id: string;
  kind: DayKind;
  title: string;
  start: Date;
  end: Date | null;
  allDay?: boolean;
  fixed: boolean;
  courseId?: string | null;
  cancelled?: boolean;
  changed?: string;
  source: { table: string; id: string };
}

export interface DayData {
  courses: Course[];
  classSchedules: ClassSchedule[];
  personalSchedules: PersonalSchedule[];
  exceptions: ScheduleException[];
  events: CalendarEvent[];
  studySessions: StudySession[];
  exams: Exam[];
  assignments: Assignment[];
  /** Seminars and lectures with a time (Phase 3). */
  learningItems?: LearningItem[];
  /** Term key dates: registration, tuition, withdrawal, breaks (Phase 3). */
  terms?: Term[];
  /** Clinical rotations (Phase 5). */
  rotations?: ClinicalRotation[];
}

export interface DayPlan {
  items: DayItem[];
  conflicts: Conflict[];
  /** Minutes inside your study window not taken by fixed commitments. */
  availableMinutes: number;
  /** Gaps with nothing scheduled at all (≥ minimum block length). */
  openBlocks: { start: Date; end: Date }[];
  plannedStudyMinutes: number;
}

const PERSONAL_KIND: Record<PersonalSchedule['category'], DayKind> = {
  work: 'work',
  military: 'military',
  clinical: 'clinical',
  exercise: 'exercise',
  rest: 'rest',
  personal: 'personal',
  family: 'personal',
  commute: 'personal',
  appointment: 'personal',
  other: 'personal',
};

export function buildDay(day: Date, data: DayData, planning: PlanningPrefs, from?: Date): DayPlan {
  const d0 = startOfDay(day);
  const d1 = addDays(d0, 1);
  const key = dateKey(d0);
  const items: DayItem[] = [];
  const onDay = (iso?: string | null) => !!iso && new Date(iso) >= d0 && new Date(iso) < d1;

  const recurring = [
    ...data.classSchedules.map((c) => ({ table: 'classSchedules' as const, rec: c, fixed: true, kind: (c.meetingType === 'clinical' ? 'clinical' : 'class') as DayKind, title: '', courseId: c.courseId })),
    ...data.personalSchedules.map((p) => ({ table: 'personalSchedules' as const, rec: p, fixed: p.flexibility === 'fixed', kind: PERSONAL_KIND[p.category], title: p.title, courseId: null })),
  ];
  const courseName = (id?: string | null) => {
    const c = data.courses.find((x) => x.id === id);
    return c ? `${c.code}${c.title ? ` · ${c.title}` : ''}` : 'Class';
  };

  const holidays = noClassDates([], data.events);
  for (const r of recurring) {
    const course = r.table === 'classSchedules' ? data.courses.find((c) => c.id === r.courseId) : undefined;
    const skipsBreaks = r.table === 'classSchedules' && (r.rec as ClassSchedule).skipBreaks !== 0;
    const noClass = skipsBreaks ? new Set([...noClassDates((data.terms ?? []).filter((t) => t.id === course?.termId), []), ...holidays]) : null;
    const ex = data.exceptions.filter((e) => e.targetTable === r.table && e.targetId === r.rec.id && e.archived === 0);
    const title = r.table === 'classSchedules' ? `${courseName(r.courseId)}${(r.rec as ClassSchedule).meetingType !== 'lecture' ? ` (${(r.rec as ClassSchedule).meetingType.replace('_', ' ')})` : ''}` : r.title;
    for (const occ of expandRecurrence(r.rec.recurrence, d0, d1)) {
      // An overnight shift from yesterday still shows; exceptions match the day it started.
      const occKey = dateKey(occ.start);
      const change = ex.find((e) => e.date === occKey && e.change !== 'added');
      if (!change && noClass?.has(occKey)) continue; // break or school holiday
      const base = { kind: r.kind, title, fixed: r.fixed, courseId: r.courseId, source: { table: r.table, id: r.rec.id } };
      if (change?.change === 'cancelled') {
        items.push({ ...base, id: `${r.rec.id}@${occKey}`, start: occ.start, end: occ.end, cancelled: true, changed: change.note || 'Cancelled for this day' });
        continue;
      }
      if (change?.change === 'moved') continue; // shown on the day it moved to
      items.push({ ...base, id: `${r.rec.id}@${occKey}`, start: occ.start, end: occ.end });
    }
    for (const e of ex) {
      if ((e.change === 'moved' || e.change === 'added') && e.newStart && onDay(e.newStart)) {
        items.push({
          id: `${r.rec.id}@${e.id}`,
          kind: r.kind,
          title,
          fixed: r.fixed,
          courseId: r.courseId,
          start: new Date(e.newStart),
          end: e.newEnd ? new Date(e.newEnd) : null,
          changed: e.note || (e.change === 'moved' ? 'Moved for this day' : 'Extra session'),
          source: { table: r.table, id: r.rec.id },
        });
      }
    }
  }

  // Phase 5: repeating events, one-occurrence changes and multi-day all-day events.
  for (const ev of data.events) {
    if (ev.archived === 1) continue;
    const flexible = ['study', 'exercise', 'rest', 'personal'].includes(ev.category);
    const kind: DayKind = ev.category === 'lab' ? 'class' : (['class', 'clinical', 'work', 'military', 'study', 'exam', 'exercise', 'rest'] as DayKind[]).includes(ev.category as DayKind) ? (ev.category as DayKind) : 'event';
    for (const o of eventOccurrences(ev, d0, d1)) {
      if (o.cancelled) continue;
      items.push({ id: ev.recurrence ? `${ev.id}@${o.date}` : ev.id, kind, title: o.title, start: ev.allDay === 1 ? d0 : o.start, end: ev.allDay === 1 ? null : o.end, allDay: ev.allDay === 1, fixed: !flexible, courseId: ev.courseId, changed: o.changed, source: { table: 'calendarEvents', id: ev.id } });
    }
  }

  for (const r of data.rotations ?? []) {
    if (r.archived === 1) continue;
    for (const o of patternOccurrences({ table: 'clinicalRotations', id: r.id, recurrence: r.schedule }, data.exceptions, d0, d1)) {
      if (o.cancelled) continue;
      items.push({ id: `${r.id}@${o.date}`, kind: 'clinical', title: `${r.title} · ${r.facility}`, start: o.start, end: o.end, fixed: true, courseId: r.courseId, changed: o.changed, source: { table: 'clinicalRotations', id: r.id } });
    }
  }

  for (const li of data.learningItems ?? []) {
    if ((li.kind !== 'seminar' && li.kind !== 'lecture') || !li.startsAt || !onDay(li.startsAt)) continue;
    const start = new Date(li.startsAt);
    items.push({ id: li.id, kind: 'class', title: li.title, start, end: li.durationMinutes ? new Date(start.getTime() + li.durationMinutes * 60000) : null, fixed: true, courseId: li.courseId, source: { table: 'learningItems', id: li.id } });
  }
  for (const t of data.terms ?? []) {
    const dates: [string, string | null | undefined][] = [
      ['Registration opens', t.registrationOpens],
      ['Registration closes', t.registrationCloses],
      ['Tuition due', t.tuitionDeadline],
      ['Last day to withdraw', t.withdrawalDeadline],
      ...(t.breaks ?? []).map((b) => [`${b.name || 'Break'} begins`, b.startDate] as [string, string]),
    ];
    for (const [label, d] of dates) {
      if (d !== key) continue;
      items.push({ id: `${t.id}:${label}`, kind: 'deadline', title: `${t.name}: ${label}`, start: d0, end: null, allDay: true, fixed: true, source: { table: 'terms', id: t.id } });
    }
  }

  for (const s of data.studySessions) {
    if (s.status === 'skipped' || !onDay(s.plannedStart)) continue;
    items.push({ id: s.id, kind: s.assignmentId ? 'assignment_work' : 'study', title: s.title, start: new Date(s.plannedStart!), end: s.plannedEnd ? new Date(s.plannedEnd) : null, fixed: false, courseId: s.courseId, source: { table: 'studySessions', id: s.id } });
  }

  for (const e of data.exams) {
    if (!onDay(e.startsAt) || e.status === 'cancelled') continue;
    const start = new Date(e.startsAt!);
    items.push({ id: e.id, kind: 'exam', title: e.title, start, end: e.durationMinutes ? new Date(start.getTime() + e.durationMinutes * 60000) : null, fixed: true, courseId: e.courseId, source: { table: 'exams', id: e.id } });
  }

  for (const a of data.assignments) {
    if (isDone(a) || !onDay(a.dueAt)) continue;
    items.push({ id: a.id, kind: 'deadline', title: a.title, start: new Date(a.dueAt!), end: null, fixed: true, courseId: a.courseId, source: { table: 'assignments', id: a.id } });
  }

  items.sort((x, y) => Number(!x.allDay) - Number(!y.allDay) || x.start.getTime() - y.start.getTime());

  const blocks = items.filter((i) => !i.cancelled && !i.allDay && i.end && i.kind !== 'deadline');
  const conflicts = findConflicts(blocks.map((b) => ({ id: b.id, title: b.title, kind: b.kind, start: b.start, end: b.end!, fixed: b.fixed })));

  // Study window, from now on if the day is today.
  let wStart = atTime(d0, planning.dayStart);
  const wEnd = atTime(d0, planning.dayEnd);
  if (from && from > wStart) wStart = from;
  const gaps = (busy: DayItem[]) => {
    const sorted = busy.map((b) => [Math.max(b.start.getTime(), wStart.getTime()), Math.min(b.end!.getTime(), wEnd.getTime())] as const).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
    const out: { start: Date; end: Date }[] = [];
    let cursor = wStart.getTime();
    for (const [s, e] of sorted) {
      if (s > cursor) out.push({ start: new Date(cursor), end: new Date(s) });
      cursor = Math.max(cursor, e);
    }
    if (wEnd.getTime() > cursor) out.push({ start: new Date(cursor), end: wEnd });
    return out.filter((g) => minutesBetween(g.start, g.end) >= planning.minBlockMinutes);
  };
  const fixedFree = gaps(blocks.filter((b) => b.fixed));
  const availableMinutes = fixedFree.reduce((n, g) => n + minutesBetween(g.start, g.end), 0);
  const openBlocks = gaps(blocks);
  const plannedStudyMinutes = blocks.filter((b) => b.kind === 'study' || b.kind === 'assignment_work').reduce((n, b) => n + minutesBetween(b.start, b.end!), 0);

  return { items, conflicts, availableMinutes, openBlocks, plannedStudyMinutes };
}

/* ───────────────────────── Weekly summary ───────────────────────── */

export interface WeekSummary {
  completed: number;
  remaining: number;
  plannedMinutes: number;
  actualMinutes: number;
  upcomingDeadlines: number;
  examsThisWeek: number;
}

const inRange = (iso: string | null | undefined, a: Date, b: Date) => !!iso && new Date(iso) >= a && new Date(iso) < b;

export function weekSummary(args: { assignments: Assignment[]; exams: Exam[]; sessions: StudySession[]; weekStart: Date; now: Date }): WeekSummary {
  const { weekStart, now } = args;
  const weekEnd = addDays(weekStart, 7);
  const completed = args.assignments.filter((a) => isDone(a) && a.status !== 'skipped' && (a.submittedAt ? inRange(a.submittedAt, weekStart, weekEnd) : inRange(a.dueAt, weekStart, weekEnd))).length;
  const remaining = args.assignments.filter((a) => !isDone(a) && inRange(a.dueAt, weekStart, weekEnd)).length;
  const upcomingDeadlines = args.assignments.filter((a) => !isDone(a) && inRange(a.dueAt, now, weekEnd)).length;
  const sessionWhen = (s: StudySession) => s.plannedStart ?? s.createdAt;
  const plannedMinutes = args.sessions
    .filter((s) => s.status !== 'skipped' && s.plannedStart && s.plannedEnd && inRange(s.plannedStart, weekStart, weekEnd))
    .reduce((n, s) => n + minutesBetween(new Date(s.plannedStart!), new Date(s.plannedEnd!)), 0);
  const actualMinutes = args.sessions.filter((s) => (s.actualMinutes ?? 0) > 0 && inRange(sessionWhen(s), weekStart, weekEnd)).reduce((n, s) => n + (s.actualMinutes ?? 0), 0);
  const examsThisWeek = args.exams.filter((e) => e.status !== 'cancelled' && inRange(e.startsAt, weekStart, weekEnd)).length;
  return { completed, remaining, plannedMinutes, actualMinutes, upcomingDeadlines, examsThisWeek };
}

export function goalProgress(g: AcademicGoal): number | null {
  if (g.targetValue == null || g.targetValue === 0 || g.currentValue == null) return null;
  return Math.max(0, Math.min(100, Math.round((g.currentValue / g.targetValue) * 100)));
}

/* ───────────────────────── Workload forecast ───────────────────────── */

export type Load = 'light' | 'moderate' | 'heavy' | 'over' | 'unknown' | 'none';

export interface ForecastWeek {
  start: Date;
  end: Date;
  /** Estimated minutes of remaining work due this week (recorded estimates only). */
  estimatedMinutes: number;
  /** Open items due this week with no estimate — not included in the total. */
  unestimated: number;
  deadlines: number;
  exams: number;
  availableMinutes: number;
  load: Load;
}

export interface BusyDay {
  date: Date;
  deadlines: number;
  exams: number;
  estimatedMinutes: number;
}

export function loadLevel(estimated: number, available: number, unestimated: number, items: number): Load {
  if (items === 0) return 'none';
  if (estimated === 0) return unestimated > 0 ? 'unknown' : 'light';
  if (available <= 0) return 'over';
  const r = estimated / available;
  if (r > 1) return 'over';
  if (r >= 0.75) return 'heavy';
  if (r >= 0.4) return 'moderate';
  return 'light';
}

/**
 * Work is placed in the week it is due. Overdue work counts toward the
 * current week. Exams are counted, but no study time is invented for them.
 */
export function forecast(args: {
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  exams: Exam[];
  weekStart: Date;
  weeks: number;
  now: Date;
  availableOn: (day: Date) => number;
}): { weeks: ForecastWeek[]; busyDays: BusyDay[] } {
  const open = args.assignments.filter((a) => !isDone(a) && a.dueAt);
  const weeks: ForecastWeek[] = [];
  for (let w = 0; w < args.weeks; w++) {
    const start = addDays(args.weekStart, w * 7);
    const end = addDays(start, 7);
    const due = open.filter((a) => (w === 0 ? new Date(a.dueAt!) < end : inRange(a.dueAt, start, end)));
    let est = 0;
    let unest = 0;
    for (const a of due) {
      const r = remainingWork(a, args.steps);
      if (r.minutes == null) unest++;
      else est += r.minutes;
    }
    const exams = args.exams.filter((e) => e.status !== 'cancelled' && inRange(e.startsAt, start, end)).length;
    let avail = 0;
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, d);
      if (addDays(day, 1) <= startOfDay(args.now)) continue; // days already past
      avail += args.availableOn(day);
    }
    weeks.push({ start, end, estimatedMinutes: est, unestimated: unest, deadlines: due.length, exams, availableMinutes: avail, load: loadLevel(est, avail, unest, due.length + exams) });
  }
  const busyDays: BusyDay[] = [];
  for (let d = 0; d < 14; d++) {
    const day = addDays(startOfDay(args.now), d);
    const next = addDays(day, 1);
    const due = open.filter((a) => inRange(a.dueAt, day, next));
    const exams = args.exams.filter((e) => e.status !== 'cancelled' && inRange(e.startsAt, day, next)).length;
    const estimatedMinutes = due.reduce((n, a) => n + (remainingWork(a, args.steps).minutes ?? 0), 0);
    if (due.length >= 2 || exams > 0 || estimatedMinutes >= 180) busyDays.push({ date: day, deadlines: due.length, exams, estimatedMinutes });
  }
  return { weeks, busyDays };
}

/* ───────────────────────── Routines ───────────────────────── */

export function routinePeriodKey(cadence: 'daily' | 'weekly', now: Date, weekStartsOn: 0 | 1) {
  return cadence === 'weekly' ? `week-of-${dateKey(startOfWeek(now, weekStartsOn))}` : dateKey(now);
}

export function formatMinutes(m: number | null | undefined) {
  if (m == null) return 'Unknown';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
