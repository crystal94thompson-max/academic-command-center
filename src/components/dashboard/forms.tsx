import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { sortUnits, unitName } from '../../lib/courses';
import {
  addAssignment,
  addCourse,
  addEvent,
  addNotes,
  addStep,
  recordGrade,
  type GradeInput,
  saveRoutine,
  scheduleStudy,
  setAssignmentProgress,
  setAssignmentStatus,
  setCourseLook,
  startFocus,
  toggleStep,
  uploadDocument,
} from '../../db/actions';
import { db } from '../../db/database';
import { deleteRecord, describeImpact, getImpact, updateRecord } from '../../db/repository';
import type { Assignment, AssignmentStatus, DeliveryMode, EventCategory, Weekday } from '../../db/schema';
import { useDraft } from '../../hooks/useDraft';
import { suggestCourseForFile } from '../../db/courseActions';
import { DOC_KINDS } from '../courses/labels';
import { buildDay, dateKey, formatMinutes, isDone } from '../../lib/academics';
import { formatTime } from '../../lib/format';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { Button, ConfirmDialog, Modal, Notice, Segmented, SelectInput, TextArea, TextInput } from '../ui';
import { ASSIGNMENT_KINDS, COURSE_COLORS, numOrNull, splitISO, toISO, useDashboard, type ModalSpec } from './context';

/* ───────────────────────── Shared pieces ───────────────────────── */

export function FormModal({
  title,
  onClose,
  onSubmit,
  submitLabel,
  children,
  restored,
  wide,
  extraActions,
}: {
  title: string;
  onClose: () => void;
  onSubmit?: () => Promise<boolean | void>;
  submitLabel?: string;
  children: ReactNode;
  restored?: boolean;
  wide?: boolean;
  extraActions?: ReactNode;
}) {
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSubmit) return onClose();
    setBusy(true);
    setError(null);
    try {
      const ok = await onSubmit();
      if (ok !== false) onClose();
    } catch (err) {
      // e.g. a duplicate: nothing is saved, and the reason is shown in the form.
      setError(err instanceof Error ? err.message : 'That could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide={wide}
      onClose={onClose}
      title={title}
      actions={
        <>
          {extraActions}
          <Button variant="secondary" onClick={onClose}>
            {onSubmit ? 'Cancel' : 'Close'}
          </Button>
          {onSubmit && (
            <Button type="submit" form={formId} variant="primary" disabled={busy}>
              {submitLabel ?? 'Save'}
            </Button>
          )}
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="stack-sm">
        {restored && <Notice tone="sage">We kept what you had typed last time.</Notice>}
        {error && (
          <div role="alert">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}
        {children}
      </form>
    </Modal>
  );
}

function useCourseOptions() {
  const { model } = useDashboard();
  return model.raw.courses
    .filter((c) => c.status === 'active' || c.status === 'planned')
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }));
}

function NeedsCourse({ onClose }: { onClose: () => void }) {
  const { open } = useDashboard();
  return (
    <FormModal title="Add a course first" onClose={onClose}>
      <p>This needs a course to attach to. Adding one takes about a minute.</p>
      <div>
        <Button variant="primary" onClick={() => open({ kind: 'course' })}>
          <Plus size={18} aria-hidden /> Add a course
        </Button>
      </div>
    </FormModal>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const name = useId();
  const customId = useId();
  return (
    <fieldset>
      <legend>Course colour</legend>
      <div className="swatches">
        {COURSE_COLORS.map((c) => (
          <label key={c.value} className="swatch-choice" title={c.name}>
            <input type="radio" name={name} value={c.value} checked={value.toLowerCase() === c.value.toLowerCase()} onChange={() => onChange(c.value)} />
            <span style={{ background: c.value }} aria-hidden />
            <span className="visually-hidden">{c.name}</span>
          </label>
        ))}
        <label className="check" htmlFor={customId} style={{ marginLeft: 8 }}>
          <input id={customId} type="color" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 40, height: 32, border: 0, background: 'none' }} />
          Custom
        </label>
      </div>
    </fieldset>
  );
}

const required = (v: Record<string, string>, keys: [string, string][]) => {
  const errs: Record<string, string> = {};
  for (const [k, label] of keys) if (!v[k]?.trim()) errs[k] = `${label} is needed.`;
  return errs;
};

/* ───────────────────────── Add course ───────────────────────── */

const DELIVERY: { value: DeliveryMode; label: string }[] = [
  { value: 'in_person', label: 'In person' },
  { value: 'online_synchronous', label: 'Online, live sessions' },
  { value: 'online_asynchronous', label: 'Online, self-paced (asynchronous)' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'clinical', label: 'Clinical rotation' },
  { value: 'lab', label: 'Lab' },
  { value: 'competency_based', label: 'Competency-based' },
];
const DAYS: { d: Weekday; label: string }[] = [
  { d: 1, label: 'Mon' },
  { d: 2, label: 'Tue' },
  { d: 3, label: 'Wed' },
  { d: 4, label: 'Thu' },
  { d: 5, label: 'Fri' },
  { d: 6, label: 'Sat' },
  { d: 0, label: 'Sun' },
];

