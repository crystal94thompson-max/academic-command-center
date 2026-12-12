import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Assignment } from '../../db/schema';
import { addDays, dateKey, isDone, startOfWeek } from '../../lib/academics';
import { formatTime } from '../../lib/format';
import { usePreferences } from '../../state/PreferencesContext';
import { Button } from '../ui';
import type { AssignmentModel } from './model';

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Month calendar of due dates. On phones it becomes an agenda of days with work due. */
export function MonthCalendar({ list, model, onOpen }: { list: Assignment[]; model: AssignmentModel; onOpen: (id: string) => void }) {
  const { prefs, update } = usePreferences();
  const ui = prefs.assignmentsUI;
  const key = ui.calendarMonth ?? monthKey(model.now);
  const [y, m] = key.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const setMonth = (d: Date | null) => update({ assignmentsUI: { ...ui, calendarMonth: d ? monthKey(d) : null } });
  const gridStart = startOfWeek(first, model.weekStartsOn);
  const days: Date[] = [];
  for (let d = gridStart; days.length < 42; d = addDays(d, 1)) days.push(d);
  while (days.length > 35 && days.slice(-7).every((d) => d.getMonth() !== m - 1)) days.splice(-7);
  const byDay = new Map<string, Assignment[]>();
  for (const a of list) {
    if (!a.dueAt) continue;
    const k = dateKey(new Date(a.dueAt));
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k)!.push(a);
  }
  const warn = new Map(model.warnings.map((w) => [w.date, w]));
  const today = dateKey(model.now);
  const undated = list.filter((a) => !a.dueAt && !isDone(a));
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const weekdayNames = days.slice(0, 7).map((d) => d.toLocaleDateString(undefined, { weekday: 'short' }));
  const inMonth = days.filter((d) => d.getMonth() === m - 1 && byDay.has(dateKey(d)));

  return (
    <section className="card cal" aria-label={`Calendar, ${title}`}>
      <div className="cal-head">
        <h2>{title}</h2>
        <span className="row-actions">
          <Button size="sm" variant="ghost" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(new Date(y, m - 2, 1))}>
            <ChevronLeft size={18} aria-hidden />
          </Button>
          <Button size="sm" onClick={() => setMonth(null)}>
            This month
          </Button>
          <Button size="sm" variant="ghost" className="icon-btn" aria-label="Next month" onClick={() => setMonth(new Date(y, m, 1))}>
            <ChevronRight size={18} aria-hidden />
          </Button>
        </span>
      </div>
      <div className="cal-grid" role="list">
        {weekdayNames.map((n) => (
          <div key={n} className="cal-dow" aria-hidden>
            {n}
          </div>
        ))}
        {days.map((d) => {
          const k = dateKey(d);
          const items = (byDay.get(k) ?? []).sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''));
          const w = warn.get(k);
          const out = d.getMonth() !== m - 1;
          return (
            <div key={k} role="listitem" className={`cal-day ${out ? 'is-out' : ''} ${k === today ? 'is-today' : ''} ${items.length ? 'has-items' : ''} ${w ? 'is-heavy' : ''}`} aria-label={`${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${items.length ? `, ${items.length} due` : ''}${w ? ', heavy day' : ''}`}>
              <div className="cal-date">
                <span>{d.getDate()}</span>
                <span className="cal-date-long">{d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
                {w && (
                  <span className="cal-warn" title={`${w.items.length} major assignments due`}>
                    <AlertTriangle size={14} aria-hidden />
                    <span className="visually-hidden">Heavy day</span>
                  </span>
                )}
              </div>
              {items.map((a) => {
                const c = a.courseId ? model.courseById.get(a.courseId) : undefined;
                return (
                  <button key={a.id} type="button" className={`cal-item ${isDone(a) ? 'is-done' : ''}`} onClick={() => onOpen(a.id)} style={{ borderLeftColor: c?.color ?? 'var(--taupe)' }}>
                    <span className="cal-time">{formatTime(a.dueAt!, prefs.timeFormat)}</span>
                    <span className="cal-title">{a.title}</span>
                    {c && <span className="visually-hidden">, {c.code}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      {inMonth.length === 0 && <p className="small muted cal-none">Nothing is due this month{list.length ? ' with these filters' : ''}.</p>}
      {undated.length > 0 && (
        <p className="small muted mt-3">
          {undated.length} open assignment{undated.length === 1 ? ' has' : 's have'} no due date and {undated.length === 1 ? 'is' : 'are'} not on the calendar.
        </p>
      )}
    </section>
  );
}
