import { CalendarPlus, Pencil, Plus, Timer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteException } from '../../db/calendarActions';
import { deleteRecord } from '../../db/repository';
import type { PlanningPrefs } from '../../db/schema';
import { dateKey, parseDateKey } from '../../lib/academics';
import { classSessionCount, collectOccurrences, courseLabel, meetingTypeLabel, noClassDatesFor } from '../../lib/calendar';
import { clinicalHours } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { Button, Card, ConfirmDialog, Notice, ProgressBar } from '../ui';
import { fmtDay, fmtTime, WEEKDAY_SHORT } from './bits';
import { CLASS_FORMATS } from './PatternForms';
import { useScheduleUI } from './ScheduleUI';

const days = (d: number[]) => d.map((x) => WEEKDAY_SHORT[x]).join(', ');

/* ───────────────────────── Classes & commitments ───────────────────────── */

export function RecurringManager({ data }: { data: ScheduleData }) {
  const ui = useScheduleUI();
  const toast = useToast();
  const [confirm, setConfirm] = useState<{ table: 'classSchedules' | 'personalSchedules' | 'scheduleExceptions'; id: string; name: string } | null>(null);
  const today = dateKey(new Date());
  const classes = data.classSchedules
    .map((c) => ({ c, course: data.courses.find((x) => x.id === c.courseId) }))
    .filter((x) => x.course)
    .sort((a, b) => a.course!.code.localeCompare(b.course!.code));
  const changes = data.exceptions.filter((e) => e.date >= today || (e.newStart && e.newStart.slice(0, 10) >= today)).sort((a, b) => a.date.localeCompare(b.date));
  const nameOf = (t: string, id: string) => {
    if (t === 'classSchedules') return courseLabel(data.courses.find((c) => c.id === data.classSchedules.find((x) => x.id === id)?.courseId));
    if (t === 'personalSchedules') return data.personalSchedules.find((x) => x.id === id)?.title ?? 'Commitment';
    return data.rotations.find((x) => x.id === id)?.title ?? 'Clinical rotation';
  };
  return (
    <div className="stack">
      <Card
        title="Class schedules"
        action={
          <Button size="sm" variant="primary" onClick={() => ui.classSchedule()} disabled={data.courses.length === 0}>
            <Plus size={16} aria-hidden /> Add class schedule
          </Button>
        }
      >
        {data.courses.length === 0 && (
          <Notice tone="sage">
            Add a course first. <Link to="/courses/new">Set up a course</Link>
          </Notice>
        )}
        {classes.length === 0 ? (
          <p className="small muted">No class meeting patterns yet. Add one and every session appears on your calendar, skipping breaks and holidays.</p>
        ) : (
          <ul className="list">
            {classes.map(({ c, course }) => {
              const count = classSessionCount(c, noClassDatesFor(course, data.terms, data.events));
              const instructor = data.instructors.find((i) => i.id === (c.instructorId ?? course!.instructorId));
              return (
                <li key={c.id} className="list-row">
                  <span className="course-dot" style={{ background: course!.color ?? 'var(--rose)' }} aria-hidden />
                  <span className="grow">
                    <strong>
                      {course!.code} · {meetingTypeLabel(c.meetingType)}
                    </strong>
                    <span className="small" style={{ display: 'block' }}>
                      {days(c.recurrence.daysOfWeek)} {c.recurrence.startTime}–{c.recurrence.endTime}
                      {c.recurrence.frequency === 'biweekly' ? ', every other week' : ''} · {c.recurrence.startDate} to {c.recurrence.endDate || 'open-ended'}
                    </span>
                    <span className="small muted" style={{ display: 'block' }}>
                      {[c.format && CLASS_FORMATS.find((f) => f.value === c.format)?.label, [c.building, c.room].filter(Boolean).join(' ') || c.location, instructor?.name, count ? `${count.total} sessions${count.skipped ? ` (${count.skipped} skipped for breaks/holidays)` : ''}` : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="row-actions">
                    <Button size="sm" onClick={() => ui.classSchedule({ id: c.id })} aria-label={`Edit ${course!.code} ${meetingTypeLabel(c.meetingType)} schedule`}>
                      <Pencil size={16} aria-hidden /> Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirm({ table: 'classSchedules', id: c.id, name: `${course!.code} ${meetingTypeLabel(c.meetingType)}` })} aria-label={`Delete ${course!.code} ${meetingTypeLabel(c.meetingType)} schedule`}>
                      <Trash2 size={16} aria-hidden />
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card
        title="Work, military & personal commitments"
        action={
          <Button size="sm" onClick={() => ui.commitment()}>
            <Plus size={16} aria-hidden /> Add commitment
          </Button>
        }
      >
        {data.personalSchedules.length === 0 ? (
          <p className="small muted">Add shifts, drill weekends, appointments or anything else that repeats, so study suggestions work around them.</p>
        ) : (
          <ul className="list">
            {data.personalSchedules.map((p) => (
              <li key={p.id} className="list-row">
                <span className="grow">
                  <strong>{p.title}</strong>
                  <span className="small" style={{ display: 'block' }}>
                    {days(p.recurrence.daysOfWeek)} {p.recurrence.startTime}–{p.recurrence.endTime} · {p.flexibility === 'fixed' ? 'fixed' : 'flexible'}
                    {p.recurrence.frequency === 'monthly' ? ' · first week of the month' : p.recurrence.frequency === 'biweekly' ? ' · every other week' : ''}
                  </span>
                </span>
                <span className="row-actions">
                  <Button size="sm" onClick={() => ui.commitment(p.id)} aria-label={`Edit ${p.title}`}>
                    <Pencil size={16} aria-hidden /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirm({ table: 'personalSchedules', id: p.id, name: p.title })} aria-label={`Delete ${p.title}`}>
                    <Trash2 size={16} aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="One-day changes coming up">
        {changes.length === 0 ? (
          <p className="small muted">None. Open a class, shift or commitment on the calendar to cancel or move it for one day.</p>
        ) : (
          <ul className="list">
            {changes.map((e) => (
              <li key={e.id} className="list-row compact">
                <span className="grow">
                  <strong>{nameOf(e.targetTable, e.targetId)}</strong> — {e.change === 'cancelled' ? 'cancelled' : e.change === 'moved' ? 'moved' : 'extra session'} on {fmtDay(parseDateKey(e.date))}
                  {e.newStart ? ` → ${fmtDay(new Date(e.newStart))}, ${fmtTime(new Date(e.newStart), '12h')}` : ''}
                  {e.note ? ` (${e.note})` : ''}
                </span>
                <Button size="sm" variant="ghost" onClick={() => setConfirm({ table: 'scheduleExceptions', id: e.id, name: 'this one-day change' })} aria-label={`Undo change to ${nameOf(e.targetTable, e.targetId)} on ${e.date}`}>
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <PlanningPrefsCard />

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.table === 'scheduleExceptions' ? 'Undo this change?' : `Delete ${confirm?.name}?`}
        body={confirm?.table === 'scheduleExceptions' ? <p>The session goes back to its regular time.</p> : <p>Every future occurrence disappears from your calendar. One-day changes for it are removed too. Courses, assignments and logged time are not affected.</p>}
        confirmLabel={confirm?.table === 'scheduleExceptions' ? 'Undo change' : 'Delete'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm!;
          if (c.table === 'scheduleExceptions') await deleteException(c.id);
          else await deleteRecord(c.table, c.id);
          toast(c.table === 'scheduleExceptions' ? 'Change undone.' : `Deleted ${c.name}.`);
          setConfirm(null);
        }}
      />
    </div>
  );
}

function PlanningPrefsCard() {
  const { prefs, update } = usePreferences();
  const p = prefs.planning;
  const set = (patch: Partial<PlanningPrefs>) => update({ planning: { ...p, ...patch } });
  const num = (label: string, key: keyof PlanningPrefs, min: number, max: number, step = 5, hint?: string) => (
    <div className="field">
      <label htmlFor={`pp-${key}`}>{label}</label>
      <input
        id={`pp-${key}`}
        className="input"
        type="number"
        min={min}
        max={max}
        step={step}
        value={p[key] as number}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= min && n <= max) void set({ [key]: n } as Partial<PlanningPrefs>);
        }}
      />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
  return (
    <Card title="Planning preferences">
      <p className="small muted">The scheduling assistant and conflict checks use these. Change them any time.</p>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="pp-start">Preferred study hours from</label>
          <input id="pp-start" className="input" type="time" value={p.dayStart} onChange={(e) => e.target.value && e.target.value < p.dayEnd && set({ dayStart: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="pp-end">to</label>
          <input id="pp-end" className="input" type="time" value={p.dayEnd} onChange={(e) => e.target.value && e.target.value > p.dayStart && set({ dayEnd: e.target.value })} />
        </div>
        {num('Longest study block (min)', 'maxBlockMinutes', 15, 240)}
        {num('Shortest useful block (min)', 'minBlockMinutes', 10, 120)}
        {num('Break between blocks (min)', 'breakMinutes', 0, 60)}
        {num('Most study in a day (min)', 'maxDailyStudyMinutes', 30, 900, 15)}
        {num('Flag a day as overloaded above (hours)', 'overloadHours', 4, 20, 1)}
        {num('Exam prep goal (min)', 'examPrepMinutes', 0, 2400, 30)}
        {num('Start exam prep (days before)', 'examPrepDays', 1, 30, 1)}
      </div>
    </Card>
  );
}

/* ───────────────────────── Clinical rotations ───────────────────────── */

export function ClinicalsManager({ data, now }: { data: ScheduleData; now: Date }) {
  const ui = useScheduleUI();
  const toast = useToast();
  const { prefs } = usePreferences();
  const [confirm, setConfirm] = useState<{ table: 'clinicalRotations' | 'clinicalLogs'; id: string; name: string } | null>(null);
  const upcoming = collectOccurrences(data, now, new Date(now.getTime() + 60 * 864e5)).filter((o) => o.kind === 'clinical');
  return (
    <div className="stack">
      <Notice tone="rose">Clinical records here are for your schedule and hours only. Never store patient names, initials, dates of birth, room or bed numbers, or record numbers.</Notice>
      <div className="toolbar">
        <Button variant="primary" onClick={() => ui.rotation()}>
          <Plus size={18} aria-hidden /> Add clinical rotation
        </Button>
      </div>
      {data.rotations.length === 0 && <p className="muted">No clinical rotations yet. Add one with its shift pattern to see shifts on your calendar and track hours.</p>}
      {data.rotations.map((r) => {
        const h = clinicalHours(r, data.logs, data.exceptions, now);
        const logs = data.logs.filter((l) => l.rotationId === r.id).sort((a, b) => b.date.localeCompare(a.date));
        const nextShift = upcoming.find((o) => o.source.id === r.id && !o.cancelled);
        const course = data.courses.find((c) => c.id === r.courseId);
        return (
          <section key={r.id} className="card" aria-labelledby={`rot-${r.id}`}>
            <div className="card-title-row">
              <h3 id={`rot-${r.id}`}>{r.title}</h3>
              <span className="row-actions">
                <Button size="sm" variant="primary" onClick={() => ui.logHours(r.id)}>
                  <Timer size={16} aria-hidden /> Log hours
                </Button>
                <Button size="sm" onClick={() => ui.rotation(r.id)} aria-label={`Edit ${r.title}`}>
                  <Pencil size={16} aria-hidden /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm({ table: 'clinicalRotations', id: r.id, name: r.title })} aria-label={`Delete ${r.title}`}>
                  <Trash2 size={16} aria-hidden />
                </Button>
              </span>
            </div>
            <p className="small">
              {[r.facility, r.unit, r.specialty].filter(Boolean).join(' · ')}
              {course ? ` · ${course.code}` : ''}
            </p>
            <p className="small muted">
              {days(r.schedule.daysOfWeek)} {r.schedule.startTime}–{r.schedule.endTime}
              {r.arrivalTime ? ` (arrive by ${r.arrivalTime})` : ''} · {r.schedule.startDate} to {r.schedule.endDate}
              {r.clinicalInstructor ? ` · ${r.clinicalInstructor}` : ''}
            </p>
            {h.required != null && (
              <>
                <p className="small strong">
                  {h.completed} of {h.required} required hours logged
                </p>
                <ProgressBar value={Math.min(h.completed, h.required)} max={h.required || 1} label={`${h.completed} of ${h.required} required hours logged`} tone="sage" />
              </>
            )}
            <dl className="detail-list compact">
              <div>
                <dt>Completed (logged)</dt>
                <dd>{h.completed} h</dd>
              </div>
              <div>
                <dt>Scheduled so far</dt>
                <dd>{h.scheduledToDate} h</dd>
              </div>
              <div>
                <dt>Scheduled in total</dt>
                <dd>{h.scheduled} h</dd>
              </div>
              {h.remainingRequired != null && (
                <div>
                  <dt>Still to log</dt>
                  <dd>{h.remainingRequired} h</dd>
                </div>
              )}
              {nextShift && (
                <div>
                  <dt>Next shift</dt>
                  <dd>
                    {fmtDay(nextShift.start)}, {fmtTime(nextShift.start, prefs.timeFormat)}
                  </dd>
                </div>
              )}
            </dl>
            {h.scheduledToDate > h.completed && <p className="small muted">You have {Math.round((h.scheduledToDate - h.completed) * 100) / 100} scheduled hours in the past that are not logged yet. Log only the hours you actually completed.</p>}
            {(r.prepRequirements || r.documentation || r.postClinical) && (
              <dl className="detail-list">
                {r.prepRequirements && (
                  <div>
                    <dt>Prep</dt>
                    <dd>{r.prepRequirements}</dd>
                  </div>
                )}
                {r.documentation && (
                  <div>
                    <dt>Documentation</dt>
                    <dd>{r.documentation}</dd>
                  </div>
                )}
                {r.postClinical && (
                  <div>
                    <dt>After clinical</dt>
                    <dd>{r.postClinical}</dd>
                  </div>
                )}
              </dl>
            )}
            {nextShift && (
              <Button size="sm" onClick={() => ui.newBlock({ blockType: 'clinical_prep', courseId: r.courseId, title: `Prep: ${r.title}`, start: new Date(nextShift.start.getTime() - 13 * 3600000), end: new Date(nextShift.start.getTime() - 12 * 3600000) })}>
                <CalendarPlus size={16} aria-hidden /> Plan prep before the next shift
              </Button>
            )}
            {logs.length > 0 && (
              <details className="mt-2">
                <summary>Hours log ({logs.length})</summary>
                <ul className="list">
                  {logs.map((l) => (
                    <li key={l.id} className="list-row compact">
                      <span className="grow">
                        {fmtDay(parseDateKey(l.date))} · {l.hours} h{l.note ? <span className="small muted"> — {l.note}</span> : null}
                      </span>
                      <Button size="sm" variant="ghost" onClick={() => setConfirm({ table: 'clinicalLogs', id: l.id, name: `${l.hours} hours on ${l.date}` })} aria-label={`Delete ${l.hours} hours on ${l.date}`}>
                        <Trash2 size={16} aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        );
      })}
      <ConfirmDialog
        open={!!confirm}
        title={`Delete ${confirm?.name}?`}
        body={confirm?.table === 'clinicalRotations' ? <p>The rotation, its shifts and its whole hours log are deleted. This cannot be undone — export a backup first if you need the record.</p> : <p>This entry is removed from your completed hours.</p>}
        confirmLabel="Delete"
        requireText={confirm?.table === 'clinicalRotations' ? 'delete' : undefined}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await deleteRecord(confirm!.table, confirm!.id);
          toast('Deleted.');
          setConfirm(null);
        }}
      />
    </div>
  );
}
