import { extractTerms, indexConcepts, templateSections, wouldCreateCycle } from '../lib/learning';
import { normalize } from '../lib/courses';
import { looksLikePatientInfo } from '../lib/scheduling';
import { DuplicateError } from './actions';
import { ValidationError } from './assignmentActions';
import { db } from './database';
import { getPreferences, updatePreferences } from './preferences';
import { createRecord, deleteRecord, newId, nowISO, updateRecord } from './repository';
import type {
  Concept,
  ConceptLevel,
  ConceptSection,
  ConceptTemplate,
  ContentOrigin,
  GapKind,
  ID,
  LearningQuestion,
  MasteryLevel,
  MasteryEvent,
  PracticeQuestion,
  QuestionSource,
  SectionRole,
  SourceRef,
} from './schema';

/* ───────────────────────── Concepts ───────────────────────── */

export interface ConceptInput {
  courseId: ID;
  unitId?: ID | null;
  title: string;
  level: ConceptLevel;
  template: ConceptTemplate;
  summary?: string;
  /** Optional definition to start the Definition section with. */
  definition?: string;
  definitionOrigin?: ContentOrigin;
  definitionSources?: SourceRef[];
}

/** Empty sections for a template, ready to fill in. */
export async function sectionsFor(template: ConceptTemplate): Promise<ConceptSection[]> {
  const custom = (await getPreferences()).learning.customTemplates;
  return templateSections(template, custom).map((d) => ({ id: newId(), key: d.key, title: d.title, body: '', origin: 'user' as const, sources: [], role: d.role }));
}

export async function saveConcept(input: ConceptInput, id?: ID, opts: { confirmedNoPatientInfo?: boolean } = {}) {
  const title = input.title.trim();
  const errors: Record<string, string> = {};
  if (!title) errors.title = 'Give the concept a name.';
  if (title.length > 160) errors.title = 'Keep the name under 160 characters.';
  if (!input.courseId) errors.courseId = 'Choose a course.';
  if (Object.keys(errors).length) throw new ValidationError(errors);
  if (!opts.confirmedNoPatientInfo && looksLikePatientInfo(`${title} ${input.summary ?? ''} ${input.definition ?? ''}`)) {
    throw new ValidationError({ patientInfo: 'This looks like it may include patient details. Remove names, dates of birth and room or record numbers, or confirm it is not patient information.' });
  }
  const dup = await db.concepts
    .where('courseId')
    .equals(input.courseId)
    .filter((c) => c.archived === 0 && c.id !== id && normalize(c.title) === normalize(title))
    .first();
  if (dup) throw new DuplicateError(`“${dup.title}” is already a concept in this course.`, dup.id);

  if (id) {
    const cur = await db.concepts.get(id);
    if (!cur) throw new Error('That concept no longer exists.');
    let sections = cur.sections;
    if (input.template !== cur.template) sections = await mergeTemplate(cur.sections, input.template);
    await updateRecord('concepts', id, { courseId: input.courseId, unitId: input.unitId ?? null, title, level: input.level, template: input.template, summary: input.summary?.trim() ?? '', sections });
    return (await db.concepts.get(id))!;
  }
  const sections = await sectionsFor(input.template);
  if (input.definition?.trim()) {
    const def = sections.find((s) => s.key === 'definition' || s.key === 'classification' || s.key === 'purpose') ?? sections[0];
    def.body = input.definition.trim();
    def.origin = input.definitionOrigin ?? 'user';
    def.sources = input.definitionSources ?? [];
  }
  const count = await db.concepts.where('courseId').equals(input.courseId).count();
  return createRecord('concepts', {
    courseId: input.courseId,
    unitId: input.unitId ?? null,
    title,
    level: input.level,
    template: input.template,
    summary: input.summary?.trim() ?? '',
    sections,
    prerequisites: [],
    related: [],
    mastery: 'not_introduced',
    masteryHistory: [],
    confused: 0,
    sortOrder: count,
  });
}

/** Switching template keeps everything you wrote and adds any sections the new template has. */
async function mergeTemplate(existing: ConceptSection[], template: ConceptTemplate) {
  const fresh = await sectionsFor(template);
  const have = new Set(existing.map((s) => s.key));
  return [...existing, ...fresh.filter((s) => !have.has(s.key))];
}

async function getConcept(id: ID) {
  const c = await db.concepts.get(id);
  if (!c || c.archived) throw new Error('That concept no longer exists.');
  return c;
}

