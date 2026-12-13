import { describe, expect, it } from 'vitest';
import type { Concept, ConceptSection, Exam, LearningQuestion, PracticeQuestion } from '../db/schema';
import {
  extractTerms,
  foundationsOf,
  gapSummary,
  indexConcepts,
  isReady,
  isStruggling,
  layoutMap,
  learningSequence,
  learningStats,
  missingFoundations,
  orderConcepts,
  orderSections,
  recommendations,
  sectionVisibility,
  struggleReview,
  suggestFromPractice,
  TEMPLATES,
  templateSections,
  wouldCreateCycle,
} from './learning';

const T = '2026-12-01T12:00:00.000Z';
const base = { createdAt: T, updatedAt: T, archived: 0 as const, isDemo: 0 as const };
let n = 0;
function concept(id: string, p: Partial<Concept> = {}): Concept {
  return { ...base, id, courseId: 'c1', unitId: null, title: id, level: 'concept', template: 'general', summary: '', sections: [], prerequisites: [], related: [], mastery: 'not_introduced', masteryHistory: [], confused: 0, sortOrder: n++, ...p };
}
function pq(id: string, conceptId: string, attempts: PracticeQuestion['attempts']): PracticeQuestion {
  return { ...base, id, conceptId, courseId: 'c1', prompt: id, answer: 'a', origin: 'user', sources: [], attempts };
}
const at = (d: number) => new Date(Date.UTC(2026, 11, d, 12)).toISOString();

// osmosis ← (term) solute, (term) membrane; edema ← osmosis; nursing care of edema ← edema
const graph = () => [
  concept('solute', { level: 'terminology', mastery: 'understanding' }),
  concept('membrane', { level: 'terminology', mastery: 'introduced' }),
  concept('osmosis', { level: 'mechanism', prerequisites: ['solute', 'membrane'] }),
  concept('edema', { level: 'integration', prerequisites: ['osmosis'] }),
  concept('edema-care', { level: 'application', prerequisites: ['edema'] }),
];

describe('templates', () => {
  it('cover the nursing frameworks in the order foundations → mechanism → care', () => {
    const disease = TEMPLATES.disease.sections.map((s) => s.title);
    for (const t of ['Normal anatomy', 'Normal physiology', 'Pathophysiology', 'Etiology', 'Risk factors', 'Signs and symptoms', 'Diagnostic findings', 'Treatment rationale', 'Nursing interventions', 'Patient education', 'Potential complications']) expect(disease).toContain(t);
    expect(disease.indexOf('Normal physiology')).toBeLessThan(disease.indexOf('Pathophysiology'));
    const pharm = TEMPLATES.pharmacology.sections.map((s) => s.title);
    for (const t of ['Drug classification', 'Relevant anatomy and physiology', 'Mechanism of action', 'Therapeutic effects', 'Indications', 'Contraindications', 'Adverse effects', 'Drug interactions', 'Nursing considerations', 'Patient education']) expect(pharm).toContain(t);
    const skill = TEMPLATES.skill.sections.map((s) => s.title);
    for (const t of ['Purpose', 'Required foundational knowledge', 'Equipment', 'Patient preparation', 'Step-by-step procedure', 'Rationale for each step', 'Safety considerations', 'Potential complications', 'Documentation']) expect(skill).toContain(t);
    const general = TEMPLATES.general.sections.map((s) => s.title);
    for (const t of ['Definition', 'Relevant terminology', 'Foundational knowledge', 'How it works', 'Why it works', 'Step-by-step mechanism', 'Related concepts', 'Visual explanation', 'Real-world examples', 'Clinical applications', 'Common misconceptions', 'Personal notes', 'Practice questions']) expect(general).toContain(t);
  });

  it('uses a saved custom template, falling back to general if it was deleted', () => {
    const custom = [{ id: 't1', name: 'Lab values', sections: [{ key: 'definition', title: 'What it measures', role: 'core' as const }, { key: 'custom-range', title: 'Normal range', role: 'foundation' as const }] }];
    expect(templateSections('custom:t1', custom).map((s) => s.title)).toEqual(['What it measures', 'Normal range']);
    expect(templateSections('custom:gone', custom)).toBe(TEMPLATES.general.sections);
  });
});

