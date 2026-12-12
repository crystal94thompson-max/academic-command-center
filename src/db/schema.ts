/**
 * Academic Command Center — data model.
 *
 * Every record has a stable UUID `id`, audit timestamps, an archive flag, and a
 * demo flag so demonstration data can be removed without touching real records.
 * Foreign keys are plain `xxxId` string fields; their rules (cascade, nullify)
 * live in `relations.ts` so every module follows the same behaviour.
 *
 * Booleans that need to be queried are stored as 0 | 1 because IndexedDB
 * cannot index boolean values.
 */

export type ID = string;
/** ISO-8601 date-time string, e.g. 2026-09-01T14:00:00.000Z */
export type ISODateTime = string;
/** Calendar date, e.g. 2026-09-01 */
export type ISODate = string;
/** Local wall-clock time, 24h, e.g. 14:30 */
export type LocalTime = string;
/** 0 = Sunday … 6 = Saturday */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type Flag = 0 | 1;

export interface BaseRecord {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** 1 when archived. Archived records are hidden from active views but kept. */
  archived: Flag;
  archivedAt?: ISODateTime | null;
  /** Groups records archived together so they can be restored together. */
  archiveBatchId?: ID | null;
  /** 1 when the record is part of removable demonstration data. */
  isDemo: Flag;
  /** Where the record came from — manual entry, an import, or an LMS. */
  source?: RecordSource;
}

export interface RecordSource {
  kind: 'manual' | 'csv' | 'excel' | 'ics' | 'syllabus' | 'lms' | 'backup' | 'demo';
  provider?: string; // e.g. 'canvas', 'brightspace', 'blackboard'
  externalId?: string;
  importedAt?: ISODateTime;
}

/* ───────────────────────── Academic structure ───────────────────────── */

export interface School extends BaseRecord {
  name: string;
  shortName?: string;
  kind?: 'university' | 'community_college' | 'online' | 'military' | 'certificate' | 'other';
  website?: string;
  portalUrl?: string;
  lmsProvider?: LmsProviderId | null;
  /** Name of a learning platform that is not in the connection list (e.g. Moodle). */
  lmsName?: string;
  timezone?: string;
  color?: string;
  studentId?: string;
  advisorName?: string;
  advisorEmail?: string;
  advisorPhone?: string;
  /** Other ways to reach the advisor: booking link, office, hours. */
  advisorContact?: string;
  enrollmentStatus?: EnrollmentStatus;
  notes?: string;
}

export type EnrollmentStatus = 'enrolled' | 'part_time' | 'on_leave' | 'prospective' | 'graduated' | 'withdrawn' | 'not_enrolled';

export type DegreeType =
  | 'certificate'
  | 'associate'
  | 'bachelor'
  | 'master'
  | 'doctorate'
  | 'prerequisites'
  | 'professional_certification'
  | 'continuing_education'
  | 'other';
export type ProgramStatus = 'active' | 'paused' | 'completed' | 'planned';
export interface Program extends BaseRecord {
  schoolId: ID;
  name: string; // e.g. "BSN — Nursing"
  degreeType?: DegreeType;
  /** Traditional credit-hour programs vs. competency-based programs (e.g. WGU style). */
  structure: 'credit_hour' | 'competency_based';
  catalogYear?: string;
  creditsRequired?: number | null;
  status: ProgramStatus;
  notes?: string;
}

export type TermType =
  | 'semester'
  | 'quarter'
  | 'trimester'
  | 'accelerated'
  | 'summer'
  | 'competency_period'
  | 'rolling'
  | 'self_paced'
  | 'other';
export type TermStatus = 'planned' | 'current' | 'completed';
export interface TermBreak {
  id: ID;
  name: string; // e.g. "Spring break"
  startDate: ISODate;
  endDate: ISODate;
}
export interface Term extends BaseRecord {
  schoolId: ID;
  programId?: ID | null;
  name: string; // e.g. "Fall 2026"
  termType: TermType;
  academicYear?: string; // e.g. "2026–2027"
  startDate: ISODate;
  /** Empty for rolling enrollment or self-paced terms with no fixed end. */
  endDate?: ISODate | null;
  registrationOpens?: ISODate | null;
  registrationCloses?: ISODate | null;
  withdrawalDeadline?: ISODate | null;
  tuitionDeadline?: ISODate | null;
  breaks?: TermBreak[];
  status: TermStatus;
  notes?: string;
}

