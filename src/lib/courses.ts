/**
 * Course & term calculations (Phase 3). Pure functions — no database access —
 * so every number on screen can be tested. Nothing here guesses: when the
 * information was never entered, the result says so (null / "unknown").
 */
import type {
  Assignment,
  CalendarEvent,
  Course,
  CourseUnit,
  Exam,
  Grade,
  GradeScaleRow,
  GradingCategory,
  GradingPolicy,
  Instructor,
  LearningItem,
  Term,
  UnitStatus,
} from '../db/schema';
import { addDays, dateKey, isDone, parseDateKey, startOfDay } from './academics';

const DAY = 86_400_000;
const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY);
const round1 = (n: number) => Math.round(n * 10) / 10;

/* ───────────────────────── Terms ───────────────────────── */

export interface Timing {
  phase: 'upcoming' | 'in_progress' | 'ended' | 'open_ended';
  /** Calendar days from first to last day, inclusive. Null when there is no end date. */
  totalDays: number | null;
  /** Days already behind you (today not counted). */
  elapsedDays: number;
  /** Days left including today. Null when there is no end date. */
  remainingDays: number | null;
  percent: number | null;
  /** Days before it starts (upcoming only). */
  startsInDays: number | null;
  /** Break days still ahead inside the remaining time. */
  breakDaysRemaining: number;
  /** Remaining days that are not breaks. */
  instructionalDaysRemaining: number | null;
}

export function timing(span: { startDate?: string | null; endDate?: string | null; breaks?: { startDate: string; endDate: string }[] }, now: Date): Timing | null {
  if (!span.startDate) return null;
  const start = parseDateKey(span.startDate);
  const today = startOfDay(now);
  if (!span.endDate) {
    const elapsed = Math.max(0, daysBetween(start, today));
    return {
      phase: today < start ? 'upcoming' : 'open_ended',
      totalDays: null,
      elapsedDays: elapsed,
      remainingDays: null,
      percent: null,
      startsInDays: today < start ? daysBetween(today, start) : null,
      breakDaysRemaining: 0,
      instructionalDaysRemaining: null,
    };
  }
  const end = parseDateKey(span.endDate);
  const total = Math.max(1, daysBetween(start, end) + 1);
  const elapsed = Math.max(0, Math.min(total, daysBetween(start, today)));
  const remaining = total - elapsed;
  let breakDays = 0;
  const from = today > start ? today : start;
  for (const b of span.breaks ?? []) {
    if (!b.startDate || !b.endDate) continue;
    const bs = parseDateKey(b.startDate) > from ? parseDateKey(b.startDate) : from;
    const be = parseDateKey(b.endDate) < end ? parseDateKey(b.endDate) : end;
    if (be >= bs) breakDays += daysBetween(bs, be) + 1;
  }
  breakDays = Math.min(breakDays, remaining);
  return {
    phase: today < start ? 'upcoming' : today > end ? 'ended' : 'in_progress',
    totalDays: total,
    elapsedDays: elapsed,
    remainingDays: remaining,
    percent: Math.round((elapsed / total) * 100),
    startsInDays: today < start ? daysBetween(today, start) : null,
    breakDaysRemaining: breakDays,
    instructionalDaysRemaining: remaining - breakDays,
  };
}

/** Terms whose dates overlap each other (open-ended terms run forever). Same-school and cross-school overlaps both count. */
export function termOverlaps(terms: Term[]): Map<string, Term[]> {
  const out = new Map<string, Term[]>();
  const end = (t: Term) => t.endDate ?? '9999-12-31';
  for (const a of terms)
    out.set(
      a.id,
      terms.filter((b) => b.id !== a.id && a.startDate <= end(b) && b.startDate <= end(a)),
    );
  return out;
}

const NOT_REGISTERED: Course['status'][] = ['withdrawn', 'transferred'];
/** Credits for courses registered in a term. Courses without a credit value are counted separately, never guessed. */
export function registeredCredits(termId: string, courses: Course[]) {
  const mine = courses.filter((c) => c.termId === termId && !NOT_REGISTERED.includes(c.status));
  const withCredits = mine.filter((c) => c.credits != null);
  return { credits: round1(withCredits.reduce((n, c) => n + (c.credits ?? 0), 0)), courses: mine.length, missing: mine.length - withCredits.length };
}

