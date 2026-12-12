/**
 * Assignment & deadline actions (Phase 4): saving with validation, quick
 * capture into the inbox, the stage workflow, steps and templates, and
 * repeating assignments that never generate duplicates.
 *
 * Every write goes through the shared repository so the dashboard, courses,
 * semesters and calendar update together.
 */
import { db } from './database';
import { DuplicateError } from './actions';
import { createRecord, deleteRecord, nowISO, updateRecord } from './repository';
import type { Assignment, AssignmentKind, AssignmentStatus, AssignmentSubtask, ID, PriorityLevel, RecurrenceRule, RepeatFrequency, TaskTemplate } from './schema';
import { isDone, parseDateKey } from '../lib/academics';
import { findDuplicateAssignment, normalize } from '../lib/courses';
import { importanceFor, newSteps, occurrenceDates, occurrenceTitle } from '../lib/assignments';

/* ───────────────────────── Saving ───────────────────────── */

/** Every field you can edit on an assignment. */
export type AssignmentFields = Pick<
  Assignment,
  | 'courseId'
  | 'title'
  | 'kind'
  | 'categoryId'
  | 'unitId'
  | 'description'
  | 'availableAt'
  | 'dueAt'
  | 'targetAt'
  | 'estimatedMinutes'
  | 'actualMinutes'
  | 'priorityOverride'
  | 'pointsPossible'
  | 'weightPercent'
  | 'submissionUrl'
  | 'submissionConfirmation'
  | 'rubric'
  | 'notes'
  | 'dependsOn'
  | 'progressPercent'
>;

export class ValidationError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Please check the highlighted fields.');
    this.name = 'ValidationError';
  }
}

const num = (v: number | null | undefined) => v != null && !Number.isNaN(v);

/** Plain-language problems, keyed by field. Empty means it can be saved. */
export function validateAssignment(a: Partial<AssignmentFields>, selfId?: ID): Record<string, string> {
  const e: Record<string, string> = {};
  if (a.title !== undefined) {
    if (!a.title.trim()) e.title = 'Give it a title.';
    else if (a.title.trim().length > 200) e.title = 'Keep the title under 200 characters.';
  }
  if (a.availableAt && a.dueAt && a.availableAt > a.dueAt) e.availableAt = 'It opens after it is due. Check the dates.';
  for (const k of ['estimatedMinutes', 'actualMinutes', 'pointsPossible'] as const) {
    const v = a[k];
    if (num(v) && v! < 0) e[k] = 'Use zero or more.';
    if (v != null && Number.isNaN(v)) e[k] = 'Use a number.';
  }
  if (num(a.estimatedMinutes) && a.estimatedMinutes! > 10_000) e.estimatedMinutes = 'That is more than a week of nonstop work. Use minutes.';
  if (num(a.weightPercent) && (a.weightPercent! < 0 || a.weightPercent! > 100)) e.weightPercent = 'Use a percentage from 0 to 100.';
  if (num(a.progressPercent) && (a.progressPercent! < 0 || a.progressPercent! > 100)) e.progressPercent = 'Use 0 to 100.';
  if (a.submissionUrl?.trim() && !/^https?:\/\/\S+$/i.test(a.submissionUrl.trim())) e.submissionUrl = 'Use a full web address starting with https://';
  if (selfId && a.dependsOn?.includes(selfId)) e.dependsOn = 'An assignment cannot wait on itself.';
  return e;
}

const clean = (p: Partial<AssignmentFields>): Partial<Assignment> => {
  const out: Partial<Assignment> = { ...p };
  for (const k of ['title', 'description', 'rubric', 'notes', 'submissionConfirmation', 'submissionUrl'] as const) {
    if (typeof out[k] === 'string') (out as Record<string, unknown>)[k] = (out[k] as string).trim() || (k === 'title' ? '' : undefined);
  }
  if (p.dependsOn) out.dependsOn = [...new Set(p.dependsOn)];
  if (p.priorityOverride !== undefined) out.priority = importanceFor(p.priorityOverride ?? null);
  return out;
};

async function assertNotDuplicate(next: Pick<Assignment, 'courseId' | 'title' | 'dueAt'>, selfId?: ID) {
  const pool = next.courseId
    ? await db.assignments.where('courseId').equals(next.courseId).filter((a) => a.archived === 0 && a.id !== selfId).toArray()
    : await db.assignments.filter((a) => a.archived === 0 && !a.courseId && a.id !== selfId).toArray();
  const dup = findDuplicateAssignment(pool, next);
  if (dup) throw new DuplicateError(`“${dup.title}” is already ${next.courseId ? 'in this course' : 'in your inbox'}${dup.dueAt && next.dueAt ? ' with that due date' : ''}.`, dup.id);
}

