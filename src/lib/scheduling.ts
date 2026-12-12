import type { Assignment, AssignmentSubtask, ClinicalLog, ClinicalRotation, Course, Exam, ISODate, PlanningPrefs, StudySession, Term } from '../db/schema';
import { addDays, dateKey, formatMinutes, isDone, parseDateKey, remainingWork, startOfDay } from './academics';
import { MAJOR_KINDS } from './assignments';
import { atTime, isStudyBlock, onDay, termDates, type Occ } from './calendar';
import { expandRecurrence } from './conflicts';
import { timing } from './courses';

/**
 * Smart scheduling: free time, the study-block assistant, conflict checks,
 * analytics and the semester timeline. Everything here only *reads* — nothing
 * moves or edits a commitment. Suggestions become real only when you accept them.
 */

const MIN = 60000;
const mins = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / MIN));
const shortDay = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const shortTime = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Items that take up time (not deadlines, not all-day, not cancelled). */
export const busyItems = (rows: Occ[]) => rows.filter((o) => !o.allDay && !o.point && !o.cancelled && o.end > o.start && !(o.kind === 'block' && o.done));

/* ───────────────────────── Free time ───────────────────────── */

export interface Window {
  start: Date;
  end: Date;
}

/**
 * Free windows in one day inside your study hours. Busy items are padded by
 * the break length, and by travel time before anything that needs travel.
 */
export function freeWindows(day: Date, rows: Occ[], planning: PlanningPrefs, from?: Date, pad = planning.breakMinutes ?? 0): Window[] {
  const key = dateKey(day);
  let ws = atTime(key, planning.dayStart);
  const we = atTime(key, planning.dayEnd);
  if (from && from > ws) ws = from;
  if (we <= ws) return [];
  const busy = busyItems(onDay(rows, day))
    .map((o) => [o.start.getTime() - (pad + (o.travelMinutes ?? 0)) * MIN, o.end.getTime() + pad * MIN] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: Window[] = [];
  let cursor = ws.getTime();
  for (const [s, e] of busy) {
    if (s > cursor) out.push({ start: new Date(cursor), end: new Date(Math.min(s, we.getTime())) });
    cursor = Math.max(cursor, e);
    if (cursor >= we.getTime()) break;
  }
  if (we.getTime() > cursor) out.push({ start: new Date(cursor), end: we });
  return out.filter((w) => mins(w.start, w.end) >= (planning.minBlockMinutes || 15));
}

export const windowMinutes = (ws: Window[]) => ws.reduce((n, w) => n + mins(w.start, w.end), 0);

/* ───────────────────────── Scheduling assistant ───────────────────────── */

export interface Suggestion {
  key: string;
  title: string;
  start: Date;
  end: Date;
  minutes: number;
  assignmentId: string | null;
  examId: string | null;
  courseId: string | null;
  blockType: 'assignment' | 'exam_prep';
  reason: string;
}

export interface Need {
  key: string;
  title: string;
  assignmentId: string | null;
  examId: string | null;
  courseId: string | null;
  /** Work still to place, in minutes. */
  minutes: number;
  /** Latest moment a block may end. */
  deadline: Date;
  reason: string;
  rank: number;
}

export interface SuggestInput {
  occurrences: Occ[];
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  sessions: StudySession[];
  exams: Exam[];
  planning: PlanningPrefs;
  from: Date;
  to: Date;
  now: Date;
  /** Plan for one assignment or exam only. */
  onlyAssignmentId?: string;
  onlyExamId?: string;
  /** Suggestions you turned down this time (by key). */
  rejected?: string[];
}

export interface SuggestResult {
  suggestions: Suggestion[];
  /** Work that could not fit before its deadline. */
  unmet: { title: string; minutes: number; assignmentId: string | null; examId: string | null }[];
  /** Open assignments with no time estimate — the assistant will not guess. */
  needsEstimate: Assignment[];
}

const PRIO_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, normal: 2, low: 3 };

/** Future planned minutes already set aside for an assignment or exam. */
export function plannedMinutesFor(sessions: StudySession[], now: Date, match: (s: StudySession) => boolean) {
  return sessions
    .filter((s) => s.archived === 0 && s.status === 'planned' && s.plannedStart && s.plannedEnd && new Date(s.plannedEnd) > now && match(s))
    .reduce((n, s) => n + mins(new Date(Math.max(new Date(s.plannedStart!).getTime(), now.getTime())), new Date(s.plannedEnd!)), 0);
}