describe('dependency graph', () => {
  it('finds every foundation underneath a concept and survives loops and deleted links', () => {
    const cs = graph();
    cs[2].prerequisites.push('deleted-concept');
    const byId = indexConcepts(cs);
    expect(foundationsOf('edema-care', byId).map((c) => c.id)).toEqual(['edema', 'osmosis', 'solute', 'membrane']);
    const loop = [concept('a', { prerequisites: ['b'] }), concept('b', { prerequisites: ['a'] })];
    expect(foundationsOf('a', indexConcepts(loop)).map((c) => c.id)).toEqual(['b']);
  });

  it('refuses a prerequisite that would create a loop', () => {
    const byId = indexConcepts(graph());
    expect(wouldCreateCycle('solute', 'edema', byId)).toBe(true);
    expect(wouldCreateCycle('osmosis', 'osmosis', byId)).toBe(true);
    expect(wouldCreateCycle('edema-care', 'solute', byId)).toBe(false);
  });

  it('orders learning so every concept comes after its foundations, terms first', () => {
    const { order, looped } = learningSequence(graph().reverse());
    const ids = order.map((c) => c.id);
    expect(ids.slice(0, 2).sort()).toEqual(['membrane', 'solute']);
    expect(ids.indexOf('osmosis')).toBeLessThan(ids.indexOf('edema'));
    expect(ids.indexOf('edema')).toBeLessThan(ids.indexOf('edema-care'));
    expect(looped).toEqual([]);
    const withLoop = learningSequence([concept('x'), concept('a', { prerequisites: ['b'] }), concept('b', { prerequisites: ['a'] })]);
    expect(withLoop.order.map((c) => c.id)).toEqual(['x', 'a', 'b']);
    expect(withLoop.looped.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('lists missing foundations most-basic first, and readiness checks direct prerequisites', () => {
    const byId = indexConcepts(graph());
    expect(missingFoundations('edema', byId).map((c) => c.id)).toEqual(['membrane', 'osmosis']);
    expect(isReady(byId.get('osmosis')!, byId)).toBe(false);
    byId.get('membrane')!.mastery = 'understanding';
    expect(isReady(byId.get('osmosis')!, byId)).toBe(true);
  });

  it('lays the map out in level columns with prerequisite and related edges', () => {
    const cs = graph();
    cs[0].related = ['membrane'];
    cs[1].related = ['solute'];
    const m = layoutMap(cs, { colWidth: 200, rowHeight: 60, pad: 10 });
    expect(m.columns).toEqual(['terminology', 'mechanism', 'integration', 'application']);
    expect(m.nodes.find((x) => x.c.id === 'edema-care')!.x).toBeGreaterThan(m.nodes.find((x) => x.c.id === 'osmosis')!.x);
    expect(m.edges.filter((e) => e.kind === 'prereq')).toHaveLength(4);
    expect(m.edges.filter((e) => e.kind === 'related')).toHaveLength(1);
  });
});

describe('learning modes', () => {
  const sec = (key: string, role: ConceptSection['role']): ConceptSection => ({ id: key, key, title: key, body: '', origin: 'user', sources: [], role });
  const sections = [sec('definition', 'core'), sec('terminology', 'foundation'), sec('how', 'mechanism'), sec('clinical', 'application'), sec('practice', 'assessment'), sec('notes', 'personal')];

  it('orders sections by mode: foundations first bottom-up, care first clinically, practice first for exams', () => {
    expect(orderSections(sections, 'bottom_up').map((s) => s.key)).toEqual(['terminology', 'definition', 'how', 'clinical', 'practice', 'notes']);
    expect(orderSections(sections, 'clinical')[0].key).toBe('clinical');
    expect(orderSections(sections, 'exam_prep')[0].key).toBe('practice');
    expect(orderSections(sections, 'top_down')[0].key).toBe('definition');
  });

  it('reveals advanced sections progressively, hides nonessential ones on request, and trims quick review', () => {
    const ctx = { mode: 'bottom_up' as const, mastery: 'introduced' as const, hideNonessential: false, template: 'general' as const };
    expect(sectionVisibility(sec('clinical', 'application'), ctx)).toBe('later');
    expect(sectionVisibility(sec('clinical', 'application'), { ...ctx, mastery: 'understanding' })).toBe('show');
    expect(sectionVisibility(sec('clinical', 'application'), { ...ctx, mode: 'top_down' })).toBe('show');
    expect(sectionVisibility(sec('examples', 'application'), { ...ctx, hideNonessential: true })).toBe('hidden');
    expect(sectionVisibility(sec('notes', 'personal'), { ...ctx, hideNonessential: true })).toBe('show');
    expect(sectionVisibility(sec('how', 'mechanism'), { ...ctx, mode: 'quick_review' })).toBe('show');
    expect(sectionVisibility(sec('why', 'mechanism'), { ...ctx, mode: 'quick_review' })).toBe('hidden');
    expect(sectionVisibility({ ...sec('definition', 'core'), hidden: true }, ctx)).toBe('hidden');
  });

  it('orders concepts by mode', () => {
    const cs = graph();
    expect(orderConcepts(cs, 'bottom_up')[0].level).toBe('terminology');
    expect(orderConcepts(cs, 'top_down')[0].id).toBe('edema-care');
    expect(orderConcepts(cs, 'clinical')[0].id).toBe('edema-care');
    expect(orderConcepts(cs, 'exam_prep')[0].mastery).toBe('not_introduced');
  });
});

describe('practice, gaps and mastery', () => {
  it('summarises the difficulties behind wrong answers', () => {
    const qs = [
      pq('q1', 'osmosis', [{ at: at(1), correct: false, gap: 'terminology' }, { at: at(2), correct: false, gap: 'terminology' }, { at: at(3), correct: true }]),
      pq('q2', 'edema', [{ at: at(2), correct: false, gap: 'mechanism' }, { at: at(3), correct: false }]),
    ];
    const s = gapSummary(qs);
    expect(s.ranked).toEqual([{ gap: 'terminology', n: 2 }, { gap: 'mechanism', n: 1 }]);
    expect(s.unclassified).toBe(1);
    expect(s.byConcept.get('osmosis')!.get('terminology')).toBe(2);
    expect(gapSummary(qs, { since: new Date(at(2)) }).ranked).toEqual([{ gap: 'terminology', n: 1 }, { gap: 'mechanism', n: 1 }]);
  });

  it('sends a struggling learner to foundations, not round the advanced concept again', () => {
    const cs = graph();
    const byId = indexConcepts(cs);
    const qs = [pq('q1', 'edema', [{ at: at(1), correct: false, gap: 'foundation' }, { at: at(2), correct: false, gap: 'foundation' }])];
    expect(isStruggling(byId.get('edema')!, qs)).toBe(true);
    const r = struggleReview(byId.get('edema')!, byId, qs);
    expect(r.foundations.map((c) => c.id)).toEqual(['membrane', 'osmosis']);
    expect(r.gap).toBe('foundation');
    expect(r.foundations.map((c) => c.id)).not.toContain('edema');
  });

  it('suggests mastery changes from practice but never suggests mastered', () => {
    const c = concept('osmosis', { mastery: 'connecting' });
    const good = [pq('q1', 'osmosis', [{ at: at(1), correct: true }, { at: at(2), correct: true }]), pq('q2', 'osmosis', [{ at: at(3), correct: true }])];
    expect(suggestFromPractice(c, good)).toMatchObject({ level: 'applying' });
    expect(suggestFromPractice({ ...c, mastery: 'applying' }, good)).toBeNull();
    const poor = [pq('q1', 'osmosis', [{ at: at(1), correct: false }, { at: at(2), correct: false }, { at: at(3), correct: true }])];
    expect(suggestFromPractice({ ...c, mastery: 'understanding' }, poor)).toMatchObject({ level: 'recognizing' });
    expect(suggestFromPractice(c, [pq('q1', 'osmosis', [{ at: at(1), correct: true }])])).toBeNull();
  });
});

describe('recommendations', () => {
  const now = new Date(Date.UTC(2026, 11, 10, 12));
  const exam: Exam = { ...base, id: 'x1', courseId: 'c1', title: 'Fluids exam', examType: 'quiz', status: 'upcoming', startsAt: new Date(Date.UTC(2026, 11, 14, 9)).toISOString(), conceptIds: ['edema'] };
  const q = (id: string, p: Partial<LearningQuestion> = {}): LearningQuestion => ({ ...base, id, question: `Why ${id}?`, courseId: 'c1', capturedIn: 'lecture', priority: 'normal', references: [], status: 'open', ...p });

  it('ranks foundations for a struggling concept first, includes open questions, and caps the list', () => {
    const cs = graph();
    cs[3].confused = 1;
    const recs = recommendations({ concepts: cs, practice: [], questions: [q('a', { priority: 'high' }), q('b'), q('c', { status: 'answered' })], exams: [exam] }, { now, limit: 3 });
    expect(recs).toHaveLength(3);
    expect(recs[0]).toMatchObject({ kind: 'foundation', conceptId: 'membrane' });
    expect(recs.some((r) => r.questionId === 'a')).toBe(true);
    expect(recs.some((r) => r.questionId === 'c')).toBe(false);
    const all = recommendations({ concepts: cs, practice: [], questions: [q('a', { priority: 'high' })], exams: [exam] }, { now, limit: 10 });
    expect(all.find((r) => r.kind === 'exam')).toMatchObject({ examId: 'x1', conceptId: 'edema' });
  });

  it('suggests the next concept you are ready for when nothing is wrong', () => {
    const recs = recommendations({ concepts: graph(), practice: [], questions: [], exams: [] }, { now, limit: 3 });
    expect(recs[0]).toMatchObject({ kind: 'next', conceptId: 'membrane' });
  });
});

describe('terms from source text', () => {
  it('pulls "Term: definition" lines exactly as written and skips everything else', () => {
    const text = ['Chapter 4 notes', '- **Osmosis**: movement of water across a selectively permeable membrane', 'Solute — a substance dissolved in a solvent', '2. Tonicity - the ability of a solution to change cell volume', 'Lecture at 10:30: bring textbook', 'https://example.edu: link', 'Osmosis: duplicate line', 'This sentence has far too many words before its colon to be a term: no'].join('\n');
    expect(extractTerms(text)).toEqual([
      { term: 'Osmosis', definition: 'movement of water across a selectively permeable membrane' },
      { term: 'Solute', definition: 'a substance dissolved in a solvent' },
      { term: 'Tonicity', definition: 'the ability of a solution to change cell volume' },
    ]);
  });
});

describe('learning analytics', () => {
  it('counts mastery, progress this week, accuracy and open questions from records only', () => {
    const cs = graph();
    cs[2].masteryHistory = [{ at: at(8), level: 'introduced', via: 'self' }, { at: at(9), level: 'understanding', via: 'self' }];
    cs[2].mastery = 'understanding';
    const qs = [pq('q1', 'osmosis', [{ at: at(9), correct: true }, { at: at(9), correct: false, gap: 'recall' }])];
    const s = learningStats({ concepts: cs, practice: qs, questions: [] }, new Date(Date.UTC(2026, 11, 10)));
    expect(s.total).toBe(5);
    expect(s.solid).toBe(2);
    expect(s.byMastery.understanding).toBe(2);
    expect(s.progressedThisWeek).toBe(1);
    expect(s.accuracy30).toBe(50);
    expect(s.gaps30.ranked).toEqual([{ gap: 'recall', n: 1 }]);
    expect(learningStats({ concepts: [], practice: [], questions: [] }, new Date()).accuracy30).toBeNull();
  });
});