export interface Instructor extends BaseRecord {
  schoolId?: ID | null;
  name: string;
  title?: string;
  email?: string;
  phone?: string;
  officeLocation?: string;
  officeHours?: string;
  preferredContact?: 'email' | 'lms_message' | 'phone' | 'office_hours' | 'other';
  /** Booking pages, LMS profile, video room… */
  links?: { label: string; url: string }[];
  notes?: string;
}

export type DeliveryMode =
  | 'in_person'
  | 'online'
  | 'online_synchronous'
  | 'online_asynchronous'
  | 'hybrid'
  | 'clinical'
  | 'lab'
  | 'self_paced'
  | 'competency_based';
export type CourseStatus = 'planned' | 'active' | 'completed' | 'withdrawn' | 'incomplete' | 'transferred';
export type UnitLabel = 'week' | 'unit' | 'module' | 'chapter' | 'section';

export interface Textbook {
  id: ID;
  title: string;
  author?: string;
  isbn?: string;
  /** false for recommended / optional texts. */
  required: boolean;
  notes?: string;
}

export interface Course extends BaseRecord {
  schoolId: ID;
  termId?: ID | null; // competency-based courses may have no term
  programId?: ID | null;
  instructorId?: ID | null;
  code: string; // e.g. "NUR 210"
  title: string;
  section?: string;
  credits?: number | null;
  deliveryMode: DeliveryMode;
  /** Accelerated/late-start courses can run on their own dates inside a term. */
  startDate?: ISODate | null;
  endDate?: ISODate | null;
  status: CourseStatus;
  color?: string;
  lmsCourseId?: string;
  lmsUrl?: string;
  finalGrade?: string | null;
  /** Final percentage, if the school reports one. */
  finalPercent?: number | null;
  /** Your answer when finishing the course — never assumed. */
  creditEarned?: Flag | null;
  completedAt?: ISODate | null;
  /** Free text such as "Unit 3" or "Module 4: Cells". When empty, the week number is worked out from the dates. */
  currentUnit?: string;
  /** Manually chosen current unit, for courses that do not follow dates. Null = work it out from the dates. */
  currentUnitId?: ID | null;
  /** What this course calls its sections. */
  unitLabel?: UnitLabel;
  description?: string;
  /** Learning objectives / outcomes, one per line. */
  objectives?: string;
  /** A key from the course icon set. */
  icon?: string;
  /** e.g. "A", "B+" or "90". Read through this course's own grading scale. */
  targetGrade?: string;
  textbooks?: Textbook[];
  /** An earlier attempt at the same course. */
  repeatOfCourseId?: ID | null;
  notes?: string;
}

/* ───────────────────────── Coursework ───────────────────────── */

export interface GradingCategory extends BaseRecord {
  courseId: ID;
  name: string; // e.g. "Exams"
  /** Percentage weight 0–100. Null for points-based courses. */
  weight?: number | null;
  dropLowest?: number;
  sortOrder: number;
}

export type AssignmentKind =
  | 'assignment'
  | 'discussion'
  | 'discussion_reply'
  | 'quiz'
  | 'project'
  | 'paper'
  | 'lab'
  | 'clinical'
  | 'reading'
  | 'other'
  // Phase 4
  | 'essay'
  | 'exam'
  | 'seminar'
  | 'homework'
  | 'skills_assessment';
/**
 * Workflow stages. planning / review / ready were added in Phase 4; the
 * finished ones (submitted, graded, excused, skipped) never count as open work.
 */
export type AssignmentStatus = 'not_started' | 'planning' | 'in_progress' | 'review' | 'ready' | 'submitted' | 'graded' | 'excused' | 'skipped';
export type Priority = 'low' | 'normal' | 'high';
/** Smart-priority levels (Phase 4). */
export type PriorityLevel = 'critical' | 'high' | 'medium' | 'low';

