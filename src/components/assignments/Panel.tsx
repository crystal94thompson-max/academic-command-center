import { Archive, ArrowDown, ArrowUp, CheckCircle2, Download, Inbox, Paperclip, Play, Plus, Repeat, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { DuplicateError, recordGrade, scheduleStudy, startFocus, toggleStep, uploadDocument, MAX_UPLOAD_BYTES } from '../../db/actions';
import {
  addSubtask,
  applyTemplate,
  deleteAssignment,
  deleteSubtask,
  fileFromInbox,
  moveSubtask,
  saveTaskTemplate,
  setPriorityOverride,
  setStage,
  updateSubtask,
  ValidationError,
} from '../../db/assignmentActions';
import { db } from '../../db/database';
import { LinkedConcepts } from '../study/Linked';
import { archiveRecord, deleteRecord, describeImpact, getImpact, restoreRecord } from '../../db/repository';
import type { Assignment, AssignmentKind, AssignmentSubtask, PriorityLevel } from '../../db/schema';
import { dateKey, formatMinutes, isDone } from '../../lib/academics';
import {
  actualSpent,
  ASSIGNMENT_CATEGORIES,
  BUILT_IN_TEMPLATES,
  blockers,
  countdown,
  isInbox,
  kindLabel,
  PRIORITY_LEVELS,
  targetInfo,
} from '../../lib/assignments';
import { formatDate, formatTime } from '../../lib/format';
import { sortUnits, unitName } from '../../lib/courses';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { ExtLink } from '../courses/bits';
import { splitISO, toISO } from '../dashboard/context';
import { Button, ConfirmDialog, Modal, Notice, ProgressBar, SelectInput, TextInput } from '../ui';
import { AssistantList } from '../schedule/Assistant';
import { useScheduleData } from '../../hooks/useCalendarData';
import type { Suggestion } from '../../lib/scheduling';
import { AssignmentFlags, CourseChip, courseOptions, DeadlineBadge, deadlineOf, PriorityBadge, StageSelect } from './bits';
import { AutoField, InstantCheck, numOrNull, SaveIndicator, useAutosave } from './fields';
import { useAssignmentModel, type AssignmentModel } from './model';
import { RecurrenceForm } from './RecurrenceForm';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The assignment detail side panel. Opens over any page (no navigation), and
 * every field saves itself.
 */
export function AssignmentPanel({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const model = useAssignmentModel();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, []);
  const a = model?.data.assignments.find((x) => x.id === id);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      {!model ? (
        <div className="sheet-body" aria-busy="true" />
      ) : !a ? (
        <div className="sheet-body stack-sm">
          <h2 id={titleId}>Assignment not found</h2>
          <p>It may have been deleted.</p>
          <Button onClick={onClose}>Close</Button>
        </div>
      ) : (
        <PanelBody key={a.id} a={a} model={model} titleId={titleId} onClose={onClose} onOpen={onOpen} />
      )}
    </dialog>
  );
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="sheet-section" aria-label={title}>
      <div className="sheet-section-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function PanelBody({ a, model, titleId, onClose, onOpen }: { a: Assignment; model: AssignmentModel; titleId: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const navigate = useNavigate();
  const { state, errors, save } = useAutosave(a.id);
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const [editRule, setEditRule] = useState(false);
  const { now, data } = model;
  const course = a.courseId ? model.courseById.get(a.courseId) : undefined;
  const p = model.priorities.get(a.id);
  const steps = model.stepsOf(a.id);
  const dl = deadlineOf(a, now, prefs.weekStartsOn);
  const target = targetInfo(a, now);
  const spent = actualSpent(a, data.sessions);
  const rule = a.recurrenceId ? data.recurrenceRules.find((r) => r.id === a.recurrenceId) : undefined;
  const waiting = blockers(a, model.active).filter((b) => !isDone(b));

  const archive = async () => {
    await archiveRecord('assignments', a.id);
    onClose();
    toast(`Archived “${a.title}”.`, { label: 'Undo', run: () => restoreRecord('assignments', a.id) });
  };

  return (
    <>
      <header className="sheet-head">
        <div className="sheet-head-main">
          <p className="eyebrow">
            <CourseChip course={course} /> · {kindLabel(a.kind)}
          </p>
          <h2 id={titleId} tabIndex={-1} className="sheet-title">
            {a.title}
          </h2>
          <div className="badges">
            <DeadlineBadge info={dl} />
            {p && !isDone(a) && <PriorityBadge level={p.level} overridden={p.overridden} />}
            <AssignmentFlags a={a} />
          </div>
        </div>
        <Button variant="ghost" className="icon-btn" aria-label="Close assignment details" onClick={onClose}>
          <X size={22} aria-hidden />
        </Button>
      </header>

      <div className="sheet-body">
        <SaveIndicator state={state} />
        {isInbox(a) && (
          <Notice tone="gold" icon={<Inbox size={18} aria-hidden />}>
            <p>
              <strong>In your Assignment Inbox.</strong> {!a.courseId ? 'Choose a course' : !a.dueAt ? 'Add the due date' : 'Check the details'} below, then file it.
            </p>
            {a.courseId && (
              <Button size="sm" className="mt-2" onClick={async () => { await fileFromInbox(a.id); toast(`Filed “${a.title}”.`); }}>
                File it
              </Button>
            )}
          </Notice>
        )}

        <Section title="Overview">
          <dl className="facts">
            <div>
              <dt>Due</dt>
              <dd>{a.dueAt ? `${formatDate(a.dueAt)}, ${formatTime(a.dueAt, prefs.timeFormat)}` : 'Not set'}</dd>
            </div>
            <div>
              <dt>Time left</dt>
              <dd>{isDone(a) ? '—' : countdown(a.dueAt, now) ?? 'No due date yet'}</dd>
            </div>
            <div>
              <dt>Work left</dt>
              <dd>{p?.remaining.minutes == null ? 'No estimate yet' : `${formatMinutes(p.remaining.minutes)}${p.remaining.partial ? '+' : ''}`}</dd>
            </div>
            <div>
              <dt>Time spent</dt>
              <dd>{spent ? formatMinutes(spent) : 'None logged'}</dd>
            </div>
          </dl>
          {target && <p className={`small ${target.passed ? 'text-danger' : 'muted'}`}>{target.label}{target.afterDue ? ' — this is after the due date.' : ''}</p>}
          {p?.progress != null && (
            <div className="inline-progress mt-2">
              <ProgressBar value={p.progress} label={`Progress on ${a.title}`} />
              <span className="small">{p.progress}%</span>
            </div>
          )}
          <div className="row-actions mt-3 align-end">
            <StageSelect a={a} onChange={async (s) => { await setStage(a.id, s); toast(`Moved to ${s === 'review' ? 'Ready for review' : s === 'ready' ? 'Ready to submit' : s.replace('_', ' ')}.`); }} />
            {!isDone(a) && (
              <Button
                size="sm"
                onClick={async () => {
                  await startFocus({ key: `a:${a.id}`, title: `Work on ${a.title}`, courseId: a.courseId, assignmentId: a.id });
                  onClose();
                  navigate('/');
                }}
              >
                <Play size={16} aria-hidden /> Start focus session
              </Button>
            )}
          </div>
          {waiting.length > 0 && <p className="small muted mt-2">Waiting on: {waiting.map((w) => w.title).join(', ')}</p>}
        </Section>

        {p && !isDone(a) && (
          <Section title="Why this priority">
            <ul className="reason-list">
              {p.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <SelectInput
              label="Priority"
              value={a.priorityOverride ?? ''}
              onChange={async (v) => {
                await setPriorityOverride(a.id, (v || null) as PriorityLevel | null);
              }}
              emptyLabel={`Use the suggestion (${p.suggested})`}
              options={PRIORITY_LEVELS}
            />
          </Section>
        )}

        <StepsSection a={a} steps={steps} model={model} />

        <Section title="Details">
          <DetailsFields a={a} model={model} save={save} errors={errors} />
        </Section>

        <Section title="Instructions & rubric">
          <AutoField label="Instructions" initial={a.description ?? ''} onCommit={(v) => save({ description: v })} multiline rows={6} error={errors.description} hint="Paste them from your course site — nothing is changed." />
          <AutoField label="Rubric" initial={a.rubric ?? ''} onCommit={(v) => save({ rubric: v })} multiline rows={5} error={errors.rubric} />
        </Section>

        <AttachmentsSection a={a} model={model} />
        <StudySection a={a} model={model} />
        {a.courseId && (
          <Section title="Related concepts">
            <LinkedConcepts table="assignments" id={a.id} courseId={a.courseId} conceptIds={a.conceptIds ?? []} title={`Concepts for ${a.title}`} />
          </Section>
        )}

        <Section title="Notes">
          <AutoField label="Your notes" initial={a.notes ?? ''} onCommit={(v) => save({ notes: v })} multiline rows={4} error={errors.notes} />
        </Section>

        <GradeSection a={a} model={model} />

        <Section title="Submission">
          <p className="small">
            {a.submittedAt ? <>Submitted {formatDate(a.submittedAt)}, {formatTime(a.submittedAt, prefs.timeFormat)}{a.dueAt && a.submittedAt > a.dueAt ? ' — after the due date' : ''}.</> : 'Not submitted yet.'}
          </p>
          <AutoField label="Submission link" type="url" initial={a.submissionUrl ?? ''} onCommit={(v) => save({ submissionUrl: v })} error={errors.submissionUrl} placeholder="https://" />
          {a.submissionUrl && /^https?:\/\//.test(a.submissionUrl) && (
            <p className="small">
              <ExtLink href={a.submissionUrl}>Open the submission page</ExtLink>
            </p>
          )}
          <AutoField label="Confirmation number or note" initial={a.submissionConfirmation ?? ''} onCommit={(v) => save({ submissionConfirmation: v })} error={errors.submissionConfirmation} hint="E.g. the receipt number from Canvas or Brightspace." />
          {!isDone(a) && (
            <Button
              className="mt-2"
              onClick={async () => {
                await setStage(a.id, 'submitted');
                toast(`Marked “${a.title}” as submitted.`);
              }}
            >
              <CheckCircle2 size={18} aria-hidden /> Mark as submitted
            </Button>
          )}
        </Section>

        <Section title="Repeating">
          {rule ? (
            <div className="stack-sm">
              <p className="small">
                <Repeat size={14} aria-hidden /> “{rule.title}” repeats {rule.frequency === 'biweekly' ? 'every two weeks' : 'every week'} on {WEEKDAYS[rule.dueWeekday]} at {rule.dueTime}, until {formatDate(`${rule.endDate}T12:00:00`)}.
                {rule.paused ? ' Paused.' : ''}
              </p>
              <Button size="sm" onClick={() => setEditRule(true)}>
                Edit repeating schedule
              </Button>
            </div>
          ) : a.courseId ? (
            <div className="stack-sm">
              <p className="small muted">For weekly discussion posts, quizzes, readings and similar work.</p>
              <Button size="sm" onClick={() => setEditRule(true)}>
                <Repeat size={16} aria-hidden /> Make this repeat
              </Button>
            </div>
          ) : (
            <p className="small muted">Choose a course first to make it repeat.</p>
          )}
        </Section>
      </div>

      <footer className="sheet-foot">
        <Button variant="ghost" onClick={archive}>
          <Archive size={16} aria-hidden /> Archive
        </Button>
        <Button variant="ghost" onClick={async () => setConfirmDelete(describeImpact('assignments', await getImpact('assignments', a.id)))}>
          <Trash2 size={16} aria-hidden /> Delete
        </Button>
        <span className="grow" />
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </footer>

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete this assignment?"
        body={
          <p>
            “{a.title}” will be permanently removed with its steps. Grades, files and study sessions are kept. {a.recurrenceId ? 'This occurrence will not be created again.' : ''} <strong>Archive</strong> keeps it without cluttering your lists.
          </p>
        }
        details={confirmDelete ?? []}
        confirmLabel="Delete permanently"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          await deleteAssignment(a.id);
          setConfirmDelete(null);
          onClose();
          toast(`Deleted “${a.title}”.`);
        }}
      />
      {editRule && a.courseId && (
        <RecurrenceForm
          ruleId={rule?.id}
          from={rule ? undefined : a}
          onClose={() => setEditRule(false)}
          onSaved={(firstId) => {
            setEditRule(false);
            if (firstId && firstId !== a.id) onOpen(firstId);
          }}
        />
      )}
    </>
  );
}

