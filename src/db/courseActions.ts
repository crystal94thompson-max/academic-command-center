/**
 * Course & semester management actions (Phase 3). Everything writes through
 * the shared repository, so relationship rules, archive batches and live
 * updates work the same as everywhere else. Duplicates are refused with a
 * DuplicateError that names the record you already have.
 */
import { db } from './database';
import { DuplicateError, ensureInstructor } from './actions';
import { createRecord, newId, nowISO, updateRecord } from './repository';
import type {
  Achievement,
  Course,
  CourseUnit,
  DegreeType,
  DeliveryMode,
  EnrollmentStatus,
  GradeScaleRow,
  GradingPolicy,
  ID,
  Instructor,
  LearningItem,
  LmsProviderId,
  School,
  Term,
  TermBreak,
  TermType,
  Textbook,
  UnitLabel,
  UnitStatus,
} from './schema';
import { dateKey, parseDateKey } from '../lib/academics';
import {
  findDuplicateAssignment,
  findDuplicateCourse,
  findDuplicateExam,
  findDuplicateInstructor,
  findDuplicateItem,
  findDuplicateUnit,
  normalize,
  sortUnits,
  weeklyUnitPlan,
} from '../lib/courses';
import type { DatedItem, UnitDraft } from '../lib/syllabus/parse';

const clean = (s: string | undefined | null) => (s ?? '').trim();
const orNull = (s: string | undefined | null) => clean(s) || null;
const orUndef = (s: string | undefined | null) => clean(s) || undefined;

/* ───────────────────────── Schools & programs ───────────────────────── */

export interface SchoolInput {
  name: string;
  shortName?: string;
  kind?: School['kind'];
  studentId?: string;
  portalUrl?: string;
  lmsProvider?: LmsProviderId | null;
  lmsName?: string;
  advisorName?: string;
  advisorEmail?: string;
  advisorPhone?: string;
  advisorContact?: string;
  enrollmentStatus?: EnrollmentStatus;
  notes?: string;
}

export async function saveSchool(input: SchoolInput, id?: ID): Promise<ID> {
  const name = clean(input.name);
  if (!name) throw new Error('A school name is needed.');
  const dup = (await db.schools.where('archived').equals(0).toArray()).find((s) => s.id !== id && normalize(s.name) === normalize(name));
  if (dup) throw new DuplicateError(`You already have “${dup.name}”. Nothing was added.`, dup.id);
  const data = {
    name,
    shortName: orUndef(input.shortName),
    kind: input.kind,
    studentId: orUndef(input.studentId),
    portalUrl: orUndef(input.portalUrl),
    lmsProvider: input.lmsProvider ?? null,
    lmsName: orUndef(input.lmsName),
    advisorName: orUndef(input.advisorName),
    advisorEmail: orUndef(input.advisorEmail),
    advisorPhone: orUndef(input.advisorPhone),
    advisorContact: orUndef(input.advisorContact),
    enrollmentStatus: input.enrollmentStatus,
    notes: orUndef(input.notes),
  };
  if (id) {
    await updateRecord('schools', id, data);
    return id;
  }
  return (await createRecord('schools', data)).id;
}

export interface ProgramInput {
  schoolId: ID;
  name: string;
  degreeType?: DegreeType;
  structure: 'credit_hour' | 'competency_based';
  creditsRequired?: number | null;
  catalogYear?: string;
  status: 'active' | 'paused' | 'completed' | 'planned';
  notes?: string;
}
export async function saveProgram(input: ProgramInput, id?: ID): Promise<ID> {
  const name = clean(input.name);
  if (!name || !input.schoolId) throw new Error('A school and program name are needed.');
  const dup = (await db.programs.where('archived').equals(0).toArray()).find((p) => p.id !== id && p.schoolId === input.schoolId && normalize(p.name) === normalize(name));
  if (dup) throw new DuplicateError(`“${dup.name}” is already listed at this school.`, dup.id);
  const data = { ...input, name, catalogYear: orUndef(input.catalogYear), notes: orUndef(input.notes), creditsRequired: input.creditsRequired ?? null };
  if (id) {
    await updateRecord('programs', id, data);
    return id;
  }
  return (await createRecord('programs', data)).id;
}

