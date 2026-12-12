import { AlertTriangle, Inbox, Plus, Repeat, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Board } from '../components/assignments/Board';
import { AssignmentFlags, CourseChip, courseOptions, DeadlineBadge, deadlineOf, PriorityBadge, StageSelect } from '../components/assignments/bits';
import { MonthCalendar } from '../components/assignments/Calendar';
import { useAssignmentModel, type AssignmentModel } from '../components/assignments/model';
import { useAssignmentPanel } from '../components/assignments/PanelProvider';
import { Empty } from '../components/courses/bits';
import { Button, Collapsible, Notice, PageHeader, ProgressBar, SelectInput, Tile } from '../components/ui';
import { setStage } from '../db/assignmentActions';
import type { Assignment, AssignmentFilters, AssignmentKind, AssignmentSort, AssignmentStatus, AssignmentView, PriorityLevel } from '../db/schema';
import { formatMinutes, isDone } from '../lib/academics';
import {
  activeFilterCount,
  ASSIGNMENT_CATEGORIES,
  groupAssignments,
  inView,
  isInbox,
  kindLabel,
  matchesFilters,
  PRIORITY_LEVELS,
  sortAssignments,
  STATUS_LABELS,
} from '../lib/assignments';
import { formatDate, formatTime } from '../lib/format';
import { usePreferences } from '../state/PreferencesContext';
import { useToast } from '../state/Toast';

