import { ArrowLeft, ArrowRight, Check, FileUp, GraduationCap, ListPlus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AcademicUIProvider, useCourseUI } from '../components/courses/context';
import { IconPicker } from '../components/courses/forms';
import { COURSE_STATUS, DELIVERY, labelOf, SCHOOL_KINDS, TERM_TYPES, UNIT_LABELS } from '../components/courses/labels';
import { COURSE_COLORS, numOrNull } from '../components/dashboard/context';
import { ColorPicker } from '../components/dashboard/forms';
import { Button, Notice, PageHeader, Segmented, SelectInput, TextInput } from '../components/ui';
import { DuplicateError } from '../db/actions';
import { generateWeeklyUnits, saveCourse, saveSchool, saveTerm, validateCourse, validateTerm } from '../db/courseActions';
import type { ID } from '../db/schema';
import { useDraft } from '../hooks/useDraft';
import { useToast } from '../state/Toast';

const STEPS = ['School', 'Term', 'Course', 'Extras', 'Review'] as const;

const INITIAL = {
  step: 0,
  schoolMode: '' as '' | 'existing' | 'new',
  schoolId: '',
  schoolName: '',
  schoolKind: 'university',
  termMode: '' as '' | 'existing' | 'new' | 'none',
  termId: '',
  termName: '',
  termType: 'semester',
  termStart: '',
  termEnd: '',
  code: '',
  title: '',
  credits: '',
  deliveryMode: 'in_person',
  status: 'active',
  instructorId: '',
  instructorName: '',
  unitLabel: 'week',
  targetGrade: '',
  color: COURSE_COLORS[0].value,
  icon: 'book',
};

export default function CourseWizard() {
  return (
    <AcademicUIProvider>
      <Wizard />
    </AcademicUIProvider>
  );
}