/** What still needs time, most urgent first. */
export function studyNeeds(input: Omit<SuggestInput, 'occurrences' | 'from' | 'to'>): { needs: Need[]; needsEstimate: Assignment[] } {
  const { now, planning } = input;
  const needs: Need[] = [];
  const needsEstimate: Assignment[] = [];
  for (const a of input.assignments) {
    if (a.archived || isDone(a) || !a.dueAt) continue;
    if (input.onlyAssignmentId && a.id !== input.onlyAssignmentId) continue;
    if (input.onlyExamId) continue;
    const due = new Date(a.dueAt);
    if (due <= now) continue;
    const rem = remainingWork(a, input.steps).minutes;
    if (rem == null) {
      needsEstimate.push(a);
      continue;
    }
    const left = rem - plannedMinutesFor(input.sessions, now, (s) => s.assignmentId === a.id);
    if (left < 10) continue;
    const target = a.targetAt && new Date(a.targetAt) > now && new Date(a.targetAt) < due ? new Date(a.targetAt) : null;
    needs.push({
      key: `a:${a.id}`,
      title: a.title,
      assignmentId: a.id,
      examId: null,
      courseId: a.courseId,
      minutes: left,
      deadline: target ?? due,
      reason: `${target ? `Your target ${shortDay(target)}` : `Due ${shortDay(due)}`} · about ${formatMinutes(left)} still unscheduled`,
      rank: PRIO_RANK[a.priorityOverride ?? a.priority] ?? 2,
    });
  }
  for (const e of input.exams) {
    if (e.archived || !e.startsAt || e.status !== 'upcoming') continue;
    if (input.onlyExamId && e.id !== input.onlyExamId) continue;
    if (input.onlyAssignmentId) continue;
    const at = new Date(e.startsAt);
    if (at <= now || at > addDays(now, planning.examPrepDays || 7)) continue;
    const done = input.sessions.filter((s) => s.archived === 0 && s.examId === e.id && s.status === 'completed').reduce((n, s) => n + (s.actualMinutes ?? 0), 0);
    const left = (planning.examPrepMinutes || 0) - done - plannedMinutesFor(input.sessions, now, (s) => s.examId === e.id);
    if (left < 10) continue;
    needs.push({ key: `e:${e.id}`, title: `Prepare: ${e.title}`, assignmentId: null, examId: e.id, courseId: e.courseId, minutes: left, deadline: at, reason: `Exam ${shortDay(at)} · ${formatMinutes(left)} of your prep goal still unscheduled`, rank: 0 });
  }
  needs.sort((a, b) => a.deadline.getTime() - b.deadline.getTime() || a.rank - b.rank);
  return { needs, needsEstimate };
}

/**
 * Suggests study blocks in free time before each deadline. It never overlaps
 * anything already on the calendar and respects your study hours, block length,
 * breaks and daily maximum.
 */
