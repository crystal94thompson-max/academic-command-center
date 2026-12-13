import { Check, Eye, X } from 'lucide-react';
import { useId, useState } from 'react';
import { DuplicateError } from '../../db/actions';
import { ValidationError } from '../../db/assignmentActions';
import { classifyAttempt, recordAttempt, savePracticeQuestion, setMastery } from '../../db/learningActions';
import { deleteRecord } from '../../db/repository';
import type { Concept, GapKind, PracticeQuestion } from '../../db/schema';
import { GAPS, gapInfo, masteryLabel, suggestFromPractice } from '../../lib/learning';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { Button, ConfirmDialog, Notice, SelectInput, TextArea } from '../ui';
import { OriginBadge } from './bits';

const gapOptions = GAPS.map((g) => ({ value: g.key, label: g.label }));

/**
 * One practice question: try it, reveal the answer, say whether you were
 * right, and — if not — name what made it hard. That label drives review.
 */
export function PracticeCard({ q, concept, showConcept }: { q: PracticeQuestion; concept?: Concept; showConcept?: boolean }) {
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const [wrongAt, setWrongAt] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const last = q.attempts.at(-1);
  const right = q.attempts.filter((a) => a.correct).length;

  const answer = async (correct: boolean) => {
    await recordAttempt(q.id, correct);
    if (correct) {
      toast('Marked right.');
      setRevealed(false);
    } else setWrongAt(q.attempts.length);
  };

  return (
    <article className="practice-card" aria-label={`Practice question: ${q.prompt}`}>
      {showConcept && concept && <p className="eyebrow">{concept.title}</p>}
      <p className="practice-prompt">{q.prompt}</p>
      <div className="meta-line small muted">
        <OriginBadge origin={q.origin} />
        {q.sources.map((s, i) => (
          <span key={i}>Source: {s.citation}</span>
        ))}
        <span>{q.attempts.length ? `${right} of ${q.attempts.length} right${last ? ` · last ${last.correct ? 'right' : 'wrong'}` : ''}` : 'Not tried yet'}</span>
      </div>
      {!revealed ? (
        <div className="row-actions">
          <Button size="sm" onClick={() => setRevealed(true)}>
            <Eye size={16} aria-hidden /> Show answer
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        </div>
      ) : (
        <div className="practice-answer stack-sm">
          <div>
            <h4 className="h-xs">Answer</h4>
            <p>{q.answer}</p>
            {q.rationale && (
              <>
                <h4 className="h-xs">Why</h4>
                <p>{q.rationale}</p>
              </>
            )}
          </div>
          {wrongAt === null ? (
            <div className="row-actions" role="group" aria-label="How did you do?">
              <Button size="sm" variant="primary" onClick={() => answer(true)}>
                <Check size={16} aria-hidden /> I got it right
              </Button>
              <Button size="sm" onClick={() => answer(false)}>
                <X size={16} aria-hidden /> I got it wrong
              </Button>
            </div>
          ) : (
            <GapPicker
              onPick={async (gap) => {
                if (gap) await classifyAttempt(q.id, wrongAt, gap);
                setWrongAt(null);
                setRevealed(false);
                toast(gap ? `Noted: ${gapInfo(gap).label.toLowerCase()}. ${gapInfo(gap).advice}` : 'Saved without a reason. You can classify it later in Practice & gaps.');
              }}
            />
          )}
        </div>
      )}
      {editing && concept && <PracticeForm concept={concept} q={q} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this practice question?"
        body="Its answer history goes with it."
        confirmLabel="Delete question"
        tone="danger"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteRecord('practiceQuestions', q.id);
          setConfirmDelete(false);
          toast('Question deleted.');
        }}
      />
    </article>
  );
}

