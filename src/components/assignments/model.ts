import { useMemo } from 'react';
import type { Assignment, Course, Term } from '../../db/schema';
import { activeOnly, useAcademicData, type AcademicData } from '../../hooks/useAcademicData';
import { useNow } from '../../hooks/useDashboardData';
import { assignmentStats, smartPriority, workloadWarnings, type SmartPriority } from '../../lib/assignments';
import { usePreferences } from '../../state/PreferencesContext';

/**
 * Everything the assignment pages need, computed once from live data so the
 * board, lists, calendar and panel always agree.
 */
export function buildAssignmentModel(data: AcademicData, now: Date, weekStartsOn: 0 | 1) {
  const active = activeOnly(data.assignments);
  const steps = activeOnly(data.steps);
  const exams = activeOnly(data.exams);
  const categories = activeOnly(data.categories);
  const pctx = { assignments: active, steps, categories, exams, now };
  const priorities = new Map<string, SmartPriority>(active.map((a) => [a.id, smartPriority(a, pctx)]));
  const weightOf = (a: Assignment) => priorities.get(a.id)?.weight ?? null;
  const courseById = new Map<string, Course>(data.courses.map((c) => [c.id, c]));
  const termById = new Map<string, Term>(data.terms.map((t) => [t.id, t]));
  return {
    data,
    now,
    weekStartsOn,
    active,
    steps,
    priorities,
    weightOf,
    courseById,
    termById,
    courses: activeOnly(data.courses),
    terms: activeOnly(data.terms),
    warnings: workloadWarnings(active, weightOf, now),
    stats: assignmentStats({ assignments: active, steps, sessions: data.sessions, now, weekStartsOn }),
    stepsOf: (id: string) => steps.filter((s) => s.assignmentId === id).sort((a, b) => a.sortOrder - b.sortOrder),
  };
}
export type AssignmentModel = ReturnType<typeof buildAssignmentModel>;

export function useAssignmentModel(): AssignmentModel | undefined {
  const data = useAcademicData();
  const now = useNow();
  const { prefs } = usePreferences();
  return useMemo(() => (data ? buildAssignmentModel(data, now, prefs.weekStartsOn) : undefined), [data, now, prefs.weekStartsOn]);
}