function Wizard() {
  const { data, open } = useCourseUI();
  const toast = useToast();
  const { value: v, setValue, restored, reset } = useDraft('cm.wizard', INITIAL);
  const set = <K extends keyof typeof INITIAL>(k: K) => (x: (typeof INITIAL)[K]) => setValue((p) => ({ ...p, [k]: x }));
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: ID; canGenerate: boolean } | null>(null);

  const schools = data.schools.filter((s) => s.archived === 0);
  const schoolMode = v.schoolMode || (schools.length ? 'existing' : 'new');
  const schoolId = schoolMode === 'existing' ? v.schoolId || schools[0]?.id || '' : '';
  const terms = data.terms.filter((t) => t.archived === 0 && t.schoolId === schoolId);
  const termMode = v.termMode || (terms.length ? 'existing' : schoolMode === 'new' ? 'new' : 'new');
  const termId = termMode === 'existing' ? v.termId || terms[0]?.id || '' : '';
  const instructors = data.instructors.filter((i) => i.archived === 0);
  const schoolLabel = schoolMode === 'existing' ? schools.find((s) => s.id === schoolId)?.name : v.schoolName;
  const termLabel = termMode === 'none' ? 'No term — self-paced or rolling' : termMode === 'existing' ? terms.find((t) => t.id === termId)?.name : v.termName;

  const validate = (step: number): Record<string, string> => {
    const e: Record<string, string> = {};
    if (step === 0) {
      if (schoolMode === 'existing' && !schoolId) e.school = 'Choose a school.';
      if (schoolMode === 'new' && !v.schoolName.trim()) e.schoolName = 'Add the school’s name.';
    }
    if (step === 1 && termMode === 'new') {
      const te = validateTerm({ name: v.termName, schoolId: 'x', startDate: v.termStart, endDate: v.termEnd || null, termType: v.termType as never, breaks: [] });
      Object.assign(e, te);
    }
    if (step === 2) {
      const ce = validateCourse({ schoolId: 'x', code: v.code, title: v.title });
      Object.assign(e, ce);
    }
    return e;
  };
  const go = (to: number) => {
    if (to > v.step) {
      const e = validate(v.step);
      setErr(e);
      if (Object.keys(e).length) return;
    } else setErr({});
    setValue((p) => ({ ...p, step: to }));
    window.requestAnimationFrame(() => document.getElementById('wizard-step-title')?.focus());
  };

  const create = async () => {
    setBusy(true);
    setErr({});
    try {
      let sid = schoolId;
      if (schoolMode === 'new') {
        try {
          sid = await saveSchool({ name: v.schoolName, kind: v.schoolKind as never });
        } catch (e) {
          if (e instanceof DuplicateError) sid = e.existingId;
          else throw e;
        }
      }
      let tid: ID | null = termMode === 'existing' ? termId : null;
      if (termMode === 'new') {
        const dup = data.terms.find((t) => t.archived === 0 && t.schoolId === sid && t.name.trim().toLowerCase() === v.termName.trim().toLowerCase());
        tid = dup ? dup.id : await saveTerm({ schoolId: sid, name: v.termName, termType: v.termType as never, startDate: v.termStart, endDate: v.termEnd || null, status: 'current' });
      }
      const id = await saveCourse({
        schoolId: sid,
        termId: tid,
        code: v.code,
        title: v.title,
        credits: numOrNull(v.credits),
        deliveryMode: v.deliveryMode as never,
        status: v.status as never,
        instructorId: v.instructorId && v.instructorId !== '__new' ? v.instructorId : null,
        instructorName: v.instructorId === '__new' ? v.instructorName : '',
        unitLabel: v.unitLabel as never,
        targetGrade: v.targetGrade,
        color: v.color,
        icon: v.icon,
      });
      const term = tid ? (data.terms.find((t) => t.id === tid) ?? { startDate: v.termStart, endDate: v.termEnd }) : null;
      await reset();
      setCreated({ id, canGenerate: !!(term?.startDate && term?.endDate) });
      toast('Course created.');
    } catch (e) {
      setErr({ create: e instanceof Error ? e.message : 'Something went wrong. Nothing was saved.' });
    } finally {
      setBusy(false);
    }
  };

  if (created) return <NextSteps id={created.id} canGenerate={created.canGenerate} onAnother={() => setCreated(null)} open={open} />;

  return (
    <>
      <PageHeader eyebrow="Course Manager" title="Set up a course" lede="A few short steps. Only a school and a course name are needed — everything else can be added later." />
      {restored && <Notice tone="sage">We kept your progress from last time.</Notice>}
      <ol className="wizard-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === v.step ? 'is-current' : i < v.step ? 'is-done' : ''} aria-current={i === v.step ? 'step' : undefined}>
            <span className="wizard-num" aria-hidden>
              {i < v.step ? <Check size={14} /> : i + 1}
            </span>
            {s}
          </li>
        ))}
      </ol>
      <form
        className="card wizard-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.step < STEPS.length - 1) go(v.step + 1);
          else create();
        }}
      >
        <h2 id="wizard-step-title" tabIndex={-1} style={{ fontSize: '1.5rem' }}>
          Step {v.step + 1} of {STEPS.length}: {['Which school is this course at?', 'Which term is it in?', 'About the course', 'Optional extras', 'Check and create'][v.step]}
        </h2>

        {v.step === 0 && (
          <div className="stack-sm">
            {schools.length > 0 && (
              <Segmented
                legend="School"
                name="wiz-school"
                value={schoolMode}
                onChange={(x) => setValue((p) => ({ ...p, schoolMode: x, termMode: '', termId: '' }))}
                options={[
                  { value: 'existing', label: 'One I already added' },
                  { value: 'new', label: 'A new school' },
                ]}
              />
            )}
            {schoolMode === 'existing' ? (
              <SelectInput label="School" value={schoolId} onChange={(x) => setValue((p) => ({ ...p, schoolId: x, termId: '', termMode: '' }))} options={schools.map((s) => ({ value: s.id, label: s.name }))} required error={err.school} />
            ) : (
              <div className="form-grid">
                <TextInput label="School name" value={v.schoolName} onChange={set('schoolName')} required error={err.schoolName} autoFocus />
                <SelectInput label="Type of school" value={v.schoolKind} onChange={set('schoolKind')} options={SCHOOL_KINDS} />
              </div>
            )}
            <p className="small muted">Student ID, portal, advisor and programs can be added later under Schools &amp; programs.</p>
          </div>
        )}

        {v.step === 1 && (
          <div className="stack-sm">
            <Segmented
              legend="Term"
              name="wiz-term"
              value={termMode}
              onChange={set('termMode')}
              options={[
                ...(terms.length ? [{ value: 'existing' as const, label: 'A term I added' }] : []),
                { value: 'new' as const, label: 'A new term' },
                { value: 'none' as const, label: 'No term (self-paced)' },
              ]}
            />
            {termMode === 'existing' && <SelectInput label="Term" value={termId} onChange={set('termId')} options={terms.map((t) => ({ value: t.id, label: t.name }))} required />}
            {termMode === 'new' && (
              <div className="form-grid">
                <TextInput label="Term name" value={v.termName} onChange={set('termName')} required error={err.name} placeholder="e.g. Spring 2027" />
                <SelectInput label="Kind of term" value={v.termType} onChange={set('termType')} options={TERM_TYPES} />
                <TextInput label="Starts" type="date" value={v.termStart} onChange={set('termStart')} required error={err.startDate} />
                <TextInput
                  label="Ends"
                  type="date"
                  value={v.termEnd}
                  onChange={set('termEnd')}
                  required={v.termType !== 'rolling' && v.termType !== 'self_paced'}
                  error={err.endDate}
                  hint={v.termType === 'rolling' || v.termType === 'self_paced' ? 'Optional for rolling and self-paced terms.' : undefined}
                />
              </div>
            )}
            {termMode === 'none' && <p className="small muted">Fine for self-paced or rolling courses. You can still give the course its own dates.</p>}
            <p className="small muted">Registration, withdrawal and tuition deadlines and breaks can be added later under Terms. Terms may overlap.</p>
          </div>
        )}

        {v.step === 2 && (
          <div className="form-grid">
            <TextInput label="Course code" value={v.code} onChange={set('code')} placeholder="e.g. BIO 210" autoFocus />
            <TextInput label="Course name" value={v.title} onChange={set('title')} error={err.title} hint="A code or a name is needed." />
            <TextInput label="Credit hours" type="number" value={v.credits} onChange={set('credits')} min={0} step={0.5} hint="Leave empty if you are not sure yet." />
            <SelectInput label="Format" value={v.deliveryMode} onChange={set('deliveryMode')} options={DELIVERY} />
            <SelectInput label="Status" value={v.status} onChange={set('status')} options={COURSE_STATUS.filter((o) => o.value === 'active' || o.value === 'planned')} />
          </div>
        )}

        {v.step === 3 && (
          <div className="stack-sm">
            <p className="small muted">All optional. Skip ahead if you would rather add these later.</p>
            <div className="form-grid">
              <SelectInput
                label="Instructor"
                value={v.instructorId}
                onChange={set('instructorId')}
                options={[...instructors.map((i) => ({ value: i.id, label: i.name })), { value: '__new', label: 'Someone new…' }]}
                emptyLabel="Add later"
              />
              {v.instructorId === '__new' && <TextInput label="Instructor’s name" value={v.instructorName} onChange={set('instructorName')} hint="If they are already in your directory, that entry is reused." />}
              <SelectInput label="This course is divided into" value={v.unitLabel} onChange={set('unitLabel')} options={UNIT_LABELS} />
              <TextInput label="Target grade" value={v.targetGrade} onChange={set('targetGrade')} placeholder="e.g. B+ or 85" />
            </div>
            <ColorPicker value={v.color} onChange={set('color')} />
            <IconPicker value={v.icon} onChange={set('icon')} />
          </div>
        )}

        {v.step === 4 && (
          <dl className="facts">
            <div>
              <dt>School</dt>
              <dd>{schoolLabel}{schoolMode === 'new' ? ' (new)' : ''}</dd>
            </div>
            <div>
              <dt>Term</dt>
              <dd>{termLabel}{termMode === 'new' ? ' (new)' : ''}</dd>
            </div>
            <div>
              <dt>Course</dt>
              <dd>{[v.code, v.title].filter(Boolean).join(' — ')}</dd>
            </div>
            <div>
              <dt>Credits</dt>
              <dd>{v.credits || 'Not set'}</dd>
            </div>
            <div>
              <dt>Format</dt>
              <dd>{labelOf(DELIVERY, v.deliveryMode)}</dd>
            </div>
            <div>
              <dt>Instructor</dt>
              <dd>{v.instructorId === '__new' ? v.instructorName || 'Not set' : instructors.find((i) => i.id === v.instructorId)?.name ?? 'Not set'}</dd>
            </div>
          </dl>
        )}

        {err.create && (
          <div role="alert">
            <Notice tone="danger">{err.create}</Notice>
          </div>
        )}
        <div className="form-actions wizard-actions">
          {v.step > 0 && (
            <Button variant="ghost" onClick={() => go(v.step - 1)}>
              <ArrowLeft size={18} aria-hidden /> Back
            </Button>
          )}
          <span className="grow" />
          <Link to="/courses" className="btn btn-ghost">
            Cancel
          </Link>
          {v.step < STEPS.length - 1 ? (
            <Button variant="primary" type="submit">
              {v.step === 3 ? 'Review' : 'Next'} <ArrowRight size={18} aria-hidden />
            </Button>
          ) : (
            <Button variant="primary" type="submit" disabled={busy}>
              <Check size={18} aria-hidden /> Create course
            </Button>
          )}
        </div>
        <p className="small muted">Your answers are saved as you go, so you can leave and come back.</p>
      </form>
    </>
  );
}