/* ───────────────────────── Details ───────────────────────── */

function DetailsFields({ a, model, save, errors }: { a: Assignment; model: AssignmentModel; save: ReturnType<typeof useAutosave>['save']; errors: Record<string, string> }) {
  const { data } = model;
  const due = splitISO(a.dueAt);
  const avail = splitISO(a.availableAt);
  const target = splitISO(a.targetAt);
  const course = a.courseId ? model.courseById.get(a.courseId) : undefined;
  const cats = data.categories.filter((c) => c.archived === 0 && c.courseId === a.courseId);
  const units = sortUnits(data.units.filter((u) => u.archived === 0 && u.courseId === a.courseId));
  const others = model.active
    .filter((x) => x.id !== a.id && (!a.courseId || x.courseId === a.courseId) && (!isDone(x) || a.dependsOn?.includes(x.id)))
    .sort((x, y) => (x.dueAt ?? '9').localeCompare(y.dueAt ?? '9'))
    .slice(0, 40);
  const depId = useId();
  const { prefs } = usePreferences();
  // Changing an official deadline that is already set needs a clear yes.
  const [pendingDue, setPendingDue] = useState<string | null | undefined>(undefined);
  const [dueKey, setDueKey] = useState(0);
  const changeDue = (next: string | null) => {
    if (!a.dueAt || next === a.dueAt) return save({ dueAt: next });
    setPendingDue(next);
  };
  return (
    <div className="stack-sm">
      <ConfirmDialog
        open={pendingDue !== undefined}
        title="Change the official due date?"
        body={
          <p>
            From <strong>{a.dueAt ? `${formatDate(a.dueAt)}, ${formatTime(a.dueAt, prefs.timeFormat)}` : 'none'}</strong> to <strong>{pendingDue ? `${formatDate(pendingDue)}, ${formatTime(pendingDue, prefs.timeFormat)}` : 'no due date'}</strong>. Only do this if your instructor changed it. To plan to finish earlier, set your target date instead.
          </p>
        }
        confirmLabel="Change due date"
        cancelLabel="Keep the current date"
        onCancel={() => {
          setPendingDue(undefined);
          setDueKey((k) => k + 1);
        }}
        onConfirm={async () => {
          await save({ dueAt: pendingDue ?? null });
          setPendingDue(undefined);
        }}
      />
      <AutoField label="Title" initial={a.title} onCommit={(v) => save({ title: v })} error={errors.title} />
      <div className="form-grid">
        <SelectInput
          label="Course"
          value={a.courseId ?? ''}
          onChange={(v) => save({ courseId: v || null, categoryId: null, unitId: null })}
          emptyLabel="— Not chosen yet —"
          options={courseOptions(model.courses, model.terms, data.schools)}
          error={errors.courseId}
        />
        <SelectInput label="Category" value={a.kind ?? 'assignment'} onChange={(v) => save({ kind: v as AssignmentKind })} options={ASSIGNMENT_CATEGORIES} />
        {cats.length > 0 && <SelectInput label="Grading category" value={a.categoryId ?? ''} onChange={(v) => save({ categoryId: v || null })} emptyLabel="— None —" options={cats.map((c) => ({ value: c.id, label: c.weight != null ? `${c.name} (${c.weight}%)` : c.name }))} />}
        {units.length > 0 && <SelectInput label="Week or module" value={a.unitId ?? ''} onChange={(v) => save({ unitId: v || null })} emptyLabel="— None —" options={units.map((u) => ({ value: u.id, label: unitName(course ?? {}, u) }))} />}
      </div>
      <div className="form-grid">
        <AutoField key={`dd${dueKey}`} label="Due date" type="date" initial={due.date} onCommit={(v) => changeDue(v ? toISO(v, due.time || '23:59') : null)} error={errors.dueAt} />
        <AutoField key={`dt${dueKey}`} label="Due time" type="time" initial={due.time} onCommit={(v) => (due.date ? changeDue(toISO(due.date, v || '23:59')) : undefined)} hint={due.date ? undefined : 'Set the date first.'} />
        <AutoField label="Available from" type="date" initial={avail.date} onCommit={(v) => save({ availableAt: v ? toISO(v, avail.time || '00:00') : null })} error={errors.availableAt} />
        <AutoField label="Your target date" type="date" initial={target.date} onCommit={(v) => save({ targetAt: v ? toISO(v, '17:00') : null })} hint="Optional: finish early, before the real deadline." />
      </div>
      <div className="form-grid">
        <AutoField label="Estimated time (minutes)" type="number" min={0} initial={a.estimatedMinutes != null ? String(a.estimatedMinutes) : ''} onCommit={(v) => save({ estimatedMinutes: numOrNull(v) })} error={errors.estimatedMinutes} hint="Leave blank if unsure." />
        <AutoField label="Time already spent (minutes)" type="number" min={0} initial={a.actualMinutes != null ? String(a.actualMinutes) : ''} onCommit={(v) => save({ actualMinutes: numOrNull(v) })} error={errors.actualMinutes} hint="Study-timer sessions are added on top." />
        <AutoField label="Total points" type="number" min={0} initial={a.pointsPossible != null ? String(a.pointsPossible) : ''} onCommit={(v) => save({ pointsPossible: numOrNull(v) })} error={errors.pointsPossible} />
        <AutoField label="Weight (% of course grade)" type="number" min={0} max={100} initial={a.weightPercent != null ? String(a.weightPercent) : ''} onCommit={(v) => save({ weightPercent: numOrNull(v) })} error={errors.weightPercent} hint="Only if your syllabus states it." />
      </div>
      {a.dueAt && a.availableAt && a.availableAt > a.dueAt && <p className="field-error">It opens after it is due. Check the dates.</p>}
      {others.length > 0 && (
        <fieldset className="field">
          <legend>Must be finished first</legend>
          <div className="dep-list" id={depId}>
            {others.map((o) => (
              <label key={o.id} className="check">
                <input
                  type="checkbox"
                  checked={!!a.dependsOn?.includes(o.id)}
                  onChange={(e) => save({ dependsOn: e.target.checked ? [...(a.dependsOn ?? []), o.id] : (a.dependsOn ?? []).filter((d) => d !== o.id) })}
                />
                <span>
                  {o.title}
                  {o.dueAt ? <span className="muted small"> · {formatDate(o.dueAt)}</span> : null}
                </span>
              </label>
            ))}
          </div>
          {errors.dependsOn && <span className="field-error">{errors.dependsOn}</span>}
        </fieldset>
      )}
    </div>
  );
}