/** Filed once it has a course and a due date; quick-captured items wait in the inbox until then. */
const inboxFlag = (a: Pick<Assignment, 'courseId' | 'dueAt' | 'inbox'>): 0 | 1 => (a.courseId && a.dueAt ? 0 : a.inbox === 1 ? 1 : a.courseId ? 0 : 1);

/** Creates an assignment. Steps are optional, one title per entry. */
export async function createAssignment(input: Partial<AssignmentFields> & { title: string; steps?: { title: string; minutes?: number | null }[]; inbox?: boolean }): Promise<Assignment> {
  const errors = validateAssignment(input);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return db.transaction('rw', db.assignments, db.assignmentSubtasks, async () => {
    const { steps, inbox, ...fields } = input;
    const data = clean(fields);
    const courseId = data.courseId ?? null;
    await assertNotDuplicate({ courseId, title: data.title!, dueAt: data.dueAt ?? null });
    const a = await createRecord('assignments', {
      kind: 'assignment',
      priority: 'normal',
      ...data,
      courseId,
      title: data.title!,
      status: 'not_started',
      inbox: inboxFlag({ courseId, dueAt: data.dueAt, inbox: inbox ? 1 : 0 }),
    });
    for (const [i, s] of newSteps([], steps ?? []).entries()) await createRecord('assignmentSubtasks', { assignmentId: a.id, title: s.title.trim(), sortOrder: i, done: 0, estimatedMinutes: s.minutes ?? null });
    return a;
  });
}

/**
 * Saves a change to one or more fields (the detail panel autosaves through
 * this). Validates the merged result and refuses duplicates.
 */
export async function updateAssignment(id: ID, patch: Partial<AssignmentFields>): Promise<Assignment> {
  return db.transaction('rw', db.assignments, async () => {
    const cur = await db.assignments.get(id);
    if (!cur) throw new Error('That assignment no longer exists.');
    const merged = { ...cur, ...patch };
    const errors = validateAssignment({ ...patch, availableAt: merged.availableAt, dueAt: merged.dueAt }, id);
    if (Object.keys(errors).length) throw new ValidationError(errors);
    const data = clean(patch);
    if ('title' in patch || 'courseId' in patch || 'dueAt' in patch) await assertNotDuplicate({ courseId: merged.courseId ?? null, title: data.title ?? cur.title, dueAt: merged.dueAt ?? null }, id);
    const next = { ...data, inbox: inboxFlag({ courseId: merged.courseId, dueAt: merged.dueAt, inbox: cur.inbox }) };
    await updateRecord('assignments', id, next);
    return { ...cur, ...next } as Assignment;
  });
}

/** Moves an inbox item out once you have checked it, as long as it has a course. */
export async function fileFromInbox(id: ID) {
  const a = await db.assignments.get(id);
  if (!a) return;
  if (!a.courseId) throw new ValidationError({ courseId: 'Choose a course first.' });
  await updateRecord('assignments', id, { inbox: 0 });
}

/* ───────────────────────── Quick capture ───────────────────────── */

export interface CaptureInput {
  title: string;
  courseId?: ID | null;
  description?: string;
  dueAt?: string | null;
  availableAt?: string | null;
  pointsPossible?: number | null;
  kind?: AssignmentKind;
}

/**
 * Only a title is needed. It goes to the Assignment Inbox until it has a
 * course and a due date — nothing is filled in for you.
 */
export function quickCapture(input: CaptureInput) {
  return createAssignment({ ...input, title: input.title, inbox: true });
}

/* ───────────────────────── Stages ───────────────────────── */

const OPEN_STAGES: AssignmentStatus[] = ['not_started', 'planning', 'in_progress', 'review', 'ready'];

/**
 * Moves an assignment to a stage (the Kanban board and every status menu use
 * this). Submitted and graded work stops counting as unfinished everywhere.
 */
export async function setStage(id: ID, status: AssignmentStatus) {
  const a = await db.assignments.get(id);
  if (!a) throw new Error('That assignment no longer exists.');
  const patch: Partial<Assignment> = { status };
  if ((status === 'submitted' || status === 'graded') && !a.submittedAt) patch.submittedAt = nowISO();
  if (OPEN_STAGES.includes(status)) patch.submittedAt = null;
  await updateRecord('assignments', id, patch);
}

