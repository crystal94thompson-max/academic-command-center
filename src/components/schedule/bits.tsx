import { Bell, Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { Course, Weekday } from '../../db/schema';
import { allCalendars, type CalendarDef, type Occ } from '../../lib/calendar';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { courseOptions } from '../assignments/bits';

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const fmtTime = (d: Date, tf: '12h' | '24h') => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: tf === '12h' });
export const fmtDay = (d: Date, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) => d.toLocaleDateString(undefined, opts);

export function occTimeLabel(o: Occ, tf: '12h' | '24h') {
  if (o.allDay) return 'All day';
  if (o.point) return `${o.kind === 'target' ? 'Target' : 'Due'} ${fmtTime(o.start, tf)}`;
  return `${fmtTime(o.start, tf)} – ${fmtTime(o.end, tf)}`;
}

/** Calendars (built-in + yours) with your colour choices. */
export function useCalendars(data: ScheduleData | undefined): CalendarDef[] {
  const { prefs } = usePreferences();
  return allCalendars(data?.calendars ?? [], prefs.calendarUI.colors);
}

/** Course colour for course work, calendar colour otherwise — consistent everywhere. */
export function occColor(o: Occ, calendars: CalendarDef[], courses: Map<string, Course>): string {
  const courseColored = ['class', 'assignment', 'target', 'exam', 'block', 'session'].includes(o.kind);
  const c = o.courseId ? courses.get(o.courseId) : undefined;
  if (courseColored && c?.color) return c.color;
  return calendars.find((x) => x.key === o.calendar)?.color ?? '#C8B8AE';
}

export function useCourseOpts(data: ScheduleData | undefined) {
  const courses = (data?.courses ?? []).filter((c) => c.status === 'active' || c.status === 'planned');
  return courseOptions(courses, data?.terms ?? [], data?.schools ?? []);
}

export const REMINDER_CHOICES: { value: number; label: string }[] = [
  { value: 0, label: 'At the start' },
  { value: 5, label: '5 min before' },
  { value: 10, label: '10 min before' },
  { value: 15, label: '15 min before' },
  { value: 30, label: '30 min before' },
  { value: 60, label: '1 hour before' },
  { value: 120, label: '2 hours before' },
  { value: 1440, label: '1 day before' },
  { value: 2880, label: '2 days before' },
  { value: 10080, label: '1 week before' },
];
export const reminderLabel = (m: number) => REMINDER_CHOICES.find((c) => c.value === m)?.label ?? `${m} min before`;

/** Several reminders per item. In-app only — they show in the Reminders tray while the app is open. */
export function ReminderPicker({ value, onChange, hint }: { value: number[]; onChange: (v: number[]) => void; hint?: string }) {
  const id = useId();
  const [pick, setPick] = useState('15');
  const left = REMINDER_CHOICES.filter((c) => !value.includes(c.value));
  return (
    <fieldset className="fieldset">
      <legend>
        <Bell size={14} aria-hidden /> In-app reminders
      </legend>
      {value.length === 0 ? (
        <p className="small muted">None. Your default reminder times are used.</p>
      ) : (
        <ul className="chip-list">
          {[...value]
            .sort((a, b) => b - a)
            .map((m) => (
              <li key={m} className="chip">
                {reminderLabel(m)}
                <button type="button" className="chip-x" aria-label={`Remove reminder ${reminderLabel(m)}`} onClick={() => onChange(value.filter((x) => x !== m))}>
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
        </ul>
      )}
      {left.length > 0 && (
        <div className="inline-add">
          <label htmlFor={id} className="visually-hidden">
            Reminder time
          </label>
          <select id={id} className="select select-sm" value={left.some((c) => String(c.value) === pick) ? pick : String(left[0].value)} onChange={(e) => setPick(e.target.value)}>
            {left.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const v = Number(left.some((c) => String(c.value) === pick) ? pick : left[0].value);
              onChange([...value, v]);
            }}
          >
            <Plus size={14} aria-hidden /> Add reminder
          </button>
        </div>
      )}
      <p className="hint">{hint ?? 'Shown in the Reminders tray while the app is open. Phone, email and desktop notifications are not set up.'}</p>
    </fieldset>
  );
}

/** Day-of-week toggles. */
export function DayPicker({ value, onChange, error, legend = 'Days' }: { value: Weekday[]; onChange: (v: Weekday[]) => void; error?: string; legend?: string }) {
  const { prefs } = usePreferences();
  const order = prefs.weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="day-picker">
        {order.map((d) => (
          <label key={d} className={value.includes(d as Weekday) ? 'on' : ''}>
            <input type="checkbox" checked={value.includes(d as Weekday)} onChange={(e) => onChange(e.target.checked ? [...value, d as Weekday].sort() : value.filter((x) => x !== d))} />
            <span aria-hidden>{WEEKDAY_SHORT[d]}</span>
            <span className="visually-hidden">{WEEKDAY_LONG[d]}</span>
          </label>
        ))}
      </div>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </fieldset>
  );
}

export function Swatch({ color }: { color: string }) {
  return <span className="swatch" style={{ background: color }} aria-hidden />;
}

export const OCC_KIND_LABEL: Record<Occ['kind'], string> = {
  event: 'Event',
  class: 'Class session',
  clinical: 'Clinical shift',
  commitment: 'Commitment',
  block: 'Time block',
  assignment: 'Assignment deadline',
  target: 'Your target date',
  exam: 'Exam',
  term: 'Term date',
  break: 'Break',
  session: 'Class session',
};

/** Download text as a file (used for .ics export). */
export function downloadText(name: string, text: string, type = 'text/calendar') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeFileName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'calendar';

/** "7a", "2:30p" or "14:30" — fits in a month cell. */
export function shortTime(d: Date, timeFormat: '12h' | '24h') {
  if (timeFormat === '24h') return fmtTime(d, timeFormat);
  const h = d.getHours() % 12 || 12;
  const m = d.getMinutes();
  return `${h}${m ? `:${String(m).padStart(2, '0')}` : ''}${d.getHours() < 12 ? 'a' : 'p'}`;
}
