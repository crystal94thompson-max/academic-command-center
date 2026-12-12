import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { addWeeklyGoal, completeWeeklyPlan, setPlanStep, updateWeeklyGoals } from '../../db/calendarActions';
import { ValidationError } from '../../db/assignmentActions';
import type { Weekday } from '../../db/schema';
import { addDays, dateKey, formatMinutes, isDone, startOfWeek } from '../../lib/academics';
import { collectOccurrences, onDay, type Occ } from '../../lib/calendar';
import { busyItems, detectIssues, freeWindows, ISSUE_LABELS, scheduleStats, windowMinutes } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { useAssignmentPanel } from '../assignments/PanelProvider';
import { Button, Card, Notice, ProgressBar, Tile } from '../ui';
import { AssistantList } from './Assistant';
import { fmtDay, fmtTime, occColor, shortTime, useCalendars, WEEKDAY_LONG } from './bits';
import { useScheduleUI } from './ScheduleUI';

const STEPS = [
  { id: 'review', title: 'Look back at last week' },
  { id: 'deadlines', title: 'Check this week’s deadlines and exams' },
  { id: 'goals', title: 'Choose 1–3 goals' },
  { id: 'schedule', title: 'Schedule study time' },
  { id: 'conflicts', title: 'Check for conflicts' },
];

