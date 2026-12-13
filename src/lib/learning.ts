import type {
  Concept,
  ConceptLevel,
  ConceptSection,
  ConceptTemplate,
  CustomTemplate,
  Exam,
  GapKind,
  ID,
  LearningMode,
  LearningQuestion,
  MasteryLevel,
  PracticeQuestion,
  SectionRole,
} from '../db/schema';

/**
 * Bottom-up learning: concepts are organised from foundational terminology up
 * to clinical application and assessment. Everything here is worked out from
 * your own records — nothing is guessed or invented.
 */

/* ───────────────────────── Hierarchy ───────────────────────── */

export const LEVELS: { key: ConceptLevel; label: string; short: string; hint: string }[] = [
  { key: 'terminology', label: 'Foundational terminology', short: 'Terms', hint: 'The words you need before anything else makes sense.' },
  { key: 'concept', label: 'Individual concepts', short: 'Concepts', hint: 'Single ideas, each explained on its own.' },
  { key: 'mechanism', label: 'Mechanisms & processes', short: 'Mechanisms', hint: 'How something happens, step by step.' },
  { key: 'relationship', label: 'Concept relationships', short: 'Relationships', hint: 'How ideas affect and depend on each other.' },
  { key: 'integration', label: 'Integrated understanding', short: 'Integrated', hint: 'The bigger picture, putting the pieces together.' },
  { key: 'application', label: 'Clinical application', short: 'Application', hint: 'Using what you understand with real patients and situations.' },
  { key: 'assessment', label: 'Knowledge assessment', short: 'Assessment', hint: 'Checking what you can explain, connect and apply.' },
];
export const levelIndex = (l: ConceptLevel) => LEVELS.findIndex((x) => x.key === l);
export const levelLabel = (l: ConceptLevel) => LEVELS.find((x) => x.key === l)?.label ?? l;

/* ───────────────────────── Mastery ───────────────────────── */

export const MASTERY: { key: MasteryLevel; label: string; hint: string }[] = [
  { key: 'not_introduced', label: 'Not introduced', hint: 'You have not met this yet.' },
  { key: 'introduced', label: 'Introduced', hint: 'You have seen or heard it.' },
  { key: 'recognizing', label: 'Recognizing', hint: 'You recognise it when you see it.' },
  { key: 'understanding', label: 'Understanding', hint: 'You can explain it in your own words.' },
  { key: 'connecting', label: 'Connecting', hint: 'You can link it to other concepts.' },
  { key: 'applying', label: 'Applying', hint: 'You can use it in a new situation.' },
  { key: 'mastered', label: 'Mastered', hint: 'You can explain, connect and apply it reliably — you could teach it.' },
];
export const masteryIndex = (m: MasteryLevel) => MASTERY.findIndex((x) => x.key === m);
export const masteryLabel = (m: MasteryLevel) => MASTERY.find((x) => x.key === m)?.label ?? m;
/** A foundation counts as solid once you can explain it in your own words. */
export const SOLID = masteryIndex('understanding');
export const isSolid = (c: Pick<Concept, 'mastery'>) => masteryIndex(c.mastery) >= SOLID;

/* ───────────────────────── Templates ───────────────────────── */

export interface SectionDef {
  key: string;
  title: string;
  /** A gentle prompt shown in an empty section. */
  prompt: string;
  role: SectionRole;
  /** Shown in quick review and when nonessential sections are hidden. */
  essential?: boolean;
  /** Revealed progressively in bottom-up mode. */
  advanced?: boolean;
  /** Rendered with linked records as well as text. */
  special?: 'terms' | 'foundations' | 'related' | 'practice';
}

const TERMS: SectionDef = { key: 'terminology', title: 'Relevant terminology', prompt: 'Words to know first. Link terms below so their definitions are one click away.', role: 'foundation', essential: true, special: 'terms' };
const NOTES: SectionDef = { key: 'notes', title: 'Personal notes', prompt: 'Your own words, questions and memory hooks.', role: 'personal' };
const PRACTICE: SectionDef = { key: 'practice', title: 'Practice questions', prompt: 'Questions to check your understanding.', role: 'assessment', special: 'practice' };