/* ───────────────────────── Terms ───────────────────────── */

export interface TermInput {
  schoolId: ID;
  programId?: ID | null;
  name: string;
  termType: TermType;
  academicYear?: string;
  startDate: string;
  endDate?: string | null;
  registrationOpens?: string | null;
  registrationCloses?: string | null;
  withdrawalDeadline?: string | null;
  addDropDeadline?: string | null;
  tuitionDeadline?: string | null;
  breaks?: TermBreak[];
  status: Term['status'];
  notes?: string;
}

/** Plain-language problems with a term's dates; empty when everything fits. */
export function validateTerm(t: Pick<TermInput, 'startDate' | 'endDate' | 'termType' | 'breaks' | 'name' | 'schoolId'>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!t.schoolId) e.schoolId = 'Choose the school.';
  if (!clean(t.name)) e.name = 'A term name is needed, e.g. “Spring 2027”.';
  if (!t.startDate) e.startDate = 'Add the first day of the term.';
  const openEnded = t.termType === 'rolling' || t.termType === 'self_paced';
  if (!t.endDate && !openEnded) e.endDate = 'Add the last day, or choose “Rolling enrollment” or “Self-paced” if there is no fixed end.';
  if (t.startDate && t.endDate && t.endDate < t.startDate) e.endDate = 'The end date needs to be on or after the start date.';
  for (const b of t.breaks ?? []) {
    if (!b.startDate || !b.endDate) e.breaks = 'Each break needs a first and last day.';
    else if (b.endDate < b.startDate) e.breaks = `“${b.name || 'Break'}” ends before it starts.`;
  }
  return e;
}

export async function saveTerm(input: TermInput, id?: ID): Promise<ID> {
  const errs = validateTerm(input);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  const dup = (await db.terms.where('archived').equals(0).toArray()).find((t) => t.id !== id && t.schoolId === input.schoolId && normalize(t.name) === normalize(input.name));
  if (dup) throw new DuplicateError(`“${dup.name}” already exists at this school.`, dup.id);
  const data = {
    schoolId: input.schoolId,
    programId: input.programId ?? null,
    name: clean(input.name),
    termType: input.termType,
    academicYear: orUndef(input.academicYear),
    startDate: input.startDate,
    endDate: input.endDate || null,
    registrationOpens: input.registrationOpens || null,
    registrationCloses: input.registrationCloses || null,
    withdrawalDeadline: input.withdrawalDeadline || null,
    addDropDeadline: input.addDropDeadline || null,
    tuitionDeadline: input.tuitionDeadline || null,
    breaks: (input.breaks ?? []).map((b) => ({ ...b, id: b.id || newId(), name: clean(b.name) || 'Break' })),
    status: input.status,
    notes: orUndef(input.notes),
  };
  if (id) {
    await updateRecord('terms', id, data);
    return id;
  }
  return (await createRecord('terms', data)).id;
}

/* ───────────────────────── Instructors ───────────────────────── */

export interface InstructorInput {
  name: string;
  schoolId?: ID | null;
  title?: string;
  email?: string;
  phone?: string;
  officeLocation?: string;
  officeHours?: string;
  preferredContact?: Instructor['preferredContact'];
  links?: { label: string; url: string }[];
  notes?: string;
}

