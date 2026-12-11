import { AlertTriangle, CheckCircle2, FileText } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { db } from '../../db/database';
import { MAX_UPLOAD_BYTES, uploadDocument } from '../../db/actions';
import { applySyllabusImport, findExisting, previousImports, type ImportResult, type SyllabusSelection } from '../../db/courseActions';
import type { AssignmentKind, ID, UnitLabel } from '../../db/schema';
import { extractText, UnsupportedFileError } from '../../lib/syllabus/extractText';
import { parseSyllabus, type SyllabusDraft } from '../../lib/syllabus/parse';
import { useToast } from '../../state/Toast';
import { ASSIGNMENT_KINDS } from '../dashboard/context';
import { Badge, Button, Modal, Notice, SelectInput } from '../ui';
import { useCourseUI } from './context';
import { courseName, fmtDate } from './labels';

type Stage = { s: 'choose' } | { s: 'reading'; name: string } | { s: 'review'; draft: SyllabusDraft; documentId: ID; fileName: string; before: string | null } | { s: 'done'; result: ImportResult };

interface Row {
  include: boolean;
  confirmed: boolean;
  needs: string | null;
  duplicate: boolean;
}
interface ItemRow extends Row {
  title: string;
  kind: AssignmentKind | 'exam';
  examType?: SyllabusDraft['items'][0]['value']['examType'];
  date: string;
  time: string;
  source: string;
}
interface UnitRow extends Row {
  number: number | null;
  label: UnitLabel;
  title: string;
  startDate: string;
  endDate: string;
  source: string;
}

const KIND_OPTIONS = [...ASSIGNMENT_KINDS, { value: 'exam', label: 'Exam' }];

/**
 * Upload → read → review → import. Nothing is written until you press Import,
 * and only what you leave ticked. Unclear items need your confirmation first.
 */
