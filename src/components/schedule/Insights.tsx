import { AlertTriangle, CalendarClock, Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { addDays, dateKey, formatMinutes, startOfDay, startOfWeek } from '../../lib/academics';
import { collectOccurrences } from '../../lib/calendar';
import { change, detectIssues, ISSUE_LABELS, scheduleStats, type ScheduleStats } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useAssignmentPanel } from '../assignments/PanelProvider';
import { Button, Card, Notice } from '../ui';
import { fmtDay, WEEKDAY_LONG } from './bits';
import { useScheduleUI } from './ScheduleUI';

/** Conflicts with suggestions, and schedule analytics from recorded data only. */
export function Insights({ data, now }: { data: ScheduleData; now: Date }) {
  const { prefs } = usePreferences();
  const ui = useScheduleUI();
  const { openAssignment } = useAssignmentPanel();
  const d0 = startOfDay(now);
  const horizon = addDays(d0, 14);
  const issues = useMemo(() => {
    const rows = collectOccurrences(data, d0, horizon);
    return detectIssues({ occurrences: rows, assignments: data.assignments, steps: data.steps, sessions: data.sessions, exams: data.exams, planning: prefs.planning, from: d0, to: horizon, now });
  }, [data, d0.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps

  const stat = (from: Date, to: Date) => scheduleStats({ occurrences: collectOccurrences(data, from, to, { showDone: true }), sessions: data.sessions, logs: data.logs, assignments: data.assignments, steps: data.steps, planning: prefs.planning, from, to, now });
  const ws = startOfWeek(now, prefs.weekStartsOn);
  const ms = new Date(now.getFullYear(), now.getMonth(), 1);
  const week = useMemo(() => stat(ws, addDays(ws, 7)), [data, ws.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastWeek = useMemo(() => stat(addDays(ws, -7), ws), [data, ws.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps
  const month = useMemo(() => stat(ms, new Date(now.getFullYear(), now.getMonth() + 1, 1)), [data, ms.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastMonth = useMemo(() => stat(new Date(now.getFullYear(), now.getMonth() - 1, 1), ms), [data, ms.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps
  const next7 = useMemo(() => stat(d0, addDays(d0, 7)), [data, d0.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps
  const clinicalTotal = data.logs.reduce((n, l) => n + l.hours, 0);
  const courseName = (id: string | null) => (id ? (data.courses.find((c) => c.id === id)?.code ?? 'Course') : 'No course');
  const hasData = week.studyPlannedMinutes + lastWeek.studyPlannedMinutes + month.studyPlannedMinutes + lastMonth.studyPlannedMinutes + month.academicMinutes > 0;

  return (
    <div className="stack">
      <section className="card" aria-labelledby="ins-issues-h">
        <div className="card-title-row">
          <h2 id="ins-issues-h" className="h-sm">
            Conflicts and warnings · next 2 weeks
          </h2>
          <Button size="sm" onClick={() => ui.assistant()}>
            <Sparkles size={16} aria-hidden /> Find study time
          </Button>
        </div>
        <p className="small muted">These are suggestions. Nothing is moved, cancelled or changed for you.</p>
        {issues.length === 0 ? (
          <Notice tone="sage">No conflicts or warnings in the next two weeks.</Notice>
        ) : (
          <ul className="list issue-list">
            {issues.map((i) => (
              <li key={i.id} className={`list-row issue sev-${i.severity}`}>
                <AlertTriangle size={18} aria-hidden />
                <span className="grow">
                  <span className="small muted">{ISSUE_LABELS[i.kind]}</span>
                  <strong style={{ display: 'block' }}>{i.title}</strong>
                  <span className="small" style={{ display: 'block' }}>
                    {i.detail} {i.suggestion}
                  </span>
                </span>
                <span className="row-actions">
                  {i.assignmentId && (
                    <>
                      <Button size="sm" onClick={() => ui.assistant({ assignmentId: i.assignmentId })}>
                        Find time
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openAssignment(i.assignmentId!)}>
                        Open
                      </Button>
                    </>
                  )}
                  {i.examId && (
                    <Button size="sm" onClick={() => ui.assistant({ examId: i.examId })}>
                      Find prep time
                    </Button>
                  )}
                  <Link className="btn btn-ghost btn-sm" to={`/calendar?view=day&date=${i.date}`} aria-label={`Open ${fmtDay(new Date(`${i.date}T12:00:00`))} in the calendar`}>
                    <CalendarClock size={16} aria-hidden /> Day
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ins-an-h" className="stack">
        <h2 id="ins-an-h" className="h-sm">
          Schedule analytics
        </h2>
        {!hasData && <Notice tone="sage">Analytics fill in as you add classes and time blocks and mark blocks done. Nothing is estimated or made up.</Notice>}
        <div className="planner-grid">
          <Compare title="This week vs last week" a={week} b={lastWeek} />
          <Compare title="This month vs last month" a={month} b={lastMonth} />
          <Card title="Next 7 days">
            <dl className="detail-list compact">
              <Row k="Scheduled academic time" v={formatMinutes(next7.academicMinutes)} />
              <Row k="Study planned" v={formatMinutes(next7.studyPlannedMinutes)} />
              <Row k="Free time in your study hours" v={formatMinutes(next7.availableMinutes)} />
              <Row k="Work left on items due" v={`${formatMinutes(next7.workloadMinutes)}${next7.workloadUnknown ? ` + ${next7.workloadUnknown} without an estimate` : ''}`} />
              <Row k="Busiest day" v={next7.busiestDay ? `${fmtDay(new Date(`${next7.busiestDay.date}T12:00:00`))} (${formatMinutes(next7.busiestDay.minutes)})` : '—'} />
            </dl>
          </Card>
          <Card title="Study time by course · this month">
            {month.byCourse.length === 0 ? (
              <p className="small muted">No study blocks this month yet.</p>
            ) : (
              <ul className="bar-list">
                {month.byCourse.map((r) => {
                  const max = Math.max(...month.byCourse.map((x) => Math.max(x.planned, x.actual)), 1);
                  return (
                    <li key={r.courseId ?? 'none'}>
                      <span className="bar-label">{courseName(r.courseId)}</span>
                      <span className="bar-track" aria-hidden>
                        <span className="bar planned" style={{ width: `${(r.planned / max) * 100}%` }} />
                        <span className="bar actual" style={{ width: `${(r.actual / max) * 100}%` }} />
                      </span>
                      <span className="bar-value small">
                        {formatMinutes(r.actual)} done of {formatMinutes(r.planned)} planned
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="small muted">Lighter bar: planned. Darker bar: completed.</p>
          </Card>
          <Card title="Busiest days of the week · this month">
            {month.byWeekday.every((m) => m === 0) ? (
              <p className="small muted">Nothing scheduled this month yet.</p>
            ) : (
              <ul className="bar-list">
                {(prefs.weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]).map((d) => {
                  const max = Math.max(...month.byWeekday, 1);
                  return (
                    <li key={d}>
                      <span className="bar-label">{WEEKDAY_LONG[d]}</span>
                      <span className="bar-track" aria-hidden>
                        <span className="bar actual" style={{ width: `${(month.byWeekday[d] / max) * 100}%` }} />
                      </span>
                      <span className="bar-value small">{formatMinutes(month.byWeekday[d])}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card title="Clinical hours">
            {data.rotations.length === 0 ? (
              <p className="small muted">No clinical rotations.</p>
            ) : (
              <dl className="detail-list compact">
                <Row k="Logged in total" v={`${Math.round(clinicalTotal * 100) / 100} h`} />
                <Row k="Logged this month" v={`${month.clinicalHoursCompleted} h`} />
                <Row k="Logged last month" v={`${lastMonth.clinicalHoursCompleted} h`} />
              </dl>
            )}
          </Card>
        </div>
      </section>
      <p className="small muted">Week starts {WEEKDAY_LONG[prefs.weekStartsOn]}. Today is {dateKey(now)}.</p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function Compare({ title, a, b }: { title: string; a: ScheduleStats; b: ScheduleStats }) {
  const ch = (x: number, y: number) => {
    const c = change(x, y);
    return c == null ? '' : ` (${c >= 0 ? '+' : ''}${c}%)`;
  };
  return (
    <Card title={title}>
      <dl className="detail-list compact">
        <Row k="Scheduled academic time" v={`${formatMinutes(a.academicMinutes)} vs ${formatMinutes(b.academicMinutes)}`} />
        <Row k="Study planned" v={`${formatMinutes(a.studyPlannedMinutes)} vs ${formatMinutes(b.studyPlannedMinutes)}${ch(a.studyPlannedMinutes, b.studyPlannedMinutes)}`} />
        <Row k="Study completed" v={`${formatMinutes(a.studyCompletedMinutes)} vs ${formatMinutes(b.studyCompletedMinutes)}${ch(a.studyCompletedMinutes, b.studyCompletedMinutes)}`} />
        <Row k="Planned vs actual (past blocks)" v={a.plannedVsActual.planned ? `${formatMinutes(a.plannedVsActual.actual)} of ${formatMinutes(a.plannedVsActual.planned)}` : '—'} />
        <Row k="Blocks done as planned" v={a.adherence != null ? `${a.adherence}% (${a.pastCompleted} of ${a.pastPlanned})` : '—'} />
        <Row k="Free time in your study hours" v={formatMinutes(a.availableMinutes)} />
      </dl>
    </Card>
  );
}