export function suggestStudyBlocks(input: SuggestInput): SuggestResult {
  const { planning } = input;
  const { needs, needsEstimate } = studyNeeds(input);
  const start = input.from > input.now ? input.from : input.now;
  const rows = [...input.occurrences];
  const suggestions: Suggestion[] = [];
  const unmet: SuggestResult['unmet'] = [];
  const maxBlock = Math.max(15, planning.maxBlockMinutes || 50);
  const minBlock = Math.max(15, planning.minBlockMinutes || 25);
  const rejected = new Set(input.rejected ?? []);
  const studyOn = (day: Date) => busyItems(onDay(rows, day)).filter((o) => o.study).reduce((n, o) => n + mins(o.start, o.end), 0);

  for (const need of needs) {
    let left = need.minutes;
    const lastDay = startOfDay(need.deadline < input.to ? need.deadline : input.to);
    for (let day = startOfDay(start); day <= lastDay && left >= 10; day = addDays(day, 1)) {
      let budget = (planning.maxDailyStudyMinutes || 240) - studyOn(day);
      if (budget < 15) continue;
      for (const w of freeWindows(day, rows, planning, start)) {
        if (left < 10 || budget < 15) break;
        let ws = w.start;
        const we = w.end < need.deadline ? w.end : need.deadline;
        while (left >= 10 && budget >= 15 && mins(ws, we) >= Math.min(minBlock, left)) {
          const len = Math.min(maxBlock, left, budget, mins(ws, we));
          if (len < Math.min(minBlock, left)) break;
          const s = new Date(ws);
          const e = new Date(ws.getTime() + len * MIN);
          const key = `${need.key}@${s.toISOString()}`;
          ws = new Date(e.getTime() + (planning.breakMinutes || 0) * MIN);
          if (rejected.has(key)) continue;
          suggestions.push({ key, title: need.examId ? need.title : `Work on: ${need.title}`, start: s, end: e, minutes: len, assignmentId: need.assignmentId, examId: need.examId, courseId: need.courseId, blockType: need.examId ? 'exam_prep' : 'assignment', reason: need.reason });
          // Count the suggestion as busy so later needs never overlap it.
          rows.push({ key, kind: 'block', calendar: 'study', title: need.title, start: s, end: e, allDay: false, source: { table: 'suggestion', id: key }, recurring: false, fixed: false, study: true });
          left -= len;
          budget -= len;
        }
      }
    }
    if (left >= 10) unmet.push({ title: need.title, minutes: left, assignmentId: need.assignmentId, examId: need.examId });
  }
  suggestions.sort((a, b) => a.start.getTime() - b.start.getTime());
  return { suggestions, unmet, needsEstimate };
}

/** Next free slot of a given length (used to reschedule an unfinished block). */
export function nextFreeSlot(rows: Occ[], minutes: number, planning: PlanningPrefs, after: Date, days = 14, ignoreKey?: string): Window | null {
  const others = rows.filter((o) => o.key !== ignoreKey);
  for (let day = startOfDay(after), i = 0; i < days; day = addDays(day, 1), i++) {
    for (const w of freeWindows(day, others, planning, after, planning.breakMinutes ?? 0)) {
      if (mins(w.start, w.end) >= minutes) return { start: w.start, end: new Date(w.start.getTime() + minutes * MIN) };
    }
  }
  return null;
}

/* ───────────────────────── Conflicts & warnings ───────────────────────── */

export type IssueKind = 'class_overlap' | 'conflict' | 'travel' | 'double_booked' | 'overloaded' | 'exam_prep' | 'unscheduled';

export interface Issue {
  id: string;
  kind: IssueKind;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  /** A suggestion only — nothing is changed for you. */
  suggestion: string;
  date: ISODate;
  occKeys: string[];
  assignmentId?: string;
  examId?: string;
}

export const ISSUE_LABELS: Record<IssueKind, string> = {
  class_overlap: 'Overlapping classes',
  conflict: 'Conflicting commitments',
  travel: 'Not enough travel time',
  double_booked: 'Double-booked study time',
  overloaded: 'Overloaded day',
  exam_prep: 'Not enough exam prep',
  unscheduled: 'No work time scheduled',
};

export interface IssueInput {
  occurrences: Occ[];
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  sessions: StudySession[];
  exams: Exam[];
  planning: PlanningPrefs;
  from: Date;
  to: Date;
  now: Date;
}

const isClassLike = (o: Occ) => o.kind === 'class' || o.kind === 'session';

