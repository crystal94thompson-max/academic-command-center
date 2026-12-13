import { CalendarPlus, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ValidationError } from '../../db/assignmentActions';
import { answerQuestion, reopenQuestion, setLinkedConcepts } from '../../db/learningActions';
import { deleteRecord } from '../../db/repository';
import type { Exam, ID, LearningQuestion, QuestionStatus } from '../../db/schema';
import type { StudyData } from '../../hooks/useLearningData';
import { examConcepts, GAPS, gapSummary, indexConcepts, isSolid, learningSequence, learningStats, LEVELS, MASTERY, masteryIndex, missingFoundations } from '../../lib/learning';
import { formatDate } from '../../lib/format';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { useScheduleUI } from '../schedule/ScheduleUI';
import { Badge, Button, Card, ConfirmDialog, Notice, ProgressBar, SelectInput, TextArea, Tile } from '../ui';
import { ConceptLink, courseName, courseOptions, MasteryBadge, QuestionForm, SOURCES } from './bits';
import { PracticeCard, UnclassifiedRow } from './Practice';

/* ───────────────────────── Question & curiosity inbox ───────────────────────── */

const STATUS_LABEL: Record<QuestionStatus, string> = { open: 'Open', researching: 'Researching', answered: 'Answered' };

export function InboxTab({ data }: { data: StudyData }) {
  const [params] = useSearchParams();
  const focusId = params.get('q');
  const [status, setStatus] = useState<'unanswered' | QuestionStatus | 'all'>('unanswered');
  const [courseId, setCourseId] = useState('');
  const [adding, setAdding] = useState(false);
  const rows = data.questions
    .filter((q) => (status === 'all' ? true : status === 'unanswered' ? q.status !== 'answered' : q.status === status) || q.id === focusId)
    .filter((q) => !courseId || q.courseId === courseId)
    .sort((a, b) => Number(a.status === 'answered') - Number(b.status === 'answered') || prio(b) - prio(a) || b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="stack">
      <Card tint>
        <p>Questions from lecture, reading, clinical or your own study. Unanswered ones appear in your recommended study sessions until you answer them.</p>
        <div className="form-grid">
          <SelectInput
            label="Show"
            value={status}
            onChange={(x) => setStatus(x as typeof status)}
            options={[
              { value: 'unanswered', label: 'Not answered yet' },
              { value: 'open', label: 'Open' },
              { value: 'researching', label: 'Researching' },
              { value: 'answered', label: 'Answered' },
              { value: 'all', label: 'All' },
            ]}
          />
          <SelectInput label="Course" value={courseId} onChange={setCourseId} emptyLabel="All courses" options={courseOptions(data)} />
        </div>
        <div>
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus size={18} aria-hidden /> Add a question
          </Button>
        </div>
      </Card>
      {rows.length ? (
        <ul className="question-list">
          {rows.map((q) => (
            <QuestionItem key={q.id} q={q} data={data} focus={q.id === focusId} />
          ))}
        </ul>
      ) : (
        <Card>
          <p className="muted">{data.questions.length ? 'No questions match.' : 'Your inbox is empty. When something puzzles you, add it here so it is not lost.'}</p>
        </Card>
      )}
      {adding && <QuestionForm data={data} onClose={() => setAdding(false)} />}
    </div>
  );
}

const prio = (q: LearningQuestion) => (q.priority === 'high' ? 2 : q.priority === 'normal' ? 1 : 0);

