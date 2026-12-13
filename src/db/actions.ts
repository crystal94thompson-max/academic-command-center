/**
 * Academic actions: the operations the dashboard (and later the modules)
 * perform. Each one writes through the shared repository so relationships,
 * timestamps and live updates behave the same everywhere.
 */
import { db } from './database';
import { getPreferences, updatePreferences } from './preferences';
import { createRecord, newId, nowISO, updateRecord } from './repository';
import type {
  Assignment,
  AssignmentStatus,
  Course,
  DeliveryMode,
  ID,
  Recurrence,
  RoutineRun,
  RoutineTemplate,
  Weekday,
} from './schema';
import { routinePeriodKey } from '../lib/academics';
import { findDuplicateAssignment, findDuplicateCourse, findDuplicateEvent, findDuplicateInstructor } from '../lib/courses';
import type { DocumentKind, EventCategory } from './schema';

/** Thrown instead of saving a second copy of something that already exists. */
export class DuplicateError extends Error {
  constructor(
    message: string,
    public existingId: ID,
  ) {
    super(message);
    this.name = 'DuplicateError';
  }
}

/** Finds an instructor you already have (same name at the same school, or same email) or adds a new one. */
export async function ensureInstructor(input: { name: string; email?: string; schoolId?: ID | null }): Promise<ID | null> {
  const name = input.name.trim();
  if (!name) return null;
  const all = await db.instructors.where('archived').equals(0).toArray();
  const existing = findDuplicateInstructor(all, { name, email: input.email, schoolId: input.schoolId });
  if (existing) {
    if (!existing.email && input.email?.trim()) await updateRecord('instructors', existing.id, { email: input.email.trim() });
    return existing.id;
  }
  return (await createRecord('instructors', { schoolId: input.schoolId ?? null, name, email: input.email?.trim() || undefined })).id;
}

/* ───────────────────────── Courses ───────────────────────── */

export interface NewCourseInput {
  schoolId: ID;
  termId: ID | null;
  code: string;
  title: string;
  deliveryMode: DeliveryMode;
  credits: number | null;
  color: string;
  instructorName: string;
  instructorEmail: string;
  currentUnit: string;
  /** Lines such as "Exams 40" or "Discussions 15%". */
  categoriesText: string;
  meeting: { days: Weekday[]; startTime: string; endTime: string; location: string } | null;
}

/** Reads "Exams 40", "Exams: 40%", "Homework - 25" → { name, weight }. Lines without a number get no weight. */
export function parseCategories(text: string): { name: string; weight: number | null }[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(.*?)[\s:–-]*(\d+(?:\.\d+)?)\s*%?$/);
      return m && m[1].trim() ? { name: m[1].trim(), weight: Number(m[2]) } : { name: line, weight: null };
    });
}

export async function addCourse(input: NewCourseInput): Promise<Course> {
  return db.transaction('rw', db.tables, async () => {
    const dup = findDuplicateCourse(await db.courses.where('archived').equals(0).toArray(), { schoolId: input.schoolId, termId: input.termId, code: input.code, title: input.title });
    if (dup) throw new DuplicateError(`${dup.code} · ${dup.title} is already in this term. Nothing was added — open the existing course instead.`, dup.id);
    const instructorId = await ensureInstructor({ name: input.instructorName, email: input.instructorEmail, schoolId: input.schoolId });
    const term = input.termId ? await db.terms.get(input.termId) : undefined;
    const course = await createRecord('courses', {
      schoolId: input.schoolId,
      termId: input.termId,
      instructorId,
      programId: term?.programId ?? null,
      code: input.code.trim(),
      title: input.title.trim(),
      credits: input.credits,
      deliveryMode: input.deliveryMode,
      status: 'active',
      color: input.color,
      currentUnit: input.currentUnit.trim() || undefined,
    });
    const cats = parseCategories(input.categoriesText);
    for (const [i, c] of cats.entries()) await createRecord('gradingCategories', { courseId: course.id, name: c.name, weight: c.weight, sortOrder: i });
    if (input.meeting && input.meeting.days.length) {
      const recurrence: Recurrence = {
        frequency: 'weekly',
        daysOfWeek: input.meeting.days,
        startTime: input.meeting.startTime,
        endTime: input.meeting.endTime,
        startDate: term?.startDate ?? new Date().toISOString().slice(0, 10),
        endDate: term?.endDate ?? null,
      };
      await createRecord('classSchedules', {
        courseId: course.id,
        meetingType: input.deliveryMode === 'clinical' ? 'clinical' : input.deliveryMode === 'online_synchronous' ? 'online_live' : 'lecture',
        recurrence,
        location: input.meeting.location || undefined,
      });
    }
    return course;
  });
}

