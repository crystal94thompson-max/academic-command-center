import { db } from './database';
import { nowISO } from './repository';
import type { AssignmentsUIPrefs, CalendarUIPrefs, LearningPrefs, DashboardPrefs, PlanningPrefs, ReminderKind, UserPreferences, WidgetId } from './schema';

export const ALL_WIDGETS: WidgetId[] = ['priorities', 'schedule', 'assignments', 'overview', 'courses', 'quickActions', 'week', 'forecast', 'routines', 'learning'];

/** Preset dashboard views: which widgets each one shows. */
export const VIEW_PRESETS: Record<Exclude<DashboardPrefs['view'], 'custom'>, { label: string; description: string; shows: WidgetId[] }> = {
  complete: { label: 'Complete', description: 'Every section, in your order.', shows: ALL_WIDGETS },
  today: { label: 'Today', description: 'Just what today needs: priorities, schedule, deadlines and quick actions.', shows: ['priorities', 'schedule', 'assignments', 'quickActions'] },
  planning: { label: 'Planning', description: 'Looking ahead: the week, workload, courses and routines.', shows: ['overview', 'week', 'forecast', 'courses', 'routines', 'assignments', 'learning'] },
};

export function defaultDashboard(): DashboardPrefs {
  return {
    order: [...ALL_WIDGETS],
    hidden: [],
    view: 'complete',
    filters: { schoolId: null, termId: null, courseId: null },
    assignmentWindow: 'week',
    priorityOverride: null,
    scheduleDay: 'today',
  };
}

const detectTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

export function defaultPreferences(): UserPreferences {
  return {
    id: 'user',
    updatedAt: nowISO(),
    displayName: '',
    interfaceMode: 'standard',
    textSize: 'default',
    bodyFont: 'inter',
    reduceMotion: 'system',
    highContrast: false,
    comfortableSpacing: false,
    weekStartsOn: 1,
    timeFormat: '12h',
    timezone: detectTimezone(),
    focusMode: false,
    reminders: {
      enabled: true,
      maxPerDay: 3,
      quietHoursStart: '21:00',
      quietHoursEnd: '08:00',
      defaultOffsets: [2880, 1440],
      groupIntoDigest: true,
      types: defaultReminderTypes(),
      eventOffsets: [15],
    },
    collapsed: {},
    demoDataLoaded: false,
    lastResetAt: null,
    lastBackupAt: null,
    routinesSeeded: false,
    dashboard: defaultDashboard(),
    planning: defaultPlanning(),
    focusSession: null,
    courseFocusId: null,
    hideCompleted: false,
    assignmentsUI: defaultAssignmentsUI(),
    calendarUI: defaultCalendarUI(),
    learning: defaultLearning(),
  };
}

/** Bottom-up learning is the default; a course can use a different mode. */
export function defaultLearning(): LearningPrefs {
  return { mode: 'bottom_up', courseModes: {}, hideNonessential: false, maxRecommendations: 3, courseId: null, unitId: null, lastConceptId: null, openSections: {}, customTemplates: [] };
}

export function defaultPlanning(): PlanningPrefs {
  return {
    dayStart: '08:00',
    dayEnd: '21:00',
    minBlockMinutes: 25,
    maxBlockMinutes: 50,
    breakMinutes: 10,
    maxDailyStudyMinutes: 240,
    overloadHours: 10,
    examPrepMinutes: 240,
    examPrepDays: 7,
    planningDay: 0,
    plannerFocus: false,
  };
}

export function defaultReminderTypes(): Record<ReminderKind, boolean> {
  return { classes: true, deadlines: true, exams: true, clinicals: true, study: true, registration: true, weeklyPlanning: true, events: true };
}

export function defaultCalendarUI(): CalendarUIPrefs {
  return { view: 'week', anchor: null, hidden: [], colors: {}, courseId: null, termId: null, q: '', showDone: false };
}

/** Fills in any fields added in newer versions so older saved preferences keep working. */
export function normalizePreferences(stored: Partial<UserPreferences> | undefined): UserPreferences {
  const d = defaultPreferences();
  if (!stored) return d;
  return {
    ...d,
    ...stored,
    id: 'user',
    reminders: { ...d.reminders, ...(stored.reminders ?? {}), types: { ...d.reminders.types, ...(stored.reminders?.types ?? {}) } },
    collapsed: { ...(stored.collapsed ?? {}) },
    planning: { ...d.planning, ...(stored.planning ?? {}) },
    dashboard: normalizeDashboard(stored.dashboard),
    focusSession: stored.focusSession ?? null,
    calendarUI: { ...defaultCalendarUI(), ...(stored.calendarUI ?? {}) },
    learning: { ...defaultLearning(), ...(stored.learning ?? {}) },
    assignmentsUI: { ...defaultAssignmentsUI(), ...(stored.assignmentsUI ?? {}), filters: { ...defaultAssignmentsUI().filters, ...(stored.assignmentsUI?.filters ?? {}) } },
  };
}

export function defaultAssignmentsUI(): AssignmentsUIPrefs {
  return { view: 'all', sort: 'due', filters: { q: '', courseId: null, termId: null, kind: null, priority: null, status: null }, calendarMonth: null };
}

function normalizeDashboard(stored: Partial<DashboardPrefs> | undefined): DashboardPrefs {
  const d = defaultDashboard();
  if (!stored) return d;
  // Keep the saved order, drop unknown widgets, and append any added in newer versions.
  const order = (stored.order ?? []).filter((w) => ALL_WIDGETS.includes(w));
  for (const w of ALL_WIDGETS) if (!order.includes(w)) order.push(w);
  return {
    ...d,
    ...stored,
    order,
    hidden: (stored.hidden ?? []).filter((w) => ALL_WIDGETS.includes(w)),
    filters: { ...d.filters, ...(stored.filters ?? {}) },
  };
}

export async function getPreferences(): Promise<UserPreferences> {
  return normalizePreferences(await db.preferences.get('user'));
}

export async function updatePreferences(patch: Partial<Omit<UserPreferences, 'id'>>): Promise<UserPreferences> {
  return db.transaction('rw', db.preferences, async () => {
    const current = await getPreferences();
    const next = normalizePreferences({
      ...current,
      ...patch,
      reminders: { ...current.reminders, ...(patch.reminders ?? {}) },
      collapsed: { ...current.collapsed, ...(patch.collapsed ?? {}) },
      learning: { ...current.learning, ...(patch.learning ?? {}) },
      updatedAt: nowISO(),
    });
    await db.preferences.put(next);
    return next;
  });
}