export const TEMPLATES: Record<'general' | 'disease' | 'pharmacology' | 'skill', { label: string; description: string; sections: SectionDef[] }> = {
  general: {
    label: 'General concept',
    description: 'Definition → foundations → how and why it works → connections → application.',
    sections: [
      { key: 'definition', title: 'Definition', prompt: 'What is it, in one or two plain sentences?', role: 'core', essential: true },
      TERMS,
      { key: 'foundations', title: 'Foundational knowledge', prompt: 'What do you need to understand first? Link prerequisite concepts below.', role: 'foundation', essential: true, special: 'foundations' },
      { key: 'how', title: 'How it works', prompt: 'Describe the process in order.', role: 'mechanism', essential: true },
      { key: 'why', title: 'Why it works', prompt: 'The underlying reason — what makes it happen?', role: 'mechanism', advanced: true },
      { key: 'steps', title: 'Step-by-step mechanism', prompt: 'Number each step. One idea per step.', role: 'mechanism' },
      { key: 'related', title: 'Related concepts', prompt: 'How does this connect to other ideas?', role: 'connection', special: 'related' },
      { key: 'visual', title: 'Visual explanation', prompt: 'Describe or attach a diagram, flowchart or sketch.', role: 'connection' },
      { key: 'examples', title: 'Real-world examples', prompt: 'Where do you see this outside the textbook?', role: 'application' },
      { key: 'clinical', title: 'Clinical applications', prompt: 'How does this show up in patient care?', role: 'application', advanced: true },
      { key: 'misconceptions', title: 'Common misconceptions', prompt: 'What is easy to get wrong, and what is actually true?', role: 'core', advanced: true },
      NOTES,
      PRACTICE,
    ],
  },
  disease: {
    label: 'Disease process',
    description: 'Normal anatomy and physiology first, then what goes wrong, then nursing care.',
    sections: [
      { key: 'definition', title: 'Definition', prompt: 'What is the condition, in plain words?', role: 'core', essential: true },
      TERMS,
      { key: 'anatomy', title: 'Normal anatomy', prompt: 'The structures involved when everything is healthy.', role: 'foundation', essential: true, special: 'foundations' },
      { key: 'physiology', title: 'Normal physiology', prompt: 'How those structures normally work.', role: 'foundation', essential: true },
      { key: 'pathophysiology', title: 'Pathophysiology', prompt: 'What changes from normal, step by step.', role: 'mechanism', essential: true },
      { key: 'etiology', title: 'Etiology', prompt: 'What causes it.', role: 'core' },
      { key: 'risk', title: 'Risk factors', prompt: 'Who is more likely to develop it, and why.', role: 'core' },
      { key: 'signs', title: 'Signs and symptoms', prompt: 'Link each one back to the pathophysiology.', role: 'application', essential: true },
      { key: 'diagnostics', title: 'Diagnostic findings', prompt: 'Labs, imaging and assessment findings, and what they mean.', role: 'application' },
      { key: 'treatment', title: 'Treatment rationale', prompt: 'Why each treatment helps — tie it to the mechanism.', role: 'mechanism', advanced: true },
      { key: 'interventions', title: 'Nursing interventions', prompt: 'What you do, and the reason for each.', role: 'application', advanced: true },
      { key: 'education', title: 'Patient education', prompt: 'What the patient needs to know, in plain language.', role: 'application', advanced: true },
      { key: 'complications', title: 'Potential complications', prompt: 'What can go wrong and the early signs to watch for.', role: 'application', advanced: true },
      NOTES,
      PRACTICE,
    ],
  },
  pharmacology: {
    label: 'Pharmacology',
    description: 'The body systems involved first, then how the drug acts, then safe nursing care.',
    sections: [
      { key: 'classification', title: 'Drug classification', prompt: 'Pharmacologic and therapeutic class.', role: 'core', essential: true },
      TERMS,
      { key: 'ap', title: 'Relevant anatomy and physiology', prompt: 'The normal body processes this drug acts on.', role: 'foundation', essential: true, special: 'foundations' },
      { key: 'moa', title: 'Mechanism of action', prompt: 'What the drug does in the body, step by step.', role: 'mechanism', essential: true },
      { key: 'effects', title: 'Therapeutic effects', prompt: 'The intended result, linked to the mechanism.', role: 'core', essential: true },
      { key: 'indications', title: 'Indications', prompt: 'When it is used.', role: 'application' },
      { key: 'contraindications', title: 'Contraindications', prompt: 'When it must not be used, and why.', role: 'application', advanced: true },
      { key: 'adverse', title: 'Adverse effects', prompt: 'Explain each from the mechanism where you can.', role: 'application', advanced: true },
      { key: 'interactions', title: 'Drug interactions', prompt: 'What changes its effect, and how.', role: 'application', advanced: true },
      { key: 'nursing', title: 'Nursing considerations', prompt: 'Assessment before, during and after giving it.', role: 'application', advanced: true },
      { key: 'education', title: 'Patient education', prompt: 'What the patient needs to know, in plain language.', role: 'application', advanced: true },
      NOTES,
      PRACTICE,
    ],
  },
  skill: {
    label: 'Clinical skill',
    description: 'Purpose and foundations first, then each step with its rationale.',
    sections: [
      { key: 'purpose', title: 'Purpose', prompt: 'Why this skill is performed.', role: 'core', essential: true },
      TERMS,
      { key: 'foundations', title: 'Required foundational knowledge', prompt: 'Anatomy, physiology or principles you need first.', role: 'foundation', essential: true, special: 'foundations' },
      { key: 'equipment', title: 'Equipment', prompt: 'What you need, gathered before you start.', role: 'core' },
      { key: 'preparation', title: 'Patient preparation', prompt: 'Identification, explanation, positioning, privacy.', role: 'application' },
      { key: 'procedure', title: 'Step-by-step procedure', prompt: 'One action per numbered step.', role: 'mechanism', essential: true },
      { key: 'rationale', title: 'Rationale for each step', prompt: 'Match each step number with its reason.', role: 'mechanism', essential: true },
      { key: 'safety', title: 'Safety considerations', prompt: 'Infection control, patient safety and your own safety.', role: 'application', advanced: true },
      { key: 'complications', title: 'Potential complications', prompt: 'What can go wrong and how to respond.', role: 'application', advanced: true },
      { key: 'documentation', title: 'Documentation', prompt: 'What to record, without patient identifiers in this app.', role: 'application', advanced: true },
      NOTES,
      PRACTICE,
    ],
  },
};