export interface Assignment extends BaseRecord {
  /** Null while a quick-captured assignment waits in the inbox without a course. */
  courseId: ID | null;
  categoryId?: ID | null;
  title: string;
  description?: string;
  kind?: AssignmentKind;
  availableAt?: ISODateTime | null;
  dueAt?: ISODateTime | null;
  status: AssignmentStatus;
  priority: Priority;
  estimatedMinutes?: number | null;
  pointsPossible?: number | null;
  submissionUrl?: string;
  submittedAt?: ISODateTime | null;
  /** Manual progress 0–100, used only when the assignment has no steps. */
  progressPercent?: number | null;
  /** Free-text unit name (Phase 2). Prefer unitId. */
  unit?: string;
  unitId?: ID | null;
  notes?: string;
  /* ── Phase 4 ── */
  /** Your own earlier target, before the official due date. */
  targetAt?: ISODateTime | null;
  /** Time spent outside the study timer, in minutes (timer sessions are added on top). */
  actualMinutes?: number | null;
  /** Your choice; null means the suggested priority is used. */
  priorityOverride?: PriorityLevel | null;
  /** Share of the course grade as stated by your instructor, when the categories cannot tell. */
  weightPercent?: number | null;
  rubric?: string;
  /** Confirmation number or note from the submission page. */
  submissionConfirmation?: string;
  /** Assignments that must be finished first. */
  dependsOn?: ID[];
  /** 1 = captured quickly and still waiting to be organised. */
  inbox?: Flag;
  recurrenceId?: ID | null;
  /** Occurrence number within its recurrence rule (1, 2, 3…). */
  occurrenceKey?: string | null;
}

export type RepeatFrequency = 'weekly' | 'biweekly';
/** A repeating responsibility, e.g. a weekly discussion post. */
export interface RecurrenceRule extends BaseRecord {
  courseId: ID;
  title: string;
  kind: AssignmentKind;
  frequency: RepeatFrequency;
  /** 0 = Sunday … 6 = Saturday. */
  dueWeekday: number;
  /** HH:MM */
  dueTime: string;
  startDate: ISODate;
  /** Usually the semester's last day. */
  endDate: ISODate;
  categoryId?: ID | null;
  estimatedMinutes?: number | null;
  pointsPossible?: number | null;
  /** Steps added to every occurrence (from a task template). */
  steps?: string[];
  /** Occurrences you deleted on purpose; they are never generated again. */
  skippedKeys?: string[];
  paused?: Flag;
}

/** Your own reusable list of steps for a kind of assignment. */
export interface TaskTemplate extends BaseRecord {
  name: string;
  kind?: AssignmentKind | null;
  steps: { title: string; minutes?: number | null }[];
}

export interface AssignmentSubtask extends BaseRecord {
  assignmentId: ID;
  title: string;
  sortOrder: number;
  done: Flag;
  doneAt?: ISODateTime | null;
  estimatedMinutes?: number | null;
  /** Optional day the student plans to do this step. */
  plannedFor?: ISODate | null;
  /** Optional deadline for this step (Phase 4). */
  dueOn?: ISODate | null;
}

export type ExamStatus = 'upcoming' | 'completed' | 'rescheduled' | 'cancelled';
export interface Exam extends BaseRecord {
  courseId: ID;
  categoryId?: ID | null;
  title: string;
  examType: 'quiz' | 'midterm' | 'final' | 'practical' | 'certification' | 'objective_assessment' | 'other';
  startsAt?: ISODateTime | null;
  durationMinutes?: number | null;
  location?: string;
  format?: 'in_person' | 'online' | 'proctored_online' | 'take_home';
  coverage?: string;
  allowedMaterials?: string;
  pointsPossible?: number | null;
  unitId?: ID | null;
  status: ExamStatus;
  notes?: string;
}

export interface Grade extends BaseRecord {
  courseId: ID;
  categoryId?: ID | null;
  assignmentId?: ID | null;
  examId?: ID | null;
  label: string;
  pointsEarned?: number | null;
  pointsPossible?: number | null;
  /** For pass/fail or competency assessments. */
  outcome?: 'pass' | 'fail' | 'competent' | 'not_yet_competent' | null;
  gradedAt?: ISODate | null;
  feedback?: string;
  /** 1 for "what-if" grades used for planning, not real results. */
  isProjection: Flag;
  /** 1 for extra credit: the points earned count, the points possible do not. */
  extraCredit?: Flag;
}