function CourseForm({ onClose }: { onClose: () => void }) {
  const { model } = useDashboard();
  const toast = useToast();
  const schools = model.raw.schools;
  const init = { schoolId: schools[0]?.id ?? '', termId: '', code: '', title: '', deliveryMode: 'in_person', credits: '', color: COURSE_COLORS[model.raw.courses.length % COURSE_COLORS.length].value, instructorName: '', instructorEmail: '', currentUnit: '', categories: '', days: '', startTime: '', endTime: '', location: '' };
  const { value: v, setValue, restored, reset } = useDraft('qa.course', init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof init) => (x: string) => setValue((p) => ({ ...p, [k]: x }));
  if (!schools.length)
    return (
      <FormModal title="Add your school first" onClose={onClose}>
        <p>Courses belong to a school. The guided setup adds your school, term and course in a few short steps.</p>
        <Link className="btn btn-primary" to="/courses/new" onClick={onClose}>
          Start guided setup
        </Link>
      </FormModal>
    );
  const terms = model.raw.terms.filter((t) => t.schoolId === v.schoolId);
  const days = v.days ? v.days.split(',').map(Number) : [];
  return (
    <FormModal
      title="Add a course"
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const errs = required(v, [['code', 'Course code'], ['title', 'Course name']]);
        if (days.length && (!v.startTime || !v.endTime)) errs.startTime = 'Add start and end times for the meeting days.';
        setErrors(errs);
        if (Object.keys(errs).length) return false;
        await addCourse({
          schoolId: v.schoolId,
          termId: v.termId || null,
          code: v.code,
          title: v.title,
          deliveryMode: v.deliveryMode as DeliveryMode,
          credits: numOrNull(v.credits),
          color: v.color,
          instructorName: v.instructorName,
          instructorEmail: v.instructorEmail,
          currentUnit: v.currentUnit,
          categoriesText: v.categories,
          meeting: days.length ? { days: days as Weekday[], startTime: v.startTime, endTime: v.endTime, location: v.location } : null,
        });
        await reset();
        toast(`Added ${v.code}.`);
      }}
    >
      <div className="form-grid">
        <SelectInput label="School" value={v.schoolId} onChange={(x) => setValue((p) => ({ ...p, schoolId: x, termId: '' }))} options={schools.map((s) => ({ value: s.id, label: s.name }))} required />
        <SelectInput label="Term" value={v.termId} onChange={set('termId')} options={terms.map((t) => ({ value: t.id, label: t.name }))} emptyLabel="No term (self-paced)" />
        <TextInput label="Course code" value={v.code} onChange={set('code')} required error={errors.code} placeholder="e.g. NUR 210" />
        <TextInput label="Course name" value={v.title} onChange={set('title')} required error={errors.title} />
        <SelectInput label="Format" value={v.deliveryMode} onChange={set('deliveryMode')} options={DELIVERY} />
        <TextInput label="Credits" type="number" value={v.credits} onChange={set('credits')} min={0} />
        <TextInput label="Instructor" value={v.instructorName} onChange={set('instructorName')} />
        <TextInput label="Instructor email" type="email" value={v.instructorEmail} onChange={set('instructorEmail')} />
      </div>
      <ColorPicker value={v.color} onChange={set('color')} />
      <TextArea
        label="Grading categories from the syllabus"
        value={v.categories}
        onChange={set('categories')}
        rows={3}
        hint="One per line with its weight, e.g. “Exams 40”. Optional — leave blank for points-based courses."
      />
      <fieldset>
        <legend>Meeting days (optional)</legend>
        <div className="checks">
          {DAYS.map(({ d, label }) => (
            <label key={d} className="check">
              <input
                type="checkbox"
                checked={days.includes(d)}
                onChange={(e) => setValue((p) => ({ ...p, days: (e.target.checked ? [...days, d] : days.filter((x) => x !== d)).join(',') }))}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {days.length > 0 && (
        <div className="form-grid">
          <TextInput label="Starts" type="time" value={v.startTime} onChange={set('startTime')} error={errors.startTime} />
          <TextInput label="Ends" type="time" value={v.endTime} onChange={set('endTime')} />
          <TextInput label="Location or link" value={v.location} onChange={set('location')} />
        </div>
      )}
      <TextInput label="Current unit or module" value={v.currentUnit} onChange={set('currentUnit')} hint="Optional. Otherwise the week number is worked out from the term dates." />
    </FormModal>
  );
}

/* ───────────────────────── Add assignment ───────────────────────── */

function AssignmentForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'assignment' }>; onClose: () => void }) {
  const { model } = useDashboard();
  const toast = useToast();
  const courses = useCourseOptions();
  const init = { courseId: spec.courseId ?? courses[0]?.value ?? '', title: '', kind: spec.assignmentKind ?? 'assignment', dueDate: '', dueTime: '23:59', priority: 'normal', estimate: '', points: '', categoryId: '', unitId: spec.unitId ?? '', description: '', steps: '' };
  const { value: v, setValue, restored, reset } = useDraft(spec.courseId ? `qa.assignment.${spec.courseId}.${spec.unitId ?? ''}.${spec.assignmentKind ?? ''}` : 'qa.assignment', init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof init) => (x: string) => setValue((p) => ({ ...p, [k]: x }));
  if (!courses.length) return <NeedsCourse onClose={onClose} />;
  const cats = model.raw.categories.filter((c) => c.courseId === v.courseId);
  const units = sortUnits(model.raw.units.filter((u) => u.courseId === v.courseId));
  const unitCourse = model.raw.courses.find((c) => c.id === v.courseId);
  return (
    <FormModal
      title="Add an assignment"
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const errs = required(v, [['title', 'A title'], ['courseId', 'A course']]);
        if (v.estimate && (numOrNull(v.estimate) ?? -1) < 0) errs.estimate = 'Use a number of minutes, or leave it blank.';
        setErrors(errs);
        if (Object.keys(errs).length) return false;
        await addAssignment({
          courseId: v.courseId,
          title: v.title,
          kind: v.kind as Assignment['kind'],
          dueAt: toISO(v.dueDate, v.dueTime),
          priority: v.priority as Assignment['priority'],
          estimatedMinutes: numOrNull(v.estimate),
          pointsPossible: numOrNull(v.points),
          categoryId: v.categoryId || null,
          unitId: v.unitId || null,
          description: v.description,
          stepsText: v.steps,
        });
        await reset();
        toast(`Added “${v.title}”.`);
      }}
    >
      <div className="form-grid">
        <SelectInput label="Course" value={v.courseId} onChange={(x) => setValue((p) => ({ ...p, courseId: x, categoryId: '', unitId: '' }))} options={courses} required error={errors.courseId} />
        <TextInput label="Title" value={v.title} onChange={set('title')} required error={errors.title} autoFocus />
        <SelectInput label="Type" value={v.kind} onChange={set('kind')} options={ASSIGNMENT_KINDS} />
        {units.length > 0 && unitCourse && <SelectInput label="Unit" value={v.unitId} onChange={set('unitId')} options={units.map((u) => ({ value: u.id, label: unitName(unitCourse, u) }))} emptyLabel="Not in a unit" />}
        <TextInput label="Due date" type="date" value={v.dueDate} onChange={set('dueDate')} />
        <TextInput label="Due time" type="time" value={v.dueTime} onChange={set('dueTime')} />
        <TextInput label="Estimated time (minutes)" type="number" min={0} value={v.estimate} onChange={set('estimate')} error={errors.estimate} hint="Leave blank if unsure — nothing will be guessed." />
        <TextInput label="Points possible" type="number" min={0} value={v.points} onChange={set('points')} />
        {cats.length > 0 && <SelectInput label="Grading category" value={v.categoryId} onChange={set('categoryId')} options={cats.map((c) => ({ value: c.id, label: c.weight ? `${c.name} (${c.weight}%)` : c.name }))} emptyLabel="— None —" />}
      </div>
      <Segmented legend="Importance" name="priority" value={v.priority} onChange={set('priority')} options={[{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]} />
      <TextArea label="Instructions" value={v.description} onChange={set('description')} rows={3} hint="Paste the instructions here so they are with you in focus mode." />
      <TextArea label="Break it into steps" value={v.steps} onChange={set('steps')} rows={4} hint="One small step per line, e.g. “Read the rubric”." />
    </FormModal>
  );
}

