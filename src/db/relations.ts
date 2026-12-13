import type { EntityTable } from './schema';

/**
 * Relationship rules — the single source of truth for how records connect.
 *
 * onDelete:
 *  - 'cascade'  → the child only makes sense with its parent (a course's
 *                 assignments). Deleting the parent deletes the child;
 *                 archiving the parent archives the child with it.
 *  - 'nullify'  → the child has value on its own (a grade, a document, a study
 *                 log). Deleting the parent only clears the link.
 *
 * `when` marks polymorphic links (e.g. reminders.targetId may point at an
 * assignment or an exam, depending on targetTable).
 */
export interface Relation {
  child: EntityTable;
  field: string;
  parent: EntityTable;
  onDelete: 'cascade' | 'nullify';
  when?: { field: string; equals: string };
}

const poly = (child: EntityTable, parent: EntityTable): Relation => ({
  child,
  field: 'targetId',
  parent,
  onDelete: 'cascade',
  when: { field: 'targetTable', equals: parent },
});

export const RELATIONS: Relation[] = [
  { child: 'programs', field: 'schoolId', parent: 'schools', onDelete: 'cascade' },
  { child: 'terms', field: 'schoolId', parent: 'schools', onDelete: 'cascade' },
  { child: 'terms', field: 'programId', parent: 'programs', onDelete: 'nullify' },
  { child: 'instructors', field: 'schoolId', parent: 'schools', onDelete: 'nullify' },

  { child: 'courses', field: 'schoolId', parent: 'schools', onDelete: 'cascade' },
  { child: 'courses', field: 'termId', parent: 'terms', onDelete: 'cascade' },
  { child: 'courses', field: 'programId', parent: 'programs', onDelete: 'nullify' },
  { child: 'courses', field: 'instructorId', parent: 'instructors', onDelete: 'nullify' },

  { child: 'courses', field: 'repeatOfCourseId', parent: 'courses', onDelete: 'nullify' },
  { child: 'gradingCategories', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'gradingPolicies', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'units', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'learningItems', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'learningItems', field: 'unitId', parent: 'units', onDelete: 'nullify' },
  { child: 'learningItems', field: 'documentId', parent: 'documents', onDelete: 'nullify' },
  { child: 'assignments', field: 'unitId', parent: 'units', onDelete: 'nullify' },
  { child: 'exams', field: 'unitId', parent: 'units', onDelete: 'nullify' },
  { child: 'documents', field: 'unitId', parent: 'units', onDelete: 'nullify' },
  { child: 'courses', field: 'currentUnitId', parent: 'units', onDelete: 'nullify' },
  { child: 'syllabusImports', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'syllabusImports', field: 'documentId', parent: 'documents', onDelete: 'nullify' },
  { child: 'achievements', field: 'schoolId', parent: 'schools', onDelete: 'nullify' },
  { child: 'achievements', field: 'termId', parent: 'terms', onDelete: 'nullify' },
  { child: 'achievements', field: 'courseId', parent: 'courses', onDelete: 'nullify' },
  { child: 'assignments', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'assignments', field: 'categoryId', parent: 'gradingCategories', onDelete: 'nullify' },
  { child: 'assignmentSubtasks', field: 'assignmentId', parent: 'assignments', onDelete: 'cascade' },
  // Phase 4: a repeating rule belongs to its course; deleting a rule keeps the assignments it made.
  { child: 'recurrenceRules', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'recurrenceRules', field: 'categoryId', parent: 'gradingCategories', onDelete: 'nullify' },
  { child: 'assignments', field: 'recurrenceId', parent: 'recurrenceRules', onDelete: 'nullify' },
  { child: 'exams', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'exams', field: 'categoryId', parent: 'gradingCategories', onDelete: 'nullify' },

  { child: 'grades', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'grades', field: 'categoryId', parent: 'gradingCategories', onDelete: 'nullify' },
  { child: 'grades', field: 'assignmentId', parent: 'assignments', onDelete: 'nullify' },
  { child: 'grades', field: 'examId', parent: 'exams', onDelete: 'nullify' },

  { child: 'classSchedules', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  poly('scheduleExceptions', 'classSchedules'),
  poly('scheduleExceptions', 'personalSchedules'),

  { child: 'calendarEvents', field: 'schoolId', parent: 'schools', onDelete: 'nullify' },
  { child: 'calendarEvents', field: 'termId', parent: 'terms', onDelete: 'nullify' },
  { child: 'calendarEvents', field: 'courseId', parent: 'courses', onDelete: 'nullify' },

  { child: 'studySessions', field: 'courseId', parent: 'courses', onDelete: 'nullify' },
  { child: 'studySessions', field: 'assignmentId', parent: 'assignments', onDelete: 'nullify' },
  { child: 'studySessions', field: 'examId', parent: 'exams', onDelete: 'nullify' },

  { child: 'documents', field: 'schoolId', parent: 'schools', onDelete: 'nullify' },
  { child: 'documents', field: 'termId', parent: 'terms', onDelete: 'nullify' },
  { child: 'documents', field: 'courseId', parent: 'courses', onDelete: 'nullify' },
  { child: 'documents', field: 'assignmentId', parent: 'assignments', onDelete: 'nullify' },

  { child: 'academicGoals', field: 'schoolId', parent: 'schools', onDelete: 'nullify' },
  { child: 'academicGoals', field: 'programId', parent: 'programs', onDelete: 'nullify' },
  { child: 'academicGoals', field: 'termId', parent: 'terms', onDelete: 'nullify' },
  { child: 'academicGoals', field: 'courseId', parent: 'courses', onDelete: 'nullify' },

  poly('reminders', 'assignments'),
  poly('reminders', 'exams'),
  poly('reminders', 'studySessions'),
  poly('reminders', 'calendarEvents'),
  poly('reminders', 'academicGoals'),
  poly('reminders', 'assignmentSubtasks'),

  { child: 'routineRuns', field: 'routineId', parent: 'routineTemplates', onDelete: 'cascade' },
  { child: 'integrationConnections', field: 'schoolId', parent: 'schools', onDelete: 'nullify' },

  // Phase 5
  { child: 'calendarEvents', field: 'calendarId', parent: 'calendars', onDelete: 'nullify' },
  { child: 'documents', field: 'eventId', parent: 'calendarEvents', onDelete: 'nullify' },
  { child: 'clinicalRotations', field: 'courseId', parent: 'courses', onDelete: 'nullify' },
  { child: 'clinicalRotations', field: 'termId', parent: 'terms', onDelete: 'nullify' },
  { child: 'clinicalLogs', field: 'rotationId', parent: 'clinicalRotations', onDelete: 'cascade' },
  poly('scheduleExceptions', 'clinicalRotations'),

  // Phase 6: concepts belong to their course; your questions and study logs outlive them.
  { child: 'concepts', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'concepts', field: 'unitId', parent: 'units', onDelete: 'nullify' },
  { child: 'conceptMaterials', field: 'conceptId', parent: 'concepts', onDelete: 'cascade' },
  { child: 'conceptMaterials', field: 'documentId', parent: 'documents', onDelete: 'cascade' },
  { child: 'practiceQuestions', field: 'conceptId', parent: 'concepts', onDelete: 'cascade' },
  { child: 'practiceQuestions', field: 'courseId', parent: 'courses', onDelete: 'cascade' },
  { child: 'learningQuestions', field: 'courseId', parent: 'courses', onDelete: 'nullify' },
  { child: 'learningQuestions', field: 'conceptId', parent: 'concepts', onDelete: 'nullify' },
  { child: 'studySessions', field: 'conceptId', parent: 'concepts', onDelete: 'nullify' },
];

export function relationsForParent(parent: EntityTable): Relation[] {
  return RELATIONS.filter((r) => r.parent === parent);
}

/**
 * Records that deserve an extra-clear confirmation before deletion: they hold
 * academic history that is hard to rebuild.
 */
export const IMPORTANT_TABLES: EntityTable[] = [
  'schools',
  'programs',
  'terms',
  'courses',
  'assignments',
  'exams',
  'grades',
  'documents',
  'academicGoals',
  'units',
  'gradingPolicies',
  'achievements',
  'clinicalRotations',
  'clinicalLogs',
  'concepts',
  'practiceQuestions',
  'learningQuestions',
];