export async function updateSection(conceptId: ID, sectionId: ID, patch: Partial<Pick<ConceptSection, 'title' | 'body' | 'origin' | 'sources' | 'hidden' | 'role'>>, opts: { confirmedNoPatientInfo?: boolean } = {}) {
  const c = await getConcept(conceptId);
  if (patch.title !== undefined && !patch.title.trim()) throw new ValidationError({ title: 'A section needs a title.' });
  if (patch.body !== undefined && !opts.confirmedNoPatientInfo && looksLikePatientInfo(patch.body)) {
    throw new ValidationError({ patientInfo: 'This looks like it may include patient details. Remove names, dates of birth and room or record numbers, or confirm it is not patient information.' });
  }
  const sections = c.sections.map((s) => {
    if (s.id !== sectionId) return s;
    const next = { ...s, ...patch };
    // Editing AI or source text makes it yours; the original sources stay listed.
    if (patch.body !== undefined && patch.body !== s.body && patch.origin === undefined && s.origin !== 'user') next.origin = 'user';
    return next;
  });
  return updateRecord('concepts', conceptId, { sections });
}

export async function addSection(conceptId: ID, title: string, role: SectionRole = 'core') {
  const t = title.trim();
  if (!t) throw new ValidationError({ title: 'Give the section a title.' });
  const c = await getConcept(conceptId);
  if (c.sections.some((s) => normalize(s.title) === normalize(t))) throw new ValidationError({ title: 'This concept already has a section with that title.' });
  const s: ConceptSection = { id: newId(), key: 'custom', title: t, body: '', origin: 'user', sources: [], role };
  await updateRecord('concepts', conceptId, { sections: [...c.sections, s] });
  return s;
}

export async function removeSection(conceptId: ID, sectionId: ID) {
  const c = await getConcept(conceptId);
  return updateRecord('concepts', conceptId, { sections: c.sections.filter((s) => s.id !== sectionId) });
}

export async function moveSection(conceptId: ID, sectionId: ID, dir: -1 | 1) {
  const c = await getConcept(conceptId);
  const i = c.sections.findIndex((s) => s.id === sectionId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= c.sections.length) return;
  const sections = [...c.sections];
  [sections[i], sections[j]] = [sections[j], sections[i]];
  return updateRecord('concepts', conceptId, { sections });
}

/** Saves a concept's section layout as your own reusable template. */
export async function saveTemplateFrom(conceptId: ID, name: string) {
  const n = name.trim();
  if (!n) throw new ValidationError({ name: 'Name the template.' });
  const prefs = await getPreferences();
  if (prefs.learning.customTemplates.some((t) => normalize(t.name) === normalize(n))) throw new ValidationError({ name: 'You already have a template with that name.' });
  const c = await getConcept(conceptId);
  const t = { id: newId(), name: n, sections: c.sections.filter((s) => !s.hidden).map((s) => ({ key: s.key === 'custom' ? `custom-${normalize(s.title).replace(/\s+/g, '-')}` : s.key, title: s.title, role: s.role })) };
  await updatePreferences({ learning: { ...prefs.learning, customTemplates: [...prefs.learning.customTemplates, t] } });
  return t;
}

export async function deleteTemplate(templateId: ID) {
  const prefs = await getPreferences();
  await updatePreferences({ learning: { ...prefs.learning, customTemplates: prefs.learning.customTemplates.filter((t) => t.id !== templateId) } });
}

/* ───────────────────────── Links between concepts ───────────────────────── */

export async function addPrerequisite(conceptId: ID, prereqId: ID) {
  const all = await db.concepts.where('archived').equals(0).toArray();
  const byId = indexConcepts(all);
  const c = byId.get(conceptId);
  if (!c || !byId.has(prereqId)) throw new Error('That concept no longer exists.');
  if (c.prerequisites.includes(prereqId)) return c;
  if (wouldCreateCycle(conceptId, prereqId, byId)) {
    throw new ValidationError({ prerequisite: `“${byId.get(prereqId)!.title}” already builds on “${c.title}”, so it cannot also come before it.` });
  }
  return updateRecord('concepts', conceptId, { prerequisites: [...c.prerequisites, prereqId], related: c.related.filter((r) => r !== prereqId) });
}

export async function removePrerequisite(conceptId: ID, prereqId: ID) {
  const c = await getConcept(conceptId);
  return updateRecord('concepts', conceptId, { prerequisites: c.prerequisites.filter((p) => p !== prereqId) });
}

/** "Related" works both ways. */
export async function setRelated(a: ID, b: ID, on: boolean) {
  if (a === b) return;
  await db.transaction('rw', db.concepts, async () => {
    const [ca, cb] = await Promise.all([getConcept(a), getConcept(b)]);
    const upd = (c: Concept, other: ID) => (on ? [...new Set([...c.related, other])] : c.related.filter((r) => r !== other));
    await updateRecord('concepts', a, { related: upd(ca, b) });
    await updateRecord('concepts', b, { related: upd(cb, a) });
  });
}

