import { useId, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DuplicateError } from '../../db/actions';
import { ValidationError } from '../../db/assignmentActions';
import { saveConcept, saveLearningQuestion } from '../../db/learningActions';
import type { Concept, ConceptLevel, ConceptTemplate, ContentOrigin, ID, LearningMode, LearningPrefs, LearningQuestion, MasteryLevel, QuestionSource } from '../../db/schema';
import { LEVELS, MASTERY, masteryIndex, masteryLabel, levelLabel, MODES, SOLID, TEMPLATES, TEMPLATE_KEYS } from '../../lib/learning';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { Badge, SelectInput, TextArea, TextInput } from '../ui';
import type { StudyData } from '../../hooks/useLearningData';

/* ───────────────────────── Preferences ───────────────────────── */

export function useLearningPrefs() {
  const { prefs, update } = usePreferences();
  const learning = prefs.learning;
  const set = (patch: Partial<LearningPrefs>) => update({ learning: { ...learning, ...patch } });
  /** The mode for a course: its own choice, else your default. */
  const modeFor = (courseId?: ID | null): LearningMode => (courseId && learning.courseModes[courseId]) || learning.mode;
  return { learning, set, modeFor };
}

/**
 * The course the Study Center shows: the one you chose last, else the first
 * active course that has concepts, else the first active course.
 */
export function currentCourseId(data: Pick<StudyData, 'courses' | 'concepts'>, chosen: ID | null) {
  if (chosen && data.courses.some((c) => c.id === chosen)) return chosen;
  const active = data.courses.filter((c) => c.status === 'active');
  return (active.find((c) => data.concepts.some((k) => k.courseId === c.id)) ?? active[0] ?? data.courses[0])?.id ?? null;
}

/* ───────────────────────── Badges ───────────────────────── */

export function MasteryBadge({ level }: { level: MasteryLevel }) {
  const i = masteryIndex(level);
  const tone = level === 'mastered' ? 'sage' : i >= SOLID ? 'sage' : i === 0 ? 'neutral' : 'gold';
  return (
    <Badge tone={tone}>
      <span className="visually-hidden">Mastery: </span>
      {masteryLabel(level)}
    </Badge>
  );
}

export function LevelBadge({ level }: { level: ConceptLevel }) {
  return <Badge tone="neutral">{LEVELS.find((l) => l.key === level)?.short ?? level}</Badge>;
}

const ORIGIN: Record<ContentOrigin, { label: string; tone: 'rose' | 'sage' | 'gold' }> = {
  user: { label: 'Your notes', tone: 'rose' },
  source: { label: 'From source', tone: 'sage' },
  ai: { label: 'AI-generated — check it', tone: 'gold' },
};
/** Shows where text came from, so your words, source text and AI text are never mixed up. */
export function OriginBadge({ origin }: { origin: ContentOrigin }) {
  return <Badge tone={ORIGIN[origin].tone}>{ORIGIN[origin].label}</Badge>;
}

export function ConceptLink({ c, children }: { c: Pick<Concept, 'id' | 'title'>; children?: ReactNode }) {
  return (
    <Link to={`/study/concept/${c.id}`} className="concept-link">
      {children ?? c.title}
    </Link>
  );
}

export const courseName = (data: Pick<StudyData, 'courses'>, id?: ID | null) => {
  const c = data.courses.find((x) => x.id === id);
  return c ? `${c.code} · ${c.title}` : 'No course';
};

export const courseOptions = (data: Pick<StudyData, 'courses'>) =>
  data.courses.filter((c) => c.status !== 'withdrawn').map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }));

export const modeOptions = MODES.map((m) => ({ value: m.key, label: m.label }));

/* ───────────────────────── Patient-information guard ───────────────────────── */

/**
 * Saves are refused if text looks like patient details. This lets you confirm
 * it is not, after you have checked, and save again.
 */
