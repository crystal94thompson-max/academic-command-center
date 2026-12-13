import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  GraduationCap,
  ListChecks,
  Lock,
  NotebookPen,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Timer,
  Upload,
  Waves,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { pauseRoutine, rescheduleRoutine, resumeRoutine, startFocus, toggleRoutineStep, toggleStep } from '../../db/actions';
import { deadlineInfo, isInbox, kindLabel } from '../../lib/assignments';
import { DeadlineBadge } from '../assignments/bits';
import { useAssignmentPanel } from '../assignments/PanelProvider';
import { InstantCheck } from '../assignments/fields';
import type { AssignmentWindow, WidgetId } from '../../db/schema';
import { addDays, assignmentProgress, dateKey, formatMinutes, goalProgress, gradableItems, gradingWeight, isDone, isOverdue, parseDateKey, remainingWork, type DayItem, type Load, type PriorityItem } from '../../lib/academics';
import { formatDate, formatTime, relativeDay } from '../../lib/format';
import { timing, unitName } from '../../lib/courses';
import { Link } from 'react-router-dom';
import { usePreferences } from '../../state/PreferencesContext';
import { Badge, Button, Collapsible, Notice, ProgressBar, Segmented, Tile } from '../ui';
import { STATUS_LABEL, useDashboard, type ModalSpec } from './context';
import { useLearningData } from '../../hooks/useLearningData';
import { useNow } from '../../hooks/useCalendarData';
import { isSolid } from '../../lib/learning';
import { RecommendationList } from '../study/Learn';

export const WIDGET_TITLES: Record<WidgetId, string> = {
  priorities: 'Today’s priorities',
  schedule: 'Today’s schedule',
  assignments: 'Upcoming assignments',
  overview: 'Academic overview',
  courses: 'Your courses',
  quickActions: 'Quick actions',
  week: 'This week',
  forecast: 'Workload outlook',
  routines: 'Routines',
  learning: 'Study next',
};

/* ───────────────────────── Shared bits ───────────────────────── */

function CourseTag({ courseId }: { courseId?: string | null }) {
  const { model } = useDashboard();
  const c = courseId ? model.courseById.get(courseId) : undefined;
  if (!c) return null;
  return (
    <span className="course-tag">
      <span className="swatch" style={{ background: c.color }} aria-hidden />
      {c.code}
    </span>
  );
}

function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p className="muted">{children}</p>
      {action}
    </div>
  );
}

function AddButton({ spec, children }: { spec: ModalSpec; children: ReactNode }) {
  const { open } = useDashboard();
  return (
    <Button size="sm" variant="secondary" onClick={() => open(spec)}>
      <Plus size={16} aria-hidden /> {children}
    </Button>
  );
}

const when = (iso: string, fmt: '12h' | '24h') => `${formatDate(iso)}, ${formatTime(iso, fmt)}`;

/* ───────────────────────── 1. Academic overview ───────────────────────── */