export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[];

/** Section definitions for any template, including ones you saved. */
export function templateSections(t: ConceptTemplate, custom: CustomTemplate[] = []): SectionDef[] {
  if (t.startsWith('custom:')) {
    const ct = custom.find((c) => `custom:${c.id}` === t);
    if (!ct) return TEMPLATES.general.sections;
    return ct.sections.map((s) => {
      const known = allSectionDefs().find((d) => d.key === s.key);
      return { ...(known ?? { prompt: '', essential: false }), key: s.key, title: s.title, role: s.role };
    });
  }
  return TEMPLATES[t as keyof typeof TEMPLATES]?.sections ?? TEMPLATES.general.sections;
}

export function templateLabel(t: ConceptTemplate, custom: CustomTemplate[] = []) {
  if (t.startsWith('custom:')) return custom.find((c) => `custom:${c.id}` === t)?.name ?? 'Your template';
  return TEMPLATES[t as keyof typeof TEMPLATES]?.label ?? 'General concept';
}

let defsCache: SectionDef[] | null = null;
function allSectionDefs() {
  defsCache ??= Object.values(TEMPLATES).flatMap((t) => t.sections);
  return defsCache;
}
/** The definition behind a section (prompt, essential, advanced), matched by key. */
export function sectionDef(s: Pick<ConceptSection, 'key'>, t?: ConceptTemplate, custom: CustomTemplate[] = []): SectionDef | undefined {
  return (t ? templateSections(t, custom) : []).find((d) => d.key === s.key) ?? allSectionDefs().find((d) => d.key === s.key);
}

/* ───────────────────────── Learning modes ───────────────────────── */

export const MODES: { key: LearningMode; label: string; hint: string }[] = [
  { key: 'bottom_up', label: 'Bottom-up', hint: 'Foundations first, then build up. Advanced sections open as you go.' },
  { key: 'top_down', label: 'Top-down overview', hint: 'Start from the big picture, then fill in the parts.' },
  { key: 'sequential', label: 'Sequential', hint: 'One concept at a time, in the recommended order.' },
  { key: 'visual', label: 'Concept map', hint: 'See how everything connects.' },
  { key: 'clinical', label: 'Clinical application', hint: 'Lead with patient care and work back to why.' },
  { key: 'quick_review', label: 'Quick review', hint: 'Just the essentials: definitions and key points.' },
  { key: 'exam_prep', label: 'Exam preparation', hint: 'Weakest first, with practice questions up front.' },
];
export const modeLabel = (m: LearningMode) => MODES.find((x) => x.key === m)?.label ?? m;