export async function setPriorityOverride(id: ID, level: PriorityLevel | null) {
  await updateRecord('assignments', id, { priorityOverride: level, priority: importanceFor(level) });
}

/* ───────────────────────── Deleting ───────────────────────── */

/**
 * Deletes permanently (confirm first). Steps go with it; grades, files and
 * study sessions are kept but unlinked. A deleted repeating occurrence is
 * remembered so it is not generated again.
 */
export async function deleteAssignment(id: ID) {
  const a = await db.assignments.get(id);
  if (!a) return;
  await db.transaction('rw', db.assignments, db.recurrenceRules, async () => {
    if (a.recurrenceId && a.occurrenceKey) {
      const r = await db.recurrenceRules.get(a.recurrenceId);
      if (r) await updateRecord('recurrenceRules', r.id, { skippedKeys: [...new Set([...(r.skippedKeys ?? []), a.occurrenceKey])] });
    }
    const waiting = await db.assignments.filter((x) => !!x.dependsOn?.includes(id)).toArray();
    for (const w of waiting) await updateRecord('assignments', w.id, { dependsOn: w.dependsOn!.filter((d) => d !== id) });
  });
  return deleteRecord('assignments', id);
}

/* ───────────────────────── Steps ───────────────────────── */

export async function addSubtask(assignmentId: ID, input: { title: string; estimatedMinutes?: number | null; dueOn?: string | null }) {
  const title = input.title.trim();
  if (!title) throw new ValidationError({ title: 'Name the step.' });
  if (num(input.estimatedMinutes) && input.estimatedMinutes! < 0) throw new ValidationError({ estimatedMinutes: 'Use zero or more minutes.' });
  const mine = await db.assignmentSubtasks.where('assignmentId').equals(assignmentId).filter((s) => s.archived === 0).toArray();
  if (mine.some((s) => normalize(s.title) === normalize(title))) throw new DuplicateError(`“${title}” is already a step.`, mine.find((s) => normalize(s.title) === normalize(title))!.id);
  const order = mine.reduce((m, s) => Math.max(m, s.sortOrder + 1), 0);
  return createRecord('assignmentSubtasks', { assignmentId, title, sortOrder: order, done: 0, estimatedMinutes: input.estimatedMinutes ?? null, dueOn: input.dueOn || null });
}

export async function updateSubtask(id: ID, patch: Partial<Pick<AssignmentSubtask, 'title' | 'estimatedMinutes' | 'dueOn'>>) {
  if (patch.title !== undefined && !patch.title.trim()) throw new ValidationError({ title: 'Name the step.' });
  if (num(patch.estimatedMinutes) && patch.estimatedMinutes! < 0) throw new ValidationError({ estimatedMinutes: 'Use zero or more minutes.' });
  await updateRecord('assignmentSubtasks', id, { ...patch, ...(patch.title !== undefined ? { title: patch.title.trim() } : {}) });
}

export const deleteSubtask = (id: ID) => deleteRecord('assignmentSubtasks', id);

export async function moveSubtask(id: ID, dir: -1 | 1) {
  const s = await db.assignmentSubtasks.get(id);
  if (!s) return;
  const list = (await db.assignmentSubtasks.where('assignmentId').equals(s.assignmentId).filter((x) => x.archived === 0).toArray()).sort((a, b) => a.sortOrder - b.sortOrder);
  const i = list.findIndex((x) => x.id === id);
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.transaction('rw', db.assignmentSubtasks, async () => {
    for (const [k, x] of list.entries()) if (x.sortOrder !== k) await updateRecord('assignmentSubtasks', x.id, { sortOrder: k });
  });
}

/** Adds a template's steps that are not already there. Returns how many were added. */
export async function applyTemplate(assignmentId: ID, steps: { title: string; minutes?: number | null }[]): Promise<number> {
  return db.transaction('rw', db.assignmentSubtasks, async () => {
    const mine = await db.assignmentSubtasks.where('assignmentId').equals(assignmentId).filter((s) => s.archived === 0).toArray();
    const add = newSteps(mine.map((s) => s.title), steps);
    let order = mine.reduce((m, s) => Math.max(m, s.sortOrder + 1), 0);
    for (const s of add) await createRecord('assignmentSubtasks', { assignmentId, title: s.title.trim(), sortOrder: order++, done: 0, estimatedMinutes: s.minutes ?? null });
    return add.length;
  });
}