export function detectIssues(input: IssueInput): Issue[] {
  const { planning, now } = input;
  const issues: Issue[] = [];
  const busy = busyItems(input.occurrences).sort((a, b) => a.start.getTime() - b.start.getTime());

  // Overlaps (sweep).
  const active: Occ[] = [];
  for (const o of busy) {
    for (let i = active.length - 1; i >= 0; i--) if (active[i].end <= o.start) active.splice(i, 1);
    for (const p of active) {
      const overlap = mins(o.start, p.end < o.end ? p.end : o.end);
      if (overlap <= 0) continue;
      const date = dateKey(o.start);
      const study = p.kind === 'block' ? p : o.kind === 'block' ? o : null;
      if (study) {
        const other = study === p ? o : p;
        issues.push({
          id: `double:${p.key}|${o.key}`,
          kind: 'double_booked',
          severity: other.fixed ? 'high' : 'medium',
          title: `“${study.title}” overlaps “${other.title}”`,
          detail: `${shortDay(o.start)}, ${overlap} min overlap.`,
          suggestion: other.fixed ? 'Move the study block to a free time — the other commitment is fixed.' : 'Move one of the two blocks to a free time.',
          date,
          occKeys: [p.key, o.key],
        });
      } else {
        const classes = isClassLike(p) && isClassLike(o);
        issues.push({
          id: `overlap:${p.key}|${o.key}`,
          kind: classes ? 'class_overlap' : 'conflict',
          severity: 'high',
          title: `“${p.title}” and “${o.title}” overlap`,
          detail: `${shortDay(o.start)}, ${shortTime(o.start)} — ${overlap} min overlap.`,
          suggestion: classes ? 'Check the class times with your school. You can mark one session as cancelled or moved for that day.' : 'Decide which one to keep, then cancel or move the other for that day.',
          date,
          occKeys: [p.key, o.key],
        });
      }
    }
    active.push(o);
  }

  // Travel time between consecutive items on the same day.
  for (let i = 1; i < busy.length; i++) {
    const cur = busy[i];
    const need = cur.travelMinutes ?? 0;
    if (!need) continue;
    const prev = [...busy.slice(0, i)].reverse().find((p) => dateKey(p.start) === dateKey(cur.start) && p.end <= cur.start);
    if (!prev) continue;
    const arrive = cur.arrival ? atTime(dateKey(cur.start), cur.arrival) : cur.start;
    const gap = mins(prev.end, arrive);
    if (gap < need)
      issues.push({
        id: `travel:${prev.key}|${cur.key}`,
        kind: 'travel',
        severity: 'medium',
        title: `${gap} min to get to “${cur.title}”`,
        detail: `You need about ${need} min of travel after “${prev.title}” ends at ${shortTime(prev.end)}.`,
        suggestion: 'Leave the earlier commitment early, or plan the trip ahead of time.',
        date: dateKey(cur.start),
        occKeys: [prev.key, cur.key],
      });
  }

  // Overloaded days.
  for (let d = startOfDay(input.from); d < input.to; d = addDays(d, 1)) {
    const total = busyItems(onDay(input.occurrences, d)).reduce((n, o) => n + mins(o.start > d ? o.start : d, o.end < addDays(d, 1) ? o.end : addDays(d, 1)), 0);
    if (total > (planning.overloadHours || 10) * 60)
      issues.push({
        id: `overload:${dateKey(d)}`,
        kind: 'overloaded',
        severity: 'medium',
        title: `${shortDay(d)} has ${formatMinutes(total)} scheduled`,
        detail: `That is more than your limit of ${planning.overloadHours} hours.`,
        suggestion: 'Move a flexible study block or personal task to a lighter day.',
        date: dateKey(d),
        occKeys: [],
      });
  }

  // Exams coming up without enough prep.
  for (const e of input.exams) {
    if (e.archived || !e.startsAt || e.status !== 'upcoming') continue;
    const at = new Date(e.startsAt);
    if (at <= now || at < input.from || at >= input.to || at > addDays(now, planning.examPrepDays || 7)) continue;
    const prep = input.sessions
      .filter((s) => s.archived === 0 && (s.examId === e.id || (s.blockType === 'exam_prep' && s.courseId === e.courseId)) && s.plannedStart && new Date(s.plannedStart) < at && s.status !== 'skipped')
      .reduce((n, s) => n + (s.status === 'completed' ? (s.actualMinutes ?? 0) : s.plannedEnd ? mins(new Date(s.plannedStart!), new Date(s.plannedEnd)) : 0), 0);
    if (prep < (planning.examPrepMinutes || 0))
      issues.push({
        id: `prep:${e.id}`,
        kind: 'exam_prep',
        severity: prep === 0 ? 'high' : 'medium',
        title: `${formatMinutes(prep)} of prep before “${e.title}”`,
        detail: `Exam on ${shortDay(at)}. Your prep goal is ${formatMinutes(planning.examPrepMinutes)}.`,
        suggestion: 'Use the scheduling assistant to find prep time before the exam.',
        date: dateKey(at),
        occKeys: [`exams:${e.id}`],
        examId: e.id,
      });
  }

  // Assignments due soon with no work time.
  for (const a of input.assignments) {
    if (a.archived || isDone(a) || !a.dueAt) continue;
    const due = new Date(a.dueAt);
    if (due <= now || due < input.from || due >= input.to) continue;
    const rem = remainingWork(a, input.steps).minutes;
    if (rem === 0) continue;
    const planned = plannedMinutesFor(input.sessions, now, (s) => s.assignmentId === a.id);
    if (planned > 0) continue;
    issues.push({
      id: `unscheduled:${a.id}`,
      kind: 'unscheduled',
      severity: due < addDays(now, 3) ? 'high' : 'low',
      title: `No work time for “${a.title}”`,
      detail: `Due ${shortDay(due)}${rem != null ? ` · about ${formatMinutes(rem)} left` : ' · no time estimate yet'}.`,
      suggestion: rem != null ? 'Schedule a work session from the assignment, or ask the assistant to find time.' : 'Add a time estimate so the assistant can suggest work sessions.',
      date: dateKey(due),
      occKeys: [`assignments:${a.id}`],
      assignmentId: a.id,
    });
  }

  const rank = { high: 0, medium: 1, low: 2 };
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.date.localeCompare(b.date));
}

