import { ArrowDown, ArrowUp, BookOpenCheck, Check, Circle, FileUp, Flag, Focus, GraduationCap, ListPlus, MoreHorizontal, NotebookPen, Pencil, Plus, Repeat, Sparkles } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { CourseTitleLink, Empty, ExtLink, gradeText, Meter, StatusBadge, timingText } from '../components/courses/bits';
import { AcademicUIProvider, useCourseUI } from '../components/courses/context';
import { DocumentLibrary } from '../components/courses/DocumentLibrary';
import { useArchive } from '../components/courses/forms';
import { CONTACT_PREFS, CourseIcon, courseName, DELIVERY, fmtDate, labelOf } from '../components/courses/labels';
import { STATUS_LABEL } from '../components/dashboard/context';
import { DeadlineBadge } from '../components/assignments/bits';
import { useAssignmentPanel } from '../components/assignments/PanelProvider';
import { deadlineInfo } from '../lib/assignments';
import { Badge, Button, Collapsible, Notice, PageHeader, SelectInput, Switch } from '../components/ui';
import { setAssignmentStatus } from '../db/actions';
import { generateWeeklyUnits, moveUnit, reopenCourse, setCurrentUnit, setUnitStatus, toggleItem } from '../db/courseActions';
import type { Assignment, AssignmentKind, Course, CourseUnit, Exam, LearningItem, UnitStatus } from '../db/schema';
import { activeOnly } from '../hooks/useAcademicData';
import { formatMinutes, isDone } from '../lib/academics';
import { courseStanding, courseSummary, currentUnit, letterFor, sortUnits, unitName, unitProgress, weightTotal } from '../lib/courses';
import { formatDate, formatTime, relativeDay } from '../lib/format';
import { usePreferences } from '../state/PreferencesContext';
import { useToast } from '../state/Toast';