const ROLE_ORDER: Record<LearningMode, SectionRole[]> = {
  bottom_up: ['foundation', 'core', 'mechanism', 'connection', 'application', 'assessment', 'personal'],
  sequential: ['foundation', 'core', 'mechanism', 'connection', 'application', 'assessment', 'personal'],
  top_down: ['core', 'connection', 'application', 'mechanism', 'foundation', 'assessment', 'personal'],
  visual: ['connection', 'core', 'foundation', 'mechanism', 'application', 'assessment', 'personal'],
  clinical: ['application', 'core', 'mechanism', 'foundation', 'connection', 'assessment', 'personal'],
  quick_review: ['core', 'foundation', 'mechanism', 'connection', 'application', 'assessment', 'personal'],
  exam_prep: ['assessment', 'core', 'mechanism', 'application', 'foundation', 'connection', 'personal'],
};

/** Sections in the order this learning mode presents them (stable within a role). */
export function orderSections(sections: ConceptSection[], mode: LearningMode): ConceptSection[] {
  const order = ROLE_ORDER[mode];
  return sections
    .map((s, i) => ({ s, i }))
    .sort((a, b) => order.indexOf(a.s.role) - order.indexOf(b.s.role) || a.i - b.i)
    .map((x) => x.s);
}

/** Which sections are visible straight away, and which wait behind "show more". */
export function sectionVisibility(
  s: ConceptSection,
  ctx: { mode: LearningMode; mastery: MasteryLevel; hideNonessential: boolean; template: ConceptTemplate; custom?: CustomTemplate[] },
): 'show' | 'later' | 'hidden' {
  if (s.hidden) return 'hidden';
  const def = sectionDef(s, ctx.template, ctx.custom);
  const essential = !!def?.essential || s.key === 'definition';
  if (ctx.mode === 'quick_review') return essential ? 'show' : 'hidden';
  if (ctx.hideNonessential && !essential && s.key !== 'notes' && s.key !== 'practice') return 'hidden';
  // Bottom-up reveals advanced material once the basics are understood.
  if ((ctx.mode === 'bottom_up' || ctx.mode === 'sequential') && def?.advanced && masteryIndex(ctx.mastery) < SOLID) return 'later';
  return 'show';
}

/** Concepts listed in the order a mode presents them. */
export function orderConcepts(concepts: Concept[], mode: LearningMode): Concept[] {
  const seq = learningSequence(concepts).order;
  const pos = new Map(seq.map((c, i) => [c.id, i]));
  const bySeq = (a: Concept, b: Concept) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0);
  switch (mode) {
    case 'top_down':
      return [...concepts].sort((a, b) => levelIndex(b.level) - levelIndex(a.level) || bySeq(a, b));
    case 'clinical':
      return [...concepts].sort((a, b) => Number(b.level === 'application') - Number(a.level === 'application') || bySeq(a, b));
    case 'exam_prep':
      return [...concepts].sort((a, b) => masteryIndex(a.mastery) - masteryIndex(b.mastery) || bySeq(a, b));
    default:
      return [...concepts].sort(bySeq);
  }
}

/* ───────────────────────── Dependency graph ───────────────────────── */

export type ById = Map<ID, Concept>;
export const indexConcepts = (cs: Concept[]): ById => new Map(cs.map((c) => [c.id, c]));

/** Every concept underneath this one, nearest first. Ignores links to deleted concepts and survives loops. */
export function foundationsOf(id: ID, byId: ById): Concept[] {
  const out: Concept[] = [];
  const seen = new Set<ID>([id]);
  let frontier = byId.get(id)?.prerequisites ?? [];
  while (frontier.length) {
    const next: ID[] = [];
    for (const p of frontier) {
      if (seen.has(p)) continue;
      seen.add(p);
      const c = byId.get(p);
      if (!c) continue;
      out.push(c);
      next.push(...c.prerequisites);
    }
    frontier = next;
  }
  return out;
}

/** Concepts that build directly on this one. */
export const dependentsOf = (id: ID, all: Concept[]) => all.filter((c) => c.prerequisites.includes(id));

/** Would making `prereqId` a prerequisite of `conceptId` create a loop? */
export function wouldCreateCycle(conceptId: ID, prereqId: ID, byId: ById): boolean {
  if (conceptId === prereqId) return true;
  return foundationsOf(prereqId, byId).some((c) => c.id === conceptId);
}

/**
 * Recommended learning order: every concept comes after its prerequisites.
 * Ties go to the more foundational level, then your own order. Concepts caught
 * in a loop are listed at the end so you can untangle them.
 */