function QuestionItem({ q, data, focus }: { q: LearningQuestion; data: StudyData; focus: boolean }) {
  const toast = useToast();
  const ref = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(focus);
  const [answer, setAnswer] = useState(q.answer ?? '');
  const [refs, setRefs] = useState(q.references.join('\n'));
  const [confirmPi, setConfirmPi] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const concept = data.concepts.find((c) => c.id === q.conceptId);
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: 'center' });
  }, [focus]);
  const save = async (resolved: boolean) => {
    setErr(null);
    try {
      await answerQuestion(q.id, answer, refs.split('\n'), resolved, { confirmedNoPatientInfo: confirmPi });
      toast(resolved ? 'Marked answered.' : 'Saved.');
      if (resolved) setOpen(false);
    } catch (e) {
      setErr(e instanceof ValidationError ? Object.values(e.fields)[0] : 'That could not be saved.');
    }
  };
  return (
    <li ref={ref} className={`card question-item ${q.status === 'answered' ? 'is-done' : ''}`}>
      <div className="question-head">
        <span className="grow">
          <span className="item-title">{q.question}</span>
          <span className="meta-line small muted">
            <span>{STATUS_LABEL[q.status]}</span>
            {q.priority === 'high' && <Badge tone="gold">High priority</Badge>}
            <span>{SOURCES.find((s) => s.value === q.capturedIn)?.label}{q.capturedDetail ? ` · ${q.capturedDetail}` : ''}</span>
            {q.courseId && <span>{courseName(data, q.courseId)}</span>}
            {concept && (
              <span>
                Concept: <ConceptLink c={concept} />
              </span>
            )}
          </span>
        </span>
        <Button size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
          {q.status === 'answered' ? (open ? 'Hide answer' : 'Show answer') : open ? 'Close' : 'Answer'}
        </Button>
      </div>
      {open && (
        <div className="stack-sm mt-2">
          <TextArea label="Answer" value={answer} onChange={setAnswer} rows={4} hint="In your own words. Say where you found it below." />
          <TextArea label="Supporting references" value={refs} onChange={setRefs} rows={2} hint="One per line: textbook and page, slide, instructor, guideline." />
          {err && (
            <p className="field-error" role="alert">
              {err}
            </p>
          )}
          {err && /patient/i.test(err) && (
            <label className="check">
              <input type="checkbox" checked={confirmPi} onChange={(e) => setConfirmPi(e.target.checked)} /> I checked: this is not patient information.
            </label>
          )}
          <div className="row-actions">
            {q.status !== 'answered' ? (
              <>
                <Button variant="primary" size="sm" onClick={() => save(true)}>
                  Mark answered
                </Button>
                <Button size="sm" onClick={() => save(false)}>
                  Save progress
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" onClick={() => save(true)}>
                  Save changes
                </Button>
                <Button size="sm" onClick={async () => (await reopenQuestion(q.id), toast('Question reopened.'))}>
                  Reopen
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <Pencil size={14} aria-hidden /> Edit question
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          </div>
        </div>
      )}
      {editing && <QuestionForm data={data} question={q} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={deleting}
        title="Delete this question?"
        body="Its answer and references are deleted too."
        confirmLabel="Delete question"
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          await deleteRecord('learningQuestions', q.id);
          setDeleting(false);
          toast('Question deleted.');
        }}
      />
    </li>
  );
}

/* ───────────────────────── Practice & knowledge gaps ───────────────────────── */

