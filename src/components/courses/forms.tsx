import { Download, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { db } from '../../db/database';
import { IMPORTANT_TABLES } from '../../db/relations';
import { MAX_UPLOAD_BYTES, uploadDocument } from '../../db/actions';
import {
  finishCourse,
  parseTags,
  repeatCourse,
  saveAchievement,
  saveCategories,
  saveCourse,
  saveInstructor,
  saveItem,
  savePolicy,
  saveProgram,
  saveSchool,
  saveTerm,
  saveUnit,
  suggestCourseForFile,
  updateDocument,
  validateCourse,
  validateTerm,
} from '../../db/courseActions';
import { archiveRecord, createRecord, deleteRecord, describeImpact, getImpact, restoreRecord, updateRecord } from '../../db/repository';
import { TABLE_LABELS, type DocumentKind, type EntityTable, type GradeScaleRow, type ID, type TermBreak, type Textbook } from '../../db/schema';
import { useDraft } from '../../hooks/useDraft';
import { courseStanding, findDuplicateExam, sortUnits, unitName } from '../../lib/courses';
import { useToast } from '../../state/Toast';
import { ColorPicker, FormModal } from '../dashboard/forms';
import { COURSE_COLORS, numOrNull, splitISO, toISO } from '../dashboard/context';
import { Badge, Button, ConfirmDialog, Modal, Notice, Segmented, SelectInput, TextArea, TextInput } from '../ui';
import { useCourseUI, type CourseModalSpec } from './context';
import {
  CONTACT_PREFS,
  COURSE_ICONS,
  COURSE_STATUS,
  courseName,
  DEGREE_TYPES,
  DELIVERY,
  DOC_KINDS,
  ENROLLMENT,
  ITEM_KINDS,
  LMS,
  PROGRAM_STATUS,
  SCHOOL_KINDS,
  TERM_STATUS,
  TERM_TYPES,
  UNIT_LABELS,
} from './labels';
import { SyllabusImport } from './SyllabusImport';

/* ───────────────────────── shared ───────────────────────── */

function useForm<T extends Record<string, unknown>>(key: string, init: T) {
  const d = useDraft<T>(key, init);
  const set = (k: keyof T) => (x: unknown) => d.setValue((p) => ({ ...p, [k]: x }));
  return { ...d, v: d.value, set };
}

const str = (x: unknown) => (x == null ? '' : String(x));

/** Delete with an impact preview; important records need the word typed. */
export function useConfirmDelete() {
  const toast = useToast();
  const [pending, setPending] = useState<{ table: EntityTable; id: ID; name: string; details: string[]; heavy: boolean; after?: () => void } | null>(null);
  const ask = async (table: EntityTable, id: ID, name: string, after?: () => void) => {
    const impact = await getImpact(table, id);
    const n = Object.values(impact.cascade).reduce((s, ids) => s + (ids?.length ?? 0), 0) - 1;
    setPending({ table, id, name, details: describeImpact(table, impact), heavy: IMPORTANT_TABLES.includes(table) && n > 0, after });
  };
  const element = (
    <ConfirmDialog
      open={!!pending}
      title={`Delete this ${pending ? TABLE_LABELS[pending.table].one : ''}?`}
      body={
        pending && (
          <p>
            “{pending.name}” will be permanently removed. <strong>Archive</strong> keeps it out of the way without losing anything.
          </p>
        )
      }
      details={pending?.details}
      requireText={pending?.heavy ? 'delete' : undefined}
      confirmLabel="Delete permanently"
      onCancel={() => setPending(null)}
      onConfirm={async () => {
        const p = pending!;
        await deleteRecord(p.table, p.id);
        setPending(null);
        toast(`Deleted “${p.name}”.`);
        p.after?.();
      }}
    />
  );
  return { ask, element };
}

export function useArchive() {
  const toast = useToast();
  return async (table: EntityTable, id: ID, name: string) => {
    await archiveRecord(table, id);
    toast(`Archived “${name}”. Everything linked to it is kept.`, { label: 'Undo', run: () => restoreRecord(table, id) });
  };
}

function DeleteButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button variant="ghost" onClick={onClick} aria-label={label}>
      <Trash2 size={16} aria-hidden /> Delete
    </Button>
  );
}

/* ───────────────────────── Schools & programs ───────────────────────── */

