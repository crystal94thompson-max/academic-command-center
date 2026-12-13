import { CalendarPlus, ExternalLink, MoveRight, Pencil, RotateCcw, Timer, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelPatternDay, movePatternDay, restorePatternDay } from '../../db/calendarActions';
import type { ScheduleException } from '../../db/schema';
import { formatMinutes } from '../../lib/academics';
import { atTime, courseLabel, hhmm, meetingTypeLabel, type Occ } from '../../lib/calendar';
import { clinicalHours } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { Button, Notice, TextInput } from '../ui';
import { CLASS_FORMATS } from './PatternForms';
import { fmtDay, OCC_KIND_LABEL, occTimeLabel } from './bits';

export interface OccActions {
  editClassSchedule: (id: string) => void;
  editCommitment: (id: string) => void;
  editRotation: (id: string) => void;
  logHours: (rotationId: string, date?: string) => void;
  newBlock: (d: { examId?: string; courseId?: string | null; blockType?: 'exam_prep' | 'clinical_prep'; title?: string; start?: Date; end?: Date }) => void;
}

/** Details for anything that is not a plain event or block: class sessions, shifts, commitments, exams, term dates. */
export function OccurrenceDialog({ data, occ, onClose, actions }: { data: ScheduleData; occ: Occ; onClose: () => void; actions: OccActions }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const [note, setNote] = useState('');
  const [mv, setMv] = useState({ date: occ.source.date ?? '', start: hhmm(occ.start), end: hhmm(occ.end) });
  const [error, setError] = useState<string | null>(null);
  const course = occ.courseId ? data.courses.find((c) => c.id === occ.courseId) : undefined;
  const table = occ.source.table as ScheduleException['targetTable'];
  const pattern = occ.kind === 'class' || occ.kind === 'clinical' || occ.kind === 'commitment';
  const date = occ.source.date!;
  const changed = pattern && data.exceptions.some((e) => e.targetTable === table && e.targetId === occ.source.id && e.date === date && e.change !== 'added');

  const cs = occ.kind === 'class' ? data.classSchedules.find((c) => c.id === occ.source.id) : undefined;
  const rot = occ.kind === 'clinical' ? data.rotations.find((r) => r.id === occ.source.id) : undefined;
  const exam = occ.kind === 'exam' ? data.exams.find((e) => e.id === occ.source.id) : undefined;
  const instructor = cs?.instructorId ? data.instructors.find((i) => i.id === cs.instructorId) : course?.instructorId ? data.instructors.find((i) => i.id === course.instructorId) : undefined;
  const hours = rot ? clinicalHours(rot, data.logs, data.exceptions, new Date()) : null;

  const details: [string, React.ReactNode][] = [];
  if (course) details.push(['Course', <Link key="c" to={`/courses/${course.id}`} onClick={onClose}>{courseLabel(course)}</Link>]);
  if (cs) {
    details.push(['Meeting', `${meetingTypeLabel(cs.meetingType)}${cs.format ? ` · ${CLASS_FORMATS.find((f) => f.value === cs.format)?.label}` : ''}`]);
    if (instructor) details.push(['Instructor', instructor.name]);
    if (cs.materials) details.push(['Bring', cs.materials]);
    if (cs.prepMinutes) details.push(['Prep', formatMinutes(cs.prepMinutes)]);
    if (cs.travelMinutes) details.push(['Travel', formatMinutes(cs.travelMinutes)]);
    if (cs.notes) details.push(['Notes', cs.notes]);
  }
  if (rot) {
    details.push(['Facility', [rot.facility, rot.unit, rot.specialty].filter(Boolean).join(' · ')]);
    if (rot.arrivalTime) details.push(['Arrive by', rot.arrivalTime]);
    if (rot.clinicalInstructor) details.push(['Clinical instructor', `${rot.clinicalInstructor}${rot.instructorContact ? ` (${rot.instructorContact})` : ''}`]);
    if (rot.address) details.push(['Address', rot.address]);
    if (rot.travelMinutes) details.push(['Travel', formatMinutes(rot.travelMinutes)]);
    if (rot.prepRequirements) details.push(['Prep', rot.prepRequirements]);
    if (rot.documentation) details.push(['Documentation', rot.documentation]);
    if (rot.postClinical) details.push(['After clinical', rot.postClinical]);
    if (hours) details.push(['Hours', `${hours.completed} completed (logged) · ${hours.scheduled} scheduled in total${hours.required != null ? ` · ${hours.remainingRequired} of ${hours.required} required still to log` : ''}`]);
  }
  if (exam) {
    if (exam.format) details.push(['Format', exam.format.replace('_', ' ')]);
    if (exam.coverage) details.push(['Covers', exam.coverage]);
    if (exam.allowedMaterials) details.push(['Allowed', exam.allowedMaterials]);
  }
  if (occ.location) details.push(['Where', occ.location]);

  const move = async () => {
    const s = atTime(mv.date, mv.start);
    let e = atTime(mv.date, mv.end);
    if (e <= s) e = new Date(e.getTime() + 864e5);
    if (!mv.date || !mv.start || !mv.end) {
      setError('Choose a date, start and end.');
      return false;
    }
    await movePatternDay(table, occ.source.id, date, s, e, note);
    toast(`Moved for ${fmtDay(occ.start)} only. The regular schedule is unchanged.`);
  };

  if (mode === 'move')
    return (
      <FormModal title={`Move this ${occ.kind === 'clinical' ? 'shift' : 'session'}`} onClose={onClose} onSubmit={move} submitLabel="Move for this day">
        <p className="small">Only the {fmtDay(occ.start)} {occ.kind === 'clinical' ? 'shift' : 'session'} moves. Every other week stays the same.</p>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="form-grid">
          <TextInput label="New date" type="date" value={mv.date} onChange={(x) => setMv((p) => ({ ...p, date: x }))} required />
          <TextInput label="Starts" type="time" value={mv.start} onChange={(x) => setMv((p) => ({ ...p, start: x }))} required />
          <TextInput label="Ends" type="time" value={mv.end} onChange={(x) => setMv((p) => ({ ...p, end: x }))} required />
        </div>
        <TextInput label="Note (optional)" value={note} onChange={setNote} placeholder="e.g. Room change" />
      </FormModal>
    );
  if (mode === 'cancel')
    return (
      <FormModal
        title={`Cancel this ${occ.kind === 'clinical' ? 'shift' : 'session'}?`}
        onClose={onClose}
        submitLabel="Cancel for this day"
        onSubmit={async () => {
          await cancelPatternDay(table, occ.source.id, date, note);
          toast(`Cancelled for ${fmtDay(occ.start)}. You can restore it from the calendar.`);
        }}
      >
        <p>Only {fmtDay(occ.start, { weekday: 'long', month: 'long', day: 'numeric' })} is cancelled. The regular schedule stays.</p>
        <TextInput label="Reason (optional)" value={note} onChange={setNote} placeholder="e.g. Instructor away" />
      </FormModal>
    );

  return (
    <FormModal
      title={occ.title}
      onClose={onClose}
      extraActions={
        <>
          {pattern && !occ.cancelled && (
            <>
              <Button variant="ghost" onClick={() => setMode('cancel')}>
                <XCircle size={16} aria-hidden /> Cancel this day
              </Button>
              <Button variant="ghost" onClick={() => setMode('move')}>
                <MoveRight size={16} aria-hidden /> Move this day
              </Button>
            </>
          )}
          {changed && (
            <Button
              variant="ghost"
              onClick={async () => {
                await restorePatternDay(table, occ.source.id, date);
                toast('Back to the regular time.');
                onClose();
              }}
            >
              <RotateCcw size={16} aria-hidden /> Restore
            </Button>
          )}
        </>
      }
    >
      <p className="small muted">
        {OCC_KIND_LABEL[occ.kind]} · {fmtDay(occ.start, { weekday: 'long', month: 'long', day: 'numeric' })} · {occTimeLabel(occ, prefs.timeFormat)}
      </p>
      {occ.cancelled && <Notice tone="gold">{occ.changed ?? 'Cancelled for this day.'}</Notice>}
      {!occ.cancelled && occ.changed && <Notice tone="sage">{occ.changed}</Notice>}
      {details.length > 0 && (
        <dl className="detail-list">
          {details.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {occ.url && (
        <p>
          <a href={occ.url} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={14} aria-hidden /> Join online
          </a>
        </p>
      )}
      <div className="toolbar">
        {cs && (
          <Button size="sm" onClick={() => actions.editClassSchedule(cs.id)}>
            <Pencil size={16} aria-hidden /> Edit class schedule
          </Button>
        )}
        {occ.kind === 'commitment' && (
          <Button size="sm" onClick={() => actions.editCommitment(occ.source.id)}>
            <Pencil size={16} aria-hidden /> Edit commitment
          </Button>
        )}
        {rot && (
          <>
            <Button size="sm" variant="primary" onClick={() => actions.logHours(rot.id, date)}>
              <Timer size={16} aria-hidden /> Log hours
            </Button>
            <Button size="sm" onClick={() => actions.editRotation(rot.id)}>
              <Pencil size={16} aria-hidden /> Edit rotation
            </Button>
            <Button size="sm" onClick={() => actions.newBlock({ blockType: 'clinical_prep', courseId: rot.courseId, title: `Prep: ${rot.title}`, end: new Date(occ.start.getTime() - 12 * 3600000), start: new Date(occ.start.getTime() - 13 * 3600000) })}>
              <CalendarPlus size={16} aria-hidden /> Plan prep time
            </Button>
          </>
        )}
        {exam && (
          <>
            <Button size="sm" variant="primary" onClick={() => actions.newBlock({ examId: exam.id, courseId: exam.courseId, blockType: 'exam_prep', title: `Prepare: ${exam.title}` })}>
              <CalendarPlus size={16} aria-hidden /> Schedule prep
            </Button>
            <Link className="btn btn-secondary btn-sm" to="/study?tab=exams" onClick={onClose}>
              Review concepts
            </Link>
            <Link className="btn btn-secondary btn-sm" to={`/courses/${exam.courseId}/exams`} onClick={onClose}>
              Edit in course
            </Link>
          </>
        )}
        {occ.kind === 'session' && occ.courseId && (
          <Link className="btn btn-secondary btn-sm" to={`/courses/${occ.courseId}/sessions`} onClick={onClose}>
            Edit in course
          </Link>
        )}
        {(occ.kind === 'term' || occ.kind === 'break') && (
          <Link className="btn btn-secondary btn-sm" to="/courses/manage/terms" onClick={onClose}>
            Edit term dates
          </Link>
        )}
      </div>
    </FormModal>
  );
}