/** Weekly Planning Center: the week at a glance, goals, and a guided planning routine. */
export function WeekPlan({ data, now }: { data: ScheduleData; now: Date }) {
  const { prefs, update } = usePreferences();
  const ui = useScheduleUI();
  const { openAssignment } = useAssignmentPanel();
  const toast = useToast();
  const calendars = useCalendars(data);
  const courses = useMemo(() => new Map(data.courses.map((c) => [c.id, c])), [data.courses]);
  const [offset, setOffset] = useState(0);
  const weekStart = addDays(startOfWeek(now, prefs.weekStartsOn), offset * 7);
  const weekEnd = addDays(weekStart, 7);
  const weekKey = dateKey(weekStart);
  const plan = data.weeklyPlans.find((p) => p.weekKey === weekKey);
  const done = new Set(plan?.completedSteps ?? []);
  const [goal, setGoal] = useState('');
  const [goalErr, setGoalErr] = useState<string | undefined>();
  const goalId = useId();

  const rows = useMemo(() => collectOccurrences(data, weekStart, weekEnd, { showDone: true }), [data, weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastRows = useMemo(() => collectOccurrences(data, addDays(weekStart, -7), weekStart, { showDone: true }), [data, weekKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = scheduleStats({ occurrences: rows, sessions: data.sessions, logs: data.logs, assignments: data.assignments, steps: data.steps, planning: prefs.planning, from: weekStart, to: weekEnd, now });
  const last = scheduleStats({ occurrences: lastRows, sessions: data.sessions, logs: data.logs, assignments: data.assignments, steps: data.steps, planning: prefs.planning, from: addDays(weekStart, -7), to: weekStart, now });
  const issues = detectIssues({ occurrences: rows.filter((o) => !o.cancelled), assignments: data.assignments, steps: data.steps, sessions: data.sessions, exams: data.exams, planning: prefs.planning, from: weekStart, to: weekEnd, now });
  // Study time still free this week (from now on if this is the current week).
  let freeStudy = 0;
  for (let d = weekStart; d < weekEnd; d = addDays(d, 1)) if (addDays(d, 1) > now) freeStudy += windowMinutes(freeWindows(d, rows.filter((o) => !o.cancelled), prefs.planning, now > d ? now : undefined));

  const deadlines = rows.filter((o) => o.kind === 'assignment');
  const exams = rows.filter((o) => o.kind === 'exam' || o.calendar === 'exam');
  const clinicals = rows.filter((o) => o.kind === 'clinical');
  const personal = rows.filter((o) => o.kind === 'commitment' || (o.kind === 'event' && ['personal', 'work', 'military', 'appointment'].includes(o.calendar)));
  const lastUnfinished = data.sessions.filter((s) => s.archived === 0 && s.status === 'planned' && s.plannedEnd && new Date(s.plannedEnd) < weekStart && new Date(s.plannedEnd) >= addDays(weekStart, -7));
  const colorOf = (o: Occ) => occColor(o, calendars, courses);
  const toggleStep = async (id: string) => setPlanStep(weekKey, id, !done.has(id));
  const stepsDone = STEPS.filter((s) => done.has(s.id)).length;

  return (
    <div className="weekplan">
      <div className="cal-nav">
        <Button size="sm" onClick={() => setOffset((o) => o - 1)} aria-label="Previous week">
          <ChevronLeft size={18} aria-hidden />
        </Button>
        <Button size="sm" onClick={() => setOffset(0)} disabled={offset === 0}>
          This week
        </Button>
        <Button size="sm" onClick={() => setOffset((o) => o + 1)} aria-label="Next week">
          <ChevronRight size={18} aria-hidden />
        </Button>
        <h2 className="h-sm" aria-live="polite">
          Week of {fmtDay(weekStart, { month: 'long', day: 'numeric' })}
        </h2>
      </div>

      <div className="tiles tiles-6">
        <Tile value={formatMinutes(stats.studyPlannedMinutes)} label="Study scheduled" />
        <Tile value={formatMinutes(freeStudy)} label="Free study time left" />
        <Tile value={formatMinutes(stats.academicMinutes)} label="Classes, clinicals & exams" />
        <Tile value={stats.workloadMinutes || stats.workloadUnknown ? formatMinutes(stats.workloadMinutes) : '—'} label={stats.workloadUnknown ? `Work left on items due (+${stats.workloadUnknown} without an estimate)` : 'Work left on items due'} />
        <Tile value={String(deadlines.length)} label="Deadlines" />
        <Tile value={String(exams.length)} label="Exams & quizzes" />
      </div>
      {stats.workloadMinutes > freeStudy + stats.studyPlannedMinutes && <Notice tone="gold">The estimated work due this week ({formatMinutes(stats.workloadMinutes)}) is more than your free and planned study time combined. Consider starting early on next week’s work, or asking about an extension.</Notice>}

      <section aria-labelledby="wk-strip-h">
        <h3 id="wk-strip-h" className="h-sm">
          The week
        </h3>
        <div className="week-strip">
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDays(weekStart, i);
            const items = onDay(rows, d).filter((o) => !o.cancelled);
            const mins = busyItems(items).reduce((n, o) => n + Math.round((o.end.getTime() - o.start.getTime()) / 60000), 0);
            return (
              <div key={dateKey(d)} className={`week-day ${dateKey(d) === dateKey(now) ? 'is-today' : ''}`}>
                <h4>
                  {fmtDay(d, { weekday: 'short', day: 'numeric' })}
                  <span className="small muted"> · {mins ? formatMinutes(mins) : 'open'}</span>
                </h4>
                <ul>
                  {items.slice(0, 8).map((o) => (
                    <li key={o.key}>
                      <button type="button" className={`occ-chip kind-${o.kind} ${o.done ? 'is-done' : ''}`} style={{ ['--c' as string]: colorOf(o) }} onClick={() => ui.openOcc(o)}>
                        <span className="occ-chip-title">{o.title}</span>
                        {!o.allDay && <span className="occ-chip-time">{shortTime(o.start, prefs.timeFormat)}</span>}
                      </button>
                    </li>
                  ))}
                  {items.length > 8 && <li className="small muted">+{items.length - 8} more</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <div className="planner-grid">
        <Card title="Weekly goals">
          {(plan?.goals ?? []).length === 0 && <p className="small muted">No goals yet for this week.</p>}
          <ul className="list">
            {(plan?.goals ?? []).map((g) => (
              <li key={g.id} className={`list-row compact ${g.done ? 'is-done' : ''}`}>
                <label className="check grow">
                  <input type="checkbox" checked={g.done} onChange={(e) => updateWeeklyGoals(weekKey, (gs) => gs.map((x) => (x.id === g.id ? { ...x, done: e.target.checked } : x)))} /> {g.text}
                </label>
                <button type="button" className="icon-btn" aria-label={`Remove goal ${g.text}`} onClick={() => updateWeeklyGoals(weekKey, (gs) => gs.filter((x) => x.id !== g.id))}>
                  <Trash2 size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <form
            className="inline-add mt-2"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await addWeeklyGoal(weekKey, goal);
                setGoal('');
                setGoalErr(undefined);
              } catch (err) {
                setGoalErr(err instanceof ValidationError ? err.message : 'That goal could not be added.');
              }
            }}
          >
            <label htmlFor={goalId} className="visually-hidden">
              New goal
            </label>
            <input id={goalId} className="input" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Finish the care plan draft" aria-invalid={goalErr ? true : undefined} />
            <Button type="submit" size="sm">
              <Plus size={14} aria-hidden /> Add goal
            </Button>
          </form>
          {goalErr && (
            <p className="field-error" role="alert">
              {goalErr}
            </p>
          )}
        </Card>

        <Card title="Deadlines this week">
          {deadlines.length === 0 ? (
            <p className="small muted">None.</p>
          ) : (
            <ul className="list">
              {deadlines.map((o) => (
                <li key={o.key} className={`list-row compact ${o.done ? 'is-done' : ''}`}>
                  <span className="grow">
                    <button type="button" className="link-btn" onClick={() => openAssignment(o.source.id)}>
                      {o.title}
                    </button>
                    <span className="small muted" style={{ display: 'block' }}>
                      {fmtDay(o.start)} · {o.assignment?.progress != null ? `${o.assignment.progress}% done` : 'progress not tracked'}
                      {o.assignment?.remainingMinutes ? ` · ${formatMinutes(o.assignment.remainingMinutes)} left` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Exams, clinicals & commitments">
          {exams.length + clinicals.length + personal.length === 0 ? (
            <p className="small muted">None this week.</p>
          ) : (
            <ul className="list">
              {[...exams, ...clinicals, ...personal]
                .sort((a, b) => a.start.getTime() - b.start.getTime())
                .slice(0, 14)
                .map((o) => (
                  <li key={o.key} className="list-row compact">
                    <span className="grow">
                      <button type="button" className="link-btn" onClick={() => ui.openOcc(o)}>
                        {o.title}
                      </button>
                    </span>
                    <span className="small muted">
                      {fmtDay(o.start, { weekday: 'short' })} {o.allDay ? '' : fmtTime(o.start, prefs.timeFormat)}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Card>
      </div>

      <section className="card guided" aria-labelledby="wk-guide-h">
        <div className="card-title-row">
          <h3 id="wk-guide-h">Guided weekly planning</h3>
          <span className="small muted">
            {stepsDone} of {STEPS.length} steps
          </span>
        </div>
        <ProgressBar value={stepsDone} max={STEPS.length} label="Weekly planning progress" tone="sage" />
        <div className="planning-day small muted">
          <span>Your planning day is {WEEKDAY_LONG[prefs.planning.planningDay]}.</span>
          <label className="inline-select">
            Change it:
            <select className="select select-xs" value={prefs.planning.planningDay} onChange={(e) => update({ planning: { ...prefs.planning, planningDay: Number(e.target.value) as Weekday } })}>
              {WEEKDAY_LONG.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <span>An in-app reminder appears that day until you finish.</span>
        </div>
        <ol className="guide-steps">
          {STEPS.map((s, i) => (
            <li key={s.id} className={done.has(s.id) ? 'is-done' : ''}>
              <details open={!done.has(s.id) && STEPS.slice(0, i).every((x) => done.has(x.id))}>
                <summary>
                  {done.has(s.id) ? <CheckCircle2 size={18} aria-hidden className="text-sage" /> : <Circle size={18} aria-hidden />} {i + 1}. {s.title}
                  {done.has(s.id) && <span className="visually-hidden"> (done)</span>}
                </summary>
                <div className="guide-body">
                  {s.id === 'review' && (
                    <p className="small">
                      Last week: {formatMinutes(last.studyCompletedMinutes)} of study completed out of {formatMinutes(last.studyPlannedMinutes)} planned
                      {last.adherence != null ? ` (${last.adherence}% of blocks done)` : ''}. {lastUnfinished.length ? `${lastUnfinished.length} block${lastUnfinished.length === 1 ? ' was' : 's were'} left unfinished — reschedule anything that still matters.` : 'No unfinished blocks.'}
                    </p>
                  )}
                  {s.id === 'deadlines' && (
                    <p className="small">
                      {deadlines.length} deadline{deadlines.length === 1 ? '' : 's'} and {exams.length} exam{exams.length === 1 ? '' : 's'} this week.{' '}
                      {data.assignments.filter((a) => !isDone(a) && a.inbox === 1).length > 0 && 'You also have items waiting in the Assignment Inbox. '}
                      Open each one to check its steps and your personal target date.
                    </p>
                  )}
                  {s.id === 'goals' && <p className="small">{(plan?.goals ?? []).length ? `${plan!.goals.length} goal${plan!.goals.length === 1 ? '' : 's'} set above.` : 'Add one to three goals in “Weekly goals” above. Small and specific works best.'}</p>}
                  {s.id === 'schedule' && <AssistantList data={data} scope={{ days: Math.max(1, Math.round((weekEnd.getTime() - Math.max(now.getTime(), weekStart.getTime())) / 864e5)) }} onAdjust={(sg) => ui.newBlock({ start: sg.start, end: sg.end, assignmentId: sg.assignmentId, examId: sg.examId, courseId: sg.courseId, blockType: sg.blockType, title: sg.title })} onOpenAssignment={openAssignment} compact />}
                  {s.id === 'conflicts' &&
                    (issues.length === 0 ? (
                      <p className="small">No conflicts or warnings this week.</p>
                    ) : (
                      <ul className="feature-list small">
                        {issues.slice(0, 8).map((x) => (
                          <li key={x.id}>
                            <strong>{ISSUE_LABELS[x.kind]}:</strong> {x.title}. {x.suggestion}
                          </li>
                        ))}
                      </ul>
                    ))}
                  <Button size="sm" onClick={() => toggleStep(s.id)}>
                    {done.has(s.id) ? 'Mark not done' : 'Mark step done'}
                  </Button>
                </div>
              </details>
            </li>
          ))}
        </ol>
        {plan?.completedAt ? (
          <Notice tone="sage">
            Week planned on {fmtDay(new Date(plan.completedAt))}.{' '}
            <button type="button" className="link-btn" onClick={() => completeWeeklyPlan(weekKey, false)}>
              Reopen
            </button>
          </Notice>
        ) : (
          <Button
            variant="primary"
            disabled={stepsDone < STEPS.length}
            onClick={async () => {
              await completeWeeklyPlan(weekKey, true);
              toast('Your week is planned. Well done.');
            }}
          >
            Finish weekly planning
          </Button>
        )}
      </section>
    </div>
  );
}