/* ───────────────────────── Calendar event ───────────────────────── */

const EVENT_CATEGORIES: { value: EventCategory; label: string }[] = [
  { value: 'personal', label: 'Personal' },
  { value: 'work', label: 'Work shift' },
  { value: 'military', label: 'Military duty' },
  { value: 'clinical', label: 'Clinical rotation' },
  { value: 'class', label: 'Class (one-off)' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'exercise', label: 'Exercise' },
  { value: 'rest', label: 'Rest & recovery' },
  { value: 'study', label: 'Study' },
  { value: 'school_date', label: 'School date (e.g. drop deadline)' },
  { value: 'other', label: 'Other' },
];

function EventForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'event' }>; onClose: () => void }) {
  const toast = useToast();
  const courses = useCourseOptions();
  const init = { title: '', category: 'personal', date: spec.date ?? dateKey(new Date()), allDay: '', start: '', end: '', courseId: '', location: '' };
  const { value: v, setValue, restored, reset } = useDraft('qa.event', init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof init) => (x: string) => setValue((p) => ({ ...p, [k]: x }));
  return (
    <FormModal
      title="Add a calendar event"
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const errs = required(v, [['title', 'A title'], ['date', 'A date']]);
        if (!v.allDay && !v.start) errs.start = 'Add a start time, or mark it all day.';
        if (!v.allDay && v.start && v.end && v.end <= v.start) errs.end = 'The end needs to be after the start.';
        setErrors(errs);
        if (Object.keys(errs).length) return false;
        await addEvent({
          title: v.title,
          category: v.category as EventCategory,
          startsAt: v.allDay ? toISO(v.date, '00:00')! : toISO(v.date, v.start)!,
          endsAt: v.allDay || !v.end ? null : toISO(v.date, v.end),
          allDay: !!v.allDay,
          courseId: v.courseId || null,
          location: v.location,
        });
        await reset();
        toast(`Added “${v.title}” to your calendar.`);
      }}
    >
      <div className="form-grid">
        <TextInput label="Title" value={v.title} onChange={set('title')} required error={errors.title} autoFocus />
        <SelectInput label="Type" value={v.category} onChange={set('category')} options={EVENT_CATEGORIES} />
        <TextInput label="Date" type="date" value={v.date} onChange={set('date')} required error={errors.date} />
      </div>
      <label className="check">
        <input type="checkbox" checked={!!v.allDay} onChange={(e) => set('allDay')(e.target.checked ? '1' : '')} /> All day
      </label>
      {!v.allDay && (
        <div className="form-grid">
          <TextInput label="Starts" type="time" value={v.start} onChange={set('start')} error={errors.start} />
          <TextInput label="Ends" type="time" value={v.end} onChange={set('end')} error={errors.end} />
        </div>
      )}
      <div className="form-grid">
        <SelectInput label="Course" value={v.courseId} onChange={set('courseId')} options={courses} emptyLabel="— Not course-related —" />
        <TextInput label="Location" value={v.location} onChange={set('location')} />
      </div>
    </FormModal>
  );
}

/* ───────────────────────── Record grade ───────────────────────── */

function GradeForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'grade' }>; onClose: () => void }) {
  const { model } = useDashboard();
  const toast = useToast();
  const courses = useCourseOptions();
  const preA = spec.assignmentId ? model.raw.assignments.find((a) => a.id === spec.assignmentId) : undefined;
  const preE = spec.examId ? model.raw.exams.find((e) => e.id === spec.examId) : undefined;
  const init = {
    courseId: preA?.courseId ?? preE?.courseId ?? spec.courseId ?? courses[0]?.value ?? '',
    item: preA ? `a:${preA.id}` : preE ? `e:${preE.id}` : '',
    label: preA?.title ?? preE?.title ?? '',
    categoryId: preA?.categoryId ?? preE?.categoryId ?? '',
    earned: '',
    possible: String(preA?.pointsPossible ?? preE?.pointsPossible ?? ''),
    date: dateKey(new Date()),
    feedback: '',
    extra: '',
    outcome: '',
  };
  const { value: v, setValue, restored, reset } = useDraft(`qa.grade.${spec.assignmentId ?? spec.examId ?? spec.courseId ?? 'new'}`, init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof init) => (x: string) => setValue((p) => ({ ...p, [k]: x }));
  if (!courses.length) return <NeedsCourse onClose={onClose} />;
  const as = model.raw.assignments.filter((a) => a.courseId === v.courseId && a.status !== 'graded');
  const es = model.raw.exams.filter((e) => e.courseId === v.courseId && e.status !== 'cancelled');
  const cats = model.raw.categories.filter((c) => c.courseId === v.courseId);
  const passFail = model.raw.policies.find((p) => p.courseId === v.courseId)?.method === 'pass_fail';
  const pick = (item: string) => {
    const [t, id] = item.split(':');
    const rec = t === 'a' ? model.raw.assignments.find((a) => a.id === id) : model.raw.exams.find((e) => e.id === id);
    setValue((p) => ({ ...p, item, label: rec?.title ?? p.label, categoryId: rec?.categoryId ?? p.categoryId, possible: rec?.pointsPossible != null ? String(rec.pointsPossible) : p.possible }));
  };
  return (
    <FormModal
      title="Record a grade"
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const errs = required(
          v,
          v.outcome ? [['label', 'A name']] : v.extra ? [['label', 'A name'], ['earned', 'Points earned']] : [['label', 'A name'], ['earned', 'Points earned'], ['possible', 'Points possible']],
        );
        if (!v.extra && !v.outcome && v.possible && (numOrNull(v.possible) ?? 0) <= 0) errs.possible = 'Points possible needs to be more than 0.';
        setErrors(errs);
        if (Object.keys(errs).length) return false;
        const [t, id] = v.item.split(':');
        await recordGrade({
          courseId: v.courseId,
          assignmentId: t === 'a' ? id : null,
          examId: t === 'e' ? id : null,
          categoryId: v.categoryId || null,
          label: v.label,
          pointsEarned: numOrNull(v.earned),
          pointsPossible: numOrNull(v.possible),
          gradedAt: v.date,
          feedback: v.feedback,
          extraCredit: v.extra === '1',
          outcome: (v.outcome || null) as GradeInput['outcome'],
        });
        await reset();
        toast('Grade recorded.');
      }}
    >
      <div className="form-grid">
        <SelectInput label="Course" value={v.courseId} onChange={(x) => setValue((p) => ({ ...p, courseId: x, item: '', categoryId: '' }))} options={courses} required />
        <SelectInput
          label="For"
          value={v.item}
          onChange={pick}
          emptyLabel="— Something else —"
          options={[
            ...(as.length ? [{ group: 'Assignments', options: as.map((a) => ({ value: `a:${a.id}`, label: a.title })) }] : []),
            ...(es.length ? [{ group: 'Exams', options: es.map((e) => ({ value: `e:${e.id}`, label: e.title })) }] : []),
          ]}
        />
        <TextInput label="Name" value={v.label} onChange={set('label')} required error={errors.label} />
        {cats.length > 0 && <SelectInput label="Grading category" value={v.categoryId} onChange={set('categoryId')} options={cats.map((c) => ({ value: c.id, label: c.name }))} emptyLabel="— None —" />}
        <TextInput label="Points earned" type="number" min={0} value={v.earned} onChange={set('earned')} required={!v.outcome} error={errors.earned} />
        <TextInput label="Points possible" type="number" min={0} value={v.possible} onChange={set('possible')} required={!v.outcome && !v.extra} error={errors.possible} />
        {passFail && (
          <SelectInput
            label="Result"
            value={v.outcome}
            onChange={set('outcome')}
            emptyLabel="Scored in points"
            options={[
              { value: 'pass', label: 'Pass' },
              { value: 'fail', label: 'Fail' },
              { value: 'competent', label: 'Competent' },
              { value: 'not_yet_competent', label: 'Not yet competent' },
            ]}
          />
        )}
        <TextInput label="Date graded" type="date" value={v.date} onChange={set('date')} />
      </div>
      <label className="check">
        <input type="checkbox" checked={v.extra === '1'} onChange={(e) => set('extra')(e.target.checked ? '1' : '')} /> Extra credit — adds points earned without adding to the total
      </label>
      <TextArea label="Feedback" value={v.feedback} onChange={set('feedback')} rows={2} />
      <p className="small muted">Only grades you record count toward a course grade. Submitted work waiting for a grade is never counted as zero.</p>
    </FormModal>
  );
}

/* ───────────────────────── Start study session ───────────────────────── */