const VIEWS: { id: AssignmentView; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Due today' },
  { id: 'week', label: 'This week' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Completed' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'course', label: 'By course' },
  { id: 'term', label: 'By semester' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'board', label: 'Board' },
];
const COUNTED: AssignmentView[] = ['today', 'week', 'overdue', 'inbox'];

const SORTS: { value: AssignmentSort; label: string }[] = [
  { value: 'due', label: 'Due date' },
  { value: 'priority', label: 'Priority' },
  { value: 'course', label: 'Course' },
  { value: 'title', label: 'Title' },
  { value: 'added', label: 'Recently added' },
];

const EMPTY: Record<AssignmentView, string> = {
  all: 'No assignments yet. Use Quick add — a title is all you need.',
  today: 'Nothing is due today.',
  week: 'Nothing else is due this week.',
  upcoming: 'Nothing is coming up after this week.',
  overdue: 'Nothing is overdue. Well done.',
  completed: 'Nothing submitted yet. Finished work collects here.',
  inbox: 'Your Assignment Inbox is empty. Quick-added items wait here until they have a course and a due date.',
  course: 'No assignments to group yet.',
  term: 'No assignments to group yet.',
  calendar: '',
  board: '',
};

export default function Assignments() {
  const model = useAssignmentModel();
  const { capture, repeat, openAssignment } = useAssignmentPanel();
  const [params, setParams] = useSearchParams();
  // Links like #/assignments?open=<id> open the panel directly.
  useEffect(() => {
    const id = params.get('open');
    if (id) {
      openAssignment(id);
      params.delete('open');
      setParams(params, { replace: true });
    }
  }, [params, setParams, openAssignment]);
  return (
    <>
      <PageHeader
        eyebrow="Assignments & deadlines"
        title="Assignment Tracker"
        lede="Every assignment in one place: sorted, prioritised with reasons, and broken into small steps."
        action={
          <span className="row-actions">
            <Button variant="primary" onClick={() => capture()}>
              <Plus size={18} aria-hidden /> Add assignment
            </Button>
            <Button onClick={() => repeat()} disabled={!model?.courses.length}>
              <Repeat size={18} aria-hidden /> Repeating assignment
            </Button>
          </span>
        }
      />
      {!model ? <div aria-busy="true" style={{ minHeight: '50vh' }} /> : <Center model={model} />}
    </>
  );
}

function Center({ model }: { model: AssignmentModel }) {
  const { prefs, update } = usePreferences();
  const { openAssignment, capture } = useAssignmentPanel();
  const ui = prefs.assignmentsUI;
  const setUI = (patch: Partial<typeof ui>) => update({ assignmentsUI: { ...ui, ...patch } });
  const setFilter = (patch: Partial<AssignmentFilters>) => setUI({ filters: { ...ui.filters, ...patch } });
  const fctx = { courses: model.courses, priorities: model.priorities };
  const filtered = model.active.filter((a) => matchesFilters(a, ui.filters, fctx));
  const vctx = { now: model.now, weekStartsOn: model.weekStartsOn };
  const inThisView = sortAssignments(filtered.filter((a) => inView(a, ui.view, vctx)), ui.sort, fctx);
  const counts = Object.fromEntries(COUNTED.map((v) => [v, filtered.filter((a) => inView(a, v, vctx)).length]));
  const nFilters = activeFilterCount(ui.filters);

  return (
    <div className="stack">
      <Analytics model={model} />
      {model.warnings.length > 0 && (
        <Notice tone="rose" icon={<AlertTriangle size={18} aria-hidden />}>
          <p>
            <strong>Heavy days ahead.</strong> Consider starting early:
          </p>
          <ul className="feature-list small">
            {model.warnings.map((w) => (
              <li key={w.date}>
                {formatDate(`${w.date}T12:00:00`)}: {w.items.map((i) => `${i.assignment.title} (${i.why})`).join('; ')}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <section className="card assignments-tools" aria-label="Views and filters">
        <div className="view-switch" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className="view-btn" aria-pressed={ui.view === v.id} onClick={() => setUI({ view: v.id })}>
              {v.id === 'inbox' && <Inbox size={15} aria-hidden />}
              {v.label}
              {COUNTED.includes(v.id) && counts[v.id] > 0 && <span className={`count ${v.id === 'overdue' ? 'count-danger' : ''}`}>{counts[v.id]}</span>}
            </button>
          ))}
        </div>
        <Filters model={model} filters={ui.filters} sort={ui.sort} onFilter={setFilter} onSort={(sort) => setUI({ sort })} />
        {nFilters > 0 && (
          <p className="small filter-summary" role="status">
            {nFilters} filter{nFilters === 1 ? '' : 's'} on — {filtered.length} of {model.active.length} assignments shown.
            <Button size="sm" variant="ghost" onClick={() => setFilter({ q: '', courseId: null, termId: null, kind: null, priority: null, status: null })}>
              <X size={14} aria-hidden /> Clear filters
            </Button>
          </p>
        )}
      </section>

      {ui.view === 'board' ? (
        <Board list={filtered} model={model} onOpen={openAssignment} />
      ) : ui.view === 'calendar' ? (
        <MonthCalendar list={filtered} model={model} onOpen={openAssignment} />
      ) : inThisView.length === 0 ? (
        <section className="card" aria-label="Assignments">
          <Empty action={model.active.length === 0 || ui.view === 'all' || ui.view === 'inbox' ? <Button variant="primary" onClick={() => capture()}><Plus size={16} aria-hidden /> Add assignment</Button> : undefined}>
            {nFilters > 0 && model.active.length > 0 ? 'Nothing matches these filters in this view.' : EMPTY[ui.view]}
          </Empty>
        </section>
      ) : ui.view === 'course' || ui.view === 'term' ? (
        groupAssignments(inThisView, ui.view, model.courses, model.terms).map((g) => (
          <Collapsible key={g.key} id={`asg-${ui.view}-${g.key}`} title={g.title} meta={<span className="count">{g.items.filter((a) => !isDone(a)).length} open</span>}>
            <AssignmentList list={g.items} model={model} />
          </Collapsible>
        ))
      ) : (
        <section className="card" aria-label={VIEWS.find((v) => v.id === ui.view)!.label}>
          {ui.view === 'inbox' && <p className="small muted">Give each one a course and a due date (when it has one), then file it.</p>}
          <AssignmentList list={inThisView} model={model} />
        </section>
      )}
    </div>
  );
}

function Filters({ model, filters, sort, onFilter, onSort }: { model: AssignmentModel; filters: AssignmentFilters; sort: AssignmentSort; onFilter: (p: Partial<AssignmentFilters>) => void; onSort: (s: AssignmentSort) => void }) {
  const searchId = useId();
  const [q, setQ] = useState(filters.q);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => setQ(filters.q), [filters.q]);
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const n = activeFilterCount({ ...filters, q: '' });
  return (
    <div className="filters">
      <div className="filters-head">
      <div className="field search-field">
        <label htmlFor={searchId}>Search</label>
        <div className="input-icon">
          <Search size={16} aria-hidden />
          <input
            id={searchId}
            className="input"
            type="search"
            value={q}
            placeholder="Title, course, notes…"
            onChange={(e) => {
              setQ(e.target.value);
              window.clearTimeout(timer.current);
              const v = e.target.value;
              timer.current = window.setTimeout(() => onFilter({ q: v }), 250);
            }}
          />
        </div>
      </div>
      <Button className="filters-toggle" aria-expanded={open} aria-controls={moreId} onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={16} aria-hidden /> Filters & sort{n ? ` (${n})` : ''}
      </Button>
      </div>
      <div id={moreId} className={`filters-more ${open ? 'is-open' : ''}`}>
      <SelectInput label="Course" value={filters.courseId ?? ''} onChange={(v) => onFilter({ courseId: v || null })} emptyLabel="All courses" options={courseOptions(model.courses, model.terms, model.data.schools)} />
      <SelectInput label="Semester" value={filters.termId ?? ''} onChange={(v) => onFilter({ termId: v || null })} emptyLabel="All semesters" options={model.terms.map((t) => ({ value: t.id, label: t.name }))} />
      <SelectInput label="Category" value={filters.kind ?? ''} onChange={(v) => onFilter({ kind: (v || null) as AssignmentKind | null })} emptyLabel="All categories" options={ASSIGNMENT_CATEGORIES} />
      <SelectInput label="Priority" value={filters.priority ?? ''} onChange={(v) => onFilter({ priority: (v || null) as PriorityLevel | null })} emptyLabel="Any priority" options={PRIORITY_LEVELS} />
      <SelectInput label="Stage" value={filters.status ?? ''} onChange={(v) => onFilter({ status: (v || null) as AssignmentStatus | null })} emptyLabel="Any stage" options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))} />
      <SelectInput label="Sort by" value={sort} onChange={(v) => onSort(v as AssignmentSort)} options={SORTS} />
      </div>
    </div>
  );
}