export function learningSequence(concepts: Concept[]): { order: Concept[]; looped: Concept[] } {
  const ids = new Set(concepts.map((c) => c.id));
  const indeg = new Map<ID, number>();
  for (const c of concepts) indeg.set(c.id, c.prerequisites.filter((p) => ids.has(p) && p !== c.id).length);
  const rank = (a: Concept, b: Concept) => levelIndex(a.level) - levelIndex(b.level) || a.sortOrder - b.sortOrder || a.title.localeCompare(b.title);
  const ready = concepts.filter((c) => indeg.get(c.id) === 0).sort(rank);
  const order: Concept[] = [];
  while (ready.length) {
    const c = ready.shift()!;
    order.push(c);
    for (const d of concepts) {
      if (!d.prerequisites.includes(c.id) || d.id === c.id) continue;
      const n = (indeg.get(d.id) ?? 0) - 1;
      indeg.set(d.id, n);
      if (n === 0) {
        ready.push(d);
        ready.sort(rank);
      }
    }
  }
  const placed = new Set(order.map((c) => c.id));
  const looped = concepts.filter((c) => !placed.has(c.id)).sort(rank);
  return { order: [...order, ...looped], looped };
}

/** Foundations not yet understood, most basic first — what to review before this concept. */
export function missingFoundations(id: ID, byId: ById): Concept[] {
  const below = foundationsOf(id, byId).filter((c) => !isSolid(c));
  const seq = learningSequence([...byId.values()]).order;
  const pos = new Map(seq.map((c, i) => [c.id, i]));
  return below.sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
}

/** Ready to learn: every direct prerequisite is understood. */
export const isReady = (c: Concept, byId: ById) => c.prerequisites.every((p) => !byId.has(p) || isSolid(byId.get(p)!));

/* ───────────────────────── Practice & knowledge gaps ───────────────────────── */

export const GAPS: { key: GapKind; label: string; advice: string; review: 'terms' | 'foundations' | 'self' | 'related' | 'practice' | 'reading'; sections: string[] }[] = [
  { key: 'terminology', label: 'Missing terminology', advice: 'Review the terms this concept uses before trying it again.', review: 'terms', sections: ['terminology', 'definition'] },
  { key: 'foundation', label: 'Missing foundational knowledge', advice: 'Step back to the prerequisite concepts underneath this one.', review: 'foundations', sections: ['foundations', 'anatomy', 'physiology', 'ap'] },
  { key: 'mechanism', label: 'Misunderstood mechanism', advice: 'Walk through how it works one step at a time, with the reason for each step.', review: 'self', sections: ['how', 'steps', 'why', 'pathophysiology', 'moa', 'procedure', 'rationale'] },
  { key: 'connection', label: 'Difficulty connecting concepts', advice: 'Look at the concept map and explain how each linked concept affects this one.', review: 'related', sections: ['related', 'visual'] },
  { key: 'application', label: 'Difficulty applying knowledge', advice: 'Work through clinical examples, linking each finding or action back to the mechanism.', review: 'self', sections: ['clinical', 'examples', 'signs', 'interventions', 'nursing'] },
  { key: 'recall', label: 'Memory or recall difficulty', advice: 'You understood it but could not bring it back: short, spaced quick reviews help most.', review: 'practice', sections: ['definition', 'practice'] },
  { key: 'misread', label: 'Misinterpreted question', advice: 'Slow down on the question stem: underline what it actually asks before answering.', review: 'reading', sections: ['practice'] },
];
export const gapInfo = (k: GapKind) => GAPS.find((g) => g.key === k)!;

/** Wrong answers grouped by the difficulty you named, newest first. */
export function gapSummary(questions: PracticeQuestion[], opts: { since?: Date; conceptId?: ID } = {}) {
  const counts = new Map<GapKind, number>();
  const byConcept = new Map<ID, Map<GapKind, number>>();
  let unclassified = 0;
  for (const q of questions) {
    if (opts.conceptId && q.conceptId !== opts.conceptId) continue;
    for (const a of q.attempts) {
      if (a.correct) continue;
      if (opts.since && new Date(a.at) < opts.since) continue;
      if (!a.gap) {
        unclassified++;
        continue;
      }
      counts.set(a.gap, (counts.get(a.gap) ?? 0) + 1);
      const m = byConcept.get(q.conceptId) ?? new Map<GapKind, number>();
      m.set(a.gap, (m.get(a.gap) ?? 0) + 1);
      byConcept.set(q.conceptId, m);
    }
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([gap, n]) => ({ gap, n }));
  return { ranked, byConcept, unclassified };
}

