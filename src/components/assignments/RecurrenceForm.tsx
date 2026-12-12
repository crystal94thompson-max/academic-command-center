import { useState } from 'react';
import { DuplicateError } from '../../db/actions';
import { db } from '../../db/database';
import { deleteRecurrenceRule, saveRecurrenceRule, setRecurrencePaused, ValidationError, type RecurrenceInput } from '../../db/assignmentActions';
import type { Assignment, AssignmentKind, RepeatFrequency } from '../../db/schema';
import { addDays, dateKey } from '../../lib/academics';
import { ASSIGNMENT_CATEGORIES, BUILT_IN_TEMPLATES, occurrenceDates } from '../../lib/assignments';
import { useAcademicData, type AcademicData } from '../../hooks/useAcademicData';
import { useToast } from '../../state/Toast';
import { splitISO } from '../dashboard/context';
import { Button, ConfirmDialog, Modal, Notice, Segmented, SelectInput, Switch, TextArea, TextInput } from '../ui';
import { courseOptions } from './bits';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const REPEATING_KINDS: AssignmentKind[] = ['discussion', 'discussion_reply', 'quiz', 'seminar', 'reading', 'clinical', 'homework', 'lab', 'assignment', 'other'];

/**
 * Create or edit a repeating assignment (weekly discussion posts, quizzes,
 * readings, clinical paperwork…). Saving creates only what does not exist yet.
 */
type Props = { ruleId?: string; from?: Assignment; courseId?: string | null; onClose: () => void; onSaved?: (firstId?: string) => void };

export function RecurrenceForm(props: Props) {
  const data = useAcademicData();
  // Start the form only once your saved schedule has loaded, so nothing starts blank.
  return data ? <RecurrenceFormBody {...props} data={data} /> : null;
}