export function AssignmentList({ list, model }: { list: Assignment[]; model: AssignmentModel }) {
  return (
    <ul className="list asg-list">
      {list.map((a) => (
        <AssignmentItem key={a.id} a={a} model={model} />
      ))}
    </ul>
  );
}

function AssignmentItem({ a, model }: { a: Assignment; model: AssignmentModel }) {
  const { prefs } = usePreferences();
  const { openAssignment } = useAssignmentPanel();
  const toast = useToast();
  const course = a.courseId ? model.courseById.get(a.courseId) : undefined;
  const p = model.priorities.get(a.id);
  const dl = deadlineOf(a, model.now, model.weekStartsOn);
  const steps = model.stepsOf(a.id);
  const done = isDone(a);
  const missing = isInbox(a) ? [!a.courseId && 'course', !a.dueAt && 'due date'].filter(Boolean) : [];
  return (
    <li className={`asg-item tone-${dl.tone} ${done ? 'is-done' : ''}`} style={{ borderLeftColor: course?.color ?? 'var(--taupe)' }}>
      <input
        type="checkbox"
        className="step-check"
        checked={done}
        aria-label={done ? `${a.title} is ${STATUS_LABELS[a.status].toLowerCase()}; untick to reopen` : `Mark ${a.title} as submitted`}
        onChange={async () => {
          await setStage(a.id, done ? 'in_progress' : 'submitted');
          toast(done ? `Reopened “${a.title}”.` : `Marked “${a.title}” as submitted.`, done ? undefined : { label: 'Undo', run: () => setStage(a.id, a.status) });
        }}
      />
      <div className="grow asg-main">
        <button type="button" className="link-btn asg-title item-title" onClick={() => openAssignment(a.id)}>
          {a.title}
        </button>
        <div className="badges">
          <CourseChip course={course} />
          <span className="badge badge-neutral">{kindLabel(a.kind)}</span>
          <DeadlineBadge info={dl} />
          {p && !done && <PriorityBadge level={p.level} overridden={p.overridden} />}
          <AssignmentFlags a={a} />
        </div>
        <p className="small muted asg-meta">
          {a.dueAt ? `${formatDate(a.dueAt)}, ${formatTime(a.dueAt, prefs.timeFormat)}` : 'No due date'}
          {!done && p?.remaining.minutes != null && p.remaining.minutes > 0 && ` · about ${formatMinutes(p.remaining.minutes)} left`}
          {steps.length > 0 && ` · ${steps.filter((s) => s.done).length} of ${steps.length} steps`}
          {missing.length > 0 && ` · needs a ${missing.join(' and ')}`}
        </p>
        {!done && p?.progress != null && p.progress > 0 && (
          <div className="inline-progress">
            <ProgressBar value={p.progress} label={`Progress on ${a.title}`} />
            <span className="small">{p.progress}%</span>
          </div>
        )}
      </div>
      <StageSelect a={a} compact onChange={(s) => setStage(a.id, s)} />
    </li>
  );
}