/** One grading policy per course — schools and instructors differ, so nothing is assumed. */
export interface GradeScaleRow {
  letter: string;
  /** Lowest percentage for this letter. */
  min: number;
  /** Grade points for GPA, only if your school publishes them. */
  points?: number | null;
}
export interface GradingPolicy extends BaseRecord {
  courseId: ID;
  /** weighted = categories carry % weights; points = total points; pass_fail = outcomes only. */
  method: 'weighted' | 'points' | 'pass_fail';
  /** How results are reported to you. */
  display: 'percent' | 'letter' | 'both';
  /** Empty until you enter your course's scale. */
  scale: GradeScaleRow[];
  /** For pass/fail courses scored in percent: the lowest passing percentage, if stated. */
  passThreshold?: number | null;
  extraCreditNotes?: string;
  latePolicy?: string;
  attendancePolicy?: string;
  notes?: string;
}

/* ───────────────────────── Units ───────────────────────── */

export type UnitStatus = 'not_started' | 'in_progress' | 'completed';
export interface CourseUnit extends BaseRecord {
  courseId: ID;
  /** Week / unit / module number. Optional for custom sections. */
  number?: number | null;
  title: string;
  startDate?: ISODate | null;
  endDate?: ISODate | null;
  /** One per line. */
  objectives?: string;
  notes?: string;
  /** Set by you. When unset, status comes from the unit's requirements. */
  manualStatus?: UnitStatus | null;
  sortOrder: number;
}

export type LearningItemKind = 'reading' | 'seminar' | 'lecture' | 'material';
/** Readings, seminars, lectures and learning materials inside a course (and optionally a unit). */
export interface LearningItem extends BaseRecord {
  courseId: ID;
  unitId?: ID | null;
  kind: LearningItemKind;
  title: string;
  /** Required readings count toward unit progress; optional ones do not. */
  required: Flag;
  /** For seminars and lectures: when it happens. */
  startsAt?: ISODateTime | null;
  durationMinutes?: number | null;
  url?: string;
  documentId?: ID | null;
  /** Pages, chapter, or where to find it. */
  details?: string;
  done: Flag;
  doneAt?: ISODateTime | null;
  notes?: string;
}

/** A record of each syllabus import, so re-importing never duplicates work. */
export interface SyllabusImport extends BaseRecord {
  courseId: ID;
  documentId?: ID | null;
  fileName?: string;
  /** Hash of the extracted text. */
  fingerprint: string;
  created: Partial<Record<EntityTable, number>>;
  skippedDuplicates: number;
}

export interface Achievement extends BaseRecord {
  title: string; // e.g. "Dean's List"
  date?: ISODate | null;
  schoolId?: ID | null;
  termId?: ID | null;
  courseId?: ID | null;
  notes?: string;
}

/* ───────────────────────── Time & scheduling ───────────────────────── */

export type RecurrenceFrequency = 'once' | 'weekly' | 'biweekly' | 'monthly';

/** Shared recurrence shape for class meetings and personal commitments. */
export interface Recurrence {
  frequency: RecurrenceFrequency;
  daysOfWeek: Weekday[];
  startTime: LocalTime;
  endTime: LocalTime;
  startDate: ISODate;
  endDate?: ISODate | null;
}

export interface ClassSchedule extends BaseRecord {
  courseId: ID;
  meetingType: 'lecture' | 'lab' | 'clinical' | 'seminar' | 'online_live' | 'office_hours' | 'other';
  recurrence: Recurrence;
  location?: string;
  meetingUrl?: string;
  notes?: string;
}

export type CommitmentCategory =
  | 'work'
  | 'military'
  | 'clinical'
  | 'exercise'
  | 'rest'
  | 'personal'
  | 'family'
  | 'commute'
  | 'appointment'
  | 'other';

export interface PersonalSchedule extends BaseRecord {
  title: string;
  category: CommitmentCategory;
  recurrence: Recurrence;
  /** Fixed commitments are never suggested to move; flexible ones may be. */
  flexibility: 'fixed' | 'flexible';
  location?: string;
  notes?: string;
}

/**
 * A one-off change to a recurring schedule (cancelled class, extra drill
 * weekend, swapped shift) without editing the recurring pattern itself.
 */
export interface ScheduleException extends BaseRecord {
  targetTable: 'classSchedules' | 'personalSchedules';
  targetId: ID;
  date: ISODate;
  change: 'cancelled' | 'moved' | 'added';
  newStart?: ISODateTime | null;
  newEnd?: ISODateTime | null;
  note?: string;
}