/* ───────────────────────── Mastery ───────────────────────── */

/**
 * Records a mastery level. It changes only through your self-assessment,
 * practice you accept, or understanding you demonstrated — never because a
 * study session ended. Practice alone can never mark a concept mastered.
 */
export async function setMastery(conceptId: ID, level: MasteryLevel, via: MasteryEvent['via'], note?: string) {
  if (via === 'practice' && level === 'mastered') throw new ValidationError({ mastery: 'Practice results alone do not mark a concept mastered. Choose it yourself once you can explain, connect and apply it.' });
  const c = await getConcept(conceptId);
  if (c.mastery === level && !note) return c;
  const ev: MasteryEvent = { at: nowISO(), level, via, ...(note?.trim() ? { note: note.trim() } : {}) };
  return updateRecord('concepts', conceptId, { mastery: level, masteryHistory: [...c.masteryHistory, ev] });
}

export async function setConfused(conceptId: ID, confused: boolean, note?: string) {
  return updateRecord('concepts', conceptId, { confused: confused ? 1 : 0, confusionNote: confused ? (note?.trim() ?? '') : '' });
}

/** Deletes a concept and clears every link to it. Its questions are kept; its practice questions go with it. */
export async function deleteConcept(id: ID) {
  await db.transaction('rw', [db.concepts, db.assignments, db.exams], async () => {
    const others = await db.concepts.filter((c) => c.prerequisites.includes(id) || c.related.includes(id)).toArray();
    for (const o of others) await updateRecord('concepts', o.id, { prerequisites: o.prerequisites.filter((p) => p !== id), related: o.related.filter((r) => r !== id) });
    const as = await db.assignments.filter((a) => (a.conceptIds ?? []).includes(id)).toArray();
    for (const a of as) await updateRecord('assignments', a.id, { conceptIds: (a.conceptIds ?? []).filter((x) => x !== id) });
    const es = await db.exams.filter((e) => (e.conceptIds ?? []).includes(id)).toArray();
    for (const e of es) await updateRecord('exams', e.id, { conceptIds: (e.conceptIds ?? []).filter((x) => x !== id) });
  });
  return deleteRecord('concepts', id);
}

/** Links concepts to an assignment or exam (replacing the list). */
export async function setLinkedConcepts(table: 'assignments' | 'exams', id: ID, conceptIds: ID[]) {
  return updateRecord(table, id, { conceptIds: [...new Set(conceptIds)] });
}

/* ───────────────────────── Materials ───────────────────────── */

export async function linkMaterial(conceptId: ID, documentId: ID, location?: string, note?: string) {
  const dup = await db.conceptMaterials.where('conceptId').equals(conceptId).filter((m) => m.archived === 0 && m.documentId === documentId && (m.location ?? '') === (location?.trim() ?? '')).first();
  if (dup) throw new DuplicateError('That material is already linked here.', dup.id);
  return createRecord('conceptMaterials', { conceptId, documentId, location: location?.trim() ?? '', note: note?.trim() ?? '' });
}

/**
 * Creates terminology concepts from "Term: definition" lines in your own
 * material. Definitions are copied exactly and marked as source text with the
 * citation. Terms that already exist are linked rather than duplicated.
 */
export async function importTerms(args: { courseId: ID; unitId?: ID | null; text: string; citation: string; documentId?: ID | null; linkTo?: ID | null; only?: string[] }) {
  const citation = args.citation.trim();
  if (!citation) throw new ValidationError({ citation: 'Say where these terms come from (book, chapter, slides), so the source stays with them.' });
  let terms = extractTerms(args.text);
  if (args.only) terms = terms.filter((t) => args.only!.includes(t.term));
  if (!terms.length) throw new ValidationError({ text: 'No “Term: definition” lines were found.' });
  const existing = await db.concepts.where('courseId').equals(args.courseId).filter((c) => c.archived === 0).toArray();
  const sources: SourceRef[] = [{ citation, documentId: args.documentId ?? null }];
  let added = 0;
  const ids: ID[] = [];
  for (const t of terms) {
    const same = existing.find((c) => normalize(c.title) === normalize(t.term));
    if (same) {
      ids.push(same.id);
      continue;
    }
    const c = (await saveConcept({ courseId: args.courseId, unitId: args.unitId ?? null, title: t.term, level: 'terminology', template: 'general', summary: t.definition.slice(0, 140), definition: t.definition, definitionOrigin: 'source', definitionSources: sources }, undefined, { confirmedNoPatientInfo: true })) as Concept;
    existing.push(c);
    ids.push(c.id);
    added++;
  }
  if (args.linkTo) for (const id of ids) if (id !== args.linkTo) await addPrerequisite(args.linkTo, id).catch(() => undefined);
  return { added, linked: ids.length - added, ids };
}

