import Dexie, { type Table } from 'dexie';
import type { DocumentBlob, Draft, TableRecordMap, UserPreferences } from './schema';

/**
 * IndexedDB database (via Dexie). Data stays on this device; nothing is sent
 * to a server.
 *
 * Index strings: first entry is the primary key; the rest are indexes.
 * Every entity table indexes `archived` and `isDemo` so active views and
 * demo-data removal are cheap. Add new versions below — never edit a
 * published version — so existing data upgrades in place.
 */
const COMMON = 'id, archived, isDemo, updatedAt';

export const SCHEMA_V1: Record<string, string> = {
  schools: `${COMMON}, name`,
  programs: `${COMMON}, schoolId, status`,
  terms: `${COMMON}, schoolId, programId, startDate, endDate, status`,
  instructors: `${COMMON}, schoolId, name`,
  courses: `${COMMON}, schoolId, termId, programId, instructorId, status, code`,
  gradingCategories: `${COMMON}, courseId`,
  assignments: `${COMMON}, courseId, categoryId, dueAt, status`,
  assignmentSubtasks: `${COMMON}, assignmentId, done, plannedFor`,
  exams: `${COMMON}, courseId, categoryId, startsAt, status`,
  grades: `${COMMON}, courseId, categoryId, assignmentId, examId`,
  classSchedules: `${COMMON}, courseId`,
  personalSchedules: `${COMMON}, category`,
  scheduleExceptions: `${COMMON}, [targetTable+targetId], targetId, date`,
  calendarEvents: `${COMMON}, startsAt, category, schoolId, termId, courseId`,
  studySessions: `${COMMON}, courseId, assignmentId, examId, plannedStart, status`,
  documents: `${COMMON}, kind, schoolId, termId, courseId, assignmentId`,
  documentBlobs: 'id',
  academicGoals: `${COMMON}, scope, status, schoolId, programId, termId, courseId`,
  reminders: `${COMMON}, remindAt, status, [targetTable+targetId], targetId`,
  routineTemplates: `${COMMON}, kind`,
  integrationConnections: `${COMMON}, provider, schoolId`,
  preferences: 'id',
  drafts: 'id, updatedAt',
};

type EntityTables = { [K in keyof TableRecordMap]: Table<TableRecordMap[K], string> };

export class AcademicDB extends Dexie {
  declare documentBlobs: Table<DocumentBlob, string>;
  declare preferences: Table<UserPreferences, string>;
  declare drafts: Table<Draft, string>;

  constructor(name = 'academic-command-center') {
    super(name);
    this.version(1).stores(SCHEMA_V1);
    // v2 (Phase 2): routine check-ins. Existing data carries over untouched.
    this.version(2).stores({ routineRuns: `${COMMON}, routineId, periodKey, [routineId+periodKey]` });
    // v3 (Phase 3): course units, readings/sessions, grading policies, syllabus imports, achievements.
    this.version(3).stores({
      gradingPolicies: `${COMMON}, courseId`,
      units: `${COMMON}, courseId, startDate`,
      learningItems: `${COMMON}, courseId, unitId, kind, startsAt, documentId`,
      syllabusImports: `${COMMON}, courseId, fingerprint, documentId`,
      achievements: `${COMMON}, schoolId, termId, courseId`,
      assignments: `${COMMON}, courseId, categoryId, dueAt, status, unitId`,
      exams: `${COMMON}, courseId, categoryId, startsAt, status, unitId`,
      documents: `${COMMON}, kind, schoolId, termId, courseId, assignmentId, unitId`,
      courses: `${COMMON}, schoolId, termId, programId, instructorId, status, code, repeatOfCourseId, currentUnitId`,
    });
    // v4 (Phase 4): assignment workflow — repeating assignments, step templates, inbox.
    this.version(4).stores({
      recurrenceRules: `${COMMON}, courseId, categoryId`,
      taskTemplates: `${COMMON}, kind`,
      assignments: `${COMMON}, courseId, categoryId, dueAt, status, unitId, inbox, recurrenceId, [recurrenceId+occurrenceKey]`,
    });
    // v5 (Phase 5): calendars, clinical rotations and hours, weekly plans, .ics de-duplication,
    // event attachments and worked-out reminders. Only new tables and indexes — nothing is rewritten.
    this.version(5).stores({
      calendars: `${COMMON}, name`,
      clinicalRotations: `${COMMON}, courseId, termId`,
      clinicalLogs: `${COMMON}, rotationId, date`,
      weeklyPlans: `${COMMON}, weekKey`,
      calendarEvents: `${COMMON}, startsAt, category, schoolId, termId, courseId, calendarId, icsKey`,
      documents: `${COMMON}, kind, schoolId, termId, courseId, assignmentId, unitId, eventId`,
      reminders: `${COMMON}, remindAt, status, [targetTable+targetId], targetId, key`,
    });
    // v6 (Phase 6): bottom-up learning. Existing records are untouched.
    this.version(6).stores({
      concepts: `${COMMON}, courseId, unitId, level, mastery`,
      conceptMaterials: `${COMMON}, conceptId, documentId`,
      practiceQuestions: `${COMMON}, conceptId, courseId`,
      learningQuestions: `${COMMON}, courseId, conceptId, status`,
      studySessions: `${COMMON}, courseId, assignmentId, examId, plannedStart, status, conceptId`,
    });
  }
}

export interface AcademicDB extends EntityTables {}

export const db = new AcademicDB();

export const DB_SCHEMA_VERSION = 6;