export type EventCategory =
  | 'class'
  | 'exam'
  | 'deadline'
  | 'study'
  | CommitmentCategory
  | 'school_date'; // e.g. add/drop, holidays from an academic calendar

/** Stand-alone calendar items (imports, one-off events, school calendar dates). */
export interface CalendarEvent extends BaseRecord {
  title: string;
  category: EventCategory;
  startsAt: ISODateTime;
  endsAt?: ISODateTime | null;
  allDay: Flag;
  schoolId?: ID | null;
  termId?: ID | null;
  courseId?: ID | null;
  location?: string;
  notes?: string;
}

export type StudySessionStatus = 'planned' | 'in_progress' | 'completed' | 'skipped';
export interface StudySession extends BaseRecord {
  courseId?: ID | null;
  assignmentId?: ID | null;
  examId?: ID | null;
  title: string;
  plannedStart?: ISODateTime | null;
  plannedEnd?: ISODateTime | null;
  actualMinutes?: number | null;
  method?: 'pomodoro' | 'body_double' | 'deep_work' | 'review' | 'practice_questions' | 'other';
  status: StudySessionStatus;
  notes?: string;
}

/* ───────────────────────── Resources, goals & support ───────────────────────── */

export type DocumentKind =
  | 'syllabus'
  | 'rubric'
  | 'lecture_slides'
  | 'seminar_transcript'
  | 'textbook'
  | 'study_guide'
  | 'assignment_instructions'
  | 'announcement'
  | 'completed_work'
  | 'notes'
  | 'academic_calendar'
  | 'transcript'
  | 'other';
export interface AcademicDocument extends BaseRecord {
  title: string;
  kind: DocumentKind;
  schoolId?: ID | null;
  termId?: ID | null;
  courseId?: ID | null;
  unitId?: ID | null;
  assignmentId?: ID | null;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  /** A link instead of (or as well as) an uploaded file. */
  url?: string;
  tags?: string[];
  /** Typed content, e.g. class notes written in the app. */
  body?: string;
  notes?: string;
}

/** File bytes are kept apart from metadata so lists stay fast. */
export interface DocumentBlob {
  id: ID; // same id as the AcademicDocument
  data: Blob;
}

export type GoalStatus = 'active' | 'achieved' | 'paused' | 'released';
export interface AcademicGoal extends BaseRecord {
  title: string;
  scope: 'program' | 'term' | 'course' | 'habit' | 'personal';
  schoolId?: ID | null;
  programId?: ID | null;
  termId?: ID | null;
  courseId?: ID | null;
  targetDate?: ISODate | null;
  measure?: string; // e.g. "GPA", "study hours per week"
  targetValue?: number | null;
  currentValue?: number | null;
  status: GoalStatus;
  why?: string;
}

export type ReminderTargetTable = 'assignments' | 'exams' | 'studySessions' | 'calendarEvents' | 'academicGoals' | 'assignmentSubtasks';
export interface Reminder extends BaseRecord {
  targetTable?: ReminderTargetTable | null;
  targetId?: ID | null;
  title: string;
  remindAt: ISODateTime;
  status: 'scheduled' | 'shown' | 'dismissed' | 'snoozed';
  snoozedUntil?: ISODateTime | null;
}

export interface RoutineStep {
  id: ID;
  title: string;
  minutes?: number | null;
}
export interface RoutineTemplate extends BaseRecord {
  name: string;
  kind: 'start_of_day' | 'study_block' | 'weekly_review' | 'term_setup' | 'academic_reset' | 'shutdown' | 'custom';
  steps: RoutineStep[];
  active: Flag;
  /** How often a fresh checklist starts. */
  cadence?: 'daily' | 'weekly';
  /** 1 while paused. Progress in the current period is kept. */
  paused?: Flag;
  pausedAt?: ISODateTime | null;
}

/** One pass through a routine for a day ("2026-12-08") or week ("week-of-2026-12-07"). */
export interface RoutineRun extends BaseRecord {
  routineId: ID;
  periodKey: string;
  completedStepIds: ID[];
  status: 'open' | 'completed';
  completedAt?: ISODateTime | null;
  /** Moved to a later day; hidden until then. */
  rescheduledTo?: ISODate | null;
}