export async function saveInstructor(input: InstructorInput, id?: ID): Promise<ID> {
  const name = clean(input.name);
  if (!name) throw new Error('An instructor name is needed.');
  const dup = findDuplicateInstructor(await db.instructors.where('archived').equals(0).toArray(), { name, email: input.email, schoolId: input.schoolId }, id);
  if (dup) throw new DuplicateError(`${dup.name} is already in your directory. Open them there to add details.`, dup.id);
  const data = {
    name,
    schoolId: input.schoolId ?? null,
    title: orUndef(input.title),
    email: orUndef(input.email),
    phone: orUndef(input.phone),
    officeLocation: orUndef(input.officeLocation),
    officeHours: orUndef(input.officeHours),
    preferredContact: input.preferredContact,
    links: (input.links ?? []).filter((l) => clean(l.url)).map((l) => ({ label: clean(l.label) || clean(l.url), url: clean(l.url) })),
    notes: orUndef(input.notes),
  };
  if (id) {
    await updateRecord('instructors', id, data);
    return id;
  }
  return (await createRecord('instructors', data)).id;
}

/* ───────────────────────── Courses ───────────────────────── */

export interface CourseInput {
  schoolId: ID;
  termId: ID | null;
  programId?: ID | null;
  code: string;
  title: string;
  section?: string;
  credits?: number | null;
  deliveryMode: DeliveryMode;
  startDate?: string | null;
  endDate?: string | null;
  status: Course['status'];
  color?: string;
  icon?: string;
  lmsUrl?: string;
  description?: string;
  objectives?: string;
  targetGrade?: string;
  unitLabel?: UnitLabel;
  notes?: string;
  textbooks?: Textbook[];
  /** Link an instructor you already have… */
  instructorId?: ID | null;
  /** …or type a name; an existing match is reused. */
  instructorName?: string;
  instructorEmail?: string;
  repeatOfCourseId?: ID | null;
}

/** Only a school and a name (or code) are needed. Everything else can come later. */
export function validateCourse(c: Pick<CourseInput, 'schoolId' | 'code' | 'title' | 'startDate' | 'endDate'>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!c.schoolId) e.schoolId = 'Choose the school.';
  if (!clean(c.code) && !clean(c.title)) e.title = 'Add a course name or code.';
  if (c.startDate && c.endDate && c.endDate < c.startDate) e.endDate = 'The end date needs to be on or after the start date.';
  return e;
}

export async function saveCourse(input: CourseInput, id?: ID): Promise<ID> {
  const errs = validateCourse(input);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  return db.transaction('rw', db.tables, async () => {
    const code = clean(input.code);
    const title = clean(input.title) || code;
    const dup = findDuplicateCourse(await db.courses.where('archived').equals(0).toArray(), { schoolId: input.schoolId, termId: input.termId, code, title }, id);
    if (dup) throw new DuplicateError(`${[dup.code, dup.title].filter(Boolean).join(' · ')} is already in this term. Nothing was added — open the existing course instead.`, dup.id);
    let instructorId = input.instructorId ?? null;
    if (!instructorId && clean(input.instructorName)) instructorId = await ensureInstructor({ name: input.instructorName!, email: input.instructorEmail, schoolId: input.schoolId });
    const term = input.termId ? await db.terms.get(input.termId) : undefined;
    const data = {
      schoolId: input.schoolId,
      termId: input.termId,
      programId: input.programId ?? term?.programId ?? null,
      instructorId,
      code,
      title,
      section: orUndef(input.section),
      credits: input.credits ?? null,
      deliveryMode: input.deliveryMode,
      startDate: input.startDate || null,
      endDate: input.endDate || null,
      status: input.status,
      color: input.color,
      icon: input.icon,
      lmsUrl: orUndef(input.lmsUrl),
      description: orUndef(input.description),
      objectives: orUndef(input.objectives),
      targetGrade: orUndef(input.targetGrade),
      unitLabel: input.unitLabel,
      notes: orUndef(input.notes),
      textbooks: input.textbooks?.map((t) => ({ ...t, id: t.id || newId() })),
      repeatOfCourseId: input.repeatOfCourseId ?? null,
    };
    if (id) {
      await updateRecord('courses', id, data);
      return id;
    }
    const course = await createRecord('courses', data);
    await ensurePolicy(course.id);
    return course.id;
  });
}

