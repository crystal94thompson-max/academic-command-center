/**
 * Assignment & deadline logic (Phase 4). Pure functions only — no database —
 * so every rule here is unit-tested and explained in plain words.
 *
 * Nothing is invented: a missing due date, estimate or weight stays missing,
 * and the explanations say what is unknown instead of guessing.
 */
import type {
  Assignment,
  AssignmentFilters,
  AssignmentKind,
  AssignmentSort,
  AssignmentStatus,
  AssignmentSubtask,
  AssignmentView,
  Course,
  Exam,
  GradingCategory,
  PriorityLevel,
  RecurrenceRule,
  StudySession,
  Term,
} from '../db/schema';
import { addDays, assignmentProgress, dateKey, formatMinutes, gradableItems, gradingWeight, isDone, isOverdue, remainingWork, startOfDay, startOfWeek, type Remaining } from './academics';
import { normalize } from './courses';
import { findDates, findTime } from './syllabus/parse';

/* ───────────────────────── Labels ───────────────────────── */

export const ASSIGNMENT_CATEGORIES: { value: AssignmentKind; label: string }[] = [
  { value: 'discussion', label: 'Discussion post' },
  { value: 'discussion_reply', label: 'Discussion reply' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'exam', label: 'Exam (take-home or online)' },
  { value: 'essay', label: 'Essay' },
  { value: 'paper', label: 'Research paper' },
  { value: 'project', label: 'Project' },
  { value: 'reading', label: 'Reading' },
  { value: 'seminar', label: 'Seminar' },
  { value: 'homework', label: 'Homework' },
  { value: 'clinical', label: 'Clinical paperwork' },
  { value: 'skills_assessment', label: 'Skills assessment' },
  { value: 'lab', label: 'Lab' },
  { value: 'assignment', label: 'General assignment' },
  { value: 'other', label: 'Other' },
];
export const kindLabel = (k?: AssignmentKind | null) => ASSIGNMENT_CATEGORIES.find((c) => c.value === (k ?? 'assignment'))?.label ?? 'Assignment';

/** The seven workflow stages, in board order. */
export const STAGES: { id: AssignmentStatus; label: string }[] = [
  { id: 'not_started', label: 'Not started' },
  { id: 'planning', label: 'Planning' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'review', label: 'Ready for review' },
  { id: 'ready', label: 'Ready to submit' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'graded', label: 'Graded' },
];
export const STATUS_LABELS: Record<AssignmentStatus, string> = {
  ...(Object.fromEntries(STAGES.map((s) => [s.id, s.label])) as Record<AssignmentStatus, string>),
  excused: 'Excused',
  skipped: 'Set aside',
};

export const PRIORITY_LEVELS: { value: PriorityLevel; label: string }[] = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];
const LEVEL_RANK: Record<PriorityLevel, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** In the inbox: captured quickly, or not yet filed under a course. */
export const isInbox = (a: Pick<Assignment, 'inbox' | 'courseId'>) => a.inbox === 1 || !a.courseId;

/* ───────────────────────── Deadlines ───────────────────────── */

export type DeadlineKey = 'done' | 'overdue' | 'today' | 'tomorrow' | 'soon' | 'week' | 'upcoming' | 'none';
export interface DeadlineInfo {
  key: DeadlineKey;
  label: string;
  /** Stronger colours are kept for urgent and overdue work. */
  tone: 'danger' | 'urgent' | 'warm' | 'calm' | 'neutral';
}

const dayDiff = (a: Date, b: Date) => Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 864e5);
const shortDate = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function deadlineInfo(a: Pick<Assignment, 'status' | 'dueAt'>, now: Date, weekStartsOn: 0 | 1): DeadlineInfo {
  if (isDone(a)) return { key: 'done', label: STATUS_LABELS[a.status], tone: 'neutral' };
  if (!a.dueAt) return { key: 'none', label: 'No due date', tone: 'neutral' };
  const due = new Date(a.dueAt);
  if (due < now) {
    const days = dayDiff(now, due);
    return { key: 'overdue', label: days >= 1 ? `Overdue · ${days} day${days === 1 ? '' : 's'}` : 'Overdue', tone: 'danger' };
  }
  const d = dayDiff(due, now);
  if (d === 0) return { key: 'today', label: 'Due today', tone: 'urgent' };
  if (d === 1) return { key: 'tomorrow', label: 'Due tomorrow', tone: 'urgent' };
  if (d <= 3) return { key: 'soon', label: `Due in ${d} days`, tone: 'warm' };
  const weekEnd = addDays(startOfWeek(now, weekStartsOn), 7);
  if (due < weekEnd) return { key: 'week', label: 'Due this week', tone: 'calm' };
  return { key: 'upcoming', label: `Due ${shortDate(due)}`, tone: 'neutral' };
}

