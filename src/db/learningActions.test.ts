import { beforeEach, describe, expect, it } from 'vitest';
import { DuplicateError } from './actions';
import { ValidationError } from './assignmentActions';
import { eraseAllData } from './backup';
import { db } from './database';
import {
  addPrerequisite,
  addSection,
  answerQuestion,
  classifyAttempt,
  deleteConcept,
  importTerms,
  linkMaterial,
  moveSection,
  recordAttempt,
  saveConcept,
  saveLearningQuestion,
  savePracticeQuestion,
  saveTemplateFrom,
  setLinkedConcepts,
  setMastery,
  setRelated,
  updateSection,
} from './learningActions';
import { getPreferences } from './preferences';
import { createRecord, deleteRecord } from './repository';
import type { Concept } from './schema';

beforeEach(eraseAllData);

async function course() {
  return createRecord('courses', { code: 'NUR 210', title: 'Pathophysiology', status: 'active', schoolId: 's1', termId: 't1' } as never);
}
async function make(courseId: string, title: string, extra: Partial<Parameters<typeof saveConcept>[0]> = {}) {
  return (await saveConcept({ courseId, title, level: 'concept', template: 'general', ...extra })) as Concept;
}

describe('concepts', () => {
  it('creates a concept with its template sections, unmastered, and refuses duplicates in a course', async () => {
    const c = await course();
    const k = (await saveConcept({ courseId: c.id, title: 'Heart failure', level: 'integration', template: 'disease', definition: 'The heart cannot pump enough to meet the body’s needs.' })) as Concept;
    expect(k.mastery).toBe('not_introduced');
    expect(k.sections.map((s) => s.title)).toContain('Pathophysiology');
    expect(k.sections.find((s) => s.key === 'definition')!.body).toMatch(/cannot pump/);
    await expect(make(c.id, ' heart  FAILURE ')).rejects.toBeInstanceOf(DuplicateError);
    await expect(saveConcept({ courseId: c.id, title: '  ', level: 'concept', template: 'general' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('switching template keeps what you wrote and adds the new sections', async () => {
    const c = await course();
    const k = await make(c.id, 'Furosemide');
    const def = k.sections.find((s) => s.key === 'definition')!;
    await updateSection(k.id, def.id, { body: 'A loop diuretic.' });
    const updated = (await saveConcept({ courseId: c.id, title: 'Furosemide', level: 'concept', template: 'pharmacology' }, k.id)) as Concept;
    expect(updated.sections.find((s) => s.key === 'definition')!.body).toBe('A loop diuretic.');
    expect(updated.sections.map((s) => s.title)).toContain('Mechanism of action');
  });

  it('refuses likely patient information unless you confirm', async () => {
    const c = await course();
    const k = await make(c.id, 'Wound care');
    const notes = k.sections.find((s) => s.key === 'notes')!;
    await expect(updateSection(k.id, notes.id, { body: 'Patient Jones in room 4 had…' })).rejects.toBeInstanceOf(ValidationError);
    await updateSection(k.id, notes.id, { body: 'Practised sterile technique.' });
  });

  it('editing source or AI text marks it as yours, keeping the sources', async () => {
    const c = await course();
    const k = (await saveConcept({ courseId: c.id, title: 'Osmosis', level: 'mechanism', template: 'general', definition: 'Water moves across a membrane.', definitionOrigin: 'source', definitionSources: [{ citation: 'Textbook ch. 3' }] })) as Concept;
    const def = k.sections.find((s) => s.key === 'definition')!;
    expect(def.origin).toBe('source');
    await updateSection(k.id, def.id, { body: 'In my words: water follows solutes.' });
    const after = (await db.concepts.get(k.id))!.sections.find((s) => s.id === def.id)!;
    expect(after.origin).toBe('user');
    expect(after.sources).toEqual([{ citation: 'Textbook ch. 3' }]);
  });

  it('adds, reorders and saves sections as your own template', async () => {
    const c = await course();
    const k = await make(c.id, 'Potassium');
    const s = await addSection(k.id, 'Normal range', 'foundation');
    await expect(addSection(k.id, 'normal range')).rejects.toBeInstanceOf(ValidationError);
    await moveSection(k.id, s.id, -1);
    const secs = (await db.concepts.get(k.id))!.sections;
    expect(secs[secs.length - 2].id).toBe(s.id);
    const t = await saveTemplateFrom(k.id, 'Lab values');
    expect(t.sections.map((x) => x.title)).toContain('Normal range');
    expect((await getPreferences()).learning.customTemplates).toHaveLength(1);
    const k2 = (await saveConcept({ courseId: c.id, title: 'Sodium', level: 'concept', template: `custom:${t.id}` })) as Concept;
    expect(k2.sections.map((x) => x.title)).toContain('Normal range');
  });
});

describe('links between concepts', () => {
  it('adds prerequisites, refuses loops, and keeps related links two-way', async () => {
    const c = await course();
    const a = await make(c.id, 'Solute');
    const b = await make(c.id, 'Osmosis');
    const d = await make(c.id, 'Edema');
    await addPrerequisite(b.id, a.id);
    await addPrerequisite(d.id, b.id);
    await expect(addPrerequisite(a.id, d.id)).rejects.toBeInstanceOf(ValidationError);
    await setRelated(a.id, d.id, true);
    expect((await db.concepts.get(d.id))!.related).toEqual([a.id]);
    expect((await db.concepts.get(a.id))!.related).toEqual([d.id]);
    await setRelated(d.id, a.id, false);
    expect((await db.concepts.get(a.id))!.related).toEqual([]);
  });

  it('deleting a concept clears every link to it and removes its practice questions, keeping inbox questions', async () => {
    const c = await course();
    const a = await make(c.id, 'Solute');
    const b = await make(c.id, 'Osmosis');
    await addPrerequisite(b.id, a.id);
    await setRelated(a.id, b.id, true);
    const ex = await createRecord('exams', { courseId: c.id, title: 'Quiz', examType: 'quiz', status: 'upcoming', conceptIds: [a.id] });
    await savePracticeQuestion({ conceptId: a.id, prompt: 'Define solute', answer: 'A dissolved substance' });
    const lq = await saveLearningQuestion({ question: 'Is urea a solute?', conceptId: a.id, capturedIn: 'reading', priority: 'normal' });
    await deleteConcept(a.id);
    expect((await db.concepts.get(b.id))!.prerequisites).toEqual([]);
    expect((await db.concepts.get(b.id))!.related).toEqual([]);
    expect((await db.exams.get(ex.id))!.conceptIds).toEqual([]);
    expect(await db.practiceQuestions.count()).toBe(0);
    expect((await db.learningQuestions.get(lq!.id))!.conceptId).toBeNull();
  });

  it('deleting a course removes its concepts but keeps your study session logs', async () => {
    const c = await course();
    const a = await make(c.id, 'Solute');
    const s = await createRecord('studySessions', { title: 'Review', status: 'completed', actualMinutes: 30, conceptId: a.id });
    await deleteRecord('courses', c.id);
    expect(await db.concepts.count()).toBe(0);
    expect((await db.studySessions.get(s.id))!.conceptId).toBeNull();
  });

  it('links concepts to assignments without duplicates', async () => {
    const c = await course();
    const a = await make(c.id, 'Solute');
    const as = await createRecord('assignments', { courseId: c.id, title: 'Care plan', status: 'not_started', priority: 'normal' } as never);
    await setLinkedConcepts('assignments', as.id, [a.id, a.id]);
    expect((await db.assignments.get(as.id))!.conceptIds).toEqual([a.id]);
  });
});

describe('mastery', () => {
  it('records each change with how it was decided, and practice alone never marks mastered', async () => {
    const c = await course();
    const a = await make(c.id, 'Osmosis');
    await setMastery(a.id, 'understanding', 'self', 'Explained it to a classmate');
    await setMastery(a.id, 'applying', 'practice');
    await expect(setMastery(a.id, 'mastered', 'practice')).rejects.toBeInstanceOf(ValidationError);
    await setMastery(a.id, 'mastered', 'demonstrated');
    const k = (await db.concepts.get(a.id))!;
    expect(k.mastery).toBe('mastered');
    expect(k.masteryHistory.map((e) => [e.level, e.via])).toEqual([['understanding', 'self'], ['applying', 'practice'], ['mastered', 'demonstrated']]);
  });

  it('finishing a study session does not change mastery', async () => {
    const c = await course();
    const a = await make(c.id, 'Osmosis');
    const s = await createRecord('studySessions', { title: 'Study osmosis', status: 'planned', conceptId: a.id });
    await db.studySessions.update(s.id, { status: 'completed', actualMinutes: 50 });
    expect((await db.concepts.get(a.id))!.mastery).toBe('not_introduced');
  });
});

describe('practice questions', () => {
  it('records attempts and lets you classify a wrong answer later', async () => {
    const c = await course();
    const a = await make(c.id, 'Osmosis');
    const q = (await savePracticeQuestion({ conceptId: a.id, prompt: 'Which way does water move?', answer: 'Toward higher solute concentration' }))!;
    await expect(savePracticeQuestion({ conceptId: a.id, prompt: 'which way does water move?', answer: 'x' })).rejects.toBeInstanceOf(DuplicateError);
    await recordAttempt(q.id, false);
    await recordAttempt(q.id, true, 'terminology');
    await classifyAttempt(q.id, 0, 'mechanism');
    const after = (await db.practiceQuestions.get(q.id))!;
    expect(after.attempts.map((x) => [x.correct, x.gap])).toEqual([[false, 'mechanism'], [true, null]]);
    await expect(classifyAttempt(q.id, 1, 'recall')).rejects.toThrow();
  });
});

describe('question inbox', () => {
  it('captures, refuses open duplicates, and resolves with an answer and references', async () => {
    const c = await course();
    const a = await make(c.id, 'Osmosis');
    const q = (await saveLearningQuestion({ question: 'Why does albumin matter for edema?', conceptId: a.id, capturedIn: 'clinical', priority: 'high' }))!;
    expect(q.courseId).toBe(c.id);
    await expect(saveLearningQuestion({ question: 'why does albumin matter for edema?', capturedIn: 'lecture', priority: 'low' })).rejects.toBeInstanceOf(DuplicateError);
    await expect(answerQuestion(q.id, '', [], true)).rejects.toBeInstanceOf(ValidationError);
    await answerQuestion(q.id, 'It holds water in the vessels (oncotic pressure).', ['Textbook ch. 6', ' '], true);
    const done = (await db.learningQuestions.get(q.id))!;
    expect(done.status).toBe('answered');
    expect(done.references).toEqual(['Textbook ch. 6']);
    expect(done.answeredAt).toBeTruthy();
  });
});

describe('materials and terms', () => {
  it('links a document to a concept once per location', async () => {
    const c = await course();
    const a = await make(c.id, 'Osmosis');
    const doc = await createRecord('documents', { kind: 'lecture_notes', title: 'Week 3 slides', courseId: c.id } as never);
    await linkMaterial(a.id, doc.id, 'Slides 4–9');
    await expect(linkMaterial(a.id, doc.id, 'Slides 4–9')).rejects.toBeInstanceOf(DuplicateError);
    await linkMaterial(a.id, doc.id, 'Slide 12');
    await deleteRecord('documents', doc.id);
    expect(await db.conceptMaterials.count()).toBe(0);
  });

  it('imports terms from your material as source text with the citation, linking existing ones', async () => {
    const c = await course();
    const osmosis = await make(c.id, 'Osmosis');
    const solute = await make(c.id, 'Solute', { level: 'terminology' });
    await expect(importTerms({ courseId: c.id, text: 'Solvent: the liquid', citation: '' })).rejects.toBeInstanceOf(ValidationError);
    const r = await importTerms({ courseId: c.id, text: 'Solute: a dissolved substance\nSolvent: the liquid that dissolves a solute', citation: 'Week 3 slides, slide 2', linkTo: osmosis.id });
    expect(r).toMatchObject({ added: 1, linked: 1 });
    const solvent = (await db.concepts.where('courseId').equals(c.id).filter((x) => x.title === 'Solvent').first())!;
    expect(solvent.level).toBe('terminology');
    const def = solvent.sections.find((s) => s.key === 'definition')!;
    expect(def).toMatchObject({ body: 'the liquid that dissolves a solute', origin: 'source' });
    expect(def.sources[0].citation).toBe('Week 3 slides, slide 2');
    expect((await db.concepts.get(osmosis.id))!.prerequisites.sort()).toEqual([solute.id, solvent.id].sort());
  });
});
