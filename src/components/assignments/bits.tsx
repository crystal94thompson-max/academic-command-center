import { AlertTriangle, CalendarClock, Inbox, Repeat } from 'lucide-react';
import { useId } from 'react';
import type { Assignment, AssignmentStatus, Course, PriorityLevel } from '../../db/schema';
import { deadlineInfo, isInbox, PRIORITY_LEVELS, STAGES, STATUS_LABELS, type DeadlineInfo } from '../../lib/assignments';
import { courseName } from '../courses/labels';

export function DeadlineBadge({ info }: { info: DeadlineInfo }) {
  return (
    <span className={`due-badge due-${info.tone}`}>
      {info.tone === 'danger' && <AlertTriangle size={14} aria-hidden />}
      {(info.tone === 'urgent' || info.tone === 'warm') && <CalendarClock size={14} aria-hidden />}
      {info.label}
    </span>
  );
}

export function PriorityBadge({ level, overridden }: { level: PriorityLevel; overridden?: boolean }) {
  const label = PRIORITY_LEVELS.find((p) => p.value === level)?.label ?? level;
  return (
    <span className={`prio-badge prio-${level}`}>
      {label} priority{overridden ? ' (yours)' : ''}
    </span>
  );
}

export function CourseChip({ course }: { course?: Course | null }) {
  if (!course) return <span className="course-chip course-chip-none">No course yet</span>;
  return (
    <span className="course-chip">
      <span className="course-dot" style={{ background: course.color }} aria-hidden />
      {course.code || course.title}
    </span>
  );
}

export function AssignmentFlags({ a }: { a: Assignment }) {
  return (
    <>
      {isInbox(a) && (
        <span className="badge badge-gold">
          <Inbox size={13} aria-hidden /> Inbox
        </span>
      )}
      {a.recurrenceId && (
        <span className="badge badge-neutral">
          <Repeat size={13} aria-hidden /> Repeats
        </span>
      )}
    </>
  );
}

/** The accessible way to move a card between stages (dragging is optional). */
export function StageSelect({ a, onChange, compact }: { a: Assignment; onChange: (s: AssignmentStatus) => void; compact?: boolean }) {
  const id = useId();
  const options = [...STAGES.map((s) => s.id), ...(['excused', 'skipped'] as AssignmentStatus[])];
  return (
    <span className={compact ? 'stage-select compact' : 'stage-select'}>
      <label htmlFor={id} className={compact ? 'visually-hidden' : 'small muted'}>
        Stage for {a.title}
      </label>
      <select id={id} className="select select-sm" value={a.status} onChange={(e) => onChange(e.target.value as AssignmentStatus)}>
        {options.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </select>
    </span>
  );
}

export const deadlineOf = (a: Assignment, now: Date, weekStartsOn: 0 | 1) => deadlineInfo(a, now, weekStartsOn);

/** Course options grouped by semester, so the school / semester / course chain is clear. */
export function courseOptions(courses: Course[], terms: { id: string; name: string; schoolId?: string | null }[], schools: { id: string; name: string; shortName?: string }[]) {
  const groups = new Map<string, { group: string; options: { value: string; label: string }[] }>();
  for (const c of [...courses].sort((a, b) => (a.code || a.title).localeCompare(b.code || b.title))) {
    const t = c.termId ? terms.find((x) => x.id === c.termId) : undefined;
    const s = schools.find((x) => x.id === c.schoolId);
    const g = [s?.shortName || s?.name, t?.name ?? 'No semester'].filter(Boolean).join(' · ');
    if (!groups.has(g)) groups.set(g, { group: g, options: [] });
    groups.get(g)!.options.push({ value: c.id, label: courseName(c) });
  }
  return [...groups.values()];
}