/** “2 days 4 h left” / “Overdue by 3 h”. */
export function countdown(dueAt: string | null | undefined, now: Date): string | null {
  if (!dueAt) return null;
  const ms = new Date(dueAt).getTime() - now.getTime();
  const abs = Math.abs(ms);
  const days = Math.floor(abs / 864e5);
  const hours = Math.floor((abs % 864e5) / 36e5);
  const mins = Math.floor((abs % 36e5) / 6e4);
  const text = days > 0 ? `${days} day${days === 1 ? '' : 's'}${hours ? ` ${hours} h` : ''}` : hours > 0 ? `${hours} h${mins ? ` ${mins} min` : ''}` : `${mins} min`;
  return ms >= 0 ? `${text} left` : `Overdue by ${text}`;
}

/** Your own earlier target date, if you set one. */
export function targetInfo(a: Pick<Assignment, 'targetAt' | 'dueAt' | 'status'>, now: Date): { label: string; passed: boolean; afterDue: boolean } | null {
  if (!a.targetAt) return null;
  const t = new Date(a.targetAt);
  const afterDue = !!a.dueAt && t > new Date(a.dueAt);
  const passed = !isDone(a) && t < now;
  return { label: passed ? `Your target (${shortDate(t)}) has passed` : `Your target: ${shortDate(t)}`, passed, afterDue };
}

/* ───────────────────────── Time ───────────────────────── */

/** Minutes logged: time you entered yourself plus finished study-timer sessions linked to it. */
export function actualSpent(a: Pick<Assignment, 'id' | 'actualMinutes'>, sessions: StudySession[]): number {
  const timer = sessions.filter((s) => s.assignmentId === a.id && s.archived === 0 && s.actualMinutes).reduce((n, s) => n + (s.actualMinutes ?? 0), 0);
  return (a.actualMinutes ?? 0) + timer;
}

/* ───────────────────────── Dependencies ───────────────────────── */

export function blockers(a: Assignment, all: Assignment[]): Assignment[] {
  const ids = new Set(a.dependsOn ?? []);
  return all.filter((x) => ids.has(x.id) && x.archived === 0 && !isDone(x));
}
export function dependents(a: Assignment, all: Assignment[]): Assignment[] {
  return all.filter((x) => x.archived === 0 && !isDone(x) && (x.dependsOn ?? []).includes(a.id));
}

/* ───────────────────────── Smart priority ───────────────────────── */

export interface PriorityCtx {
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  categories: GradingCategory[];
  exams: Exam[];
  now: Date;
}

export interface SmartPriority {
  level: PriorityLevel;
  /** What the app suggests, before any override. */
  suggested: PriorityLevel;
  overridden: boolean;
  score: number;
  /** Short reasons, most important first. */
  reasons: string[];
  weight: number | null;
  remaining: Remaining;
  progress: number | null;
}

const hoursText = (m: number) => (m < 60 ? `${m} min` : formatMinutes(m));

/** Share of the course grade: what you entered, else what the syllabus categories imply. */
export function assignmentWeight(a: Assignment, ctx: Pick<PriorityCtx, 'assignments' | 'categories' | 'exams'>): number | null {
  if (a.weightPercent != null) return a.weightPercent;
  if (!a.courseId) return null;
  const items = gradableItems(ctx.assignments.filter((x) => x.courseId === a.courseId), ctx.exams.filter((e) => e.courseId === a.courseId));
  return gradingWeight({ id: a.id, courseId: a.courseId, categoryId: a.categoryId, pointsPossible: a.pointsPossible }, ctx.categories, items);
}