/** Recent practice on a concept: the last `n` attempts across its questions. */
export function recentAttempts(conceptId: ID, questions: PracticeQuestion[], n = 10) {
  return questions
    .filter((q) => q.conceptId === conceptId)
    .flatMap((q) => q.attempts.map((a) => ({ ...a, questionId: q.id })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, n);
}

/** A concept you are struggling with: marked confusing, or most recent answers wrong. */
export function isStruggling(c: Concept, questions: PracticeQuestion[]) {
  if (c.confused) return true;
  const recent = recentAttempts(c.id, questions, 3);
  return recent.length >= 2 && recent.filter((a) => !a.correct).length >= 2;
}

/**
 * What to review when a concept is hard. Bottom-up: go to its foundations,
 * not round the same advanced material again.
 */
export function struggleReview(c: Concept, byId: ById, questions: PracticeQuestion[]) {
  const missing = missingFoundations(c.id, byId);
  const gaps = gapSummary(questions, { conceptId: c.id }).ranked;
  const top = gaps[0]?.gap;
  let foundations = missing;
  if (!foundations.length) {
    // Every foundation is marked understood: revisit the weakest direct prerequisites and terms anyway.
    foundations = c.prerequisites
      .map((p) => byId.get(p))
      .filter((x): x is Concept => !!x)
      .sort((a, b) => masteryIndex(a.mastery) - masteryIndex(b.mastery));
  }
  if (top === 'terminology') foundations = [...foundations].sort((a, b) => Number(b.level === 'terminology') - Number(a.level === 'terminology'));
  return {
    foundations: foundations.slice(0, 5),
    gap: top ?? null,
    sections: top ? gapInfo(top).sections : ['foundations', 'terminology', 'how'],
    /** True when there is nothing underneath it to step back to. */
    noFoundationsLinked: c.prerequisites.length === 0,
  };
}

/**
 * Practice can suggest a mastery change; you decide. It never suggests
 * "Mastered" — that needs your own judgement or demonstrated understanding.
 */
export function suggestFromPractice(c: Concept, questions: PracticeQuestion[]): { level: MasteryLevel; reason: string } | null {
  const recent = recentAttempts(c.id, questions, 6);
  if (recent.length < 3) return null;
  const right = recent.filter((a) => a.correct).length;
  const distinct = new Set(recent.map((a) => a.questionId)).size;
  const cur = masteryIndex(c.mastery);
  if (right / recent.length >= 0.8 && distinct >= 2 && cur < masteryIndex('applying')) {
    const next = MASTERY[Math.min(cur + 1, masteryIndex('applying'))].key;
    return { level: next, reason: `${right} of your last ${recent.length} answers were right, across ${distinct} questions.` };
  }
  if (right / recent.length < 0.5 && cur >= SOLID) {
    return { level: MASTERY[cur - 1].key, reason: `${recent.length - right} of your last ${recent.length} answers were wrong.` };
  }
  return null;
}

/* ───────────────────────── Recommendations ───────────────────────── */

export interface Recommendation {
  key: string;
  kind: 'foundation' | 'gap' | 'question' | 'exam' | 'next' | 'review';
  title: string;
  reason: string;
  conceptId?: ID;
  questionId?: ID;
  examId?: ID;
  /** Section keys to open for this review. */
  sections?: string[];
  score: number;
}

export interface LearningData {
  concepts: Concept[];
  practice: PracticeQuestion[];
  questions: LearningQuestion[];
  exams: Exam[];
}

/** Concepts an exam covers: ones linked to it, plus its unit's concepts. */
export function examConcepts(e: Exam, concepts: Concept[]) {
  return concepts.filter((c) => c.courseId === e.courseId && ((e.conceptIds ?? []).includes(c.id) || (!!e.unitId && c.unitId === e.unitId)));
}

/**
 * A short, ranked list of what to study next. It is capped on purpose — a
 * few clear next steps are easier to act on than a long list.
 */
export function recommendations(d: LearningData, opts: { now: Date; limit: number; courseId?: ID | null }): Recommendation[] {
  const concepts = d.concepts.filter((c) => !opts.courseId || c.courseId === opts.courseId);
  const byId = indexConcepts(d.concepts);
  const recs: Recommendation[] = [];

  for (const c of concepts) {
    if (!isStruggling(c, d.practice)) continue;
    const r = struggleReview(c, byId, d.practice);
    const f = r.foundations.find((x) => !isSolid(x)) ?? r.foundations[0];
    if (f) {
      recs.push({ key: `found:${c.id}`, kind: 'foundation', title: `Review “${f.title}” first`, reason: `It sits underneath “${c.title}”, which is giving you trouble. Building the foundation helps more than repeating the advanced material.`, conceptId: f.id, sections: ['definition', 'how', 'terminology'], score: 90 });
    } else if (r.gap) {
      const g = gapInfo(r.gap);
      recs.push({ key: `gap:${c.id}`, kind: 'gap', title: `${g.label}: “${c.title}”`, reason: g.advice, conceptId: c.id, sections: g.sections, score: 80 });
    } else {
      recs.push({ key: `found:${c.id}`, kind: 'foundation', title: `Break down “${c.title}”`, reason: 'No foundations are linked yet. Add the terms and concepts it depends on, then review those first.', conceptId: c.id, sections: ['terminology', 'foundations'], score: 70 });
    }
  }

  for (const q of d.questions) {
    if (q.status === 'answered' || (opts.courseId && q.courseId !== opts.courseId)) continue;
    const score = q.priority === 'high' ? 75 : q.priority === 'normal' ? 50 : 30;
    recs.push({ key: `q:${q.id}`, kind: 'question', title: `Answer your question: “${q.question.length > 70 ? `${q.question.slice(0, 67)}…` : q.question}”`, reason: q.capturedIn === 'clinical' ? 'You asked this during clinical.' : q.capturedIn === 'lecture' ? 'You asked this in a lecture.' : 'Still unanswered in your question inbox.', questionId: q.id, conceptId: q.conceptId ?? undefined, score });
  }

  for (const e of d.exams) {
    if (e.status !== 'upcoming' || !e.startsAt || (opts.courseId && e.courseId !== opts.courseId)) continue;
    const days = (new Date(e.startsAt).getTime() - opts.now.getTime()) / 864e5;
    if (days < 0 || days > 14) continue;
    const weak = examConcepts(e, concepts).filter((c) => !isSolid(c));
    if (!weak.length) continue;
    const first = learningSequence(weak).order[0];
    recs.push({ key: `exam:${e.id}`, kind: 'exam', title: `${e.title}: start with “${first.title}”`, reason: `${weak.length} concept${weak.length === 1 ? '' : 's'} for this exam ${weak.length === 1 ? 'is' : 'are'} not yet understood, and it is in ${Math.max(0, Math.round(days))} day${Math.round(days) === 1 ? '' : 's'}.`, conceptId: first.id, examId: e.id, score: 60 + Math.round(14 - days) });
  }

  // The next concept you are ready for, in learning order.
  const seq = learningSequence(concepts).order;
  const next = seq.find((c) => !isSolid(c) && isReady(c, byId) && c.mastery !== 'not_introduced') ?? seq.find((c) => !isSolid(c) && isReady(c, byId));
  if (next) recs.push({ key: `next:${next.id}`, kind: 'next', title: `Next in sequence: “${next.title}”`, reason: next.prerequisites.length ? 'Its foundations are in place.' : 'It does not depend on anything else, so it is a good place to start.', conceptId: next.id, score: 40 });

  // Light review of things you understand but have not touched for two weeks.
  const stale = concepts
    .filter((c) => isSolid(c) && c.mastery !== 'mastered')
    .filter((c) => {
      const last = c.masteryHistory.at(-1)?.at ?? c.updatedAt;
      return opts.now.getTime() - new Date(last).getTime() > 14 * 864e5;
    })
    .sort((a, b) => (a.masteryHistory.at(-1)?.at ?? a.updatedAt).localeCompare(b.masteryHistory.at(-1)?.at ?? b.updatedAt))[0];
  if (stale) recs.push({ key: `review:${stale.id}`, kind: 'review', title: `Quick review: “${stale.title}”`, reason: 'You understood it; a short review keeps it from fading.', conceptId: stale.id, sections: ['definition', 'practice'], score: 20 });

  // One recommendation per concept (the strongest), then the top few.
  const seen = new Set<string>();
  return recs
    .sort((a, b) => b.score - a.score)
    .filter((r) => {
      const k = r.conceptId && r.kind !== 'question' ? `c:${r.conceptId}` : r.key;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, Math.max(1, opts.limit));
}

/* ───────────────────────── Source text → terms ───────────────────────── */

/**
 * Pull "Term: definition" (or "Term — definition", "Term - definition") lines
 * out of text you paste from your own material. Nothing is generated: each
 * definition is exactly what the source says.
 */
export function extractTerms(text: string): { term: string; definition: string }[] {
  const out: { term: string; definition: string }[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•▪◦]|\d+[.)])\s*/, '').trim();
    const m = /^([^:—–]{1,60}?)\s*(?::|—|–|\s-\s)\s*(.{3,})$/.exec(line);
    if (!m) continue;
    const term = m[1].replace(/\*\*|__/g, '').trim();
    const definition = m[2].trim();
    if (!term || term.split(/\s+/).length > 6 || /^(https?|www)/i.test(term) || (/\d$/.test(term) && /^\d{2}\b/.test(definition))) continue;
    const k = term.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ term, definition });
  }
  return out;
}