/** Incomplete form work, saved automatically so nothing is lost. */
export interface Draft {
  id: string; // a stable form key, e.g. "settings.school.new"
  data: unknown;
  updatedAt: ISODateTime;
}

/* ───────────────────────── Integrations ───────────────────────── */

export type LmsProviderId = 'canvas' | 'brightspace' | 'blackboard';
export interface IntegrationConnection extends BaseRecord {
  provider: LmsProviderId;
  schoolId?: ID | null;
  baseUrl?: string;
  status: 'not_connected' | 'connected' | 'error';
  lastSyncedAt?: ISODateTime | null;
  /** Never store access tokens here in plain text. */
  notes?: string;
}

/* ───────────────────────── Preferences ───────────────────────── */

export type InterfaceMode = 'simple' | 'standard' | 'detailed';

export interface UserPreferences {
  id: 'user';
  updatedAt: ISODateTime;
  displayName: string;
  interfaceMode: InterfaceMode;
  textSize: 'default' | 'large' | 'larger';
  bodyFont: 'inter' | 'atkinson';
  reduceMotion: 'system' | 'always';
  highContrast: boolean;
  comfortableSpacing: boolean;
  weekStartsOn: 0 | 1;
  timeFormat: '12h' | '24h';
  timezone: string;
  focusMode: boolean;
  reminders: {
    enabled: boolean;
    /** Hard cap so reminders never pile up. */
    maxPerDay: number;
    quietHoursStart: LocalTime;
    quietHoursEnd: LocalTime;
    /** Minutes before a deadline, e.g. [2880, 1440]. */
    defaultOffsets: number[];
    groupIntoDigest: boolean;
  };
  /** Collapsed state of collapsible sections, keyed by section id. */
  collapsed: Record<string, boolean>;
  demoDataLoaded: boolean;
  lastResetAt?: ISODateTime | null;
  lastBackupAt?: ISODateTime | null;
  /** Starter daily/weekly routines are created once; deleting them is respected. */
  routinesSeeded: boolean;
  dashboard: DashboardPrefs;
  planning: PlanningPrefs;
  /** A study timer in progress — kept so focus mode can be left and resumed. */
  focusSession: FocusSession | null;
  /** One-course-at-a-time focus: when set, courses and the dashboard show only this course. */
  courseFocusId: ID | null;
  /** Hide finished coursework in lists (history keeps everything). */
  hideCompleted: boolean;
  /** Assignment Management Center: last view, filters and sort (kept when you switch views). */
  assignmentsUI: AssignmentsUIPrefs;
}

export type AssignmentView = 'all' | 'today' | 'week' | 'upcoming' | 'overdue' | 'completed' | 'inbox' | 'course' | 'term' | 'calendar' | 'board';
export type AssignmentSort = 'due' | 'priority' | 'course' | 'title' | 'added';
export interface AssignmentFilters {
  q: string;
  courseId: ID | null;
  termId: ID | null;
  kind: AssignmentKind | null;
  priority: PriorityLevel | null;
  status: AssignmentStatus | null;
}
export interface AssignmentsUIPrefs {
  view: AssignmentView;
  sort: AssignmentSort;
  filters: AssignmentFilters;
  /** Month shown in the calendar view, "2027-02". Null = this month. */
  calendarMonth: string | null;
}

export type WidgetId =
  | 'overview'
  | 'priorities'
  | 'schedule'
  | 'assignments'
  | 'courses'
  | 'quickActions'
  | 'week'
  | 'forecast'
  | 'routines';

export type DashboardView = 'complete' | 'today' | 'planning' | 'custom';
export type AssignmentWindow = 'today' | 'week' | 'twoWeeks' | 'overdue';

export interface DashboardPrefs {
  order: WidgetId[];
  hidden: WidgetId[];
  view: DashboardView;
  filters: { schoolId: ID | null; termId: ID | null; courseId: ID | null };
  assignmentWindow: AssignmentWindow;
  /** Your own priority order for one day. Suggested order returns the next day. */
  priorityOverride: { date: ISODate; order: ID[] } | null;
  scheduleDay: 'today' | 'tomorrow';
}