function StudyForm({ onClose }: { onClose: () => void }) {
  const { model } = useDashboard();
  const toast = useToast();
  const [choice, setChoice] = useState(model.priorities[0]?.key ?? 'other');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const opts = model.priorities.slice(0, 8).map((p) => ({ value: p.key, label: `${p.title}${model.courseById.get(p.courseId) ? ` · ${model.courseById.get(p.courseId)!.code}` : ''}` }));
  return (
    <FormModal
      title="Start a study session"
      submitLabel="Start timer"
      onClose={onClose}
      onSubmit={async () => {
        const p = model.priorities.find((x) => x.key === choice);
        if (!p && !title.trim()) {
          setError('Give the session a short name.');
          return false;
        }
        await startFocus(
          p
            ? { key: p.key, title: p.title, courseId: p.courseId, assignmentId: p.kind === 'assignment' ? p.refId : null, examId: p.kind === 'exam' ? p.refId : null }
            : { key: `free:${Date.now()}`, title: title.trim() },
        );
        toast('Timer started. Focus mode is on — press Esc to step out; your time is kept.');
      }}
    >
      <SelectInput label="What will you work on?" value={choice} onChange={setChoice} options={[...opts, { value: 'other', label: 'Something else…' }]} />
      {choice === 'other' && <TextInput label="Session name" value={title} onChange={setTitle} error={error} autoFocus />}
      <p className="small muted">The timer keeps running time only while it is on. Leaving focus mode pauses it.</p>
    </FormModal>
  );
}

/* ───────────────────────── Class notes ───────────────────────── */

function NotesForm({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const courses = useCourseOptions();
  const init = { courseId: courses[0]?.value ?? '', title: `Class notes — ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`, body: '' };
  const { value: v, setValue, restored, reset } = useDraft('qa.notes', init);
  const [error, setError] = useState('');
  return (
    <FormModal
      title="Add class notes"
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        if (!v.body.trim()) {
          setError('Write a few words first.');
          return false;
        }
        await addNotes({ courseId: v.courseId || null, title: v.title || 'Class notes', body: v.body });
        await reset();
        toast('Notes saved to Academic Resources.');
      }}
    >
      <div className="form-grid">
        <SelectInput label="Course" value={v.courseId} onChange={(x) => setValue((p) => ({ ...p, courseId: x }))} options={courses} emptyLabel="— No course —" />
        <TextInput label="Title" value={v.title} onChange={(x) => setValue((p) => ({ ...p, title: x }))} />
      </div>
      <TextArea label="Notes" value={v.body} onChange={(x) => setValue((p) => ({ ...p, body: x }))} rows={10} error={error} hint="Saved as a draft while you type." />
    </FormModal>
  );
}

/* ───────────────────────── Update progress ───────────────────────── */