/* ───────────────────────── Steps ───────────────────────── */

function StepsSection({ a, steps, model }: { a: Assignment; steps: AssignmentSubtask[]; model: AssignmentModel }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tpl, setTpl] = useState('');
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AssignmentSubtask | null>(null);
  const mine = model.data.taskTemplates.filter((t) => t.archived === 0);
  const suggested = BUILT_IN_TEMPLATES.find((t) => t.kinds.includes(a.kind ?? 'assignment'));
  const done = steps.filter((s) => s.done === 1).length;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const m = numOrNull(minutes);
    try {
      await addSubtask(a.id, { title, estimatedMinutes: m, dueOn: dueOn || null });
      setTitle('');
      setMinutes('');
      setDueOn('');
    } catch (err) {
      setError(err instanceof ValidationError ? Object.values(err.fields)[0] : err instanceof Error ? err.message : 'That step could not be added.');
    }
  };
  const apply = async () => {
    const t = tpl.startsWith('mine:') ? mine.find((x) => x.id === tpl.slice(5)) : BUILT_IN_TEMPLATES.find((x) => x.id === tpl.slice(6));
    if (!t) return;
    const list = 'kinds' in t ? t.steps.map((s) => ({ title: s })) : t.steps;
    const n = await applyTemplate(a.id, list);
    toast(n ? `Added ${n} step${n === 1 ? '' : 's'} from “${t.name}”.` : 'Those steps are already here.');
    setTpl('');
  };

  return (
    <Section title="Steps" action={steps.length > 0 ? <span className="small muted">{done} of {steps.length} done</span> : undefined}>
      {steps.length === 0 ? (
        <p className="small muted">Break it into small steps — progress is worked out from the ones you tick off.</p>
      ) : (
        <ul className="list step-list">
          {steps.map((s, i) => (
            <li key={s.id} className={`list-row compact ${s.done ? 'is-done' : ''}`}>
              <InstantCheck className="step-check" checked={s.done === 1} label={s.title} onToggle={() => toggleStep(s.id)} />
              <div className="grow">
                <StepTitle step={s} />
                <div className="step-meta">
                  <StepNumber step={s} />
                  <StepDue step={s} />
                </div>
              </div>
              <span className="row-actions">
                <Button size="sm" variant="ghost" className="icon-btn" disabled={i === 0} onClick={() => moveSubtask(s.id, -1)} aria-label={`Move ${s.title} up`}>
                  <ArrowUp size={16} aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" className="icon-btn" disabled={i === steps.length - 1} onClick={() => moveSubtask(s.id, 1)} aria-label={`Move ${s.title} down`}>
                  <ArrowDown size={16} aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" className="icon-btn" onClick={() => setPendingDelete(s)} aria-label={`Delete step ${s.title}`}>
                  <Trash2 size={16} aria-hidden />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form className="step-add" onSubmit={add}>
        <TextInput label="New step" value={title} onChange={setTitle} error={error ?? undefined} />
        <TextInput label="Minutes (optional)" type="number" min={0} value={minutes} onChange={setMinutes} />
        <TextInput label="Step deadline (optional)" type="date" value={dueOn} onChange={setDueOn} />
        <Button type="submit">
          <Plus size={16} aria-hidden /> Add step
        </Button>
      </form>
      <div className="step-templates">
        <SelectInput
          label="Add steps from a template"
          value={tpl}
          onChange={setTpl}
          emptyLabel="— Choose a template —"
          options={[
            ...(mine.length ? [{ group: 'Your templates', options: mine.map((t) => ({ value: `mine:${t.id}`, label: t.name })) }] : []),
            { group: suggested ? `Starting points (suggested: ${suggested.name})` : 'Starting points', options: BUILT_IN_TEMPLATES.map((t) => ({ value: `built:${t.id}`, label: t.name })) },
          ]}
          hint="Only steps you do not already have are added. Edit them freely afterwards."
        />
        <span className="row-actions">
          <Button size="sm" disabled={!tpl} onClick={apply}>
            Add these steps
          </Button>
          {steps.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setSaveAs(`${kindLabel(a.kind)} steps`)}>
              Save these steps as a template
            </Button>
          )}
        </span>
      </div>
      {saveAs !== null && (
        <SaveTemplate
          initial={saveAs}
          onCancel={() => setSaveAs(null)}
          onSave={async (name) => {
            await saveTaskTemplate({ name, kind: a.kind ?? null, steps: steps.map((s) => ({ title: s.title, minutes: s.estimatedMinutes ?? null })) });
            setSaveAs(null);
            toast(`Saved the template “${name}”.`);
          }}
        />
      )}
      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this step?"
        body={<p>“{pendingDelete?.title}” will be removed from this assignment.</p>}
        confirmLabel="Delete step"
        onCancel={() => setPendingDelete(null)}
        onConfirm={async () => {
          await deleteSubtask(pendingDelete!.id);
          setPendingDelete(null);
        }}
      />
    </Section>
  );
}

function SaveTemplate({ initial, onCancel, onSave }: { initial: string; onCancel: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await onSave(name);
        } catch (err) {
          setError(err instanceof ValidationError ? Object.values(err.fields)[0] : err instanceof DuplicateError || err instanceof Error ? err.message : 'Not saved.');
        }
      }}
    >
      <TextInput label="Template name" value={name} onChange={setName} error={error ?? undefined} autoFocus />
      <span className="row-actions">
        <Button type="submit" size="sm" variant="primary">
          Save template
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </form>
  );
}