function usePatientGuard() {
  const [flagged, setFlagged] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const id = useId();
  const run = async <T,>(fn: (confirmed: boolean) => Promise<T>): Promise<T> => {
    try {
      return await fn(confirmed);
    } catch (e) {
      if (e instanceof ValidationError && e.fields.patientInfo) setFlagged(e.fields.patientInfo);
      throw e;
    }
  };
  const ui = flagged ? (
    <label className="check" htmlFor={id}>
      <input id={id} type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
      <span>I checked: this is not patient information.</span>
    </label>
  ) : null;
  return { run, ui };
}

/* ───────────────────────── Concept form ───────────────────────── */

export interface ConceptDefaults {
  courseId?: ID | null;
  unitId?: ID | null;
  level?: ConceptLevel;
  template?: ConceptTemplate;
  title?: string;
}

export function ConceptForm({ data, concept, defaults, onClose, onSaved }: { data: StudyData; concept?: Concept; defaults?: ConceptDefaults; onClose: () => void; onSaved?: (c: Concept) => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { learning } = useLearningPrefs();
  const guard = usePatientGuard();
  const [v, setV] = useState({
    title: concept?.title ?? defaults?.title ?? '',
    courseId: concept?.courseId ?? defaults?.courseId ?? currentCourseId(data, null) ?? '',
    unitId: concept?.unitId ?? defaults?.unitId ?? '',
    level: concept?.level ?? defaults?.level ?? ('concept' as ConceptLevel),
    template: concept?.template ?? defaults?.template ?? ('general' as ConceptTemplate),
    summary: concept?.summary ?? '',
    definition: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  const units = data.units.filter((u) => u.courseId === v.courseId);
  const templates = [
    ...TEMPLATE_KEYS.map((k) => ({ value: k, label: TEMPLATES[k].label })),
    ...learning.customTemplates.map((t) => ({ value: `custom:${t.id}`, label: `${t.name} (yours)` })),
  ];
  const submit = async () => {
    setErrors({});
    try {
      const saved = (await guard.run((ok) =>
        saveConcept({ courseId: v.courseId, unitId: v.unitId || null, title: v.title, level: v.level, template: v.template, summary: v.summary, definition: v.definition }, concept?.id, { confirmedNoPatientInfo: ok }),
      )) as Concept;
      if (concept) toast('Concept saved.');
      else toast(`“${saved.title}” added. It starts as “Not introduced”.`, { label: 'Open it', run: () => navigate(`/study/concept/${saved.id}`) });
      onSaved?.(saved);
    } catch (e) {
      if (e instanceof ValidationError) {
        setErrors(e.fields);
        return false;
      }
      if (e instanceof DuplicateError) throw e;
      throw e;
    }
  };
  if (!data.courses.length)
    return (
      <FormModal title="Add a course first" onClose={onClose}>
        <p>Concepts belong to a course. Add one in Course Manager, then come back.</p>
        <Link className="btn btn-primary" to="/courses/new" onClick={onClose}>
          Add a course
        </Link>
      </FormModal>
    );
  return (
    <FormModal title={concept ? 'Edit concept' : 'Add a concept'} onClose={onClose} onSubmit={submit} submitLabel={concept ? 'Save' : 'Add concept'}>
      <TextInput label="Name" required value={v.title} onChange={set('title')} error={errors.title} autoFocus />
      <div className="form-grid">
        <SelectInput label="Course" required value={v.courseId} onChange={(x) => setV((p) => ({ ...p, courseId: x, unitId: '' }))} options={courseOptions(data)} error={errors.courseId} />
        <SelectInput label="Unit or module" value={v.unitId ?? ''} onChange={set('unitId')} emptyLabel="Not in a unit" options={units.map((u) => ({ value: u.id, label: u.number != null ? `${u.number}. ${u.title}` : u.title }))} />
      </div>
      <div className="form-grid">
        <SelectInput
          label="Level"
          value={v.level}
          onChange={(x) => set('level')(x as ConceptLevel)}
          options={LEVELS.map((l) => ({ value: l.key, label: l.label }))}
          hint={LEVELS.find((l) => l.key === v.level)?.hint}
        />
        <SelectInput
          label="Template"
          value={v.template}
          onChange={(x) => set('template')(x as ConceptTemplate)}
          options={templates}
          hint={concept && v.template !== concept.template ? 'Everything you wrote is kept; new sections are added.' : (TEMPLATES[v.template as keyof typeof TEMPLATES]?.description ?? 'Your own section layout.')}
        />
      </div>
      <TextInput label="One-line summary" value={v.summary} onChange={set('summary')} hint="Shown in lists and on the concept map." />
      {!concept && <TextArea label="Definition, in your own words" value={v.definition} onChange={set('definition')} rows={3} hint="Optional. You can fill in every section afterwards." />}
      {errors.patientInfo && <p className="field-error" role="alert">{errors.patientInfo}</p>}
      {guard.ui}
    </FormModal>
  );
}

/* ───────────────────────── Question inbox form ───────────────────────── */

export const SOURCES: { value: QuestionSource; label: string }[] = [
  { value: 'lecture', label: 'Lecture' },
  { value: 'reading', label: 'Reading' },
  { value: 'clinical', label: 'Clinical' },
  { value: 'independent', label: 'Independent study' },
  { value: 'other', label: 'Somewhere else' },
];

export function QuestionForm({ data, question, defaults, onClose }: { data: StudyData; question?: LearningQuestion; defaults?: { courseId?: ID | null; conceptId?: ID | null }; onClose: () => void }) {
  const toast = useToast();
  const guard = usePatientGuard();
  const [v, setV] = useState({
    question: question?.question ?? '',
    courseId: question?.courseId ?? defaults?.courseId ?? '',
    conceptId: question?.conceptId ?? defaults?.conceptId ?? '',
    capturedIn: question?.capturedIn ?? ('lecture' as QuestionSource),
    capturedDetail: question?.capturedDetail ?? '',
    priority: question?.priority ?? ('normal' as LearningQuestion['priority']),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  const concepts = data.concepts.filter((c) => !v.courseId || c.courseId === v.courseId);
  const submit = async () => {
    setErrors({});
    try {
      await guard.run((ok) => saveLearningQuestion({ ...v, courseId: v.courseId || null, conceptId: v.conceptId || null }, question?.id, { confirmedNoPatientInfo: ok }));
      toast(question ? 'Question saved.' : 'Question added to your inbox.');
    } catch (e) {
      if (e instanceof ValidationError) {
        setErrors(e.fields);
        return false;
      }
      throw e;
    }
  };
  return (
    <FormModal title={question ? 'Edit question' : 'Add a question'} onClose={onClose} onSubmit={submit} submitLabel={question ? 'Save' : 'Add question'}>
      <TextArea label="Your question" required value={v.question} onChange={set('question')} rows={3} error={errors.question} hint="Keep it general — no patient names, dates of birth or room numbers." />
      <div className="form-grid">
        <SelectInput label="Course" value={v.courseId ?? ''} onChange={(x) => setV((p) => ({ ...p, courseId: x, conceptId: '' }))} emptyLabel="No course" options={courseOptions(data)} />
        <SelectInput label="Related concept" value={v.conceptId ?? ''} onChange={set('conceptId')} emptyLabel="None yet" options={concepts.map((c) => ({ value: c.id, label: c.title }))} />
      </div>
      <div className="form-grid">
        <SelectInput label="Where it came up" value={v.capturedIn} onChange={(x) => set('capturedIn')(x as QuestionSource)} options={SOURCES} />
        <SelectInput label="Priority" value={v.priority} onChange={(x) => set('priority')(x as LearningQuestion['priority'])} options={[{ value: 'high', label: 'High' }, { value: 'normal', label: 'Normal' }, { value: 'low', label: 'Low' }]} />
      </div>
      <TextInput label="Detail" value={v.capturedDetail} onChange={set('capturedDetail')} hint="e.g. “Week 3 lecture, slide 12”." />
      {errors.patientInfo && <p className="field-error" role="alert">{errors.patientInfo}</p>}
      {guard.ui}
    </FormModal>
  );
}

/* ───────────────────────── Small helpers ───────────────────────── */

export const levelOf = (k: ConceptLevel) => levelLabel(k);
export { MASTERY };