export function smartPriority(a: Assignment, ctx: PriorityCtx): SmartPriority {
  const remaining = remainingWork(a, ctx.steps);
  const progress = assignmentProgress(a, ctx.steps);
  const weight = assignmentWeight(a, ctx);
  if (isDone(a)) return { level: 'low', suggested: 'low', overridden: false, score: 0, reasons: ['Finished'], weight, remaining, progress };

  const reasons: string[] = [];
  let score = 0;
  let floor: PriorityLevel | null = null;
  const hours = a.dueAt ? (new Date(a.dueAt).getTime() - ctx.now.getTime()) / 36e5 : null;

  if (hours == null) reasons.push('No due date yet');
  else if (hours < 0) {
    score += 60;
    floor = 'critical';
    reasons.push(countdown(a.dueAt, ctx.now)!);
  } else if (hours < 24) {
    score += 45;
    floor = 'critical';
    reasons.push('Due within a day');
  } else if (hours < 48) {
    score += 35;
    reasons.push('Due tomorrow');
  } else if (hours < 72) {
    score += 28;
    reasons.push('Due within three days');
  } else if (hours < 24 * 7) {
    score += 15;
    reasons.push(`Due in ${Math.floor(hours / 24)} days`);
  } else if (hours < 24 * 14) {
    score += 6;
    reasons.push(`Due in ${Math.floor(hours / 24)} days`);
  } else {
    score += 2;
    reasons.push('Due later');
  }

  if (weight != null) {
    score += weight >= 20 ? 20 : weight >= 10 ? 12 : weight >= 5 ? 6 : 2;
    if (weight >= 5) reasons.push(`Worth about ${weight}% of the grade`);
  }

  if (remaining.minutes == null) reasons.push('No time estimate yet');
  else if (remaining.minutes > 0) {
    const tight = hours != null && hours > 0 && remaining.minutes / 60 >= hours * 0.25;
    if (tight) {
      score += 15;
      reasons.push(`About ${hoursText(remaining.minutes)} of work left — tight for the time remaining`);
    } else if (remaining.minutes >= 180) {
      score += 6;
      reasons.push(`About ${hoursText(remaining.minutes)} of work left`);
    }
  }

  if (progress != null && progress >= 75 && progress < 100) {
    score += 4;
    reasons.push(`Nearly done (${progress}%)`);
  } else if ((progress ?? 0) === 0 && a.status === 'not_started' && hours != null && hours < 72) {
    score += 6;
    reasons.push('Not started yet');
  }

  const waiting = blockers(a, ctx.assignments);
  if (waiting.length) reasons.push(`Waiting on: ${waiting.map((w) => w.title).join(', ')}`);
  const needed = dependents(a, ctx.assignments).filter((d) => d.dueAt && new Date(d.dueAt).getTime() - ctx.now.getTime() < 7 * 864e5);
  if (needed.length) {
    score += 12;
    reasons.push(`Needed before: ${needed.map((d) => d.title).join(', ')}`);
  }

  let suggested: PriorityLevel = score >= 55 ? 'critical' : score >= 35 ? 'high' : score >= 18 ? 'medium' : 'low';
  if (floor && LEVEL_RANK[floor] < LEVEL_RANK[suggested]) suggested = floor;
  const level = a.priorityOverride ?? suggested;
  const overridden = !!a.priorityOverride && a.priorityOverride !== suggested;
  if (a.priorityOverride) reasons.unshift(overridden ? `You set this to ${a.priorityOverride} (suggested: ${suggested})` : `You set this to ${a.priorityOverride}`);
  return { level, suggested, overridden, score: Math.round(score), reasons, weight, remaining, progress };
}

/** The older Importance field (low / normal / high) kept in step with an override. */
export const importanceFor = (level: PriorityLevel | null): Assignment['priority'] => (level === 'critical' || level === 'high' ? 'high' : level === 'low' ? 'low' : 'normal');

/* ───────────────────────── Views, filters & sorting ───────────────────────── */

export interface ViewCtx {
  now: Date;
  weekStartsOn: 0 | 1;
}