/** Issues a new or moved item would cause, for warnings before saving. */
export function overlapsWith(rows: Occ[], start: Date, end: Date, ignoreKey?: string): Occ[] {
  return busyItems(rows).filter((o) => o.key !== ignoreKey && o.start < end && o.end > start);
}

/* ───────────────────────── Clinical hours ───────────────────────── */

export interface ClinicalHours {
  scheduled: number;
  scheduledToDate: number;
  completed: number;
  required: number | null;
  remainingRequired: number | null;
}

/** Scheduled hours are worked out from the shift pattern; completed hours come only from your log. */
export function clinicalHours(r: ClinicalRotation, logs: ClinicalLog[], exceptions: { targetTable: string; targetId: string; date: string; change: string; newStart?: string | null; newEnd?: string | null; archived: 0 | 1 }[], now: Date): ClinicalHours {
  const s = r.schedule;
  let scheduled = 0;
  let toDate = 0;
  if (s.startDate) {
    const end = s.endDate ? addDays(parseDateKey(s.endDate), 1) : addDays(parseDateKey(s.startDate), 366);
    const ex = exceptions.filter((e) => e.archived === 0 && e.targetTable === 'clinicalRotations' && e.targetId === r.id);
    for (const o of expandRecurrence(s, parseDateKey(s.startDate), end)) {
      const change = ex.find((e) => e.date === dateKey(o.start) && e.change !== 'added');
      if (change) continue; // cancelled or moved — moved shifts are counted below
      const h = mins(o.start, o.end) / 60;
      scheduled += h;
      if (o.end <= now) toDate += h;
    }
    for (const e of ex) {
      if ((e.change === 'moved' || e.change === 'added') && e.newStart && e.newEnd) {
        const h = mins(new Date(e.newStart), new Date(e.newEnd)) / 60;
        scheduled += h;
        if (new Date(e.newEnd) <= now) toDate += h;
      }
    }
  }
  const completed = logs.filter((l) => l.archived === 0 && l.rotationId === r.id).reduce((n, l) => n + (Number.isFinite(l.hours) ? l.hours : 0), 0);
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    scheduled: round(scheduled),
    scheduledToDate: round(toDate),
    completed: round(completed),
    required: r.requiredHours ?? null,
    remainingRequired: r.requiredHours != null ? round(Math.max(0, r.requiredHours - completed)) : null,
  };
}

