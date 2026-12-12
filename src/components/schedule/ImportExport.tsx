import { FileUp } from 'lucide-react';
import { useId, useState } from 'react';
import { importIcsEvents, importStatus } from '../../db/calendarActions';
import type { EventCategory } from '../../db/schema';
import { parseIcs, type IcsEvent } from '../../lib/ics';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { Notice, SelectInput } from '../ui';
import { fmtDay, fmtTime, useCalendars, useCourseOpts } from './bits';

const MAX_ICS_BYTES = 5 * 1024 * 1024;

/** Import an .ics file: preview first, duplicates are detected and skipped. */
export function IcsImportDialog({ data, onClose }: { data: ScheduleData; onClose: () => void }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const calendars = useCalendars(data);
  const courseOpts = useCourseOpts(data);
  const fileId = useId();
  const [file, setFile] = useState<{ name: string; events: IcsEvent[]; warnings: string[]; calName: string | null } | null>(null);
  const [status, setStatus] = useState<Record<string, 'new' | 'duplicate' | 'change'>>({});
  const [chosen, setChosen] = useState<string[]>([]);
  const [calendar, setCalendar] = useState('registration');
  const [courseId, setCourseId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const read = async (f: File) => {
    setError(null);
    if (f.size > MAX_ICS_BYTES) return setError('That file is larger than 5 MB. Export a shorter date range and try again.');
    const text = await f.text();
    const parsed = parseIcs(text);
    if (!parsed.events.length) return setError(parsed.warnings[0] ?? 'No events were found in that file.');
    const st = await importStatus(parsed.events);
    setFile({ name: f.name, events: parsed.events, warnings: parsed.warnings, calName: parsed.calendarName });
    setStatus(st);
    setChosen(parsed.events.filter((e) => st[e.key] !== 'duplicate').map((e) => e.key));
  };

  const fresh = file?.events.filter((e) => status[e.key] !== 'duplicate') ?? [];
  const dups = (file?.events.length ?? 0) - fresh.length;
  const cal = calendars.find((c) => c.key === calendar);

  return (
    <FormModal
      title="Import an .ics calendar file"
      wide
      onClose={onClose}
      submitLabel={file ? `Import ${chosen.length} event${chosen.length === 1 ? '' : 's'}` : 'Import'}
      onSubmit={async () => {
        if (!file) {
          setError('Choose an .ics file first.');
          return false;
        }
        if (!chosen.length) {
          setError('Nothing is selected to import.');
          return false;
        }
        const res = await importIcsEvents(file.events, { category: (cal?.category ?? 'personal') as EventCategory, calendarId: calendar.startsWith('custom:') ? calendar.slice(7) : null, courseId: courseId || null, fileName: file.name, selected: chosen });
        toast(`Imported ${res.added} event${res.added === 1 ? '' : 's'}${res.changed ? `, updated ${res.changed} changed occurrence${res.changed === 1 ? '' : 's'}` : ''}${res.skipped ? `, skipped ${res.skipped} already on your calendar` : ''}.`);
      }}
    >
      <p className="small muted">
        Export an .ics file from your school’s academic calendar, Google Calendar, Outlook or Apple Calendar, then choose it here. The file is read on this device only. Importing the same file again does not create duplicates.
      </p>
      <div className="field">
        <label htmlFor={fileId}>
          <FileUp size={16} aria-hidden /> Calendar file (.ics)
        </label>
        <input
          id={fileId}
          type="file"
          accept=".ics,text/calendar"
          className="input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void read(f);
          }}
        />
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {file && (
        <>
          <p role="status">
            <strong>{file.events.length}</strong> event{file.events.length === 1 ? '' : 's'} found{file.calName ? ` in “${file.calName}”` : ''}. {dups ? `${dups} already on your calendar and will be skipped.` : 'None are on your calendar yet.'}
          </p>
          {file.warnings.length > 0 && (
            <Notice tone="gold">
              <ul className="feature-list small">
                {file.warnings.slice(0, 5).map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          )}
          <div className="form-grid">
            <SelectInput label="Add to calendar" value={calendar} onChange={setCalendar} options={calendars.map((c) => ({ value: c.key, label: c.label }))} />
            <SelectInput label="Course (optional)" value={courseId} onChange={setCourseId} options={courseOpts} emptyLabel="— Not course-related —" />
          </div>
          <fieldset className="fieldset">
            <legend>Events to import</legend>
            <label className="check">
              <input type="checkbox" checked={chosen.length === fresh.length && fresh.length > 0} onChange={(e) => setChosen(e.target.checked ? fresh.map((x) => x.key) : [])} /> Select all new ({fresh.length})
            </label>
            <ul className="import-list">
              {file.events.slice(0, 200).map((ev) => {
                const st = status[ev.key];
                return (
                  <li key={ev.key}>
                    <label className="check">
                      <input type="checkbox" disabled={st === 'duplicate'} checked={chosen.includes(ev.key)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, ev.key] : c.filter((k) => k !== ev.key)))} />
                      <span>
                        <strong>{ev.title}</strong>
                        <span className="small muted" style={{ display: 'block' }}>
                          {fmtDay(ev.start)}
                          {ev.allDay ? ' · all day' : `, ${fmtTime(ev.start, prefs.timeFormat)}`}
                          {ev.recurrence ? ' · repeats' : ''}
                          {ev.recurrenceId ? ' · changed occurrence' : ''}
                          {ev.cancelled ? ' · cancelled' : ''}
                          {st === 'duplicate' ? ' · already on your calendar' : st === 'change' ? ' · updates an imported event' : ''}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {file.events.length > 200 && <p className="small muted">Showing the first 200; all selected events are imported.</p>}
          </fieldset>
        </>
      )}
    </FormModal>
  );
}
