import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Course } from '../../db/schema';
import type { Standing, Timing } from '../../lib/courses';
import { Badge, ProgressBar } from '../ui';
import { COURSE_STATUS, CourseIcon, courseName, labelOf } from './labels';

/** One labelled measure: what it is, the number, a bar, and a plain caption. */
export function Meter({ label, value, display, caption, tone = 'rose' }: { label: string; value: number | null; display: ReactNode; caption?: ReactNode; tone?: 'rose' | 'sage' }) {
  return (
    <div className="meter">
      <div className="meter-head">
        <span className="meter-label">{label}</span>
        <span className="meter-value">{display}</span>
      </div>
      {value != null ? <ProgressBar label={label} value={value} tone={tone} /> : <div className="progress progress-empty" aria-hidden />}
      {caption && <span className="small muted">{caption}</span>}
    </div>
  );
}

export function StatusBadge({ status }: { status: Course['status'] }) {
  const tone = status === 'active' ? 'sage' : status === 'planned' ? 'gold' : status === 'withdrawn' || status === 'incomplete' ? 'rose' : 'neutral';
  return <Badge tone={tone}>{labelOf(COURSE_STATUS, status)}</Badge>;
}

export function gradeText(s: Standing, display?: 'percent' | 'letter' | 'both') {
  if (s.basis === 'pass_fail') {
    if (s.passing === true) return 'Passing';
    if (s.passing === false) return 'Not passing yet';
    return s.passFail && s.passFail.passed + s.passFail.failed > 0 ? `${s.passFail.passed} passed` : 'No results yet';
  }
  if (s.percent == null) return 'No grades yet';
  if (display === 'letter' && s.letter) return s.letter;
  if (display === 'percent' || !s.letter) return `${s.percent}%`;
  return `${s.percent}% · ${s.letter}`;
}

export function timingText(t: Timing | null) {
  if (!t) return 'No dates set';
  if (t.phase === 'upcoming') return `Starts in ${t.startsInDays} day${t.startsInDays === 1 ? '' : 's'}`;
  if (t.phase === 'ended') return 'Ended';
  if (t.phase === 'open_ended') return `Day ${t.elapsedDays + 1} · no fixed end`;
  return `${t.remainingDays} day${t.remainingDays === 1 ? '' : 's'} left`;
}

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  const safe = /^(https?:|mailto:|tel:)/i.test(href) ? href : `https://${href}`;
  return (
    <a href={safe} target="_blank" rel="noreferrer noopener" className="ext-link">
      {children} <ExternalLink size={14} aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function CourseTitleLink({ course }: { course: Course }) {
  return (
    <Link to={`/courses/${course.id}`} className="course-title-link">
      <CourseIcon course={course} size={16} />
      <span>{courseName(course)}</span>
    </Link>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p className="muted">{children}</p>
      {action}
    </div>
  );
}