/** Finishing a course: you say whether credit was earned — it is never assumed from a grade. */
export async function finishCourse(id: ID, input: { status: 'completed' | 'withdrawn' | 'incomplete' | 'transferred'; finalGrade?: string; finalPercent?: number | null; creditEarned: boolean | null; date?: string }) {
  await updateRecord('courses', id, {
    status: input.status,
    finalGrade: orNull(input.finalGrade),
    finalPercent: input.finalPercent ?? null,
    creditEarned: input.creditEarned == null ? null : input.creditEarned ? 1 : 0,
    completedAt: input.date || dateKey(new Date()),
  });
}

export const reopenCourse = (id: ID) => updateRecord('courses', id, { status: 'active', completedAt: null });

/** A new attempt at a course, linked to the earlier one. Coursework is not copied — the new term has its own. */
export async function repeatCourse(id: ID, termId: ID | null): Promise<ID> {
  const c = await db.courses.get(id);
  if (!c) throw new Error('Could not find that course.');
  const newId_ = await saveCourse({
    schoolId: c.schoolId,
    termId,
    programId: c.programId,
    code: c.code,
    title: c.title,
    credits: c.credits,
    deliveryMode: c.deliveryMode,
    status: 'planned',
    color: c.color,
    icon: c.icon,
    unitLabel: c.unitLabel,
    instructorId: null,
    repeatOfCourseId: c.id,
  });
  return newId_;
}

export const setCourseFields = (id: ID, patch: Partial<Course>) => updateRecord('courses', id, patch);

/* ───────────────────────── Grading policy ───────────────────────── */

export async function ensurePolicy(courseId: ID): Promise<GradingPolicy> {
  const existing = await db.gradingPolicies.where('courseId').equals(courseId).first();
  if (existing) return existing;
  // Starts with nothing assumed: no scale, no weights. The method follows any weights you already entered.
  const cats = await db.gradingCategories.where('courseId').equals(courseId).toArray();
  return createRecord('gradingPolicies', { courseId, method: cats.some((c) => (c.weight ?? 0) > 0) ? 'weighted' : 'points', display: 'percent', scale: [] });
}

export async function savePolicy(courseId: ID, patch: Partial<Pick<GradingPolicy, 'method' | 'display' | 'scale' | 'passThreshold' | 'extraCreditNotes' | 'latePolicy' | 'attendancePolicy' | 'notes'>>) {
  const p = await ensurePolicy(courseId);
  const scale = patch.scale?.filter((r) => clean(r.letter) && Number.isFinite(r.min)).map((r) => ({ letter: clean(r.letter), min: r.min, points: r.points ?? null }));
  await updateRecord('gradingPolicies', p.id, { ...patch, ...(scale ? { scale } : {}) });
}

export interface CategoryRow {
  id?: ID;
  name: string;
  weight: number | null;
  dropLowest: number | null;
}
/** Saves the category list. Removed categories are deleted; their grades and assignments stay, just uncategorised. */
export async function saveCategories(courseId: ID, rows: CategoryRow[]) {
  await db.transaction('rw', db.tables, async () => {
    const current = await db.gradingCategories.where('courseId').equals(courseId).filter((c) => c.archived === 0).toArray();
    const keep = new Set(rows.filter((r) => r.id).map((r) => r.id));
    for (const c of current) {
      if (keep.has(c.id)) continue;
      for (const t of ['assignments', 'exams', 'grades'] as const) await db.table(t).where('categoryId').equals(c.id).modify({ categoryId: null, updatedAt: nowISO() });
      await db.gradingCategories.delete(c.id);
    }
    for (const [i, r] of rows.entries()) {
      if (!clean(r.name)) continue;
      const data = { name: clean(r.name), weight: r.weight, dropLowest: r.dropLowest ?? 0, sortOrder: i };
      if (r.id) await updateRecord('gradingCategories', r.id, data);
      else await createRecord('gradingCategories', { courseId, ...data });
    }
  });
}

/* ───────────────────────── Units ───────────────────────── */