export const setCourseLook = (id: ID, patch: { color?: string; currentUnit?: string }) => updateRecord('courses', id, patch);

/* ───────────────────────── Assignments ───────────────────────── */

export interface NewAssignmentInput {
  courseId: ID;
  title: string;
  kind: Assignment['kind'];
  dueAt: string | null;
  priority: Assignment['priority'];
  estimatedMinutes: number | null;
  pointsPossible: number | null;
  categoryId: ID | null;
  description: string;
  /** One step per line. */
  stepsText: string;
  unitId?: ID | null;
}

export async function addAssignment(input: NewAssignmentInput): Promise<Assignment> {
  return db.transaction('rw', db.assignments, db.assignmentSubtasks, async () => {
    const dup = findDuplicateAssignment(await db.assignments.where('courseId').equals(input.courseId).filter((a) => a.archived === 0).toArray(), { courseId: input.courseId, title: input.title.trim(), dueAt: input.dueAt });
    if (dup) throw new DuplicateError(`“${dup.title}” is already in this course${dup.dueAt ? ' with that due date' : ''}. Nothing was added.`, dup.id);
    const a = await createRecord('assignments', {
      unitId: input.unitId ?? null,
      courseId: input.courseId,
      categoryId: input.categoryId,
      title: input.title.trim(),
      kind: input.kind,
      dueAt: input.dueAt,
      status: 'not_started',
      priority: input.priority,
      estimatedMinutes: input.estimatedMinutes,
      pointsPossible: input.pointsPossible,
      description: input.description.trim() || undefined,
    });
    const steps = input.stepsText.split('\n').map((s) => s.trim()).filter(Boolean);
    for (const [i, title] of steps.entries()) await createRecord('assignmentSubtasks', { assignmentId: a.id, title, sortOrder: i, done: 0 });
    return a;
  });
}

export async function setAssignmentStatus(id: ID, status: AssignmentStatus) {
  const patch: Partial<Assignment> = { status };
  if (status === 'submitted' || status === 'graded') {
    const a = await db.assignments.get(id);
    if (!a?.submittedAt) patch.submittedAt = nowISO();
  }
  if (['not_started', 'planning', 'in_progress', 'review', 'ready'].includes(status)) patch.submittedAt = null;
  await updateRecord('assignments', id, patch);
}

/** Manual percentage for assignments without steps. Moves status along gently. */
export async function setAssignmentProgress(id: ID, percent: number) {
  const a = await db.assignments.get(id);
  if (!a) return;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const patch: Partial<Assignment> = { progressPercent: p };
  if (p > 0 && a.status === 'not_started') patch.status = 'in_progress';
  await updateRecord('assignments', id, patch);
}

export async function toggleStep(stepId: ID) {
  await db.transaction('rw', db.assignmentSubtasks, db.assignments, async () => {
    const s = await db.assignmentSubtasks.get(stepId);
    if (!s) return;
    const done = s.done === 1 ? 0 : 1;
    await updateRecord('assignmentSubtasks', stepId, { done, doneAt: done ? nowISO() : null });
    const a = await db.assignments.get(s.assignmentId);
    if (a && done && a.status === 'not_started') await updateRecord('assignments', a.id, { status: 'in_progress' });
  });
}

