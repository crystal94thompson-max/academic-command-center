import { ArrowDown, ArrowUp, BookOpen, CalendarPlus, ChevronRight, CircleHelp, EyeOff, Eye, FileUp, Link2, MessageCircleQuestion, Pencil, Plus, Timer, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConceptForm, ConceptLink, courseName, LevelBadge, MasteryBadge, modeOptions, OriginBadge, QuestionForm, useLearningPrefs } from '../components/study/bits';
import { PracticeCard, PracticeForm, PracticeSuggestion } from '../components/study/Practice';
import { FormModal } from '../components/dashboard/forms';
import { useScheduleUI } from '../components/schedule/ScheduleUI';
import { DOC_KINDS } from '../components/courses/labels';
import { Badge, Button, Card, ConfirmDialog, Notice, PageHeader, SelectInput, Switch, TextArea, TextInput } from '../components/ui';
import { DuplicateError, startFocus, uploadDocument } from '../db/actions';
import { ValidationError } from '../db/assignmentActions';
import {
  addPrerequisite,
  addSection,
  deleteConcept,
  importTerms,
  linkMaterial,
  moveSection,
  removePrerequisite,
  removeSection,
  saveTemplateFrom,
  setConfused,
  setMastery,
  setRelated,
  updateSection,
} from '../db/learningActions';
import { deleteRecord } from '../db/repository';
import type { Concept, ConceptSection, DocumentKind, ID, MasteryLevel, SectionRole } from '../db/schema';
import { useLearningData, type StudyData } from '../hooks/useLearningData';
import { extractTerms, gapInfo, modeLabel, indexConcepts, isStruggling, levelLabel, MASTERY, masteryLabel, missingFoundations, orderSections, sectionDef, sectionVisibility, struggleReview, templateLabel, wouldCreateCycle } from '../lib/learning';
import { learningAiEnabled } from '../integrations/registry';
import { useToast } from '../state/Toast';

/**
 * One concept, section by section, from foundations to application. Sections
 * are short and fold away; advanced ones wait until the basics are in place.
 */
export default function ConceptWorkspace() {
  const { conceptId } = useParams();
  const data = useLearningData();
  if (!data) return <div aria-busy="true" style={{ minHeight: '50vh' }} />;
  const c = data.concepts.find((x) => x.id === conceptId);
  if (!c)
    return (
      <>
        <PageHeader eyebrow="Study Center" title="Concept not found" lede="It may have been deleted." />
        <Link className="btn" to="/study">
          Back to Study Center
        </Link>
      </>
    );
  return <Workspace key={c.id} c={c} data={data} />;
}