function SchoolForm({ id, onClose }: { id?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const s = data.schools.find((x) => x.id === id);
  const { v, set, restored, reset } = useForm(`cm.school.${id ?? 'new'}`, {
    name: str(s?.name),
    shortName: str(s?.shortName),
    kind: str(s?.kind ?? 'university'),
    enrollmentStatus: str(s?.enrollmentStatus ?? 'enrolled'),
    studentId: str(s?.studentId),
    portalUrl: str(s?.portalUrl),
    lms: str(s?.lmsProvider ?? (s?.lmsName ? 'other' : '')),
    lmsName: str(s?.lmsName),
    advisorName: str(s?.advisorName),
    advisorEmail: str(s?.advisorEmail),
    advisorPhone: str(s?.advisorPhone),
    advisorContact: str(s?.advisorContact),
    notes: str(s?.notes),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  return (
    <FormModal
      title={s ? `Edit ${s.name}` : 'Add a school'}
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        if (!v.name.trim()) {
          setErr({ name: 'A school name is needed.' });
          return false;
        }
        await saveSchool(
          {
            ...v,
            kind: v.kind as never,
            enrollmentStatus: v.enrollmentStatus as never,
            lmsProvider: v.lms && v.lms !== 'other' ? (v.lms as never) : null,
            lmsName: v.lms === 'other' ? v.lmsName : '',
          },
          id,
        );
        await reset();
        toast(s ? 'School saved.' : `Added ${v.name}.`);
      }}
    >
      <p className="small muted">Only the name is needed. Add the rest whenever you have it — your typing is kept if you close this.</p>
      <div className="form-grid">
        <TextInput label="School name" value={v.name} onChange={set('name')} required error={err.name} autoFocus />
        <TextInput label="Short name" value={v.shortName} onChange={set('shortName')} hint="e.g. RCC" />
        <SelectInput label="Type of school" value={v.kind} onChange={set('kind')} options={SCHOOL_KINDS} />
        <SelectInput label="Enrollment status" value={v.enrollmentStatus} onChange={set('enrollmentStatus')} options={ENROLLMENT} />
        <TextInput label="Student ID" value={v.studentId} onChange={set('studentId')} hint="Stored only on this device." />
        <TextInput label="Student portal link" type="url" value={v.portalUrl} onChange={set('portalUrl')} placeholder="https://" />
        <SelectInput label="Learning platform" value={v.lms} onChange={set('lms')} options={[...LMS, { value: 'other', label: 'Other…' }]} emptyLabel="Not sure / none" hint="Connections are not active yet." />
        {v.lms === 'other' && <TextInput label="Platform name" value={v.lmsName} onChange={set('lmsName')} placeholder="e.g. Moodle" />}
      </div>
      <fieldset className="fieldset">
        <legend>Academic advisor</legend>
        <div className="form-grid">
          <TextInput label="Advisor name" value={v.advisorName} onChange={set('advisorName')} />
          <TextInput label="Advisor email" type="email" value={v.advisorEmail} onChange={set('advisorEmail')} />
          <TextInput label="Advisor phone" value={v.advisorPhone} onChange={set('advisorPhone')} />
          <TextInput label="Other contact details" value={v.advisorContact} onChange={set('advisorContact')} hint="Booking link, office, hours…" />
        </div>
      </fieldset>
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={3} />
    </FormModal>
  );
}

function ProgramForm({ id, schoolId, onClose }: { id?: ID; schoolId?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const p = data.programs.find((x) => x.id === id);
  const schools = data.schools.filter((x) => x.archived === 0);
  const { v, set, restored, reset } = useForm(`cm.program.${id ?? 'new'}`, {
    schoolId: str(p?.schoolId ?? schoolId ?? schools[0]?.id),
    name: str(p?.name),
    degreeType: str(p?.degreeType ?? 'bachelor'),
    structure: str(p?.structure ?? 'credit_hour'),
    creditsRequired: str(p?.creditsRequired),
    catalogYear: str(p?.catalogYear),
    status: str(p?.status ?? 'active'),
    notes: str(p?.notes),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  return (
    <FormModal
      title={p ? `Edit ${p.name}` : 'Add a program'}
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const e: Record<string, string> = {};
        if (!v.schoolId) e.schoolId = 'Choose the school.';
        if (!v.name.trim()) e.name = 'Name the program.';
        setErr(e);
        if (Object.keys(e).length) return false;
        await saveProgram({ ...v, degreeType: v.degreeType as never, structure: v.structure as never, status: v.status as never, creditsRequired: numOrNull(v.creditsRequired) }, id);
        await reset();
        toast('Program saved.');
      }}
    >
      <div className="form-grid">
        <SelectInput label="School" value={v.schoolId} onChange={set('schoolId')} options={schools.map((x) => ({ value: x.id, label: x.name }))} required error={err.schoolId} />
        <TextInput label="Program name" value={v.name} onChange={set('name')} required error={err.name} placeholder="e.g. B.S. Nursing" />
        <SelectInput label="Kind of program" value={v.degreeType} onChange={set('degreeType')} options={DEGREE_TYPES} />
        <SelectInput
          label="Structure"
          value={v.structure}
          onChange={set('structure')}
          options={[
            { value: 'credit_hour', label: 'Credit hours (traditional)' },
            { value: 'competency_based', label: 'Competency-based' },
          ]}
        />
        <TextInput label="Credits required" type="number" value={v.creditsRequired} onChange={set('creditsRequired')} min={0} />
        <TextInput label="Catalog year" value={v.catalogYear} onChange={set('catalogYear')} placeholder="e.g. 2026–2027" />
        <SelectInput label="Status" value={v.status} onChange={set('status')} options={PROGRAM_STATUS} />
      </div>
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
    </FormModal>
  );
}

/* ───────────────────────── Terms ───────────────────────── */

function TermForm({ id, schoolId, onClose }: { id?: ID; schoolId?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const t = data.terms.find((x) => x.id === id);
  const schools = data.schools.filter((x) => x.archived === 0);
  const { v, set, setValue, restored, reset } = useForm(`cm.term.${id ?? 'new'}`, {
    schoolId: str(t?.schoolId ?? schoolId ?? schools[0]?.id),
    programId: str(t?.programId),
    name: str(t?.name),
    termType: str(t?.termType ?? 'semester'),
    academicYear: str(t?.academicYear),
    startDate: str(t?.startDate),
    endDate: str(t?.endDate),
    registrationOpens: str(t?.registrationOpens),
    registrationCloses: str(t?.registrationCloses),
    tuitionDeadline: str(t?.tuitionDeadline),
    withdrawalDeadline: str(t?.withdrawalDeadline),
    addDropDeadline: str(t?.addDropDeadline),
    status: str(t?.status ?? 'current'),
    notes: str(t?.notes),
    breaks: (t?.breaks ?? []) as TermBreak[],
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const programs = data.programs.filter((p) => p.archived === 0 && p.schoolId === v.schoolId);
  const openEnded = v.termType === 'rolling' || v.termType === 'self_paced';
  const setBreak = (i: number, patch: Partial<TermBreak>) => setValue((p) => ({ ...p, breaks: p.breaks.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
  return (
    <FormModal
      title={t ? `Edit ${t.name}` : 'Add a term'}
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const e = validateTerm({ ...v, termType: v.termType as never });
        setErr(e);
        if (Object.keys(e).length) return false;
        await saveTerm({ ...v, termType: v.termType as never, status: v.status as never, programId: v.programId || null }, id);
        await reset();
        toast(t ? 'Term saved.' : `Added ${v.name}.`);
      }}
    >
      <div className="form-grid">
        <SelectInput label="School" value={v.schoolId} onChange={(x) => setValue((p) => ({ ...p, schoolId: x, programId: '' }))} options={schools.map((x) => ({ value: x.id, label: x.name }))} required error={err.schoolId} />
        <TextInput label="Term name" value={v.name} onChange={set('name')} required error={err.name} placeholder="e.g. Spring 2027" />
        <SelectInput label="Kind of term" value={v.termType} onChange={set('termType')} options={TERM_TYPES} />
        <TextInput label="Academic year" value={v.academicYear} onChange={set('academicYear')} placeholder="e.g. 2026–2027" />
        <TextInput label="First day" type="date" value={v.startDate} onChange={set('startDate')} required error={err.startDate} />
        <TextInput label={openEnded ? 'Last day (optional)' : 'Last day'} type="date" value={v.endDate} onChange={set('endDate')} required={!openEnded} error={err.endDate} hint={openEnded ? 'Leave empty if there is no fixed end.' : undefined} />
        <SelectInput label="Status" value={v.status} onChange={set('status')} options={TERM_STATUS} />
        {programs.length > 0 && <SelectInput label="Program" value={v.programId} onChange={set('programId')} options={programs.map((p) => ({ value: p.id, label: p.name }))} emptyLabel="None" />}
      </div>
      <fieldset className="fieldset">
        <legend>Important dates (optional)</legend>
        <div className="form-grid">
          <TextInput label="Registration opens" type="date" value={v.registrationOpens} onChange={set('registrationOpens')} />
          <TextInput label="Registration closes" type="date" value={v.registrationCloses} onChange={set('registrationCloses')} />
          <TextInput label="Tuition due" type="date" value={v.tuitionDeadline} onChange={set('tuitionDeadline')} />
          <TextInput label="Last day to withdraw" type="date" value={v.withdrawalDeadline} onChange={set('withdrawalDeadline')} />
          <TextInput label="Add/drop deadline" type="date" value={v.addDropDeadline} onChange={set('addDropDeadline')} />
        </div>
        <p className="small muted">These show on your dashboard schedule and the Academic Calendar on the day.</p>
      </fieldset>
      <fieldset className="fieldset">
        <legend>Breaks</legend>
        {err.breaks && (
          <p className="field-error" role="alert">
            {err.breaks}
          </p>
        )}
        {v.breaks.length === 0 && <p className="small muted">No breaks added.</p>}
        {v.breaks.map((b, i) => (
          <div key={i} className="row-editor">
            <TextInput label={`Break ${i + 1} name`} value={b.name} onChange={(x) => setBreak(i, { name: x })} placeholder="e.g. Spring break" />
            <TextInput label="From" type="date" value={b.startDate} onChange={(x) => setBreak(i, { startDate: x })} />
            <TextInput label="To" type="date" value={b.endDate} onChange={(x) => setBreak(i, { endDate: x })} />
            <Button size="sm" variant="ghost" aria-label={`Remove break ${i + 1}`} onClick={() => setValue((p) => ({ ...p, breaks: p.breaks.filter((_, j) => j !== i) }))}>
              <X size={16} aria-hidden /> Remove
            </Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => setValue((p) => ({ ...p, breaks: [...p.breaks, { id: '', name: '', startDate: '', endDate: '' }] }))}>
          <Plus size={16} aria-hidden /> Add a break
        </Button>
      </fieldset>
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
    </FormModal>
  );
}

/* ───────────────────────── Instructors ───────────────────────── */

function InstructorForm({ id, onClose }: { id?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const ins = data.instructors.find((x) => x.id === id);
  const { v, set, restored, reset } = useForm(`cm.instructor.${id ?? 'new'}`, {
    name: str(ins?.name),
    title: str(ins?.title),
    schoolId: str(ins?.schoolId),
    email: str(ins?.email),
    phone: str(ins?.phone),
    officeLocation: str(ins?.officeLocation),
    officeHours: str(ins?.officeHours),
    preferredContact: str(ins?.preferredContact),
    links: (ins?.links ?? []).map((l) => `${l.label} | ${l.url}`).join('\n'),
    notes: str(ins?.notes),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  return (
    <FormModal
      title={ins ? `Edit ${ins.name}` : 'Add an instructor'}
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        if (!v.name.trim()) {
          setErr({ name: 'A name is needed.' });
          return false;
        }
        const links = v.links
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => {
            const [a, b] = l.split('|').map((x) => x.trim());
            return b ? { label: a, url: b } : { label: a, url: a };
          });
        await saveInstructor({ ...v, schoolId: v.schoolId || null, preferredContact: (v.preferredContact || undefined) as never, links }, id);
        await reset();
        toast('Instructor saved.');
      }}
    >
      <div className="form-grid">
        <TextInput label="Name" value={v.name} onChange={set('name')} required error={err.name} autoFocus />
        <TextInput label="Title" value={v.title} onChange={set('title')} placeholder="e.g. Professor, Clinical instructor" />
        <SelectInput label="School" value={v.schoolId} onChange={set('schoolId')} options={data.schools.filter((s) => s.archived === 0).map((s) => ({ value: s.id, label: s.name }))} emptyLabel="Not set" />
        <TextInput label="Email" type="email" value={v.email} onChange={set('email')} />
        <TextInput label="Phone" value={v.phone} onChange={set('phone')} />
        <TextInput label="Office" value={v.officeLocation} onChange={set('officeLocation')} />
        <TextInput label="Office hours" value={v.officeHours} onChange={set('officeHours')} placeholder="e.g. Tue 2–4 PM" />
        <SelectInput label="Best way to reach them" value={v.preferredContact} onChange={set('preferredContact')} options={CONTACT_PREFS} emptyLabel="Not sure" />
      </div>
      <TextArea label="Contact links" value={v.links} onChange={set('links')} rows={2} hint="One per line, e.g. “Book a meeting | https://…”" />
      <TextArea label="Personal notes" value={v.notes} onChange={set('notes')} rows={2} />
    </FormModal>
  );
}

/* ───────────────────────── Course details ───────────────────────── */

export function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const name = useId();
  return (
    <fieldset className="fieldset">
      <legend>Course icon</legend>
      <div className="icon-picker">
        {Object.entries(COURSE_ICONS).map(([key, { icon: I, name: label }]) => (
          <label key={key} className="icon-choice" title={label}>
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
            <I size={20} aria-hidden />
            <span className="sr-only">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function CourseDetailsForm({ id, onClose }: { id: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const c = data.courses.find((x) => x.id === id)!;
  const { v, set, setValue, restored, reset } = useForm(`cm.course.${id}`, {
    schoolId: c.schoolId,
    termId: str(c.termId),
    code: c.code,
    title: c.title,
    section: str(c.section),
    credits: str(c.credits),
    deliveryMode: c.deliveryMode,
    status: c.status,
    startDate: str(c.startDate),
    endDate: str(c.endDate),
    lmsUrl: str(c.lmsUrl),
    instructorId: str(c.instructorId),
    instructorName: '',
    targetGrade: str(c.targetGrade),
    unitLabel: str(c.unitLabel ?? 'week'),
    description: str(c.description),
    objectives: str(c.objectives),
    color: c.color ?? COURSE_COLORS[0].value,
    icon: c.icon ?? 'book',
    notes: str(c.notes),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const terms = data.terms.filter((t) => t.archived === 0 && t.schoolId === v.schoolId);
  const instructors = data.instructors.filter((i) => i.archived === 0);
  return (
    <FormModal
      title={`Edit ${courseName(c)}`}
      wide
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        const e = validateCourse(v);
        setErr(e);
        if (Object.keys(e).length) return false;
        await saveCourse(
          {
            ...v,
            termId: v.termId || null,
            credits: numOrNull(v.credits),
            deliveryMode: v.deliveryMode,
            status: v.status,
            unitLabel: v.unitLabel as never,
            instructorId: v.instructorId === '__new' ? null : v.instructorId || null,
            instructorName: v.instructorId === '__new' ? v.instructorName : '',
            textbooks: c.textbooks,
            repeatOfCourseId: c.repeatOfCourseId,
          },
          id,
        );
        await reset();
        toast('Course saved.');
      }}
    >
      <div className="form-grid">
        <SelectInput label="School" value={v.schoolId} onChange={(x) => setValue((p) => ({ ...p, schoolId: x, termId: '' }))} options={data.schools.filter((s) => s.archived === 0).map((s) => ({ value: s.id, label: s.name }))} required error={err.schoolId} />
        <SelectInput label="Term" value={v.termId} onChange={set('termId')} options={terms.map((t) => ({ value: t.id, label: t.name }))} emptyLabel="No term (self-paced)" />
        <TextInput label="Course code" value={v.code} onChange={set('code')} />
        <TextInput label="Course name" value={v.title} onChange={set('title')} error={err.title} />
        <TextInput label="Section" value={v.section} onChange={set('section')} />
        <TextInput label="Credit hours" type="number" value={v.credits} onChange={set('credits')} min={0} step={0.5} />
        <SelectInput label="Format" value={v.deliveryMode} onChange={set('deliveryMode')} options={DELIVERY} />
        <SelectInput label="Status" value={v.status} onChange={set('status')} options={COURSE_STATUS} />
        <TextInput label="Course starts" type="date" value={v.startDate} onChange={set('startDate')} hint="Leave empty to use the term dates." />
        <TextInput label="Course ends" type="date" value={v.endDate} onChange={set('endDate')} error={err.endDate} />
        <TextInput label="Course portal link" type="url" value={v.lmsUrl} onChange={set('lmsUrl')} placeholder="https://" />
        <SelectInput
          label="Instructor"
          value={v.instructorId}
          onChange={set('instructorId')}
          options={[...instructors.map((i) => ({ value: i.id, label: i.name })), { value: '__new', label: 'Someone new…' }]}
          emptyLabel="Not set"
        />
        {v.instructorId === '__new' && <TextInput label="New instructor’s name" value={v.instructorName} onChange={set('instructorName')} hint="If they are already in your directory, that entry is reused." />}
        <TextInput label="Target grade" value={v.targetGrade} onChange={set('targetGrade')} placeholder="e.g. B+ or 85" hint="Letters are read through this course’s own grading scale." />
        <SelectInput label="This course is divided into" value={v.unitLabel} onChange={set('unitLabel')} options={UNIT_LABELS} />
      </div>
      <TextArea label="Course description" value={v.description} onChange={set('description')} rows={3} />
      <TextArea label="Learning objectives" value={v.objectives} onChange={set('objectives')} rows={3} hint="One per line." />
      <ColorPicker value={v.color} onChange={set('color')} />
      <IconPicker value={v.icon} onChange={set('icon')} />
      <TextArea label="Personal notes" value={v.notes} onChange={set('notes')} rows={2} />
    </FormModal>
  );
}

function TextbooksForm({ courseId, onClose }: { courseId: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const c = data.courses.find((x) => x.id === courseId)!;
  const [rows, setRows] = useState<Textbook[]>(c.textbooks ?? []);
  const setRow = (i: number, patch: Partial<Textbook>) => setRows((r) => r.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  return (
    <FormModal
      title="Required textbooks"
      wide
      onClose={onClose}
      onSubmit={async () => {
        await saveCourse({ ...c, termId: c.termId ?? null, textbooks: rows.filter((r) => r.title.trim()) }, c.id);
        toast('Textbooks saved.');
      }}
    >
      {rows.length === 0 && <p className="muted">No textbooks yet.</p>}
      {rows.map((b, i) => (
        <div key={b.id || i} className="row-editor">
          <TextInput label={`Book ${i + 1} title`} value={b.title} onChange={(x) => setRow(i, { title: x })} />
          <TextInput label="Author" value={b.author ?? ''} onChange={(x) => setRow(i, { author: x })} />
          <TextInput label="ISBN" value={b.isbn ?? ''} onChange={(x) => setRow(i, { isbn: x })} />
          <label className="check">
            <input type="checkbox" checked={b.required} onChange={(e) => setRow(i, { required: e.target.checked })} /> Required
          </label>
          <Button size="sm" variant="ghost" aria-label={`Remove book ${i + 1}`} onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>
            <X size={16} aria-hidden /> Remove
          </Button>
        </div>
      ))}
      <Button size="sm" variant="secondary" onClick={() => setRows((r) => [...r, { id: '', title: '', required: true }])}>
        <Plus size={16} aria-hidden /> Add a book
      </Button>
    </FormModal>
  );
}

/* ───────────────────────── Units & learning items ───────────────────────── */

function UnitForm({ courseId, id, onClose }: { courseId: ID; id?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const del = useConfirmDelete();
  const course = data.courses.find((c) => c.id === courseId)!;
  const u = data.units.find((x) => x.id === id);
  const existing = data.units.filter((x) => x.courseId === courseId && x.archived === 0);
  const nextNum = existing.reduce((m, x) => Math.max(m, x.number ?? 0), 0) + 1;
  const { v, set, restored, reset } = useForm(`cm.unit.${courseId}.${id ?? 'new'}`, {
    number: str(u ? u.number : nextNum),
    title: str(u?.title),
    startDate: str(u?.startDate),
    endDate: str(u?.endDate),
    objectives: str(u?.objectives),
    notes: str(u?.notes),
  });
  const word = UNIT_LABELS.find((x) => x.value === (course.unitLabel ?? 'week'))!.label.replace(/s$/, '').toLowerCase();
  return (
    <FormModal
      title={u ? `Edit ${unitName(course, u)}` : `Add a ${word}`}
      restored={restored}
      onClose={onClose}
      extraActions={u && <DeleteButton label={`Delete ${u.title}`} onClick={() => del.ask('units', u.id, u.title, onClose)} />}
      onSubmit={async () => {
        await saveUnit({ courseId, number: numOrNull(v.number), title: v.title, startDate: v.startDate || null, endDate: v.endDate || null, objectives: v.objectives, notes: v.notes }, id);
        await reset();
        toast('Saved.');
      }}
    >
      <div className="form-grid">
        <TextInput label="Number" type="number" value={v.number} onChange={set('number')} min={0} hint="Leave empty for a custom section." />
        <TextInput label="Title" value={v.title} onChange={set('title')} placeholder={`e.g. Cell structure`} />
        <TextInput label="Starts" type="date" value={v.startDate} onChange={set('startDate')} />
        <TextInput label="Ends" type="date" value={v.endDate} onChange={set('endDate')} />
      </div>
      <TextArea label="Learning objectives" value={v.objectives} onChange={set('objectives')} rows={3} hint="One per line." />
      <TextArea label="Personal notes" value={v.notes} onChange={set('notes')} rows={2} />
      {del.element}
    </FormModal>
  );
}

function ItemForm({ courseId, itemKind, unitId, id, onClose }: { courseId: ID; itemKind: string; unitId?: ID | null; id?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const del = useConfirmDelete();
  const course = data.courses.find((c) => c.id === courseId)!;
  const it = data.items.find((x) => x.id === id);
  const units = sortUnits(data.units.filter((u) => u.courseId === courseId && u.archived === 0));
  const when = splitISO(it?.startsAt);
  const { v, set, restored, reset } = useForm(`cm.item.${courseId}.${id ?? itemKind}`, {
    kind: str(it?.kind ?? itemKind),
    title: str(it?.title),
    unitId: str(it?.unitId ?? unitId),
    required: it ? it.required === 1 : itemKind === 'reading',
    date: when.date,
    time: when.time,
    duration: str(it?.durationMinutes),
    url: str(it?.url),
    details: str(it?.details),
    notes: str(it?.notes),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const timed = v.kind === 'seminar' || v.kind === 'lecture';
  const label = ITEM_KINDS.find((k) => k.value === v.kind)?.label.toLowerCase() ?? 'item';
  return (
    <FormModal
      title={it ? `Edit ${it.title}` : `Add a ${label}`}
      restored={restored}
      onClose={onClose}
      extraActions={it && <DeleteButton label={`Delete ${it.title}`} onClick={() => del.ask('learningItems', it.id, it.title, onClose)} />}
      onSubmit={async () => {
        if (!v.title.trim()) {
          setErr({ title: 'A title is needed.' });
          return false;
        }
        await saveItem(
          {
            courseId,
            kind: v.kind as never,
            title: v.title,
            unitId: v.unitId || null,
            required: v.required as boolean,
            startsAt: timed && v.date ? toISO(v.date, v.time) : null,
            durationMinutes: numOrNull(v.duration),
            url: v.url,
            details: v.details,
            notes: v.notes,
          },
          id,
        );
        await reset();
        toast('Saved.');
      }}
    >
      <div className="form-grid">
        <SelectInput label="Kind" value={v.kind} onChange={set('kind')} options={ITEM_KINDS} />
        <TextInput label="Title" value={v.title} onChange={set('title')} required error={err.title} autoFocus />
        {units.length > 0 && <SelectInput label="Unit" value={v.unitId} onChange={set('unitId')} options={units.map((u) => ({ value: u.id, label: unitName(course, u) }))} emptyLabel="Whole course" />}
        {timed && (
          <>
            <TextInput label="Date" type="date" value={v.date} onChange={set('date')} />
            <TextInput label="Time" type="time" value={v.time} onChange={set('time')} />
            <TextInput label="Length (minutes)" type="number" value={v.duration} onChange={set('duration')} min={0} />
          </>
        )}
        <TextInput label={v.kind === 'reading' ? 'Pages or chapters' : 'Details'} value={v.details} onChange={set('details')} />
        <TextInput label="Link" type="url" value={v.url} onChange={set('url')} placeholder="https://" />
      </div>
      <label className="check">
        <input type="checkbox" checked={v.required as boolean} onChange={(e) => set('required')(e.target.checked)} />
        Required — counts toward unit progress
      </label>
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
      {del.element}
    </FormModal>
  );
}

/* ───────────────────────── Exams ───────────────────────── */

const EXAM_TYPES = [
  { value: 'quiz', label: 'Quiz' },
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
  { value: 'practical', label: 'Practical / skills check' },
  { value: 'certification', label: 'Certification exam' },
  { value: 'objective_assessment', label: 'Objective assessment' },
  { value: 'other', label: 'Other' },
];

function ExamForm({ courseId, id, unitId, onClose }: { courseId: ID; id?: ID; unitId?: ID | null; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const del = useConfirmDelete();
  const course = data.courses.find((c) => c.id === courseId)!;
  const e = data.exams.find((x) => x.id === id);
  const when = splitISO(e?.startsAt);
  const units = sortUnits(data.units.filter((u) => u.courseId === courseId && u.archived === 0));
  const cats = data.categories.filter((c) => c.courseId === courseId && c.archived === 0);
  const { v, set, restored, reset } = useForm(`cm.exam.${courseId}.${id ?? 'new'}`, {
    title: str(e?.title),
    examType: str(e?.examType ?? 'midterm'),
    date: when.date,
    time: when.time,
    duration: str(e?.durationMinutes),
    location: str(e?.location),
    format: str(e?.format),
    coverage: str(e?.coverage),
    allowedMaterials: str(e?.allowedMaterials),
    points: str(e?.pointsPossible),
    unitId: str(e?.unitId ?? unitId),
    categoryId: str(e?.categoryId),
    status: str(e?.status ?? 'upcoming'),
  });
  const [err, setErr] = useState<Record<string, string>>({});
  return (
    <FormModal
      title={e ? `Edit ${e.title}` : 'Add an exam'}
      wide
      restored={restored}
      onClose={onClose}
      extraActions={e && <DeleteButton label={`Delete ${e.title}`} onClick={() => del.ask('exams', e.id, e.title, onClose)} />}
      onSubmit={async () => {
        if (!v.title.trim()) {
          setErr({ title: 'Name the exam.' });
          return false;
        }
        const startsAt = v.date ? toISO(v.date, v.time) : null;
        const data_ = {
          courseId,
          title: v.title.trim(),
          examType: v.examType as never,
          startsAt,
          durationMinutes: numOrNull(v.duration),
          location: v.location || undefined,
          format: (v.format || undefined) as never,
          coverage: v.coverage || undefined,
          allowedMaterials: v.allowedMaterials || undefined,
          pointsPossible: numOrNull(v.points),
          unitId: v.unitId || null,
          categoryId: v.categoryId || null,
          status: v.status as never,
        };
        if (e) await updateRecord('exams', e.id, data_);
        else {
          const dup = findDuplicateExam(data.exams.filter((x) => x.archived === 0), { courseId, title: data_.title, startsAt });
          if (dup) throw new Error(`“${dup.title}” is already in this course on that day. Nothing was added.`);
          await createRecord('exams', data_);
        }
        await reset();
        toast('Exam saved.');
      }}
    >
      <div className="form-grid">
        <TextInput label="Exam" value={v.title} onChange={set('title')} required error={err.title} autoFocus />
        <SelectInput label="Type" value={v.examType} onChange={set('examType')} options={EXAM_TYPES} />
        <TextInput label="Date" type="date" value={v.date} onChange={set('date')} />
        <TextInput label="Start time" type="time" value={v.time} onChange={set('time')} />
        <TextInput label="Length (minutes)" type="number" value={v.duration} onChange={set('duration')} min={0} />
        <SelectInput
          label="Format"
          value={v.format}
          onChange={set('format')}
          emptyLabel="Not sure"
          options={[
            { value: 'in_person', label: 'In person' },
            { value: 'online', label: 'Online' },
            { value: 'proctored_online', label: 'Proctored online' },
            { value: 'take_home', label: 'Take-home' },
          ]}
        />
        <TextInput label="Location" value={v.location} onChange={set('location')} />
        <TextInput label="Points possible" type="number" value={v.points} onChange={set('points')} min={0} />
        {units.length > 0 && <SelectInput label="Unit" value={v.unitId} onChange={set('unitId')} options={units.map((u) => ({ value: u.id, label: unitName(course, u) }))} emptyLabel="Whole course" />}
        {cats.length > 0 && <SelectInput label="Grading category" value={v.categoryId} onChange={set('categoryId')} options={cats.map((c) => ({ value: c.id, label: c.name }))} emptyLabel="None" />}
        {e && (
          <SelectInput
            label="Status"
            value={v.status}
            onChange={set('status')}
            options={[
              { value: 'upcoming', label: 'Upcoming' },
              { value: 'completed', label: 'Taken' },
              { value: 'rescheduled', label: 'Rescheduled' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        )}
      </div>
      <TextArea label="What it covers" value={v.coverage} onChange={set('coverage')} rows={2} />
      <TextInput label="Allowed materials" value={v.allowedMaterials} onChange={set('allowedMaterials')} />
      {del.element}
    </FormModal>
  );
}

/* ───────────────────────── Finishing / repeating ───────────────────────── */

function FinishForm({ courseId, onClose }: { courseId: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const c = data.courses.find((x) => x.id === courseId)!;
  const policy = data.policies.find((p) => p.courseId === courseId);
  const standing = courseStanding(courseId, policy, data.grades, data.categories);
  const [status, setStatus] = useState<'completed' | 'withdrawn' | 'incomplete' | 'transferred'>('completed');
  const [finalGrade, setFinalGrade] = useState(c.finalGrade ?? '');
  const [finalPercent, setFinalPercent] = useState(str(c.finalPercent));
  const [credit, setCredit] = useState<'yes' | 'no' | 'unsure'>(c.creditEarned === 1 ? 'yes' : c.creditEarned === 0 ? 'no' : 'unsure');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  return (
    <FormModal
      title={`Finish ${courseName(c)}`}
      onClose={onClose}
      submitLabel="Save to history"
      onSubmit={async () => {
        await finishCourse(courseId, { status, finalGrade, finalPercent: numOrNull(finalPercent), creditEarned: credit === 'unsure' ? null : credit === 'yes', date });
        toast(`${c.code || c.title} moved to your academic history. Everything in it is kept.`);
      }}
    >
      <Segmented
        legend="How did it end?"
        name="finish-status"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'completed', label: 'Completed' },
          { value: 'withdrawn', label: 'Withdrew' },
          { value: 'incomplete', label: 'Incomplete' },
          { value: 'transferred', label: 'Transferred' },
        ]}
      />
      {status !== 'withdrawn' && (
        <div className="form-grid">
          <TextInput label="Final grade (as reported)" value={finalGrade} onChange={setFinalGrade} placeholder="e.g. A-, Pass, 3.7" />
          <TextInput label="Final percentage" type="number" value={finalPercent} onChange={setFinalPercent} min={0} max={200} step={0.1} />
        </div>
      )}
      {standing.percent != null && status !== 'withdrawn' && (
        <p className="small muted">
          Your recorded grades work out to {standing.percent}%{standing.letter ? ` (${standing.letter})` : ''}.{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setFinalPercent(String(standing.percent));
              if (standing.letter && !finalGrade) setFinalGrade(standing.letter);
            }}
          >
            Use this
          </button>{' '}
          — only if it matches what your school reported.
        </p>
      )}
      <Segmented
        legend="Did you earn the credit?"
        name="finish-credit"
        value={credit}
        onChange={setCredit}
        options={[
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
          { value: 'unsure', label: 'Not sure yet' },
        ]}
        hint="Only you know your school’s passing rules, so this is never assumed from the grade."
      />
      <TextInput label="Date" type="date" value={date} onChange={setDate} />
    </FormModal>
  );
}

function RepeatForm({ courseId, onClose }: { courseId: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const c = data.courses.find((x) => x.id === courseId)!;
  const terms = data.terms.filter((t) => t.archived === 0 && t.schoolId === c.schoolId && t.id !== c.termId);
  const [termId, setTermId] = useState(terms[0]?.id ?? '');
  return (
    <FormModal
      title={`Retake ${courseName(c)}`}
      onClose={onClose}
      submitLabel="Add the new attempt"
      onSubmit={async () => {
        await repeatCourse(courseId, termId || null);
        toast('New attempt added as a planned course. The earlier attempt stays in your history.');
      }}
    >
      <p>A new course is created and linked to this one, so your history shows both attempts. Coursework is not copied — each attempt has its own.</p>
      <SelectInput label="Term for the new attempt" value={termId} onChange={setTermId} options={terms.map((t) => ({ value: t.id, label: t.name }))} emptyLabel="No term (self-paced)" />
    </FormModal>
  );
}

/* ───────────────────────── Grading structure ───────────────────────── */

interface CatRow {
  id?: ID;
  name: string;
  weight: string;
  drop: string;
}

function GradingForm({ courseId, onClose }: { courseId: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const c = data.courses.find((x) => x.id === courseId)!;
  const policy = data.policies.find((p) => p.courseId === courseId);
  const cats = data.categories.filter((x) => x.courseId === courseId && x.archived === 0).sort((a, b) => a.sortOrder - b.sortOrder);
  const [method, setMethod] = useState<'weighted' | 'points' | 'pass_fail'>(policy?.method ?? (cats.some((x) => x.weight) ? 'weighted' : 'points'));
  const [display, setDisplay] = useState<'percent' | 'letter' | 'both'>(policy?.display ?? 'percent');
  const [rows, setRows] = useState<CatRow[]>(cats.map((x) => ({ id: x.id, name: x.name, weight: str(x.weight), drop: x.dropLowest ? String(x.dropLowest) : '' })));
  const [scale, setScale] = useState<{ letter: string; min: string; points: string }[]>((policy?.scale ?? []).map((r) => ({ letter: r.letter, min: String(r.min), points: str(r.points) })));
  const [passThreshold, setPass] = useState(str(policy?.passThreshold));
  const [extra, setExtra] = useState(str(policy?.extraCreditNotes));
  const [late, setLate] = useState(str(policy?.latePolicy));
  const [attendance, setAttendance] = useState(str(policy?.attendancePolicy));
  const total = Math.round(rows.reduce((n, r) => n + (Number(r.weight) || 0), 0) * 10) / 10;
  const setRow = (i: number, p: Partial<CatRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setScaleRow = (i: number, p: Partial<(typeof scale)[0]>) => setScale((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const removed = cats.filter((x) => !rows.some((r) => r.id === x.id));
  return (
    <FormModal
      title={`Grading for ${c.code || c.title}`}
      wide
      onClose={onClose}
      onSubmit={async () => {
        await saveCategories(
          courseId,
          rows.map((r) => ({ id: r.id, name: r.name, weight: numOrNull(r.weight), dropLowest: numOrNull(r.drop) })),
        );
        const sc: GradeScaleRow[] = scale.filter((r) => r.letter.trim() && r.min !== '').map((r) => ({ letter: r.letter.trim(), min: Number(r.min), points: numOrNull(r.points) }));
        await savePolicy(courseId, { method, display, scale: sc, passThreshold: numOrNull(passThreshold), extraCreditNotes: extra, latePolicy: late, attendancePolicy: attendance });
        toast('Grading structure saved. Grades update everywhere.');
      }}
    >
      <p className="small muted">Every course keeps its own rules — copy them from your syllabus. Nothing here is filled in for you.</p>
      <Segmented
        legend="How is this course graded?"
        name="grading-method"
        value={method}
        onChange={setMethod}
        options={[
          { value: 'weighted', label: 'Weighted categories' },
          { value: 'points', label: 'Total points' },
          { value: 'pass_fail', label: 'Pass / fail' },
        ]}
      />
      <Segmented
        legend="Show results as"
        name="grading-display"
        value={display}
        onChange={setDisplay}
        options={[
          { value: 'percent', label: 'Percentage' },
          { value: 'letter', label: 'Letter' },
          { value: 'both', label: 'Both' },
        ]}
      />
      <fieldset className="fieldset">
        <legend>Grading categories</legend>
        {rows.length === 0 && <p className="small muted">No categories yet. {method === 'points' ? 'They are optional for points-based courses.' : ''}</p>}
        {rows.map((r, i) => (
          <div key={r.id ?? `n${i}`} className="row-editor">
            <TextInput label={`Category ${i + 1}`} value={r.name} onChange={(x) => setRow(i, { name: x })} placeholder="e.g. Exams" />
            {method === 'weighted' && <TextInput label="Weight %" type="number" value={r.weight} onChange={(x) => setRow(i, { weight: x })} min={0} max={100} step={0.5} />}
            <TextInput label="Drop lowest" type="number" value={r.drop} onChange={(x) => setRow(i, { drop: x })} min={0} hint="How many" />
            <Button size="sm" variant="ghost" aria-label={`Remove category ${r.name || i + 1}`} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
              <X size={16} aria-hidden /> Remove
            </Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => setRows((x) => [...x, { name: '', weight: '', drop: '' }])}>
          <Plus size={16} aria-hidden /> Add a category
        </Button>
        {method === 'weighted' && rows.length > 0 && (
          <p className={`small ${Math.abs(total - 100) > 0.5 ? 'warn-text' : 'muted'}`} aria-live="polite">
            Weights add up to {total}%{Math.abs(total - 100) > 0.5 ? ' — most syllabi total 100%. Check for a missing category.' : '.'}
          </p>
        )}
        {removed.length > 0 && <Notice tone="gold">Removing a category keeps its grades and assignments — they just become uncategorised.</Notice>}
      </fieldset>
      {method === 'pass_fail' && <TextInput label="Lowest passing percentage" type="number" value={passThreshold} onChange={setPass} min={0} max={100} hint="Only if your syllabus states one." />}
      <fieldset className="fieldset">
        <legend>Grading scale</legend>
        {scale.length === 0 && <p className="small muted">No scale entered, so no letter grade is shown. Add each letter and its lowest percentage.</p>}
        {scale.map((r, i) => (
          <div key={i} className="row-editor">
            <TextInput label={`Letter ${i + 1}`} value={r.letter} onChange={(x) => setScaleRow(i, { letter: x })} placeholder="A" />
            <TextInput label="From %" type="number" value={r.min} onChange={(x) => setScaleRow(i, { min: x })} min={0} max={100} step={0.1} />
            <TextInput label="Grade points" type="number" value={r.points} onChange={(x) => setScaleRow(i, { points: x })} min={0} step={0.1} hint="For GPA, if known" />
            <Button size="sm" variant="ghost" aria-label={`Remove letter ${r.letter || i + 1}`} onClick={() => setScale((x) => x.filter((_, j) => j !== i))}>
              <X size={16} aria-hidden /> Remove
            </Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => setScale((x) => [...x, { letter: '', min: '', points: '' }])}>
          <Plus size={16} aria-hidden /> Add a letter
        </Button>
      </fieldset>
      <TextArea label="Extra credit rules" value={extra} onChange={setExtra} rows={2} hint="Record extra credit grades with “Extra credit” ticked — they add points without adding to the total." />
      <TextArea label="Late work policy" value={late} onChange={setLate} rows={2} />
      <TextArea label="Attendance policy" value={attendance} onChange={setAttendance} rows={2} />
    </FormModal>
  );
}

/* ───────────────────────── Achievements ───────────────────────── */

function AchievementForm({ id, onClose }: { id?: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const a = data.achievements.find((x) => x.id === id);
  const { v, set, restored, reset } = useForm(`cm.achievement.${id ?? 'new'}`, { title: str(a?.title), date: str(a?.date), schoolId: str(a?.schoolId), termId: str(a?.termId), courseId: str(a?.courseId), notes: str(a?.notes) });
  const [err, setErr] = useState('');
  return (
    <FormModal
      title={a ? 'Edit achievement' : 'Add an achievement'}
      restored={restored}
      onClose={onClose}
      onSubmit={async () => {
        if (!v.title.trim()) {
          setErr('Name the achievement.');
          return false;
        }
        await saveAchievement({ title: v.title, date: v.date || null, schoolId: v.schoolId || null, termId: v.termId || null, courseId: v.courseId || null, notes: v.notes || undefined }, id);
        await reset();
        toast('Achievement saved. Well done.');
      }}
    >
      <div className="form-grid">
        <TextInput label="Achievement" value={v.title} onChange={set('title')} required error={err} placeholder="e.g. Dean’s List, scholarship, certification passed" />
        <TextInput label="Date" type="date" value={v.date} onChange={set('date')} />
        <SelectInput label="School" value={v.schoolId} onChange={set('schoolId')} options={data.schools.map((s) => ({ value: s.id, label: s.name }))} emptyLabel="None" />
        <SelectInput label="Term" value={v.termId} onChange={set('termId')} options={data.terms.filter((t) => !v.schoolId || t.schoolId === v.schoolId).map((t) => ({ value: t.id, label: t.name }))} emptyLabel="None" />
        <SelectInput label="Course" value={v.courseId} onChange={set('courseId')} options={data.courses.map((c) => ({ value: c.id, label: courseName(c) }))} emptyLabel="None" />
      </div>
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
    </FormModal>
  );
}

/* ───────────────────────── Documents ───────────────────────── */

function DocumentForm({ id, courseId, unitId, docKind, write, onClose }: { id?: ID; courseId?: ID | null; unitId?: ID | null; docKind?: DocumentKind; write?: boolean; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const del = useConfirmDelete();
  const doc = data.documents.find((d) => d.id === id);
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [suggested, setSuggested] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const { v, set, setValue, restored, reset } = useForm(`cm.doc.${id ?? `${courseId ?? 'any'}.${docKind ?? 'new'}${write ? '.w' : ''}`}`, {
    title: str(doc?.title),
    kind: str(doc?.kind ?? docKind ?? 'other'),
    courseId: str(doc?.courseId ?? courseId),
    unitId: str(doc?.unitId ?? unitId),
    tags: (doc?.tags ?? []).join(', '),
    notes: str(doc?.notes),
    body: str(doc?.body),
  });
  const courses = data.courses.filter((c) => c.archived === 0);
  const course = courses.find((c) => c.id === v.courseId);
  const units = sortUnits(data.units.filter((u) => u.courseId === v.courseId && u.archived === 0));
  const isText = write || (doc && !doc.fileName);
  return (
    <FormModal
      title={doc ? `Edit ${doc.title}` : write ? (docKind === 'announcement' ? 'Add an announcement' : 'Write a note') : 'Add a document'}
      wide
      restored={restored}
      onClose={onClose}
      extraActions={doc && <DeleteButton label={`Delete ${doc.title}`} onClick={() => del.ask('documents', doc.id, doc.title, onClose)} />}
      onSubmit={async () => {
        const e: Record<string, string> = {};
        if (!doc && !isText && !file) e.file = 'Choose a file to add.';
        if (isText && !v.title.trim()) e.title = 'Add a title.';
        if (file && file.size > MAX_UPLOAD_BYTES) e.file = 'That file is larger than 25 MB.';
        setErr(e);
        if (Object.keys(e).length) return false;
        const tags = parseTags(v.tags);
        if (doc) await updateDocument(doc.id, { title: v.title.trim() || doc.title, kind: v.kind as DocumentKind, courseId: v.courseId || null, unitId: v.unitId || null, tags, notes: v.notes, body: isText ? v.body : undefined });
        else if (file) await uploadDocument({ file, title: v.title, kind: v.kind as DocumentKind, courseId: v.courseId || null, unitId: v.unitId || null, tags });
        else {
          await createRecord('documents', { title: v.title.trim(), kind: v.kind as DocumentKind, courseId: v.courseId || null, unitId: v.unitId || null, tags, body: v.body, mimeType: 'text/plain', notes: v.notes || undefined });
        }
        await reset();
        toast(doc ? 'Saved.' : 'Added to your resources.');
      }}
    >
      {!doc && !isText && (
        <div className="field">
          <label htmlFor={fileId}>File (required)</label>
          <input
            id={fileId}
            type="file"
            className="input"
            aria-invalid={err.file ? true : undefined}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f) {
                setValue((p) => ({ ...p, title: p.title || f.name.replace(/\.[^.]+$/, '') }));
                if (!v.courseId) {
                  const s = suggestCourseForFile(f.name, courses);
                  if (s) {
                    setValue((p) => ({ ...p, courseId: s }));
                    setSuggested(true);
                  }
                }
              }
            }}
          />
          <span className="hint">Stored on this device only. Up to 25 MB.</span>
          {err.file && (
            <span className="field-error" role="alert">
              {err.file}
            </span>
          )}
        </div>
      )}
      <div className="form-grid">
        <TextInput label="Title" value={v.title} onChange={set('title')} required={!!isText} error={err.title} />
        <SelectInput label="Category" value={v.kind} onChange={set('kind')} options={DOC_KINDS} />
        <SelectInput
          label="Course"
          value={v.courseId}
          onChange={(x) => {
            setSuggested(false);
            setValue((p) => ({ ...p, courseId: x, unitId: '' }));
          }}
          options={courses.map((c) => ({ value: c.id, label: courseName(c) }))}
          emptyLabel="Not linked to a course"
          hint={suggested && course ? `Suggested from the file name — change it if ${course.code} is not right.` : undefined}
        />
        {units.length > 0 && course && <SelectInput label="Unit" value={v.unitId} onChange={set('unitId')} options={units.map((u) => ({ value: u.id, label: unitName(course, u) }))} emptyLabel="Whole course" />}
        <TextInput label="Tags" value={v.tags} onChange={set('tags')} hint="Separate with commas, e.g. exam 1, chapter 3" />
      </div>
      {isText && <TextArea label="Text" value={v.body} onChange={set('body')} rows={8} />}
      <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
      {del.element}
    </FormModal>
  );
}

function PreviewModal({ id, onClose }: { id: ID; onClose: () => void }) {
  const { data, open } = useCourseUI();
  const doc = data.documents.find((d) => d.id === id);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let u: string | null = null;
    db.documentBlobs.get(id).then(async (b) => {
      if (!b) return setMissing(!doc?.body);
      if ((doc?.mimeType ?? '').startsWith('text/') || /\.(txt|md|csv)$/i.test(doc?.fileName ?? '')) setText((await b.data.text()).slice(0, 20000));
      u = URL.createObjectURL(b.data);
      setUrl(u);
    });
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [id, doc?.mimeType, doc?.fileName, doc?.body]);
  if (!doc) return null;
  const mime = doc.mimeType ?? '';
  let body: ReactNode;
  if (doc.body && !doc.fileName) body = <div className="doc-text">{doc.body}</div>;
  else if (text != null) body = <pre className="doc-text">{text}</pre>;
  else if (url && mime.startsWith('image/')) body = <img src={url} alt={doc.title} className="doc-image" />;
  else if (url && mime === 'application/pdf') body = <iframe src={url} title={`Preview of ${doc.title}`} className="doc-frame" />;
  else if (missing) body = <p className="muted">The file for this document is not on this device.</p>;
  else body = <p className="muted">A preview is not available for this kind of file. You can download it to open it.</p>;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={doc.title}
      actions={
        <>
          {url && (
            <a className="btn btn-secondary" href={url} download={doc.fileName ?? doc.title}>
              <Download size={16} aria-hidden /> Download
            </a>
          )}
          <Button
            variant="ghost"
            onClick={() => {
              onClose();
              open({ kind: 'document', id: doc.id });
            }}
          >
            Edit details
          </Button>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <p className="small muted">
        {DOC_KINDS.find((k) => k.value === doc.kind)?.label}
        {doc.fileName ? ` · ${doc.fileName}` : ''}
        {doc.tags?.length ? ' · ' : ''}
        {doc.tags?.map((t) => (
          <Badge key={t} tone="neutral">
            {t}
          </Badge>
        ))}
      </p>
      {body}
    </Modal>
  );
}

/* ───────────────────────── Router ───────────────────────── */

export function CourseModal({ spec, onClose }: { spec: CourseModalSpec; onClose: () => void }) {
  switch (spec.kind) {
    case 'school':
      return <SchoolForm id={spec.id} onClose={onClose} />;
    case 'program':
      return <ProgramForm id={spec.id} schoolId={spec.schoolId} onClose={onClose} />;
    case 'term':
      return <TermForm id={spec.id} schoolId={spec.schoolId} onClose={onClose} />;
    case 'instructor':
      return <InstructorForm id={spec.id} onClose={onClose} />;
    case 'courseDetails':
      return <CourseDetailsForm id={spec.id} onClose={onClose} />;
    case 'textbooks':
      return <TextbooksForm courseId={spec.courseId} onClose={onClose} />;
    case 'unit':
      return <UnitForm courseId={spec.courseId} id={spec.id} onClose={onClose} />;
    case 'item':
      return <ItemForm courseId={spec.courseId} itemKind={spec.itemKind} unitId={spec.unitId} id={spec.id} onClose={onClose} />;
    case 'finish':
      return <FinishForm courseId={spec.courseId} onClose={onClose} />;
    case 'repeat':
      return <RepeatForm courseId={spec.courseId} onClose={onClose} />;
    case 'grading':
      return <GradingForm courseId={spec.courseId} onClose={onClose} />;
    case 'achievement':
      return <AchievementForm id={spec.id} onClose={onClose} />;
    case 'document':
      return <DocumentForm {...spec} onClose={onClose} />;
    case 'preview':
      return <PreviewModal id={spec.id} onClose={onClose} />;
    case 'syllabus':
      return <SyllabusImport courseId={spec.courseId} onClose={onClose} />;
    case 'exam':
      return <ExamForm courseId={spec.courseId} id={spec.id} unitId={spec.unitId} onClose={onClose} />;
  }
}