export function SyllabusImport({ courseId, onClose }: { courseId: ID; onClose: () => void }) {
  const { data } = useCourseUI();
  const toast = useToast();
  const course = data.courses.find((c) => c.id === courseId)!;
  const term = data.terms.find((t) => t.id === course.termId);
  const saved = data.documents.filter((d) => d.courseId === courseId && d.kind === 'syllabus' && d.fileName && d.archived === 0);
  const [stage, setStage] = useState<Stage>({ s: 'choose' });
  const [error, setError] = useState<string | null>(null);
  const fileId = useId();

  const read = async (blob: Blob, fileName: string, documentId: ID) => {
    setStage({ s: 'reading', name: fileName });
    setError(null);
    try {
      const { text, warning } = await extractText(blob instanceof File && blob.name === fileName ? blob : new File([blob], fileName, { type: blob.type }));
      const draft = parseSyllabus(text, { rangeStart: course.startDate ?? term?.startDate, rangeEnd: course.endDate ?? term?.endDate });
      const prev = await previousImports(courseId, draft.fingerprint);
      setStage({ s: 'review', draft, documentId, fileName, before: prev.length ? prev[prev.length - 1].createdAt : null });
      if (warning) setError(warning);
    } catch (e) {
      setStage({ s: 'choose' });
      setError(e instanceof UnsupportedFileError ? e.message : `The file could not be read (${e instanceof Error ? e.message : 'unknown error'}). The original is kept in this course’s resources.`);
    }
  };

  if (stage.s === 'review') return <Review course={course} stage={stage} onClose={onClose} onDone={(result) => setStage({ s: 'done', result })} warning={error} />;

  if (stage.s === 'done') {
    const r = stage.result;
    const made = [
      [r.created.assignments, 'assignment', 'assignments'],
      [r.created.exams, 'exam', 'exams'],
      [r.created.units, 'unit', 'units'],
      [r.created.categories, 'grading category', 'grading categories'],
      [r.created.textbooks, 'textbook', 'textbooks'],
    ].filter(([n]) => (n as number) > 0);
    return (
      <Modal open onClose={onClose} title="Syllabus imported" actions={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <Notice tone="sage" icon={<CheckCircle2 size={18} aria-hidden />}>
          {made.length ? `Added ${made.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ')}.` : 'Nothing new was added — everything was already in this course.'} The original syllabus is kept in this course’s resources.
        </Notice>
        {r.skipped.length > 0 && (
          <>
            <h3 className="h-sm">Skipped so nothing is duplicated</h3>
            <ul className="feature-list small">
              {r.skipped.map((s, i) => (
                <li key={i}>
                  {s.title} — {s.reason}
                </li>
              ))}
            </ul>
          </>
        )}
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={`Import a syllabus for ${course.code || course.title}`} actions={<Button onClick={onClose}>Cancel</Button>}>
      <div className="stack-sm">
        <p>
          Upload a PDF, Word (.docx) or text syllabus. It is read on this device, and you will see everything it found <strong>before</strong> anything is added.
        </p>
        {error && (
          <div role="alert">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}
        {stage.s === 'reading' ? (
          <p aria-live="polite" aria-busy="true">
            Reading {stage.name}…
          </p>
        ) : (
          <>
            <div className="field">
              <label htmlFor={fileId}>Syllabus file</label>
              <input
                id={fileId}
                type="file"
                className="input"
                accept=".pdf,.docx,.txt,.md,.rtf,application/pdf,text/plain"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > MAX_UPLOAD_BYTES) return setError('That file is larger than 25 MB.');
                  // Keep the original first, so it is preserved even if reading fails.
                  // The same file uploaded again reuses the saved original instead of storing a copy.
                  const same = data.documents.find((d) => d.archived === 0 && d.courseId === courseId && d.kind === 'syllabus' && d.fileName === f.name && d.sizeBytes === f.size);
                  const docId = same ? same.id : (await uploadDocument({ file: f, title: `Syllabus — ${course.code || course.title}`, kind: 'syllabus', courseId })).id;
                  toast(same ? 'This file is already saved to the course — using the saved original.' : 'Syllabus saved to this course’s resources.');
                  await read(f, f.name, docId);
                }}
              />
              <span className="hint">The original file is saved to this course either way.</span>
            </div>
            {saved.length > 0 && (
              <div className="stack-sm">
                <p className="small muted">Or read one you already saved:</p>
                {saved.map((d) => (
                  <Button
                    key={d.id}
                    variant="secondary"
                    onClick={async () => {
                      const b = await db.documentBlobs.get(d.id);
                      if (!b) return setError('That file is not on this device.');
                      await read(b.data, d.fileName!, d.id);
                    }}
                  >
                    <FileText size={16} aria-hidden /> {d.fileName}
                  </Button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Review({
  course,
  stage,
  warning,
  onClose,
  onDone,
}: {
  course: import('../../db/schema').Course;
  stage: Extract<Stage, { s: 'review' }>;
  warning: string | null;
  onClose: () => void;
  onDone: (r: ImportResult) => void;
}) {
  const { draft } = stage;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const mk = (ambiguous?: string): Row => ({ include: true, confirmed: false, needs: ambiguous ?? null, duplicate: false });

  const [info, setInfo] = useState(() => ({
    code: { ...mk(), include: !!draft.course.code && draft.course.code.value !== course.code, value: draft.course.code?.value ?? '' },
    title: { ...mk(), include: !!draft.course.title && (!course.title || course.title === course.code), value: draft.course.title?.value ?? '' },
    credits: { ...mk(), include: draft.course.credits != null && course.credits == null, value: String(draft.course.credits?.value ?? '') },
    description: { ...mk(), include: !!draft.course.description && !course.description, value: draft.course.description?.value ?? '' },
  }));
  const [instructor, setInstructor] = useState(() => ({ ...mk(draft.instructor.email?.ambiguous), include: !!draft.instructor.name }));
  const [objectives, setObjectives] = useState(() => draft.objectives.map((o) => ({ ...mk(), value: o.value })));
  const [cats, setCats] = useState(() => draft.categories.map((c) => ({ ...mk(c.ambiguous), ...c.value, weightText: c.value.weight == null ? '' : String(c.value.weight) })));
  const [catsConfirmed, setCatsConfirmed] = useState(false);
  const [scaleOn, setScaleOn] = useState(draft.scale.length > 0);
  const [books, setBooks] = useState(() => draft.textbooks.map((b) => ({ ...mk(), ...b.value })));
  const [policies, setPolicies] = useState({ attendance: !!draft.attendance, late: !!draft.latePolicy });
  const [units, setUnits] = useState<UnitRow[]>(() =>
    draft.units.map((u) => ({ ...mk(u.ambiguous), number: u.value.number, label: u.value.label, title: u.value.title, startDate: u.value.startDate ?? '', endDate: u.value.endDate ?? '', source: u.source })),
  );
  const [items, setItems] = useState<ItemRow[]>(() =>
    draft.items.map((i) => ({ ...mk(i.ambiguous), title: i.value.title, kind: i.value.kind, examType: i.value.examType, date: i.value.date ?? '', time: i.value.time ?? '', source: i.source })),
  );

  // Mark what is already in the course (once).
  useEffect(() => {
    findExisting(
      course.id,
      draft.items.map((i) => i.value),
      draft.units.map((u) => u.value),
    ).then((ex) => {
      setItems((rows) => rows.map((r, i) => (ex.items[i] ? { ...r, duplicate: true, include: false } : r)));
      setUnits((rows) => rows.map((r, i) => (ex.units[i] ? { ...r, duplicate: true, include: false } : r)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const weightTotal = Math.round(cats.filter((c) => c.include).reduce((n, c) => n + (Number(c.weightText) || 0), 0) * 10) / 10;
  const weightsOff = cats.some((c) => c.include && c.weightText) && Math.abs(weightTotal - 100) > 0.5;
  const unconfirmed = [
    ...items.filter((r) => r.include && (r.needs || !r.date) && !r.confirmed),
    ...units.filter((r) => r.include && r.needs && !r.confirmed),
    ...(instructor.include && instructor.needs && !instructor.confirmed ? [instructor] : []),
    ...(weightsOff && !catsConfirmed ? [{}] : []),
  ].length;
  const missingDates = items.filter((r) => r.include && !r.date).length;
  const nothing =
    !Object.values(info).some((x) => x.include) &&
    !instructor.include &&
    !objectives.some((o) => o.include) &&
    !cats.some((c) => c.include) &&
    !scaleOn &&
    !books.some((b) => b.include) &&
    !policies.attendance &&
    !policies.late &&
    !units.some((u) => u.include) &&
    !items.some((i) => i.include);

  const found =
    draft.items.length + draft.units.length + draft.categories.length + draft.objectives.length + draft.textbooks.length + (draft.course.code ? 1 : 0) + (draft.instructor.name ? 1 : 0);

  const submit = async () => {
    setBusy(true);
    try {
      const selection: SyllabusSelection = {
        course: {
          code: info.code.include ? info.code.value.trim() : undefined,
          title: info.title.include ? info.title.value.trim() : undefined,
          credits: info.credits.include && info.credits.value ? Number(info.credits.value) : undefined,
          description: info.description.include ? info.description.value : undefined,
          objectives: objectives.filter((o) => o.include).map((o) => o.value),
        },
        instructor: instructor.include && draft.instructor.name ? { name: draft.instructor.name.value, email: draft.instructor.email?.value, phone: draft.instructor.phone?.value, officeHours: draft.instructor.officeHours?.value } : null,
        categories: cats.filter((c) => c.include).map((c) => ({ name: c.name, weight: c.weightText ? Number(c.weightText) : null, points: c.points, dropLowest: c.dropLowest })),
        method: cats.some((c) => c.include && c.weightText) ? 'weighted' : cats.some((c) => c.include && c.points) ? 'points' : undefined,
        scale: scaleOn ? draft.scale.map((s) => s.value) : [],
        textbooks: books.filter((b) => b.include).map(({ title, author, isbn, required }) => ({ title, author, isbn, required })),
        attendance: policies.attendance ? draft.attendance?.value : undefined,
        latePolicy: policies.late ? draft.latePolicy?.value : undefined,
        unitLabel: units.find((u) => u.include)?.label,
        units: units.filter((u) => u.include).map((u) => ({ number: u.number, label: u.label, title: u.title, startDate: u.startDate || null, endDate: u.endDate || null })),
        items: items.filter((i) => i.include && i.date).map((i) => ({ title: i.title.trim(), kind: i.kind, examType: i.examType, date: i.date, time: i.time || null })),
      };
      const result = await applySyllabusImport({ courseId: course.id, documentId: stage.documentId, fileName: stage.fileName, fingerprint: draft.fingerprint, selection });
      toast('Syllabus imported.');
      onDone(result);
    } finally {
      setBusy(false);
    }
  };

  const setItem = (i: number, p: Partial<ItemRow>) => setItems((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setUnit = (i: number, p: Partial<UnitRow>) => setUnits((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Review before importing"
      actions={
        <>
          <span className="small muted import-status" aria-live="polite">
            {unconfirmed > 0 ? `${unconfirmed} item${unconfirmed === 1 ? ' needs' : 's need'} your confirmation` : missingDates ? `${missingDates} item${missingDates === 1 ? '' : 's'} need a date` : ''}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || unconfirmed > 0 || missingDates > 0 || nothing} onClick={submit}>
            Import selected
          </Button>
        </>
      }
    >
      <div className="stack-sm syllabus-review">
        <p className="small muted">
          From <strong>{stage.fileName}</strong>. Untick anything that is wrong, edit what needs fixing, and confirm items marked{' '}
          <Badge tone="gold">Check</Badge>. Information the syllabus does not state is left empty — it is never guessed.
        </p>
        {warning && <Notice tone="gold">{warning}</Notice>}
        {stage.before && (
          <Notice tone="sage">
            You imported this same syllabus on {fmtDate(stage.before.slice(0, 10))}. Anything already in {courseName(course)} is marked and will be skipped.
          </Notice>
        )}
        {found === 0 && <Notice tone="gold">No course details could be recognised in this file. The syllabus is still saved to this course for reference.</Notice>}

        {(draft.course.code || draft.course.title || draft.course.credits || draft.course.description) && (
          <ReviewSection title="Course information">
            {(['code', 'title', 'credits', 'description'] as const).map((k) =>
              draft.course[k] ? (
                <div key={k} className="review-row">
                  <label className="check">
                    <input type="checkbox" checked={info[k].include} onChange={(e) => setInfo((p) => ({ ...p, [k]: { ...p[k], include: e.target.checked } }))} />
                    <span>
                      <strong>{{ code: 'Course code', title: 'Course name', credits: 'Credit hours', description: 'Description' }[k]}:</strong> {info[k].value}
                    </span>
                  </label>
                </div>
              ) : null,
            )}
          </ReviewSection>
        )}

        {draft.instructor.name && (
          <ReviewSection title="Instructor">
            <div className="review-row">
              <label className="check">
                <input type="checkbox" checked={instructor.include} onChange={(e) => setInstructor((p) => ({ ...p, include: e.target.checked }))} />
                <span>
                  {draft.instructor.name.value}
                  {draft.instructor.email ? ` · ${draft.instructor.email.value}` : ''}
                  {draft.instructor.officeHours ? ` · Office hours: ${draft.instructor.officeHours.value}` : ''}
                </span>
              </label>
              <p className="small muted">If they are already in your directory, that entry is reused.</p>
              <Confirm row={instructor} onConfirm={(c) => setInstructor((p) => ({ ...p, confirmed: c }))} />
            </div>
          </ReviewSection>
        )}

        {objectives.length > 0 && (
          <ReviewSection title={`Learning objectives (${objectives.length})`}>
            {objectives.map((o, i) => (
              <label key={i} className="check review-row">
                <input type="checkbox" checked={o.include} onChange={(e) => setObjectives((r) => r.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} />
                <span>{o.value}</span>
              </label>
            ))}
          </ReviewSection>
        )}

        {(cats.length > 0 || draft.scale.length > 0) && (
          <ReviewSection title="Grading">
            {cats.map((c, i) => (
              <div key={i} className="review-row review-grid">
                <label className="check">
                  <input type="checkbox" checked={c.include} onChange={(e) => setCats((r) => r.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} />
                  <span>{c.name}</span>
                </label>
                <label className="inline-field">
                  <span className="small">{c.points != null ? 'Points' : 'Weight %'}</span>
                  <input
                    className="input"
                    inputMode="decimal"
                    aria-label={`${c.name} ${c.points != null ? 'points' : 'weight'}`}
                    value={c.points != null ? String(c.points) : c.weightText}
                    onChange={(e) => setCats((r) => r.map((x, j) => (j === i ? (x.points != null ? { ...x, points: Number(e.target.value) || 0 } : { ...x, weightText: e.target.value }) : x)))}
                  />
                </label>
                {c.dropLowest ? <span className="small muted">Drops lowest {c.dropLowest}</span> : null}
              </div>
            ))}
            {weightsOff && (
              <div className="review-row">
                <Notice tone="gold" icon={<AlertTriangle size={18} aria-hidden />}>
                  The ticked weights add up to {weightTotal}%, not 100%. Check the syllabus — a category may be missing or misread.
                </Notice>
                <label className="check">
                  <input type="checkbox" checked={catsConfirmed} onChange={(e) => setCatsConfirmed(e.target.checked)} /> I checked these weights
                </label>
              </div>
            )}
            {draft.scale.length > 0 && (
              <label className="check review-row">
                <input type="checkbox" checked={scaleOn} onChange={(e) => setScaleOn(e.target.checked)} />
                <span>
                  Grading scale: {draft.scale.map((s) => `${s.value.letter} ${s.value.min}%`).join(' · ')}
                  {course && ' (replaces this course’s scale)'}
                </span>
              </label>
            )}
          </ReviewSection>
        )}

        {(books.length > 0 || draft.attendance || draft.latePolicy) && (
          <ReviewSection title="Textbooks & policies">
            {books.map((b, i) => (
              <label key={i} className="check review-row">
                <input type="checkbox" checked={b.include} onChange={(e) => setBooks((r) => r.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} />
                <span>
                  {b.title}
                  {b.author ? ` — ${b.author}` : ''}
                  {b.isbn ? ` · ISBN ${b.isbn}` : ''} <Badge tone="neutral">{b.required ? 'Required' : 'Recommended'}</Badge>
                </span>
              </label>
            ))}
            {draft.attendance && (
              <label className="check review-row">
                <input type="checkbox" checked={policies.attendance} onChange={(e) => setPolicies((p) => ({ ...p, attendance: e.target.checked }))} />
                <span>
                  <strong>Attendance:</strong> {draft.attendance.value}
                </span>
              </label>
            )}
            {draft.latePolicy && (
              <label className="check review-row">
                <input type="checkbox" checked={policies.late} onChange={(e) => setPolicies((p) => ({ ...p, late: e.target.checked }))} />
                <span>
                  <strong>Late work:</strong> {draft.latePolicy.value}
                </span>
              </label>
            )}
          </ReviewSection>
        )}

        {units.length > 0 && (
          <ReviewSection title={`Weekly topics (${units.length})`}>
            {units.map((u, i) => (
              <div key={i} className={`review-row ${u.duplicate ? 'is-dup' : ''}`}>
                <div className="review-grid">
                  <label className="check">
                    <input type="checkbox" checked={u.include} disabled={u.duplicate} onChange={(e) => setUnit(i, { include: e.target.checked })} />
                    <span>
                      {u.number != null ? `${u.label[0].toUpperCase()}${u.label.slice(1)} ${u.number}: ` : ''}
                      {u.title}
                    </span>
                  </label>
                  <label className="inline-field">
                    <span className="small">From</span>
                    <input type="date" className="input" value={u.startDate} aria-label={`Start of ${u.title}`} onChange={(e) => setUnit(i, { startDate: e.target.value })} />
                  </label>
                  <label className="inline-field">
                    <span className="small">To</span>
                    <input type="date" className="input" value={u.endDate} aria-label={`End of ${u.title}`} onChange={(e) => setUnit(i, { endDate: e.target.value })} />
                  </label>
                </div>
                {u.duplicate ? <p className="small muted">Already in this course — skipped.</p> : <Confirm row={u} onConfirm={(c) => setUnit(i, { confirmed: c })} />}
              </div>
            ))}
          </ReviewSection>
        )}

        {items.length > 0 && (
          <ReviewSection title={`Assignments & exams (${items.length})`}>
            {items.map((it, i) => (
              <div key={i} className={`review-row ${it.duplicate ? 'is-dup' : ''}`}>
                <div className="review-grid">
                  <label className="check">
                    <input type="checkbox" checked={it.include} disabled={it.duplicate} onChange={(e) => setItem(i, { include: e.target.checked })} aria-label={`Import ${it.title}`} />
                    <input className="input" value={it.title} aria-label="Title" onChange={(e) => setItem(i, { title: e.target.value })} />
                  </label>
                  <SelectInput label="Type" value={it.kind} onChange={(x) => setItem(i, { kind: x as ItemRow['kind'] })} options={KIND_OPTIONS} />
                  <label className="inline-field">
                    <span className="small">Due</span>
                    <input type="date" className="input" value={it.date} aria-label={`Date for ${it.title}`} onChange={(e) => setItem(i, { date: e.target.value })} />
                  </label>
                  <label className="inline-field">
                    <span className="small">Time</span>
                    <input type="time" className="input" value={it.time} aria-label={`Time for ${it.title}`} onChange={(e) => setItem(i, { time: e.target.value })} />
                  </label>
                </div>
                <p className="small muted">Found in: “{it.source}”</p>
                {!it.time && !it.duplicate && it.include && <p className="small muted">No time is stated — it will be saved as end of day (11:59 PM) unless you add one.</p>}
                {it.duplicate ? <p className="small muted">Already in this course — skipped.</p> : <Confirm row={{ ...it, needs: it.needs ?? (it.date ? null : 'No date was found.') }} onConfirm={(c) => setItem(i, { confirmed: c })} />}
              </div>
            ))}
          </ReviewSection>
        )}
      </div>
    </Modal>
  );
}

function ReviewSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="review-section" aria-label={title}>
      <h3 className="h-sm">{title}</h3>
      {children}
    </section>
  );
}

function Confirm({ row, onConfirm }: { row: Row; onConfirm: (v: boolean) => void }) {
  if (!row.needs || !row.include) return null;
  return (
    <div className="needs-check">
      <Badge tone="gold">Check</Badge> <span className="small">{row.needs}</span>
      <label className="check">
        <input type="checkbox" checked={row.confirmed} onChange={(e) => onConfirm(e.target.checked)} /> I checked this
      </label>
    </div>
  );
}