function StepsEditor({ assignment }: { assignment: Assignment }) {
  const steps = useLiveQuery(() => db.assignmentSubtasks.where('assignmentId').equals(assignment.id).filter((s) => s.archived === 0).sortBy('sortOrder'), [assignment.id]) ?? [];
  const [title, setTitle] = useState('');
  const [mins, setMins] = useState('');
  return (
    <fieldset className="stack-sm">
      <legend>Steps</legend>
      {steps.length === 0 && <p className="small muted">No steps yet. Small steps make big assignments easier to start.</p>}
      <ul className="list">
        {steps.map((s) => (
          <li key={s.id} className="list-row">
            <label className="check grow">
              <input type="checkbox" checked={s.done === 1} onChange={() => toggleStep(s.id)} />
              <span style={s.done ? { textDecoration: 'line-through', color: 'var(--ink-muted)' } : undefined}>{s.title}</span>
            </label>
            {s.estimatedMinutes != null && <span className="small muted">{formatMinutes(s.estimatedMinutes)}</span>}
            <Button size="sm" variant="ghost" aria-label={`Remove step ${s.title}`} onClick={() => deleteRecord('assignmentSubtasks', s.id)}>
              <Trash2 size={16} aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <div className="inline-add">
        <TextInput label="New step" value={title} onChange={setTitle} />
        <TextInput label="Minutes" type="number" min={0} value={mins} onChange={setMins} />
        <Button
          onClick={async () => {
            if (!title.trim()) return;
            await addStep(assignment.id, title, numOrNull(mins));
            setTitle('');
            setMins('');
          }}
        >
          <Plus size={16} aria-hidden /> Add step
        </Button>
      </div>
    </fieldset>
  );
}

function ProgressControls({ assignment }: { assignment: Assignment }) {
  const stepCount = useLiveQuery(() => db.assignmentSubtasks.where('assignmentId').equals(assignment.id).count(), [assignment.id]) ?? 0;
  const [pct, setPct] = useState(String(assignment.progressPercent ?? 0));
  const rangeId = useId();
  return (
    <div className="stack-sm">
      <Segmented<AssignmentStatus>
        legend="Status"
        name={`status-${assignment.id}`}
        value={assignment.status === 'graded' || assignment.status === 'excused' || assignment.status === 'skipped' ? 'submitted' : assignment.status}
        onChange={(s) => setAssignmentStatus(assignment.id, s)}
        options={[
          { value: 'not_started', label: 'Not started' },
          { value: 'in_progress', label: 'In progress' },
          { value: 'submitted', label: 'Submitted' },
        ]}
        hint={assignment.status === 'graded' ? 'This one has a grade recorded.' : undefined}
      />
      {stepCount === 0 && !isDone(assignment) && (
        <div className="field">
          <label htmlFor={rangeId}>Progress: {pct}%</label>
          <input
            id={rangeId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={pct}
            onChange={(e) => setPct(e.target.value)}
            onPointerUp={() => setAssignmentProgress(assignment.id, Number(pct))}
            onKeyUp={() => setAssignmentProgress(assignment.id, Number(pct))}
            onBlur={() => setAssignmentProgress(assignment.id, Number(pct))}
          />
          <span className="hint">Or add steps below — progress then follows the steps.</span>
        </div>
      )}
      <StepsEditor assignment={assignment} />
    </div>
  );
}

function ProgressForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'progress' }>; onClose: () => void }) {
  const { model } = useDashboard();
  const open = model.raw.assignments.filter((a) => !isDone(a) || a.id === spec.assignmentId).sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const [id, setId] = useState(spec.assignmentId ?? open[0]?.id ?? '');
  const a = model.raw.assignments.find((x) => x.id === id);
  if (!open.length)
    return (
      <FormModal title="Update assignment progress" onClose={onClose}>
        <p>No open assignments right now.</p>
      </FormModal>
    );
  return (
    <FormModal title="Update assignment progress" onClose={onClose} extraActions={<span className="small muted" style={{ marginRight: 'auto' }}>Changes save as you go.</span>}>
      <SelectInput label="Assignment" value={id} onChange={setId} options={open.map((x) => ({ value: x.id, label: `${x.title}${model.courseById.get(x.courseId) ? ` · ${model.courseById.get(x.courseId)!.code}` : ''}` }))} />
      {a && <ProgressControls key={a.id} assignment={a} />}
    </FormModal>
  );
}

/* ───────────────────────── Open / edit assignment ───────────────────────── */

function EditAssignmentForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'editAssignment' }>; onClose: () => void }) {
  const { model, open } = useDashboard();
  const toast = useToast();
  const courses = useCourseOptions();
  const a = model.raw.assignments.find((x) => x.id === spec.id);
  const due = splitISO(a?.dueAt);
  const init = {
    courseId: a?.courseId ?? '',
    title: a?.title ?? '',
    kind: a?.kind ?? 'assignment',
    dueDate: due.date,
    dueTime: due.time || '23:59',
    priority: a?.priority ?? 'normal',
    estimate: a?.estimatedMinutes != null ? String(a.estimatedMinutes) : '',
    points: a?.pointsPossible != null ? String(a.pointsPossible) : '',
    categoryId: a?.categoryId ?? '',
    description: a?.description ?? '',
  };
  const { value: v, setValue, restored, reset } = useDraft(`qa.edit.${spec.id}`, init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const set = (k: keyof typeof init) => (x: string) => setValue((p) => ({ ...p, [k]: x }));
  if (!a)
    return (
      <FormModal title="Assignment not found" onClose={onClose}>
        <p>It may have been deleted or archived.</p>
      </FormModal>
    );
  const cats = model.raw.categories.filter((c) => c.courseId === v.courseId);
  return (
    <>
      <FormModal
        title={a.title}
        wide
        restored={restored}
        onClose={onClose}
        submitLabel="Save changes"
        extraActions={
          <span className="row-actions" style={{ marginRight: 'auto' }}>
            <Button variant="ghost" onClick={async () => setConfirm(describeImpact('assignments', await getImpact('assignments', a.id)))}>
              <Trash2 size={16} aria-hidden /> Delete
            </Button>
            {!isDone(a) && (
              <Button variant="ghost" onClick={() => open({ kind: 'grade', assignmentId: a.id })}>
                Record grade
              </Button>
            )}
          </span>
        }
        onSubmit={async () => {
          const errs = required(v, [['title', 'A title']]);
          setErrors(errs);
          if (Object.keys(errs).length) return false;
          await updateRecord('assignments', a.id, {
            courseId: v.courseId,
            title: v.title.trim(),
            kind: v.kind as Assignment['kind'],
            dueAt: toISO(v.dueDate, v.dueTime),
            priority: v.priority as Assignment['priority'],
            estimatedMinutes: numOrNull(v.estimate),
            pointsPossible: numOrNull(v.points),
            categoryId: v.categoryId || null,
            description: v.description.trim() || undefined,
          });
          await reset();
          toast('Changes saved.');
        }}
      >
        <ProgressControls assignment={a} />
        <hr className="ornament" style={{ margin: '8px 0' }} />
        <div className="form-grid">
          <TextInput label="Title" value={v.title} onChange={set('title')} required error={errors.title} />
          <SelectInput label="Course" value={v.courseId} onChange={(x) => setValue((p) => ({ ...p, courseId: x, categoryId: '' }))} options={courses} />
          <SelectInput label="Type" value={v.kind} onChange={set('kind')} options={ASSIGNMENT_KINDS} />
          <TextInput label="Due date" type="date" value={v.dueDate} onChange={set('dueDate')} />
          <TextInput label="Due time" type="time" value={v.dueTime} onChange={set('dueTime')} />
          <TextInput label="Estimated time (minutes)" type="number" min={0} value={v.estimate} onChange={set('estimate')} hint="Leave blank if unsure." />
          <TextInput label="Points possible" type="number" min={0} value={v.points} onChange={set('points')} />
          {cats.length > 0 && <SelectInput label="Grading category" value={v.categoryId} onChange={set('categoryId')} options={cats.map((c) => ({ value: c.id, label: c.name }))} emptyLabel="— None —" />}
        </div>
        <Segmented legend="Importance" name={`prio-${a.id}`} value={v.priority} onChange={set('priority')} options={[{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]} />
        <TextArea label="Instructions" value={v.description} onChange={set('description')} rows={4} />
      </FormModal>
      <ConfirmDialog
        open={!!confirm}
        title="Delete this assignment?"
        body={<p>“{a.title}” will be permanently removed. Its steps and reminders go with it; any recorded grade is kept.</p>}
        details={confirm ?? []}
        confirmLabel="Delete permanently"
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await deleteRecord('assignments', a.id);
          setConfirm(null);
          onClose();
          toast(`Deleted “${a.title}”.`);
        }}
      />
    </>
  );
}