function StepTitle({ step }: { step: AssignmentSubtask }) {
  const [v, setV] = useState(step.title);
  useEffect(() => setV(step.title), [step.title]);
  return (
    <input
      className="step-title-input item-title"
      value={v}
      aria-label={`Rename step ${step.title}`}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() && v !== step.title && updateSubtask(step.id, { title: v })}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function StepNumber({ step }: { step: AssignmentSubtask }) {
  const [v, setV] = useState(step.estimatedMinutes != null ? String(step.estimatedMinutes) : '');
  return (
    <label className="step-mini">
      <span>Min</span>
      <input
        className="input input-xs"
        type="number"
        min={0}
        inputMode="numeric"
        value={v}
        aria-label={`Minutes for ${step.title}`}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          const n = numOrNull(v);
          if (n !== (step.estimatedMinutes ?? null) && (n == null || n >= 0)) void updateSubtask(step.id, { estimatedMinutes: n });
        }}
      />
    </label>
  );
}

function StepDue({ step }: { step: AssignmentSubtask }) {
  const overdue = !step.done && step.dueOn && step.dueOn < dateKey(new Date());
  return (
    <label className={`step-mini ${overdue ? 'text-danger' : ''}`}>
      <span>{overdue ? 'Was due' : 'By'}</span>
      <input className="input input-xs" type="date" value={step.dueOn ?? ''} aria-label={`Deadline for ${step.title}`} onChange={(e) => updateSubtask(step.id, { dueOn: e.target.value || null })} />
    </label>
  );
}