/** The same tabs, in the same order, for every course. */
const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'units', label: 'Units' },
  { id: 'assignments', label: 'Assignments' },
  { id: 'discussions', label: 'Discussions' },
  { id: 'quizzes', label: 'Quizzes' },
  { id: 'exams', label: 'Exams' },
  { id: 'sessions', label: 'Seminars & lectures' },
  { id: 'readings', label: 'Readings' },
  { id: 'grades', label: 'Grades' },
  { id: 'notes', label: 'Study notes' },
  { id: 'resources', label: 'Resources' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'syllabus', label: 'Syllabus' },
  { id: 'instructor', label: 'Instructor' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export default function CourseWorkspace() {
  return (
    <AcademicUIProvider>
      <Workspace />
    </AcademicUIProvider>
  );
}

function Workspace() {
  const { courseId = '', tab = 'overview' } = useParams();
  const { data } = useCourseUI();
  const course = data.courses.find((c) => c.id === courseId);
  if (!course)
    return (
      <>
        <PageHeader eyebrow="Course" title="Course not found" />
        <Empty action={<Link className="btn btn-primary" to="/courses">Back to your courses</Link>}>This course may have been deleted.</Empty>
      </>
    );
  const t = (TABS.find((x) => x.id === tab)?.id ?? 'overview') as TabId;
  return <CoursePage course={course} tab={t} />;
}

function CoursePage({ course, tab }: { course: Course; tab: TabId }) {
  const { data, open } = useCourseUI();
  const { prefs, update } = usePreferences();
  const navigate = useNavigate();
  const toast = useToast();
  const archive = useArchive();
  const [more, setMore] = useState(false);
  const term = data.terms.find((t) => t.id === course.termId);
  const focused = prefs.courseFocusId === course.id;
  useEffect(() => {
    setMore(false);
    // On narrow screens the tab strip scrolls sideways; keep the chosen tab in view.
    document.querySelector('.course-tabs .active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);
  return (
    <>
      <PageHeader
        eyebrow={[term?.name ?? 'No term', data.schools.find((s) => s.id === course.schoolId)?.name].filter(Boolean).join(' · ')}
        title={courseName(course)}
        lede={
          <span className="course-lede">
            <CourseIcon course={course} /> {labelOf(DELIVERY, course.deliveryMode)}
            {course.credits != null ? ` · ${course.credits} credits` : ''} <StatusBadge status={course.status} />
            {course.archived === 1 && <Badge tone="neutral">Archived</Badge>}
          </span>
        }
        action={
          <div className="header-actions">
            <Button variant={focused ? 'primary' : 'secondary'} aria-pressed={focused} onClick={() => update({ courseFocusId: focused ? null : course.id })}>
              <Focus size={18} aria-hidden /> {focused ? 'Focusing on this course' : 'Focus on this course'}
            </Button>
            <Button variant="secondary" onClick={() => open({ kind: 'courseDetails', id: course.id })}>
              <Pencil size={18} aria-hidden /> Edit details
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                await update({ learning: { ...prefs.learning, courseId: course.id, unitId: null } });
                navigate('/study');
              }}
            >
              <NotebookPen size={18} aria-hidden /> Study concepts
            </Button>
            <Button variant="ghost" aria-expanded={more} aria-controls="course-more" onClick={() => setMore((v) => !v)}>
              <MoreHorizontal size={18} aria-hidden /> More
            </Button>
          </div>
        }
      />
      {more && (
        <div id="course-more" className="card more-menu">
          {course.status === 'active' || course.status === 'planned' ? (
            <Button variant="secondary" onClick={() => open({ kind: 'finish', courseId: course.id })}>
              <Flag size={16} aria-hidden /> Finish or withdraw…
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={async () => {
                await reopenCourse(course.id);
                toast('Course re-opened.');
              }}
            >
              Re-open course
            </Button>
          )}
          <Button variant="secondary" onClick={() => open({ kind: 'repeat', courseId: course.id })}>
            Retake in another term…
          </Button>
          {course.archived === 0 && (
            <Button variant="secondary" onClick={() => archive('courses', course.id, courseName(course))}>
              Archive course
            </Button>
          )}
          <p className="small muted">Archiving keeps its assignments, grades, documents and study history — you can restore it from Course Manager.</p>
        </div>
      )}
      {focused && <Notice tone="sage">One-course focus is on: your dashboard and course list show only {course.code || course.title}.</Notice>}
      <nav className="subnav course-tabs" aria-label="Course sections">
        {TABS.map((t) => (
          <NavLink key={t.id} to={`/courses/${course.id}${t.id === 'overview' ? '' : `/${t.id}`}`} end className="subnav-link">
            {t.label}
          </NavLink>
        ))}
      </nav>
      <section aria-label={TABS.find((t) => t.id === tab)!.label} className="stack">
        {tab === 'overview' && <OverviewTab course={course} />}
        {tab === 'units' && <UnitsTab course={course} />}
        {tab === 'assignments' && <Coursework course={course} kinds={GENERAL_KINDS} addKind="assignment" noun="assignments" />}
        {tab === 'discussions' && <DiscussionsTab course={course} />}
        {tab === 'quizzes' && <Coursework course={course} kinds={['quiz']} addKind="quiz" noun="quizzes" />}
        {tab === 'exams' && <ExamsTab course={course} />}
        {tab === 'sessions' && <SessionsTab course={course} />}
        {tab === 'readings' && <ReadingsTab course={course} />}
        {tab === 'grades' && <GradesTab course={course} />}
        {tab === 'notes' && <DocumentLibrary courseId={course.id} kinds={['notes', 'study_guide']} addKind="notes" writeLabel="Write a note" emptyText="No study notes yet. Write one here or upload a file." />}
        {tab === 'resources' && <DocumentLibrary courseId={course.id} emptyText="No files for this course yet — slides, rubrics, study guides and completed work can all live here." />}
        {tab === 'announcements' && <DocumentLibrary courseId={course.id} kinds={['announcement']} addKind="announcement" writeLabel="Add an announcement" emptyText="No announcements saved. Paste important ones from your instructor here so they are easy to find." />}
        {tab === 'syllabus' && <SyllabusTab course={course} />}
        {tab === 'instructor' && <InstructorTab course={course} />}
      </section>
    </>
  );
}

/* ───────────────────────── Overview ───────────────────────── */

function OverviewTab({ course }: { course: Course }) {
  const { data, now, open, quick } = useCourseUI();
  const term = data.terms.find((t) => t.id === course.termId);
  const policy = data.policies.find((p) => p.courseId === course.id);
  const units = sortUnits(activeOnly(data.units).filter((u) => u.courseId === course.id));
  const sum = courseSummary({ course, term, policy, units, assignments: activeOnly(data.assignments), exams: activeOnly(data.exams), items: activeOnly(data.items), grades: data.grades, categories: data.categories, now });
  const cu = currentUnit(course, units, now);
  const next = activeOnly(data.assignments)
    .filter((a) => a.courseId === course.id && !isDone(a))
    .sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'))
    .slice(0, 3);
  const studied = data.sessions.filter((s) => s.courseId === course.id && s.actualMinutes).reduce((n, s) => n + (s.actualMinutes ?? 0), 0);
  const goals = activeOnly(data.goals).filter((g) => g.courseId === course.id && g.status === 'active');
  const instructor = data.instructors.find((i) => i.id === course.instructorId);
  const gap = sum.target.gap;

  return (
    <>
      {units.length === 0 && course.status !== 'completed' && (
        <Notice tone="gold" icon={<Sparkles size={18} aria-hidden />}>
          <strong>Next step:</strong> add this course’s units — or{' '}
          <button type="button" className="link-btn" onClick={() => open({ kind: 'syllabus', courseId: course.id })}>
            import them from the syllabus
          </button>
          .
        </Notice>
      )}
      <section className="card" aria-labelledby="h-progress">
        <h2 id="h-progress" style={{ fontSize: '1.4rem' }}>
          Progress
        </h2>
        <p className="small muted">Three different things, kept apart: how much time has passed, how much work is done, and how you are doing.</p>
        <div className="meters meters-3">
          <Meter label="Time passed" tone="sage" value={sum.time?.percent ?? null} display={sum.time?.percent != null ? `${sum.time.percent}%` : '—'} caption={sum.time?.phase === 'in_progress' ? `${sum.time.remainingDays} days remaining` : timingText(sum.time)} />
          <Meter label="Coursework completed" value={sum.requirements.percent} display={sum.requirements.percent != null ? `${sum.requirements.percent}%` : '—'} caption={sum.requirements.total ? `${sum.requirements.done} of ${sum.requirements.total} requirements` : 'Nothing recorded yet'} />
          <Meter
            label="Current grade"
            value={sum.standing.percent != null ? Math.min(100, sum.standing.percent) : null}
            display={gradeText(sum.standing, policy?.display)}
            caption={
              sum.target.text
                ? gap != null
                  ? gap >= 0
                    ? `At or above your target (${sum.target.text})`
                    : `${Math.abs(gap)} points below your target (${sum.target.text})`
                  : `Target ${sum.target.text}${sum.target.percent == null ? ' — add a grading scale to compare' : ''}`
                : 'No target set'
            }
          />
        </div>
        <dl className="facts" style={{ marginTop: 16 }}>
          <div>
            <dt>Units</dt>
            <dd>{sum.units.total ? `${sum.units.completed} done · ${sum.units.remaining} to go` : 'None yet'}</dd>
          </div>
          <div>
            <dt>Assignments</dt>
            <dd>
              {sum.assignments.completed} done · {sum.assignments.outstanding} outstanding
              {sum.assignments.overdue ? ` (${sum.assignments.overdue} past due)` : ''}
            </dd>
          </div>
          <div>
            <dt>Upcoming exams</dt>
            <dd>{sum.upcomingExams}</dd>
          </div>
          <div>
            <dt>Credits in progress</dt>
            <dd>{course.status === 'active' && sum.credits != null ? sum.credits : '—'}</dd>
          </div>
          <div>
            <dt>Days remaining</dt>
            <dd>{sum.time?.remainingDays ?? (sum.time?.phase === 'open_ended' ? 'No fixed end' : '—')}</dd>
          </div>
          <div>
            <dt>Study time logged</dt>
            <dd>{studied ? formatMinutes(studied) : 'None yet'}</dd>
          </div>
        </dl>
      </section>

      <div className="grid grid-2" style={{ gap: 16 }}>
        <section className="card" aria-labelledby="h-now">
          <h2 id="h-now" style={{ fontSize: '1.3rem' }}>
            Where you are
          </h2>
          {cu.unit ? (
            <p>
              <strong>{unitName(course, cu.unit)}</strong>
              <span className="small muted" style={{ display: 'block' }}>
                {cu.how === 'manual' ? 'Chosen by you' : `By its dates${cu.unit.startDate ? ` (${fmtDate(cu.unit.startDate)} – ${fmtDate(cu.unit.endDate)})` : ''}`}
              </span>
            </p>
          ) : (
            <p className="muted">{units.length ? (cu.next ? `Between units. Next: ${unitName(course, cu.next)} on ${fmtDate(cu.next.startDate)}.` : 'No unit is scheduled for today.') : 'No units yet.'}</p>
          )}
          {units.length > 0 && <CurrentUnitPicker course={course} units={units} />}
        </section>
        <section className="card" aria-labelledby="h-next">
          <h2 id="h-next" style={{ fontSize: '1.3rem' }}>
            Coming up
          </h2>
          {next.length === 0 ? (
            <p className="muted">Nothing outstanding.</p>
          ) : (
            <ul className="list">
              {next.map((a) => (
                <li key={a.id} className="list-row">
                  <span className="grow">
                    <strong>{a.title}</strong>
                    <span className="small muted" style={{ display: 'block' }}>
                      {a.dueAt ? `Due ${relativeDay(a.dueAt)}` : 'No due date'}
                    </span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => quick({ kind: 'editAssignment', id: a.id })} aria-label={`Instructions for ${a.title}`}>
                    <BookOpenCheck size={16} aria-hidden /> Instructions
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Button size="sm" variant="secondary" onClick={() => quick({ kind: 'assignment', courseId: course.id })}>
            <Plus size={16} aria-hidden /> Add assignment
          </Button>
        </section>
      </div>

      {(course.description || course.objectives) && (
        <Collapsible id={`co-about-${course.id}`} title="About this course" level={3}>
          {course.description && <p>{course.description}</p>}
          {course.objectives && (
            <>
              <h3 className="h-sm">Learning objectives</h3>
              <ul className="feature-list">
                {course.objectives.split('\n').filter(Boolean).map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </>
          )}
        </Collapsible>
      )}
      <div className="grid grid-2" style={{ gap: 16 }}>
        <section className="card" aria-labelledby="h-ins">
          <h2 id="h-ins" style={{ fontSize: '1.3rem' }}>
            Instructor
          </h2>
          {instructor ? (
            <p>
              <strong>{instructor.name}</strong>
              {instructor.email && (
                <>
                  <br />
                  <a href={`mailto:${instructor.email}`}>{instructor.email}</a>
                </>
              )}
              {instructor.officeHours && (
                <span className="small muted" style={{ display: 'block' }}>
                  Office hours: {instructor.officeHours}
                </span>
              )}
            </p>
          ) : (
            <p className="muted">Not added yet.</p>
          )}
          {course.lmsUrl && <ExtLink href={course.lmsUrl}>Course portal</ExtLink>}
        </section>
        <section className="card" aria-labelledby="h-goals">
          <h2 id="h-goals" style={{ fontSize: '1.3rem' }}>
            Goals for this course
          </h2>
          {goals.length ? (
            <ul className="feature-list">
              {goals.map((g) => (
                <li key={g.id}>{g.title}</li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No goals linked to this course. Goals come from the Academic Goals space.</p>
          )}
          {course.notes && (
            <>
              <h3 className="h-sm">Your notes</h3>
              <p className="small">{course.notes}</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function CurrentUnitPicker({ course, units }: { course: Course; units: CourseUnit[] }) {
  const toast = useToast();
  return (
    <SelectInput
      label="Current unit"
      value={course.currentUnitId ?? ''}
      onChange={async (v) => {
        await setCurrentUnit(course.id, v || null);
        toast(v ? 'Current unit set. It stays until you change it.' : 'Back to automatic — worked out from unit dates.');
      }}
      options={units.map((u) => ({ value: u.id, label: unitName(course, u) }))}
      emptyLabel="Automatic (from unit dates)"
      hint="Choose one yourself if this course does not follow a weekly schedule."
    />
  );
}

/* ───────────────────────── Units ───────────────────────── */

function UnitsTab({ course }: { course: Course }) {
  const { data, now, open } = useCourseUI();
  const { prefs, update } = usePreferences();
  const toast = useToast();
  const units = sortUnits(activeOnly(data.units).filter((u) => u.courseId === course.id));
  const assignments = activeOnly(data.assignments).filter((a) => a.courseId === course.id);
  const exams = activeOnly(data.exams).filter((e) => e.courseId === course.id);
  const items = activeOnly(data.items).filter((i) => i.courseId === course.id);
  const cu = currentUnit(course, units, now);
  const term = data.terms.find((t) => t.id === course.termId);
  const hasDates = !!((course.startDate ?? term?.startDate) && (course.endDate ?? term?.endDate));
  const progress = new Map(units.map((u) => [u.id, unitProgress(u, assignments, exams, items)]));
  const doneCount = units.filter((u) => progress.get(u.id)!.status === 'completed').length;
  const visible = prefs.hideCompleted ? units.filter((u) => progress.get(u.id)!.status !== 'completed') : units;
  const loose = assignments.filter((a) => !a.unitId).length + items.filter((i) => !i.unitId).length;

  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'unit', courseId: course.id })}>
          <Plus size={18} aria-hidden /> Add a {(course.unitLabel ?? 'unit').replace(/s$/, '')}
        </Button>
        {hasDates && (
          <Button
            variant="secondary"
            onClick={async () => {
              const n = await generateWeeklyUnits(course.id);
              toast(n ? `Added ${n} weekly units across the course dates.` : 'All weeks already exist — nothing was added.');
            }}
          >
            <ListPlus size={18} aria-hidden /> Create weekly units from the dates
          </Button>
        )}
        <Button variant="ghost" onClick={() => open({ kind: 'syllabus', courseId: course.id })}>
          <FileUp size={18} aria-hidden /> From the syllabus
        </Button>
        <Switch label="Hide completed units" checked={prefs.hideCompleted} onChange={(v) => update({ hideCompleted: v })} />
      </div>
      {units.length > 0 && (
        <p className="small muted" aria-live="polite">
          {doneCount} of {units.length} complete{prefs.hideCompleted && doneCount ? ` · ${doneCount} hidden` : ''}
          {loose ? ` · ${loose} item${loose === 1 ? ' is' : 's are'} not in a unit` : ''}
        </p>
      )}
      {units.length === 0 && (
        <Empty>
          No units yet. Courses can be split into weeks, units, modules, chapters or your own sections.
          {hasDates ? ' Weekly units can be created from the course dates in one step.' : ''}
        </Empty>
      )}
      {visible.map((u, i) => (
        <UnitCard key={u.id} course={course} unit={u} isCurrent={cu.unit?.id === u.id} progress={progress.get(u.id)!} assignments={assignments} exams={exams} items={items} first={i === 0} last={i === visible.length - 1} />
      ))}
    </>
  );
}

function UnitCard({
  course,
  unit,
  isCurrent,
  progress,
  assignments,
  exams,
  items,
  first,
  last,
}: {
  course: Course;
  unit: CourseUnit;
  isCurrent: boolean;
  progress: ReturnType<typeof unitProgress>;
  assignments: Assignment[];
  exams: Exam[];
  items: LearningItem[];
  first: boolean;
  last: boolean;
}) {
  const { data, open, quick } = useCourseUI();
  const toast = useToast();
  const mine = <T extends { unitId?: string | null }>(xs: T[]) => xs.filter((x) => x.unitId === unit.id);
  const a = mine(assignments);
  const it = mine(items);
  const docs = activeOnly(data.documents).filter((d) => d.unitId === unit.id);
  const byKind = (k: AssignmentKind[]) => a.filter((x) => k.includes(x.kind ?? 'assignment'));
  const name = unitName(course, unit);
  const groups: { title: string; rows: ReactNode[] }[] = [
    { title: 'Required readings', rows: it.filter((x) => x.kind === 'reading').map((x) => <ItemRow key={x.id} item={x} />) },
    { title: 'Assignments', rows: byKind(GENERAL_KINDS).map((x) => <AssignmentRow key={x.id} a={x} />) },
    { title: 'Discussion posts', rows: byKind(['discussion']).map((x) => <AssignmentRow key={x.id} a={x} />) },
    { title: 'Discussion responses', rows: byKind(['discussion_reply']).map((x) => <AssignmentRow key={x.id} a={x} />) },
    { title: 'Quizzes', rows: byKind(['quiz']).map((x) => <AssignmentRow key={x.id} a={x} />) },
    { title: 'Seminars & lectures', rows: it.filter((x) => x.kind === 'seminar' || x.kind === 'lecture').map((x) => <ItemRow key={x.id} item={x} />) },
    { title: 'Exams', rows: mine(exams).map((e) => <ExamRow key={e.id} e={e} />) },
    { title: 'Learning materials', rows: [...it.filter((x) => x.kind === 'material').map((x) => <ItemRow key={x.id} item={x} />), ...docs.map((d) => <li key={d.id} className="list-row compact"><button type="button" className="link-btn" onClick={() => open({ kind: 'preview', id: d.id })}>{d.title}</button></li>)] },
  ];
  return (
    <Collapsible
      id={`unit-${unit.id}`}
      level={2}
      title={name}
      className={`unit-card ${isCurrent ? 'is-current' : ''}`}
      defaultOpen={progress.status !== 'completed'}
      meta={
        <span className="unit-meta">
          {isCurrent && <Badge tone="sage">Current</Badge>}
          <Badge tone={progress.status === 'completed' ? 'neutral' : progress.status === 'in_progress' ? 'gold' : 'rose'}>
            {progress.status === 'completed' ? 'Complete' : progress.status === 'in_progress' ? 'In progress' : 'Not started'}
          </Badge>
        </span>
      }
    >
      <div className="stack-sm">
        <p className="small muted">
          {unit.startDate ? `${fmtDate(unit.startDate)} – ${fmtDate(unit.endDate)}` : 'No dates'} · {progress.total ? `${progress.done} of ${progress.total} requirements done` : 'No requirements yet'}
          {progress.manual ? ' · status set by you' : ''}
        </p>
        {progress.total > 0 && <ProgressBarLabelled label={`${name} progress`} value={progress.percent ?? 0} />}
        {unit.objectives && (
          <div>
            <h3 className="h-xs">Learning objectives</h3>
            <ul className="feature-list small">
              {unit.objectives.split('\n').filter(Boolean).map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </div>
        )}
        {groups
          .filter((g) => g.rows.length)
          .map((g) => (
            <div key={g.title}>
              <h3 className="h-xs">{g.title}</h3>
              <ul className="list">{g.rows}</ul>
            </div>
          ))}
        {unit.notes && <p className="small"><strong>Notes:</strong> {unit.notes}</p>}
        <div className="unit-add" role="group" aria-label={`Add to ${name}`}>
          <span className="small muted">Add:</span>
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'item', courseId: course.id, itemKind: 'reading', unitId: unit.id })}>Reading</Button>
          <Button size="sm" variant="ghost" onClick={() => quick({ kind: 'assignment', courseId: course.id, unitId: unit.id })}>Assignment</Button>
          <Button size="sm" variant="ghost" onClick={() => quick({ kind: 'assignment', courseId: course.id, unitId: unit.id, assignmentKind: 'discussion' })}>Discussion</Button>
          <Button size="sm" variant="ghost" onClick={() => quick({ kind: 'assignment', courseId: course.id, unitId: unit.id, assignmentKind: 'quiz' })}>Quiz</Button>
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'item', courseId: course.id, itemKind: 'seminar', unitId: unit.id })}>Seminar</Button>
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'item', courseId: course.id, itemKind: 'material', unitId: unit.id })}>Material</Button>
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'document', courseId: course.id, unitId: unit.id })}>File</Button>
        </div>
        <div className="form-actions">
          <SelectInput
            label="Status"
            value={unit.manualStatus ?? ''}
            onChange={async (v) => {
              await setUnitStatus(unit.id, (v || null) as UnitStatus | null);
              toast(v ? 'Status set.' : 'Status now follows the unit’s requirements.');
            }}
            emptyLabel="Automatic (from requirements)"
            options={[
              { value: 'not_started', label: 'Not started' },
              { value: 'in_progress', label: 'In progress' },
              { value: 'completed', label: 'Completed' },
            ]}
          />
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'unit', courseId: course.id, id: unit.id })} aria-label={`Edit ${name}`}>
            <Pencil size={16} aria-hidden /> Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={first} onClick={() => moveUnit(unit.id, -1)} aria-label={`Move ${name} up`}>
            <ArrowUp size={16} aria-hidden />
          </Button>
          <Button size="sm" variant="ghost" disabled={last} onClick={() => moveUnit(unit.id, 1)} aria-label={`Move ${name} down`}>
            <ArrowDown size={16} aria-hidden />
          </Button>
        </div>
      </div>
    </Collapsible>
  );
}

