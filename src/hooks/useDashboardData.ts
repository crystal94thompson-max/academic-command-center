import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../db/database';
import { routineCadence } from '../db/actions';
import type {
  AcademicGoal,
  Assignment,
  AssignmentSubtask,
  CalendarEvent,
  ClinicalRotation,
  ClassSchedule,
  CourseUnit,
  GradingPolicy,
  LearningItem,
  Course,
  Exam,
  Grade,
  GradingCategory,
  Instructor,
  PersonalSchedule,
  RoutineRun,
  RoutineTemplate,
  ScheduleException,
  School,
  StudySession,
  Term,
  UserPreferences,
} from '../db/schema';
import {
  addDays,
  applyOverride,
  buildDay,
  courseProgress,
  dateKey,
  forecast,
  isDone,
  remainingWork,
  routinePeriodKey,
  scorePriorities,
  startOfDay,
  startOfWeek,
  weekSummary,
  type CourseProgress,
} from '../lib/academics';
import { courseStanding, currentUnit, type CurrentUnit, type Standing } from '../lib/courses';

export interface Raw {
  schools: School[];
  terms: Term[];
  instructors: Instructor[];
  courses: Course[];
  categories: GradingCategory[];
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  exams: Exam[];
  grades: Grade[];
  classSchedules: ClassSchedule[];
  personalSchedules: PersonalSchedule[];
  exceptions: ScheduleException[];
  events: CalendarEvent[];
  sessions: StudySession[];
  goals: AcademicGoal[];
  routines: RoutineTemplate[];
  runs: RoutineRun[];
  units: CourseUnit[];
  items: LearningItem[];
  policies: GradingPolicy[];
  rotations: ClinicalRotation[];
}

const active = <T,>(t: string) => db.table(t).where('archived').equals(0).toArray() as Promise<T[]>;

/** All active records the dashboard reads. Re-runs whenever any of them change. */
export function useRaw(): Raw | undefined {
  return useLiveQuery(async () => {
    const [schools, terms, instructors, courses, categories, assignments, steps, exams, grades, classSchedules, personalSchedules, exceptions, events, sessions, goals, routines, runs, units, items, policies, rotations] = await Promise.all([
      active<School>('schools'),
      active<Term>('terms'),
      active<Instructor>('instructors'),
      active<Course>('courses'),
      active<GradingCategory>('gradingCategories'),
      active<Assignment>('assignments'),
      active<AssignmentSubtask>('assignmentSubtasks'),
      active<Exam>('exams'),
      active<Grade>('grades'),
      active<ClassSchedule>('classSchedules'),
      active<PersonalSchedule>('personalSchedules'),
      active<ScheduleException>('scheduleExceptions'),
      active<CalendarEvent>('calendarEvents'),
      active<StudySession>('studySessions'),
      active<AcademicGoal>('academicGoals'),
      active<RoutineTemplate>('routineTemplates'),
      active<RoutineRun>('routineRuns'),
      active<CourseUnit>('units'),
      active<LearningItem>('learningItems'),
      active<GradingPolicy>('gradingPolicies'),
      active<ClinicalRotation>('clinicalRotations'),
    ]);
    return { schools, terms, instructors, courses, categories, assignments, steps, exams, grades, classSchedules, personalSchedules, exceptions, events, sessions, goals, routines, runs, units, items, policies, rotations };
  }, []);
}