/* ───────────────────────── Files ───────────────────────── */

function AttachmentsSection({ a, model }: { a: Assignment; model: AssignmentModel }) {
  const toast = useToast();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; title: string } | null>(null);
  const docs = model.data.documents.filter((d) => d.archived === 0 && d.assignmentId === a.id);
  const download = async (id: string, name: string) => {
    const blob = await db.documentBlobs.get(id);
    if (!blob) return toast('That file is not stored on this device.');
    const url = URL.createObjectURL(blob.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <Section title="Files">
      {docs.length === 0 ? (
        <p className="small muted">No files attached yet.</p>
      ) : (
        <ul className="list">
          {docs.map((d) => (
            <li key={d.id} className="list-row compact">
              <Paperclip size={16} aria-hidden />
              <span className="grow">{d.title}</span>
              {d.fileName && (
                <Button size="sm" variant="ghost" onClick={() => download(d.id, d.fileName!)} aria-label={`Download ${d.title}`}>
                  <Download size={16} aria-hidden /> Download
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setPending({ id: d.id, title: d.title })} aria-label={`Remove ${d.title}`}>
                <Trash2 size={16} aria-hidden /> Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="field mt-2">
        <label htmlFor={inputId}>Attach a file</label>
        <input
          id={inputId}
          type="file"
          className="input"
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setError(null);
            if (f.size > MAX_UPLOAD_BYTES) return setError('That file is larger than 25 MB.');
            setBusy(true);
            try {
              await uploadDocument({ file: f, title: f.name.replace(/\.[^.]+$/, ''), kind: 'other', courseId: a.courseId, assignmentId: a.id, unitId: a.unitId ?? null });
              toast(`Attached “${f.name}”.`);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'That file could not be attached.');
            } finally {
              setBusy(false);
            }
          }}
        />
        <span className="hint">Stored only on this device, up to 25 MB.</span>
        {error && <span className="field-error" role="alert">{error}</span>}
      </div>
      <ConfirmDialog
        open={!!pending}
        title="Remove this file?"
        body={<p>“{pending?.title}” will be deleted from this device.</p>}
        confirmLabel="Delete file"
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          await deleteRecord('documents', pending!.id);
          setPending(null);
        }}
      />
    </Section>
  );
}

/* ───────────────────────── Study sessions ───────────────────────── */

function StudySection({ a, model }: { a: Assignment; model: AssignmentModel }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const sessions = model.data.sessions.filter((s) => s.archived === 0 && s.assignmentId === a.id).sort((x, y) => (y.plannedStart ?? '').localeCompare(x.plannedStart ?? ''));
  const [date, setDate] = useState(dateKey(new Date()));
  const [time, setTime] = useState('');
  const [mins, setMins] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [finding, setFinding] = useState(false);
  const planned = sessions.filter((s) => s.status !== 'skipped' && s.plannedStart && s.plannedEnd).reduce((n, s) => n + Math.round((Date.parse(s.plannedEnd!) - Date.parse(s.plannedStart!)) / 60000), 0);
  const actual = sessions.filter((s) => s.status === 'completed').reduce((n, s) => n + (s.actualMinutes ?? 0), 0);
  return (
    <Section title="Study sessions">
      {sessions.length > 0 && (
        <p className="small">
          Planned {formatMinutes(planned)} · done {formatMinutes(actual)}
          {a.estimatedMinutes ? ` · estimate ${formatMinutes(a.estimatedMinutes)}` : ''}. Moving study time never changes the due date.
        </p>
      )}
      {sessions.length === 0 ? (
        <p className="small muted">None yet.</p>
      ) : (
        <ul className="list">
          {sessions.map((s) => (
            <li key={s.id} className="list-row compact">
              <span className="grow">
                {s.plannedStart ? `${formatDate(s.plannedStart)}, ${formatTime(s.plannedStart, prefs.timeFormat)}` : s.title}
              </span>
              <span className="small muted">{s.status === 'completed' ? `Done · ${formatMinutes(s.actualMinutes ?? 0)}` : s.status === 'in_progress' ? 'In progress' : s.status === 'skipped' ? 'Skipped' : 'Planned'}</span>
            </li>
          ))}
        </ul>
      )}
      {!isDone(a) && (
        <Button size="sm" className="mt-2" onClick={() => setFinding(true)}>
          <Sparkles size={16} aria-hidden /> Find time for this
        </Button>
      )}
      {finding && (
        <FindTimeModal
          a={a}
          onClose={() => setFinding(false)}
          onAdjust={(s) => {
            setDate(dateKey(s.start));
            setTime(`${String(s.start.getHours()).padStart(2, '0')}:${String(s.start.getMinutes()).padStart(2, '0')}`);
            setMins(String(Math.round((s.end.getTime() - s.start.getTime()) / 60000)));
            setFinding(false);
          }}
        />
      )}
      <form
        className="step-add mt-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const errs: Record<string, string> = {};
          if (!date) errs.date = 'Choose a day.';
          if (!time) errs.time = 'Choose a start time.';
          const m = Number(mins);
          if (!mins || !(m > 0) || m > 600) errs.mins = 'Use 1 to 600 minutes.';
          setErrors(errs);
          if (Object.keys(errs).length) return;
          await scheduleStudy({ title: `Work on ${a.title}`, courseId: a.courseId, assignmentId: a.id, examId: null, start: toISO(date, time)!, minutes: m, blockType: 'assignment' });
          toast('Study time scheduled.');
          setTime('');
          setMins('');
        }}
      >
        <TextInput label="Study day" type="date" value={date} onChange={setDate} error={errors.date} />
        <TextInput label="Start time" type="time" value={time} onChange={setTime} error={errors.time} />
        <TextInput label="Length (minutes)" type="number" min={1} value={mins} onChange={setMins} error={errors.mins} />
        <Button type="submit">Schedule study time</Button>
      </form>
    </Section>
  );
}

