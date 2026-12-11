import {
  Atom,
  BookOpen,
  Brain,
  Calculator,
  FlaskConical,
  Globe,
  GraduationCap,
  HeartPulse,
  Landmark,
  Languages,
  Laptop,
  Microscope,
  Music,
  Palette,
  PenLine,
  Pill,
  Scale,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react';
import type { Course } from '../../db/schema';

type Opt<T extends string = string> = { value: T; label: string };

export const SCHOOL_KINDS: Opt[] = [
  { value: 'university', label: 'University' },
  { value: 'community_college', label: 'Community college' },
  { value: 'online', label: 'Online school' },
  { value: 'military', label: 'Military education' },
  { value: 'certificate', label: 'Certificate / training provider' },
  { value: 'other', label: 'Other' },
];

export const ENROLLMENT: Opt[] = [
  { value: 'enrolled', label: 'Enrolled full time' },
  { value: 'part_time', label: 'Enrolled part time' },
  { value: 'on_leave', label: 'On leave' },
  { value: 'prospective', label: 'Applying / not started' },
  { value: 'not_enrolled', label: 'Not enrolled this term' },
  { value: 'graduated', label: 'Graduated / finished' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

export const LMS: Opt[] = [
  { value: 'canvas', label: 'Canvas' },
  { value: 'brightspace', label: 'Brightspace (D2L)' },
  { value: 'blackboard', label: 'Blackboard' },
];

export const DEGREE_TYPES: Opt[] = [
  { value: 'bachelor', label: 'Undergraduate — bachelor’s' },
  { value: 'associate', label: 'Undergraduate — associate' },
  { value: 'master', label: 'Graduate — master’s' },
  { value: 'doctorate', label: 'Graduate — doctorate' },
  { value: 'certificate', label: 'Certificate' },
  { value: 'prerequisites', label: 'Prerequisite courses' },
  { value: 'professional_certification', label: 'Professional certification' },
  { value: 'continuing_education', label: 'Continuing education' },
  { value: 'other', label: 'Other' },
];

export const PROGRAM_STATUS: Opt[] = [
  { value: 'active', label: 'Active' },
  { value: 'planned', label: 'Planned' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
];

export const TERM_TYPES: Opt[] = [
  { value: 'semester', label: 'Semester' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'trimester', label: 'Trimester' },
  { value: 'accelerated', label: 'Accelerated session (e.g. 8 weeks)' },
  { value: 'summer', label: 'Summer session' },
  { value: 'competency_period', label: 'Competency-based term' },
  { value: 'rolling', label: 'Rolling enrollment (no fixed end)' },
  { value: 'self_paced', label: 'Self-paced (no fixed end)' },
  { value: 'other', label: 'Other' },
];

export const TERM_STATUS: Opt[] = [
  { value: 'planned', label: 'Planned' },
  { value: 'current', label: 'Current' },
  { value: 'completed', label: 'Completed' },
];

export const DELIVERY: Opt[] = [
  { value: 'in_person', label: 'In person' },
  { value: 'online', label: 'Online' },
  { value: 'online_asynchronous', label: 'Online — asynchronous' },
  { value: 'online_synchronous', label: 'Online — live (synchronous)' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'lab', label: 'Laboratory' },
  { value: 'clinical', label: 'Clinical' },
  { value: 'self_paced', label: 'Self-paced' },
  { value: 'competency_based', label: 'Competency-based' },
];

export const COURSE_STATUS: Opt[] = [
  { value: 'active', label: 'In progress' },
  { value: 'planned', label: 'Planned' },
  { value: 'completed', label: 'Completed' },
  { value: 'incomplete', label: 'Incomplete' },
  { value: 'withdrawn', label: 'Withdrawn' },
  { value: 'transferred', label: 'Transferred in' },
];

export const UNIT_LABELS: Opt[] = [
  { value: 'week', label: 'Weeks' },
  { value: 'unit', label: 'Units' },
  { value: 'module', label: 'Modules' },
  { value: 'chapter', label: 'Chapters' },
  { value: 'section', label: 'Sections' },
];

export const CONTACT_PREFS: Opt[] = [
  { value: 'email', label: 'Email' },
  { value: 'lms_message', label: 'Message in the learning platform' },
  { value: 'office_hours', label: 'Office hours' },
  { value: 'phone', label: 'Phone' },
  { value: 'other', label: 'Other' },
];

export const DOC_KINDS: Opt[] = [
  { value: 'syllabus', label: 'Syllabus' },
  { value: 'rubric', label: 'Grading rubric' },
  { value: 'lecture_slides', label: 'Lecture slides' },
  { value: 'seminar_transcript', label: 'Seminar transcript' },
  { value: 'textbook', label: 'Textbook' },
  { value: 'study_guide', label: 'Study guide' },
  { value: 'assignment_instructions', label: 'Assignment instructions' },
  { value: 'announcement', label: 'Instructor announcement' },
  { value: 'completed_work', label: 'Completed assignment' },
  { value: 'notes', label: 'Notes' },
  { value: 'academic_calendar', label: 'Academic calendar' },
  { value: 'transcript', label: 'Transcript' },
  { value: 'other', label: 'Other' },
];

export const ITEM_KINDS: Opt[] = [
  { value: 'reading', label: 'Reading' },
  { value: 'seminar', label: 'Seminar' },
  { value: 'lecture', label: 'Lecture' },
  { value: 'material', label: 'Learning material' },
];

export const labelOf = (opts: Opt[], v: string | null | undefined) => opts.find((o) => o.value === v)?.label ?? '';

/** Calm, recognisable course icons. Each has a name so the choice is not icon-only. */
export const COURSE_ICONS: Record<string, { icon: LucideIcon; name: string }> = {
  book: { icon: BookOpen, name: 'Book' },
  microscope: { icon: Microscope, name: 'Microscope' },
  flask: { icon: FlaskConical, name: 'Flask' },
  atom: { icon: Atom, name: 'Atom' },
  heart: { icon: HeartPulse, name: 'Heartbeat' },
  stethoscope: { icon: Stethoscope, name: 'Stethoscope' },
  pill: { icon: Pill, name: 'Medicine' },
  brain: { icon: Brain, name: 'Brain' },
  calculator: { icon: Calculator, name: 'Calculator' },
  laptop: { icon: Laptop, name: 'Laptop' },
  pen: { icon: PenLine, name: 'Pen' },
  languages: { icon: Languages, name: 'Languages' },
  globe: { icon: Globe, name: 'Globe' },
  landmark: { icon: Landmark, name: 'History' },
  scale: { icon: Scale, name: 'Law' },
  palette: { icon: Palette, name: 'Art' },
  music: { icon: Music, name: 'Music' },
  cap: { icon: GraduationCap, name: 'Cap' },
};

export function CourseIcon({ course, size = 18 }: { course: Pick<Course, 'icon' | 'color'>; size?: number }) {
  const I = COURSE_ICONS[course.icon ?? 'book']?.icon ?? BookOpen;
  return (
    <span className="course-icon" style={{ background: course.color ?? 'var(--blush)' }} aria-hidden>
      <I size={size} />
    </span>
  );
}

export const courseName = (c: Pick<Course, 'code' | 'title'>) => (c.code && c.title && c.code !== c.title ? `${c.code} · ${c.title}` : c.code || c.title);

export const fmtDate = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