/** "What made it hard?" — the seven difficulty categories. */
export function GapPicker({ onPick, initial }: { onPick: (g: GapKind | null) => void; initial?: GapKind | null }) {
  const [gap, setGap] = useState<GapKind | ''>(initial ?? '');
  const name = useId();
  return (
    <fieldset className="gap-picker">
      <legend>What made it hard?</legend>
      <div className="radio-stack">
        {GAPS.map((g) => (
          <label key={g.key}>
            <input type="radio" name={name} value={g.key} checked={gap === g.key} onChange={() => setGap(g.key)} />
            <span>{g.label}</span>
          </label>
        ))}
      </div>
      <div className="row-actions mt-2">
        <Button size="sm" variant="primary" disabled={!gap} onClick={() => onPick(gap || null)}>
          Save reason
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onPick(null)}>
          Not sure — skip
        </Button>
      </div>
    </fieldset>
  );
}

export function UnclassifiedRow({ q, index, concept }: { q: PracticeQuestion; index: number; concept?: Concept }) {
  const [gap, setGap] = useState('');
  const toast = useToast();
  return (
    <li className="list-row">
      <span className="grow">
        <span className="item-title">{q.prompt}</span>
        <span className="small muted" style={{ display: 'block' }}>
          {concept?.title} · wrong on {new Date(q.attempts[index].at).toLocaleDateString()}
        </span>
      </span>
      <span className="inline-select">
        <SelectInput label="Reason" value={gap} onChange={setGap} emptyLabel="Choose…" options={gapOptions} />
      </span>
      <Button
        size="sm"
        disabled={!gap}
        onClick={async () => {
          await classifyAttempt(q.id, index, gap as GapKind);
          toast('Reason saved.');
        }}
      >
        Save
      </Button>
    </li>
  );
}

export function PracticeForm({ concept, q, onClose }: { concept: Concept; q?: PracticeQuestion; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ prompt: q?.prompt ?? '', answer: q?.answer ?? '', rationale: q?.rationale ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormModal
      title={q ? 'Edit practice question' : `Practice question for “${concept.title}”`}
      onClose={onClose}
      submitLabel={q ? 'Save' : 'Add question'}
      onSubmit={async () => {
        try {
          // Editing keeps the original origin only if the text is unchanged.
          const changed = !q || q.prompt !== v.prompt.trim() || q.answer !== v.answer.trim();
          await savePracticeQuestion({ conceptId: concept.id, ...v, origin: q && !changed ? q.origin : 'user', sources: q?.sources }, q?.id);
          toast(q ? 'Question saved.' : 'Question added.');
        } catch (e) {
          if (e instanceof ValidationError) {
            setErrors(e.fields);
            return false;
          }
          if (e instanceof DuplicateError) throw e;
          throw e;
        }
      }}
    >
      <TextArea label="Question" required value={v.prompt} onChange={(x) => setV((p) => ({ ...p, prompt: x }))} rows={3} error={errors.prompt} />
      <TextArea label="Answer" required value={v.answer} onChange={(x) => setV((p) => ({ ...p, answer: x }))} rows={3} error={errors.answer} />
      <TextArea label="Why this is the answer" value={v.rationale} onChange={(x) => setV((p) => ({ ...p, rationale: x }))} rows={3} hint="Explaining the reason builds understanding, not just recall." />
    </FormModal>
  );
}

/** Practice can suggest a mastery change. You choose whether to accept it. */
export function PracticeSuggestion({ concept, practice }: { concept: Concept; practice: PracticeQuestion[] }) {
  const toast = useToast();
  const s = suggestFromPractice(concept, practice);
  if (!s) return null;
  return (
    <Notice tone="sage">
      <p>
        Your practice suggests <strong>{masteryLabel(s.level)}</strong>. {s.reason}
      </p>
      <Button
        size="sm"
        onClick={async () => {
          await setMastery(concept.id, s.level, 'practice', s.reason);
          toast(`Mastery set to ${masteryLabel(s.level)}.`);
        }}
      >
        Accept: {masteryLabel(s.level)}
      </Button>
    </Notice>
  );
}