/** Suggestions for this assignment only, placed in your free time. Nothing is added until you accept. */
function FindTimeModal({ a, onClose, onAdjust }: { a: Assignment; onClose: () => void; onAdjust: (s: Suggestion) => void }) {
  const data = useScheduleData();
  return (
    <Modal open onClose={onClose} title={`Find time for ${a.title}`} wide actions={<Button onClick={onClose}>Close</Button>}>
      {!data ? <div aria-busy="true" style={{ minHeight: 120 }} /> : <AssistantList data={data} scope={{ assignmentId: a.id }} onAdjust={onAdjust} onOpenAssignment={onClose} />}
    </Modal>
  );
}

/* ───────────────────────── Grade ───────────────────────── */

function GradeSection({ a, model }: { a: Assignment; model: AssignmentModel }) {
  const toast = useToast();
  const grades = model.data.grades.filter((g) => g.archived === 0 && g.assignmentId === a.id);
  const [earned, setEarned] = useState('');
  const [possible, setPossible] = useState(a.pointsPossible != null ? String(a.pointsPossible) : '');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState<string | null>(null);
  const weight = model.priorities.get(a.id)?.weight;
  return (
    <Section title="Grade">
      {weight != null && <p className="small muted">Worth about {weight}% of the course grade.</p>}
      {grades.length > 0 ? (
        <ul className="list">
          {grades.map((g) => (
            <li key={g.id} className="list-row compact">
              <span className="grow">
                {g.pointsEarned != null && g.pointsPossible ? `${g.pointsEarned} / ${g.pointsPossible} (${Math.round((g.pointsEarned / g.pointsPossible) * 1000) / 10}%)` : g.pointsEarned != null ? `${g.pointsEarned} points` : g.outcome ?? 'Recorded'}
                {g.feedback ? <span className="small muted"> · {g.feedback}</span> : null}
              </span>
              <span className="small muted">{g.gradedAt ? formatDate(`${g.gradedAt.slice(0, 10)}T12:00:00`) : ''}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">No grade recorded.</p>
      )}
      {a.courseId ? (
        <form
          className="step-add mt-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const pe = numOrNull(earned);
            const pp = numOrNull(possible);
            if (pe == null || Number.isNaN(pe) || pe < 0) return setError('Enter the points you received.');
            if (pp != null && (Number.isNaN(pp) || pp <= 0)) return setError('Points possible must be more than zero.');
            setError(null);
            await recordGrade({ courseId: a.courseId!, assignmentId: a.id, examId: null, categoryId: a.categoryId ?? null, label: a.title, pointsEarned: pe, pointsPossible: pp, gradedAt: dateKey(new Date()), feedback });
            toast('Grade recorded. The course grade is updated.');
            setEarned('');
            setFeedback('');
          }}
        >
          <TextInput label="Points received" type="number" min={0} value={earned} onChange={setEarned} error={error ?? undefined} />
          <TextInput label="Out of" type="number" min={0} value={possible} onChange={setPossible} />
          <TextInput label="Feedback (optional)" value={feedback} onChange={setFeedback} />
          <Button type="submit">Record grade</Button>
        </form>
      ) : (
        <p className="small muted">Choose a course to record a grade.</p>
      )}
    </Section>
  );
}