export function inView(a: Assignment, view: AssignmentView, { now, weekStartsOn }: ViewCtx): boolean {
  const due = a.dueAt ? new Date(a.dueAt) : null;
  const today = startOfDay(now);
  const weekEnd = addDays(startOfWeek(now, weekStartsOn), 7);
  switch (view) {
    case 'today':
      return !isDone(a) && !!due && dateKey(due) === dateKey(now);
    case 'week':
      return !isDone(a) && !!due && due >= today && due < weekEnd;
    case 'upcoming':
      return !isDone(a) && (!due || due >= weekEnd);
    case 'overdue':
      return isOverdue(a, now);
    case 'completed':
      return isDone(a);
    case 'inbox':
      return isInbox(a);
    default:
      return true; // all, course, term, calendar, board show everything (filters still apply)
  }
}

export interface FilterCtx {
  courses: Course[];
  priorities: Map<string, SmartPriority>;
}

export function matchesFilters(a: Assignment, f: AssignmentFilters, ctx: FilterCtx): boolean {
  const course = a.courseId ? ctx.courses.find((c) => c.id === a.courseId) : undefined;
  if (f.courseId && a.courseId !== f.courseId) return false;
  if (f.termId && course?.termId !== f.termId) return false;
  if (f.kind && (a.kind ?? 'assignment') !== f.kind) return false;
  if (f.status && a.status !== f.status) return false;
  if (f.priority && ctx.priorities.get(a.id)?.level !== f.priority) return false;
  const q = normalize(f.q ?? '');
  if (q) {
    const hay = normalize([a.title, a.description, a.notes, a.rubric, course?.code, course?.title, kindLabel(a.kind)].filter(Boolean).join(' '));
    if (!q.split(' ').every((w) => hay.includes(w))) return false;
  }
  return true;
}

export const activeFilterCount = (f: AssignmentFilters) => [f.q.trim(), f.courseId, f.termId, f.kind, f.priority, f.status].filter(Boolean).length;

export function sortAssignments(list: Assignment[], sort: AssignmentSort, ctx: FilterCtx): Assignment[] {
  const code = (a: Assignment) => (a.courseId ? ctx.courses.find((c) => c.id === a.courseId)?.code ?? '' : '~');
  const due = (a: Assignment) => a.dueAt ?? '9999';
  const rank = (a: Assignment) => (isDone(a) ? 9 : LEVEL_RANK[ctx.priorities.get(a.id)?.level ?? 'low']);
  const cmp: Record<AssignmentSort, (x: Assignment, y: Assignment) => number> = {
    due: (x, y) => Number(isDone(x)) - Number(isDone(y)) || due(x).localeCompare(due(y)) || x.title.localeCompare(y.title),
    priority: (x, y) => rank(x) - rank(y) || (ctx.priorities.get(y.id)?.score ?? 0) - (ctx.priorities.get(x.id)?.score ?? 0) || due(x).localeCompare(due(y)),
    course: (x, y) => code(x).localeCompare(code(y)) || due(x).localeCompare(due(y)),
    title: (x, y) => x.title.localeCompare(y.title),
    added: (x, y) => y.createdAt.localeCompare(x.createdAt),
  };
  return [...list].sort(cmp[sort]);
}

/** Groups for the “By course” and “By semester” views. */
export function groupAssignments(list: Assignment[], by: 'course' | 'term', courses: Course[], terms: Term[]): { key: string; title: string; items: Assignment[] }[] {
  const groups = new Map<string, { key: string; title: string; items: Assignment[] }>();
  for (const a of list) {
    const c = a.courseId ? courses.find((x) => x.id === a.courseId) : undefined;
    let key: string;
    let title: string;
    if (by === 'course') {
      key = c?.id ?? 'none';
      title = c ? [c.code, c.title].filter(Boolean).join(' · ') : 'Not filed under a course';
    } else {
      const t = c?.termId ? terms.find((x) => x.id === c.termId) : undefined;
      key = t?.id ?? (c ? 'no-term' : 'none');
      title = t?.name ?? (c ? 'No semester (self-paced)' : 'Not filed under a course');
    }
    if (!groups.has(key)) groups.set(key, { key, title, items: [] });
    groups.get(key)!.items.push(a);
  }
  return [...groups.values()].sort((x, y) => (x.key === 'none' ? 1 : y.key === 'none' ? -1 : x.title.localeCompare(y.title)));
}