export async function addStep(assignmentId: ID, title: string, estimatedMinutes: number | null) {
  const count = await db.assignmentSubtasks.where('assignmentId').equals(assignmentId).count();
  return createRecord('assignmentSubtasks', { assignmentId, title: title.trim(), sortOrder: count, done: 0, estimatedMinutes });
}

/* ───────────────────────── Grades ───────────────────────── */

export interface GradeInput {
  courseId: ID;
  assignmentId: ID | null;
  examId: ID | null;
  categoryId: ID | null;
  label: string;
  pointsEarned: number | null;
  pointsPossible: number | null;
  gradedAt: string;
  feedback: string;
  extraCredit?: boolean;
  outcome?: import('./schema').Grade['outcome'];
}

/** Records a grade and marks the linked assignment as graded or exam as completed. */
export async function recordGrade(input: GradeInput) {
  return db.transaction('rw', db.grades, db.assignments, db.exams, async () => {
    const { extraCredit, ...rest } = input;
    const g = await createRecord('grades', { ...rest, outcome: input.outcome ?? null, feedback: input.feedback || undefined, isProjection: 0, extraCredit: extraCredit ? 1 : 0 });
    if (input.assignmentId) {
      const a = await db.assignments.get(input.assignmentId);
      if (a && a.status !== 'excused') await updateRecord('assignments', a.id, { status: 'graded', submittedAt: a.submittedAt ?? nowISO() });
    }
    if (input.examId) await updateRecord('exams', input.examId, { status: 'completed' });
    return g;
  });
}

/* ───────────────────────── Study sessions & focus ───────────────────────── */

export interface FocusTarget {
  key: string;
  title: string;
  courseId?: ID | null;
  assignmentId?: ID | null;
  examId?: ID | null;
  conceptId?: ID | null;
}

/** Starts (or resumes) a timed study session and enters focus mode. */
export async function startFocus(target: FocusTarget) {
  const prefs = await getPreferences();
  if (prefs.focusSession) {
    await updatePreferences({ focusMode: true, focusSession: { ...prefs.focusSession, runningSince: prefs.focusSession.runningSince ?? nowISO() } });
    return prefs.focusSession.studySessionId;
  }
  const s = await createRecord('studySessions', {
    title: target.title,
    courseId: target.courseId ?? null,
    assignmentId: target.assignmentId ?? null,
    examId: target.examId ?? null,
    conceptId: target.conceptId ?? null,
    plannedStart: nowISO(),
    method: 'deep_work',
    status: 'in_progress',
  });
  await updatePreferences({ focusMode: true, focusSession: { targetKey: target.key, title: target.title, studySessionId: s.id, accumulatedSec: 0, runningSince: nowISO() } });
  return s.id;
}

export function elapsedSeconds(fs: { accumulatedSec: number; runningSince: string | null }, now = Date.now()) {
  return fs.accumulatedSec + (fs.runningSince ? Math.max(0, Math.floor((now - new Date(fs.runningSince).getTime()) / 1000)) : 0);
}

export async function pauseFocus() {
  const p = await getPreferences();
  if (!p.focusSession?.runningSince) return;
  await updatePreferences({ focusSession: { ...p.focusSession, accumulatedSec: elapsedSeconds(p.focusSession), runningSince: null } });
}

export async function resumeFocus() {
  const p = await getPreferences();
  if (!p.focusSession || p.focusSession.runningSince) return;
  await updatePreferences({ focusSession: { ...p.focusSession, runningSince: nowISO() } });
}

/** Leaving focus mode pauses the timer; your session waits to be resumed. */
export async function setFocusMode(on: boolean) {
  if (!on) await pauseFocus();
  await updatePreferences({ focusMode: on });
}

