import {
  BookOpen,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  GraduationCap,
  LayoutDashboard,
  Library,
  ListChecks,
  NotebookPen,
  Settings,
  Target,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { EntityTable } from '../db/schema';

/**
 * The app's modules, in a fixed order. Navigation never reorders or hides
 * items based on mode, so the layout stays predictable.
 */
export interface ModuleDef {
  id: string;
  path: string;
  label: string;
  icon: LucideIcon;
  /** One calm sentence about what the space is for. */
  purpose: string;
  /** The single main thing you will do here once the module is built. */
  primaryAction: string;
  plannedFeatures: string[];
  /** Tables this module reads/writes — shows live connected-record counts. */
  tables: EntityTable[];
  /** Records shown as a short read-only preview. */
  preview?: { table: EntityTable; label: string };
  phase: number;
}

export const MODULES: ModuleDef[] = [
  {
    id: 'dashboard',
    path: '/',
    label: 'Academic Dashboard',
    icon: LayoutDashboard,
    purpose: 'Your home base: today, your next step, and what is coming up soon.',
    primaryAction: 'See your next step',
    plannedFeatures: ['Next-step card', 'Upcoming deadlines (limited to a few)', 'Weekly progress', 'Academic reset mode'],
    tables: ['assignments', 'exams', 'studySessions'],
    phase: 1,
  },
  {
    id: 'calendar',
    path: '/calendar',
    label: 'Academic Calendar',
    icon: CalendarDays,
    purpose: 'One calendar for classes, deadlines, exams, work, drill, clinicals, study and rest.',
    primaryAction: 'Add an event',
    plannedFeatures: [
      'Day, week, month, semester, year, agenda and timeline views',
      'Colour-coded calendars you can show or hide',
      'Drag to create, move and resize',
      'Repeating events with this / future / all editing',
      'Import and export .ics; print a week or month',
    ],
    tables: ['calendarEvents', 'calendars', 'classSchedules', 'personalSchedules', 'scheduleExceptions'],
    preview: { table: 'calendarEvents', label: 'Events' },
    phase: 5,
  },
  {
    id: 'courses',
    path: '/courses',
    label: 'Course Manager',
    icon: BookOpen,
    purpose: 'Every course across your schools and terms, with units, instructors, grading and history.',
    primaryAction: 'Set up a course',
    plannedFeatures: [
      'Courses grouped by school and term',
      'In-person, online, asynchronous, clinical and competency-based formats',
      'Instructor contacts and office hours',
      'Syllabus attachment',
      'Archive past courses without losing history',
    ],
    tables: ['courses', 'instructors', 'classSchedules', 'gradingCategories'],
    preview: { table: 'courses', label: 'Courses' },
    phase: 3,
  },
  {
    id: 'assignments',
    path: '/assignments',
    label: 'Assignment Tracker',
    icon: ListChecks,
    purpose: 'Deadlines sorted for you, with big assignments broken into small steps.',
    primaryAction: 'Add an assignment',
    plannedFeatures: [
      'List, calendar and board views that keep your filters',
      'Step-by-step breakdowns with progress',
      'Priorities with plain-language reasons',
      'Repeating weekly assignments',
      'Quick add with an Assignment Inbox',
    ],
    tables: ['assignments', 'assignmentSubtasks', 'recurrenceRules', 'taskTemplates'],
    preview: { table: 'assignments', label: 'Assignments' },
    phase: 4,
  },
  {
    id: 'schedule',
    path: '/schedule',
    label: 'Weekly Schedule',
    icon: CalendarRange,
    purpose: 'Your repeating week: classes, shifts, drill, clinicals, exercise and rest.',
    primaryAction: 'Add a commitment',
    plannedFeatures: [
      'Daily planner with focus mode',
      'Weekly planning center with a guided review',
      'Recurring classes, shifts and commitments with one-day changes',
      'Clinical rotations with logged hours',
      'Conflict detection — reported, never auto-changed',
    ],
    tables: ['personalSchedules', 'classSchedules', 'scheduleExceptions', 'clinicalRotations', 'clinicalLogs', 'weeklyPlans'],
    preview: { table: 'personalSchedules', label: 'Commitments' },
    phase: 5,
  },
  {
    id: 'grades',
    path: '/grades',
    label: 'Grade Tracker',
    icon: GraduationCap,
    purpose: 'Current standing in each course, using each syllabus’s own weighting.',
    primaryAction: 'Record a grade',
    plannedFeatures: ['Weighted and points-based courses', 'Pass/fail and competency outcomes', '“What-if” planning grades', 'GPA by term and program'],
    tables: ['grades', 'gradingCategories'],
    preview: { table: 'grades', label: 'Grades' },
    phase: 3,
  },
  {
    id: 'study',
    path: '/study',
    label: 'Study Center',
    icon: NotebookPen,
    purpose: 'Build understanding from foundations up: terms, concepts, mechanisms, connections and clinical application.',
    primaryAction: 'Add a concept',
    plannedFeatures: [
      'Course → unit → level navigation, from terminology to application',
      'Interactive concept map with prerequisites and a recommended sequence',
      'Concept workspaces with nursing templates (disease, pharmacology, skills)',
      'Mastery levels you set, separate from assignment completion',
      'Practice questions with knowledge-gap tracking and targeted review',
      'Question & curiosity inbox, learning modes and exam prep',
    ],
    tables: ['concepts', 'practiceQuestions', 'learningQuestions', 'conceptMaterials', 'studySessions'],
    preview: { table: 'concepts', label: 'Concepts' },
    phase: 6,
  },
  {
    id: 'exams',
    path: '/exams',
    label: 'Exam Planner',
    icon: ClipboardCheck,
    purpose: 'Each exam with what it covers, logistics, and a study plan counting down to it.',
    primaryAction: 'Add an exam',
    plannedFeatures: ['Coverage and allowed materials', 'Proctoring and location details', 'Countdown study plan', 'Linked study sessions'],
    tables: ['exams', 'studySessions'],
    preview: { table: 'exams', label: 'Exams' },
    phase: 3,
  },
  {
    id: 'resources',
    path: '/resources',
    label: 'Academic Resources',
    icon: Library,
    purpose: 'Syllabi, rubrics, notes and links, filed by course.',
    primaryAction: 'Add a document',
    plannedFeatures: ['File uploads stored on this device', 'Links to portals and LMS pages', 'Tags, search and filters', 'Syllabus date extraction (you review before saving)'],
    tables: ['documents'],
    preview: { table: 'documents', label: 'Documents' },
    phase: 3,
  },
  {
    id: 'goals',
    path: '/goals',
    label: 'Academic Goals',
    icon: Target,
    purpose: 'Term, course, program and habit goals with visible progress.',
    primaryAction: 'Set a goal',
    plannedFeatures: ['Goals linked to courses, terms or programs', 'Progress you can see', 'Gentle check-ins', 'Release a goal without penalty'],
    tables: ['academicGoals'],
    preview: { table: 'academicGoals', label: 'Goals' },
    phase: 4,
  },
  {
    id: 'automation',
    path: '/automation',
    label: 'Automation Center',
    icon: Workflow,
    purpose: 'Routines and reminders that run quietly so you do not have to remember.',
    primaryAction: 'Create a routine',
    plannedFeatures: [
      'Routine templates (start of day, weekly review, term setup)',
      'Reminders capped per day, with quiet hours',
      'Academic reset routine for restarting after falling behind',
      'Learning management system connections (Brightspace, Canvas, Blackboard) — not connected yet',
    ],
    tables: ['routineTemplates', 'reminders', 'integrationConnections'],
    preview: { table: 'routineTemplates', label: 'Routines' },
    phase: 4,
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'Settings',
    icon: Settings,
    purpose: 'Display, accessibility, reminders, schools and terms, and your data.',
    primaryAction: 'Adjust settings',
    plannedFeatures: [],
    tables: ['schools', 'programs', 'terms'],
    phase: 1,
  },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id)!;