/* ───────────────────────── Practice questions ───────────────────────── */

export async function savePracticeQuestion(input: { conceptId: ID; prompt: string; answer: string; rationale?: string; origin?: ContentOrigin; sources?: SourceRef[] }, id?: ID) {
  const prompt = input.prompt.trim();
  const errors: Record<string, string> = {};
  if (!prompt) errors.prompt = 'Write the question.';
  if (!input.answer.trim()) errors.answer = 'Write the answer, so you can check yourself.';
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const c = await getConcept(input.conceptId);
  const dup = await db.practiceQuestions.where('conceptId').equals(c.id).filter((q) => q.archived === 0 && q.id !== id && normalize(q.prompt) === normalize(prompt)).first();
  if (dup) throw new DuplicateError('This question is already here.', dup.id);
  const data = { conceptId: c.id, courseId: c.courseId, prompt, answer: input.answer.trim(), rationale: input.rationale?.trim() ?? '', origin: input.origin ?? 'user', sources: input.sources ?? [] };
  if (id) return updateRecord('practiceQuestions', id, data);
  return createRecord('practiceQuestions', { ...data, attempts: [] });
}

export async function recordAttempt(questionId: ID, correct: boolean, gap?: GapKind | null, note?: string) {
  const q = await db.practiceQuestions.get(questionId);
  if (!q) throw new Error('That question no longer exists.');
  const a = { at: nowISO(), correct, gap: correct ? null : (gap ?? null), ...(note?.trim() ? { note: note.trim() } : {}) };
  return updateRecord('practiceQuestions', questionId, { attempts: [...q.attempts, a] });
}

/** Names (or changes) the difficulty behind a wrong answer. */
export async function classifyAttempt(questionId: ID, index: number, gap: GapKind | null) {
  const q = await db.practiceQuestions.get(questionId);
  if (!q || !q.attempts[index] || q.attempts[index].correct) throw new Error('That answer cannot be classified.');
  const attempts = q.attempts.map((a, i) => (i === index ? { ...a, gap } : a));
  return updateRecord('practiceQuestions', questionId, { attempts });
}

/* ───────────────────────── Question & curiosity inbox ───────────────────────── */

export interface QuestionInput {
  question: string;
  courseId?: ID | null;
  conceptId?: ID | null;
  capturedIn: QuestionSource;
  capturedDetail?: string;
  priority: LearningQuestion['priority'];
}

export async function saveLearningQuestion(input: QuestionInput, id?: ID, opts: { confirmedNoPatientInfo?: boolean } = {}) {
  const q = input.question.trim();
  if (!q) throw new ValidationError({ question: 'Write your question.' });
  if (!opts.confirmedNoPatientInfo && looksLikePatientInfo(`${q} ${input.capturedDetail ?? ''}`)) {
    throw new ValidationError({ patientInfo: 'This looks like it may include patient details. Ask the question in general terms, or confirm it is not patient information.' });
  }
  let courseId = input.courseId ?? null;
  if (input.conceptId && !courseId) courseId = (await db.concepts.get(input.conceptId))?.courseId ?? null;
  const dup = await db.learningQuestions.filter((x) => x.archived === 0 && x.id !== id && x.status !== 'answered' && normalize(x.question) === normalize(q)).first();
  if (dup) throw new DuplicateError('This question is already in your inbox.', dup.id);
  const data = { question: q, courseId, conceptId: input.conceptId ?? null, capturedIn: input.capturedIn, capturedDetail: input.capturedDetail?.trim() ?? '', priority: input.priority };
  if (id) return updateRecord('learningQuestions', id, data);
  return createRecord('learningQuestions', { ...data, references: [], status: 'open', answer: '' });
}

export async function answerQuestion(id: ID, answer: string, references: string[], resolved: boolean, opts: { confirmedNoPatientInfo?: boolean } = {}) {
  const a = answer.trim();
  if (resolved && !a) throw new ValidationError({ answer: 'Write the answer before marking it answered.' });
  if (!opts.confirmedNoPatientInfo && looksLikePatientInfo(a)) {
    throw new ValidationError({ patientInfo: 'This looks like it may include patient details. Remove them, or confirm it is not patient information.' });
  }
  return updateRecord('learningQuestions', id, {
    answer: a,
    references: references.map((r) => r.trim()).filter(Boolean),
    status: resolved ? 'answered' : a ? 'researching' : 'open',
    answeredAt: resolved ? nowISO() : null,
  });
}

export async function reopenQuestion(id: ID) {
  return updateRecord('learningQuestions', id, { status: 'open', answeredAt: null });
}

export type { PracticeQuestion };