/** Words that suggest patient details were typed into a clinical note. Used only to warn. */
export function looksLikePatientInfo(text: string): string | null {
  const t = text.toLowerCase();
  if (/\b(mrn|medical record|dob|date of birth|ssn|room\s*#?\s*\d|bed\s*#?\s*\d)\b/.test(t)) return 'It mentions a record number, birth date or room/bed number.';
  if (/\b(mr|mrs|ms|miss)\.?\s+[a-z]{2,}/i.test(text) || /\bpatient\s+[A-Z][a-z]+/.test(text)) return 'It seems to include a patient’s name.';
  if (/\b\d{1,2}\/\d{1,2}\/(19|20)\d{2}\b/.test(t)) return 'It includes a full date that could be a birth date.';
  return null;
}

/* ───────────────────────── Analytics ───────────────────────── */

export interface ScheduleStats {
  academicMinutes: number;
  studyPlannedMinutes: number;
  studyCompletedMinutes: number;
  availableMinutes: number;
  clinicalHoursCompleted: number;
  /** Past planned study blocks, and how many were done. */
  pastPlanned: number;
  pastCompleted: number;
  /** pastCompleted / pastPlanned, or null when nothing was planned yet. */
  adherence: number | null;
  plannedVsActual: { planned: number; actual: number };
  byCourse: { courseId: string | null; planned: number; actual: number }[];
  /** Scheduled minutes per weekday (0 = Sunday). */
  byWeekday: number[];
  busiestDay: { date: ISODate; minutes: number } | null;
  /** Remaining estimated assignment work due in the range. */
  workloadMinutes: number;
  workloadUnknown: number;
}

export interface StatsInput {
  occurrences: Occ[];
  sessions: StudySession[];
  logs: ClinicalLog[];
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  planning: PlanningPrefs;
  from: Date;
  to: Date;
  now: Date;
}

export function scheduleStats(input: StatsInput): ScheduleStats {
  const { from, to, now } = input;
  const inRange = (iso?: string | null) => !!iso && new Date(iso) >= from && new Date(iso) < to;
  const academic = busyItems(input.occurrences).filter((o) => o.kind === 'class' || o.kind === 'session' || o.kind === 'clinical' || o.kind === 'exam');
  const blocks = input.sessions.filter((s) => s.archived === 0 && isStudyBlock(s) && inRange(s.plannedStart ?? s.createdAt));
  const plannedLen = (s: StudySession) => (s.plannedStart && s.plannedEnd ? mins(new Date(s.plannedStart), new Date(s.plannedEnd)) : 0);
  const actualOf = (s: StudySession) => (s.status === 'completed' ? (s.actualMinutes ?? plannedLen(s)) : 0);
  const past = blocks.filter((s) => s.plannedStart && s.plannedEnd && new Date(s.plannedEnd) <= now);
  const pastCompleted = past.filter((s) => s.status === 'completed').length;
  const byCourseMap = new Map<string | null, { planned: number; actual: number }>();
  for (const s of blocks) {
    const k = s.courseId ?? null;
    const row = byCourseMap.get(k) ?? { planned: 0, actual: 0 };
    row.planned += plannedLen(s);
    row.actual += actualOf(s);
    byCourseMap.set(k, row);
  }
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  let busiest: ScheduleStats['busiestDay'] = null;
  let available = 0;
  for (let d = startOfDay(from); d < to; d = addDays(d, 1)) {
    const m = busyItems(onDay(input.occurrences, d)).reduce((n, o) => n + mins(o.start > d ? o.start : d, o.end < addDays(d, 1) ? o.end : addDays(d, 1)), 0);
    byWeekday[d.getDay()] += m;
    if (m > 0 && (!busiest || m > busiest.minutes)) busiest = { date: dateKey(d), minutes: m };
    const fixedOnly = input.occurrences.filter((o) => o.fixed);
    available += windowMinutes(freeWindows(d, fixedOnly, input.planning, undefined, 0));
  }
  let workload = 0;
  let unknown = 0;
  for (const a of input.assignments) {
    if (a.archived || isDone(a) || !inRange(a.dueAt)) continue;
    const r = remainingWork(a, input.steps).minutes;
    if (r == null) unknown++;
    else workload += r;
  }
  const planned = blocks.reduce((n, s) => n + plannedLen(s), 0);
  const actual = blocks.reduce((n, s) => n + actualOf(s), 0);
  return {
    academicMinutes: academic.reduce((n, o) => n + mins(o.start, o.end), 0),
    studyPlannedMinutes: planned,
    studyCompletedMinutes: actual,
    availableMinutes: available,
    clinicalHoursCompleted: Math.round(input.logs.filter((l) => l.archived === 0 && l.date >= dateKey(from) && l.date < dateKey(to)).reduce((n, l) => n + l.hours, 0) * 100) / 100,
    pastPlanned: past.length,
    pastCompleted,
    adherence: past.length ? Math.round((pastCompleted / past.length) * 100) : null,
    plannedVsActual: { planned: past.reduce((n, s) => n + plannedLen(s), 0), actual: past.reduce((n, s) => n + actualOf(s), 0) },
    byCourse: [...byCourseMap.entries()].map(([courseId, v]) => ({ courseId, ...v })).sort((a, b) => b.planned + b.actual - (a.planned + a.actual)),
    byWeekday,
    busiestDay: busiest,
    workloadMinutes: workload,
    workloadUnknown: unknown,
  };
}

/** Percentage change, or null when there is nothing to compare with. */
export const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

/* ───────────────────────── Semester timeline ───────────────────────── */

export interface Milestone {
  date: ISODate;
  end?: ISODate;
  label: string;
  kind: 'term' | 'registration' | 'break' | 'exam' | 'clinical' | 'project' | 'milestone' | 'event';
  ref?: { table: string; id: string };
}

export interface TermTimeline {
  milestones: Milestone[];
  percent: number | null;
  totalWeeks: number | null;
  instructionalWeeks: number | null;
  weeksRemaining: number | null;
  instructionalWeeksRemaining: number | null;
  phase: string | null;
}

export function termTimeline(term: Term, data: { courses: Course[]; exams: Exam[]; assignments: Assignment[]; rotations: ClinicalRotation[]; events: { id: string; title: string; startsAt: string; category: string; archived: 0 | 1; cancelled?: 0 | 1 }[] }, now: Date): TermTimeline {
  const ids = new Set(data.courses.filter((c) => c.termId === term.id && c.archived === 0).map((c) => c.id));
  const inTerm = (d: string) => d >= term.startDate && (!term.endDate || d <= term.endDate);
  const ms: Milestone[] = [];
  for (const k of termDates(term)) ms.push({ date: k.date, label: k.label, kind: k.label.startsWith('Term') ? 'term' : 'registration', ref: { table: 'terms', id: term.id } });
  for (const b of term.breaks ?? []) if (b.startDate) ms.push({ date: b.startDate, end: b.endDate, label: b.name || 'Break', kind: 'break' });
  for (const e of data.exams) {
    if (e.archived || !e.startsAt || !ids.has(e.courseId) || e.status === 'cancelled') continue;
    if (!['midterm', 'final', 'practical', 'certification', 'objective_assessment'].includes(e.examType)) continue;
    ms.push({ date: dateKey(new Date(e.startsAt)), label: e.title, kind: 'exam', ref: { table: 'exams', id: e.id } });
  }
  for (const a of data.assignments) {
    if (a.archived || !a.dueAt || !a.courseId || !ids.has(a.courseId)) continue;
    if (!MAJOR_KINDS.includes(a.kind ?? 'assignment') && !((a.weightPercent ?? 0) >= 15)) continue;
    ms.push({ date: dateKey(new Date(a.dueAt)), label: a.title, kind: 'project', ref: { table: 'assignments', id: a.id } });
  }
  for (const r of data.rotations) {
    if (r.archived || !r.schedule.startDate) continue;
    if (r.termId !== term.id && !(r.courseId && ids.has(r.courseId))) continue;
    ms.push({ date: r.schedule.startDate, end: r.schedule.endDate ?? undefined, label: `${r.title} (${r.facility})`, kind: 'clinical', ref: { table: 'clinicalRotations', id: r.id } });
  }
  for (const ev of data.events) {
    if (ev.archived || ev.cancelled === 1) continue;
    if (!['milestone', 'registration', 'school_date', 'holiday'].includes(ev.category)) continue;
    const d = dateKey(new Date(ev.startsAt));
    if (!inTerm(d) && ev.category !== 'milestone') continue;
    ms.push({ date: d, label: ev.title, kind: ev.category === 'milestone' ? 'milestone' : ev.category === 'holiday' ? 'break' : 'event', ref: { table: 'calendarEvents', id: ev.id } });
  }
  ms.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
  const t = timing(term, now);
  const weeks = (d: number | null) => (d == null ? null : Math.ceil(d / 7));
  let breakDaysTotal = 0;
  for (const b of term.breaks ?? []) if (b.startDate && b.endDate && b.endDate >= b.startDate) breakDaysTotal += Math.round((parseDateKey(b.endDate).getTime() - parseDateKey(b.startDate).getTime()) / 864e5) + 1;
  return {
    milestones: ms,
    percent: t?.percent ?? null,
    totalWeeks: weeks(t?.totalDays ?? null),
    instructionalWeeks: t?.totalDays != null ? weeks(Math.max(0, t.totalDays - breakDaysTotal)) : null,
    weeksRemaining: weeks(t?.remainingDays ?? null),
    instructionalWeeksRemaining: weeks(t?.instructionalDaysRemaining ?? null),
    phase: t?.phase ?? null,
  };
}
