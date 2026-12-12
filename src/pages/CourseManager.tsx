import { Archive, ArchiveRestore, Award, CalendarRange, Focus, Pencil, Plus, Search, Trash2, Wand2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { CourseTitleLink, Empty, ExtLink, gradeText, Meter, StatusBadge, timingText } from '../components/courses/bits';
import { AcademicUIProvider, useCourseUI } from '../components/courses/context';
import { useArchive, useConfirmDelete } from '../components/courses/forms';
import { CONTACT_PREFS, COURSE_STATUS, CourseIcon, courseName, DEGREE_TYPES, DELIVERY, ENROLLMENT, fmtDate, labelOf, LMS, SCHOOL_KINDS, TERM_TYPES } from '../components/courses/labels';
import { Badge, Button, Collapsible, Notice, PageHeader, SelectInput, Switch } from '../components/ui';
import { restoreRecord } from '../db/repository';
import type { Course, Term } from '../db/schema';
import { activeOnly } from '../hooks/useAcademicData';
import { academicHistory, courseSummary, currentUnit, registeredCredits, termKeyDates, termOverlaps, timing, unitName } from '../lib/courses';
import { addDays, isDone, isOverdue, startOfWeek } from '../lib/academics';
import { usePreferences } from '../state/PreferencesContext';
import { useToast } from '../state/Toast';

const SECTIONS = [
  { id: '', label: 'Courses' },
  { id: 'terms', label: 'Terms' },
  { id: 'schools', label: 'Schools & programs' },
  { id: 'instructors', label: 'Instructors' },
  { id: 'history', label: 'Academic history' },
];

export default function CourseManager() {
  const { section = '' } = useParams();
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];
  return (
    <AcademicUIProvider>
      <PageHeader
        eyebrow={current.id ? 'Course Manager' : 'Your courses'}
        title={current.id ? current.label : 'Course Manager'}
        lede="Schools, terms, courses and instructors — all in one place, with your history kept."
        action={
          <Link to="/courses/new" className="btn btn-primary">
            <Wand2 size={18} aria-hidden /> Set up a course
          </Link>
        }
      />
      <nav className="subnav" aria-label="Course Manager sections">
        {SECTIONS.map((s) => (
          <NavLink key={s.id} to={s.id ? `/courses/manage/${s.id}` : '/courses'} end className="subnav-link">
            {s.label}
          </NavLink>
        ))}
      </nav>
      {current.id === '' && <CoursesSection />}
      {current.id === 'terms' && <TermsSection />}
      {current.id === 'schools' && <SchoolsSection />}
      {current.id === 'instructors' && <InstructorsSection />}
      {current.id === 'history' && <HistorySection />}
    </AcademicUIProvider>
  );
}

/* ───────────────────────── Courses ───────────────────────── */

export function CourseFocusBanner() {
  const { prefs, update } = usePreferences();
  const { data } = useCourseUI();
  const c = data.courses.find((x) => x.id === prefs.courseFocusId);
  if (!c) return null;
  return (
    <section className="resume-banner" aria-label="One-course focus">
      <Focus size={20} aria-hidden />
      <p className="grow">
        <strong>Focusing on {courseName(c)}.</strong> Other courses are hidden here and on your dashboard until you switch this off.
      </p>
      <Button size="sm" variant="secondary" onClick={() => update({ courseFocusId: null })}>
        Show all courses
      </Button>
    </section>
  );
}

const DONE: Course['status'][] = ['completed', 'withdrawn', 'transferred', 'incomplete'];