/* ───────────────────────── Schedule study time ───────────────────────── */

function ScheduleStudyForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'scheduleStudy' }>; onClose: () => void }) {
  const { model } = useDashboard();
  const { prefs } = usePreferences();
  const toast = useToast();
  const first = model.todayPlan.openBlocks[0]?.start;
  const startParts = splitISO(spec.start ?? first?.toISOString() ?? null);
  const item = spec.assignmentId ? `a:${spec.assignmentId}` : spec.examId ? `e:${spec.examId}` : model.priorities[0] ? `${model.priorities[0].kind === 'exam' ? 'e' : 'a'}:${model.priorities[0].refId}` : '';
  const init = { item, title: '', date: startParts.date || dateKey(new Date()), time: startParts.time || '18:00', minutes: '50' };
  const { value: v, setValue, restored, reset } = useDraft('qa.schedule', init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof init) => (x: string) => setValue((p) => ({ ...p, [k]: x }));
  const linked = useMemo(() => {
    const [t, id] = v.item.split(':');
    if (t === 'a') {
      const a = model.raw.assignments.find((x) => x.id === id);
      return a && { title: `Work on ${a.title}`, courseId: a.courseId, assignmentId: a.id, examId: null };
    }
    if (t === 'e') {
      const e = model.raw.exams.find((x) => x.id === id);
      return e && { title: `Study for ${e.title}`, courseId: e.courseId, assignmentId: null, examId: e.id };
    }
    return undefined;
  }, [v.item, model.raw]);
  // Preview overlaps on the chosen day. Nothing is moved; this is only a heads-up.
  const overlaps = useMemo(() => {
    const start = toISO(v.date, v.time);
    const mins = numOrNull(v.minutes);
    if (!start || !mins) return [];
    const s = new Date(start);
    const e = new Date(s.getTime() + mins * 60000);
    const plan = buildDay(s, { courses: model.courses, classSchedules: model.raw.classSchedules, personalSchedules: model.raw.personalSchedules, exceptions: model.raw.exceptions, events: model.raw.events, studySessions: model.raw.sessions, exams: model.raw.exams, assignments: [] }, prefs.planning);
    return plan.items.filter((i) => !i.cancelled && i.end && i.start < e && i.end > s);
  }, [v.date, v.time, v.minutes, model, prefs.planning]);
  const options = [
    ...model.raw.assignments.filter((a) => !isDone(a)).map((a) => ({ value: `a:${a.id}`, label: a.title })),
    ...model.raw.exams.filter((e) => e.status === 'upcoming').map((e) => ({ value: `e:${e.id}`, label: `Exam: ${e.title}` })),
  ];
  return (
    <FormModal
      title="Schedule study time"
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const errs = required(v, [['date', 'A date'], ['time', 'A start time'], ['minutes', 'A length']]);
        if (!linked && !v.title.trim()) errs.title = 'Give the block a short name.';
        setErrors(errs);
        if (Object.keys(errs).length) return false;
        await scheduleStudy({ title: v.title.trim() || linked!.title, courseId: linked?.courseId ?? null, assignmentId: linked?.assignmentId ?? null, examId: linked?.examId ?? null, start: toISO(v.date, v.time)!, minutes: numOrNull(v.minutes) ?? 50 });
        await reset();
        toast('Study block added to your schedule.');
      }}
    >
      <SelectInput label="For" value={v.item} onChange={set('item')} options={options} emptyLabel="— General study —" />
      {!linked && <TextInput label="Name" value={v.title} onChange={set('title')} error={errors.title} placeholder="e.g. Review flashcards" />}
      <div className="form-grid">
        <TextInput label="Date" type="date" value={v.date} onChange={set('date')} required error={errors.date} />
        <TextInput label="Start" type="time" value={v.time} onChange={set('time')} required error={errors.time} />
        <SelectInput label="Length" value={v.minutes} onChange={set('minutes')} options={[25, 50, 75, 90, 120].map((m) => ({ value: String(m), label: formatMinutes(m) }))} />
      </div>
      {overlaps.length > 0 && (
        <Notice tone="rose">
          This overlaps with {overlaps.map((o) => `${o.title} (${formatTime(o.start.toISOString(), prefs.timeFormat)})`).join(', ')}. You can still save it — nothing else will be changed.
        </Notice>
      )}
    </FormModal>
  );
}

/* ───────────────────────── Upload document ───────────────────────── */

