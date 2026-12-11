import { createContext, useContext } from 'react';
import type { DashboardModel } from '../../hooks/useDashboardData';

export type ModalSpec =
  | { kind: 'course' }
  | { kind: 'assignment'; courseId?: string; unitId?: string | null; assignmentKind?: string }
  | { kind: 'event'; date?: string }
  | { kind: 'grade'; assignmentId?: string; examId?: string; courseId?: string }
  | { kind: 'study' }
  | { kind: 'notes'; courseId?: string }
  | { kind: 'progress'; assignmentId?: string }
  | { kind: 'scheduleStudy'; start?: string; assignmentId?: string; examId?: string }
  | { kind: 'upload' }
  | { kind: 'editAssignment'; id: string }
  | { kind: 'courseLook'; id: string }
  | { kind: 'routine'; id?: string }
  | { kind: 'customize' };

export interface DashboardCtx {
  model: DashboardModel;
  open: (m: ModalSpec) => void;
  close: () => void;
}

export const DashboardContext = createContext<DashboardCtx | null>(null);

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside the dashboard');
  return ctx;
}

/** Brand-friendly course colours. Each has a name so the choice is not colour-only. */
export const COURSE_COLORS = [
  { value: '#EFC7D3', name: 'Blush' },
  { value: '#D8A7B4', name: 'Dusty rose' },
  { value: '#B78FA3', name: 'Mauve' },
  { value: '#C9A96E', name: 'Muted gold' },
  { value: '#B8C7B1', name: 'Sage' },
  { value: '#C8B8AE', name: 'Taupe' },
  { value: '#A9BCCB', name: 'Mist blue' },
  { value: '#E6C2A3', name: 'Apricot' },
  { value: '#C7B6DA', name: 'Lilac' },
  { value: '#8E5A6B', name: 'Berry' },
];

export const ASSIGNMENT_KINDS = [
  { value: 'assignment', label: 'Assignment' },
  { value: 'discussion', label: 'Discussion post' },
  { value: 'discussion_reply', label: 'Discussion response' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'project', label: 'Project' },
  { value: 'paper', label: 'Paper' },
  { value: 'lab', label: 'Lab' },
  { value: 'clinical', label: 'Clinical' },
  { value: 'reading', label: 'Reading' },
  { value: 'other', label: 'Other' },
];

export const STATUS_LABEL: Record<string, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  submitted: 'Submitted',
  graded: 'Graded',
  excused: 'Excused',
  skipped: 'Set aside',
};

/** Local date + time inputs → ISO string. */
export function toISO(date: string, time: string) {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '23:59').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

export function splitISO(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

export const numOrNull = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v));