function Workspace({ c, data }: { c: Concept; data: StudyData }) {
  const { learning, set, modeFor } = useLearningPrefs();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const ui = useScheduleUI();
  const mode = modeFor(c.courseId);
  const byId = useMemo(() => indexConcepts(data.concepts), [data.concepts]);
  const course = data.courses.find((x) => x.id === c.courseId);
  const unit = data.units.find((u) => u.id === c.unitId);
  const highlight = useMemo(() => new Set((params.get('open') ?? '').split(',').filter(Boolean)), [params]);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [revealAdvanced, setRevealAdvanced] = useState(false);

  // Remember your place.
  useEffect(() => {
    if (learning.lastConceptId !== c.id) set({ lastConceptId: c.id, courseId: c.courseId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);

  const ctx = { mode, mastery: c.mastery, hideNonessential: learning.hideNonessential, template: c.template, custom: learning.customTemplates };
  const ordered = orderSections(c.sections, mode);
  const shown = ordered.filter((s) => sectionVisibility(s, ctx) === 'show' || highlight.has(s.key) || (revealAdvanced && sectionVisibility(s, ctx) === 'later'));
  const later = ordered.filter((s) => sectionVisibility(s, ctx) === 'later' && !shown.includes(s));
  const hidden = ordered.filter((s) => sectionVisibility(s, ctx) === 'hidden' && !shown.includes(s));

  // Open sections: remembered per concept; by default the first two (or the ones a review asked for).
  const stored = learning.openSections[c.id];
  const openIds = new Set(stored ?? (highlight.size ? shown.filter((s) => highlight.has(s.key)).map((s) => s.id) : [...shown.slice(0, 2), ...shown.filter((s) => s.key === 'definition' && s.body)].map((s) => s.id)));
  useEffect(() => {
    if (!highlight.size) return;
    const ids = c.sections.filter((s) => highlight.has(s.key)).map((s) => s.id);
    if (ids.length) set({ openSections: { ...learning.openSections, [c.id]: [...new Set([...(stored ?? []), ...ids])] } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const toggle = (id: ID) => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ openSections: { ...learning.openSections, [c.id]: [...next] } });
  };

  const studyMinutes = data.sessions.filter((s) => s.conceptId === c.id && s.status === 'completed').reduce((n, s) => n + (s.actualMinutes ?? 0), 0);
  const linkedAssignments = data.assignments.filter((a) => (a.conceptIds ?? []).includes(c.id));
  const linkedExams = data.exams.filter((e) => (e.conceptIds ?? []).includes(c.id) || (!!e.unitId && e.unitId === c.unitId && e.courseId === c.courseId));

  return (
    <>
      <nav aria-label="Breadcrumb" className="crumbs small">
        <ol>
          <li>
            <Link to="/study">Study Center</Link>
          </li>
          <li>
            <ChevronRight size={14} aria-hidden />{' '}
            <button type="button" className="link-btn" onClick={() => (set({ courseId: c.courseId, unitId: null }), navigate('/study'))}>
              {course?.code ?? 'Course'}
            </button>
          </li>
          {unit && (
            <li>
              <ChevronRight size={14} aria-hidden />{' '}
              <button type="button" className="link-btn" onClick={() => (set({ courseId: c.courseId, unitId: unit.id }), navigate('/study'))}>
                {unit.title}
              </button>
            </li>
          )}
          <li>
            <ChevronRight size={14} aria-hidden /> {levelLabel(c.level)}
          </li>
        </ol>
      </nav>
      <PageHeader
        eyebrow={`${courseName(data, c.courseId)} · ${templateLabel(c.template, learning.customTemplates)}`}
        title={c.title}
        lede={c.summary || undefined}
        action={
          <span className="row-actions">
            <Button variant="primary" onClick={async () => (await startFocus({ key: `concept:${c.id}`, title: `Study: ${c.title}`, courseId: c.courseId, conceptId: c.id }), navigate('/'))}>
              <Timer size={18} aria-hidden /> Study in focus mode
            </Button>
            <Button onClick={() => ui.newBlock({ courseId: c.courseId, blockType: 'study', title: `Review: ${c.title}`, conceptId: c.id })}>
              <CalendarPlus size={18} aria-hidden /> Schedule review
            </Button>
            <Button onClick={() => setEditing(true)}>
              <Pencil size={18} aria-hidden /> Edit
            </Button>
          </span>
        }
      />
      <p className="badges concept-badges">
        <LevelBadge level={c.level} />
        <MasteryBadge level={c.mastery} />
        {c.confused ? <Badge tone="gold">Marked confusing</Badge> : null}
        {studyMinutes > 0 && <Badge tone="neutral">{studyMinutes} min studied</Badge>}
      </p>

      <div className="concept-layout">
        <div className="concept-main stack">
          <Card tint>
            <div className="form-grid">
              <SelectInput
                label="Learning mode for this course"
                value={learning.courseModes[c.courseId] ?? ''}
                onChange={(m) => {
                  const courseModes = { ...learning.courseModes };
                  if (m) courseModes[c.courseId] = m as typeof mode;
                  else delete courseModes[c.courseId];
                  set({ courseModes });
                }}
                emptyLabel={`Your default (${modeLabel(learning.mode)})`}
                options={modeOptions}
              />
              <Switch label="Hide nonessential sections" description="Keep just the core of each concept on screen." checked={learning.hideNonessential} onChange={(v) => set({ hideNonessential: v })} />
            </div>
          </Card>

          {highlight.size > 0 && <Notice tone="sage">Opened the sections this review is about. The rest are still here, folded away.</Notice>}

          <ol className="section-list" aria-label="Sections">
            {shown.map((s, i) => (
              <SectionCard key={s.id} c={c} s={s} data={data} byId={byId} open={openIds.has(s.id)} onToggle={() => toggle(s.id)} highlight={highlight.has(s.key)} first={i === 0} last={i === shown.length - 1} />
            ))}
          </ol>

          {later.length > 0 && (
            <Card className="reveal-card">
              <p>
                <strong>
                  {later.length} more advanced section{later.length === 1 ? '' : 's'}
                </strong>{' '}
                ({later.map((s) => s.title).join(', ')}) open{later.length === 1 ? 's' : ''} up once you understand the basics. Building the foundation first makes these easier.
              </p>
              <Button size="sm" onClick={() => setRevealAdvanced(true)}>
                Show them now
              </Button>
            </Card>
          )}
          {hidden.length > 0 && (
            <details className="card hidden-sections">
              <summary>
                {hidden.length} hidden section{hidden.length === 1 ? '' : 's'}
              </summary>
              <ul className="list">
                {hidden.map((s) => (
                  <li key={s.id} className="list-row compact">
                    <span className="grow">{s.title}</span>
                    {s.hidden ? (
                      <Button size="sm" onClick={() => updateSection(c.id, s.id, { hidden: false })}>
                        <Eye size={14} aria-hidden /> Show
                      </Button>
                    ) : (
                      <span className="small muted">{mode === 'quick_review' ? 'Hidden in quick review' : 'Nonessential'}</span>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="row-actions">
            <Button onClick={() => setAddingSection(true)}>
              <Plus size={18} aria-hidden /> Add a section
            </Button>
            <Button variant="ghost" onClick={() => setSavingTemplate(true)}>
              Save layout as a template
            </Button>
          </div>
        </div>

        <aside className="concept-side stack" aria-label="Mastery, help and materials">
          <MasteryCard c={c} data={data} />
          <StruggleCard c={c} data={data} byId={byId} />
          <MaterialsCard c={c} data={data} />
          <Card
            title="Questions"
            action={
              <Button size="sm" onClick={() => setAsking(true)}>
                <MessageCircleQuestion size={16} aria-hidden /> Ask
              </Button>
            }
          >
            <ConceptQuestions c={c} data={data} />
          </Card>
          {(linkedAssignments.length > 0 || linkedExams.length > 0) && (
            <Card title="Linked work">
              <ul className="list">
                {linkedAssignments.map((a) => (
                  <li key={a.id} className="list-row compact">
                    <span className="grow">{a.title}</span>
                    <Badge tone="neutral">Assignment</Badge>
                  </li>
                ))}
                {linkedExams.map((e) => (
                  <li key={e.id} className="list-row compact">
                    <span className="grow">{e.title}</span>
                    <Badge tone="neutral">Exam</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Button variant="ghost" onClick={() => setDeleting(true)}>
            <Trash2 size={16} aria-hidden /> Delete concept
          </Button>
        </aside>
      </div>

      {editing && <ConceptForm data={data} concept={c} onClose={() => setEditing(false)} />}
      {asking && <QuestionForm data={data} defaults={{ courseId: c.courseId, conceptId: c.id }} onClose={() => setAsking(false)} />}
      {addingSection && <AddSectionForm c={c} onClose={() => setAddingSection(false)} />}
      {savingTemplate && <SaveTemplateForm c={c} onClose={() => setSavingTemplate(false)} />}
      <ConfirmDialog
        open={deleting}
        title={`Delete “${c.title}”?`}
        body="Its sections, practice questions and material links are deleted. Links from other concepts, assignments and exams are removed. Questions in your inbox are kept."
        confirmLabel="Delete concept"
        requireText="delete"
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          await deleteConcept(c.id);
          set({ lastConceptId: null });
          toast('Concept deleted.');
          navigate('/study');
        }}
      />
    </>
  );
}

/* ───────────────────────── Sections ───────────────────────── */

function SectionCard({ c, s, data, byId, open, onToggle, highlight, first, last }: { c: Concept; s: ConceptSection; data: StudyData; byId: Map<ID, Concept>; open: boolean; onToggle: () => void; highlight: boolean; first: boolean; last: boolean }) {
  const toast = useToast();
  const { learning } = useLearningPrefs();
  const def = sectionDef(s, c.template, learning.customTemplates);
  const [edit, setEdit] = useState(false);
  const [body, setBody] = useState(s.body);
  const [fromSource, setFromSource] = useState(s.origin === 'source');
  const [citation, setCitation] = useState(s.sources[0]?.citation ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [confirmPi, setConfirmPi] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: 'start' });
  }, [highlight]);
  const bodyId = `sec-${s.id}`;
  // Terms from this course that appear in the text, with their definitions one click away.
  const terms = useMemo(() => {
    if (!s.body) return [];
    const text = s.body.toLowerCase();
    return data.concepts.filter((t) => t.courseId === c.courseId && t.id !== c.id && t.level === 'terminology' && t.title.length > 2 && text.includes(t.title.toLowerCase())).slice(0, 8);
  }, [s.body, data.concepts, c.courseId, c.id]);

  const save = async () => {
    setErr(null);
    if (fromSource && !citation.trim()) return setErr('Say where this text comes from, so the source stays with it.');
    try {
      await updateSection(c.id, s.id, { body, origin: fromSource ? 'source' : s.origin === 'ai' && body === s.body ? 'ai' : 'user', sources: citation.trim() ? [{ citation: citation.trim(), documentId: s.sources[0]?.documentId ?? null }] : [] }, { confirmedNoPatientInfo: confirmPi });
      setEdit(false);
      toast('Section saved.');
    } catch (e) {
      setErr(e instanceof ValidationError ? Object.values(e.fields)[0] : 'That could not be saved.');
    }
  };

  return (
    <li ref={ref} className={`card section-card ${highlight ? 'is-highlight' : ''}`} id={`section-${s.key}`}>
      <h2 className="collapsible-head section-head">
        <button type="button" className="collapsible-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="h h-sm">{s.title}</span>
          {s.body ? <OriginBadge origin={s.origin} /> : <span className="small muted">empty</span>}
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="section-body">
        {edit ? (
          <div className="stack-sm">
            <TextArea label={s.title} value={body} onChange={setBody} rows={6} hint={def?.prompt} />
            <label className="check small">
              <input type="checkbox" checked={fromSource} onChange={(e) => setFromSource(e.target.checked)} /> Copied word-for-word from a source
            </label>
            <TextInput label={fromSource ? 'Source (required)' : 'Source, if any'} value={citation} onChange={setCitation} hint="e.g. “Textbook ch. 4, p. 112” or “Week 2 slides, slide 8”." />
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
              <Button size="sm" variant="primary" onClick={save}>
                Save section
              </Button>
              <Button size="sm" onClick={() => (setEdit(false), setBody(s.body), setErr(null))}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            {s.body ? <p className="section-text">{s.body}</p> : <p className="muted small">{def?.prompt ?? 'Nothing here yet.'}</p>}
            {s.sources.length > 0 && <p className="small muted">Source: {s.sources.map((x) => x.citation).join('; ')}</p>}
            {terms.length > 0 && (
              <div className="term-help">
                <span className="small strong">Terms used here</span>
                {terms.map((t) => (
                  <details key={t.id} className="term">
                    <summary>{t.title}</summary>
                    <p className="small">{t.sections.find((x) => x.key === 'definition')?.body || t.summary || 'No definition yet.'}</p>
                    <ConceptLink c={t}>Open “{t.title}”</ConceptLink>
                  </details>
                ))}
              </div>
            )}
          </>
        )}
        {def?.special === 'foundations' && <PrereqEditor c={c} data={data} byId={byId} />}
        {def?.special === 'terms' && <TermsEditor c={c} data={data} byId={byId} />}
        {def?.special === 'related' && <RelatedEditor c={c} data={data} byId={byId} />}
        {def?.special === 'practice' && <PracticeList c={c} data={data} />}
        {!edit && (
          <div className="section-tools">
            <Button size="sm" onClick={() => setEdit(true)}>
              <Pencil size={14} aria-hidden /> {s.body ? 'Edit' : 'Write'}
            </Button>
            <Button size="sm" variant="ghost" disabled={first} onClick={() => moveSection(c.id, s.id, -1)}>
              <ArrowUp size={14} aria-hidden /> <span className="visually-hidden">Move {s.title}</span> up
            </Button>
            <Button size="sm" variant="ghost" disabled={last} onClick={() => moveSection(c.id, s.id, 1)}>
              <ArrowDown size={14} aria-hidden /> <span className="visually-hidden">Move {s.title}</span> down
            </Button>
            <Button size="sm" variant="ghost" onClick={async () => (await updateSection(c.id, s.id, { hidden: true }), toast(`“${s.title}” hidden. Find it under hidden sections.`))}>
              <EyeOff size={14} aria-hidden /> Hide
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
              <X size={14} aria-hidden /> Remove
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmRemove}
        title={`Remove “${s.title}”?`}
        body={s.body ? 'What you wrote in it is deleted. Hiding it instead keeps the text.' : 'This removes the empty section from this concept.'}
        confirmLabel="Remove section"
        onCancel={() => setConfirmRemove(false)}
        onConfirm={async () => {
          await removeSection(c.id, s.id);
          setConfirmRemove(false);
          toast('Section removed.');
        }}
      />
    </li>
  );
}

/* ───────────────────────── Links between concepts ───────────────────────── */

function PrereqEditor({ c, data, byId }: { c: Concept; data: StudyData; byId: Map<ID, Concept> }) {
  const toast = useToast();
  const [pick, setPick] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const prereqs = c.prerequisites.map((p) => byId.get(p)).filter((x): x is Concept => !!x && x.level !== 'terminology');
  const missing = new Set(missingFoundations(c.id, byId).map((x) => x.id));
  const options = data.concepts.filter((x) => x.courseId === c.courseId && x.id !== c.id && !c.prerequisites.includes(x.id) && x.level !== 'terminology' && !wouldCreateCycle(c.id, x.id, byId));
  return (
    <div className="link-editor">
      <h3 className="h-xs">Builds on these concepts</h3>
      {prereqs.length ? (
        <ul className="chip-list">
          {prereqs.map((p) => (
            <li key={p.id} className={`chip ${missing.has(p.id) ? 'chip-warn' : ''}`}>
              <ConceptLink c={p} />
              {missing.has(p.id) && <span className="small"> · review first</span>}
              <button type="button" className="chip-x" aria-label={`Remove ${p.title} as a foundation`} onClick={() => removePrerequisite(c.id, p.id)}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">No foundations linked yet.</p>
      )}
      <LinkPicker
        label="Add a foundation"
        value={pick}
        onChange={setPick}
        options={options}
        onAdd={async () => {
          setErr(null);
          try {
            await addPrerequisite(c.id, pick);
            setPick('');
            toast('Foundation linked.');
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'That link could not be made.');
          }
        }}
      />
      {err && (
        <p className="field-error" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

function TermsEditor({ c, data, byId }: { c: Concept; data: StudyData; byId: Map<ID, Concept> }) {
  const toast = useToast();
  const [pick, setPick] = useState('');
  const [importing, setImporting] = useState(false);
  const terms = c.prerequisites.map((p) => byId.get(p)).filter((x): x is Concept => !!x && x.level === 'terminology');
  const options = data.concepts.filter((x) => x.courseId === c.courseId && x.id !== c.id && x.level === 'terminology' && !c.prerequisites.includes(x.id) && !wouldCreateCycle(c.id, x.id, byId));
  return (
    <div className="link-editor">
      <h3 className="h-xs">Terms to know first</h3>
      {terms.length ? (
        <dl className="term-list">
          {terms.map((t) => (
            <div key={t.id}>
              <dt>
                <ConceptLink c={t} /> <MasteryBadge level={t.mastery} />
                <button type="button" className="chip-x" aria-label={`Unlink ${t.title}`} onClick={() => removePrerequisite(c.id, t.id)}>
                  <X size={14} aria-hidden />
                </button>
              </dt>
              <dd className="small">{t.sections.find((x) => x.key === 'definition')?.body || t.summary || <span className="muted">No definition yet.</span>}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="small muted">No terms linked yet.</p>
      )}
      <LinkPicker
        label="Link a term"
        value={pick}
        onChange={setPick}
        options={options}
        onAdd={async () => {
          await addPrerequisite(c.id, pick);
          setPick('');
          toast('Term linked.');
        }}
      />
      <Button size="sm" variant="ghost" onClick={() => setImporting(true)}>
        <BookOpen size={14} aria-hidden /> Import terms from your notes
      </Button>
      {importing && <ImportTermsForm c={c} data={data} onClose={() => setImporting(false)} />}
    </div>
  );
}

function RelatedEditor({ c, data, byId }: { c: Concept; data: StudyData; byId: Map<ID, Concept> }) {
  const [pick, setPick] = useState('');
  const toast = useToast();
  const related = c.related.map((r) => byId.get(r)).filter((x): x is Concept => !!x);
  const options = data.concepts.filter((x) => x.courseId === c.courseId && x.id !== c.id && !c.related.includes(x.id) && !c.prerequisites.includes(x.id));
  return (
    <div className="link-editor">
      <h3 className="h-xs">Related concepts</h3>
      {related.length ? (
        <ul className="chip-list">
          {related.map((r) => (
            <li key={r.id} className="chip">
              <ConceptLink c={r} />
              <button type="button" className="chip-x" aria-label={`Unlink ${r.title}`} onClick={() => setRelated(c.id, r.id, false)}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">None linked yet.</p>
      )}
      <LinkPicker label="Link a related concept" value={pick} onChange={setPick} options={options} onAdd={async () => (await setRelated(c.id, pick, true), setPick(''), toast('Linked both ways.'))} />
    </div>
  );
}

function LinkPicker({ label, value, onChange, options, onAdd }: { label: string; value: string; onChange: (v: string) => void; options: Concept[]; onAdd: () => void }) {
  if (!options.length) return null;
  return (
    <div className="link-picker">
      <SelectInput label={label} value={value} onChange={onChange} emptyLabel="Choose…" options={options.map((o) => ({ value: o.id, label: `${o.title} (${levelLabel(o.level).toLowerCase()})` }))} />
      <Button size="sm" disabled={!value} onClick={onAdd}>
        <Link2 size={14} aria-hidden /> Link
      </Button>
    </div>
  );
}

function ImportTermsForm({ c, data, onClose }: { c: Concept; data: StudyData; onClose: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [citation, setCitation] = useState('');
  const [docId, setDocId] = useState('');
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const found = extractTerms(text);
  const docs = data.documents.filter((d) => d.courseId === c.courseId);
  return (
    <FormModal
      title="Import terms"
      wide
      onClose={onClose}
      submitLabel={found.length ? `Import ${found.length - skip.size} term${found.length - skip.size === 1 ? '' : 's'}` : 'Import'}
      onSubmit={async () => {
        setErrors({});
        try {
          const r = await importTerms({ courseId: c.courseId, unitId: c.unitId, text, citation, documentId: docId || null, linkTo: c.id, only: found.map((f) => f.term).filter((t) => !skip.has(t)) });
          toast(`${r.added} term${r.added === 1 ? '' : 's'} added${r.linked ? `, ${r.linked} already existed and were linked` : ''}.`);
        } catch (e) {
          if (e instanceof ValidationError) {
            setErrors(e.fields);
            return false;
          }
          throw e;
        }
      }}
    >
      <p className="small">
        Paste a glossary or list from <strong>your own material</strong>, one “Term: definition” per line. Definitions are copied exactly as written and marked “From source” with your citation. Nothing is generated or reworded.
      </p>
      <TextArea label="Text to import" value={text} onChange={setText} rows={8} error={errors.text} />
      <div className="form-grid">
        <TextInput label="Where it comes from" required value={citation} onChange={setCitation} error={errors.citation} hint="Book and chapter, slides, or study guide." />
        <SelectInput label="Linked document" value={docId} onChange={setDocId} emptyLabel="None" options={docs.map((d) => ({ value: d.id, label: d.title }))} />
      </div>
      {found.length > 0 && (
        <fieldset className="fieldset">
          <legend>
            Found {found.length} term{found.length === 1 ? '' : 's'} — untick any you don’t want
          </legend>
          <ul className="import-list">
            {found.map((f) => (
              <li key={f.term}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!skip.has(f.term)}
                    onChange={(e) => {
                      const n = new Set(skip);
                      if (e.target.checked) n.delete(f.term);
                      else n.add(f.term);
                      setSkip(n);
                    }}
                  />
                  <span>
                    <strong>{f.term}</strong>: {f.definition}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </FormModal>
  );
}

function PracticeList({ c, data }: { c: Concept; data: StudyData }) {
  const [adding, setAdding] = useState(false);
  const qs = data.practice.filter((q) => q.conceptId === c.id);
  return (
    <div className="link-editor stack-sm">
      {qs.map((q) => (
        <PracticeCard key={q.id} q={q} concept={c} />
      ))}
      {!qs.length && <p className="small muted">No practice questions yet. Writing your own — with the reason for the answer — is a strong way to check understanding.</p>}
      <div>
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden /> Add a practice question
        </Button>
      </div>
      {adding && <PracticeForm concept={c} onClose={() => setAdding(false)} />}
    </div>
  );
}

/* ───────────────────────── Side panel ───────────────────────── */

function MasteryCard({ c, data }: { c: Concept; data: StudyData }) {
  const toast = useToast();
  const [level, setLevel] = useState<MasteryLevel>(c.mastery);
  const [via, setVia] = useState<'self' | 'demonstrated'>('self');
  const [note, setNote] = useState('');
  const [confirmMastered, setConfirmMastered] = useState(false);
  useEffect(() => setLevel(c.mastery), [c.mastery]);
  const apply = async () => {
    await setMastery(c.id, level, via, note);
    setNote('');
    toast(`Mastery: ${masteryLabel(level)}.`);
  };
  return (
    <Card title="Mastery">
      <p className="small muted">Tracked separately from assignments and study time. Finishing a study session never changes it.</p>
      <SelectInput label="Where you are now" value={level} onChange={(x) => setLevel(x as MasteryLevel)} options={MASTERY.map((m) => ({ value: m.key, label: m.label }))} hint={MASTERY.find((m) => m.key === level)?.hint} />
      <SelectInput
        label="Based on"
        value={via}
        onChange={(x) => setVia(x as typeof via)}
        options={[
          { value: 'self', label: 'My own self-assessment' },
          { value: 'demonstrated', label: 'Understanding I demonstrated (explained it, used it in clinical, passed a check)' },
        ]}
      />
      <TextInput label="Note" value={note} onChange={setNote} hint="Optional, e.g. “Explained it to my study group”." />
      <Button variant="primary" size="sm" disabled={level === c.mastery && !note.trim()} onClick={() => (level === 'mastered' ? setConfirmMastered(true) : apply())}>
        Save mastery
      </Button>
      <PracticeSuggestion concept={c} practice={data.practice} />
      {c.masteryHistory.length > 0 && (
        <details className="mt-2">
          <summary className="small">History ({c.masteryHistory.length})</summary>
          <ol className="history small">
            {[...c.masteryHistory].reverse().map((h, i) => (
              <li key={i}>
                {new Date(h.at).toLocaleDateString()}: {masteryLabel(h.level)} <span className="muted">({h.via === 'self' ? 'self-assessed' : h.via === 'practice' ? 'from practice' : 'demonstrated'})</span>
                {h.note ? ` — ${h.note}` : ''}
              </li>
            ))}
          </ol>
        </details>
      )}
      <ConfirmDialog
        open={confirmMastered}
        title="Mark as mastered?"
        body="Mastered means you can explain it, connect it to related concepts and apply it — well enough to teach it. You can change this any time."
        confirmLabel="Yes, mastered"
        cancelLabel="Not yet"
        tone="primary"
        onCancel={() => setConfirmMastered(false)}
        onConfirm={async () => {
          await apply();
          setConfirmMastered(false);
        }}
      />
    </Card>
  );
}

function StruggleCard({ c, data, byId }: { c: Concept; data: StudyData; byId: Map<ID, Concept> }) {
  const toast = useToast();
  const [note, setNote] = useState(c.confusionNote ?? '');
  const struggling = isStruggling(c, data.practice);
  const r = struggleReview(c, byId, data.practice);
  return (
    <Card title="Finding this hard?">
      {!struggling ? (
        <>
          <p className="small">If this concept is not making sense, say so. You will get a review that steps back to its foundations instead of repeating it.</p>
          <TextInput label="What is confusing? (optional)" value={note} onChange={setNote} />
          <Button size="sm" onClick={async () => (await setConfused(c.id, true, note), toast('Marked as confusing. Start with the foundations below.'))}>
            <CircleHelp size={16} aria-hidden /> I’m struggling with this
          </Button>
        </>
      ) : (
        <div className="stack-sm">
          {c.confused ? <p className="small">You marked this as confusing{c.confusionNote ? `: “${c.confusionNote}”` : '.'}</p> : <p className="small">Recent practice answers on this concept were mostly wrong.</p>}
          {r.gap && (
            <p className="small">
              <strong>{gapInfo(r.gap).label}:</strong> {gapInfo(r.gap).advice}
            </p>
          )}
          {r.foundations.length > 0 ? (
            <>
              <h3 className="h-xs">Review these foundations first</h3>
              <ol className="sequence">
                {r.foundations.map((f) => (
                  <li key={f.id}>
                    <ConceptLink c={f} /> <MasteryBadge level={f.mastery} />
                  </li>
                ))}
              </ol>
            </>
          ) : r.noFoundationsLinked ? (
            <p className="small">No foundations are linked yet. Add the terms and concepts this depends on (in “Relevant terminology” and “Foundational knowledge”), then review those first.</p>
          ) : null}
          <Link className="btn btn-sm" to={`/study/concept/${c.id}?open=${r.sections.join(',')}`}>
            Open the sections to review
          </Link>
          {c.confused ? (
            <Button size="sm" variant="ghost" onClick={async () => (await setConfused(c.id, false), toast('No longer marked confusing.'))}>
              It makes sense now
            </Button>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function MaterialsCard({ c, data }: { c: Concept; data: StudyData }) {
  const toast = useToast();
  const [linking, setLinking] = useState(false);
  const mats = data.materials.filter((m) => m.conceptId === c.id);
  return (
    <Card
      title="Materials"
      action={
        <Button size="sm" onClick={() => setLinking(true)}>
          <Plus size={16} aria-hidden /> Add
        </Button>
      }
    >
      {mats.length ? (
        <ul className="list">
          {mats.map((m) => {
            const d = data.documents.find((x) => x.id === m.documentId);
            return (
              <li key={m.id} className="list-row compact">
                <span className="grow">
                  <Link to="/resources">{d?.title ?? 'Document'}</Link>
                  {(m.location || m.note) && <span className="small muted concept-summary">{[m.location, m.note].filter(Boolean).join(' · ')}</span>}
                </span>
                <button type="button" className="chip-x" aria-label={`Unlink ${d?.title ?? 'document'}`} onClick={async () => (await deleteRecord('conceptMaterials', m.id), toast('Material unlinked. The document itself is kept.'))}>
                  <X size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="small muted">Link slides, textbook chapters, study guides or notes to this concept.</p>
      )}
      {!learningAiEnabled() && <p className="small muted ai-note">AI help (term extraction, explanations, practice questions) is not set up, so nothing here is generated. Everything you see is your own writing or text you copied with a source.</p>}
      {linking && <LinkMaterialForm c={c} data={data} onClose={() => setLinking(false)} />}
    </Card>
  );
}

function LinkMaterialForm({ c, data, onClose }: { c: Concept; data: StudyData; onClose: () => void }) {
  const toast = useToast();
  const [docId, setDocId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<DocumentKind>('lecture_slides');
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const courseDocs = data.documents.filter((d) => d.courseId === c.courseId);
  const otherDocs = data.documents.filter((d) => d.courseId !== c.courseId);
  return (
    <FormModal
      title="Add material"
      onClose={onClose}
      submitLabel="Link material"
      onSubmit={async () => {
        setErr(null);
        let id = docId;
        if (!id && file) id = (await uploadDocument({ file, title: title || file.name, kind, courseId: c.courseId, unitId: c.unitId })).id;
        if (!id) {
          setErr('Choose a document or upload a file.');
          return false;
        }
        try {
          await linkMaterial(c.id, id, location, note);
        } catch (e) {
          if (e instanceof DuplicateError) {
            setErr(e.message);
            return false;
          }
          throw e;
        }
        toast('Material linked.');
      }}
    >
      {err && (
        <p className="field-error" role="alert">
          {err}
        </p>
      )}
      <SelectInput
        label="A document you already have"
        value={docId}
        onChange={setDocId}
        emptyLabel={data.documents.length ? 'Choose…' : 'No documents yet'}
        options={[
          ...(courseDocs.length ? [{ group: 'This course', options: courseDocs.map((d) => ({ value: d.id, label: d.title })) }] : []),
          ...(otherDocs.length ? [{ group: 'Other', options: otherDocs.map((d) => ({ value: d.id, label: d.title })) }] : []),
        ]}
      />
      {!docId && (
        <fieldset className="fieldset">
          <legend>…or upload a new one</legend>
          <div className="field">
            <label htmlFor="mat-file">
              <FileUp size={16} aria-hidden /> File (stored on this device)
            </label>
            <input id="mat-file" type="file" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          {file && (
            <div className="form-grid">
              <TextInput label="Title" value={title} onChange={setTitle} placeholder={file.name} />
              <SelectInput label="Kind" value={kind} onChange={(x) => setKind(x as DocumentKind)} options={DOC_KINDS} />
            </div>
          )}
        </fieldset>
      )}
      <TextInput label="Where in it" value={location} onChange={setLocation} hint="e.g. “Chapter 4, pp. 110–118” or “Slides 12–20”." />
      <TextInput label="Note" value={note} onChange={setNote} />
    </FormModal>
  );
}

function ConceptQuestions({ c, data }: { c: Concept; data: StudyData }) {
  const qs = data.questions.filter((q) => q.conceptId === c.id);
  if (!qs.length) return <p className="small muted">No questions about this concept yet.</p>;
  return (
    <ul className="list">
      {qs.map((q) => (
        <li key={q.id} className="list-row compact">
          <span className="grow">
            <Link to={`/study?tab=questions&q=${q.id}`}>{q.question}</Link>
          </span>
          <Badge tone={q.status === 'answered' ? 'sage' : 'gold'}>{q.status === 'answered' ? 'Answered' : 'Open'}</Badge>
        </li>
      ))}
    </ul>
  );
}

/* ───────────────────────── Section & template forms ───────────────────────── */

const ROLES: { value: SectionRole; label: string }[] = [
  { value: 'foundation', label: 'Foundation (shown first in bottom-up)' },
  { value: 'core', label: 'Core idea' },
  { value: 'mechanism', label: 'Mechanism or process' },
  { value: 'connection', label: 'Connection to other concepts' },
  { value: 'application', label: 'Application' },
  { value: 'assessment', label: 'Self-check' },
  { value: 'personal', label: 'Personal notes' },
];

function AddSectionForm({ c, onClose }: { c: Concept; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [role, setRole] = useState<SectionRole>('core');
  const [err, setErr] = useState<string>();
  return (
    <FormModal
      title="Add a section"
      onClose={onClose}
      submitLabel="Add section"
      onSubmit={async () => {
        try {
          await addSection(c.id, title, role);
          toast('Section added.');
        } catch (e) {
          if (e instanceof ValidationError) {
            setErr(e.fields.title);
            return false;
          }
          throw e;
        }
      }}
    >
      <TextInput label="Title" required value={title} onChange={setTitle} error={err} autoFocus />
      <SelectInput label="What kind of section" value={role} onChange={(x) => setRole(x as SectionRole)} options={ROLES} hint="This decides where it appears in each learning mode." />
    </FormModal>
  );
}

function SaveTemplateForm({ c, onClose }: { c: Concept; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [err, setErr] = useState<string>();
  return (
    <FormModal
      title="Save as a template"
      onClose={onClose}
      submitLabel="Save template"
      onSubmit={async () => {
        try {
          await saveTemplateFrom(c.id, name);
          toast(`Template “${name.trim()}” saved. Choose it when you add a concept.`);
        } catch (e) {
          if (e instanceof ValidationError) {
            setErr(e.fields.name);
            return false;
          }
          throw e;
        }
      }}
    >
      <p className="small">Saves this concept’s visible sections (titles and order, not their text) as a reusable layout.</p>
      <TextInput label="Template name" required value={name} onChange={setName} error={err} autoFocus />
    </FormModal>
  );
}