/** Ends the session and logs the actual minutes studied. */
export async function finishFocus(): Promise<number> {
  const p = await getPreferences();
  const fs = p.focusSession;
  if (!fs) return 0;
  const minutes = Math.round(elapsedSeconds(fs) / 60);
  const existing = await db.studySessions.get(fs.studySessionId);
  if (existing) await updateRecord('studySessions', fs.studySessionId, { status: 'completed', actualMinutes: (existing.actualMinutes ?? 0) + minutes, plannedEnd: existing.plannedEnd ?? nowISO() });
  await updatePreferences({ focusSession: null });
  return minutes;
}

export async function discardFocus() {
  const p = await getPreferences();
  if (p.focusSession) {
    const s = await db.studySessions.get(p.focusSession.studySessionId);
    if (s && !s.actualMinutes) await db.studySessions.delete(s.id);
  }
  await updatePreferences({ focusSession: null });
}

export interface ScheduleStudyInput {
  title: string;
  courseId: ID | null;
  assignmentId: ID | null;
  examId: ID | null;
  start: string;
  minutes: number;
  blockType?: import('./schema').TimeBlockType;
}

export function scheduleStudy(input: ScheduleStudyInput) {
  const start = new Date(input.start);
  return createRecord('studySessions', {
    title: input.title.trim(),
    courseId: input.courseId,
    assignmentId: input.assignmentId,
    examId: input.examId,
    plannedStart: start.toISOString(),
    plannedEnd: new Date(start.getTime() + input.minutes * 60000).toISOString(),
    status: 'planned',
    method: 'deep_work',
    blockType: input.blockType ?? (input.examId ? 'exam_prep' : input.assignmentId ? 'assignment' : 'study'),
  });
}

/* ───────────────────────── Documents & notes ───────────────────────── */

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function addNotes(input: { courseId: ID | null; title: string; body: string }) {
  return createRecord('documents', { kind: 'notes', title: input.title.trim(), courseId: input.courseId, body: input.body, mimeType: 'text/plain' });
}