export interface PlanningPrefs {
  /** The part of the day you are usually able to do schoolwork. */
  dayStart: LocalTime;
  dayEnd: LocalTime;
  /** Breaks shorter than this are not counted as study time. */
  minBlockMinutes: number;
}

export interface FocusSession {
  /** 'assignment:<id>', 'exam:<id>' or 'session:<id>' */
  targetKey: string;
  title: string;
  studySessionId: ID;
  /** Seconds banked from earlier stretches. */
  accumulatedSec: number;
  /** Set while the timer is running. */
  runningSince: ISODateTime | null;
}

/* ───────────────────────── Table registry ───────────────────────── */

export interface TableRecordMap {
  schools: School;
  programs: Program;
  terms: Term;
  instructors: Instructor;
  courses: Course;
  gradingCategories: GradingCategory;
  gradingPolicies: GradingPolicy;
  units: CourseUnit;
  learningItems: LearningItem;
  syllabusImports: SyllabusImport;
  achievements: Achievement;
  assignments: Assignment;
  assignmentSubtasks: AssignmentSubtask;
  recurrenceRules: RecurrenceRule;
  taskTemplates: TaskTemplate;
  exams: Exam;
  grades: Grade;
  classSchedules: ClassSchedule;
  personalSchedules: PersonalSchedule;
  scheduleExceptions: ScheduleException;
  calendarEvents: CalendarEvent;
  studySessions: StudySession;
  documents: AcademicDocument;
  academicGoals: AcademicGoal;
  reminders: Reminder;
  routineTemplates: RoutineTemplate;
  routineRuns: RoutineRun;
  integrationConnections: IntegrationConnection;
}

export type EntityTable = keyof TableRecordMap;

export const ENTITY_TABLES: EntityTable[] = [
  'schools',
  'programs',
  'terms',
  'instructors',
  'courses',
  'gradingCategories',
  'gradingPolicies',
  'units',
  'learningItems',
  'syllabusImports',
  'achievements',
  'assignments',
  'assignmentSubtasks',
  'recurrenceRules',
  'taskTemplates',
  'exams',
  'grades',
  'classSchedules',
  'personalSchedules',
  'scheduleExceptions',
  'calendarEvents',
  'studySessions',
  'documents',
  'academicGoals',
  'reminders',
  'routineTemplates',
  'routineRuns',
  'integrationConnections',
];

/** Human labels used in confirmations and summaries. */
export const TABLE_LABELS: Record<EntityTable, { one: string; many: string }> = {
  schools: { one: 'school', many: 'schools' },
  programs: { one: 'degree program', many: 'degree programs' },
  terms: { one: 'academic term', many: 'academic terms' },
  instructors: { one: 'instructor', many: 'instructors' },
  courses: { one: 'course', many: 'courses' },
  gradingCategories: { one: 'grading category', many: 'grading categories' },
  gradingPolicies: { one: 'grading policy', many: 'grading policies' },
  units: { one: 'course unit', many: 'course units' },
  learningItems: { one: 'reading or class session', many: 'readings and class sessions' },
  syllabusImports: { one: 'syllabus import record', many: 'syllabus import records' },
  achievements: { one: 'achievement', many: 'achievements' },
  assignments: { one: 'assignment', many: 'assignments' },
  assignmentSubtasks: { one: 'assignment step', many: 'assignment steps' },
  recurrenceRules: { one: 'repeating assignment', many: 'repeating assignments' },
  taskTemplates: { one: 'step template', many: 'step templates' },
  exams: { one: 'exam', many: 'exams' },
  grades: { one: 'grade', many: 'grades' },
  classSchedules: { one: 'class meeting pattern', many: 'class meeting patterns' },
  personalSchedules: { one: 'personal commitment', many: 'personal commitments' },
  scheduleExceptions: { one: 'schedule change', many: 'schedule changes' },
  calendarEvents: { one: 'calendar event', many: 'calendar events' },
  studySessions: { one: 'study session', many: 'study sessions' },
  documents: { one: 'document', many: 'documents' },
  academicGoals: { one: 'goal', many: 'goals' },
  reminders: { one: 'reminder', many: 'reminders' },
  routineTemplates: { one: 'routine', many: 'routines' },
  routineRuns: { one: 'routine check-in', many: 'routine check-ins' },
  integrationConnections: { one: 'integration', many: 'integrations' },
};
