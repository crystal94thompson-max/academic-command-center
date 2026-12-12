import { CalendarPlus, ChevronLeft, ChevronRight, Download, Eye, EyeOff, FileUp, Pencil, Plus, Printer, Search, Timer, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { saveCalendar } from '../db/calendarActions';
import { deleteRecord } from '../db/repository';
import type { CalendarView, CustomCalendar } from '../db/schema';
import { addDays, dateKey, parseDateKey, startOfDay } from '../lib/academics';
import { collectOccurrences, filterOccurrences, shiftAnchor, viewRange, type Occ } from '../lib/calendar';
import { buildIcs, occurrencesToIcs } from '../lib/ics';
import { detectIssues } from '../lib/scheduling';
import { useNow, useScheduleData } from '../hooks/useCalendarData';
import { usePreferences } from '../state/PreferencesContext';
import { useToast } from '../state/Toast';
import { COURSE_COLORS } from '../components/dashboard/context';
import { ColorPicker, FormModal } from '../components/dashboard/forms';
import { downloadText, fmtDay, occColor, safeFileName, Swatch, useCalendars, useCourseOpts } from '../components/schedule/bits';
import { IcsImportDialog } from '../components/schedule/ImportExport';
import { useScheduleUI } from '../components/schedule/ScheduleUI';
import { TimeGrid } from '../components/schedule/TimeGrid';
import { AgendaView, MonthGrid, SemesterView, TimelineView, YearView } from '../components/schedule/views';
import { Button, ConfirmDialog, Modal, Notice, PageHeader, SelectInput, TextInput } from '../components/ui';
import { useAssignmentPanel } from '../components/assignments/PanelProvider';

const VIEWS: { id: CalendarView; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'semester', label: 'Semester' },
  { id: 'year', label: 'Year' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'timeline', label: 'Timeline' },
];