function UploadForm({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const courses = useCourseOptions();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const { model } = useDashboard();
  // Nothing is assumed: the category starts as "Other" and the course is only suggested from the file name.
  const [kind, setKind] = useState('other');
  const [courseId, setCourseId] = useState('');
  const [suggested, setSuggested] = useState(false);
  const [error, setError] = useState('');
  return (
    <FormModal
      title="Upload an academic document"
      submitLabel="Upload"
      onClose={onClose}
      onSubmit={async () => {
        if (!file) {
          setError('Choose a file first.');
          return false;
        }
        try {
          await uploadDocument({ file, title, kind: kind as never, courseId: courseId || null });
          toast('Saved to Academic Resources on this device.');
        } catch (e) {
          setError((e as Error).message);
          return false;
        }
      }}
    >
      <div className="field">
        <label htmlFor={fileId}>File (required)</label>
        <input id={fileId} type="file" className="input" onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setError('');
            const guess = f ? suggestCourseForFile(f.name, model.raw.courses) : null;
            if (guess && !courseId && courses.some((c) => c.value === guess)) {
              setCourseId(guess);
              setSuggested(true);
            }
          }} aria-invalid={error ? true : undefined} />
        <span className="hint">Up to 25 MB. Stored only on this device.</span>
        {error && <span className="field-error" role="alert">{error}</span>}
      </div>
      <div className="form-grid">
        <TextInput label="Title" value={title} onChange={setTitle} hint="Defaults to the file name." />
        <SelectInput label="Kind" value={kind} onChange={setKind} options={DOC_KINDS} />
        <SelectInput
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setSuggested(false);
          }}
          options={courses}
          emptyLabel="— No course —"
          hint={suggested ? 'Suggested from the file name — check it is right before uploading.' : undefined}
        />
      </div>
    </FormModal>
  );
}

/* ───────────────────────── Course colour & unit ───────────────────────── */

function CourseLookForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'courseLook' }>; onClose: () => void }) {
  const { model } = useDashboard();
  const toast = useToast();
  const c = model.raw.courses.find((x) => x.id === spec.id);
  const [color, setColor] = useState(c?.color ?? COURSE_COLORS[0].value);
  const [unit, setUnit] = useState(c?.currentUnit ?? '');
  if (!c) return null;
  return (
    <FormModal
      title={`${c.code} — colour & unit`}
      onClose={onClose}
      onSubmit={async () => {
        await setCourseLook(c.id, { color, currentUnit: unit.trim() || undefined });
        toast('Course updated.');
      }}
    >
      <ColorPicker value={color} onChange={setColor} />
      <TextInput label="Current unit or module" value={unit} onChange={setUnit} hint="Leave blank to show the week number from the term dates." />
    </FormModal>
  );
}

/* ───────────────────────── Routine editor ───────────────────────── */

function RoutineForm({ spec, onClose }: { spec: Extract<ModalSpec, { kind: 'routine' }>; onClose: () => void }) {
  const { model } = useDashboard();
  const toast = useToast();
  const r = spec.id ? model.raw.routines.find((x) => x.id === spec.id) : undefined;
  const [name, setName] = useState(r?.name ?? '');
  const [cadence, setCadence] = useState<'daily' | 'weekly'>(r?.cadence ?? (r?.kind === 'start_of_day' ? 'daily' : 'weekly'));
  const [steps, setSteps] = useState(r?.steps.map((s) => s.title).join('\n') ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <FormModal
        title={r ? 'Edit routine' : 'New routine'}
        onClose={onClose}
        extraActions={
          r && (
            <Button variant="ghost" style={{ marginRight: 'auto' }} onClick={() => setConfirm(true)}>
              <Trash2 size={16} aria-hidden /> Delete
            </Button>
          )
        }
        onSubmit={async () => {
          const errs: Record<string, string> = {};
          if (!name.trim()) errs.name = 'A name is needed.';
          if (!steps.trim()) errs.steps = 'Add at least one step.';
          setErrors(errs);
          if (Object.keys(errs).length) return false;
          await saveRoutine({ id: r?.id, name, cadence, stepsText: steps });
          toast('Routine saved.');
        }}
      >
        <TextInput label="Name" value={name} onChange={setName} required error={errors.name} />
        <Segmented legend="Repeats" name="cadence" value={cadence} onChange={setCadence} options={[{ value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }]} />
        <TextArea label="Steps" value={steps} onChange={setSteps} rows={6} required error={errors.steps} hint="One per line. Ticks already made on unchanged steps are kept." />
      </FormModal>
      <ConfirmDialog
        open={confirm}
        title="Delete this routine?"
        body={<p>“{r?.name}” and its check-in history will be removed. Pausing keeps everything if you might want it later.</p>}
        confirmLabel="Delete routine"
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          await deleteRecord('routineTemplates', r!.id);
          setConfirm(false);
          onClose();
          toast('Routine deleted.');
        }}
      />
    </>
  );
}

/* ───────────────────────── Router ───────────────────────── */

export function ActionModal({ spec, onClose }: { spec: ModalSpec; onClose: () => void }) {
  switch (spec.kind) {
    case 'course':
      return <CourseForm onClose={onClose} />;
    case 'assignment':
      return <AssignmentForm spec={spec} onClose={onClose} />;
    case 'event':
      return <EventForm spec={spec} onClose={onClose} />;
    case 'grade':
      return <GradeForm spec={spec} onClose={onClose} />;
    case 'study':
      return <StudyForm onClose={onClose} />;
    case 'notes':
      return <NotesForm onClose={onClose} />;
    case 'progress':
      return <ProgressForm spec={spec} onClose={onClose} />;
    case 'editAssignment':
      return <EditAssignmentForm spec={spec} onClose={onClose} />;
    case 'scheduleStudy':
      return <ScheduleStudyForm spec={spec} onClose={onClose} />;
    case 'upload':
      return <UploadForm onClose={onClose} />;
    case 'courseLook':
      return <CourseLookForm spec={spec} onClose={onClose} />;
    case 'routine':
      return <RoutineForm spec={spec} onClose={onClose} />;
    default:
      return null;
  }
}