/* ───────────────────────── Analytics ───────────────────────── */

export function learningStats(d: Pick<LearningData, 'concepts' | 'practice' | 'questions'>, now: Date) {
  const weekAgo = new Date(now.getTime() - 7 * 864e5);
  const monthAgo = new Date(now.getTime() - 30 * 864e5);
  const byMastery = Object.fromEntries(MASTERY.map((m) => [m.key, 0])) as Record<MasteryLevel, number>;
  const byLevel = Object.fromEntries(LEVELS.map((l) => [l.key, 0])) as Record<ConceptLevel, number>;
  let progressedThisWeek = 0;
  for (const c of d.concepts) {
    byMastery[c.mastery]++;
    byLevel[c.level]++;
    const h = c.masteryHistory;
    const rose = h.some((e, i) => new Date(e.at) >= weekAgo && masteryIndex(e.level) > masteryIndex(i ? h[i - 1].level : 'not_introduced'));
    if (rose) progressedThisWeek++;
  }
  const attempts = d.practice.flatMap((q) => q.attempts).filter((a) => new Date(a.at) >= monthAgo);
  const correct = attempts.filter((a) => a.correct).length;
  return {
    total: d.concepts.length,
    byMastery,
    byLevel,
    solid: d.concepts.filter(isSolid).length,
    confused: d.concepts.filter((c) => c.confused).length,
    progressedThisWeek,
    attempts30: attempts.length,
    accuracy30: attempts.length ? Math.round((correct / attempts.length) * 100) : null,
    gaps30: gapSummary(d.practice, { since: monthAgo }),
    openQuestions: d.questions.filter((q) => q.status !== 'answered').length,
    answeredThisWeek: d.questions.filter((q) => q.status === 'answered' && q.answeredAt && new Date(q.answeredAt) >= weekAgo).length,
  };
}