/** Saves your own reusable step list (e.g. from an assignment's current steps). */
export async function saveTaskTemplate(input: { name: string; kind?: AssignmentKind | null; steps: { title: string; minutes?: number | null }[] }, id?: ID): Promise<ID> {
  const name = input.name.trim();
  if (!name) throw new ValidationError({ name: 'Name the template.' });
  const steps = newSteps([], input.steps);
  if (!steps.length) throw new ValidationError({ steps: 'Add at least one step.' });
  const dup = (await db.taskTemplates.filter((t) => t.archived === 0 && t.id !== id).toArray()).find((t) => normalize(t.name) === normalize(name));
  if (dup) throw new DuplicateError(`You already have a template called “${dup.name}”.`, dup.id);
  const data: Partial<TaskTemplate> = { name, kind: input.kind ?? null, steps: steps.map((s) => ({ title: s.title.trim(), minutes: s.minutes ?? null })) };
  if (id) {
    await updateRecord('taskTemplates', id, data);
    return id;
  }
  return (await createRecord('taskTemplates', data as TaskTemplate)).id;
}

export const deleteTaskTemplate = (id: ID) => deleteRecord('taskTemplates', id);

/* ───────────────────────── Repeating assignments ───────────────────────── */

export interface RecurrenceInput {
  courseId: ID;
  title: string;
  kind: AssignmentKind;
  frequency: RepeatFrequency;
  dueWeekday: number;
  dueTime: string;
  startDate: string;
  endDate: string;
  categoryId?: ID | null;
  estimatedMinutes?: number | null;
  pointsPossible?: number | null;
  steps?: string[];
}

export function validateRecurrence(r: Partial<RecurrenceInput>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!r.courseId) e.courseId = 'Choose the course.';
  if (!r.title?.trim()) e.title = 'Give it a title, e.g. “Discussion post”.';
  if (r.dueWeekday == null || r.dueWeekday < 0 || r.dueWeekday > 6) e.dueWeekday = 'Choose the day it is due.';
  if (!r.dueTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.dueTime)) e.dueTime = 'Choose the time it is due.';
  if (!r.startDate) e.startDate = 'Choose when it starts.';
  if (!r.endDate) e.endDate = 'Choose when it ends (usually the semester’s last day).';
  if (r.startDate && r.endDate && r.endDate < r.startDate) e.endDate = 'The end date is before the start date.';
  if (r.startDate && r.endDate && !e.endDate && occurrenceDates({ startDate: r.startDate, endDate: r.endDate, dueWeekday: r.dueWeekday ?? 0, frequency: r.frequency ?? 'weekly' }).length === 0)
    e.endDate = 'There is no due day between these dates.';
  if (num(r.estimatedMinutes) && r.estimatedMinutes! < 0) e.estimatedMinutes = 'Use zero or more.';
  if (num(r.pointsPossible) && r.pointsPossible! < 0) e.pointsPossible = 'Use zero or more.';
  return e;
}

export interface GenerateResult {
  created: number;
  updated: number;
  removed: number;
  /** Already entered by hand with the same title and day. */
  alreadyThere: number;
}

