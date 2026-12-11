import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import type {
  AcademicDocument,
  AcademicGoal,
  Achievement,
  Assignment,
  AssignmentSubtask,
  ClassSchedule,
  Course,
  CourseUnit,
  Exam,
  Grade,
  GradingCategory,
  GradingPolicy,
  Instructor,
  LearningItem,
  Program,
  School,
  StudySession,
  SyllabusImport,
  Term,
} from '../db/schema';

/**
 * Everything the course & semester pages read, live. Archived records are
 * included (with `archived: 1`) because history and restore need them; pages
 * filter to active records for everyday views.
 */
export interface AcademicData {
  schools: School[];
  programs: Program[];
  terms: Term[];
  instructors: Instructor[];
  courses: Course[];
  units: CourseUnit[];
  items: LearningItem[];
  policies: GradingPolicy[];
  categories: GradingCategory[];
  assignments: Assignment[];
  steps: AssignmentSubtask[];
  exams: Exam[];
  grades: Grade[];
  documents: AcademicDocument[];
  sessions: StudySession[];
  goals: AcademicGoal[];
  achievements: Achievement[];
  imports: SyllabusImport[];
  classSchedules: ClassSchedule[];
}

const all = <T,>(t: string) => db.table(t).toArray() as Promise<T[]>;

export function useAcademicData(): AcademicData | undefined {
  return useLiveQuery(async () => {
    const [schools, programs, terms, instructors, courses, units, items, policies, categories, assignments, steps, exams, grades, documents, sessions, goals, achievements, imports, classSchedules] =
      await Promise.all([
        all<School>('schools'),
        all<Program>('programs'),
        all<Term>('terms'),
        all<Instructor>('instructors'),
        all<Course>('courses'),
        all<CourseUnit>('units'),
        all<LearningItem>('learningItems'),
        all<GradingPolicy>('gradingPolicies'),
        all<GradingCategory>('gradingCategories'),
        all<Assignment>('assignments'),
        all<AssignmentSubtask>('assignmentSubtasks'),
        all<Exam>('exams'),
        all<Grade>('grades'),
        all<AcademicDocument>('documents'),
        all<StudySession>('studySessions'),
        all<AcademicGoal>('academicGoals'),
        all<Achievement>('achievements'),
        all<SyllabusImport>('syllabusImports'),
        all<ClassSchedule>('classSchedules'),
      ]);
    return { schools, programs, terms, instructors, courses, units, items, policies, categories, assignments, steps, exams, grades, documents, sessions, goals, achievements, imports, classSchedules };
  }, []);
}

export const activeOnly = <T extends { archived: 0 | 1 }>(rows: T[]) => rows.filter((r) => r.archived === 0);
