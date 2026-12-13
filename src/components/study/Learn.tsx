import { ArrowRight, ChevronRight, CircleHelp, Lightbulb, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Concept, ConceptLevel, ID, LearningMode } from '../../db/schema';
import type { StudyData } from '../../hooks/useLearningData';
import { indexConcepts, isReady, isSolid, LEVELS, missingFoundations, MODES, modeLabel, orderConcepts, recommendations, type Recommendation } from '../../lib/learning';
import { Card, Collapsible, Notice, SelectInput } from '../ui';
import { ConceptForm, ConceptLink, courseOptions, currentCourseId, LevelBadge, MasteryBadge, useLearningPrefs, type ConceptDefaults } from './bits';

const REC_ICON: Record<Recommendation['kind'], string> = {
  foundation: 'Build the foundation',
  gap: 'Targeted review',
  question: 'Open question',
  exam: 'Exam coming up',
  next: 'Next step',
  review: 'Keep it fresh',
};

export function RecommendationList({ data, courseId, limit, now }: { data: StudyData; courseId?: ID | null; limit: number; now: Date }) {
  const recs = useMemo(() => recommendations({ concepts: data.concepts, practice: data.practice, questions: data.questions, exams: data.exams }, { now, limit, courseId }), [data, courseId, limit, now]);
  if (!recs.length)
    return <p className="muted">Nothing to recommend yet. Add a few concepts and link their foundations, and suggestions will appear here.</p>;
  return (
    <ol className="rec-list">
      {recs.map((r) => {
        const to = r.questionId ? `/study?tab=questions&q=${r.questionId}` : `/study/concept/${r.conceptId}${r.sections?.length ? `?open=${r.sections.join(',')}` : ''}`;
        return (
          <li key={r.key} className={`rec rec-${r.kind}`}>
            <span className="eyebrow">{REC_ICON[r.kind]}</span>
            <Link to={to} className="rec-title">
              {r.title}
              <ArrowRight size={16} aria-hidden />
            </Link>
            <span className="small muted">{r.reason}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Course → unit → level → concept. Concepts are listed from foundational
 * terminology upwards (or in the order the chosen mode presents them).
 */
export function LearnTab({ data, now }: { data: StudyData; now: Date }) {
  const { learning, set, modeFor } = useLearningPrefs();
  const [adding, setAdding] = useState<ConceptDefaults | null>(null);
  const courseId = currentCourseId(data, learning.courseId);
  const unitId = learning.unitId && data.units.some((u) => u.id === learning.unitId && u.courseId === courseId) ? learning.unitId : null;
  const mode = modeFor(courseId);
  const course = data.courses.find((c) => c.id === courseId);
  const unit = data.units.find((u) => u.id === unitId);
  const units = data.units.filter((u) => u.courseId === courseId);
  const inScope = data.concepts.filter((c) => c.courseId === courseId && (!unitId || c.unitId === unitId));
  const byId = indexConcepts(data.concepts);
  const ordered = orderConcepts(inScope, mode);
  const levels = mode === 'top_down' ? [...LEVELS].reverse() : LEVELS;
  const last = data.concepts.find((c) => c.id === learning.lastConceptId);

  const setMode = (m: string) => {
    if (!courseId) return;
    const courseModes = { ...learning.courseModes };
    if (m) courseModes[courseId] = m as LearningMode;
    else delete courseModes[courseId];
    set({ courseModes });
  };

  if (!data.courses.length)
    return (
      <Card title="Start with a course">
        <p>Concepts are organised by course and unit. Add a course first, then build its concepts from the foundations up.</p>
        <Link className="btn btn-primary" to="/courses/new">
          <Plus size={18} aria-hidden /> Add a course
        </Link>
      </Card>
    );

  return (
    <div className="stack">
      <Card tint>
        <div className="form-grid">
          <SelectInput label="Course" value={courseId ?? ''} onChange={(x) => set({ courseId: x, unitId: null })} options={courseOptions(data)} />
          <SelectInput label="Unit or module" value={unitId ?? ''} onChange={(x) => set({ unitId: x || null })} emptyLabel="All units" options={units.map((u) => ({ value: u.id, label: u.number != null ? `${u.number}. ${u.title}` : u.title }))} />
          <SelectInput
            label="Learning mode for this course"
            value={(courseId && learning.courseModes[courseId]) || ''}
            onChange={setMode}
            emptyLabel={`Your default (${modeLabel(learning.mode)})`}
            options={MODES.map((m) => ({ value: m.key, label: m.label }))}
            hint={MODES.find((m) => m.key === mode)?.hint}
          />
        </div>
        <nav aria-label="You are here" className="crumbs small">
          <ol>
            <li>
              <button type="button" className="link-btn" onClick={() => set({ unitId: null })}>
                {course?.code ?? 'Course'}
              </button>
            </li>
            {unit && (
              <li>
                <ChevronRight size={14} aria-hidden /> {unit.title}
              </li>
            )}
            <li>
              <ChevronRight size={14} aria-hidden /> {inScope.length} concept{inScope.length === 1 ? '' : 's'}
            </li>
          </ol>
        </nav>
      </Card>

      {last && (
        <p className="resume-line">
          Pick up where you left off: <ConceptLink c={last} />
        </p>
      )}

      <Card title="Study next" action={<span className="small muted">Showing up to {learning.maxRecommendations}</span>}>
        <RecommendationList data={data} courseId={courseId} limit={learning.maxRecommendations} now={now} />
      </Card>

      {mode === 'visual' && (
        <Notice tone="sage" icon={<Lightbulb size={20} aria-hidden />}>
          Concept map mode: open the <Link to="/study?tab=map">Concept map</Link> tab to see how this course fits together.
        </Notice>
      )}

      {!inScope.length ? (
        <Card>
          <div className="empty">
            <p>
              No concepts here yet. Bottom-up works best if you start with <strong>foundational terminology</strong>: the words the rest of the unit depends on.
            </p>
            <p className="small muted">Tip: paste a glossary from your own notes with “Import terms” in any concept, keeping the citation.</p>
          </div>
        </Card>
      ) : (
        <ol className="level-ladder" aria-label="Learning levels, from foundations up">
          {levels.map((l, i) => {
            const items = ordered.filter((c) => c.level === l.key);
            const solid = items.filter(isSolid).length;
            return (
              <li key={l.key}>
                <Collapsible
                  id={`level-${courseId}-${l.key}`}
                  level={3}
                  title={`${mode === 'top_down' ? LEVELS.length - i : i + 1}. ${l.label}`}
                  defaultOpen={items.length > 0}
                  meta={<span className="small muted level-count">{items.length ? `${solid}/${items.length} understood` : 'none yet'}</span>}
                >
                  <p className="small muted">{l.hint}</p>
                  {items.length ? <ConceptRows items={items} all={data.concepts} byId={byId} /> : null}
                  <button type="button" className="link-btn small" onClick={() => setAdding({ courseId, unitId, level: l.key as ConceptLevel })}>
                    <Plus size={14} aria-hidden /> Add to {l.short.toLowerCase()}
                  </button>
                </Collapsible>
              </li>
            );
          })}
        </ol>
      )}
      {adding && <ConceptForm data={data} defaults={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function ConceptRows({ items, byId }: { items: Concept[]; all: Concept[]; byId: ReturnType<typeof indexConcepts> }) {
  return (
    <ul className="list concept-rows">
      {items.map((c) => {
        const missing = missingFoundations(c.id, byId);
        return (
          <li key={c.id} className="list-row compact">
            <span className="grow">
              <ConceptLink c={c} />
              {c.summary && <span className="small muted concept-summary">{c.summary}</span>}
              {missing.length > 0 && !isSolid(c) && (
                <span className="small warn-text concept-summary">
                  Foundations to review first: {missing.slice(0, 3).map((m) => m.title).join(', ')}
                  {missing.length > 3 ? ` and ${missing.length - 3} more` : ''}
                </span>
              )}
            </span>
            <span className="badges">
              {c.confused ? (
                <span className="badge badge-gold">
                  <CircleHelp size={14} aria-hidden /> Confusing
                </span>
              ) : null}
              {!isSolid(c) && isReady(c, byId) && c.prerequisites.length > 0 && <span className="badge badge-sage">Ready</span>}
              <LevelBadge level={c.level} />
              <MasteryBadge level={c.mastery} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