const dueIso = (date: string, time: string) => {
  const d = parseDateKey(date);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

/** Untouched means nothing has been done to it yet, so it is safe to move or remove. */
const untouched = (a: Assignment, steps: AssignmentSubtask[]) =>
  a.status === 'not_started' && !a.submittedAt && !a.actualMinutes && !steps.some((s) => s.assignmentId === a.id && s.done === 1);

/**
 * Creates the rule's occurrences that do not exist yet. Running it again adds
 * nothing new; untouched future occurrences follow a changed schedule; ones
 * past a shortened end date are archived (never deleted). Work you have
 * started, finished or deleted is left alone.
 */
export async function generateOccurrences(ruleId: ID, now = new Date()): Promise<GenerateResult> {
  return db.transaction('rw', db.recurrenceRules, db.assignments, db.assignmentSubtasks, async () => {
    const rule = await db.recurrenceRules.get(ruleId);
    const res: GenerateResult = { created: 0, updated: 0, removed: 0, alreadyThere: 0 };
    if (!rule || rule.archived === 1 || rule.paused === 1) return res;
    const mine = await db.assignments.where('recurrenceId').equals(ruleId).toArray();
    const steps = mine.length ? await db.assignmentSubtasks.where('assignmentId').anyOf(mine.map((a) => a.id)).toArray() : [];
    const byKey = new Map(mine.filter((a) => a.occurrenceKey).map((a) => [a.occurrenceKey!, a]));
    const occ = occurrenceDates(rule);
    const keys = new Set(occ.map((o) => o.key));
    const skipped = new Set(rule.skippedKeys ?? []);
    const others = await db.assignments.where('courseId').equals(rule.courseId).filter((a) => a.archived === 0 && a.recurrenceId !== ruleId).toArray();

    for (const o of occ) {
      if (skipped.has(o.key)) continue;
      const title = occurrenceTitle(rule, o.n);
      const dueAt = dueIso(o.date, rule.dueTime);
      const have = byKey.get(o.key);
      if (have) {
        if (have.archived === 0 && untouched(have, steps) && new Date(have.dueAt ?? 0) > now && (have.dueAt !== dueAt || have.title !== title || have.kind !== rule.kind)) {
          await updateRecord('assignments', have.id, { dueAt, title, kind: rule.kind });
          res.updated++;
        }
        continue;
      }
      if (findDuplicateAssignment(others, { courseId: rule.courseId, title, dueAt })) {
        // Entered by hand already: remember it so a later schedule change cannot add a second copy.
        skipped.add(o.key);
        res.alreadyThere++;
        continue;
      }
      const a = await createRecord('assignments', {
        courseId: rule.courseId,
        categoryId: rule.categoryId ?? null,
        title,
        kind: rule.kind,
        dueAt,
        status: 'not_started',
        priority: 'normal',
        estimatedMinutes: rule.estimatedMinutes ?? null,
        pointsPossible: rule.pointsPossible ?? null,
        recurrenceId: rule.id,
        occurrenceKey: o.key,
        inbox: 0,
      });
      for (const [i, t] of (rule.steps ?? []).entries()) await createRecord('assignmentSubtasks', { assignmentId: a.id, title: t, sortOrder: i, done: 0 });
      res.created++;
    }

    if (res.alreadyThere) await updateRecord('recurrenceRules', rule.id, { skippedKeys: [...skipped] });
    const ts = nowISO();
    for (const a of mine) {
      if (a.archived === 1 || !a.occurrenceKey || keys.has(a.occurrenceKey)) continue;
      if (!untouched(a, steps) || new Date(a.dueAt ?? 0) <= now) continue;
      await db.assignments.update(a.id, { archived: 1, archivedAt: ts, updatedAt: ts });
      res.removed++;
    }
    return res;
  });
}

export async function saveRecurrenceRule(input: RecurrenceInput, id?: ID, now = new Date()): Promise<{ id: ID } & GenerateResult> {
  const errors = validateRecurrence(input);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const data = {
    ...input,
    title: input.title.trim(),
    steps: newSteps([], (input.steps ?? []).map((title) => ({ title }))).map((s) => s.title.trim()),
  };
  let ruleId = id;
  if (ruleId) await updateRecord('recurrenceRules', ruleId, data);
  else {
    const dup = (await db.recurrenceRules.where('courseId').equals(input.courseId).filter((r) => r.archived === 0).toArray()).find((r) => normalize(r.title) === normalize(data.title) && r.dueWeekday === data.dueWeekday);
    if (dup) throw new DuplicateError(`“${dup.title}” already repeats in this course on that day.`, dup.id);
    ruleId = (await createRecord('recurrenceRules', { ...data, skippedKeys: [], paused: 0 } as Omit<RecurrenceRule, keyof import('./schema').BaseRecord>)).id;
  }
  return { id: ruleId, ...(await generateOccurrences(ruleId, now)) };
}

export async function setRecurrencePaused(id: ID, paused: boolean) {
  await updateRecord('recurrenceRules', id, { paused: paused ? 1 : 0 });
}

/**
 * Stops a repeating assignment. Occurrences you have started or finished are
 * always kept; untouched future ones are removed only if you ask.
 */
export async function deleteRecurrenceRule(id: ID, opts: { removeUntouchedFuture: boolean }, now = new Date()): Promise<number> {
  let removed = 0;
  if (opts.removeUntouchedFuture) {
    const mine = await db.assignments.where('recurrenceId').equals(id).toArray();
    const steps = mine.length ? await db.assignmentSubtasks.where('assignmentId').anyOf(mine.map((a) => a.id)).toArray() : [];
    for (const a of mine) {
      if (untouched(a, steps) && !isDone(a) && new Date(a.dueAt ?? 0) > now) {
        await deleteRecord('assignments', a.id);
        removed++;
      }
    }
  }
  await deleteRecord('recurrenceRules', id);
  return removed;
}