/* ───────────────────────── Workload warnings ───────────────────────── */

export const MAJOR_KINDS: AssignmentKind[] = ['paper', 'essay', 'project', 'exam', 'skills_assessment'];

/** “Major” means a big kind of work, a large share of the grade, or a long estimate — never a guess. */
export function majorReason(a: Assignment, weight: number | null): string | null {
  if (MAJOR_KINDS.includes(a.kind ?? 'assignment')) return kindLabel(a.kind).toLowerCase();
  if (weight != null && weight >= 10) return `worth ${weight}% of the grade`;
  if (a.estimatedMinutes != null && a.estimatedMinutes >= 180) return `about ${formatMinutes(a.estimatedMinutes)} of work`;
  return null;
}

export interface WorkloadDay {
  date: string;
  items: { assignment: Assignment; why: string }[];
}

/** Days in the next `days` days with two or more major assignments due. */
export function workloadWarnings(assignments: Assignment[], weightOf: (a: Assignment) => number | null, now: Date, days = 14): WorkloadDay[] {
  const start = startOfDay(now);
  const end = addDays(start, days);
  const byDay = new Map<string, WorkloadDay>();
  for (const a of assignments) {
    if (a.archived !== 0 || isDone(a) || !a.dueAt) continue;
    const due = new Date(a.dueAt);
    if (due < start || due >= end) continue;
    const why = majorReason(a, weightOf(a));
    if (!why) continue;
    const k = dateKey(due);
    if (!byDay.has(k)) byDay.set(k, { date: k, items: [] });
    byDay.get(k)!.items.push({ assignment: a, why });
  }
  return [...byDay.values()].filter((d) => d.items.length >= 2).sort((x, y) => x.date.localeCompare(y.date));
}

/* ───────────────────────── Analytics ───────────────────────── */

export interface AssignmentStats {
  active: number;
  completed: number;
  overdue: number;
  dueThisWeek: number;
  remaining: { minutes: number; unestimated: number };
  weekly: { due: number; done: number; rate: number | null };
  onTime: { onTime: number; late: number; rate: number | null };
  byCourse: { courseId: string | null; open: number; minutes: number; unestimated: number }[];
  estimateVsActual: { count: number; estimated: number; actual: number };
}

export function assignmentStats(args: { assignments: Assignment[]; steps: AssignmentSubtask[]; sessions: StudySession[]; now: Date; weekStartsOn: 0 | 1 }): AssignmentStats {
  const { now } = args;
  const list = args.assignments.filter((a) => a.archived === 0);
  const open = list.filter((a) => !isDone(a));
  const done = list.filter(isDone);
  const weekStart = startOfWeek(now, args.weekStartsOn);
  const weekEnd = addDays(weekStart, 7);
  const inWeek = (iso?: string | null) => !!iso && new Date(iso) >= weekStart && new Date(iso) < weekEnd;

  let minutes = 0;
  let unestimated = 0;
  const byCourse = new Map<string | null, { courseId: string | null; open: number; minutes: number; unestimated: number }>();
  for (const a of open) {
    const r = remainingWork(a, args.steps);
    const row = byCourse.get(a.courseId) ?? { courseId: a.courseId, open: 0, minutes: 0, unestimated: 0 };
    row.open++;
    if (r.minutes == null) {
      unestimated++;
      row.unestimated++;
    } else {
      minutes += r.minutes;
      row.minutes += r.minutes;
    }
    byCourse.set(a.courseId, row);
  }

  const dueThisWeek = list.filter((a) => inWeek(a.dueAt));
  const weeklyDone = dueThisWeek.filter(isDone).length;

  const timed = done.filter((a) => a.dueAt && a.submittedAt);
  const onTime = timed.filter((a) => a.submittedAt! <= a.dueAt!).length;

  const compared = done.map((a) => ({ a, actual: actualSpent(a, args.sessions) })).filter(({ a, actual }) => a.estimatedMinutes != null && actual > 0);

  return {
    active: open.length,
    completed: done.length,
    overdue: open.filter((a) => isOverdue(a, now)).length,
    dueThisWeek: dueThisWeek.filter((a) => !isDone(a)).length,
    remaining: { minutes, unestimated },
    weekly: { due: dueThisWeek.length, done: weeklyDone, rate: dueThisWeek.length ? Math.round((weeklyDone / dueThisWeek.length) * 100) : null },
    onTime: { onTime, late: timed.length - onTime, rate: timed.length ? Math.round((onTime / timed.length) * 100) : null },
    byCourse: [...byCourse.values()].sort((x, y) => y.minutes - x.minutes || y.open - x.open),
    estimateVsActual: {
      count: compared.length,
      estimated: compared.reduce((n, c) => n + (c.a.estimatedMinutes ?? 0), 0),
      actual: compared.reduce((n, c) => n + c.actual, 0),
    },
  };
}