export function PracticeTab({ data, now }: { data: StudyData; now: Date }) {
  const [courseId, setCourseId] = useState('');
  const byId = indexConcepts(data.concepts);
  const practice = data.practice.filter((q) => !courseId || q.courseId === courseId);
  const monthAgo = new Date(now.getTime() - 30 * 864e5);
  const gaps = gapSummary(practice, { since: monthAgo });
  const unclassified = practice.flatMap((q) => q.attempts.map((a, i) => ({ q, a, i }))).filter((x) => !x.a.correct && !x.a.gap).slice(-8).reverse();
  // Practice queue: questions on concepts you do not yet understand, least-tried first.
  const queue = practice
    .filter((q) => byId.has(q.conceptId) && !isSolid(byId.get(q.conceptId)!))
    .sort((a, b) => a.attempts.length - b.attempts.length)
    .slice(0, 5);
  return (
    <div className="stack">
      <Card tint>
        <p>When you get a question wrong, name what made it hard. Those reasons decide what to review: terms, foundations, the mechanism, connections, application, recall or reading the question.</p>
        <SelectInput label="Course" value={courseId} onChange={setCourseId} emptyLabel="All courses" options={courseOptions(data)} />
      </Card>

      <Card title="Targeted review (last 30 days)">
        {!gaps.ranked.length ? (
          <p className="muted">No classified wrong answers in the last 30 days.</p>
        ) : (
          <ul className="gap-list">
            {gaps.ranked.map(({ gap, n }) => {
              const g = GAPS.find((x) => x.key === gap)!;
              const concepts = [...gaps.byConcept.entries()].filter(([, m]) => m.has(gap)).sort((a, b) => b[1].get(gap)! - a[1].get(gap)!);
              return (
                <li key={gap} className="gap-item">
                  <h3 className="h-sm">
                    {g.label} <Badge tone="gold">{n}</Badge>
                  </h3>
                  <p className="small">{g.advice}</p>
                  <ul className="inline-list">
                    {concepts.slice(0, 4).map(([cid]) => {
                      const c = byId.get(cid);
                      if (!c) return null;
                      const target = gap === 'foundation' ? (missingFoundations(cid, byId)[0] ?? c) : c;
                      return (
                        <li key={cid}>
                          <Link to={`/study/concept/${target.id}?open=${g.sections.join(',')}`}>{target.id === c.id ? `Review “${c.title}”` : `Review “${target.title}” (under “${c.title}”)`}</Link>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {unclassified.length > 0 && (
        <Card title="Wrong answers without a reason">
          <p className="small muted">Naming the difficulty makes the review above more useful.</p>
          <ul className="list">
            {unclassified.map((x) => (
              <UnclassifiedRow key={`${x.q.id}-${x.i}`} q={x.q} index={x.i} concept={byId.get(x.q.conceptId)} />
            ))}
          </ul>
        </Card>
      )}

      <Card title="Practice now">
        {queue.length ? (
          <div className="stack-sm">
            {queue.map((q) => (
              <PracticeCard key={q.id} q={q} concept={byId.get(q.conceptId)} showConcept />
            ))}
          </div>
        ) : (
          <p className="muted">{data.practice.length ? 'Every question is on a concept you already understand. Nice work.' : 'Add practice questions inside any concept, then practise here.'}</p>
        )}
      </Card>
    </div>
  );
}

/* ───────────────────────── Exam preparation ───────────────────────── */

export function ExamPrepTab({ data, now }: { data: StudyData; now: Date }) {
  const exams = data.exams.filter((e) => e.status === 'upcoming' && (!e.startsAt || new Date(e.startsAt) >= new Date(now.getTime() - 864e5))).sort((a, b) => (a.startsAt ?? '9').localeCompare(b.startsAt ?? '9'));
  if (!exams.length)
    return (
      <Card>
        <p className="muted">No upcoming exams. Add exams in a course workspace, then link the concepts each one covers here.</p>
      </Card>
    );
  return (
    <div className="stack">
      <Card tint>
        <p>Each exam lists the concepts it covers, weakest first and in an order that respects foundations. Mastery is yours to set — studying for an exam does not change it.</p>
      </Card>
      {exams.map((e) => (
        <ExamCard key={e.id} e={e} data={data} now={now} />
      ))}
    </div>
  );
}

function ExamCard({ e, data, now }: { e: Exam; data: StudyData; now: Date }) {
  const ui = useScheduleUI();
  const [linking, setLinking] = useState(false);
  const covered = examConcepts(e, data.concepts);
  const solid = covered.filter(isSolid).length;
  const weak = learningSequence(covered.filter((c) => !isSolid(c))).order.sort((a, b) => masteryIndex(a.mastery) - masteryIndex(b.mastery));
  const days = e.startsAt ? Math.ceil((new Date(e.startsAt).getTime() - now.getTime()) / 864e5) : null;
  const unitName = data.units.find((u) => u.id === e.unitId)?.title;
  return (
    <Card
      title={e.title}
      action={
        <span className="row-actions">
          <Button size="sm" onClick={() => setLinking(true)}>
            Choose concepts
          </Button>
          <Button size="sm" onClick={() => ui.newBlock({ examId: e.id, courseId: e.courseId, blockType: 'exam_prep', title: `Prepare: ${e.title}`, conceptId: weak[0]?.id ?? null })}>
            <CalendarPlus size={16} aria-hidden /> Schedule prep
          </Button>
        </span>
      }
    >
      <p className="small muted">
        {courseName(data, e.courseId)}
        {e.startsAt ? ` · ${formatDate(e.startsAt)}${days != null ? ` (${days <= 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`})` : ''}` : ' · date not set'}
        {unitName ? ` · unit: ${unitName}` : ''}
      </p>
      {covered.length ? (
        <>
          <ProgressBar label={`${e.title}: concepts understood`} value={solid} max={covered.length} tone="sage" />
          <p className="small">
            {solid} of {covered.length} concepts understood or better.
          </p>
          {weak.length ? (
            <ol className="sequence">
              {weak.slice(0, 8).map((c) => (
                <li key={c.id}>
                  <ConceptLink c={c} /> <MasteryBadge level={c.mastery} />
                </li>
              ))}
            </ol>
          ) : (
            <Notice tone="sage">Everything this exam covers is at “Understanding” or above. Practice questions keep it sharp.</Notice>
          )}
        </>
      ) : (
        <p className="muted small">No concepts linked yet. {e.unitId ? 'Concepts in its unit are included automatically. ' : ''}Choose the concepts it covers.</p>
      )}
      {linking && <LinkConceptsForm title={`Concepts for ${e.title}`} courseId={e.courseId} data={data} selected={e.conceptIds ?? []} onSave={(ids) => setLinkedConcepts('exams', e.id, ids)} onClose={() => setLinking(false)} />}
    </Card>
  );
}

/** Tick the concepts an exam or assignment covers. */
export function LinkConceptsForm({ title, courseId, data, selected, onSave, onClose }: { title: string; courseId: ID; data: Pick<StudyData, 'concepts'>; selected: ID[]; onSave: (ids: ID[]) => Promise<unknown>; onClose: () => void }) {
  const [ids, setIds] = useState(new Set(selected));
  const toast = useToast();
  const concepts = data.concepts.filter((c) => c.courseId === courseId);
  return (
    <FormModal
      title={title}
      onClose={onClose}
      onSubmit={async () => {
        await onSave([...ids]);
        toast('Linked concepts saved.');
      }}
    >
      {concepts.length ? (
        LEVELS.map((l) => {
          const items = concepts.filter((c) => c.level === l.key);
          if (!items.length) return null;
          return (
            <fieldset key={l.key} className="fieldset">
              <legend>{l.label}</legend>
              <div className="checks">
                {items.map((c) => (
                  <label key={c.id} className="check">
                    <input
                      type="checkbox"
                      checked={ids.has(c.id)}
                      onChange={(ev) => {
                        const n = new Set(ids);
                        if (ev.target.checked) n.add(c.id);
                        else n.delete(c.id);
                        setIds(n);
                      }}
                    />
                    {c.title}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })
      ) : (
        <p className="muted">This course has no concepts yet. Add them in the Study Center.</p>
      )}
    </FormModal>
  );
}

/* ───────────────────────── Learning analytics ───────────────────────── */

export function ProgressTab({ data, now }: { data: StudyData; now: Date }) {
  const [courseId, setCourseId] = useState('');
  const scoped = useMemo(
    () => ({
      concepts: data.concepts.filter((c) => !courseId || c.courseId === courseId),
      practice: data.practice.filter((q) => !courseId || q.courseId === courseId),
      questions: data.questions.filter((q) => !courseId || q.courseId === courseId),
    }),
    [data, courseId],
  );
  const s = learningStats(scoped, now);
  const weekAgo = new Date(now.getTime() - 7 * 864e5);
  const conceptMinutes = data.sessions
    .filter((x) => x.conceptId && x.status === 'completed' && x.actualMinutes && (x.plannedStart ?? x.updatedAt) >= weekAgo.toISOString())
    .filter((x) => !courseId || scoped.concepts.some((c) => c.id === x.conceptId))
    .reduce((n, x) => n + (x.actualMinutes ?? 0), 0);
  const maxM = Math.max(1, ...Object.values(s.byMastery));
  return (
    <div className="stack">
      <Card tint>
        <SelectInput label="Course" value={courseId} onChange={setCourseId} emptyLabel="All courses" options={courseOptions(data)} />
        <p className="small muted">Mastery is tracked separately from finished assignments and study time. It changes only when you assess it, accept a practice suggestion, or record understanding you demonstrated.</p>
      </Card>
      <div className="tiles">
        <Tile value={s.total} label="Concepts" />
        <Tile value={s.solid} label="Understood or better" />
        <Tile value={s.progressedThisWeek} label="Moved up this week" />
        <Tile value={s.accuracy30 == null ? '—' : `${s.accuracy30}%`} label={`Practice right (30 days, ${s.attempts30} tries)`} />
        <Tile value={s.openQuestions} label="Questions still open" />
        <Tile value={`${Math.round(conceptMinutes)}m`} label="Concept study this week" />
      </div>
      <div className="grid grid-2">
        <Card title="Mastery">
          <ul className="bar-list">
            {MASTERY.map((m) => (
              <li key={m.key}>
                <span className="bar-label">{m.label}</span>
                <span className="bar-track" aria-hidden>
                  <span className="bar actual" style={{ width: `${(s.byMastery[m.key] / maxM) * 100}%` }} />
                </span>
                <span className="bar-value small">{s.byMastery[m.key]}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Where things get hard">
          {s.gaps30.ranked.length ? (
            <ul className="list">
              {s.gaps30.ranked.map((g) => (
                <li key={g.gap} className="list-row compact">
                  <span className="grow">{GAPS.find((x) => x.key === g.gap)!.label}</span>
                  <Badge tone="gold">{g.n}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No classified wrong answers in the last 30 days.</p>
          )}
          {s.gaps30.unclassified > 0 && <p className="small muted">{s.gaps30.unclassified} wrong answer{s.gaps30.unclassified === 1 ? '' : 's'} not classified yet.</p>}
          {s.confused > 0 && <p className="small">{s.confused} concept{s.confused === 1 ? ' is' : 's are'} marked confusing.</p>}
        </Card>
        <Card title="By level">
          <ul className="list">
            {LEVELS.map((l) => (
              <li key={l.key} className="list-row compact">
                <span className="grow">{l.label}</span>
                <span className="small muted">{s.byLevel[l.key]}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