/** The current time, refreshed every minute so "today" and countdowns stay right. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

export const isCurrentTerm = (t: Term, now: Date) => t.status === 'current' || (t.status !== 'completed' && t.startDate <= dateKey(now) && (!t.endDate || t.endDate >= dateKey(now)));

export function buildModel(raw: Raw, prefs: UserPreferences, now: Date) {
  const f = prefs.dashboard.filters;
  const today = dateKey(now);
  const termById = new Map(raw.terms.map((t) => [t.id, t]));

  // Filters narrow courses; everything course-linked follows. Personal items always show.
  const allActiveCourses = raw.courses.filter((c) => c.status === 'active' || c.status === 'planned');
  const courses = allActiveCourses
    .filter((c) => !f.schoolId || c.schoolId === f.schoolId)
    .filter((c) => !f.termId || c.termId === f.termId)
    .filter((c) => !f.courseId || c.id === f.courseId)
    .filter((c) => !prefs.courseFocusId || c.id === prefs.courseFocusId)
    .sort((a, b) => a.code.localeCompare(b.code));
  const ids = new Set(courses.map((c) => c.id));
  const filtered = !!(f.schoolId || f.termId || f.courseId || prefs.courseFocusId);
  const inCourses = <T extends { courseId?: string | null }>(r: T) => (r.courseId ? ids.has(r.courseId) : !filtered);
  // Assignments still in the inbox (no course yet) are kept unless a course filter is on.
  const assignments = raw.assignments.filter(inCourses);
  const assignmentIds = new Set(assignments.map((a) => a.id));
  const steps = raw.steps.filter((s) => assignmentIds.has(s.assignmentId));
  const exams = raw.exams.filter((e) => ids.has(e.courseId));
  const grades = raw.grades.filter((g) => ids.has(g.courseId));
  const categories = raw.categories.filter((c) => ids.has(c.courseId));
  const sessions = raw.sessions.filter(inCourses);
  const goals = raw.goals.filter((g) => g.status === 'active' && inCourses(g));

  const dayData = {
    courses,
    classSchedules: raw.classSchedules.filter((c) => ids.has(c.courseId)),
    personalSchedules: raw.personalSchedules,
    exceptions: raw.exceptions,
    events: raw.events.filter(inCourses),
    studySessions: sessions,
    exams,
    assignments,
    learningItems: raw.items.filter((i) => ids.has(i.courseId)),
    terms: raw.terms.filter((t) => !f.termId || t.id === f.termId).filter((t) => !f.schoolId || t.schoolId === f.schoolId),
    rotations: raw.rotations.filter((r) => !r.courseId || ids.has(r.courseId)),
  };
  const planning = prefs.planning;
  const todayPlan = buildDay(now, dayData, planning, now);
  const tomorrowPlan = buildDay(addDays(now, 1), dayData, planning);
  const availableOn = (d: Date) => (dateKey(d) === today ? todayPlan.availableMinutes : buildDay(d, dayData, planning).availableMinutes);

  const suggested = scorePriorities({ assignments, steps, exams, categories, now, availableTodayMinutes: todayPlan.availableMinutes });
  const priorities = applyOverride(suggested, prefs.dashboard.priorityOverride, today);

  const weekStart = startOfWeek(now, prefs.weekStartsOn);
  const week = weekSummary({ assignments, exams, sessions, weekStart, now });
  const outlook = forecast({ assignments, steps, exams, weekStart, weeks: 4, now, availableOn });

  const gradeByCourse = new Map<string, Standing>(courses.map((c) => [c.id, courseStanding(c.id, raw.policies.find((p) => p.courseId === c.id), grades, categories)]));
  const unitByCourse = new Map<string, CurrentUnit>(courses.map((c) => [c.id, currentUnit(c, raw.units.filter((u) => u.courseId === c.id), now)]));
  const progressByCourse = new Map<string, CourseProgress>(courses.map((c) => [c.id, courseProgress(c, c.termId ? termById.get(c.termId) : undefined, assignments, exams, now)]));

  // Is there enough open time for work due by the end of tomorrow?
  const endTomorrow = addDays(startOfDay(now), 2);
  const dueSoon = assignments.filter((a) => !isDone(a) && a.dueAt && new Date(a.dueAt) < endTomorrow);
  let neededMinutes = 0;
  let unestimatedSoon = 0;
  for (const a of dueSoon) {
    const r = remainingWork(a, steps);
    if (r.minutes == null) unestimatedSoon++;
    else neededMinutes += r.minutes;
  }
  const studyTime = {
    neededMinutes,
    unestimatedSoon,
    dueSoon: dueSoon.length,
    availableMinutes: todayPlan.availableMinutes + tomorrowPlan.availableMinutes,
    short: neededMinutes > todayPlan.availableMinutes + tomorrowPlan.availableMinutes,
  };

  const routines = raw.routines
    .map((r) => {
      const periodKey = routinePeriodKey(routineCadence(r), now, prefs.weekStartsOn);
      return { routine: r, cadence: routineCadence(r), periodKey, run: raw.runs.find((x) => x.routineId === r.id && x.periodKey === periodKey) };
    })
    .sort((a, b) => (a.cadence === b.cadence ? a.routine.name.localeCompare(b.routine.name) : a.cadence === 'daily' ? -1 : 1));

  const currentTerms = raw.terms
    .filter((t) => isCurrentTerm(t, now))
    .filter((t) => !f.schoolId || t.schoolId === f.schoolId)
    .filter((t) => !f.termId || t.id === f.termId);

  return {
    now,
    today,
    raw,
    filtered,
    courses,
    courseById: new Map(raw.courses.map((c) => [c.id, c])),
    termById,
    assignments,
    steps,
    exams,
    grades,
    categories,
    sessions,
    goals,
    currentTerms,
    suggested,
    priorities,
    todayPlan,
    tomorrowPlan,
    week,
    weekStart,
    outlook,
    gradeByCourse,
    progressByCourse,
    unitByCourse,
    studyTime,
    routines,
  };
}

export type DashboardModel = ReturnType<typeof buildModel>;

export function useDashboardModel(prefs: UserPreferences) {
  const raw = useRaw();
  const now = useNow();
  return useMemo(() => (raw ? buildModel(raw, prefs, now) : undefined), [raw, prefs, now]);
}