export interface UnitInput {
  courseId: ID;
  number?: number | null;
  title: string;
  startDate?: string | null;
  endDate?: string | null;
  objectives?: string;
  notes?: string;
}

export async function saveUnit(input: UnitInput, id?: ID): Promise<ID> {
  const title = clean(input.title) || (input.number != null ? `#${input.number}` : '');
  if (!title) throw new Error('Give the unit a title or a number.');
  if (input.startDate && input.endDate && input.endDate < input.startDate) throw new Error('The unit ends before it starts.');
  const existing = await db.units.where('courseId').equals(input.courseId).filter((u) => u.archived === 0).toArray();
  const dup = findDuplicateUnit(existing.filter((u) => u.id !== id), { courseId: input.courseId, number: input.number ?? null, title });
  if (dup) throw new DuplicateError(`This course already has “${dup.title}”${dup.number != null ? ` (number ${dup.number})` : ''}.`, dup.id);
  const data = {
    courseId: input.courseId,
    number: input.number ?? null,
    title,
    startDate: input.startDate || null,
    endDate: input.endDate || null,
    objectives: orUndef(input.objectives),
    notes: orUndef(input.notes),
  };
  if (id) {
    await updateRecord('units', id, data);
    return id;
  }
  const sortOrder = existing.length ? Math.max(...existing.map((u) => u.sortOrder)) + 1 : 0;
  return (await createRecord('units', { ...data, sortOrder })).id;
}

/** Creates weekly units across the course dates — skipping any that already exist. */
export async function generateWeeklyUnits(courseId: ID): Promise<number> {
  const c = await db.courses.get(courseId);
  if (!c) return 0;
  const term = c.termId ? await db.terms.get(c.termId) : undefined;
  const start = c.startDate ?? term?.startDate;
  const end = c.endDate ?? term?.endDate;
  if (!start || !end) throw new Error('Add start and end dates to the course (or its term) first.');
  const word = { week: 'Week', unit: 'Unit', module: 'Module', chapter: 'Chapter', section: 'Section' }[c.unitLabel ?? 'week'];
  const existing = await db.units.where('courseId').equals(courseId).filter((u) => u.archived === 0).toArray();
  let made = 0;
  let order = existing.length ? Math.max(...existing.map((u) => u.sortOrder)) + 1 : 0;
  for (const p of weeklyUnitPlan(start, end, word)) {
    if (findDuplicateUnit(existing, { courseId, number: p.number, title: p.title })) continue;
    await createRecord('units', { courseId, number: p.number, title: p.title, startDate: p.startDate, endDate: p.endDate, sortOrder: order++ });
    made++;
  }
  if (!c.unitLabel) await updateRecord('courses', courseId, { unitLabel: 'week' });
  return made;
}

export const setUnitStatus = (id: ID, status: UnitStatus | null) => updateRecord('units', id, { manualStatus: status });
/** Pick the current unit yourself (for courses that do not follow dates); null returns to automatic. */
export const setCurrentUnit = (courseId: ID, unitId: ID | null) => updateRecord('courses', courseId, { currentUnitId: unitId });

export async function moveUnit(id: ID, dir: -1 | 1) {
  const u = await db.units.get(id);
  if (!u) return;
  const list = sortUnits(await db.units.where('courseId').equals(u.courseId).filter((x) => x.archived === 0).toArray());
  const i = list.findIndex((x) => x.id === id);
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.transaction('rw', db.units, async () => {
    for (const [k, x] of list.entries()) if (x.sortOrder !== k) await db.units.update(x.id, { sortOrder: k, updatedAt: nowISO() });
  });
}

/** Unit for a date, by its scheduled dates. */
export function unitForDate(units: CourseUnit[], isoDate: string | null | undefined): ID | null {
  if (!isoDate) return null;
  const k = isoDate.length > 10 ? dateKey(new Date(isoDate)) : isoDate;
  return units.find((u) => u.startDate && u.startDate <= k && (u.endDate ?? u.startDate) >= k)?.id ?? null;
}