function ProgressBarLabelled({ label, value }: { label: string; value: number }) {
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${value}%`}>
      <span style={{ width: `${value}%` }} />
    </div>
  );
}

function DoneToggle({ done, label, onToggle }: { done: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" className={`done-toggle ${done ? 'is-done' : ''}`} aria-pressed={done} aria-label={`${label}: ${done ? 'done' : 'not done'}`} onClick={onToggle}>
      {done ? <Check size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
    </button>
  );
}

function AssignmentRow({ a }: { a: Assignment }) {
  const { quick, now } = useCourseUI();
  const { prefs } = usePreferences();
  const done = isDone(a);
  return (
    <li className={`list-row compact ${done ? 'is-done' : ''}`}>
      <DoneToggle done={done} label={a.title} onToggle={() => setAssignmentStatus(a.id, done ? 'not_started' : 'submitted')} />
      <span className="grow">
        <span className="item-title">{a.title}</span> {!done && a.dueAt && <DeadlineBadge info={deadlineInfo(a, now, prefs.weekStartsOn)} />}
        <span className="small muted" style={{ display: 'block' }}>
          {a.dueAt ? `Due ${formatDate(a.dueAt)} · ${relativeDay(a.dueAt)}` : 'No due date'} · {STATUS_LABEL[a.status]}
        </span>
      </span>
      <Button size="sm" variant="ghost" onClick={() => quick({ kind: 'editAssignment', id: a.id })} aria-label={`Open ${a.title}`}>
        Open
      </Button>
    </li>
  );
}

function ItemRow({ item }: { item: LearningItem }) {
  const { open } = useCourseUI();
  const { prefs } = usePreferences();
  return (
    <li className={`list-row compact ${item.done ? 'is-done' : ''}`}>
      <DoneToggle done={item.done === 1} label={item.title} onToggle={() => toggleItem(item.id)} />
      <span className="grow">
        <span className="item-title">{item.title}</span>
        <span className="small muted" style={{ display: 'block' }}>
          {[item.startsAt ? `${formatDate(item.startsAt)} ${formatTime(item.startsAt, prefs.timeFormat)}` : null, item.details, item.required ? 'Required' : 'Optional'].filter(Boolean).join(' · ')}
        </span>
      </span>
      {item.url && <ExtLink href={item.url}>Link</ExtLink>}
      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'item', courseId: item.courseId, itemKind: item.kind, id: item.id })} aria-label={`Edit ${item.title}`}>
        <Pencil size={16} aria-hidden />
      </Button>
    </li>
  );
}

function ExamRow({ e }: { e: Exam }) {
  const { open } = useCourseUI();
  const { prefs } = usePreferences();
  return (
    <li className={`list-row compact ${e.status === 'completed' ? 'is-done' : ''}`}>
      <GraduationCap size={18} aria-hidden className="muted" />
      <span className="grow">
        <span className="item-title">{e.title}</span>
        <span className="small muted" style={{ display: 'block' }}>
          {[e.startsAt ? `${formatDate(e.startsAt)} ${formatTime(e.startsAt, prefs.timeFormat)}` : 'Date not set', e.location, e.coverage ? `Covers: ${e.coverage}` : null, e.status !== 'upcoming' ? e.status : null].filter(Boolean).join(' · ')}
        </span>
      </span>
      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'exam', courseId: e.courseId, id: e.id })} aria-label={`Edit ${e.title}`}>
        <Pencil size={16} aria-hidden /> Edit
      </Button>
    </li>
  );
}

/* ───────────────────────── Coursework lists ───────────────────────── */

/** Everything that is not a discussion, reply or quiz (those have their own tabs). */
const GENERAL_KINDS: AssignmentKind[] = ['assignment', 'paper', 'essay', 'project', 'lab', 'clinical', 'reading', 'homework', 'seminar', 'skills_assessment', 'exam', 'other'];

function useHideDone<T>(rows: T[], isDoneFn: (r: T) => boolean) {
  const { prefs, update } = usePreferences();
  const hidden = prefs.hideCompleted ? rows.filter(isDoneFn).length : 0;
  const shown = prefs.hideCompleted ? rows.filter((r) => !isDoneFn(r)) : rows;
  const toggle = <Switch label="Hide finished work" checked={prefs.hideCompleted} onChange={(v) => update({ hideCompleted: v })} />;
  return { shown, hidden, toggle };
}

function Coursework({ course, kinds, addKind, noun }: { course: Course; kinds: AssignmentKind[]; addKind: AssignmentKind; noun: string }) {
  const { data, quick } = useCourseUI();
  const { repeat } = useAssignmentPanel();
  const rows = activeOnly(data.assignments)
    .filter((a) => a.courseId === course.id && kinds.includes(a.kind ?? 'assignment'))
    .sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const { shown, hidden, toggle } = useHideDone(rows, isDone);
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => quick({ kind: 'assignment', courseId: course.id, assignmentKind: addKind })}>
          <Plus size={18} aria-hidden /> Add {addKind === 'quiz' ? 'a quiz' : 'an assignment'}
        </Button>
        <Button onClick={() => repeat({ courseId: course.id })}>
          <Repeat size={18} aria-hidden /> Repeating {addKind === 'quiz' ? 'quiz' : 'assignment'}
        </Button>
        {toggle}
      </div>
      {rows.length === 0 ? <Empty>No {noun} yet.</Empty> : <ul className="list">{shown.map((a) => <AssignmentRow key={a.id} a={a} />)}</ul>}
      {hidden > 0 && <p className="small muted">{hidden} finished {hidden === 1 ? 'item is' : 'items are'} hidden.</p>}
    </>
  );
}

function DiscussionsTab({ course }: { course: Course }) {
  const { data, quick } = useCourseUI();
  const { repeat } = useAssignmentPanel();
  const all = activeOnly(data.assignments).filter((a) => a.courseId === course.id).sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const posts = useHideDone(all.filter((a) => a.kind === 'discussion'), isDone);
  const replies = useHideDone(all.filter((a) => a.kind === 'discussion_reply'), isDone);
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => quick({ kind: 'assignment', courseId: course.id, assignmentKind: 'discussion' })}>
          <Plus size={18} aria-hidden /> Add a discussion post
        </Button>
        <Button variant="secondary" onClick={() => quick({ kind: 'assignment', courseId: course.id, assignmentKind: 'discussion_reply' })}>
          <Plus size={18} aria-hidden /> Add a response
        </Button>
        <Button variant="secondary" onClick={() => repeat({ courseId: course.id })}>
          <Repeat size={18} aria-hidden /> Weekly posts
        </Button>
        {posts.toggle}
      </div>
      <h2 className="h-sm">Discussion posts</h2>
      {posts.shown.length ? <ul className="list">{posts.shown.map((a) => <AssignmentRow key={a.id} a={a} />)}</ul> : <p className="muted small">{posts.hidden ? `${posts.hidden} finished posts hidden.` : 'None yet.'}</p>}
      <h2 className="h-sm">Discussion responses</h2>
      {replies.shown.length ? <ul className="list">{replies.shown.map((a) => <AssignmentRow key={a.id} a={a} />)}</ul> : <p className="muted small">{replies.hidden ? `${replies.hidden} finished responses hidden.` : 'None yet.'}</p>}
    </>
  );
}

function ExamsTab({ course }: { course: Course }) {
  const { data, open } = useCourseUI();
  const rows = activeOnly(data.exams).filter((e) => e.courseId === course.id).sort((a, b) => (a.startsAt ?? '9').localeCompare(b.startsAt ?? '9'));
  const { shown, hidden, toggle } = useHideDone(rows, (e) => e.status === 'completed' || e.status === 'cancelled');
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'exam', courseId: course.id })}>
          <Plus size={18} aria-hidden /> Add an exam
        </Button>
        {toggle}
      </div>
      {rows.length === 0 ? <Empty>No exams yet.</Empty> : <ul className="list">{shown.map((e) => <ExamRow key={e.id} e={e} />)}</ul>}
      {hidden > 0 && <p className="small muted">{hidden} finished exam{hidden === 1 ? ' is' : 's are'} hidden.</p>}
    </>
  );
}

function SessionsTab({ course }: { course: Course }) {
  const { data, open } = useCourseUI();
  const { prefs } = usePreferences();
  const rows = activeOnly(data.items)
    .filter((i) => i.courseId === course.id && (i.kind === 'seminar' || i.kind === 'lecture'))
    .sort((a, b) => (a.startsAt ?? '9').localeCompare(b.startsAt ?? '9'));
  const meetings = activeOnly(data.classSchedules).filter((m) => m.courseId === course.id);
  const { shown, hidden, toggle } = useHideDone(rows, (i) => i.done === 1);
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'item', courseId: course.id, itemKind: 'seminar' })}>
          <Plus size={18} aria-hidden /> Add a seminar
        </Button>
        <Button variant="secondary" onClick={() => open({ kind: 'item', courseId: course.id, itemKind: 'lecture' })}>
          <Plus size={18} aria-hidden /> Add a lecture
        </Button>
        {toggle}
      </div>
      {meetings.length > 0 && (
        <p className="small">
          <strong>Regular meetings:</strong>{' '}
          {meetings.map((m) => `${m.recurrence.daysOfWeek.map((d) => DAYS[d]).join(', ')} ${m.recurrence.startTime}–${m.recurrence.endTime}${m.location ? ` (${m.location})` : ''}`).join('; ')}
        </p>
      )}
      <p className="small muted">Seminars and lectures with a date appear on your dashboard schedule as fixed commitments. Tick them off once attended or watched.</p>
      {rows.length === 0 ? <Empty>No seminars or lectures added.</Empty> : <ul className="list">{shown.map((i) => <ItemRow key={i.id} item={i} />)}</ul>}
      {hidden > 0 && <p className="small muted">{hidden} attended {hidden === 1 ? 'session is' : 'sessions are'} hidden.</p>}
      {prefs.interfaceMode === 'detailed' && <p className="small muted">Recordings and transcripts can be saved under Resources.</p>}
    </>
  );
}

function ReadingsTab({ course }: { course: Course }) {
  const { data, open } = useCourseUI();
  const units = sortUnits(activeOnly(data.units).filter((u) => u.courseId === course.id));
  const rows = activeOnly(data.items).filter((i) => i.courseId === course.id && i.kind === 'reading');
  const { shown, hidden, toggle } = useHideDone(rows, (i) => i.done === 1);
  const books = course.textbooks ?? [];
  const groups = [...units.map((u) => ({ key: u.id, title: unitName(course, u), rows: shown.filter((r) => r.unitId === u.id) })), { key: 'none', title: 'Whole course', rows: shown.filter((r) => !r.unitId) }].filter((g) => g.rows.length);
  return (
    <>
      <section className="card" aria-labelledby="h-books">
        <div className="card-title-row">
          <h2 id="h-books" style={{ fontSize: '1.3rem' }}>
            Textbooks
          </h2>
          <Button size="sm" variant="secondary" onClick={() => open({ kind: 'textbooks', courseId: course.id })}>
            <Pencil size={16} aria-hidden /> Edit textbooks
          </Button>
        </div>
        {books.length === 0 ? (
          <p className="muted small">No textbooks listed.</p>
        ) : (
          <ul className="list">
            {books.map((b) => (
              <li key={b.id} className="list-row compact">
                <span className="grow">
                  <strong>{b.title}</strong>
                  <span className="small muted" style={{ display: 'block' }}>
                    {[b.author, b.isbn ? `ISBN ${b.isbn}` : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <Badge tone={b.required ? 'rose' : 'neutral'}>{b.required ? 'Required' : 'Recommended'}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'item', courseId: course.id, itemKind: 'reading' })}>
          <Plus size={18} aria-hidden /> Add a reading
        </Button>
        {toggle}
      </div>
      {rows.length === 0 && <Empty>No readings yet. Add chapters or articles — required ones count toward unit progress.</Empty>}
      {groups.map((g) => (
        <div key={g.key}>
          <h2 className="h-sm">{g.title}</h2>
          <ul className="list">{g.rows.map((r) => <ItemRow key={r.id} item={r} />)}</ul>
        </div>
      ))}
      {hidden > 0 && <p className="small muted">{hidden} finished reading{hidden === 1 ? ' is' : 's are'} hidden.</p>}
    </>
  );
}

/* ───────────────────────── Grades ───────────────────────── */

function GradesTab({ course }: { course: Course }) {
  const { data, open, quick } = useCourseUI();
  const policy = data.policies.find((p) => p.courseId === course.id);
  const standing = courseStanding(course.id, policy, data.grades, data.categories);
  const cats = data.categories.filter((c) => c.courseId === course.id && c.archived === 0).sort((a, b) => a.sortOrder - b.sortOrder);
  const grades = data.grades.filter((g) => g.courseId === course.id && g.archived === 0).sort((a, b) => (b.gradedAt ?? '').localeCompare(a.gradedAt ?? ''));
  const total = weightTotal(data.categories, course.id);
  const catPct = (id: string) => {
    const gs = grades.filter((g) => g.categoryId === id && g.isProjection === 0 && g.pointsEarned != null);
    const possible = gs.filter((g) => !g.extraCredit).reduce((n, g) => n + (g.pointsPossible ?? 0), 0);
    return possible > 0 ? Math.round((gs.reduce((n, g) => n + (g.pointsEarned ?? 0), 0) / possible) * 1000) / 10 : null;
  };
  const method = policy?.method ?? 'points';
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => quick({ kind: 'grade', courseId: course.id })}>
          <Plus size={18} aria-hidden /> Record a grade
        </Button>
        <Button variant="secondary" onClick={() => open({ kind: 'grading', courseId: course.id })}>
          <GraduationCap size={18} aria-hidden /> Grading structure
        </Button>
      </div>
      <section className="card" aria-labelledby="h-standing">
        <h2 id="h-standing" style={{ fontSize: '1.3rem' }}>
          Current standing
        </h2>
        <p className="standing-big">{gradeText(standing, policy?.display)}</p>
        <p className="small muted">
          {method === 'weighted' ? 'Weighted by category' : method === 'pass_fail' ? 'Pass / fail' : 'Total points'} · based on {standing.count} recorded grade{standing.count === 1 ? '' : 's'}
          {standing.extraCreditPoints ? ` · includes ${standing.extraCreditPoints} extra-credit points` : ''}. Submitted work without a grade is not counted.
        </p>
        {course.targetGrade && <p className="small">Target: {course.targetGrade}</p>}
        {standing.notes.map((n) => (
          <p key={n} className="small warn-text">
            {n}
          </p>
        ))}
        {policy?.scale.length ? (
          <p className="small muted">
            Scale: {[...policy.scale].sort((a, b) => b.min - a.min).map((r) => `${r.letter} ${r.min}%`).join(' · ')}
          </p>
        ) : null}
      </section>
      {cats.length > 0 && (
        <section className="card" aria-labelledby="h-cats">
          <h2 id="h-cats" style={{ fontSize: '1.3rem' }}>
            Categories
          </h2>
          <ul className="list">
            {cats.map((c) => {
              const p = catPct(c.id);
              return (
                <li key={c.id} className="list-row compact">
                  <span className="grow">
                    {c.name}
                    <span className="small muted" style={{ display: 'block' }}>
                      {[method === 'weighted' && c.weight != null ? `${c.weight}% of grade` : null, c.dropLowest ? `drops lowest ${c.dropLowest}` : null].filter(Boolean).join(' · ') || ' '}
                    </span>
                  </span>
                  <strong>{p != null ? `${p}%${policy?.scale.length ? ` · ${letterFor(p, policy.scale)}` : ''}` : '—'}</strong>
                </li>
              );
            })}
          </ul>
          {method === 'weighted' && Math.abs(total - 100) > 0.5 && <p className="small warn-text">Category weights add up to {total}%, not 100%.</p>}
        </section>
      )}
      <section className="card" aria-labelledby="h-grade-list">
        <h2 id="h-grade-list" style={{ fontSize: '1.3rem' }}>
          Recorded grades
        </h2>
        {grades.length === 0 ? (
          <p className="muted">No grades recorded yet.</p>
        ) : (
          <ul className="list">
            {grades.map((g) => (
              <li key={g.id} className="list-row compact">
                <span className="grow">
                  {g.label}
                  <span className="small muted" style={{ display: 'block' }}>
                    {[cats.find((c) => c.id === g.categoryId)?.name, g.gradedAt ? fmtDate(g.gradedAt) : null].filter(Boolean).join(' · ') || ' '}
                  </span>
                </span>
                {g.extraCredit === 1 && <Badge tone="gold">Extra credit</Badge>}
                {g.isProjection === 1 && <Badge tone="neutral">What-if</Badge>}
                <strong>
                  {g.outcome ? g.outcome.replace(/_/g, ' ') : g.pointsEarned != null ? `${g.pointsEarned}${g.pointsPossible ? ` / ${g.pointsPossible}` : ''}` : '—'}
                </strong>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/* ───────────────────────── Syllabus ───────────────────────── */

function SyllabusTab({ course }: { course: Course }) {
  const { data, open } = useCourseUI();
  const policy = data.policies.find((p) => p.courseId === course.id);
  const imports = data.imports.filter((i) => i.courseId === course.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'syllabus', courseId: course.id })}>
          <FileUp size={18} aria-hidden /> Import from a syllabus
        </Button>
      </div>
      <p className="small muted">The syllabus is read on this device. You review everything before it is added, and importing the same syllabus again never creates duplicates.</p>
      <DocumentLibrary courseId={course.id} kinds={['syllabus']} addKind="syllabus" emptyText="No syllabus saved yet." />
      {(policy?.latePolicy || policy?.attendancePolicy || policy?.extraCreditNotes) && (
        <section className="card" aria-labelledby="h-policies">
          <h2 id="h-policies" style={{ fontSize: '1.3rem' }}>
            Course policies
          </h2>
          {policy.attendancePolicy && (
            <p>
              <strong>Attendance:</strong> {policy.attendancePolicy}
            </p>
          )}
          {policy.latePolicy && (
            <p>
              <strong>Late work:</strong> {policy.latePolicy}
            </p>
          )}
          {policy.extraCreditNotes && (
            <p>
              <strong>Extra credit:</strong> {policy.extraCreditNotes}
            </p>
          )}
        </section>
      )}
      {imports.length > 0 && (
        <Collapsible id={`syl-history-${course.id}`} title="Import history" level={2} defaultOpen={false}>
          <ul className="list">
            {imports.map((i) => (
              <li key={i.id} className="list-row compact">
                <span className="grow">
                  {fmtDate(i.createdAt.slice(0, 10))} · {i.fileName ?? 'Syllabus'}
                  <span className="small muted" style={{ display: 'block' }}>
                    {Object.entries(i.created)
                      .filter(([, n]) => n)
                      .map(([t, n]) => `${n} ${t === 'gradingCategories' ? 'categories' : t}`)
                      .join(', ') || 'Nothing new'}
                    {i.skippedDuplicates ? ` · ${i.skippedDuplicates} duplicates skipped` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Collapsible>
      )}
    </>
  );
}

/* ───────────────────────── Instructor ───────────────────────── */

function InstructorTab({ course }: { course: Course }) {
  const { data, open } = useCourseUI();
  const i = data.instructors.find((x) => x.id === course.instructorId);
  if (!i)
    return (
      <Empty action={<Button variant="primary" onClick={() => open({ kind: 'courseDetails', id: course.id })}>Choose or add an instructor</Button>}>
        No instructor linked to this course yet. People you add are kept in one directory and reused across courses.
      </Empty>
    );
  const others = data.courses.filter((c) => c.instructorId === i.id && c.id !== course.id);
  return (
    <section className="card" aria-labelledby="h-instructor">
      <div className="card-title-row">
        <h2 id="h-instructor" style={{ fontSize: '1.4rem' }}>
          {i.name}
        </h2>
        <Button size="sm" variant="secondary" onClick={() => open({ kind: 'instructor', id: i.id })}>
          <Pencil size={16} aria-hidden /> Edit
        </Button>
      </div>
      {i.title && <p className="muted">{i.title}</p>}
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
          <dt>Office</dt>
          <dd>{i.officeLocation || '—'}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{i.phone || '—'}</dd>
        </div>
        <div>
          <dt>Best way to reach</dt>
          <dd>{i.preferredContact ? labelOf(CONTACT_PREFS, i.preferredContact) : '—'}</dd>
        </div>
      </dl>
      {i.links?.length ? (
        <ul className="inline-list">
          {i.links.map((l) => (
            <li key={l.url}>
              <ExtLink href={l.url}>{l.label}</ExtLink>
            </li>
          ))}
        </ul>
      ) : null}
      {i.notes && <p className="small">{i.notes}</p>}
      {others.length > 0 && (
        <p className="small">
          <strong>Also teaches:</strong>{' '}
          {others.map((c, k) => (
            <span key={c.id}>
              {k > 0 && ', '}
              <CourseTitleLink course={c} />
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
