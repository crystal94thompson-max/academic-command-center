import { useState } from 'react';
import { ValidationError } from '../../db/assignmentActions';
import { logClinicalHours, saveClassSchedule, saveCommitment, saveRotation } from '../../db/calendarActions';
import type { ClassFormat, ClassSchedule, ClinicalRotation, PersonalSchedule, Recurrence, Weekday } from '../../db/schema';
import { dateKey } from '../../lib/academics';
import { classSessionCount, noClassDates } from '../../lib/calendar';
import { looksLikePatientInfo } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { useToast } from '../../state/Toast';
import { numOrNull } from '../dashboard/context';
import { FormModal } from '../dashboard/forms';
import { Notice, SelectInput, TextArea, TextInput } from '../ui';
import { DayPicker, ReminderPicker, useCourseOpts } from './bits';

export const MEETING_TYPES: { value: ClassSchedule['meetingType']; label: string }[] = [
  { value: 'lecture', label: 'Lecture' },
  { value: 'lab', label: 'Lab' },
  { value: 'seminar', label: 'Seminar' },
  { value: 'clinical', label: 'Clinical (class meeting)' },
  { value: 'online_live', label: 'Live online session' },
  { value: 'office_hours', label: 'Office hours' },
  { value: 'other', label: 'Other' },
];
export const CLASS_FORMATS: { value: ClassFormat; label: string }[] = [
  { value: 'in_person', label: 'In person' },
  { value: 'online_live', label: 'Online, live' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'asynchronous', label: 'Online, self-paced' },
];
const COMMITMENT_CATEGORIES: { value: PersonalSchedule['category']; label: string }[] = [
  { value: 'work', label: 'Work' },
  { value: 'military', label: 'Military' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'family', label: 'Family' },
  { value: 'exercise', label: 'Exercise' },
  { value: 'rest', label: 'Rest' },
  { value: 'commute', label: 'Commute' },
  { value: 'personal', label: 'Personal' },
  { value: 'other', label: 'Other' },
];
const FREQS: { value: Recurrence['frequency']; label: string }[] = [
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every other week' },
  { value: 'monthly', label: 'First week of each month' },
  { value: 'once', label: 'Once' },
];

const str = (n: number | null | undefined) => (n == null ? '' : String(n));
const firstErr = (e: Record<string, string>) => e;

/* ───────────────────────── Class schedule ───────────────────────── */