function CoursesSection() {
  const { data, now } = useCourseUI();
  const { prefs, update } = usePreferences();
  const toast = useToast();
  const [schoolId, setSchoolId] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const schools = activeOnly(data.schools);
  const allActive = activeOnly(data.courses);
  let courses = allActive.filter((c) => !schoolId || c.schoolId === schoolId);
  if (prefs.courseFocusId) courses = courses.filter((c) => c.id === prefs.courseFocusId);
  const hidden = prefs.hideCompleted ? courses.filter((c) => DONE.includes(c.status)).length : 0;
  if (prefs.hideCompleted) courses = courses.filter((c) => !DONE.includes(c.status));
  const archived = data.courses.filter((c) => c.archived === 1);

  const groups = new Map<string, { term: Term | null; courses: Course[] }>();
  for (const c of courses) {
    const t = data.terms.find((x) => x.id === c.termId) ?? null;
    const key = t?.id ?? `none`;
    const g = groups.get(key) ?? { term: t, courses: [] };
    g.courses.push(c);
    groups.set(key, g);
  }
  const ordered = [...groups.values()].sort((a, b) => {
    const rank = (t: Term | null) => (!t ? 1 : t.status === 'current' ? 0 : t.status === 'planned' ? 2 : 3);
    return rank(a.term) - rank(b.term) || (b.term?.startDate ?? '').localeCompare(a.term?.startDate ?? '');
  });

  if (!schools.length)
    return (
      <Empty action={<Link className="btn btn-primary" to="/courses/new">Start guided setup</Link>}>
        No schools yet. Guided setup walks you through your school, term and first course — only a few fields are needed.
      </Empty>
    );

  return (
    <div className="stack">
      <CourseFocusBanner />
      <section className="filter-bar" aria-label="Course filters">
        {schools.length > 1 && <SelectInput label="School" value={schoolId} onChange={setSchoolId} options={schools.map((s) => ({ value: s.id, label: s.name }))} emptyLabel="All schools" />}
        <Switch label="Hide finished courses" description="They stay in Academic history." checked={prefs.hideCompleted} onChange={(v) => update({ hideCompleted: v })} />
      </section>
      {courses.length === 0 && (
        <Empty action={<Link className="btn btn-primary" to="/courses/new">Set up a course</Link>}>
          {hidden ? `${hidden} finished course${hidden === 1 ? ' is' : 's are'} hidden.` : 'No courses yet.'}
        </Empty>
      )}
      {ordered.map(({ term, courses: list }) => {
        const tm = term ? timing(term, now) : null;
        const credits = term ? registeredCredits(term.id, data.courses.filter((c) => c.archived === 0)) : null;
        return (
          <section key={term?.id ?? 'none'} className="term-group" aria-label={term?.name ?? 'Courses without a term'}>
            <div className="term-head">
              <h2>{term?.name ?? 'Self-paced & no term'}</h2>
              {term && (
                <p className="small muted">
                  {data.schools.find((s) => s.id === term.schoolId)?.name} · {timingText(tm)}
                  {credits && credits.courses ? ` · ${credits.credits} credits registered${credits.missing ? ` (${credits.missing} without credits)` : ''}` : ''}
                </p>
              )}
            </div>
            <div className="course-grid">
              {list
                .sort((a, b) => a.code.localeCompare(b.code))
                .map((c) => (
                  <CourseCard key={c.id} course={c} />
                ))}
            </div>
          </section>
        );
      })}
      {hidden > 0 && courses.length > 0 && <p className="small muted">{hidden} finished course{hidden === 1 ? ' is' : 's are'} hidden. You can see them in Academic history.</p>}
      {archived.length > 0 && (
        <div>
          <Button size="sm" variant="ghost" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'Hide' : 'Show'} archived courses ({archived.length})
          </Button>
          {showArchived && (
            <ul className="list" aria-label="Archived courses">
              {archived.map((c) => (
                <li key={c.id} className="list-row">
                  <span className="grow muted">{courseName(c)}</span>
                  <Badge tone="neutral">Archived</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      const n = await restoreRecord('courses', c.id);
                      toast(`Restored ${courseName(c)} and ${n - 1} linked records.`);
                    }}
                  >
                    <ArchiveRestore size={16} aria-hidden /> Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function CourseCard({ course }: { course: Course }) {
  const { data, now } = useCourseUI();
  const term = data.terms.find((t) => t.id === course.termId);
  const policy = data.policies.find((p) => p.courseId === course.id);
  const sum = courseSummary({ course, term, policy, units: activeOnly(data.units), assignments: activeOnly(data.assignments), exams: activeOnly(data.exams), items: activeOnly(data.items), grades: data.grades, categories: data.categories, now });
  const cu = currentUnit(course, activeOnly(data.units).filter((u) => u.courseId === course.id), now);
  const instructor = data.instructors.find((i) => i.id === course.instructorId);
  return (
    <article className="card course-card-lg" aria-label={courseName(course)}>
      <div className="course-card-head">
        <CourseIcon course={course} />
        <div className="grow">
          <h3 className="h-sm">
            <Link to={`/courses/${course.id}`}>{courseName(course)}</Link>
          </h3>
          <p className="small muted">
            {[labelOf(DELIVERY, course.deliveryMode), course.credits != null ? `${course.credits} credits` : null, instructor?.name].filter(Boolean).join(' · ')}
          </p>
        </div>
        <StatusBadge status={course.status} />
      </div>
      <p className="small">
        <strong>Now:</strong> {cu.unit ? unitName(course, cu.unit) : sum.units.total ? (cu.next ? `Between units — next: ${unitName(course, cu.next)}` : 'No current unit') : 'No units yet'}
      </p>
      <div className="meters">
        <Meter label="Time" value={sum.time?.percent ?? null} display={timingText(sum.time)} tone="sage" />
        <Meter label="Coursework done" value={sum.requirements.percent} display={sum.requirements.total ? `${sum.requirements.done} of ${sum.requirements.total}` : 'Nothing recorded'} />
        <div className="meter">
          <div className="meter-head">
            <span className="meter-label">Grade</span>
            <span className="meter-value">{gradeText(sum.standing, policy?.display)}</span>
          </div>
          {sum.target.text && <span className="small muted">Target {sum.target.text}{sum.target.gap != null ? ` · ${sum.target.gap >= 0 ? 'on track' : `${Math.abs(sum.target.gap)} points below`}` : ''}</span>}
        </div>
      </div>
      <Link className="btn btn-secondary btn-sm" to={`/courses/${course.id}`} aria-label={`Open course ${courseName(course)}`}>
        Open course
      </Link>
    </article>
  );
}

/* ───────────────────────── Terms ───────────────────────── */

/** Open work in this term, with a link to the Assignment Tracker filtered to it. */
function TermAssignments({ termId, name }: { termId: string; name: string }) {
  const { data, now } = useCourseUI();
  const { prefs, update } = usePreferences();
  const courseIds = new Set(data.courses.filter((c) => c.archived === 0 && c.termId === termId).map((c) => c.id));
  const open = data.assignments.filter((a) => a.archived === 0 && a.courseId && courseIds.has(a.courseId) && !isDone(a));
  if (!courseIds.size) return null;
  const weekEnd = addDays(startOfWeek(now, prefs.weekStartsOn), 7);
  const week = open.filter((a) => a.dueAt && new Date(a.dueAt) >= now && new Date(a.dueAt) < weekEnd).length;
  const late = open.filter((a) => isOverdue(a, now)).length;
  return (
    <p className="small" style={{ marginTop: 4 }}>
      <strong>Assignments:</strong> {open.length ? `${open.length} open · ${week} due this week${late ? ` · ${late} overdue` : ''}` : 'nothing open'}{' '}
      <Link
        to="/assignments"
        aria-label={`See assignments for ${name}`}
        onClick={() => update({ assignmentsUI: { ...prefs.assignmentsUI, view: 'all', filters: { ...prefs.assignmentsUI.filters, termId, courseId: null } } })}
      >
        See assignments
      </Link>
    </p>
  );
}

function TermsSection() {
  const { data, now, open } = useCourseUI();
  const del = useConfirmDelete();
  const archive = useArchive();
  const toast = useToast();
  const schools = activeOnly(data.schools);
  const terms = activeOnly(data.terms).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const overlaps = termOverlaps(terms);
  const archived = data.terms.filter((t) => t.archived === 1);
  if (!schools.length) return <Empty action={<Button variant="primary" onClick={() => open({ kind: 'school' })}>Add a school</Button>}>Add a school first — terms belong to a school.</Empty>;
  return (
    <div className="stack">
      <div>
        <Button variant="primary" onClick={() => open({ kind: 'term' })}>
          <Plus size={18} aria-hidden /> Add a term
        </Button>
      </div>
      {terms.length === 0 && <Empty>No terms yet. Add the one you are in now — semesters, 8-week sessions, rolling and self-paced terms all work.</Empty>}
      {terms.map((t) => {
        const tm = timing(t, now);
        const credits = registeredCredits(t.id, data.courses.filter((c) => c.archived === 0));
        const ov = overlaps.get(t.id) ?? [];
        const dates = termKeyDates(t).filter((d) => d.kind !== 'start' && d.kind !== 'end');
        return (
          <article key={t.id} className="card" aria-label={t.name}>
            <div className="card-title-row">
              <div>
                <h2 style={{ fontSize: '1.4rem' }}>{t.name}</h2>
                <p className="small muted">
                  {data.schools.find((s) => s.id === t.schoolId)?.name} · {labelOf(TERM_TYPES, t.termType)}
                  {t.academicYear ? ` · ${t.academicYear}` : ''}
                </p>
              </div>
              <Badge tone={t.status === 'current' ? 'sage' : t.status === 'planned' ? 'gold' : 'neutral'}>{t.status === 'current' ? 'Current' : t.status === 'planned' ? 'Planned' : 'Completed'}</Badge>
            </div>
            <p>
              {fmtDate(t.startDate)} – {t.endDate ? fmtDate(t.endDate) : 'no fixed end'}
            </p>
            <Meter
              label="Term time"
              value={tm?.percent ?? null}
              tone="sage"
              display={tm?.phase === 'open_ended' ? `${tm.elapsedDays} days in` : tm?.totalDays ? `${tm.elapsedDays} of ${tm.totalDays} days passed` : '—'}
              caption={
                tm?.phase === 'in_progress'
                  ? `${tm.remainingDays} days left${tm.breakDaysRemaining ? `, including ${tm.breakDaysRemaining} break day${tm.breakDaysRemaining === 1 ? '' : 's'}` : ''}.`
                  : timingText(tm)
              }
            />
            <p className="small" style={{ marginTop: 8 }}>
              <strong>Registered:</strong> {credits.courses ? `${credits.credits} credits in ${credits.courses} course${credits.courses === 1 ? '' : 's'}` : 'No courses yet'}
              {credits.missing ? ` · ${credits.missing} course${credits.missing === 1 ? ' has' : 's have'} no credit value` : ''}
            </p>
            <TermAssignments termId={t.id} name={t.name} />
            {ov.length > 0 && <p className="small muted">Overlaps with {ov.map((o) => o.name).join(', ')} — that is fine; both show on your schedule.</p>}
            {dates.length > 0 && (
              <ul className="key-dates small" aria-label={`Key dates for ${t.name}`}>
                {dates.map((d) => (
                  <li key={d.label + d.date}>
                    <span>{d.label}</span> <strong>{fmtDate(d.date)}</strong>
                  </li>
                ))}
              </ul>
            )}
            <div className="form-actions">
              <Button size="sm" variant="ghost" onClick={() => open({ kind: 'term', id: t.id })} aria-label={`Edit ${t.name}`}>
                <Pencil size={16} aria-hidden /> Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => archive('terms', t.id, t.name)} aria-label={`Archive ${t.name}`}>
                <Archive size={16} aria-hidden /> Archive
              </Button>
              <Button size="sm" variant="ghost" onClick={() => del.ask('terms', t.id, t.name)} aria-label={`Delete ${t.name}`}>
                <Trash2 size={16} aria-hidden /> Delete
              </Button>
            </div>
          </article>
        );
      })}
      {archived.length > 0 && (
        <Collapsible id="cm-archived-terms" title={`Archived terms (${archived.length})`} defaultOpen={false}>
          <ul className="list">
            {archived.map((t) => (
              <li key={t.id} className="list-row">
                <span className="grow muted">{t.name}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await restoreRecord('terms', t.id);
                    toast(`Restored ${t.name}.`);
                  }}
                >
                  <ArchiveRestore size={16} aria-hidden /> Restore
                </Button>
              </li>
            ))}
          </ul>
        </Collapsible>
      )}
      {del.element}
    </div>
  );
}

/* ───────────────────────── Schools & programs ───────────────────────── */

function SchoolsSection() {
  const { data, open } = useCourseUI();
  const del = useConfirmDelete();
  const archive = useArchive();
  const schools = activeOnly(data.schools).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="stack">
      <div className="form-actions">
        <Button variant="primary" onClick={() => open({ kind: 'school' })}>
          <Plus size={18} aria-hidden /> Add a school
        </Button>
        {schools.length > 0 && (
          <Button variant="secondary" onClick={() => open({ kind: 'program' })}>
            <Plus size={18} aria-hidden /> Add a program
          </Button>
        )}
      </div>
      {schools.length === 0 && <Empty>No schools yet. You can attend several at once — add each one.</Empty>}
      {schools.map((s) => {
        const programs = activeOnly(data.programs).filter((p) => p.schoolId === s.id);
        const lms = s.lmsProvider ? labelOf(LMS, s.lmsProvider) : s.lmsName;
        return (
          <article key={s.id} className="card" aria-label={s.name}>
            <div className="card-title-row">
              <div>
                <h2 style={{ fontSize: '1.4rem' }}>{s.name}</h2>
                <p className="small muted">{[labelOf(SCHOOL_KINDS, s.kind), s.enrollmentStatus ? labelOf(ENROLLMENT, s.enrollmentStatus) : null].filter(Boolean).join(' · ')}</p>
              </div>
              {s.isDemo === 1 && <Badge tone="gold">Sample</Badge>}
            </div>
            <dl className="facts">
              <div>
                <dt>Student ID</dt>
                <dd>{s.studentId || '—'}</dd>
              </div>
              <div>
                <dt>Student portal</dt>
                <dd>{s.portalUrl ? <ExtLink href={s.portalUrl}>Open portal</ExtLink> : '—'}</dd>
              </div>
              <div>
                <dt>Learning platform</dt>
                <dd>{lms || '—'}</dd>
              </div>
              <div>
                <dt>Advisor</dt>
                <dd>
                  {s.advisorName || '—'}
                  {s.advisorEmail && (
                    <>
                      <br />
                      <a href={`mailto:${s.advisorEmail}`}>{s.advisorEmail}</a>
                    </>
                  )}
                  {s.advisorPhone && (
                    <>
                      <br />
                      {s.advisorPhone}
                    </>
                  )}
                  {s.advisorContact && (
                    <>
                      <br />
                      <span className="small muted">{s.advisorContact}</span>
                    </>
                  )}
                </dd>
              </div>
            </dl>
            {s.notes && <p className="small">{s.notes}</p>}
            <h3 className="h-sm" style={{ marginTop: 12 }}>
              Programs
            </h3>
            {programs.length === 0 ? (
              <p className="small muted">No programs added.</p>
            ) : (
              <ul className="list">
                {programs.map((p) => (
                  <li key={p.id} className="list-row">
                    <span className="grow">
                      <strong>{p.name}</strong>
                      <span className="small muted" style={{ display: 'block' }}>
                        {[labelOf(DEGREE_TYPES, p.degreeType), p.structure === 'competency_based' ? 'Competency-based' : 'Credit hours', p.creditsRequired ? `${p.creditsRequired} credits required` : null, p.status].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => open({ kind: 'program', id: p.id })} aria-label={`Edit ${p.name}`}>
                      <Pencil size={16} aria-hidden /> Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => del.ask('programs', p.id, p.name)} aria-label={`Delete ${p.name}`}>
                      <Trash2 size={16} aria-hidden /> Delete
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="form-actions">
              <Button size="sm" variant="ghost" onClick={() => open({ kind: 'school', id: s.id })} aria-label={`Edit ${s.name}`}>
                <Pencil size={16} aria-hidden /> Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => open({ kind: 'program', schoolId: s.id })} aria-label={`Add a program at ${s.name}`}>
                <Plus size={16} aria-hidden /> Program
              </Button>
              <Button size="sm" variant="ghost" onClick={() => archive('schools', s.id, s.name)} aria-label={`Archive ${s.name}`}>
                <Archive size={16} aria-hidden /> Archive
              </Button>
              <Button size="sm" variant="ghost" onClick={() => del.ask('schools', s.id, s.name)} aria-label={`Delete ${s.name}`}>
                <Trash2 size={16} aria-hidden /> Delete
              </Button>
            </div>
          </article>
        );
      })}
      {del.element}
    </div>
  );
}

/* ───────────────────────── Instructors ───────────────────────── */

function InstructorsSection() {
  const { data, open } = useCourseUI();
  const del = useConfirmDelete();
  const [q, setQ] = useState('');
  const list = activeOnly(data.instructors)
    .filter((i) => !q || `${i.name} ${i.email ?? ''} ${i.title ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="stack">
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'instructor' })}>
          <Plus size={18} aria-hidden /> Add an instructor
        </Button>
        <label className="search">
          <Search size={18} aria-hidden />
          <span className="visually-hidden">Search instructors</span>
          <input className="input" type="search" placeholder="Search instructors" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {list.length === 0 && <Empty>{q ? 'No instructors match that search.' : 'No instructors yet. They are added here automatically when you name one on a course — each person only once.'}</Empty>}
      <div className="course-grid">
        {list.map((i) => {
          const courses = data.courses.filter((c) => c.instructorId === i.id);
          return (
            <article key={i.id} className="card" aria-label={i.name}>
              <h2 style={{ fontSize: '1.3rem' }}>{i.name}</h2>
              <p className="small muted">{[i.title, data.schools.find((s) => s.id === i.schoolId)?.name].filter(Boolean).join(' · ') || ' '}</p>
              <dl className="facts">
                <div>
                  <dt>Email</dt>
                  <dd>{i.email ? <a href={`mailto:${i.email}`}>{i.email}</a> : '—'}</dd>
                </div>
                <div>
                  <dt>Office hours</dt>
                  <dd>{i.officeHours || '—'}</dd>
                </div>
                <div>
                  <dt>Best way to reach</dt>
                  <dd>{i.preferredContact ? labelOf(CONTACT_PREFS, i.preferredContact) : '—'}</dd>
                </div>
                {i.phone && (
                  <div>
                    <dt>Phone</dt>
                    <dd>{i.phone}</dd>
                  </div>
                )}
              </dl>
              {i.links?.length ? (
                <ul className="inline-list small">
                  {i.links.map((l) => (
                    <li key={l.url}>
                      <ExtLink href={l.url}>{l.label}</ExtLink>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="small" style={{ marginTop: 8 }}>
                <strong>Courses:</strong>{' '}
                {courses.length
                  ? courses.map((c, k) => (
                      <span key={c.id}>
                        {k > 0 && ', '}
                        <Link to={`/courses/${c.id}`}>{c.code || c.title}</Link>
                        {c.archived ? ' (archived)' : ''}
                      </span>
                    ))
                  : 'none yet'}
              </p>
              {i.notes && <p className="small muted">{i.notes}</p>}
              <div className="form-actions">
                <Button size="sm" variant="ghost" onClick={() => open({ kind: 'instructor', id: i.id })} aria-label={`Edit ${i.name}`}>
                  <Pencil size={16} aria-hidden /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => del.ask('instructors', i.id, i.name)} aria-label={`Delete ${i.name}`}>
                  <Trash2 size={16} aria-hidden /> Delete
                </Button>
              </div>
            </article>
          );
        })}
      </div>
      {del.element}
    </div>
  );
}

/* ───────────────────────── History ───────────────────────── */

function HistorySection() {
  const { data, open } = useCourseUI();
  const del = useConfirmDelete();
  const history = academicHistory({ terms: data.terms, courses: data.courses, policies: data.policies });
  const totalEarned = Math.round(history.reduce((n, h) => n + h.earned, 0) * 10) / 10;
  const totalAttempted = Math.round(history.reduce((n, h) => n + h.attempted, 0) * 10) / 10;
  const completed = data.courses.filter((c) => c.status === 'completed').length;
  return (
    <div className="stack">
      <Notice tone="sage">Everything here is kept — including archived terms and courses, withdrawals and repeats. Finishing or archiving a course never deletes its work.</Notice>
      <div className="tiles">
        <div className="tile">
          <div className="tile-value">{totalEarned}</div>
          <div className="tile-label">Credits earned</div>
        </div>
        <div className="tile">
          <div className="tile-value">{totalAttempted}</div>
          <div className="tile-label">Credits attempted (finished courses)</div>
        </div>
        <div className="tile">
          <div className="tile-value">{completed}</div>
          <div className="tile-label">Courses completed</div>
        </div>
      </div>
      {history.length === 0 && <Empty>Your history fills in as you add and finish courses.</Empty>}
      {history.map((h) => (
        <section key={h.key} className="card" aria-label={h.term?.name ?? 'No term'}>
          <div className="card-title-row">
            <div>
              <h2 style={{ fontSize: '1.4rem' }}>{h.term?.name ?? 'Self-paced & no term'}</h2>
              <p className="small muted">
                {data.schools.find((s) => s.id === h.schoolId)?.name}
                {h.term ? ` · ${fmtDate(h.term.startDate)} – ${h.term.endDate ? fmtDate(h.term.endDate) : 'open'}` : ''}
                {h.term?.archived ? ' · archived' : ''}
              </p>
            </div>
            <CalendarRange size={20} aria-hidden className="muted" />
          </div>
          <p className="small">
            {h.attempted > 0 ? (
              <>
                <strong>{h.earned}</strong> of {h.attempted} attempted credits earned
              </>
            ) : (
              'No finished courses in this term yet'
            )}
            {h.averagePercent != null ? ` · average final ${h.averagePercent}%` : ''}
            {h.gpa != null ? ` · term GPA ${h.gpa.toFixed(2)}` : ''}
          </p>
          {h.gpaNote && <p className="small muted">{h.gpaNote}</p>}
          <ul className="list">
            {h.courses.map(({ course: c, state, repeated, earnedCredits, archived }) => (
              <li key={c.id} className="list-row">
                <span className="grow">
                  {archived ? <span>{courseName(c)}</span> : <CourseTitleLink course={c} />}
                  <span className="small muted" style={{ display: 'block' }}>
                    {[c.finalGrade ? `Final ${c.finalGrade}` : null, c.finalPercent != null ? `${c.finalPercent}%` : null, c.credits != null ? (state === 'in_progress' || state === 'planned' ? `${c.credits} credits ${state === 'planned' ? 'planned' : 'in progress'}` : `${earnedCredits}/${c.credits} credits earned`) : null]
                      .filter(Boolean)
                      .join(' · ') || (state === 'in_progress' ? 'In progress' : state === 'planned' ? 'Planned' : '')}
                  </span>
                </span>
                <span className="badges">
                  <Badge tone={state === 'completed' ? 'sage' : state === 'withdrawn' || state === 'incomplete' ? 'rose' : 'neutral'}>{labelOf(COURSE_STATUS, state === 'in_progress' ? 'active' : state)}</Badge>
                  {repeated === 'repeat' && <Badge tone="gold">Retake</Badge>}
                  {repeated === 'repeated_later' && <Badge tone="neutral">Retaken later</Badge>}
                  {archived && <Badge tone="neutral">Archived</Badge>}
                  {c.creditEarned == null && state === 'completed' && <Badge tone="gold">Credit not confirmed</Badge>}
                </span>
                {!archived && (state === 'completed' || state === 'withdrawn' || state === 'incomplete') && (
                  <Button size="sm" variant="ghost" onClick={() => open({ kind: 'repeat', courseId: c.id })} aria-label={`Retake ${courseName(c)}`}>
                    Retake
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="card" aria-labelledby="h-ach">
        <div className="card-title-row">
          <h2 id="h-ach" style={{ fontSize: '1.4rem' }}>
            <Award size={20} aria-hidden /> Achievements
          </h2>
          <Button size="sm" variant="secondary" onClick={() => open({ kind: 'achievement' })}>
            <Plus size={16} aria-hidden /> Add
          </Button>
        </div>
        {activeOnly(data.achievements).length === 0 ? (
          <p className="small muted">Dean’s list, scholarships, certifications passed — anything you want to remember.</p>
        ) : (
          <ul className="list">
            {activeOnly(data.achievements)
              .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
              .map((a) => (
                <li key={a.id} className="list-row">
                  <span className="grow">
                    <strong>{a.title}</strong>
                    <span className="small muted" style={{ display: 'block' }}>
                      {[a.date ? fmtDate(a.date) : null, data.terms.find((t) => t.id === a.termId)?.name, data.courses.find((c) => c.id === a.courseId)?.code].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => open({ kind: 'achievement', id: a.id })} aria-label={`Edit ${a.title}`}>
                    <Pencil size={16} aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => del.ask('achievements', a.id, a.title)} aria-label={`Delete ${a.title}`}>
                    <X size={16} aria-hidden />
                  </Button>
                </li>
              ))}
          </ul>
        )}
      </section>
      {del.element}
    </div>
  );
}