/* ───────────────────────── Concept map layout ───────────────────────── */

export interface MapNode {
  c: Concept;
  x: number;
  y: number;
}

/**
 * Lay concepts out in columns by level — foundations on the left, application
 * on the right — ordered within each column by the learning sequence.
 */
export function layoutMap(concepts: Concept[], opts: { colWidth: number; rowHeight: number; pad: number }) {
  const seq = learningSequence(concepts).order;
  const cols = LEVELS.map((l) => seq.filter((c) => c.level === l.key)).filter((col) => col.length);
  const nodes: MapNode[] = [];
  cols.forEach((col, ci) => col.forEach((c, ri) => nodes.push({ c, x: opts.pad + ci * opts.colWidth, y: opts.pad + ri * opts.rowHeight })));
  const ids = new Set(concepts.map((c) => c.id));
  const edges: { from: ID; to: ID; kind: 'prereq' | 'related' }[] = concepts.flatMap((c) => c.prerequisites.filter((p) => ids.has(p)).map((p) => ({ from: p, to: c.id, kind: 'prereq' as const })));
  const relatedSeen = new Set<string>();
  for (const c of concepts) {
    for (const r of c.related) {
      if (!ids.has(r)) continue;
      const k = [c.id, r].sort().join('|');
      if (relatedSeen.has(k)) continue;
      relatedSeen.add(k);
      edges.push({ from: c.id, to: r, kind: 'related' });
    }
  }
  const width = opts.pad * 2 + Math.max(1, cols.length) * opts.colWidth;
  const height = opts.pad * 2 + Math.max(1, ...cols.map((c) => c.length)) * opts.rowHeight;
  return { nodes, edges, width, height, columns: cols.map((col) => col[0].level) };
}