function NextSteps({ id, canGenerate, onAnother, open }: { id: ID; canGenerate: boolean; onAnother: () => void; open: ReturnType<typeof useCourseUI>['open'] }) {
  const toast = useToast();
  const { data } = useCourseUI();
  const c = data.courses.find((x) => x.id === id);
  return (
    <>
      <PageHeader eyebrow="Course created" title={c ? [c.code, c.title].filter(Boolean).join(' — ') : 'Your course'} lede="It is saved. Here are a few good next steps — each one is optional." />
      <section className="card" aria-labelledby="h-next-steps">
        <h2 id="h-next-steps" style={{ fontSize: '1.4rem' }}>
          <Sparkles size={20} aria-hidden /> Next steps
        </h2>
        <ul className="next-steps">
          <li>
            <Button variant="primary" onClick={() => open({ kind: 'syllabus', courseId: id })}>
              <FileUp size={18} aria-hidden /> Import the syllabus
            </Button>
            <span className="small muted">Reads dates, grading and units for you to review. Nothing is added until you confirm.</span>
          </li>
          <li>
            <Button variant="secondary" onClick={() => open({ kind: 'grading', courseId: id })}>
              <GraduationCap size={18} aria-hidden /> Set up grading
            </Button>
            <span className="small muted">Categories, weights and this course’s own letter scale.</span>
          </li>
          {canGenerate && (
            <li>
              <Button
                variant="secondary"
                onClick={async () => {
                  const n = await generateWeeklyUnits(id);
                  toast(n ? `Added ${n} weekly units.` : 'All weeks already exist.');
                }}
              >
                <ListPlus size={18} aria-hidden /> Create weekly units
              </Button>
              <span className="small muted">One unit per week across the term dates.</span>
            </li>
          )}
        </ul>
        <div className="form-actions">
          <Link to={`/courses/${id}`} className="btn btn-primary">
            Open the course <ArrowRight size={18} aria-hidden />
          </Link>
          <Button variant="ghost" onClick={onAnother}>
            Set up another course
          </Button>
        </div>
      </section>
    </>
  );
}