export async function uploadDocument(input: { file: File | Blob & { name?: string }; title: string; kind: DocumentKind; courseId: ID | null; unitId?: ID | null; assignmentId?: ID | null; eventId?: ID | null; tags?: string[] }) {
  if (input.file.size > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 25 MB. Try a smaller copy or save a link instead.');
  return db.transaction('rw', db.documents, db.documentBlobs, async () => {
    const doc = await createRecord('documents', {
      title: input.title.trim() || (input.file as File).name || 'Document',
      kind: input.kind,
      courseId: input.courseId,
      unitId: input.unitId ?? null,
      assignmentId: input.assignmentId ?? null,
      eventId: input.eventId ?? null,
      tags: input.tags?.length ? input.tags : undefined,
      fileName: (input.file as File).name,
      mimeType: input.file.type || 'application/octet-stream',
      sizeBytes: input.file.size,
    });
    await db.documentBlobs.put({ id: doc.id, data: input.file });
    return doc;
  });
}

/* ───────────────────────── Calendar events ───────────────────────── */

export async function addEvent(input: { title: string; category: EventCategory; startsAt: string; endsAt: string | null; allDay: boolean; courseId: ID | null; location: string }) {
  const dup = findDuplicateEvent(await db.calendarEvents.where('archived').equals(0).toArray(), { title: input.title.trim(), startsAt: input.startsAt });
  if (dup) throw new DuplicateError(`“${dup.title}” is already on your calendar at that time. Nothing was added.`, dup.id);
  return createRecord('calendarEvents', {
    title: input.title.trim(),
    category: input.category,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    allDay: input.allDay ? 1 : 0,
    courseId: input.courseId,
    location: input.location || undefined,
  });
}

/* ───────────────────────── Routines ───────────────────────── */

export const routineCadence = (r: RoutineTemplate): 'daily' | 'weekly' => r.cadence ?? (r.kind === 'start_of_day' || r.kind === 'shutdown' ? 'daily' : 'weekly');

/** Creates the starter routines once. If you delete them, they stay deleted. */
export async function ensureDefaultRoutines() {
  const prefs = await getPreferences();
  if (prefs.routinesSeeded) return;
  const step = (title: string, minutes: number) => ({ id: newId(), title, minutes });
  await db.transaction('rw', db.routineTemplates, db.preferences, async () => {
    await createRecord('routineTemplates', {
      name: 'Daily academic check-in',
      kind: 'start_of_day',
      cadence: 'daily',
      active: 1,
      paused: 0,
      steps: [step('Review upcoming deadlines', 5), step('Complete the highest-priority academic task', 45), step('Review tomorrow’s schedule', 5)],
    });
    await createRecord('routineTemplates', {
      name: 'Weekly academic review',
      kind: 'weekly_review',
      cadence: 'weekly',
      active: 1,
      paused: 0,
      steps: [
        step('Review all active courses', 10),
        step('Check upcoming assignments and exams', 10),
        step('Schedule study sessions', 15),
        step('Review grades', 5),
        step('Prepare for the upcoming week', 10),
      ],
    });
    await updatePreferences({ routinesSeeded: true });
  });
}

async function runFor(routine: RoutineTemplate, now: Date, weekStartsOn: 0 | 1): Promise<RoutineRun> {
  const periodKey = routinePeriodKey(routineCadence(routine), now, weekStartsOn);
  const existing = await db.routineRuns.where('[routineId+periodKey]').equals([routine.id, periodKey]).first();
  return existing ?? createRecord('routineRuns', { routineId: routine.id, periodKey, completedStepIds: [], status: 'open', isDemo: routine.isDemo });
}

export async function toggleRoutineStep(routineId: ID, stepId: ID, now = new Date()) {
  const prefs = await getPreferences();
  await db.transaction('rw', db.routineRuns, db.routineTemplates, async () => {
    const r = await db.routineTemplates.get(routineId);
    if (!r) return;
    const run = await runFor(r, now, prefs.weekStartsOn);
    const done = run.completedStepIds.includes(stepId) ? run.completedStepIds.filter((s) => s !== stepId) : [...run.completedStepIds, stepId];
    const all = r.steps.every((s) => done.includes(s.id));
    await updateRecord('routineRuns', run.id, { completedStepIds: done, status: all ? 'completed' : 'open', completedAt: all ? nowISO() : null });
  });
}

/** Moves this period's check-in to a later day. Progress so far is kept. */
export async function rescheduleRoutine(routineId: ID, toDate: string | null, now = new Date()) {
  const prefs = await getPreferences();
  const r = await db.routineTemplates.get(routineId);
  if (!r) return;
  const run = await runFor(r, now, prefs.weekStartsOn);
  await updateRecord('routineRuns', run.id, { rescheduledTo: toDate });
}

export const pauseRoutine = (id: ID) => updateRecord('routineTemplates', id, { paused: 1, pausedAt: nowISO() });
export const resumeRoutine = (id: ID) => updateRecord('routineTemplates', id, { paused: 0, pausedAt: null });

export async function saveRoutine(input: { id?: ID; name: string; cadence: 'daily' | 'weekly'; stepsText: string }) {
  const existing = input.id ? await db.routineTemplates.get(input.id) : undefined;
  const lines = input.stepsText.split('\n').map((l) => l.trim()).filter(Boolean);
  // Keep ids of unchanged steps so ticks already made are not lost.
  const steps = lines.map((title) => existing?.steps.find((s) => s.title === title) ?? { id: newId(), title, minutes: null });
  if (existing) return updateRecord('routineTemplates', existing.id, { name: input.name.trim(), cadence: input.cadence, steps });
  return createRecord('routineTemplates', { name: input.name.trim(), kind: 'custom', cadence: input.cadence, steps, active: 1, paused: 0 });
}