function RecurrenceFormBody({ ruleId, from, courseId, onClose, onSaved, data }: Props & { data: AcademicData }) {
  const toast = useToast();
  const rule = ruleId ? data.recurrenceRules.find((r) => r.id === ruleId) : undefined;
  const fromDue = splitISO(from?.dueAt);
  const initialCourse = rule?.courseId ?? from?.courseId ?? courseId ?? '';
  const term = (cid: string) => {
    const c = data.courses.find((x) => x.id === cid);
    return c?.termId ? data.terms.find((t) => t.id === c.termId) : undefined;
  };
  const courseEnd = (cid: string) => data.courses.find((x) => x.id === cid)?.endDate ?? term(cid)?.endDate ?? '';
  const [v, setV] = useState(() => ({
    courseId: initialCourse,
    title: rule?.title ?? from?.title.replace(/\s*\d+\s*$/, '') ?? '',
    kind: (rule?.kind ?? from?.kind ?? 'discussion') as AssignmentKind,
    frequency: (rule?.frequency ?? 'weekly') as RepeatFrequency,
    dueWeekday: String(rule?.dueWeekday ?? (from?.dueAt ? new Date(from.dueAt).getDay() : '')),
    dueTime: rule?.dueTime ?? fromDue.time ?? '',
    startDate: rule?.startDate ?? (from?.dueAt ? dateKey(addDays(new Date(from.dueAt), 1)) : dateKey(new Date())),
    endDate: rule?.endDate ?? (initialCourse ? courseEnd(initialCourse) : ''),
    estimate: rule?.estimatedMinutes != null ? String(rule.estimatedMinutes) : from?.estimatedMinutes != null ? String(from.estimatedMinutes) : '',
    points: rule?.pointsPossible != null ? String(rule.pointsPossible) : from?.pointsPossible != null ? String(from.pointsPossible) : '',
    steps: (rule?.steps ?? []).join('\n'),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [removeFuture, setRemoveFuture] = useState(true);
  const set = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x }));
  const courses = data.courses.filter((c) => c.archived === 0);
  const input: RecurrenceInput = {
    courseId: v.courseId,
    title: v.title,
    kind: v.kind,
    frequency: v.frequency,
    dueWeekday: v.dueWeekday === '' ? -1 : Number(v.dueWeekday),
    dueTime: v.dueTime,
    startDate: v.startDate,
    endDate: v.endDate,
    estimatedMinutes: v.estimate === '' ? null : Number(v.estimate),
    pointsPossible: v.points === '' ? null : Number(v.points),
    steps: v.steps.split('\n').map((s) => s.trim()).filter(Boolean),
  };
  const preview = v.startDate && v.endDate && v.dueWeekday !== '' ? occurrenceDates({ ...input }).length : 0;
  const tpl = BUILT_IN_TEMPLATES.find((t) => t.kinds.includes(v.kind));

  const submit = async () => {
    setBusy(true);
    setErrors({});
    try {
      const res = await saveRecurrenceRule(input, rule?.id);
      const parts = [
        res.created ? `${res.created} added` : null,
        res.updated ? `${res.updated} rescheduled` : null,
        res.removed ? `${res.removed} past the new end date archived` : null,
        res.alreadyThere ? `${res.alreadyThere} you had already entered` : null,
      ].filter(Boolean);
      toast(parts.length ? `Repeating “${input.title.trim()}”: ${parts.join(', ')}.` : 'Saved. Nothing new needed adding.');
      const first = (await db.assignments.where('recurrenceId').equals(res.id).filter((a) => a.archived === 0).sortBy('dueAt'))[0];
      onSaved?.(first?.id);
      onClose();
    } catch (err) {
      if (err instanceof ValidationError) setErrors(err.fields);
      else setErrors({ _: err instanceof DuplicateError || err instanceof Error ? err.message : 'That could not be saved.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        open
        wide
        onClose={onClose}
        title={rule ? 'Edit repeating assignment' : 'Repeating assignment'}
        actions={
          <>
            {rule && (
              <Button variant="ghost" onClick={() => setStopping(true)} className="mr-auto">
                Stop repeating
              </Button>
            )}
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={submit}>
              {rule ? 'Save schedule' : 'Create repeating assignment'}
            </Button>
          </>
        }
      >
        <div className="stack-sm">
          <p className="small muted">
            Each due date becomes its own assignment, numbered in order. Saving again never creates copies; untouched future ones follow schedule changes, and work you have started is left alone.
          </p>
          {errors._ && <Notice tone="danger">{errors._}</Notice>}
          <div className="form-grid">
            <SelectInput label="Course" required value={v.courseId} onChange={(x) => setV((p) => ({ ...p, courseId: x, endDate: p.endDate || courseEnd(x) }))} emptyLabel="— Choose —" options={courseOptions(courses, data.terms, data.schools)} error={errors.courseId} />
            <TextInput label="Title" required value={v.title} onChange={set('title')} error={errors.title} hint="A number is added: “Discussion post 1”, “2”…" />
            <SelectInput label="Category" value={v.kind} onChange={set('kind')} options={ASSIGNMENT_CATEGORIES.filter((c) => REPEATING_KINDS.includes(c.value))} />
          </div>
          <Segmented legend="How often" name="rec-frequency" value={v.frequency} onChange={(x) => setV((p) => ({ ...p, frequency: x }))} options={[{ value: 'weekly', label: 'Every week' }, { value: 'biweekly', label: 'Every two weeks' }]} />
          <div className="form-grid">
            <SelectInput label="Due day" required value={v.dueWeekday} onChange={set('dueWeekday')} emptyLabel="— Choose —" options={WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))} error={errors.dueWeekday} />
            <TextInput label="Due time" type="time" required value={v.dueTime} onChange={set('dueTime')} error={errors.dueTime} />
            <TextInput label="Starts" type="date" required value={v.startDate} onChange={set('startDate')} error={errors.startDate} hint={from && !rule ? 'Starts after the one you are viewing, so it is not repeated.' : undefined} />
            <TextInput label="Ends" type="date" required value={v.endDate} onChange={set('endDate')} error={errors.endDate} hint={term(v.courseId)?.endDate ? `The semester ends ${term(v.courseId)!.endDate}.` : 'Usually the last day of the semester.'} />
            <TextInput label="Estimated minutes each" type="number" min={0} value={v.estimate} onChange={set('estimate')} error={errors.estimatedMinutes} hint="Optional" />
            <TextInput label="Points each" type="number" min={0} value={v.points} onChange={set('points')} error={errors.pointsPossible} hint="Optional" />
          </div>
          <TextArea label="Steps for each one (one per line, optional)" value={v.steps} onChange={set('steps')} rows={4} />
          {tpl && !v.steps.trim() && (
            <Button size="sm" variant="ghost" onClick={() => setV((p) => ({ ...p, steps: tpl.steps.join('\n') }))}>
              Use the “{tpl.name}” starting steps
            </Button>
          )}
          {preview > 0 && <p className="small" role="status">This schedule has {preview} due date{preview === 1 ? '' : 's'}.</p>}
          {rule && <Switch label="Paused" description="While paused, nothing new is added." checked={rule.paused === 1} onChange={(on) => setRecurrencePaused(rule.id, on)} />}
        </div>
      </Modal>
      {rule && (
        <ConfirmDialog
          open={stopping}
          title="Stop repeating?"
          body={
            <div className="stack-sm">
              <p>The schedule is removed. Occurrences you have started, finished or graded are always kept.</p>
              <label className="check">
                <input type="checkbox" checked={removeFuture} onChange={(e) => setRemoveFuture(e.target.checked)} />
                <span>Also delete future ones you have not started</span>
              </label>
            </div>
          }
          confirmLabel="Stop repeating"
          onCancel={() => setStopping(false)}
          onConfirm={async () => {
            const n = await deleteRecurrenceRule(rule.id, { removeUntouchedFuture: removeFuture });
            setStopping(false);
            onClose();
            toast(n ? `Stopped repeating. ${n} future assignment${n === 1 ? '' : 's'} removed.` : 'Stopped repeating. Existing assignments are kept.');
          }}
        />
      )}
    </>
  );
}