/* ───────────────────────── Repeating assignments ───────────────────────── */

export interface Occurrence {
  key: string; // "1", "2", …
  n: number;
  date: string; // YYYY-MM-DD
}

/** Every due date a rule produces, from its start to its end date (inclusive). */
export function occurrenceDates(rule: Pick<RecurrenceRule, 'startDate' | 'endDate' | 'dueWeekday' | 'frequency'>): Occurrence[] {
  if (!rule.startDate || !rule.endDate || rule.endDate < rule.startDate) return [];
  const [y, m, d] = rule.startDate.split('-').map(Number);
  let cur = new Date(y, m - 1, d);
  while (cur.getDay() !== rule.dueWeekday) cur = addDays(cur, 1);
  const step = rule.frequency === 'biweekly' ? 14 : 7;
  const out: Occurrence[] = [];
  for (let n = 1; n <= 200 && dateKey(cur) <= rule.endDate; n++) {
    out.push({ key: String(n), n, date: dateKey(cur) });
    cur = addDays(cur, step);
  }
  return out;
}

export const occurrenceTitle = (rule: Pick<RecurrenceRule, 'title'>, n: number) => `${rule.title} ${n}`;

/* ───────────────────────── Step templates ───────────────────────── */

export interface BuiltInTemplate {
  id: string;
  name: string;
  kinds: AssignmentKind[];
  steps: string[];
}

/** Generic starting points only — no time estimates are assumed. Edit freely after adding. */
export const BUILT_IN_TEMPLATES: BuiltInTemplate[] = [
  { id: 'paper', name: 'Research paper', kinds: ['paper'], steps: ['Review instructions', 'Review grading rubric', 'Find sources', 'Create outline', 'Write introduction', 'Complete body paragraphs', 'Write conclusion', 'Verify citations', 'Proofread', 'Submit assignment'] },
  { id: 'essay', name: 'Essay', kinds: ['essay'], steps: ['Review instructions', 'Review grading rubric', 'Choose a focus', 'Create outline', 'Write a first draft', 'Revise', 'Proofread', 'Submit assignment'] },
  { id: 'discussion', name: 'Discussion post', kinds: ['discussion'], steps: ['Read the prompt', 'Do the required reading', 'Draft the post', 'Add citations if required', 'Post it'] },
  { id: 'discussion_reply', name: 'Discussion replies', kinds: ['discussion_reply'], steps: ['Read classmates’ posts', 'Choose posts to reply to', 'Write replies', 'Check the reply requirements', 'Post replies'] },
  { id: 'quiz', name: 'Quiz', kinds: ['quiz'], steps: ['Review the material covered', 'Check the time limit and attempts', 'Take the quiz'] },
  { id: 'exam', name: 'Exam', kinds: ['exam'], steps: ['Confirm date, time and format', 'Gather study materials', 'Make a study plan', 'Review notes', 'Do practice questions', 'Final review'] },
  { id: 'project', name: 'Project', kinds: ['project'], steps: ['Review instructions and rubric', 'Break it into milestones', 'Gather resources', 'Build a first version', 'Check against the rubric', 'Finish and submit'] },
  { id: 'reading', name: 'Reading', kinds: ['reading'], steps: ['Skim the headings', 'Read', 'Take notes', 'Summarise the key points'] },
  { id: 'seminar', name: 'Seminar', kinds: ['seminar'], steps: ['Do the pre-reading', 'Prepare questions', 'Attend', 'Write a summary'] },
  { id: 'homework', name: 'Homework', kinds: ['homework', 'assignment'], steps: ['Review instructions', 'Complete the work', 'Check answers', 'Submit assignment'] },
  { id: 'clinical', name: 'Clinical paperwork', kinds: ['clinical'], steps: ['Gather shift notes', 'Complete the required forms', 'Check against the guidelines', 'Get signatures if required', 'Submit paperwork'] },
  { id: 'skills', name: 'Skills assessment', kinds: ['skills_assessment'], steps: ['Review the skills checklist', 'Practise each skill', 'Do a timed run-through', 'Attend the assessment'] },
  { id: 'lab', name: 'Lab', kinds: ['lab'], steps: ['Read the lab instructions', 'Prepare the data table', 'Do the lab', 'Write the report', 'Submit assignment'] },
];

