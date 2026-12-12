import { CalendarClock, CheckCircle2, Clock, Focus, Inbox, ListTodo, MoveRight, Plus, SkipForward, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { completeBlock, moveBlock, skipBlock } from '../../db/calendarActions';
import { addDays, dateKey, formatMinutes, isDone, startOfDay } from '../../lib/academics';
import { collectOccurrences, type Occ } from '../../lib/calendar';
import { freeWindows, nextFreeSlot, plannedMinutesFor, windowMinutes } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { useAssignmentPanel } from '../assignments/PanelProvider';
import { useAssignmentModel } from '../assignments/model';
import { CourseChip, DeadlineBadge, deadlineOf } from '../assignments/bits';
import { Button, Card, ConfirmDialog, Notice, Tile } from '../ui';
import { fmtDay, fmtTime, occColor, occTimeLabel, useCalendars } from './bits';
import { useScheduleUI } from './ScheduleUI';

/** ADHD-friendly daily planner: today only, the next step obvious, nothing overwhelming. */
export function DailyPlanner({ data, now }: { data: ScheduleData; now: Date }) {
  const { prefs, update } = usePreferences();
  const ui = useScheduleUI();
  const { openAssignment, capture } = useAssignmentPanel();
  const model = useAssignmentModel();
  const toast = useToast();
  const calendars = useCalendars(data);
  const courses = useMemo(() => new Map(data.courses.map((c) => [c.id, c])), [data.courses]);
  const d0 = startOfDay(now);
  const today = useMemo(() => collectOccurrences(data, d0, addDays(d0, 1), { showDone: true }), [data, d0.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const ahead = useMemo(() => collectOccurrences(data, d0, addDays(d0, 15)), [data, d0.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const [reschedule, setReschedule] = useState<{ occ: Occ; start: Date; end: Date }[] | null>(null);
  const focus = prefs.planning.plannerFocus;
  const setFocus = (on: boolean) => update({ planning: { ...prefs.planning, plannerFocus: on } });

  const timed = today.filter((o) => !o.allDay && !o.point && !o.cancelled);
  const current = timed.find((o) => o.start <= now && o.end > now && !(o.kind === 'block' && o.done));
  const next = timed.filter((o) => o.start > now && !(o.kind === 'block' && o.done)).sort((a, b) => a.start.getTime() - b.start.getTime())[0];
  const blocks = today.filter((o) => o.kind === 'block');
  const unfinished = blocks.filter((o) => o.status === 'planned' && o.end <= now);
  const dueToday = data.assignments.filter((a) => !isDone(a) && a.dueAt && dateKey(new Date(a.dueAt)) === dateKey(now)).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!));
  const upcoming = ahead.filter((o) => (o.kind === 'assignment' || o.kind === 'exam') && o.start >= addDays(d0, 1) && o.start < addDays(d0, 4));
  const free = freeWindows(now, today.filter((o) => !o.cancelled), prefs.planning, now);
  const freeMin = windowMinutes(free);
  const plannedStudy = blocks.filter((o) => o.study && !o.cancelled).reduce((n, o) => n + (o.plannedMinutes ?? 0), 0);
  const completedToday = [
    ...blocks.filter((o) => o.done).map((o) => ({ key: o.key, title: o.title, note: `${formatMinutes(o.actualMinutes ?? o.plannedMinutes ?? 0)} done` })),
    ...data.assignments.filter((a) => a.submittedAt && dateKey(new Date(a.submittedAt)) === dateKey(now)).map((a) => ({ key: a.id, title: a.title, note: 'Submitted' })),
  ];
  const top3 = useMemo(() => {
    if (!model) return [];
    return model.active
      .filter((a) => !isDone(a) && a.inbox !== 1)
      .map((a) => ({ a, p: model.priorities.get(a.id)! }))
      .sort((x, y) => y.p.score - x.p.score)
      .slice(0, 3);
  }, [model]);
  const unscheduled = data.assignments
    .filter((a) => !isDone(a) && a.dueAt && new Date(a.dueAt) > now && new Date(a.dueAt) < addDays(now, 14) && plannedMinutesFor(data.sessions, now, (s) => s.assignmentId === a.id) === 0)
    .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
    .slice(0, 6);

  const planReschedule = () => {
    const rows = ahead.filter((o) => !unfinished.some((u) => u.key === o.key));
    const plan: { occ: Occ; start: Date; end: Date }[] = [];
    for (const o of unfinished) {
      const slot = nextFreeSlot(rows, o.plannedMinutes ?? 50, prefs.planning, now, 14, o.key);
      if (!slot) continue;
      plan.push({ occ: o, start: slot.start, end: slot.end });
      rows.push({ ...o, key: `${o.key}:planned`, start: slot.start, end: slot.end, done: false });
    }
    setReschedule(plan);
  };

  const colorOf = (o: Occ) => occColor(o, calendars, courses);

  if (focus)
    return (
      <section className="focus-planner" aria-label="Focus mode">
        <div className="focus-cards">
          <div className="focus-card is-now">
            <p className="eyebrow">Now</p>
            {current ? (
              <>
                <h2>{current.title}</h2>
                <p>
                  Until {fmtTime(current.end, prefs.timeFormat)} · {Math.max(0, Math.round((current.end.getTime() - now.getTime()) / 60000))} min left
                </p>
                {current.kind === 'block' && (
                  <Button
                    variant="primary"
                    onClick={async () => {
                      await completeBlock(current.source.id, null);
                      toast('Marked done.');
                    }}
                  >
                    <CheckCircle2 size={18} aria-hidden /> Mark done
                  </Button>
                )}
              </>
            ) : (
              <>
                <h2>Free time</h2>
                <p>{next ? `Nothing scheduled until ${fmtTime(next.start, prefs.timeFormat)}.` : 'Nothing else is scheduled today.'}</p>
                {top3[0] && (
                  <Button onClick={() => openAssignment(top3[0].a.id)}>
                    Work on “{top3[0].a.title}”
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="focus-card">
            <p className="eyebrow">Next</p>
            {next ? (
              <>
                <h2>{next.title}</h2>
                <p>
                  {fmtTime(next.start, prefs.timeFormat)}
                  {next.location ? ` · ${next.location}` : ''}
                  {next.travelMinutes ? ` · leave ${next.travelMinutes} min early` : ''}
                </p>
              </>
            ) : (
              <p>Nothing else today.</p>
            )}
          </div>
        </div>
        <Button onClick={() => setFocus(false)}>
          <X size={18} aria-hidden /> Leave focus mode
        </Button>
      </section>
    );

  return (
    <div className="planner">
      <div className="toolbar">
        <Button variant="primary" onClick={() => setFocus(true)}>
          <Focus size={18} aria-hidden /> Focus mode
        </Button>
        <Button onClick={() => capture({})}>
          <Inbox size={18} aria-hidden /> Quick capture
        </Button>
        <Button onClick={() => ui.newBlock({ start: new Date(Math.ceil(now.getTime() / 900000) * 900000), end: new Date(Math.ceil(now.getTime() / 900000) * 900000 + 50 * 60000) })}>
          <Plus size={18} aria-hidden /> Time block
        </Button>
        <Link className="btn btn-secondary" to={`/calendar?view=day&date=${dateKey(now)}`}>
          <CalendarClock size={18} aria-hidden /> Open in calendar
        </Link>
      </div>

      <div className="tiles">
        <Tile value={formatMinutes(freeMin)} label="Free study time left today" />
        <Tile value={formatMinutes(plannedStudy)} label="Study planned today" />
        <Tile value={String(dueToday.length)} label="Due today" />
        <Tile value={String(completedToday.length)} label="Done today" />
      </div>

      {unfinished.length > 0 && (
        <Notice tone="gold">
          {unfinished.length} block{unfinished.length === 1 ? '' : 's'} from earlier today {unfinished.length === 1 ? 'was' : 'were'} not marked done.{' '}
          <button type="button" className="link-btn" onClick={planReschedule}>
            Find new times
          </button>{' '}
          — official deadlines stay the same.
        </Notice>
      )}

      <div className="planner-grid">
        <Card title="Top 3 priorities">
          {top3.length === 0 ? (
            <p className="muted small">Nothing open. Enjoy the breathing room.</p>
          ) : (
            <ol className="list numbered">
              {top3.map(({ a, p }) => (
                <li key={a.id} className="list-row">
                  <span className="grow">
                    <button type="button" className="link-btn strong" onClick={() => openAssignment(a.id)}>
                      {a.title}
                    </button>
                    <span className="small muted" style={{ display: 'block' }}>
                      {p.reasons.slice(0, 2).join(' · ')}
                    </span>
                  </span>
                  {a.dueAt && <DeadlineBadge info={deadlineOf(a, now, prefs.weekStartsOn)} />}
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card title="Today’s schedule">
          {timed.length + today.filter((o) => o.allDay || o.point).length === 0 ? (
            <p className="muted small">Nothing scheduled. {freeMin ? `${formatMinutes(freeMin)} is free for study.` : ''}</p>
          ) : (
            <ul className="day-list">
              {today
                .filter((o) => !(o.kind === 'block' && o.done))
                .map((o) => (
                  <li key={o.key} className={`${o === current ? 'is-now' : ''} ${o.end <= now && !o.allDay && !o.point ? 'is-past' : ''} ${o.cancelled ? 'is-cancelled' : ''}`} style={{ ['--c' as string]: colorOf(o) }}>
                    <span className="day-time">{occTimeLabel(o, prefs.timeFormat)}</span>
                    <button type="button" className="link-btn" onClick={() => ui.openOcc(o)}>
                      {o.title}
                    </button>
                    {o === current && <span className="badge badge-rose">Now</span>}
                    {o.cancelled && <span className="small muted">Cancelled</span>}
                  </li>
                ))}
            </ul>
          )}
          {free.length > 0 && (
            <p className="small muted mt-2">
              Free: {free.map((w) => `${fmtTime(w.start, prefs.timeFormat)}–${fmtTime(w.end, prefs.timeFormat)}`).join(', ')}
            </p>
          )}
        </Card>

        <Card title="Time blocks today">
          {blocks.length === 0 ? (
            <p className="muted small">No blocks yet.</p>
          ) : (
            <ul className="list">
              {blocks.map((o) => (
                <li key={o.key} className={`list-row compact ${o.done ? 'is-done' : ''}`}>
                  <span className="grow">
                    <button type="button" className="link-btn" onClick={() => ui.openOcc(o)}>
                      {o.title}
                    </button>
                    <span className="small muted" style={{ display: 'block' }}>
                      {occTimeLabel(o, prefs.timeFormat)} · {o.done ? `done, ${formatMinutes(o.actualMinutes ?? o.plannedMinutes ?? 0)}` : o.status === 'skipped' ? 'skipped' : `${formatMinutes(o.plannedMinutes ?? 0)} planned`}
                    </span>
                  </span>
                  {!o.done && o.status !== 'skipped' && (
                    <span className="row-actions">
                      <Button size="sm" onClick={async () => { await completeBlock(o.source.id, null); toast(`Done: ${o.title}.`); }} aria-label={`Mark ${o.title} done`}>
                        <CheckCircle2 size={16} aria-hidden /> Done
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Later: move ${o.title} to the next free time`}
                        onClick={async () => {
                          const slot = nextFreeSlot(ahead, o.plannedMinutes ?? 50, prefs.planning, now > o.start ? now : o.end, 14, o.key);
                          if (!slot) return toast('No free time found in the next two weeks.');
                          await moveBlock(o.source.id, slot.start, slot.end);
                          toast(`Moved to ${fmtDay(slot.start)}, ${fmtTime(slot.start, prefs.timeFormat)}. Deadlines unchanged.`);
                        }}
                      >
                        <MoveRight size={16} aria-hidden /> Later
                      </Button>
                      <Button size="sm" variant="ghost" onClick={async () => { await skipBlock(o.source.id); toast('Skipped.'); }} aria-label={`Skip ${o.title}`}>
                        <SkipForward size={16} aria-hidden /> Skip
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Due today">
          {dueToday.length === 0 ? (
            <p className="muted small">Nothing due today.</p>
          ) : (
            <ul className="list">
              {dueToday.map((a) => (
                <li key={a.id} className="list-row compact">
                  <span className="grow">
                    <button type="button" className="link-btn" onClick={() => openAssignment(a.id)}>
                      {a.title}
                    </button>
                  </span>
                  <CourseChip course={courses.get(a.courseId ?? '')} />
                  <span className="small">{fmtTime(new Date(a.dueAt!), prefs.timeFormat)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Coming up (next 3 days)">
          {upcoming.length === 0 ? (
            <p className="muted small">No deadlines or exams in the next three days.</p>
          ) : (
            <ul className="list">
              {upcoming.map((o) => (
                <li key={o.key} className="list-row compact">
                  <Clock size={16} aria-hidden className="muted" />
                  <span className="grow">
                    <button type="button" className="link-btn" onClick={() => ui.openOcc(o)}>
                      {o.kind === 'exam' ? `Exam: ${o.title}` : o.title}
                    </button>
                  </span>
                  <span className="small">{fmtDay(o.start)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Not scheduled yet">
          {unscheduled.length === 0 ? (
            <p className="muted small">Everything due in the next two weeks has work time planned.</p>
          ) : (
            <>
              <ul className="list">
                {unscheduled.map((a) => (
                  <li key={a.id} className="list-row compact">
                    <ListTodo size={16} aria-hidden className="muted" />
                    <span className="grow">
                      <button type="button" className="link-btn" onClick={() => openAssignment(a.id)}>
                        {a.title}
                      </button>
                      <span className="small muted" style={{ display: 'block' }}>
                        Due {fmtDay(new Date(a.dueAt!))}
                      </span>
                    </span>
                    <Button size="sm" onClick={() => ui.assistant({ assignmentId: a.id })} aria-label={`Find time for ${a.title}`}>
                      <Sparkles size={16} aria-hidden /> Find time
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card title="Done today">
          {completedToday.length === 0 ? (
            <p className="muted small">Nothing marked done yet — that is fine.</p>
          ) : (
            <ul className="list">
              {completedToday.map((c) => (
                <li key={c.key} className="list-row compact">
                  <CheckCircle2 size={16} aria-hidden className="text-sage" />
                  <span className="grow">{c.title}</span>
                  <span className="small muted">{c.note}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={!!reschedule}
        title="Move unfinished blocks?"
        tone="primary"
        cancelLabel="Leave them"
        body={
          reschedule && reschedule.length ? (
            <>
              <p>These blocks move to your next free times. Official deadlines do not change.</p>
              <ul className="feature-list small">
                {reschedule.map((r) => (
                  <li key={r.occ.key}>
                    {r.occ.title} → {fmtDay(r.start)}, {fmtTime(r.start, prefs.timeFormat)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>No free time was found in the next two weeks. Try a shorter block or a different day.</p>
          )
        }
        confirmLabel="Move them"
        onCancel={() => setReschedule(null)}
        onConfirm={async () => {
          for (const r of reschedule ?? []) await moveBlock(r.occ.source.id, r.start, r.end);
          toast(`Moved ${reschedule?.length ?? 0} block${reschedule?.length === 1 ? '' : 's'}.`);
          setReschedule(null);
        }}
      />
    </div>
  );
}