/* ───────────────────────── Readings, seminars, materials ───────────────────────── */

export interface ItemInput {
  courseId: ID;
  unitId?: ID | null;
  kind: LearningItem['kind'];
  title: string;
  required?: boolean;
  startsAt?: string | null;
  durationMinutes?: number | null;
  url?: string;
  details?: string;
  notes?: string;
}

export async function saveItem(input: ItemInput, id?: ID): Promise<ID> {
  const title = clean(input.title);
  if (!title) throw new Error('A title is needed.');
  if (!id) {
    const dup = findDuplicateItem(await db.learningItems.where('courseId').equals(input.courseId).filter((i) => i.archived === 0).toArray(), { courseId: input.courseId, kind: input.kind, title });
    if (dup) throw new DuplicateError(`“${dup.title}” is already listed in this course.`, dup.id);
  }
  const data = {
    courseId: input.courseId,
    unitId: input.unitId ?? null,
    kind: input.kind,
    title,
    required: (input.required ?? input.kind === 'reading' ? 1 : 0) as 0 | 1,
    startsAt: input.startsAt || null,
    durationMinutes: input.durationMinutes ?? null,
    url: orUndef(input.url),
    details: orUndef(input.details),
    notes: orUndef(input.notes),
  };
  if (id) {
    await updateRecord('learningItems', id, data);
    return id;
  }
  return (await createRecord('learningItems', { ...data, done: 0 })).id;
}

export async function toggleItem(id: ID) {
  const i = await db.learningItems.get(id);
  if (!i) return;
  await updateRecord('learningItems', id, { done: i.done ? 0 : 1, doneAt: i.done ? null : nowISO() });
}

/* ───────────────────────── Documents ───────────────────────── */

export const updateDocument = (id: ID, patch: { title?: string; kind?: import('./schema').DocumentKind; courseId?: ID | null; unitId?: ID | null; tags?: string[]; notes?: string; body?: string }) =>
  updateRecord('documents', id, patch);

export const parseTags = (s: string) => [...new Set(s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))];

/** A course whose code appears in the file name — a suggestion only; you confirm it. */
export function suggestCourseForFile(fileName: string, courses: Pick<Course, 'id' | 'code'>[]): ID | null {
  const key = fileName.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hits = courses.filter((c) => {
    const k = c.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return k.length >= 4 && key.includes(k);
  });
  return hits.length === 1 ? hits[0].id : null;
}

/* ───────────────────────── Achievements ───────────────────────── */

export async function saveAchievement(input: Omit<Achievement, keyof import('./schema').BaseRecord>, id?: ID) {
  if (!clean(input.title)) throw new Error('Name the achievement.');
  const data = { ...input, title: clean(input.title) };
  if (id) return updateRecord('achievements', id, data);
  return createRecord('achievements', data);
}

/* ───────────────────────── Syllabus import ───────────────────────── */

/** What you confirmed on the review screen. Only these are written. */
export interface SyllabusSelection {
  course: { code?: string; title?: string; credits?: number; description?: string; objectives?: string[] };
  instructor?: { name: string; email?: string; phone?: string; officeHours?: string } | null;
  categories: { name: string; weight: number | null; points: number | null; dropLowest: number | null }[];
  method?: 'weighted' | 'points';
  scale: GradeScaleRow[];
  textbooks: Omit<Textbook, 'id'>[];
  attendance?: string;
  latePolicy?: string;
  unitLabel?: UnitLabel;
  units: UnitDraft[];
  /** Each with a confirmed date; time null = end of day, as shown on the review screen. */
  items: (DatedItem & { date: string })[];
}

export interface ImportResult {
  created: { assignments: number; exams: number; units: number; categories: number; textbooks: number };
  skipped: { title: string; reason: string }[];
  importId: ID;
}