/** Steps from a template that are not already on the assignment (so applying twice adds nothing). */
export function newSteps(existing: string[], template: { title: string; minutes?: number | null }[]) {
  const have = new Set(existing.map(normalize));
  const seen = new Set<string>();
  return template.filter((s) => {
    const k = normalize(s.title);
    if (!k || have.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ───────────────────────── Pasted instructions ───────────────────────── */

export interface PasteFinding<T> {
  value: T;
  /** The line it came from. */
  source: string;
  /** Why it needs a check, e.g. “The year is not written”. */
  check?: string;
}
export interface PasteFindings {
  title?: PasteFinding<string>;
  due?: PasteFinding<{ date: string; time: string | null }>;
  available?: PasteFinding<{ date: string; time: string | null }>;
  points?: PasteFinding<number>;
}

const DUE_RE = /\b(due|deadline|closes?|submit by|until)\b/i;
const AVAIL_RE = /\b(available|opens?|unlocks?|starts?)\b/i;

/**
 * Reads text pasted from Canvas, Brightspace and similar pages. Only what is
 * written is suggested — and you choose whether to use each suggestion.
 */
export function parsePasted(text: string, now: Date): PasteFindings {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const ctx = { rangeStart: dateKey(addDays(now, -60)), rangeEnd: dateKey(addDays(now, 300)) };
  const out: PasteFindings = {};
  const dated = (line: string) => {
    const hit = findDates(line, ctx).find((h) => h.date);
    return hit ? { date: hit.date!, time: findTime(line), check: hit.ambiguous } : null;
  };
  for (const line of lines) {
    if (!out.due && DUE_RE.test(line)) {
      // Canvas puts "Available … until …" on one line; the date after "until/due" is the deadline.
      const m = line.match(DUE_RE)!;
      const after = line.slice(m.index!);
      const d = dated(after) ?? (AVAIL_RE.test(line) ? null : dated(line));
      if (d) out.due = { value: { date: d.date, time: d.time }, source: line, check: d.check ?? (d.time ? undefined : 'No time is written') };
    }
    if (!out.available && AVAIL_RE.test(line)) {
      const m = line.match(AVAIL_RE)!;
      const until = line.search(/\b(until|due)\b/i);
      const seg = line.slice(m.index!, until > m.index! ? until : undefined);
      const d = dated(seg);
      if (d) out.available = { value: { date: d.date, time: d.time }, source: line, check: d.check };
    }
    if (!out.points) {
      const p = line.match(/\b(?:points?|pts)\s*(?:possible)?\s*[:\-]?\s*(\d+(?:\.\d+)?)\b/i) ?? line.match(/\b(\d+(?:\.\d+)?)\s*(?:points?|pts)\b/i);
      if (p) out.points = { value: Number(p[1]), source: line };
    }
  }
  const first = lines[0];
  if (first && first.length <= 120 && !DUE_RE.test(first) && !AVAIL_RE.test(first) && !/\bpoints?\b/i.test(first)) out.title = { value: first, source: first };
  return out;
}
