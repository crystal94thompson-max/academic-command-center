import { createContext, useContext, useState, type ReactNode } from 'react';
import type { DocumentKind, ID, LearningItemKind } from '../../db/schema';
import { useAcademicData, type AcademicData } from '../../hooks/useAcademicData';
import { useDashboardModel } from '../../hooks/useDashboardData';
import { usePreferences } from '../../state/PreferencesContext';
import { DashboardContext, type ModalSpec } from '../dashboard/context';
import { ActionModal } from '../dashboard/forms';
import { CourseModal } from './forms';

export type CourseModalSpec =
  | { kind: 'school'; id?: ID }
  | { kind: 'program'; id?: ID; schoolId?: ID }
  | { kind: 'term'; id?: ID; schoolId?: ID }
  | { kind: 'instructor'; id?: ID }
  | { kind: 'courseDetails'; id: ID }
  | { kind: 'unit'; courseId: ID; id?: ID }
  | { kind: 'item'; courseId: ID; itemKind: LearningItemKind; unitId?: ID | null; id?: ID }
  | { kind: 'finish'; courseId: ID }
  | { kind: 'repeat'; courseId: ID }
  | { kind: 'grading'; courseId: ID }
  | { kind: 'textbooks'; courseId: ID }
  | { kind: 'achievement'; id?: ID }
  | { kind: 'document'; id?: ID; courseId?: ID | null; unitId?: ID | null; docKind?: DocumentKind; write?: boolean }
  | { kind: 'preview'; id: ID }
  | { kind: 'syllabus'; courseId: ID }
  | { kind: 'exam'; courseId: ID; id?: ID; unitId?: ID | null };

export interface CourseUI {
  data: AcademicData;
  now: Date;
  open: (m: CourseModalSpec) => void;
  /** The dashboard's quick actions (add assignment, record grade, …). */
  quick: (m: ModalSpec) => void;
}

export const CourseUIContext = createContext<CourseUI | null>(null);
export function useCourseUI() {
  const c = useContext(CourseUIContext);
  if (!c) throw new Error('useCourseUI must be used inside AcademicUIProvider');
  return c;
}

/**
 * Gives course pages their data and dialogs, and shares the dashboard's quick
 * actions so adding an assignment works the same everywhere.
 */
export function AcademicUIProvider({ children }: { children: ReactNode }) {
  const { prefs } = usePreferences();
  const data = useAcademicData();
  // Course pages show every course, whatever the dashboard filters are.
  const model = useDashboardModel({ ...prefs, courseFocusId: null, dashboard: { ...prefs.dashboard, filters: { schoolId: null, termId: null, courseId: null } } });
  const [modal, setModal] = useState<CourseModalSpec | null>(null);
  const [quick, setQuick] = useState<ModalSpec | null>(null);
  if (!data || !model) return <div aria-busy="true" style={{ minHeight: '60vh' }} />;
  return (
    <DashboardContext.Provider value={{ model, open: setQuick, close: () => setQuick(null) }}>
      <CourseUIContext.Provider value={{ data, now: model.now, open: setModal, quick: setQuick }}>
        {children}
        {modal && <CourseModal spec={modal} onClose={() => setModal(null)} />}
        {quick && <ActionModal spec={quick} onClose={() => setQuick(null)} />}
      </CourseUIContext.Provider>
    </DashboardContext.Provider>
  );
}