export function ClassScheduleForm({ data, id, courseId, onClose }: { data: ScheduleData; id?: string; courseId?: string; onClose: () => void }) {
  const toast = useToast();
  const cs = id ? data.classSchedules.find((c) => c.id === id) : undefined;
  const courseOpts = useCourseOpts(data);
  const [v, setV] = useState({
    courseId: cs?.courseId ?? courseId ?? '',
    meetingType: cs?.meetingType ?? 'lecture',
    format: cs?.format ?? 'in_person',
    frequency: cs?.recurrence.frequency ?? 'weekly',
    days: (cs?.recurrence.daysOfWeek ?? []) as Weekday[],
    startTime: cs?.recurrence.startTime ?? '',
    endTime: cs?.recurrence.endTime ?? '',
    startDate: cs?.recurrence.startDate ?? '',
    endDate: cs?.recurrence.endDate ?? '',
    instructorId: cs?.instructorId ?? '',
    building: cs?.building ?? '',
    room: cs?.room ?? (cs && !cs.building ? (cs.location ?? '') : ''),
    meetingUrl: cs?.meetingUrl ?? '',
    materials: cs?.materials ?? '',
    travel: str(cs?.travelMinutes),
    prep: str(cs?.prepMinutes),
    notes: cs?.notes ?? '',
    reminders: cs?.reminderOffsets ?? [],
    skipBreaks: cs ? cs.skipBreaks !== 0 : true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  const course = data.courses.find((c) => c.id === v.courseId);
  const term = data.terms.find((t) => t.id === course?.termId);
  const instructors = data.instructors.filter((i) => !course || !i.schoolId || i.schoolId === course.schoolId);
  const useTermDates = () => {
    const s = course?.startDate || term?.startDate || '';
    const e = course?.endDate || term?.endDate || '';
    setV((p) => ({ ...p, startDate: s, endDate: e }));
  };
  const recurrence: Recurrence = { frequency: v.frequency as Recurrence['frequency'], daysOfWeek: v.days, startTime: v.startTime, endTime: v.endTime, startDate: v.startDate, endDate: v.endDate || null };
  const preview = v.startDate && v.endDate && v.days.length && v.startTime && v.endTime ? classSessionCount({ recurrence, skipBreaks: v.skipBreaks ? 1 : 0 }, noClassDates(term ? [term] : [], data.events)) : null;

  return (
    <FormModal
      title={cs ? 'Edit class schedule' : 'Add a class schedule'}
      wide
      onClose={onClose}
      onSubmit={async () => {
        try {
          await saveClassSchedule(
            {
              courseId: v.courseId,
              meetingType: v.meetingType as ClassSchedule['meetingType'],
              format: v.format as ClassFormat,
              recurrence,
              instructorId: v.instructorId || null,
              building: v.building,
              room: v.room,
              meetingUrl: v.meetingUrl,
              materials: v.materials,
              travelMinutes: numOrNull(v.travel),
              prepMinutes: numOrNull(v.prep),
              notes: v.notes,
              reminderOffsets: v.reminders,
              skipBreaks: v.skipBreaks,
            },
            cs?.id,
          );
          toast(cs ? 'Class schedule saved.' : `Added the ${course?.code ?? ''} schedule. Sessions now show on your calendar.`);
        } catch (err) {
          if (err instanceof ValidationError) {
            setErrors(firstErr(err.fields));
            return false;
          }
          throw err;
        }
      }}
    >
      <div className="form-grid">
        <SelectInput label="Course" value={v.courseId} onChange={set('courseId')} options={courseOpts} emptyLabel="Choose a course" required error={errors.courseId} />
        <SelectInput label="Meeting type" value={v.meetingType} onChange={(x) => set('meetingType')(x as ClassSchedule['meetingType'])} options={MEETING_TYPES} />
        <SelectInput label="Format" value={v.format} onChange={(x) => set('format')(x as ClassFormat)} options={CLASS_FORMATS} />
        {instructors.length > 0 && <SelectInput label="Instructor" value={v.instructorId} onChange={set('instructorId')} options={instructors.map((i) => ({ value: i.id, label: i.name }))} emptyLabel="— Not set —" />}
      </div>
      <fieldset className="fieldset">
        <legend>When</legend>
        <DayPicker value={v.days} onChange={set('days')} error={errors.days} />
        <div className="form-grid">
          <SelectInput label="Repeats" value={v.frequency} onChange={(x) => set('frequency')(x as Recurrence['frequency'])} options={FREQS.filter((f) => f.value !== 'once')} />
          <TextInput label="Starts" type="time" value={v.startTime} onChange={set('startTime')} required error={errors.startTime} />
          <TextInput label="Ends" type="time" value={v.endTime} onChange={set('endTime')} required error={errors.endTime} />
        </div>
        <div className="form-grid">
          <TextInput label="First class" type="date" value={v.startDate} onChange={set('startDate')} required error={errors.startDate} />
          <TextInput label="Last class" type="date" value={v.endDate} onChange={set('endDate')} error={errors.endDate} hint="Leave empty to keep going." />
        </div>
        {(term || course?.startDate) && (
          <button type="button" className="link-btn small" onClick={useTermDates}>
            Use {course?.startDate ? 'the course' : `${term!.name}`} dates ({course?.startDate || term?.startDate} to {course?.endDate || term?.endDate || 'open-ended'})
          </button>
        )}
        <label className="check">
          <input type="checkbox" checked={v.skipBreaks} onChange={(e) => set('skipBreaks')(e.target.checked)} /> No class on breaks and school holidays
        </label>
        {preview && (
          <p className="small" role="status">
            {preview.total} session{preview.total === 1 ? '' : 's'} between {v.startDate} and {v.endDate}
            {preview.skipped ? `, skipping ${preview.skipped} on breaks or holidays` : ''}.
          </p>
        )}
      </fieldset>
      <div className="form-grid">
        <TextInput label="Building" value={v.building} onChange={set('building')} />
        <TextInput label="Room" value={v.room} onChange={set('room')} />
        <TextInput label="Online link" type="url" value={v.meetingUrl} onChange={set('meetingUrl')} placeholder="https://" error={errors.meetingUrl} />
        <TextInput label="Travel time (min)" type="number" min={0} max={600} value={v.travel} onChange={set('travel')} error={errors.travelMinutes} hint="Used to warn about tight gaps." />
        <TextInput label="Prep time (min)" type="number" min={0} max={600} value={v.prep} onChange={set('prep')} error={errors.prepMinutes} />
      </div>
      <TextArea label="Required materials" value={v.materials} onChange={set('materials')} rows={2} />
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
      <ReminderPicker value={v.reminders} onChange={set('reminders')} />
    </FormModal>
  );
}

/* ───────────────────────── Personal commitments ───────────────────────── */

export function CommitmentForm({ data, id, onClose }: { data: ScheduleData; id?: string; onClose: () => void }) {
  const toast = useToast();
  const p0 = id ? data.personalSchedules.find((p) => p.id === id) : undefined;
  const [v, setV] = useState({
    title: p0?.title ?? '',
    category: p0?.category ?? 'work',
    flexibility: p0?.flexibility ?? 'fixed',
    frequency: p0?.recurrence.frequency ?? 'weekly',
    days: (p0?.recurrence.daysOfWeek ?? []) as Weekday[],
    startTime: p0?.recurrence.startTime ?? '',
    endTime: p0?.recurrence.endTime ?? '',
    startDate: p0?.recurrence.startDate ?? dateKey(new Date()),
    endDate: p0?.recurrence.endDate ?? '',
    location: p0?.location ?? '',
    notes: p0?.notes ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  return (
    <FormModal
      title={p0 ? 'Edit commitment' : 'Add a repeating commitment'}
      wide
      onClose={onClose}
      onSubmit={async () => {
        try {
          await saveCommitment(
            {
              title: v.title,
              category: v.category as PersonalSchedule['category'],
              flexibility: v.flexibility as PersonalSchedule['flexibility'],
              recurrence: { frequency: v.frequency as Recurrence['frequency'], daysOfWeek: v.days, startTime: v.startTime, endTime: v.endTime, startDate: v.startDate, endDate: v.endDate || null },
              location: v.location,
              notes: v.notes,
            },
            p0?.id,
          );
          toast(p0 ? 'Commitment saved.' : `Added “${v.title}”.`);
        } catch (err) {
          if (err instanceof ValidationError) {
            setErrors(err.fields);
            return false;
          }
          throw err;
        }
      }}
    >
      <div className="form-grid">
        <TextInput label="Name" value={v.title} onChange={set('title')} required error={errors.title} autoFocus placeholder="e.g. Hospital shift" />
        <SelectInput label="Kind" value={v.category} onChange={(x) => set('category')(x as PersonalSchedule['category'])} options={COMMITMENT_CATEGORIES} />
        <SelectInput
          label="Can it move?"
          value={v.flexibility}
          onChange={(x) => set('flexibility')(x as PersonalSchedule['flexibility'])}
          options={[
            { value: 'fixed', label: 'Fixed — never suggest moving it' },
            { value: 'flexible', label: 'Flexible' },
          ]}
        />
      </div>
      <DayPicker value={v.days} onChange={set('days')} error={errors.days} />
      <div className="form-grid">
        <SelectInput label="Repeats" value={v.frequency} onChange={(x) => set('frequency')(x as Recurrence['frequency'])} options={FREQS} />
        <TextInput label="Starts" type="time" value={v.startTime} onChange={set('startTime')} required error={errors.startTime} />
        <TextInput label="Ends" type="time" value={v.endTime} onChange={set('endTime')} required error={errors.endTime} hint="An earlier end time means it ends the next day (overnight)." />
        <TextInput label="From" type="date" value={v.startDate} onChange={set('startDate')} required error={errors.startDate} />
        <TextInput label="Until" type="date" value={v.endDate} onChange={set('endDate')} error={errors.endDate} hint="Leave empty to keep going." />
        <TextInput label="Location" value={v.location} onChange={set('location')} />
      </div>
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
    </FormModal>
  );
}

/* ───────────────────────── Clinical rotations ───────────────────────── */

const PATIENT_NOTICE = 'Never record patient names, initials, dates of birth, room or bed numbers, or record numbers here.';

export function RotationForm({ data, id, onClose }: { data: ScheduleData; id?: string; onClose: () => void }) {
  const toast = useToast();
  const r = id ? data.rotations.find((x) => x.id === id) : undefined;
  const courseOpts = useCourseOpts(data);
  const [v, setV] = useState({
    title: r?.title ?? '',
    facility: r?.facility ?? '',
    unit: r?.unit ?? '',
    specialty: r?.specialty ?? '',
    clinicalInstructor: r?.clinicalInstructor ?? '',
    instructorContact: r?.instructorContact ?? '',
    address: r?.address ?? '',
    courseId: r?.courseId ?? '',
    days: (r?.schedule.daysOfWeek ?? []) as Weekday[],
    frequency: r?.schedule.frequency ?? 'weekly',
    startTime: r?.schedule.startTime ?? '',
    endTime: r?.schedule.endTime ?? '',
    startDate: r?.schedule.startDate ?? '',
    endDate: r?.schedule.endDate ?? '',
    arrivalTime: r?.arrivalTime ?? '',
    requiredHours: str(r?.requiredHours),
    travel: str(r?.travelMinutes),
    prepRequirements: r?.prepRequirements ?? '',
    documentation: r?.documentation ?? '',
    postClinical: r?.postClinical ?? '',
    notes: r?.notes ?? '',
    reminders: r?.reminderOffsets ?? [],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  const flagged = Object.keys(errors).some((k) => errors[k].includes('patient information'));
  const course = data.courses.find((c) => c.id === v.courseId);
  return (
    <FormModal
      title={r ? 'Edit clinical rotation' : 'Add a clinical rotation'}
      wide
      onClose={onClose}
      onSubmit={async () => {
        try {
          const input: Omit<ClinicalRotation, keyof import('../../db/schema').BaseRecord> = {
            title: v.title,
            facility: v.facility,
            unit: v.unit.trim() || undefined,
            specialty: v.specialty.trim() || undefined,
            clinicalInstructor: v.clinicalInstructor.trim() || undefined,
            instructorContact: v.instructorContact.trim() || undefined,
            address: v.address.trim() || undefined,
            courseId: v.courseId || null,
            termId: course?.termId ?? null,
            schedule: { frequency: v.frequency as Recurrence['frequency'], daysOfWeek: v.days, startTime: v.startTime, endTime: v.endTime, startDate: v.startDate, endDate: v.endDate || null },
            arrivalTime: v.arrivalTime || null,
            requiredHours: numOrNull(v.requiredHours),
            travelMinutes: numOrNull(v.travel),
            prepRequirements: v.prepRequirements.trim() || undefined,
            documentation: v.documentation.trim() || undefined,
            postClinical: v.postClinical.trim() || undefined,
            notes: v.notes.trim() || undefined,
            reminderOffsets: v.reminders,
          };
          await saveRotation(input, r?.id, { confirmedNoPatientInfo: confirmed });
          toast(r ? 'Rotation saved.' : `Added ${v.title}. Shifts now show on your calendar.`);
        } catch (err) {
          if (err instanceof ValidationError) {
            setErrors(err.fields);
            return false;
          }
          throw err;
        }
      }}
    >
      <Notice tone="rose">{PATIENT_NOTICE}</Notice>
      <div className="form-grid">
        <TextInput label="Rotation name" value={v.title} onChange={set('title')} required error={errors.title} autoFocus placeholder="e.g. Med-surg rotation" />
        <TextInput label="Facility" value={v.facility} onChange={set('facility')} required error={errors.facility} />
        <TextInput label="Unit" value={v.unit} onChange={set('unit')} error={errors.unit} />
        <TextInput label="Specialty" value={v.specialty} onChange={set('specialty')} error={errors.specialty} />
        <SelectInput label="Course" value={v.courseId} onChange={set('courseId')} options={courseOpts} emptyLabel="— Not linked —" />
        <TextInput label="Clinical instructor" value={v.clinicalInstructor} onChange={set('clinicalInstructor')} />
        <TextInput label="Instructor contact" value={v.instructorContact} onChange={set('instructorContact')} />
        <TextInput label="Address" value={v.address} onChange={set('address')} />
      </div>
      <fieldset className="fieldset">
        <legend>Shifts</legend>
        <DayPicker value={v.days} onChange={set('days')} error={errors.days} />
        <div className="form-grid">
          <SelectInput label="Repeats" value={v.frequency} onChange={(x) => set('frequency')(x as Recurrence['frequency'])} options={FREQS} />
          <TextInput label="Shift starts" type="time" value={v.startTime} onChange={set('startTime')} required error={errors.startTime} />
          <TextInput label="Shift ends" type="time" value={v.endTime} onChange={set('endTime')} required error={errors.endTime} />
          <TextInput label="Arrive by" type="time" value={v.arrivalTime} onChange={set('arrivalTime')} error={errors.arrivalTime} />
          <TextInput label="First shift" type="date" value={v.startDate} onChange={set('startDate')} required error={errors.startDate} />
          <TextInput label="Last shift" type="date" value={v.endDate} onChange={set('endDate')} required error={errors.endDate} />
          <TextInput label="Required hours" type="number" min={0} value={v.requiredHours} onChange={set('requiredHours')} error={errors.requiredHours} hint="From your program, if it sets one." />
          <TextInput label="Travel time (min)" type="number" min={0} value={v.travel} onChange={set('travel')} error={errors.travelMinutes} />
        </div>
      </fieldset>
      <TextArea label="Prep requirements" value={v.prepRequirements} onChange={set('prepRequirements')} rows={2} error={errors.prepRequirements} />
      <TextArea label="Required documentation" value={v.documentation} onChange={set('documentation')} rows={2} error={errors.documentation} />
      <TextArea label="Post-clinical assignments" value={v.postClinical} onChange={set('postClinical')} rows={2} error={errors.postClinical} hint="To track one with a due date, add it as an assignment too." />
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} error={errors.notes} />
      <ReminderPicker value={v.reminders} onChange={set('reminders')} />
      {flagged && (
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I checked: none of this is patient information
        </label>
      )}
    </FormModal>
  );
}

export function LogHoursForm({ data, rotationId, date, onClose }: { data: ScheduleData; rotationId: string; date?: string; onClose: () => void }) {
  const toast = useToast();
  const r = data.rotations.find((x) => x.id === rotationId);
  const shiftHours = r ? Math.round(((Number(r.schedule.endTime.slice(0, 2)) * 60 + Number(r.schedule.endTime.slice(3)) - Number(r.schedule.startTime.slice(0, 2)) * 60 - Number(r.schedule.startTime.slice(3)) + 1440) % 1440) / 15) / 4 : null;
  const [v, setV] = useState({ date: date ?? dateKey(new Date()), hours: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const warn = v.note ? looksLikePatientInfo(v.note) : null;
  return (
    <FormModal
      title={`Log clinical hours${r ? ` — ${r.title}` : ''}`}
      onClose={onClose}
      submitLabel="Log hours"
      onSubmit={async () => {
        try {
          await logClinicalHours({ rotationId, date: v.date, hours: Number(v.hours), note: v.note }, { confirmedNoPatientInfo: confirmed });
          toast(`Logged ${v.hours} hours.`);
        } catch (err) {
          if (err instanceof ValidationError) {
            setErrors(err.fields);
            return false;
          }
          throw err;
        }
      }}
    >
      <p className="small muted">Completed hours are kept separately from scheduled shifts, so only what you record here counts as done.</p>
      <div className="form-grid">
        <TextInput label="Date" type="date" value={v.date} onChange={(x) => setV((p) => ({ ...p, date: x }))} required error={errors.date} />
        <TextInput label="Hours completed" type="number" min={0.25} max={24} step={0.25} value={v.hours} onChange={(x) => setV((p) => ({ ...p, hours: x }))} required error={errors.hours} hint={shiftHours ? `A scheduled shift is ${shiftHours} hours.` : undefined} />
      </div>
      <TextArea label="Reflection (optional)" value={v.note} onChange={(x) => setV((p) => ({ ...p, note: x }))} rows={3} error={errors.note} hint={PATIENT_NOTICE} />
      {(warn || errors.note) && (
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I checked: this is not patient information
        </label>
      )}
    </FormModal>
  );
}
