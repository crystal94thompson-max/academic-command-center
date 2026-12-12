import { Plus } from 'lucide-react';
import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Term } from '../../db/schema';
import { addDays, dateKey, formatMinutes, parseDateKey, startOfDay } from '../../lib/academics';
import { onDay, type Occ } from '../../lib/calendar';
import { busyItems, termTimeline, type TermTimeline } from '../../lib/scheduling';
import { ProgressBar } from '../ui';
import { fmtDay, occTimeLabel, shortTime, WEEKDAY_SHORT } from './bits';
import { canMove, OccBody, OccChip } from './TimeGrid';

interface Common {
  rows: Occ[];
  colorOf: (o: Occ) => string;
  now: Date;
  timeFormat: '12h' | '24h';
  onOpen: (o: Occ) => void;
}

/* ───────────────────────── Month ───────────────────────── */

export function MonthGrid({ from, to, month, rows, colorOf, now, timeFormat, onOpen, onMove, onCreate, onPickDay, weekStartsOn }: Common & { from: Date; to: Date; month: number; onMove: (o: Occ, s: Date, e: Date) => void; onCreate: (s: Date, e: Date, allDay: boolean) => void; onPickDay: (d: Date) => void; weekStartsOn: 0 | 1 }) {
  const days: Date[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
  const today = dateKey(now);
  const [drag, setDrag] = useState<{ occ: Occ; over: string | null; moved: boolean; x0: number; y0: number; id: number } | null>(null);
  const ref = useRef(drag);
  ref.current = drag;
  const cellAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-date]') as HTMLElement | null)?.dataset.date ?? null;
  const up = (e: RPointerEvent) => {
    const d = ref.current;
    if (!d || d.id !== e.pointerId) return;
    setDrag(null);
    if (!d.moved) return onOpen(d.occ);
    if (!d.over || d.over === dateKey(d.occ.start)) return;
    const shift = Math.round((parseDateKey(d.over).getTime() - startOfDay(d.occ.start).getTime()) / 864e5);
    const s = addDays(d.occ.start, shift);
    onMove(d.occ, s, new Date(s.getTime() + (d.occ.end.getTime() - d.occ.start.getTime())));
  };
  return (
    <div className={`month-grid ${drag?.moved ? 'is-dragging' : ''}`}>
      <div className="month-head" aria-hidden>
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i}>{WEEKDAY_SHORT[(i + weekStartsOn) % 7]}</div>
        ))}
      </div>
      <div className="month-body">
        {days.map((d) => {
          const k = dateKey(d);
          const items = onDay(rows, d);
          const shown = items.slice(0, 4);
          return (
            <div key={k} data-date={k} className={`month-cell ${d.getMonth() !== month ? 'is-other' : ''} ${k === today ? 'is-today' : ''} ${drag?.moved && drag.over === k ? 'is-over' : ''}`}>
              <div className="month-cell-head">
                <button type="button" className="month-daynum" onClick={() => onPickDay(d)} aria-label={`${fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${items.length} item${items.length === 1 ? '' : 's'}`}>
                  {d.getDate()}
                </button>
                <button type="button" className="month-add" onClick={() => onCreate(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9), new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10), false)} aria-label={`Add on ${fmtDay(d, { month: 'long', day: 'numeric' })}`}>
                  <Plus size={14} aria-hidden />
                </button>
              </div>
              <ul className="month-items">
                {shown.map((o) => (
                  <li key={o.key}>
                    <button
                      type="button"
                      className={`occ-chip kind-${o.kind} ${o.cancelled ? 'is-cancelled' : ''} ${o.done ? 'is-done' : ''} ${drag?.occ.key === o.key && drag.moved ? 'is-ghosted' : ''}`}
                      style={{ ['--c' as string]: colorOf(o) }}
                      onPointerDown={(e) => {
                        if (!canMove(o) || e.button !== 0) return;
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        setDrag({ occ: o, over: k, moved: false, x0: e.clientX, y0: e.clientY, id: e.pointerId });
                      }}
                      onPointerMove={(e) => {
                        const d0 = ref.current;
                        if (!d0 || d0.id !== e.pointerId) return;
                        const moved = d0.moved || Math.abs(e.clientX - d0.x0) + Math.abs(e.clientY - d0.y0) > 6;
                        setDrag({ ...d0, moved, over: cellAt(e.clientX, e.clientY) ?? d0.over });
                      }}
                      onPointerUp={up}
                      onPointerCancel={() => setDrag(null)}
                      onClick={(e) => {
                        if (e.detail === 0 || !canMove(o)) onOpen(o);
                      }}
                      onKeyDown={(e) => {
                        if (!e.altKey || !canMove(o) || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                        e.preventDefault();
                        const n = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -7 : 7;
                        const s = addDays(o.start, n);
                        onMove(o, s, new Date(s.getTime() + (o.end.getTime() - o.start.getTime())));
                      }}
                    >
                      <span className="occ-chip-title">{o.title}</span>{' '}
                      {!o.allDay && <span className="occ-chip-time">{shortTime(o.start, timeFormat)}</span>}
                      <span className="visually-hidden">
                        , {occTimeLabel(o, timeFormat)}
                        {o.cancelled ? ', cancelled' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {items.length > shown.length && (
                <button type="button" className="link-btn small month-more" onClick={() => onPickDay(d)}>
                  {items.length - shown.length} more
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="small muted print-hide">Drag an item to another day to move it (Alt + arrow keys from the keyboard). Moving an official deadline or exam always asks first.</p>
    </div>
  );
}

/* ───────────────────────── Year ───────────────────────── */

export function YearView({ year, rows, now, onPickDay, weekStartsOn }: { year: number; rows: Occ[]; now: Date; onPickDay: (d: Date) => void; weekStartsOn: 0 | 1 }) {
  const counts = new Map<string, { n: number; deadline: boolean; exam: boolean; brk: boolean }>();
  for (const o of rows) {
    for (let d = startOfDay(o.start); d < (o.allDay ? o.end : addDays(startOfDay(o.start), 1)); d = addDays(d, 1)) {
      const k = dateKey(d);
      const c = counts.get(k) ?? { n: 0, deadline: false, exam: false, brk: false };
      c.n++;
      if (o.kind === 'assignment') c.deadline = true;
      if (o.kind === 'exam') c.exam = true;
      if (o.kind === 'break' || o.calendar === 'holiday') c.brk = true;
      counts.set(k, c);
    }
  }
  const today = dateKey(now);
  return (
    <div className="year-grid">
      {Array.from({ length: 12 }, (_, m) => {
        const first = new Date(year, m, 1);
        const lead = (first.getDay() - weekStartsOn + 7) % 7;
        const len = new Date(year, m + 1, 0).getDate();
        return (
          <section key={m} className="year-month" aria-label={first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}>
            <h3>{first.toLocaleDateString(undefined, { month: 'long' })}</h3>
            <div className="year-days">
              {Array.from({ length: 7 }, (_, i) => (
                <span key={`h${i}`} className="year-dow" aria-hidden>
                  {WEEKDAY_SHORT[(i + weekStartsOn) % 7][0]}
                </span>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <span key={`p${i}`} aria-hidden />
              ))}
              {Array.from({ length: len }, (_, i) => {
                const d = new Date(year, m, i + 1);
                const k = dateKey(d);
                const c = counts.get(k);
                const level = !c ? 0 : c.n >= 6 ? 3 : c.n >= 3 ? 2 : 1;
                const marks = [c?.exam && 'exam', c?.deadline && 'deadline', c?.brk && 'break or holiday'].filter(Boolean).join(', ');
                return (
                  <button key={k} type="button" className={`year-day lvl-${level} ${k === today ? 'is-today' : ''} ${c?.exam ? 'has-exam' : c?.deadline ? 'has-deadline' : ''} ${c?.brk ? 'has-break' : ''}`} onClick={() => onPickDay(d)} aria-label={`${fmtDay(d, { month: 'long', day: 'numeric' })}: ${c?.n ?? 0} item${c?.n === 1 ? '' : 's'}${marks ? ` (${marks})` : ''}`}>
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      <p className="small muted year-legend">Darker days are busier. A rose ring marks an exam, a mauve dot a deadline, a dashed outline a break or holiday.</p>
    </div>
  );
}

/* ───────────────────────── Agenda ───────────────────────── */

export function AgendaView({ from, days, rows, colorOf, now, timeFormat, onOpen }: Common & { from: Date; days: number }) {
  const groups: { d: Date; items: Occ[] }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const items = onDay(rows, d);
    if (items.length) groups.push({ d, items });
  }
  if (!groups.length) return <p className="muted">Nothing scheduled in the next {days} days with the calendars and filters you have on.</p>;
  return (
    <div className="agenda">
      {groups.map(({ d, items }) => (
        <section key={dateKey(d)} className="agenda-day" aria-labelledby={`ag-${dateKey(d)}`}>
          <h3 id={`ag-${dateKey(d)}`} className={dateKey(d) === dateKey(now) ? 'is-today' : ''}>
            {dateKey(d) === dateKey(now) ? 'Today · ' : ''}
            {fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}
          </h3>
          <ul className="list">
            {items.map((o) => (
              <li key={o.key}>
                <button type="button" className={`agenda-item kind-${o.kind} ${o.cancelled ? 'is-cancelled' : ''} ${o.done ? 'is-done' : ''}`} style={{ ['--c' as string]: colorOf(o) }} onClick={() => onOpen(o)}>
                  <span className="agenda-time">{occTimeLabel(o, timeFormat)}</span>
                  <span className="agenda-body">
                    <OccBody o={o} timeFormat={timeFormat} short />
                    {o.assignment && o.kind === 'assignment' && (
                      <span className="small muted" style={{ display: 'block' }}>
                        {o.assignment.progress != null ? `${o.assignment.progress}% done` : 'Progress not tracked'}
                        {o.assignment.remainingMinutes != null ? ` · about ${formatMinutes(o.assignment.remainingMinutes)} left` : ''}
                        {o.assignment.targetAt ? ` · your target ${fmtDay(new Date(o.assignment.targetAt))}` : ''}
                      </span>
                    )}
                    {o.cancelled && <span className="small muted" style={{ display: 'block' }}>{o.changed ?? 'Cancelled'}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ───────────────────────── Semester ───────────────────────── */

export function SemesterView({ term, rows, now, weekStartsOn, onPickWeek, onOpen, timeFormat, colorOf }: Common & { term: Term; weekStartsOn: 0 | 1; onPickWeek: (d: Date) => void }) {
  const start = parseDateKey(term.startDate);
  const end = term.endDate ? parseDateKey(term.endDate) : addDays(start, 7 * 16);
  const firstWeek = addDays(start, -((start.getDay() - weekStartsOn + 7) % 7));
  const weeks: Date[] = [];
  for (let w = firstWeek; w <= end; w = addDays(w, 7)) weeks.push(w);
  return (
    <div className="semester">
      <table className="data-table semester-table">
        <caption className="visually-hidden">Weeks of {term.name}</caption>
        <thead>
          <tr>
            <th scope="col">Week</th>
            <th scope="col">Scheduled</th>
            <th scope="col">Deadlines, exams and key dates</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w, i) => {
            const wEnd = addDays(w, 7);
            const inWeek = rows.filter((o) => o.start < wEnd && (o.end > w || (o.point && o.start >= w)));
            const mins = busyItems(inWeek).reduce((n, o) => n + Math.round((Math.min(o.end.getTime(), wEnd.getTime()) - Math.max(o.start.getTime(), w.getTime())) / 60000), 0);
            const key = inWeek.filter((o) => ['assignment', 'exam', 'term', 'break'].includes(o.kind) || o.calendar === 'holiday' || o.calendar === 'registration' || o.calendar === 'milestone');
            const current = now >= w && now < wEnd;
            const isBreak = inWeek.some((o) => o.kind === 'break');
            return (
              <tr key={dateKey(w)} className={`${current ? 'is-current' : ''} ${isBreak ? 'is-break' : ''}`}>
                <th scope="row">
                  <button type="button" className="link-btn" onClick={() => onPickWeek(w)}>
                    Week {i + 1}
                  </button>
                  <span className="small muted" style={{ display: 'block' }}>
                    {fmtDay(w, { month: 'short', day: 'numeric' })} – {fmtDay(addDays(w, 6), { month: 'short', day: 'numeric' })}
                    {current ? ' · this week' : ''}
                  </span>
                </th>
                <td>{mins ? formatMinutes(mins) : '—'}</td>
                <td>
                  {key.length === 0 ? (
                    <span className="muted small">—</span>
                  ) : (
                    <ul className="chip-row">
                      {key.slice(0, 6).map((o) => (
                        <li key={o.key}>
                          <OccChip o={o} color={colorOf(o)} timeFormat={timeFormat} onClick={() => onOpen(o)} />
                        </li>
                      ))}
                      {key.length > 6 && <li className="small muted">+{key.length - 6} more</li>}
                    </ul>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ───────────────────────── Academic timeline ───────────────────────── */

const MILESTONE_LABEL: Record<string, string> = { term: 'Term', registration: 'Registration & deadlines', break: 'Break', exam: 'Exam', clinical: 'Clinical rotation', project: 'Major project', milestone: 'Milestone', event: 'School date' };

export function TimelineView({ term, data, now, onOpenRef }: { term: Term; data: Parameters<typeof termTimeline>[1]; now: Date; onOpenRef: (ref: { table: string; id: string }) => void }) {
  const tl: TermTimeline = termTimeline(term, data, now);
  const today = dateKey(now);
  let nowPlaced = false;
  return (
    <div className="timeline-view">
      <div className="timeline-progress">
        {tl.percent != null ? <ProgressBar value={tl.percent} label={`${term.name} is ${tl.percent}% through`} /> : <p className="small muted">This term has no end date, so progress cannot be worked out.</p>}
        <dl className="detail-list compact">
          {tl.totalWeeks != null && (
            <div>
              <dt>Length</dt>
              <dd>
                {tl.totalWeeks} weeks{tl.instructionalWeeks != null && tl.instructionalWeeks !== tl.totalWeeks ? ` (${tl.instructionalWeeks} instructional)` : ''}
              </dd>
            </div>
          )}
          {tl.phase === 'in_progress' && tl.weeksRemaining != null && (
            <div>
              <dt>Remaining</dt>
              <dd>
                {tl.instructionalWeeksRemaining} instructional week{tl.instructionalWeeksRemaining === 1 ? '' : 's'} left{tl.weeksRemaining !== tl.instructionalWeeksRemaining ? ` (${tl.weeksRemaining} calendar weeks)` : ''}
              </dd>
            </div>
          )}
          {tl.phase === 'upcoming' && (
            <div>
              <dt>Status</dt>
              <dd>Not started yet</dd>
            </div>
          )}
          {tl.phase === 'ended' && (
            <div>
              <dt>Status</dt>
              <dd>Finished</dd>
            </div>
          )}
        </dl>
        <p className="small muted">Worked out from the dates saved for {term.name}. Breaks are not counted as instructional time.</p>
      </div>
      {tl.milestones.length === 0 ? (
        <p className="muted">No dates yet. Add term dates, exams and major assignments to see them here.</p>
      ) : (
        <ol className="timeline">
          {tl.milestones.map((m, i) => {
            const marker = !nowPlaced && m.date >= today;
            if (marker) nowPlaced = true;
            return (
              <li key={`${m.date}-${m.label}-${i}`} className={`tl-item tl-${m.kind} ${m.date < today ? 'is-past' : ''}`}>
                {marker && (
                  <div className="tl-now" aria-label="Today">
                    Today
                  </div>
                )}
                <span className="tl-date">
                  {fmtDay(parseDateKey(m.date), { month: 'short', day: 'numeric' })}
                  {m.end && m.end !== m.date ? ` – ${fmtDay(parseDateKey(m.end), { month: 'short', day: 'numeric' })}` : ''}
                </span>
                <span className="tl-body">
                  {m.ref && m.ref.table !== 'terms' ? (
                    <button type="button" className="link-btn" onClick={() => onOpenRef(m.ref!)}>
                      {m.label}
                    </button>
                  ) : (
                    m.label
                  )}
                  <span className="small muted" style={{ display: 'block' }}>
                    {MILESTONE_LABEL[m.kind]}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

