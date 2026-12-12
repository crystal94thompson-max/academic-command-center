import { Copy, Download, Paperclip, Trash2, Unlink, XCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { MAX_UPLOAD_BYTES, uploadDocument } from '../../db/actions';
import { ValidationError } from '../../db/assignmentActions';
import { deleteEvent, duplicateEvent, editRecurring, saveEvent, setEventCancelled, setOccurrenceCancelled, type EditScope } from '../../db/calendarActions';
import { db } from '../../db/database';
import { updateRecord } from '../../db/repository';
import type { CalendarEvent, EventCategory, EventRecurrence, Weekday } from '../../db/schema';
import { dateKey } from '../../lib/academics';
import { atTime, eventCalendarKey, eventOccurrences, hhmm } from '../../lib/calendar';
import { buildIcs } from '../../lib/ics';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { Button, ConfirmDialog, Modal, Notice, SelectInput, TextArea, TextInput } from '../ui';
import { DayPicker, downloadText, ReminderPicker, safeFileName, useCalendars, useCourseOpts } from './bits';

export interface NewEventDefaults {
  start?: Date;
  end?: Date;
  allDay?: boolean;
  calendar?: string;
  courseId?: string | null;
  title?: string;
}

const REPEAT_OPTIONS = [
  { value: '', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every other week' },
  { value: 'monthly', label: 'Every month (same date)' },
  { value: 'yearly', label: 'Every year' },
];

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Create or edit a calendar event. For a repeating event opened from one
 * occurrence, saving asks whether the change is for this occurrence, this
 * and following ones, or the whole series.
 */
export function EventDialog({ data, eventId, date, defaults, onClose, onOpenEvent }: { data: ScheduleData; eventId?: string; date?: string; defaults?: NewEventDefaults; onClose: () => void; onOpenEvent: (id: string, date?: string) => void }) {
  const ev = eventId ? data.events.find((e) => e.id === eventId) : undefined;
  if (eventId && !ev) {
    return (
      <FormModal title="Event not found" onClose={onClose}>
        <p>This event was deleted or archived.</p>
      </FormModal>
    );
  }
  return <EventForm key={`${eventId ?? 'new'}@${date ?? ''}`} data={data} ev={ev} date={date} defaults={defaults} onClose={onClose} onOpenEvent={onOpenEvent} />;
}

function EventForm({ data, ev, date, defaults, onClose, onOpenEvent }: { data: ScheduleData; ev?: CalendarEvent; date?: string; defaults?: NewEventDefaults; onClose: () => void; onOpenEvent: (id: string, date?: string) => void }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const calendars = useCalendars(data);
  const courseOpts = useCourseOpts(data);
  // The occurrence being edited (for repeating events), or the event itself.
  const occ = ev ? (date ? eventOccurrences(ev, new Date(`${date}T00:00:00`), new Date(new Date(`${date}T00:00:00`).getTime() + 864e5 * 2)).find((o) => o.date === date) : null) : null;
  const start0 = occ?.start ?? (ev ? new Date(ev.startsAt) : (defaults?.start ?? atTime(dateKey(new Date()), '09:00')));
  const allDay0 = ev ? ev.allDay === 1 : !!defaults?.allDay;
  const end0 = occ ? (allDay0 ? new Date(occ.end.getTime() - 864e5) : occ.end) : ev ? (ev.endsAt ? new Date(ev.endsAt) : null) : (defaults?.end ?? (allDay0 ? start0 : new Date(start0.getTime() + 3600000)));
  const [v, setV] = useState({
    title: ev?.title ?? occ?.title ?? defaults?.title ?? '',
    calendar: ev ? eventCalendarKey(ev) : (defaults?.calendar ?? 'personal'),
    courseId: ev?.courseId ?? defaults?.courseId ?? '',
    allDay: allDay0,
    date: dateKey(start0),
    start: allDay0 ? '09:00' : hhmm(start0),
    endDate: end0 ? dateKey(end0) : dateKey(start0),
    end: end0 && !allDay0 ? hhmm(end0) : '',
    location: occ?.location ?? ev?.location ?? '',
    meetingUrl: ev?.meetingUrl ?? '',
    notes: occ?.notes ?? ev?.notes ?? '',
    repeat: (ev?.recurrence?.frequency ?? '') as '' | EventRecurrence['frequency'],
    days: (ev?.recurrence?.daysOfWeek?.length ? ev.recurrence.daysOfWeek : [start0.getDay() as Weekday]) as Weekday[],
    ends: ev?.recurrence?.until ? 'until' : ev?.recurrence?.count ? 'count' : 'never',
    until: ev?.recurrence?.until ?? '',
    count: ev?.recurrence?.count ? String(ev.recurrence.count) : '10',
    reminders: ev?.reminderOffsets ?? [],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [askScope, setAskScope] = useState<null | (() => Promise<void>)>(null);
  const [scopePatch, setScopePatch] = useState<{ startsAt: string; endsAt: string | null; title: string; location: string; notes: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  const fileId = useId();
  const recurring = !!ev?.recurrence;
  const docs = ev ? data.eventDocs.filter((d) => d.eventId === ev.id) : [];
  const tzNote = ev?.timeZone && ev.timeZone !== deviceZone() && !allDay0 ? `Entered in ${ev.timeZone}: ${new Date(ev.startsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: ev.timeZone, timeZoneName: 'short' })}` : null;

  const build = () => {
    const startsAt = v.allDay ? atTime(v.date, '00:00') : atTime(v.date, v.start);
    let endsAt = v.allDay ? (v.endDate && v.endDate !== v.date ? atTime(v.endDate, '00:00') : null) : v.end ? atTime(v.date, v.end) : null;
    // A timed event ending at or before its start time runs past midnight.
    if (!v.allDay && endsAt && endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + 864e5);
    const cal = calendars.find((c) => c.key === v.calendar);
    const category: EventCategory = ev && eventCalendarKey(ev) === v.calendar ? ev.category : (cal?.category ?? 'personal');
    const recurrence: EventRecurrence | null = v.repeat
      ? { frequency: v.repeat, daysOfWeek: v.repeat === 'weekly' || v.repeat === 'biweekly' ? v.days : undefined, until: v.ends === 'until' ? v.until || null : null, count: v.ends === 'count' ? Number(v.count) : null }
      : null;
    return { startsAt, endsAt, category, recurrence, calendarId: v.calendar.startsWith('custom:') ? v.calendar.slice(7) : null };
  };

  const attach = async (id: string) => {
    for (const f of pendingFiles) await uploadDocument({ file: f, title: f.name.replace(/\.[^.]+$/, ''), kind: 'other', courseId: v.courseId || null, eventId: id });
  };

  const submit = async () => {
    const b = build();
    const errs: Record<string, string> = {};
    if (!v.date) errs.date = 'Choose a date.';
    if (!v.allDay && !v.start) errs.start = 'Add a start time, or make it all day.';
    if (!v.allDay && !v.end) errs.end = 'Add an end time.';
    if (v.repeat && v.ends === 'until' && !v.until) errs.until = 'Choose the last date, or pick “Never”.';
    setErrors(errs);
    if (Object.keys(errs).length) return false;
    const input = {
      title: v.title,
      category: b.category,
      calendarId: b.calendarId,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt ? b.endsAt.toISOString() : null,
      allDay: v.allDay,
      courseId: v.courseId || null,
      location: v.location,
      meetingUrl: v.meetingUrl,
      notes: v.notes,
      recurrence: b.recurrence,
      reminderOffsets: v.reminders,
      timeZone: ev?.timeZone ?? deviceZone(),
    };
    if (v.meetingUrl && !/^https?:\/\//i.test(v.meetingUrl.trim())) {
      setErrors({ meetingUrl: 'Links start with https://' });
      return false;
    }
    try {
      if (ev && recurring && date) {
        // Ask which occurrences the change is for.
        setScopePatch({ startsAt: input.startsAt, endsAt: input.endsAt, title: input.title, location: input.location, notes: input.notes });
        setAskScope(() => async () => {});
        return false;
      }
      const saved = await saveEvent(input, ev?.id);
      await attach(saved.id);
      toast(ev ? 'Event saved.' : `Added “${saved.title}” to your calendar.`);
    } catch (err) {
      if (err instanceof ValidationError) {
        setErrors(err.fields);
        return false;
      }
      throw err;
    }
  };

  const applyScope = async (scope: EditScope) => {
    if (!ev || !date || !scopePatch) return;
    const b = build();
    try {
      const id = await editRecurring(ev.id, date, scopePatch, scope);
      // Series-wide settings (calendar, course, link, reminders, repeat) apply to the series that was edited.
      if (scope !== 'this') {
        const series = { calendarId: b.calendarId, category: b.category, courseId: v.courseId || null, meetingUrl: v.meetingUrl.trim() || undefined, reminderOffsets: v.reminders };
        const cur = await db.calendarEvents.get(id);
        const repeatChanged = JSON.stringify({ f: ev.recurrence?.frequency, d: ev.recurrence?.daysOfWeek }) !== JSON.stringify({ f: b.recurrence?.frequency, d: b.recurrence?.daysOfWeek });
        await updateRecord('calendarEvents', id, { ...series, ...(repeatChanged && b.recurrence && cur?.recurrence ? { recurrence: { ...b.recurrence, until: cur.recurrence.until ?? b.recurrence.until } } : {}) });
      }
      await attach(ev.id);
      toast(scope === 'this' ? 'Changed this occurrence only.' : scope === 'future' ? 'Changed this and following occurrences.' : 'Changed every occurrence.');
      setAskScope(null);
      onClose();
    } catch (err) {
      setAskScope(null);
      if (err instanceof ValidationError) setErrors(err.fields);
      else toast(err instanceof Error ? err.message : 'That could not be saved.');
    }
  };

  const exportOne = () => {
    if (!ev) return;
    const s = new Date(ev.startsAt);
    const e = ev.endsAt ? new Date(ev.endsAt) : null;
    const text = buildIcs(
      [
        {
          uid: `calendarEvents-${ev.id}@academic-command-center`,
          title: ev.title,
          start: s,
          end: ev.allDay === 1 ? new Date((e ?? s).getFullYear(), (e ?? s).getMonth(), (e ?? s).getDate() + 1) : e,
          allDay: ev.allDay === 1,
          location: ev.location,
          description: ev.notes,
          url: ev.meetingUrl,
          recurrence: ev.recurrence,
          exdates: Object.entries(ev.overrides ?? {})
            .filter(([, o]) => o.cancelled)
            .map(([d]) => d),
          cancelled: ev.cancelled === 1,
        },
        ...Object.entries(ev.overrides ?? {})
          .filter(([, o]) => !o.cancelled && o.startsAt)
          .map(([d, o]) => ({ uid: `calendarEvents-${ev.id}@academic-command-center`, title: o.title ?? ev.title, start: new Date(o.startsAt!), end: o.endsAt ? new Date(o.endsAt) : null, allDay: false, location: o.location ?? ev.location, recurrenceId: new Date(`${d}T${hhmm(s)}:00`) })),
      ],
      { name: ev.title },
    );
    downloadText(`${safeFileName(ev.title)}.ics`, text);
    toast('Downloaded an .ics file you can open in Google, Apple or Outlook calendar.');
  };

  const occCancelled = !!(date && ev?.overrides?.[date]?.cancelled);
  const extra = ev ? (
    <>
      <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
        <Trash2 size={16} aria-hidden /> Delete
      </Button>
      <Button
        variant="ghost"
        onClick={async () => {
          if (recurring && date) {
            await setOccurrenceCancelled(ev.id, date, !occCancelled);
            toast(occCancelled ? 'This occurrence is back on.' : 'Cancelled this occurrence. The rest of the series is unchanged.');
          } else {
            await setEventCancelled(ev.id, ev.cancelled !== 1);
            toast(ev.cancelled === 1 ? 'The event is back on.' : 'Marked as cancelled. It stays on your calendar, crossed out.');
          }
          onClose();
        }}
      >
        <XCircle size={16} aria-hidden /> {recurring && date ? (occCancelled ? 'Restore this occurrence' : 'Cancel this occurrence') : ev.cancelled === 1 ? 'Restore event' : 'Cancel event'}
      </Button>
      <Button
        variant="ghost"
        onClick={async () => {
          const copy = await duplicateEvent(ev.id);
          toast('Duplicated one week later. Adjust the copy as needed.');
          onOpenEvent(copy.id);
        }}
      >
        <Copy size={16} aria-hidden /> Duplicate
      </Button>
      <Button variant="ghost" onClick={exportOne}>
        <Download size={16} aria-hidden /> Export .ics
      </Button>
    </>
  ) : undefined;

  return (
    <>
      <FormModal title={ev ? (recurring && date ? 'Edit repeating event' : 'Edit event') : 'New event'} onClose={onClose} onSubmit={submit} wide extraActions={extra}>
        {ev?.cancelled === 1 && <Notice tone="gold">This event is marked as cancelled.</Notice>}
        {occCancelled && <Notice tone="gold">This occurrence is cancelled.</Notice>}
        {ev?.source?.kind === 'ics' && <p className="small muted">Imported from an .ics file{ev.source.provider ? ` (${ev.source.provider})` : ''}. Changes here are not sent back to the original calendar.</p>}
        <div className="form-grid">
          <TextInput label="Title" value={v.title} onChange={set('title')} required error={errors.title} autoFocus />
          <SelectInput label="Calendar" value={v.calendar} onChange={set('calendar')} options={calendars.map((c) => ({ value: c.key, label: c.label }))} />
          <SelectInput label="Course" value={v.courseId ?? ''} onChange={set('courseId')} options={courseOpts} emptyLabel="— Not course-related —" />
        </div>
        <label className="check">
          <input type="checkbox" checked={v.allDay} onChange={(e) => set('allDay')(e.target.checked)} /> All day
        </label>
        {v.allDay ? (
          <div className="form-grid">
            <TextInput label="First day" type="date" value={v.date} onChange={(x) => setV((p) => ({ ...p, date: x, endDate: p.endDate < x ? x : p.endDate }))} required error={errors.date ?? errors.startsAt} />
            <TextInput label="Last day" type="date" value={v.endDate} onChange={set('endDate')} error={errors.endsAt} />
          </div>
        ) : (
          <div className="form-grid">
            <TextInput label="Date" type="date" value={v.date} onChange={(x) => setV((p) => ({ ...p, date: x, endDate: x }))} required error={errors.date ?? errors.startsAt} />
            <TextInput label="Starts" type="time" value={v.start} onChange={set('start')} required error={errors.start} />
            <TextInput label="Ends" type="time" value={v.end} onChange={set('end')} required error={errors.end ?? errors.endsAt} hint={v.end && v.start && v.end <= v.start ? 'Ends the next day.' : undefined} />
          </div>
        )}
        <p className="small muted">
          Times are in {deviceZone()}
          {prefs.timezone && prefs.timezone !== deviceZone() ? ` (your saved time zone is ${prefs.timezone})` : ''}.{tzNote ? ` ${tzNote}.` : ''}
        </p>
        <fieldset className="fieldset">
          <legend>Repeat</legend>
          {recurring && date && <p className="small muted">You are editing the occurrence on {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}. When you save, you choose whether the change is for this one, later ones, or all.</p>}
          <div className="form-grid">
            <SelectInput label="Repeats" value={v.repeat} onChange={(x) => set('repeat')(x as typeof v.repeat)} options={REPEAT_OPTIONS.slice(1)} emptyLabel={REPEAT_OPTIONS[0].label} error={errors.recurrence} />
            {v.repeat && (
              <SelectInput
                label="Ends"
                value={v.ends}
                onChange={set('ends')}
                options={[
                  { value: 'never', label: 'Never' },
                  { value: 'until', label: 'On a date' },
                  { value: 'count', label: 'After a number of times' },
                ]}
              />
            )}
            {v.repeat && v.ends === 'until' && <TextInput label="Last date" type="date" value={v.until} onChange={set('until')} error={errors.until} />}
            {v.repeat && v.ends === 'count' && <TextInput label="Number of times" type="number" min={1} max={1000} value={v.count} onChange={set('count')} error={errors.count} />}
          </div>
          {(v.repeat === 'weekly' || v.repeat === 'biweekly') && <DayPicker value={v.days} onChange={set('days')} error={errors.recurrence} legend="On these days" />}
        </fieldset>
        <div className="form-grid">
          <TextInput label="Location" value={v.location} onChange={set('location')} />
          <TextInput label="Online meeting link" type="url" value={v.meetingUrl} onChange={set('meetingUrl')} placeholder="https://" error={errors.meetingUrl} />
        </div>
        <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={3} />
        <ReminderPicker value={v.reminders} onChange={set('reminders')} />
        <fieldset className="fieldset">
          <legend>
            <Paperclip size={14} aria-hidden /> Attachments
          </legend>
          {docs.length > 0 && (
            <ul className="list">
              {docs.map((d) => (
                <li key={d.id} className="list-row compact">
                  <span className="grow">{d.title}</span>
                  <Button size="sm" variant="ghost" aria-label={`Detach ${d.title}`} onClick={async () => { await updateRecord('documents', d.id, { eventId: null }); toast(`Detached “${d.title}”. It is still in Resources.`); }}>
                    <Unlink size={16} aria-hidden /> Detach
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {pendingFiles.length > 0 && <p className="small">Will attach when you save: {pendingFiles.map((f) => f.name).join(', ')}</p>}
          <label htmlFor={fileId} className="small">
            Add a file (stored on this device, up to 25 MB)
          </label>
          <input
            id={fileId}
            type="file"
            className="input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > MAX_UPLOAD_BYTES) return setErrors((p) => ({ ...p, file: 'That file is larger than 25 MB.' }));
              setPendingFiles((p) => [...p, f]);
            }}
          />
          {errors.file && <span className="field-error" role="alert">{errors.file}</span>}
        </fieldset>
      </FormModal>
      <ScopeDialog open={!!askScope} onCancel={() => setAskScope(null)} onChoose={applyScope} />
      <ConfirmDialog
        open={confirmDelete}
        title={recurring ? 'Delete the whole series?' : 'Delete this event?'}
        body={
          recurring ? (
            <p>
              Every occurrence of “{ev?.title}” will be deleted. To remove just one, choose <strong>Cancel this occurrence</strong> instead.
            </p>
          ) : (
            <p>“{ev?.title}” will be deleted. Attached files stay in Resources.</p>
          )
        }
        confirmLabel={recurring ? 'Delete series' : 'Delete event'}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteEvent(ev!.id);
          setConfirmDelete(false);
          toast('Event deleted.');
          onClose();
        }}
      />
    </>
  );
}

/** "This occurrence / this and following / all" for repeating items. */
export function ScopeDialog({ open, onCancel, onChoose, title = 'Change a repeating event' }: { open: boolean; onCancel: () => void; onChoose: (s: EditScope) => void; title?: string }) {
  const [scope, setScope] = useState<EditScope>('this');
  const name = useId();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      actions={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onChoose(scope)}>
            Apply
          </Button>
        </>
      }
    >
      <fieldset className="field">
        <legend>Apply the change to</legend>
        <div className="radio-stack">
          {(
            [
              ['this', 'This occurrence only'],
              ['future', 'This and following occurrences'],
              ['all', 'All occurrences'],
            ] as [EditScope, string][]
          ).map(([k, label]) => (
            <label key={k} className="check">
              <input type="radio" name={name} checked={scope === k} onChange={() => setScope(k)} /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="small muted">Only the time, title, place and notes can differ for a single occurrence. Calendar, course, link, reminders and repeat settings change for the series.</p>
    </Modal>
  );
}