const toDue = (date: string, time: string | null) => {
  const d = parseDateKey(date);
  const [h, m] = (time ?? '23:59').split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

/** Previous imports of the same file text into this course. */
export async function previousImports(courseId: ID, fingerprint: string) {
  return db.syllabusImports.where('courseId').equals(courseId).filter((i) => i.fingerprint === fingerprint).toArray();
}

/** Marks which proposed items already exist, so the review screen can show and skip them. */
export async function findExisting(courseId: ID, items: DatedItem[], units: UnitDraft[]) {
  const [assignments, exams, existingUnits] = await Promise.all([
    db.assignments.where('courseId').equals(courseId).filter((a) => a.archived === 0).toArray(),
    db.exams.where('courseId').equals(courseId).filter((a) => a.archived === 0).toArray(),
    db.units.where('courseId').equals(courseId).filter((a) => a.archived === 0).toArray(),
  ]);
  return {
    items: items.map((i) =>
      i.kind === 'exam'
        ? !!findDuplicateExam(exams, { courseId, title: i.title, startsAt: i.date ? toDue(i.date, i.time) : null })
        : !!findDuplicateAssignment(assignments, { courseId, title: i.title, dueAt: i.date ? toDue(i.date, i.time) : null }),
    ),
    units: units.map((u) => !!findDuplicateUnit(existingUnits, { courseId, number: u.number, title: u.title })),
  };
}

export async function applySyllabusImport(args: { courseId: ID; documentId: ID | null; fileName?: string; fingerprint: string; selection: SyllabusSelection }): Promise<ImportResult> {
  const { courseId, selection: sel } = args;
  return db.transaction('rw', db.tables, async () => {
    const course = await db.courses.get(courseId);
    if (!course) throw new Error('Could not find that course.');
    const result: ImportResult = { created: { assignments: 0, exams: 0, units: 0, categories: 0, textbooks: 0 }, skipped: [], importId: '' };
    const src = { kind: 'syllabus' as const, importedAt: nowISO(), externalId: args.documentId ?? undefined };

    // Course details — only fields you ticked, and never overwriting with blanks.
    const patch: Partial<Course> = {};
    if (sel.course.code) patch.code = sel.course.code;
    if (sel.course.title) patch.title = sel.course.title;
    if (sel.course.credits != null) patch.credits = sel.course.credits;
    if (sel.course.description) patch.description = sel.course.description;
    if (sel.course.objectives?.length) {
      const have = new Set((course.objectives ?? '').split('\n').map(normalize).filter(Boolean));
      const add = sel.course.objectives.filter((o) => !have.has(normalize(o)));
      if (add.length) patch.objectives = [course.objectives, ...add].filter(Boolean).join('\n');
    }
    if (sel.textbooks.length) {
      const books = [...(course.textbooks ?? [])];
      for (const t of sel.textbooks) {
        if (books.some((b) => normalize(b.title) === normalize(t.title) || (t.isbn && b.isbn === t.isbn))) {
          result.skipped.push({ title: t.title, reason: 'Textbook already listed' });
          continue;
        }
        books.push({ ...t, id: newId() });
        result.created.textbooks++;
      }
      patch.textbooks = books;
    }
    if (sel.unitLabel && !course.unitLabel) patch.unitLabel = sel.unitLabel;
    if (sel.instructor?.name) {
      const iid = await ensureInstructor({ name: sel.instructor.name, email: sel.instructor.email, schoolId: course.schoolId });
      if (iid) {
        const ins = await db.instructors.get(iid);
        await updateRecord('instructors', iid, {
          phone: ins?.phone || orUndef(sel.instructor.phone),
          officeHours: ins?.officeHours || orUndef(sel.instructor.officeHours),
        });
        if (!course.instructorId) patch.instructorId = iid;
      }
    }
    if (Object.keys(patch).length) await updateRecord('courses', courseId, patch);

    // Grading policy and categories.
    const policy = await ensurePolicy(courseId);
    const policyPatch: Partial<GradingPolicy> = {};
    if (sel.method) policyPatch.method = sel.method;
    if (sel.scale.length) {
      policyPatch.scale = sel.scale;
      if (policy.display === 'percent') policyPatch.display = 'both';
    }
    if (sel.attendance) policyPatch.attendancePolicy = sel.attendance;
    if (sel.latePolicy) policyPatch.latePolicy = sel.latePolicy;
    if (Object.keys(policyPatch).length) await updateRecord('gradingPolicies', policy.id, policyPatch);
    const cats = await db.gradingCategories.where('courseId').equals(courseId).filter((c) => c.archived === 0).toArray();
    let order = cats.length;
    for (const c of sel.categories) {
      const same = cats.find((x) => normalize(x.name) === normalize(c.name));
      if (same) {
        if (same.weight == null && c.weight != null) await updateRecord('gradingCategories', same.id, { weight: c.weight });
        else result.skipped.push({ title: c.name, reason: 'Grading category already exists' });
        continue;
      }
      cats.push(await createRecord('gradingCategories', { courseId, name: c.name, weight: c.weight, dropLowest: c.dropLowest ?? 0, sortOrder: order++, source: src }));
      result.created.categories++;
    }

    // Units.
    const units = await db.units.where('courseId').equals(courseId).filter((u) => u.archived === 0).toArray();
    let uOrder = units.length ? Math.max(...units.map((u) => u.sortOrder)) + 1 : 0;
    for (const u of sel.units) {
      if (findDuplicateUnit(units, { courseId, number: u.number, title: u.title })) {
        result.skipped.push({ title: u.title, reason: 'Unit already exists' });
        continue;
      }
      units.push(await createRecord('units', { courseId, number: u.number, title: u.title, startDate: u.startDate, endDate: u.endDate, sortOrder: uOrder++, source: src }));
      result.created.units++;
    }

    // Assignments and exams, matched to a category by name and to a unit by date.
    const assignments = await db.assignments.where('courseId').equals(courseId).filter((a) => a.archived === 0).toArray();
    const exams = await db.exams.where('courseId').equals(courseId).filter((a) => a.archived === 0).toArray();
    const catFor = (title: string, kind: string) => {
      const t = normalize(`${title} ${kind}`);
      return cats.find((c) => {
        const n = normalize(c.name).replace(/s$/, '');
        return n.length > 2 && t.includes(n);
      })?.id ?? null;
    };
    for (const it of sel.items) {
      const when = toDue(it.date, it.time);
      const timeNote = it.time ? undefined : 'No time was stated in the syllabus; saved as end of day.';
      if (it.kind === 'exam') {
        if (findDuplicateExam(exams, { courseId, title: it.title, startsAt: when })) {
          result.skipped.push({ title: it.title, reason: 'Already in this course' });
          continue;
        }
        exams.push(
          await createRecord('exams', {
            courseId,
            title: it.title,
            examType: it.examType ?? 'other',
            startsAt: when,
            status: 'upcoming',
            categoryId: catFor(it.title, 'exam'),
            unitId: unitForDate(units, it.date),
            notes: timeNote,
            source: src,
          }),
        );
        result.created.exams++;
      } else {
        if (findDuplicateAssignment(assignments, { courseId, title: it.title, dueAt: when })) {
          result.skipped.push({ title: it.title, reason: 'Already in this course' });
          continue;
        }
        assignments.push(
          await createRecord('assignments', {
            courseId,
            title: it.title,
            kind: it.kind,
            dueAt: when,
            status: 'not_started',
            priority: 'normal',
            estimatedMinutes: null,
            categoryId: catFor(it.title, it.kind),
            unitId: unitForDate(units, it.date),
            notes: timeNote,
            source: src,
          }),
        );
        result.created.assignments++;
      }
    }

    const rec = await createRecord('syllabusImports', {
      courseId,
      documentId: args.documentId,
      fileName: args.fileName,
      fingerprint: args.fingerprint,
      created: { assignments: result.created.assignments, exams: result.created.exams, units: result.created.units, gradingCategories: result.created.categories },
      skippedDuplicates: result.skipped.length,
    });
    result.importId = rec.id;
    return result;
  });
}
