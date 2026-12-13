import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import type { AcademicDocument, Assignment, Concept, ConceptMaterial, Course, CourseUnit, Exam, LearningQuestion, PracticeQuestion, StudySession } from '../db/schema';

/** Everything the Study Center reads, live and active-only. */
export interface StudyData {
  courses: Course[];
  units: CourseUnit[];
  concepts: Concept[];
  practice: PracticeQuestion[];
  questions: LearningQuestion[];
  materials: ConceptMaterial[];
  documents: AcademicDocument[];
  exams: Exam[];
  assignments: Assignment[];
  sessions: StudySession[];
}

const active = <T extends { archived: 0 | 1 }>(t: string) => db.table(t).filter((r: T) => r.archived === 0).toArray() as Promise<T[]>;

export function useLearningData(): StudyData | undefined {
  return useLiveQuery(async () => {
    const [courses, units, concepts, practice, questions, materials, documents, exams, assignments, sessions] = await Promise.all([
      active<Course>('courses'),
      active<CourseUnit>('units'),
      active<Concept>('concepts'),
      active<PracticeQuestion>('practiceQuestions'),
      active<LearningQuestion>('learningQuestions'),
      active<ConceptMaterial>('conceptMaterials'),
      active<AcademicDocument>('documents'),
      active<Exam>('exams'),
      active<Assignment>('assignments'),
      active<StudySession>('studySessions'),
    ]);
    courses.sort((a, b) => a.code.localeCompare(b.code));
    units.sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.title.localeCompare(b.title));
    concepts.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
    return { courses, units, concepts, practice, questions, materials, documents, exams, assignments, sessions };
  }, []);
}