export interface KeyDate {
  label: string;
  date: string;
  kind: 'registration' | 'withdrawal' | 'tuition' | 'break' | 'start' | 'end';
}
export function termKeyDates(t: Term): KeyDate[] {
  const out: KeyDate[] = [];
  if (t.registrationOpens) out.push({ label: 'Registration opens', date: t.registrationOpens, kind: 'registration' });
  if (t.registrationCloses) out.push({ label: 'Registration closes', date: t.registrationCloses, kind: 'registration' });
  out.push({ label: 'Term starts', date: t.startDate, kind: 'start' });
  if (t.tuitionDeadline) out.push({ label: 'Tuition due', date: t.tuitionDeadline, kind: 'tuition' });
  if (t.withdrawalDeadline) out.push({ label: 'Last day to withdraw', date: t.withdrawalDeadline, kind: 'withdrawal' });
  for (const b of t.breaks ?? []) if (b.startDate) out.push({ label: `${b.name || 'Break'} begins`, date: b.startDate, kind: 'break' });
  if (t.endDate) out.push({ label: 'Term ends', date: t.endDate, kind: 'end' });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ───────────────────────── Units ───────────────────────── */

export const sortUnits = (units: CourseUnit[]) =>
  [...units].sort((a, b) => a.sortOrder - b.sortOrder || (a.number ?? 0) - (b.number ?? 0) || (a.startDate ?? '').localeCompare(b.startDate ?? ''));

export interface UnitProgress {
  done: number;
  total: number;
  percent: number | null;
  status: UnitStatus;
  /** True when you set the status yourself. */
  manual: boolean;
}

const LABEL_WORD: Record<string, string> = { week: 'Week', unit: 'Unit', module: 'Module', chapter: 'Chapter', section: 'Section' };
/** "Week 3: Cells" — uses the course's own word for its sections. */
export function unitName(course: Pick<Course, 'unitLabel'>, u: Pick<CourseUnit, 'number' | 'title'>) {
  const word = LABEL_WORD[course.unitLabel ?? 'unit'];
  if (u.number == null) return u.title;
  const prefix = `${word} ${u.number}`;
  return u.title && u.title.toLowerCase() !== prefix.toLowerCase() ? `${prefix}: ${u.title}` : prefix;
}

/** Progress from a unit's own requirements: its assignments, exams and required readings/sessions. */
export function unitProgress(unit: CourseUnit, assignments: Assignment[], exams: Exam[], items: LearningItem[]): UnitProgress {
  const a = assignments.filter((x) => x.unitId === unit.id && x.status !== 'excused' && x.status !== 'skipped');
  const e = exams.filter((x) => x.unitId === unit.id && x.status !== 'cancelled');
  const i = items.filter((x) => x.unitId === unit.id && x.required === 1);
  const total = a.length + e.length + i.length;
  const done = a.filter(isDone).length + e.filter((x) => x.status === 'completed').length + i.filter((x) => x.done === 1).length;
  const derived: UnitStatus = total === 0 ? 'not_started' : done === total ? 'completed' : done > 0 ? 'in_progress' : 'not_started';
  return {
    done,
    total,
    percent: total ? Math.round((done / total) * 100) : null,
    status: unit.manualStatus ?? derived,
    manual: !!unit.manualStatus,
  };
}

export interface CurrentUnit {
  unit: CourseUnit | null;
  how: 'manual' | 'dates' | 'none';
  /** When between units: the next one coming up. */
  next?: CourseUnit | null;
}

/** The unit you are in now: your manual choice first, otherwise the one whose dates include today. */
export function currentUnit(course: Pick<Course, 'currentUnitId'>, units: CourseUnit[], now: Date): CurrentUnit {
  const sorted = sortUnits(units);
  if (course.currentUnitId) {
    const u = sorted.find((x) => x.id === course.currentUnitId);
    if (u) return { unit: u, how: 'manual' };
  }
  const today = dateKey(now);
  const dated = sorted.filter((u) => u.startDate);
  const hit = dated.find((u) => u.startDate! <= today && (u.endDate ?? u.startDate!) >= today);
  if (hit) return { unit: hit, how: 'dates' };
  const next = dated.filter((u) => u.startDate! > today).sort((a, b) => a.startDate!.localeCompare(b.startDate!))[0] ?? null;
  return { unit: null, how: 'none', next };
}

/**
 * Suggests evenly spaced weekly units across a course's dates. Only used when
 * you ask for it; you can rename, re-date or delete any of them.
 */
export function weeklyUnitPlan(startDate: string, endDate: string, label: string) {
  const start = parseDateKey(startDate);
  const end = parseDateKey(endDate);
  const out: { number: number; title: string; startDate: string; endDate: string }[] = [];
  for (let n = 1, s = start; s <= end && n <= 60; n++, s = addDays(s, 7)) {
    const e = addDays(s, 6) < end ? addDays(s, 6) : end;
    out.push({ number: n, title: `${label} ${n}`, startDate: dateKey(s), endDate: dateKey(e) });
  }
  return out;
}

/* ───────────────────────── Grading ───────────────────────── */

export const sortScale = (scale: GradeScaleRow[]) => [...scale].filter((r) => r.letter.trim() && Number.isFinite(r.min)).sort((a, b) => b.min - a.min);

/** The letter for a percentage, using this course's scale. Null when no scale has been entered. */
export function letterFor(percent: number | null, scale: GradeScaleRow[]): string | null {
  if (percent == null) return null;
  const rows = sortScale(scale);
  if (!rows.length) return null;
  return (rows.find((r) => percent >= r.min) ?? rows[rows.length - 1]).letter;
}

/** Reads a target like "90", "90%" or "B+" through the course's scale. */
export function targetPercent(target: string | undefined | null, scale: GradeScaleRow[]): number | null {
  const t = (target ?? '').trim();
  if (!t) return null;
  const num = t.match(/^(\d+(?:\.\d+)?)\s*%?$/);
  if (num) return Number(num[1]);
  const row = sortScale(scale).find((r) => r.letter.toLowerCase() === t.toLowerCase());
  return row ? row.min : null;
}

export interface Standing {
  method: GradingPolicy['method'] | 'unknown';
  percent: number | null;
  letter: string | null;
  /** Grades actually used. */
  count: number;
  basis: 'weighted' | 'points' | 'pass_fail' | 'none';
  passFail: { passed: number; failed: number; pending: number } | null;
  /** Overall pass/fail when a pass mark is known. */
  passing: boolean | null;
  extraCreditPoints: number;
  /** Explains a missing piece in plain words, e.g. "Add your grading scale to see a letter". */
  notes: string[];
}

const isReal = (g: Grade) => g.archived === 0 && g.isProjection === 0;

/**
 * Current standing under this course's own policy. Only real, recorded grades
 * count; submitted-but-ungraded work is simply not there yet (never a zero).
 * Extra credit adds points earned without adding points possible.
 */
export function courseStanding(courseId: string, policy: GradingPolicy | undefined, grades: Grade[], categories: GradingCategory[]): Standing {
  const mine = grades.filter((g) => g.courseId === courseId && isReal(g));
  const scored = mine.filter((g) => g.pointsEarned != null && ((g.pointsPossible ?? 0) > 0 || g.extraCredit === 1));
  const extra = scored.filter((g) => g.extraCredit === 1).reduce((n, g) => n + (g.pointsEarned ?? 0), 0);
  const scale = policy?.scale ?? [];
  const notes: string[] = [];
  const cats = categories.filter((c) => c.courseId === courseId && c.archived === 0);
  const method: Standing['method'] = policy?.method ?? 'unknown';

  const base = { method, extraCreditPoints: extra, notes } as const;

  if (method === 'pass_fail') {
    const outcomes = mine.filter((g) => g.outcome);
    const passed = outcomes.filter((g) => g.outcome === 'pass' || g.outcome === 'competent').length;
    const failed = outcomes.filter((g) => g.outcome === 'fail' || g.outcome === 'not_yet_competent').length;
    const pct = pointsPercent(scored);
    let passing: boolean | null = null;
    if (failed > 0) passing = false;
    else if (pct != null && policy?.passThreshold != null) passing = pct >= policy.passThreshold;
    else if (passed > 0) passing = true;
    if (pct != null && policy?.passThreshold == null) notes.push('Add the pass mark to see whether this percentage passes.');
    return { ...base, percent: pct, letter: null, count: outcomes.length + scored.length, basis: 'pass_fail', passFail: { passed, failed, pending: 0 }, passing };
  }

  if (!scored.length) return { ...base, percent: null, letter: null, count: 0, basis: 'none', passFail: null, passing: null };

  const weightedCats = cats.filter((c) => (c.weight ?? 0) > 0);
  const useWeights = method === 'weighted' || (method === 'unknown' && weightedCats.length > 0);
  let percent: number | null = null;
  let basis: Standing['basis'] = 'points';
  let count = scored.length;

  if (useWeights && weightedCats.length) {
    let sum = 0;
    let weights = 0;
    count = 0;
    for (const c of weightedCats) {
      let inCat = scored.filter((g) => g.categoryId === c.id);
      const regular = inCat.filter((g) => g.extraCredit !== 1);
      const bonus = inCat.filter((g) => g.extraCredit === 1);
      const drop = Math.min(c.dropLowest ?? 0, Math.max(0, regular.length - 1));
      let kept = regular;
      if (drop > 0) kept = [...regular].sort((a, b) => a.pointsEarned! / a.pointsPossible! - b.pointsEarned! / b.pointsPossible!).slice(drop);
      inCat = [...kept, ...bonus];
      const possible = kept.reduce((n, g) => n + g.pointsPossible!, 0);
      if (possible <= 0) continue;
      const earned = inCat.reduce((n, g) => n + g.pointsEarned!, 0);
      sum += (earned / possible) * c.weight!;
      weights += c.weight!;
      count += inCat.length;
    }
    const uncategorised = scored.filter((g) => !weightedCats.some((c) => c.id === g.categoryId));
    if (uncategorised.length) notes.push(`${uncategorised.length} grade${uncategorised.length === 1 ? ' is' : 's are'} not in a weighted category, so ${uncategorised.length === 1 ? 'it is' : 'they are'} not counted yet.`);
    if (weights > 0) {
      percent = round1((sum / weights) * 100);
      basis = 'weighted';
    }
  } else if (useWeights) {
    notes.push('This course is set to weighted grading, but no category weights have been entered yet.');
  }
  if (percent == null && !(useWeights && method === 'weighted')) {
    percent = pointsPercent(scored);
    basis = 'points';
  }
  if (percent == null) basis = 'none';
  const letter = letterFor(percent, scale);
  if (percent != null && !letter && policy?.display !== 'percent') notes.push('Add your grading scale to see a letter grade.');
  return { ...base, percent, letter, count, basis, passFail: null, passing: null };
}

function pointsPercent(scored: Grade[]): number | null {
  const regular = scored.filter((g) => g.extraCredit !== 1 && (g.pointsPossible ?? 0) > 0);
  const possible = regular.reduce((n, g) => n + g.pointsPossible!, 0);
  if (possible <= 0) return null;
  const earned = scored.reduce((n, g) => n + (g.pointsEarned ?? 0), 0);
  return round1((earned / possible) * 100);
}

/** Sum of category weights — helps spot a policy that does not add up to 100. */
export function weightTotal(categories: GradingCategory[], courseId: string) {
  return round1(categories.filter((c) => c.courseId === courseId && c.archived === 0).reduce((n, c) => n + (c.weight ?? 0), 0));
}

/* ───────────────────────── Course summary ───────────────────────── */

export interface CourseSummary {
  units: { completed: number; remaining: number; total: number };
  assignments: { completed: number; outstanding: number; overdue: number };
  upcomingExams: number;
  requirements: { done: number; total: number; percent: number | null };
  standing: Standing;
  target: { text: string | null; percent: number | null; gap: number | null };
  time: Timing | null;
  credits: number | null;
}

export function courseSummary(args: {
  course: Course;
  term?: Term;
  policy?: GradingPolicy;
  units: CourseUnit[];
  assignments: Assignment[];
  exams: Exam[];
  items: LearningItem[];
  grades: Grade[];
  categories: GradingCategory[];
  now: Date;
}): CourseSummary {
  const { course, now } = args;
  const units = args.units.filter((u) => u.courseId === course.id);
  const assignments = args.assignments.filter((a) => a.courseId === course.id && a.status !== 'excused' && a.status !== 'skipped');
  const exams = args.exams.filter((e) => e.courseId === course.id && e.status !== 'cancelled');
  const items = args.items.filter((i) => i.courseId === course.id && i.required === 1);
  const completedUnits = units.filter((u) => unitProgress(u, assignments, exams, args.items).status === 'completed').length;
  const doneA = assignments.filter(isDone).length;
  const done = doneA + exams.filter((e) => e.status === 'completed').length + items.filter((i) => i.done === 1).length;
  const total = assignments.length + exams.length + items.length;
  const standing = courseStanding(course.id, args.policy, args.grades, args.categories);
  const tPct = targetPercent(course.targetGrade, args.policy?.scale ?? []);
  return {
    units: { completed: completedUnits, remaining: units.length - completedUnits, total: units.length },
    assignments: { completed: doneA, outstanding: assignments.length - doneA, overdue: assignments.filter((a) => !isDone(a) && a.dueAt && new Date(a.dueAt) < now).length },
    upcomingExams: exams.filter((e) => e.status === 'upcoming' && (!e.startsAt || new Date(e.startsAt) >= now)).length,
    requirements: { done, total, percent: total ? Math.round((done / total) * 100) : null },
    standing,
    target: { text: course.targetGrade?.trim() || null, percent: tPct, gap: tPct != null && standing.percent != null ? round1(standing.percent - tPct) : null },
    time: timing({ startDate: course.startDate ?? args.term?.startDate, endDate: course.endDate ?? args.term?.endDate ?? null, breaks: args.term?.breaks }, now),
    credits: course.credits ?? null,
  };
}

/* ───────────────────────── History ───────────────────────── */

export interface HistoryCourse {
  course: Course;
  state: 'completed' | 'withdrawn' | 'incomplete' | 'transferred' | 'in_progress' | 'planned';
  repeated: 'repeat' | 'repeated_later' | null;
  earnedCredits: number;
  archived: boolean;
}
export interface HistoryTerm {
  key: string;
  term: Term | null;
  schoolId: string;
  courses: HistoryCourse[];
  attempted: number;
  earned: number;
  /** Credit-weighted GPA, only when every graded course has grade points in its own scale. */
  gpa: number | null;
  gpaNote: string | null;
  averagePercent: number | null;
}

export function academicHistory(args: { terms: Term[]; courses: Course[]; policies: GradingPolicy[] }): HistoryTerm[] {
  const repeatedIds = new Set(args.courses.map((c) => c.repeatOfCourseId).filter(Boolean) as string[]);
  const byTerm = new Map<string, HistoryTerm>();
  const policyFor = (id: string) => args.policies.find((p) => p.courseId === id);
  for (const c of args.courses) {
    const term = c.termId ? args.terms.find((t) => t.id === c.termId) ?? null : null;
    const key = term?.id ?? `none:${c.schoolId}`;
    const entry = byTerm.get(key) ?? { key, term, schoolId: term?.schoolId ?? c.schoolId, courses: [], attempted: 0, earned: 0, gpa: null, gpaNote: null, averagePercent: null };
    const state: HistoryCourse['state'] = c.status === 'active' ? 'in_progress' : c.status;
    const earnedCredits = c.status === 'completed' && c.creditEarned === 1 ? c.credits ?? 0 : 0;
    entry.courses.push({ course: c, state, repeated: c.repeatOfCourseId ? 'repeat' : repeatedIds.has(c.id) ? 'repeated_later' : null, earnedCredits, archived: c.archived === 1 });
    byTerm.set(key, entry);
  }
  for (const h of byTerm.values()) {
    const finished = h.courses.filter((x) => x.state === 'completed' || x.state === 'withdrawn' || x.state === 'incomplete');
    h.attempted = round1(finished.reduce((n, x) => n + (x.course.credits ?? 0), 0));
    h.earned = round1(h.courses.reduce((n, x) => n + x.earnedCredits, 0));
    const pcts = h.courses.filter((x) => x.state === 'completed' && x.course.finalPercent != null).map((x) => x.course.finalPercent!);
    h.averagePercent = pcts.length ? round1(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
    const graded = h.courses.filter((x) => x.state === 'completed' && x.course.finalGrade && (x.course.credits ?? 0) > 0);
    if (graded.length) {
      let pts = 0;
      let cr = 0;
      let missing = 0;
      for (const g of graded) {
        const row = (policyFor(g.course.id)?.scale ?? []).find((r) => r.letter.toLowerCase() === g.course.finalGrade!.trim().toLowerCase());
        if (row?.points == null) missing++;
        else {
          pts += row.points * g.course.credits!;
          cr += g.course.credits!;
        }
      }
      if (missing) h.gpaNote = `GPA needs grade points in each course’s scale (${missing} missing).`;
      else if (cr > 0) h.gpa = Math.round((pts / cr) * 100) / 100;
    }
    h.courses.sort((a, b) => a.course.code.localeCompare(b.course.code));
  }
  return [...byTerm.values()].sort((a, b) => (b.term?.startDate ?? '').localeCompare(a.term?.startDate ?? ''));
}

/* ───────────────────────── Duplicates ───────────────────────── */

export const normalize = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[‘’“”'"`.,:;!?()[\]{}#*_]/g, '')
    .replace(/[–—-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const codeKey = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dayOf = (iso: string | null | undefined) => (iso ? dateKey(new Date(iso)) : null);

/** Same course, same title, and the same due day (or one has no date). */
export function findDuplicateAssignment<T extends Pick<Assignment, 'courseId' | 'title' | 'dueAt'>>(existing: T[], c: Pick<Assignment, 'courseId' | 'title' | 'dueAt'>): T | undefined {
  const t = normalize(c.title);
  const d = dayOf(c.dueAt);
  return existing.find((a) => a.courseId === c.courseId && normalize(a.title) === t && (!d || !a.dueAt || dayOf(a.dueAt) === d));
}

export function findDuplicateExam<T extends Pick<Exam, 'courseId' | 'title' | 'startsAt'>>(existing: T[], c: Pick<Exam, 'courseId' | 'title' | 'startsAt'>): T | undefined {
  const t = normalize(c.title);
  const d = dayOf(c.startsAt);
  return existing.find((a) => a.courseId === c.courseId && normalize(a.title) === t && (!d || !a.startsAt || dayOf(a.startsAt) === d));
}

/** Same school and term, and the same course code (or title when there is no code). */
export function findDuplicateCourse(existing: Course[], c: Pick<Course, 'schoolId' | 'termId' | 'code' | 'title'>, ignoreId?: string): Course | undefined {
  return existing.find(
    (x) =>
      x.id !== ignoreId &&
      x.schoolId === c.schoolId &&
      (x.termId ?? null) === (c.termId ?? null) &&
      (codeKey(c.code) && codeKey(x.code) ? codeKey(c.code) === codeKey(x.code) : normalize(c.title) === normalize(x.title)),
  );
}

/** Same name (ignoring case and titles like "Dr.") at the same school, or the same email anywhere. */
export function findDuplicateInstructor(existing: Instructor[], c: { name: string; email?: string; schoolId?: string | null }, ignoreId?: string): Instructor | undefined {
  const strip = (n: string) => normalize(n).replace(/^(dr|prof|professor|mr|mrs|ms|mx)\s+/, '');
  const email = (c.email ?? '').trim().toLowerCase();
  return existing.find(
    (x) =>
      x.id !== ignoreId &&
      ((email && (x.email ?? '').toLowerCase() === email) || (strip(x.name) === strip(c.name) && (!x.schoolId || !c.schoolId || x.schoolId === c.schoolId))),
  );
}

export function findDuplicateEvent(existing: CalendarEvent[], c: Pick<CalendarEvent, 'title' | 'startsAt'>): CalendarEvent | undefined {
  const minute = (s: string) => new Date(s).toISOString().slice(0, 16);
  return existing.find((e) => normalize(e.title) === normalize(c.title) && minute(e.startsAt) === minute(c.startsAt));
}

export function findDuplicateUnit(existing: CourseUnit[], c: Pick<CourseUnit, 'courseId' | 'number' | 'title'>): CourseUnit | undefined {
  return existing.find((u) => u.courseId === c.courseId && ((c.number != null && u.number === c.number) || normalize(u.title) === normalize(c.title)));
}

export function findDuplicateItem(existing: LearningItem[], c: Pick<LearningItem, 'courseId' | 'kind' | 'title'>): LearningItem | undefined {
  return existing.find((i) => i.courseId === c.courseId && i.kind === c.kind && normalize(i.title) === normalize(c.title));
}