function Analytics({ model }: { model: AssignmentModel }) {
  const s = model.stats;
  const max = Math.max(1, ...s.byCourse.map((c) => c.minutes));
  const pct = (r: number | null) => (r == null ? '—' : `${r}%`);
  const evsa = s.estimateVsActual;
  const courseRows = useMemo(() => s.byCourse.filter((r) => r.open > 0), [s.byCourse]);
  return (
    <>
      <div className="tiles tiles-6" role="group" aria-label="Assignment summary">
        <Tile value={s.active} label="Active" />
        <Tile value={<span className={s.overdue ? 'text-danger' : ''}>{s.overdue}</span>} label="Overdue" />
        <Tile value={s.dueThisWeek} label="Still due this week" />
        <Tile value={s.remaining.minutes ? formatMinutes(s.remaining.minutes) : '—'} label={s.remaining.unestimated ? `Estimated work left (+${s.remaining.unestimated} without an estimate)` : 'Estimated work left'} />
        <Tile value={pct(s.weekly.rate)} label={s.weekly.due ? `Done of ${s.weekly.due} due this week` : 'Weekly completion (nothing due)'} />
        <Tile value={pct(s.onTime.rate)} label={s.onTime.onTime + s.onTime.late ? `On time (${s.onTime.onTime} of ${s.onTime.onTime + s.onTime.late})` : 'On-time rate (nothing submitted yet)'} />
      </div>
      {(courseRows.length > 0 || evsa.count > 0) && (
        <Collapsible id="asg-workload" title="Workload by course" defaultOpen={false} meta={<span className="count">{s.completed} completed</span>}>
          {courseRows.length > 0 && (
            <ul className="list">
              {courseRows.map((r) => {
                const c = r.courseId ? model.courseById.get(r.courseId) : undefined;
                return (
                  <li key={r.courseId ?? 'none'} className="list-row compact workload-row">
                    <span className="workload-name">
                      <CourseChip course={c} />
                    </span>
                    <span className="grow">
                      <ProgressBar value={r.minutes} max={max} label={`Estimated work left for ${c?.code ?? 'unfiled assignments'}`} />
                    </span>
                    <span className="small workload-num">
                      {r.minutes ? formatMinutes(r.minutes) : '—'} · {r.open} open{r.unestimated ? ` (${r.unestimated} unestimated)` : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="small muted mt-3">
            {evsa.count
              ? `Estimated vs actual on ${evsa.count} finished assignment${evsa.count === 1 ? '' : 's'}: you estimated ${formatMinutes(evsa.estimated)} and spent ${formatMinutes(evsa.actual)}.`
              : 'Log time on finished work (or use the study timer) to compare your estimates with the time it really took.'}
          </p>
        </Collapsible>
      )}
    </>
  );
}