export default function Calendar() {
  const data = useScheduleData();
  const { prefs, update } = usePreferences();
  const ui = useScheduleUI();
  const { openAssignment } = useAssignmentPanel();
  const toast = useToast();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const cal = prefs.calendarUI;
  const view = cal.view;
  const anchor = cal.anchor ? parseDateKey(cal.anchor) : startOfDay(now);
  const setUI = (patch: Partial<typeof cal>) => update({ calendarUI: { ...cal, ...patch } });
  const [showFilters, setShowFilters] = useState(false);
  const [importing, setImporting] = useState(false);
  const [creating, setCreating] = useState<{ start: Date; end: Date; allDay: boolean } | null>(null);
  const [calForm, setCalForm] = useState<CustomCalendar | 'new' | null>(null);
  const [deleteCal, setDeleteCal] = useState<CustomCalendar | null>(null);
  const calendars = useCalendars(data);
  const courseOpts = useCourseOpts(data);

  // ?date=2027-01-12&view=day deep links (from the dashboard and planner).
  useEffect(() => {
    const d = params.get('date');
    const v = params.get('view') as CalendarView | null;
    if (d || v) {
      void update({ calendarUI: { ...cal, anchor: d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : cal.anchor, view: v && VIEWS.some((x) => x.id === v) ? v : cal.view } });
      setParams({}, { replace: true });
    }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const terms = useMemo(() => [...(data?.terms ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)), [data?.terms]);
  const term = terms.find((t) => t.id === cal.termId) ?? terms.find((t) => t.startDate <= dateKey(anchor) && (!t.endDate || t.endDate >= dateKey(anchor))) ?? terms.find((t) => t.status === 'current') ?? terms[0];

  const range = useMemo(() => {
    if ((view === 'semester' || view === 'timeline') && term) return { from: parseDateKey(term.startDate), to: addDays(term.endDate ? parseDateKey(term.endDate) : addDays(parseDateKey(term.startDate), 120), 1) };
    return viewRange(view, anchor, prefs.weekStartsOn);
  }, [view, anchor.getTime(), prefs.weekStartsOn, term?.id, term?.startDate, term?.endDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => (data ? collectOccurrences(data, range.from, range.to, { showDone: cal.showDone, showCancelled: true }) : []), [data, range.from.getTime(), range.to.getTime(), cal.showDone]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => filterOccurrences(all, { hidden: cal.hidden, courseId: cal.courseId, q: cal.q }), [all, cal.hidden, cal.courseId, cal.q]);
  const courses = useMemo(() => new Map((data?.courses ?? []).map((c) => [c.id, c])), [data?.courses]);
  const colorOf = (o: Occ) => occColor(o, calendars, courses);

  const issues = useMemo(() => {
    if (!data || !['day', 'week'].includes(view)) return [];
    return detectIssues({ occurrences: all.filter((o) => !o.cancelled), assignments: data.assignments, steps: data.steps, sessions: data.sessions, exams: data.exams, planning: prefs.planning, from: range.from, to: range.to, now }).filter((i) => i.kind !== 'unscheduled' && i.kind !== 'exam_prep');
  }, [all, data, view, range.from.getTime(), prefs.planning]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <div aria-busy="true" />;

  const go = (d: Date, v?: CalendarView) => setUI({ anchor: dateKey(d), ...(v ? { view: v } : {}) });
  const label = (() => {
    switch (view) {
      case 'day':
        return fmtDay(anchor, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      case 'week': {
        const e = addDays(range.to, -1);
        return `${fmtDay(range.from, { month: 'short', day: 'numeric' })} – ${fmtDay(e, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      }
      case 'month':
        return anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      case 'year':
        return String(anchor.getFullYear());
      case 'agenda':
        return `Next 30 days from ${fmtDay(anchor, { month: 'short', day: 'numeric' })}`;
      default:
        return term ? term.name : 'No term yet';
    }
  })();
  const navigable = !(view === 'semester' || view === 'timeline');
  const days = view === 'day' ? [anchor] : Array.from({ length: 7 }, (_, i) => addDays(range.from, i));

  const exportRows = (list: Occ[], name: string) => {
    const label = (k: string) => calendars.find((c) => c.key === k)?.label ?? k;
    const ics = buildIcs(occurrencesToIcs(list, label), { name });
    downloadText(`${safeFileName(name)}.ics`, ics);
    toast(`Downloaded ${list.filter((o) => !o.cancelled).length} item${list.length === 1 ? '' : 's'} as an .ics file.`);
  };

  const hiddenCount = cal.hidden.filter((k) => calendars.some((c) => c.key === k)).length;
  const filtersOn = (cal.courseId ? 1 : 0) + (cal.q ? 1 : 0) + (cal.showDone ? 1 : 0);

  return (
    <div className="calendar-page">
      <PageHeader
        eyebrow="Schedule"
        title="Academic Calendar"
        lede="Classes, deadlines, exams, clinicals, study blocks and everything else — in one place. Nothing is moved without you."
        action={
          <div className="toolbar print-hide">
            <Button variant="primary" onClick={() => ui.newEvent({ start: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 9), end: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 10) })}>
              <Plus size={18} aria-hidden /> New event
            </Button>
            <Button onClick={() => ui.newBlock({ start: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 16), end: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 16, 50) })}>
              <Timer size={18} aria-hidden /> Time block
            </Button>
          </div>
        }
      />

      <div className="cal-toolbar print-hide">
        <div className="cal-nav">
          {navigable && (
            <>
              <Button size="sm" onClick={() => go(shiftAnchor(view, anchor, -1))} aria-label={`Previous ${view}`}>
                <ChevronLeft size={18} aria-hidden />
              </Button>
              <Button size="sm" onClick={() => go(startOfDay(now))}>
                Today
              </Button>
              <Button size="sm" onClick={() => go(shiftAnchor(view, anchor, 1))} aria-label={`Next ${view}`}>
                <ChevronRight size={18} aria-hidden />
              </Button>
              <label className="visually-hidden" htmlFor="cal-jump">
                Jump to date
              </label>
              <input id="cal-jump" type="date" className="input input-sm cal-jump" value={dateKey(anchor)} onChange={(e) => e.target.value && go(parseDateKey(e.target.value))} />
            </>
          )}
          {!navigable && terms.length > 0 && (
            <SelectInput label="Term" value={term?.id ?? ''} onChange={(x) => setUI({ termId: x || null })} options={terms.map((t) => ({ value: t.id, label: t.name }))} />
          )}
        </div>
        <div className="view-switch" role="group" aria-label="Calendar view">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className={`view-btn ${view === v.id ? 'is-active' : ''}`} aria-pressed={view === v.id} onClick={() => setUI({ view: v.id })}>
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <h2 className="cal-label" aria-live="polite">
        {label}
      </h2>

      <div className="cal-layout">
        <aside className="cal-side print-hide" aria-label="Calendars and filters">
          <details className="cal-side-section" open>
            <summary>
              Calendars{hiddenCount ? ` · ${hiddenCount} hidden` : ''}
            </summary>
            <ul className="cal-list">
              {calendars.map((c) => {
                const on = !cal.hidden.includes(c.key);
                const custom = data.calendars.find((x) => `custom:${x.id}` === c.key);
                return (
                  <li key={c.key}>
                    <label className="check">
                      <input type="checkbox" checked={on} onChange={(e) => setUI({ hidden: e.target.checked ? cal.hidden.filter((k) => k !== c.key) : [...cal.hidden, c.key] })} />
                      <Swatch color={c.color} /> {c.label}
                    </label>
                    {custom ? (
                      <span className="row-actions">
                        <button type="button" className="icon-btn" aria-label={`Edit ${c.label}`} onClick={() => setCalForm(custom)}>
                          <Pencil size={14} aria-hidden />
                        </button>
                        <button type="button" className="icon-btn" aria-label={`Delete ${c.label}`} onClick={() => setDeleteCal(custom)}>
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </span>
                    ) : (
                      <BuiltInColor label={c.label} value={c.color} onChange={(color) => setUI({ colors: { ...cal.colors, [c.key]: color } })} />
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="toolbar">
              <Button size="sm" variant="ghost" onClick={() => setUI({ hidden: [] })}>
                <Eye size={14} aria-hidden /> Show all
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setUI({ hidden: calendars.map((c) => c.key) })}>
                <EyeOff size={14} aria-hidden /> Hide all
              </Button>
              <Button size="sm" onClick={() => setCalForm('new')}>
                <Plus size={14} aria-hidden /> New calendar
              </Button>
            </div>
            <p className="small muted">Course work uses each course’s colour.</p>
          </details>

          <details className="cal-side-section" open={showFilters || filtersOn > 0} onToggle={(e) => setShowFilters((e.target as HTMLDetailsElement).open)}>
            <summary>Filter{filtersOn ? ` · ${filtersOn} on` : ''}</summary>
            <div className="stack-sm">
              <div className="field">
                <label htmlFor="cal-q">
                  <Search size={14} aria-hidden /> Search
                </label>
                <input id="cal-q" className="input" type="search" value={cal.q} onChange={(e) => setUI({ q: e.target.value })} placeholder="Title or place" />
              </div>
              <SelectInput label="Course" value={cal.courseId ?? ''} onChange={(x) => setUI({ courseId: x || null })} options={courseOpts} emptyLabel="All courses" />
              <label className="check">
                <input type="checkbox" checked={cal.showDone} onChange={(e) => setUI({ showDone: e.target.checked })} /> Show finished work and completed blocks
              </label>
              {filtersOn > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setUI({ q: '', courseId: null, showDone: false })}>
                  Clear filters
                </Button>
              )}
            </div>
          </details>

          <details className="cal-side-section">
            <summary>Import, export & print</summary>
            <div className="stack-sm">
              <Button size="sm" onClick={() => setImporting(true)}>
                <FileUp size={16} aria-hidden /> Import .ics file
              </Button>
              <Button size="sm" onClick={() => exportRows(rows, `Academic calendar ${label}`)}>
                <Download size={16} aria-hidden /> Export what is shown (.ics)
              </Button>
              {term && (
                <Button
                  size="sm"
                  onClick={() => {
                    const from = parseDateKey(term.startDate);
                    const to = addDays(term.endDate ? parseDateKey(term.endDate) : addDays(from, 120), 1);
                    exportRows(filterOccurrences(collectOccurrences(data, from, to), { hidden: cal.hidden }), `${term.name} schedule`);
                  }}
                >
                  <CalendarPlus size={16} aria-hidden /> Export {term.name} (.ics)
                </Button>
              )}
              <Button size="sm" onClick={() => window.print()}>
                <Printer size={16} aria-hidden /> Print this view
              </Button>
              <p className="small muted">Files work with Google, Apple and Outlook calendars. Live two-way sync is not connected — see <Link to="/settings#integrations">Settings › Connections › Calendar sync</Link>.</p>
            </div>
          </details>
        </aside>

        <section className="cal-main" aria-label={`${VIEWS.find((v) => v.id === view)?.label} view`}>
          {issues.length > 0 && (
            <Notice tone="gold">
              {issues.length} schedule {issues.length === 1 ? 'issue' : 'issues'} in this {view}: {issues[0].title}
              {issues.length > 1 ? ` and ${issues.length - 1} more` : ''}.{' '}
              <Link to="/schedule?tab=insights">Review suggestions</Link> — nothing is changed automatically.
            </Notice>
          )}
          {(view === 'day' || view === 'week') && (
            <TimeGrid days={days} rows={rows} colorOf={colorOf} now={now} timeFormat={prefs.timeFormat} onOpen={ui.openOcc} onMove={ui.moveOcc} onCreate={(start, end, allDay) => setCreating({ start, end, allDay })} onPickDay={(d) => go(d, 'day')} scrollHour={Math.max(0, Number(prefs.planning.dayStart.slice(0, 2)) - 1)} />
          )}
          {view === 'month' && <MonthGrid from={range.from} to={range.to} month={anchor.getMonth()} rows={rows} colorOf={colorOf} now={now} timeFormat={prefs.timeFormat} onOpen={ui.openOcc} onMove={ui.moveOcc} onCreate={(start, end, allDay) => setCreating({ start, end, allDay })} onPickDay={(d) => go(d, 'day')} weekStartsOn={prefs.weekStartsOn} />}
          {view === 'year' && <YearView year={anchor.getFullYear()} rows={rows} now={now} onPickDay={(d) => go(d, 'day')} weekStartsOn={prefs.weekStartsOn} />}
          {view === 'agenda' && <AgendaView from={anchor} days={30} rows={rows} colorOf={colorOf} now={now} timeFormat={prefs.timeFormat} onOpen={ui.openOcc} />}
          {view === 'semester' && (term ? <SemesterView term={term} rows={rows} colorOf={colorOf} now={now} timeFormat={prefs.timeFormat} onOpen={ui.openOcc} weekStartsOn={prefs.weekStartsOn} onPickWeek={(d) => go(d, 'week')} /> : <NoTerm />)}
          {view === 'timeline' &&
            (term ? (
              <TimelineView
                term={term}
                data={{ courses: data.courses, exams: data.exams, assignments: data.assignments, rotations: data.rotations, events: data.events }}
                now={now}
                onOpenRef={(ref) => {
                  if (ref.table === 'assignments') return openAssignment(ref.id);
                  const occ = all.find((o) => o.source.table === ref.table && o.source.id === ref.id);
                  if (occ) ui.openOcc(occ);
                  else if (ref.table === 'clinicalRotations') ui.rotation(ref.id);
                }}
              />
            ) : (
              <NoTerm />
            ))}
          <p className="small muted print-hide">
            Times are shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}.{prefs.timezone && prefs.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone ? ` Your saved time zone is ${prefs.timezone}; times follow this device.` : ''}
          </p>
        </section>
      </div>

      {importing && <IcsImportDialog data={data} onClose={() => setImporting(false)} />}
      <Modal
        open={!!creating}
        onClose={() => setCreating(null)}
        title="Add to your calendar"
        actions={
          <Button variant="secondary" onClick={() => setCreating(null)}>
            Cancel
          </Button>
        }
      >
        {creating && (
          <div className="stack-sm">
            <p className="small">
              {fmtDay(creating.start, { weekday: 'long', month: 'long', day: 'numeric' })}, {creating.start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} – {creating.end.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
            </p>
            <div className="choice-grid">
              <Button
                variant="primary"
                onClick={() => {
                  const c = creating;
                  setCreating(null);
                  ui.newEvent({ start: c.start, end: c.end, allDay: c.allDay });
                }}
              >
                <CalendarPlus size={18} aria-hidden /> Event
              </Button>
              <Button
                onClick={() => {
                  const c = creating;
                  setCreating(null);
                  ui.newBlock({ start: c.start, end: c.end });
                }}
              >
                <Timer size={18} aria-hidden /> Time block
              </Button>
            </div>
          </div>
        )}
      </Modal>
      {calForm && <CalendarForm cal={calForm === 'new' ? undefined : calForm} onClose={() => setCalForm(null)} />}
      <ConfirmDialog
        open={!!deleteCal}
        title={`Delete the “${deleteCal?.name}” calendar?`}
        body={<p>Its events are kept and move back to their built-in calendar. Only the calendar itself is deleted.</p>}
        confirmLabel="Delete calendar"
        onCancel={() => setDeleteCal(null)}
        onConfirm={async () => {
          await deleteRecord('calendars', deleteCal!.id);
          await setUI({ hidden: cal.hidden.filter((k) => k !== `custom:${deleteCal!.id}`) });
          toast('Calendar deleted. Its events were kept.');
          setDeleteCal(null);
        }}
      />
    </div>
  );
}

function NoTerm() {
  return (
    <Notice tone="sage">
      Add a term with its dates to see the semester view and timeline. <Link to="/courses/manage/terms">Add a term</Link>
    </Notice>
  );
}

function BuiltInColor({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <select className="select select-xs color-select" aria-label={`Colour for ${label}`} value={COURSE_COLORS.some((c) => c.value.toLowerCase() === value.toLowerCase()) ? COURSE_COLORS.find((c) => c.value.toLowerCase() === value.toLowerCase())!.value : ''} onChange={(e) => e.target.value && onChange(e.target.value)}>
      <option value="">Default</option>
      {COURSE_COLORS.map((c) => (
        <option key={c.value} value={c.value}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

function CalendarForm({ cal, onClose }: { cal?: CustomCalendar; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(cal?.name ?? '');
  const [color, setColor] = useState(cal?.color ?? COURSE_COLORS[4].value);
  const [error, setError] = useState<string | undefined>();
  return (
    <FormModal
      title={cal ? 'Edit calendar' : 'New calendar'}
      onClose={onClose}
      onSubmit={async () => {
        if (!name.trim()) {
          setError('Give the calendar a name.');
          return false;
        }
        await saveCalendar({ name, color }, cal?.id);
        toast(cal ? 'Calendar saved.' : `Added the “${name.trim()}” calendar.`);
      }}
    >
      <TextInput label="Name" value={name} onChange={setName} required error={error} autoFocus placeholder="e.g. Volunteering" />
      <ColorPicker value={color} onChange={setColor} />
    </FormModal>
  );
}