export function OverviewWidget() {
  const { model } = useDashboard();
  const { now } = model;
  const open = model.assignments.filter((a) => !isDone(a));
  const upcoming = open.filter((a) => a.dueAt && new Date(a.dueAt) >= now).length;
  const overdue = open.filter((a) => isOverdue(a, now)).length;
  const completed = model.assignments.filter((a) => isDone(a) && a.status !== 'skipped').length;
  const exams = model.exams.filter((e) => e.status === 'upcoming' && e.startsAt && new Date(e.startsAt) >= now).length;
  const total = model.assignments.filter((a) => a.status !== 'excused' && a.status !== 'skipped').length + model.exams.filter((e) => e.status !== 'cancelled').length;
  const doneAll = completed + model.exams.filter((e) => e.status === 'completed').length;
  const term = model.currentTerms[0];
  const termPct = term ? timing(term, now)?.percent ?? null : null;

  if (!model.courses.length)
    return <Empty action={<AddButton spec={{ kind: 'course' }}>Add a course</AddButton>}>{model.filtered ? 'No active courses match these filters.' : 'Your overview fills in as you add courses and coursework.'}</Empty>;

  return (
    <div className="stack-sm">
      <div className="tiles">
        <Tile value={<span className="tile-text">{model.currentTerms.length ? model.currentTerms.map((t) => t.name).join(' · ') : 'None set'}</span>} label="Current term" />
        <Tile value={model.courses.length} label="Active courses" />
        <Tile value={upcoming} label="Upcoming assignments" />
        <Tile value={overdue} label={overdue ? 'Past due — still doable' : 'Past due'} />
        <Tile value={completed} label="Completed" />
        <Tile value={exams} label="Upcoming exams" />
        <Tile value={formatMinutes(model.week.actualMinutes)} label="Studied this week (logged)" />
      </div>
      <div className="grid grid-2" style={{ gap: 16 }}>
        <div>
          <h3 className="h-sm">Academic progress</h3>
          <p className="small muted">{total ? `${doneAll} of ${total} recorded items finished` : 'No coursework recorded yet'}</p>
          <ProgressBar label="Coursework finished" value={doneAll} max={Math.max(total, 1)} />
          {termPct != null && (
            <>
              <p className="small muted" style={{ marginTop: 10 }}>
                {term!.name}: {termPct}% of the term has passed
              </p>
              <ProgressBar label="Term elapsed" value={termPct} tone="sage" />
            </>
          )}
        </div>
        <div>
          <h3 className="h-sm">Current grades</h3>
          <ul className="list">
            {model.courses.map((c) => {
              const g = model.gradeByCourse.get(c.id)!;
              return (
                <li key={c.id} className="list-row compact">
                  <span className="grow">
                    <CourseTag courseId={c.id} /> <span className="small">{c.title}</span>
                  </span>
                  <strong>{g.percent != null ? `${g.percent}%${g.letter ? ` · ${g.letter}` : ''}` : <span className="small muted">No grades yet</span>}</strong>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── 2. Priorities ───────────────────────── */

function PriorityMeta({ p }: { p: PriorityItem }) {
  const { prefs } = usePreferences();
  return (
    <span className="small muted meta-line">
      <CourseTag courseId={p.courseId} />
      {p.due && <span>{p.kind === 'exam' ? 'Exam' : 'Due'} {relativeDay(p.due)} · {when(p.due, prefs.timeFormat)}</span>}
      <span>{p.remaining.minutes != null ? `${formatMinutes(p.remaining.minutes)}${p.remaining.partial ? '+' : ''} left (estimate)` : 'No time estimate'}</span>
    </span>
  );
}

export function PrioritiesWidget() {
  const { model, open } = useDashboard();
  const { prefs, update } = usePreferences();
  const items = model.priorities;
  const overridden = prefs.dashboard.priorityOverride?.date === model.today;
  const setOrder = (order: string[]) => update({ dashboard: { ...prefs.dashboard, priorityOverride: { date: model.today, order } } });
  const move = (i: number, dir: -1 | 1) => {
    const keys = items.map((x) => x.key);
    const j = i + dir;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys);
  };

  if (!items.length)
    return (
      <Empty action={<AddButton spec={{ kind: 'assignment' }}>Add an assignment</AddButton>}>
        Nothing open right now. When you add assignments or exams, the most useful next step shows here.
      </Empty>
    );

  const [primary, ...rest] = items;
  const secondary = rest.slice(0, 3);
  const showReasons = prefs.interfaceMode !== 'simple';
  const focusTarget = (p: PriorityItem) => ({ key: p.key, title: p.title, courseId: p.courseId, assignmentId: p.kind === 'assignment' ? p.refId : null, examId: p.kind === 'exam' ? p.refId : null });

  return (
    <div className="stack-sm">
      <div className="primary-priority">
        <p className="eyebrow">{overridden && primary.pinned ? 'Your main focus' : 'Suggested main focus'}</p>
        <h3 className="priority-title">{primary.title}</h3>
        <PriorityMeta p={primary} />
        {primary.progress != null && (
          <div style={{ maxWidth: 380, marginTop: 10 }}>
            <ProgressBar label={`${primary.title} progress`} value={primary.progress} />
            <span className="small muted">{primary.progress}% done</span>
          </div>
        )}
        {showReasons && (
          <ul className="reasons small" aria-label="Why this is suggested">
            {primary.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        <div className="form-actions">
          <Button variant="primary" onClick={() => startFocus(focusTarget(primary))}>
            <Timer size={18} aria-hidden /> Start focus session
          </Button>
          {primary.kind === 'assignment' ? (
            <Button onClick={() => open({ kind: 'editAssignment', id: primary.refId })}>Open</Button>
          ) : (
            <Button onClick={() => open({ kind: 'scheduleStudy', examId: primary.refId })}>Schedule study time</Button>
          )}
          {secondary.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => move(0, 1)}>
              <ArrowDown size={16} aria-hidden /> Not now<span className="visually-hidden"> — move {primary.title} down</span>
            </Button>
          )}
        </div>
      </div>

      {prefs.interfaceMode !== 'simple' && secondary.length > 0 && (
        <>
          <h3 className="h-sm">Then, if there is time</h3>
          <ol className="list secondary-list">
            {secondary.map((p, idx) => (
              <li key={p.key} className="list-row">
                <span className="grow">
                  <strong>{p.title}</strong>
                  <PriorityMeta p={p} />
                  {prefs.interfaceMode === 'detailed' && <span className="small muted" style={{ display: 'block' }}>{p.reasons.join(' · ')}</span>}
                </span>
                <span className="row-actions">
                  <Button size="sm" variant="ghost" aria-label={`Move ${p.title} up`} onClick={() => move(idx + 1, -1)}>
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Move ${p.title} down`} onClick={() => move(idx + 1, 1)} disabled={idx + 2 >= items.length}>
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setOrder([p.key, ...items.map((x) => x.key).filter((k) => k !== p.key)])}>
                    Make main focus
                  </Button>
                </span>
              </li>
            ))}
          </ol>
          {items.length > 4 && <p className="small muted">{items.length - 4} more open items are waiting their turn.</p>}
        </>
      )}
      {overridden && (
        <p className="small muted">
          You set today’s order.{' '}
          <button type="button" className="link-btn" onClick={() => update({ dashboard: { ...prefs.dashboard, priorityOverride: null } })}>
            Go back to the suggested order
          </button>
        </p>
      )}
    </div>
  );
}

/* ───────────────────────── 3. Today's schedule ───────────────────────── */

const KIND_LABEL: Record<DayItem['kind'], string> = {
  class: 'Class',
  clinical: 'Clinical',
  work: 'Work',
  military: 'Military',
  study: 'Study',
  assignment_work: 'Assignment work',
  exam: 'Exam',
  personal: 'Personal',
  exercise: 'Exercise',
  rest: 'Rest',
  event: 'Event',
  deadline: 'Deadline',
};

type Row = { type: 'item'; item: DayItem } | { type: 'open'; start: Date; end: Date };

export function ScheduleWidget() {
  const { model, open } = useDashboard();
  const { prefs, update } = usePreferences();
  const day = prefs.dashboard.scheduleDay;
  const plan = day === 'today' ? model.todayPlan : model.tomorrowPlan;
  const fmt = (d: Date) => formatTime(d.toISOString(), prefs.timeFormat);
  const rows: Row[] = [...plan.items.map((item) => ({ type: 'item' as const, item }))];
  if (prefs.interfaceMode !== 'simple') rows.push(...plan.openBlocks.map((b) => ({ type: 'open' as const, ...b })));
  rows.sort((a, b) => {
    const ad = a.type === 'item' && a.item.allDay ? 0 : 1;
    const bd = b.type === 'item' && b.item.allDay ? 0 : 1;
    return ad - bd || (a.type === 'item' ? a.item.start : a.start).getTime() - (b.type === 'item' ? b.item.start : b.start).getTime();
  });
  const st = model.studyTime;

  return (
    <div className="stack-sm">
      <div className="widget-toolbar">
        <Segmented
          legend="Show"
          name="scheduleDay"
          value={day}
          onChange={(v) => update({ dashboard: { ...prefs.dashboard, scheduleDay: v } })}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'tomorrow', label: 'Tomorrow' },
          ]}
        />
        <p className="small muted">
          Open study time{day === 'today' ? ' left today' : ''}: <strong>{formatMinutes(plan.availableMinutes)}</strong> · Study planned: <strong>{formatMinutes(plan.plannedStudyMinutes)}</strong>
        </p>
        <p className="small">
          <Link to={`/calendar?view=day&date=${dateKey(day === 'today' ? model.now : addDays(model.now, 1))}`}>Open in calendar</Link> · <Link to="/schedule?tab=today">Daily planner</Link>
        </p>
      </div>

      {plan.conflicts.map((c) => (
        <Notice key={`${c.a.id}-${c.b.id}`} tone="rose">
          <strong>{c.a.title}</strong> and <strong>{c.b.title}</strong> overlap by {formatMinutes(c.overlapMinutes)}. Nothing was changed — you decide what works.
        </Notice>
      ))}
      {day === 'today' && st.short && (
        <Notice tone="gold">
          Work due by tomorrow night is estimated at {formatMinutes(st.neededMinutes)}, and you have about {formatMinutes(st.availableMinutes)} of open time today and tomorrow. It may help to
          trim, ask for help, or contact your instructor early.
        </Notice>
      )}
      {day === 'today' && st.unestimatedSoon > 0 && (
        <p className="small muted">
          {st.unestimatedSoon} item{st.unestimatedSoon === 1 ? '' : 's'} due by tomorrow {st.unestimatedSoon === 1 ? 'has' : 'have'} no time estimate, so {st.unestimatedSoon === 1 ? 'it is' : 'they are'} not in the study-time check.
        </p>
      )}

      {rows.length === 0 ? (
        <Empty action={<AddButton spec={{ kind: 'event' }}>Add an event</AddButton>}>Nothing on the schedule {day === 'today' ? 'today' : 'tomorrow'}.</Empty>
      ) : (
        <ol className="timeline">
          {rows.map((r) =>
            r.type === 'open' ? (
              <li key={`open-${r.start.getTime()}`} className="tl-row tl-open">
                <span className="tl-time">{fmt(r.start)}</span>
                <span className="tl-body">
                  <span className="muted">Open time · {formatMinutes(Math.round((r.end.getTime() - r.start.getTime()) / 60000))}</span>
                  <button type="button" className="link-btn small" onClick={() => open({ kind: 'scheduleStudy', start: r.start.toISOString() })}>
                    Plan study here
                  </button>
                </span>
              </li>
            ) : (
              <li key={r.item.id} className={`tl-row ${r.item.cancelled ? 'tl-cancelled' : ''} ${r.item.fixed ? 'tl-fixed' : 'tl-flex'}`}>
                <span className="tl-time">
                  {r.item.allDay ? 'All day' : fmt(r.item.start)}
                  {r.item.end && !r.item.allDay && <span className="tl-end">{fmt(r.item.end)}</span>}
                </span>
                <span className="tl-body">
                  <span className="tl-title">
                    {r.item.kind === 'deadline' ? `Due: ${r.item.title}` : r.item.title}
                  </span>
                  <span className="meta-line small">
                    <Badge tone={r.item.kind === 'exam' || r.item.kind === 'deadline' ? 'gold' : r.item.kind === 'rest' || r.item.kind === 'exercise' ? 'sage' : 'neutral'}>{KIND_LABEL[r.item.kind]}</Badge>
                    {r.item.kind !== 'deadline' &&
                      (r.item.fixed ? (
                        <span className="fixity">
                          <Lock size={13} aria-hidden /> Fixed
                        </span>
                      ) : (
                        <span className="fixity flex">
                          <Waves size={13} aria-hidden /> Flexible
                        </span>
                      ))}
                    {r.item.changed && <span className="muted">{r.item.changed}</span>}
                  </span>
                </span>
              </li>
            ),
          )}
        </ol>
      )}
    </div>
  );
}

/* ───────────────────────── 4. Upcoming assignments ───────────────────────── */

const WINDOWS: { value: AssignmentWindow; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: '7 days' },
  { value: 'twoWeeks', label: '14 days' },
  { value: 'overdue', label: 'Past due' },
];

export function AssignmentsWidget() {
  const { model, open } = useDashboard();
  const { prefs, update } = usePreferences();
  const win = prefs.dashboard.assignmentWindow;
  const now = model.now;
  const endToday = addDays(parseDateKey(model.today), 1);
  const items = gradableItems(model.assignments, model.exams);
  const list = model.assignments
    .filter((a) => !isDone(a) && a.dueAt)
    .filter((a) => {
      const d = new Date(a.dueAt!);
      if (win === 'overdue') return d < now;
      if (d < now) return false;
      if (win === 'today') return d < endToday;
      return d < addDays(now, win === 'week' ? 7 : 14);
    })
    .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!));
  const counts = { overdue: model.assignments.filter((a) => isOverdue(a, now)).length };
  const undated = model.assignments.filter((a) => !isDone(a) && !a.dueAt).length;
  const inbox = model.raw.assignments.filter((a) => a.archived === 0 && !isDone(a) && isInbox(a)).length;

  return (
    <div className="stack-sm">
      <Segmented
        legend="Due"
        name="assignmentWindow"
        value={win}
        onChange={(v) => update({ dashboard: { ...prefs.dashboard, assignmentWindow: v } })}
        options={WINDOWS.map((w) => (w.value === 'overdue' && counts.overdue ? { ...w, label: `Past due (${counts.overdue})` } : w))}
      />
      {list.length === 0 ? (
        <Empty action={model.courses.length ? <AddButton spec={{ kind: 'assignment' }}>Add an assignment</AddButton> : <AddButton spec={{ kind: 'course' }}>Add a course</AddButton>}>
          {win === 'overdue' ? 'Nothing past due. Nicely kept.' : win === 'today' ? 'Nothing due today.' : `Nothing due in the next ${win === 'week' ? '7' : '14'} days.`}
        </Empty>
      ) : (
        <ul className="list assignment-list">
          {list.map((a) => {
            const pct = assignmentProgress(a, model.steps);
            const rem = remainingWork(a, model.steps);
            const weight = gradingWeight({ id: a.id, courseId: a.courseId, categoryId: a.categoryId, pointsPossible: a.pointsPossible }, model.categories, items);
            return (
              <li key={a.id} className="list-row assignment-row">
                <div className="grow">
                  <strong>{a.title}</strong> <DeadlineBadge info={deadlineInfo(a, now, prefs.weekStartsOn)} />
                  <span className="meta-line small muted">
                    <CourseTag courseId={a.courseId} />
                    <span>
                      {when(a.dueAt!, prefs.timeFormat)} · {relativeDay(a.dueAt!)}
                    </span>
                    <span>{kindLabel(a.kind)}</span>
                  </span>
                  <dl className="facts small">
                    <div>
                      <dt>Status</dt>
                      <dd>{STATUS_LABEL[a.status]}</dd>
                    </div>
                    <div>
                      <dt>Progress</dt>
                      <dd>
                        {pct != null ? (
                          <span className="inline-progress">
                            <ProgressBar label={`${a.title} progress`} value={pct} /> {pct}%
                          </span>
                        ) : (
                          'Not tracked'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Work left</dt>
                      <dd>{rem.minutes != null ? `${formatMinutes(rem.minutes)}${rem.partial ? '+' : ''}` : 'No estimate'}</dd>
                    </div>
                    <div>
                      <dt>Grade weight</dt>
                      <dd>{weight != null ? `${weight}%` : 'Unknown'}</dd>
                    </div>
                  </dl>
                </div>
                <span className="row-actions">
                  <Button size="sm" onClick={() => open({ kind: 'editAssignment', id: a.id })} aria-label={`Open ${a.title}`}>
                    Open
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => open({ kind: 'progress', assignmentId: a.id })} aria-label={`Update progress on ${a.title}`}>
                    Update
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {undated > 0 && <p className="small muted">{undated} open assignment{undated === 1 ? ' has' : 's have'} no due date and {undated === 1 ? 'is' : 'are'} not shown here.</p>}
      {inbox > 0 && (
        <Notice tone="gold">
          {inbox} quick-added item{inbox === 1 ? ' is' : 's are'} waiting in your Assignment Inbox.{' '}
          <Link to="/assignments" onClick={() => update({ assignmentsUI: { ...prefs.assignmentsUI, view: 'inbox' } })}>
            Sort the inbox
          </Link>
        </Notice>
      )}
      <p className="small">
        <Link to="/assignments">All assignments, calendar and board</Link>
      </p>
    </div>
  );
}

/* ───────────────────────── 5. Course cards ───────────────────────── */

export function CoursesWidget() {
  const { model, open } = useDashboard();
  const { prefs } = usePreferences();
  if (!model.courses.length)
    return <Empty action={<AddButton spec={{ kind: 'course' }}>Add a course</AddButton>}>{model.filtered ? 'No active courses match these filters.' : 'No active courses yet.'}</Empty>;
  return (
    <div className="course-grid">
      {model.courses.map((c) => {
        const instructor = model.raw.instructors.find((i) => i.id === c.instructorId);
        const grade = model.gradeByCourse.get(c.id)!;
        const prog = model.progressByCourse.get(c.id)!;
        const open_ = model.assignments.filter((a) => a.courseId === c.id && !isDone(a));
        const next = open_.filter((a) => a.dueAt && new Date(a.dueAt) >= model.now).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))[0];
        let est = 0;
        let unknown = 0;
        for (const a of open_) {
          const r = remainingWork(a, model.steps);
          if (r.minutes == null) unknown++;
          else est += r.minutes;
        }
        return (
          <Collapsible
            key={c.id}
            id={`course-${c.id}`}
            level={3}
            title={`${c.code} · ${c.title}`}
            className="course-card"
            lead={<span className="course-dot" style={{ background: c.color ?? 'var(--rose)' }} aria-hidden />}
          >
            <dl className="facts">
              <div>
                <dt>Instructor</dt>
                <dd>{instructor?.name ?? 'Not added'}</dd>
              </div>
              <div>
                <dt>Current grade</dt>
                <dd>{grade.percent != null ? `${grade.percent}%${grade.letter ? ` · ${grade.letter}` : ''}` : 'No grades yet'}</dd>
              </div>
              <div>
                <dt>Now in</dt>
                <dd>{model.unitByCourse.get(c.id)?.unit ? unitName(c, model.unitByCourse.get(c.id)!.unit!) : c.currentUnit || (prog.week ? `Week ${prog.week.n} of ${prog.week.of}` : '—')}</dd>
              </div>
              <div>
                <dt>Next assignment</dt>
                <dd>{next ? `${next.title} · ${relativeDay(next.dueAt!)}` : 'Nothing scheduled'}</dd>
              </div>
              <div>
                <dt>Remaining coursework</dt>
                <dd>
                  {open_.length} open{est > 0 ? ` · about ${formatMinutes(est)}` : ''}
                  {unknown > 0 ? ` · ${unknown} without estimates` : ''}
                </dd>
              </div>
            </dl>
            <div style={{ marginTop: 12 }}>
              <span className="small muted">{prog.percent != null ? `${prog.percent}% of recorded coursework finished` : 'No coursework recorded yet'}</span>
              <ProgressBar label={`${c.code} coursework finished`} value={prog.percent ?? 0} />
              {prefs.interfaceMode === 'detailed' && prog.timePercent != null && <span className="small muted">{prog.timePercent}% of the course dates have passed</span>}
            </div>
            <div className="form-actions">
              <Link className="btn btn-ghost btn-sm" to={`/courses/${c.id}`} aria-label={`Open course ${c.code || c.title}`}>
                <BookOpen size={16} aria-hidden /> Open course
              </Link>
              <Button size="sm" variant="ghost" onClick={() => open({ kind: 'courseLook', id: c.id })} aria-label={`Colour & unit for ${c.code}`}>
                <Palette size={16} aria-hidden /> Colour & unit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => open({ kind: 'assignment', courseId: c.id })} aria-label={`Add assignment to ${c.code}`}>
                <Plus size={16} aria-hidden /> Assignment
              </Button>
            </div>
          </Collapsible>
        );
      })}
    </div>
  );
}

/* ───────────────────────── 6. Quick actions ───────────────────────── */

export const QUICK_ACTIONS: { spec: ModalSpec; label: string; icon: typeof Plus }[] = [
  { spec: { kind: 'assignment' }, label: 'Add assignment', icon: Plus },
  { spec: { kind: 'event' }, label: 'Add calendar event', icon: CalendarPlus },
  { spec: { kind: 'grade' }, label: 'Record grade', icon: GraduationCap },
  { spec: { kind: 'study' }, label: 'Start study session', icon: Timer },
  { spec: { kind: 'notes' }, label: 'Add class notes', icon: NotebookPen },
  { spec: { kind: 'progress' }, label: 'Update assignment progress', icon: ListChecks },
  { spec: { kind: 'scheduleStudy' }, label: 'Schedule study time', icon: CalendarClock },
  { spec: { kind: 'upload' }, label: 'Upload academic document', icon: Upload },
  { spec: { kind: 'course' }, label: 'Add course', icon: BookOpen },
];

export function QuickActionsWidget() {
  const { open } = useDashboard();
  return (
    <div className="quick-grid">
      {QUICK_ACTIONS.map((q) => (
        <button key={q.label} type="button" className="quick-btn" onClick={() => open(q.spec)}>
          <q.icon size={20} aria-hidden />
          <span>{q.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────── 7. This week ───────────────────────── */

export function WeekWidget() {
  const { model } = useDashboard();
  const w = model.week;
  const total = w.completed + w.remaining;
  const studyMax = Math.max(w.plannedMinutes, w.actualMinutes, 1);
  return (
    <div className="grid grid-2">
      <div className="stack-sm">
        <div>
          <div className="bar-label">
            <span>Assignments completed</span>
            <strong>
              {w.completed} of {total}
            </strong>
          </div>
          <ProgressBar label="Assignments completed this week" value={w.completed} max={Math.max(total, 1)} tone="sage" />
          <span className="small muted">{w.remaining} still to do this week</span>
        </div>
        <div>
          <div className="bar-label">
            <span>Study time planned</span>
            <strong>{formatMinutes(w.plannedMinutes)}</strong>
          </div>
          <div className="progress progress-planned" role="img" aria-label={`Planned study ${formatMinutes(w.plannedMinutes)}`}>
            <span style={{ width: `${(w.plannedMinutes / studyMax) * 100}%` }} />
          </div>
          <div className="bar-label" style={{ marginTop: 8 }}>
            <span>Study time actually logged</span>
            <strong>{formatMinutes(w.actualMinutes)}</strong>
          </div>
          <ProgressBar label="Actual study logged this week" value={w.actualMinutes} max={studyMax} />
        </div>
        <p className="small muted">
          {w.upcomingDeadlines} deadline{w.upcomingDeadlines === 1 ? '' : 's'} and {w.examsThisWeek} exam{w.examsThisWeek === 1 ? '' : 's'} left this week.
        </p>
      </div>
      <div className="stack-sm">
        <h3 className="h-sm">Course progress</h3>
        {model.courses.length === 0 && <p className="small muted">No active courses.</p>}
        {model.courses.map((c) => {
          const p = model.progressByCourse.get(c.id)!;
          return (
            <div key={c.id}>
              <div className="bar-label">
                <CourseTag courseId={c.id} />
                <span className="small">{p.total ? `${p.done}/${p.total}` : '—'}</span>
              </div>
              <ProgressBar label={`${c.code} progress`} value={p.percent ?? 0} />
            </div>
          );
        })}
        <h3 className="h-sm" style={{ marginTop: 8 }}>Goals</h3>
        {model.goals.length === 0 ? (
          <p className="small muted">No active goals. Goals you add in Academic Goals show here.</p>
        ) : (
          model.goals.map((g) => {
            const p = goalProgress(g);
            return (
              <div key={g.id}>
                <div className="bar-label">
                  <span className="small">{g.title}</span>
                  <span className="small muted">{p != null ? `${g.currentValue} / ${g.targetValue}${g.measure ? ` ${g.measure}` : ''}` : 'No measure set'}</span>
                </div>
                {p != null && <ProgressBar label={`${g.title} progress`} value={p} tone="sage" />}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── 8. Workload outlook ───────────────────────── */

const LOAD_TEXT: Record<Load, { label: string; tone: 'sage' | 'gold' | 'rose' | 'neutral' }> = {
  none: { label: 'Nothing due', tone: 'neutral' },
  light: { label: 'Light', tone: 'sage' },
  moderate: { label: 'Moderate', tone: 'sage' },
  heavy: { label: 'Heavy', tone: 'gold' },
  over: { label: 'More than your open time', tone: 'rose' },
  unknown: { label: 'Needs time estimates', tone: 'neutral' },
};

export function ForecastWidget() {
  const { model } = useDashboard();
  const { prefs } = usePreferences();
  const [thisWeek, ...later] = model.outlook.weeks;
  return (
    <div className="stack-sm">
      <div className="tiles">
        <Tile value={formatMinutes(thisWeek.estimatedMinutes)} label="Estimated work left this week" />
        <Tile value={formatMinutes(thisWeek.availableMinutes)} label="Open study time left this week" />
        <Tile value={formatMinutes(model.week.actualMinutes)} label="Actually studied (logged)" />
      </div>
      <p className="small muted">
        <span className="legend-est" aria-hidden /> Estimates come only from times you entered. <span className="legend-act" aria-hidden /> Actual time comes from finished study sessions.
      </p>
      {thisWeek.unestimated > 0 && (
        <Notice tone="sage">
          {thisWeek.unestimated} assignment{thisWeek.unestimated === 1 ? '' : 's'} due this week {thisWeek.unestimated === 1 ? 'has' : 'have'} no time estimate and {thisWeek.unestimated === 1 ? 'is' : 'are'} not included. Add an estimate when you open {thisWeek.unestimated === 1 ? 'it' : 'them'} for a fuller picture.
        </Notice>
      )}
      {model.outlook.weeks.some((w) => w.load === 'over') && (
        <Notice tone="rose">
          Estimated work is more than your open time in{' '}
          {model.outlook.weeks
            .filter((w) => w.load === 'over')
            .map((w) => (w === thisWeek ? 'this week' : `the week of ${formatDate(w.start.toISOString(), { month: 'short', day: 'numeric' })}`))
            .join(', ')}
          . Starting early or planning study blocks now can ease it.
        </Notice>
      )}

      <h3 className="h-sm">Next four weeks</h3>
      <ul className="list">
        {[thisWeek, ...later].map((w, i) => {
          const pct = w.availableMinutes > 0 ? Math.min(100, Math.round((w.estimatedMinutes / w.availableMinutes) * 100)) : w.estimatedMinutes > 0 ? 100 : 0;
          return (
            <li key={w.start.toISOString()} className="list-row forecast-row">
              <span className="fc-week">{i === 0 ? 'This week' : `Week of ${formatDate(w.start.toISOString(), { month: 'short', day: 'numeric' })}`}</span>
              <span className="grow">
                <span className="progress progress-planned" role="img" aria-label={`Estimated ${formatMinutes(w.estimatedMinutes)} of ${formatMinutes(w.availableMinutes)} open time`}>
                  <span style={{ width: `${pct}%` }} />
                </span>
                <span className="small muted">
                  {formatMinutes(w.estimatedMinutes)} estimated · {formatMinutes(w.availableMinutes)} open · {w.deadlines} due{w.exams ? ` · ${w.exams} exam${w.exams === 1 ? '' : 's'}` : ''}
                  {w.unestimated ? ` · ${w.unestimated} unestimated` : ''}
                </span>
              </span>
              <Badge tone={LOAD_TEXT[w.load].tone}>{LOAD_TEXT[w.load].label}</Badge>
            </li>
          );
        })}
      </ul>

      <h3 className="h-sm">Busy days ahead</h3>
      {model.outlook.busyDays.length === 0 ? (
        <p className="small muted">No especially busy days in the next two weeks.</p>
      ) : (
        <ul className="list">
          {model.outlook.busyDays.map((d) => (
            <li key={dateKey(d.date)} className="list-row compact">
              <span className="grow">{formatDate(d.date.toISOString(), { weekday: 'long', month: 'short', day: 'numeric' })}</span>
              <span className="small muted">
                {d.deadlines ? `${d.deadlines} due` : ''}
                {d.deadlines && d.exams ? ' · ' : ''}
                {d.exams ? `${d.exams} exam${d.exams === 1 ? '' : 's'}` : ''}
                {d.estimatedMinutes ? ` · ${formatMinutes(d.estimatedMinutes)} estimated` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {prefs.interfaceMode === 'detailed' && <p className="small muted">Busy day = two or more deadlines, an exam, or 3 h or more of estimated work due.</p>}
    </div>
  );
}

/* ───────────────────────── 9. Routines ───────────────────────── */

/** Today's academic checklist: assignments due today and steps you set to finish today (or earlier). */
function DueTodayChecklist() {
  const { model } = useDashboard();
  const { openAssignment } = useAssignmentPanel();
  const today = model.today;
  const open = model.assignments.filter((a) => !isDone(a));
  const due = open.filter((a) => a.dueAt && dateKey(new Date(a.dueAt)) === today);
  const byId = new Map(open.map((a) => [a.id, a]));
  const steps = model.steps.filter((s) => s.archived === 0 && s.dueOn && s.dueOn <= today && byId.has(s.assignmentId) && (s.done === 0 || s.doneAt?.slice(0, 10) === today));
  if (!due.length && !steps.length) return null;
  return (
    <section className="routine card" aria-label="Due today">
      <h3 className="h-sm">Due today</h3>
      <ul className="list">
        {due.map((a) => (
          <li key={a.id} className="list-row compact">
            <span className="grow">
              {a.title} <CourseTag courseId={a.courseId} />
            </span>
            <Button size="sm" variant="ghost" onClick={() => openAssignment(a.id)} aria-label={`Open ${a.title}`}>
              Open
            </Button>
          </li>
        ))}
        {steps.map((s) => (
          <li key={s.id} className="list-row compact">
            <label className="check grow">
              <InstantCheck checked={s.done === 1} onToggle={() => toggleStep(s.id)} />
              <span style={s.done ? { textDecoration: 'line-through', color: 'var(--ink-muted)' } : undefined}>
                {s.title} <span className="small muted">· {byId.get(s.assignmentId)!.title}{s.dueOn! < today ? ' (was due earlier)' : ''}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RoutinesWidget() {
  const { model, open } = useDashboard();
  const today = model.today;
  const tomorrow = dateKey(addDays(model.now, 1));
  const active = model.routines.filter((r) => !r.routine.paused);
  const paused = model.routines.filter((r) => r.routine.paused);
  return (
    <div className="stack-sm">
      <DueTodayChecklist />
      {model.routines.length === 0 && <Empty>No routines yet.</Empty>}
      <div className="routine-grid">
        {active.map(({ routine, run, cadence }) => {
          const done = run?.completedStepIds ?? [];
          const doneCount = routine.steps.filter((s) => done.includes(s.id)).length;
          const later = run?.rescheduledTo && run.rescheduledTo > today;
          return (
            <section key={routine.id} className="routine card" aria-label={routine.name}>
              <div className="card-title-row" style={{ marginBottom: 8 }}>
                <h3 className="h-sm">{routine.name}</h3>
                <Badge tone="neutral">{cadence === 'daily' ? 'Today' : `Week of ${formatDate(model.weekStart.toISOString(), { month: 'short', day: 'numeric' })}`}</Badge>
              </div>
              {later ? (
                <div className="stack-sm">
                  <p className="small muted">Moved to {formatDate(run!.rescheduledTo!)}. Your ticks are saved.</p>
                  <Button size="sm" onClick={() => rescheduleRoutine(routine.id, null)}>
                    Bring it back now
                  </Button>
                </div>
              ) : (
                <>
                  <ul className="list">
                    {routine.steps.map((s) => (
                      <li key={s.id} className="list-row compact">
                        <label className="check grow">
                          <input type="checkbox" checked={done.includes(s.id)} onChange={() => toggleRoutineStep(routine.id, s.id)} />
                          <span style={done.includes(s.id) ? { textDecoration: 'line-through', color: 'var(--ink-muted)' } : undefined}>{s.title}</span>
                        </label>
                        {s.minutes ? <span className="small muted">{s.minutes} min</span> : null}
                      </li>
                    ))}
                  </ul>
                  <ProgressBar label={`${routine.name} progress`} value={doneCount} max={Math.max(routine.steps.length, 1)} tone="sage" />
                  <p className="small muted" style={{ marginTop: 6 }}>{run?.status === 'completed' ? (cadence === 'daily' ? 'Done for today.' : 'Done for this week.') : `${doneCount} of ${routine.steps.length} done`}</p>
                </>
              )}
              <div className="form-actions" style={{ marginTop: 8 }}>
                {!later && run?.status !== 'completed' && (
                  <Button size="sm" variant="ghost" onClick={() => rescheduleRoutine(routine.id, cadence === 'daily' ? tomorrow : dateKey(addDays(model.now, 2)))}>
                    <CalendarClock size={16} aria-hidden /> {cadence === 'daily' ? 'Move to tomorrow' : 'Move to later'}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => pauseRoutine(routine.id)} aria-label={`Pause ${routine.name}`}>
                  <Pause size={16} aria-hidden /> Pause
                </Button>
                <Button size="sm" variant="ghost" onClick={() => open({ kind: 'routine', id: routine.id })} aria-label={`Edit ${routine.name}`}>
                  <Pencil size={16} aria-hidden /> Edit
                </Button>
              </div>
            </section>
          );
        })}
      </div>
      {paused.length > 0 && (
        <div>
          <h3 className="h-sm">Paused</h3>
          <ul className="list">
            {paused.map(({ routine }) => (
              <li key={routine.id} className="list-row compact">
                <span className="grow muted">{routine.name} — progress is kept</span>
                <Button size="sm" onClick={() => resumeRoutine(routine.id)} aria-label={`Resume ${routine.name}`}>
                  <Play size={16} aria-hidden /> Resume
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <AddButton spec={{ kind: 'routine' }}>New routine</AddButton>
      </div>
    </div>
  );
}

/* ───────────────────────── Learning (Phase 6) ───────────────────────── */

function LearningWidget() {
  const data = useLearningData();
  const { prefs } = usePreferences();
  const now = useNow();
  if (!data) return null;
  if (!data.concepts.length && !data.questions.length)
    return (
      <Empty action={<Link className="btn btn-secondary btn-sm" to="/study">Open the Study Center</Link>}>
        Build understanding from the foundations up. Add the terms and concepts for a unit, and what to study next will show here.
      </Empty>
    );
  const solid = data.concepts.filter(isSolid).length;
  const open = data.questions.filter((q) => q.status !== 'answered').length;
  return (
    <div className="stack-sm">
      <RecommendationList data={data} limit={prefs.learning.maxRecommendations} now={now} />
      <p className="small muted">
        {solid} of {data.concepts.length} concepts understood or better{open ? ` · ${open} open question${open === 1 ? '' : 's'}` : ''}.{' '}
        <Link to="/study">Study Center</Link>
      </p>
    </div>
  );
}

/* ───────────────────────── Registry ───────────────────────── */

export const WIDGETS: Record<WidgetId, () => ReactNode> = {
  overview: OverviewWidget,
  priorities: PrioritiesWidget,
  schedule: ScheduleWidget,
  assignments: AssignmentsWidget,
  courses: CoursesWidget,
  quickActions: QuickActionsWidget,
  week: WeekWidget,
  forecast: ForecastWidget,
  routines: RoutinesWidget,
  learning: LearningWidget,
};

