import { Bell } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dismissReminder, snoozeReminder } from '../../db/calendarActions';
import { addDays, dateKey } from '../../lib/academics';
import { collectOccurrences } from '../../lib/calendar';
import { computeReminders, REMINDER_KIND_LABELS, type ReminderItem } from '../../lib/reminders';
import { useNow, useScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { Button, Modal, Notice } from '../ui';
import { fmtTime } from './bits';
import { useScheduleUI } from './ScheduleUI';

/**
 * In-app reminders: worked out from your calendar while the app is open.
 * They are not phone, email or desktop notifications.
 */
export function ReminderTray() {
  const data = useScheduleData();
  const now = useNow(30000);
  const { prefs } = usePreferences();
  const ui = useScheduleUI();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const state = useMemo(() => {
    if (!data) return null;
    const from = new Date(now.getTime() - 2 * 3600000);
    const occurrences = collectOccurrences(data, from, addDays(now, 8));
    const recent = dateKey(addDays(now, -6));
    const weeklyPlanDone = data.weeklyPlans.some((p) => p.completedAt && p.completedAt.slice(0, 10) >= recent);
    return computeReminders({ occurrences, prefs, stored: data.storedReminders, now, weeklyPlanDone });
  }, [data, now, prefs]);
  const count = state?.due.length ?? 0;

  const openItem = (it: ReminderItem) => {
    setOpen(false);
    if (it.kind === 'weeklyPlanning') navigate('/schedule?tab=week');
    else if (it.occ) ui.openOcc(it.occ);
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="reminder-btn" onClick={() => setOpen(true)} aria-label={count ? `Reminders, ${count} new` : 'Reminders'}>
        <Bell size={18} aria-hidden />
        {count > 0 && (
          <span className="count" aria-hidden>
            {count}
          </span>
        )}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Reminders"
        actions={
          <>
            <Link className="btn btn-ghost" to="/settings#reminders" onClick={() => setOpen(false)}>
              Reminder settings
            </Link>
            <Button onClick={() => setOpen(false)}>Close</Button>
          </>
        }
      >
        <div className="stack-sm">
        <Notice tone="sage">In-app reminders only: they appear here while the app is open. Phone, email and desktop notifications are not set up — they need a notification service this app does not have yet.</Notice>
        {!prefs.reminders.enabled ? (
          <p className="muted">Reminders are turned off in Settings.</p>
        ) : !state ? null : (
          <>
            {state.due.length === 0 ? (
              <p className="muted">Nothing needs your attention right now.</p>
            ) : (
              <ul className="list">
                {state.due.map((it) => (
                  <li key={it.key} className="list-row">
                    <span className="grow">
                      <span className="small muted">{REMINDER_KIND_LABELS[it.kind]}</span>
                      <strong style={{ display: 'block' }}>{it.title}</strong>
                      <span className="small">
                        {it.kind === 'weeklyPlanning' ? 'Today is your planning day.' : `${fmtTime(it.at, prefs.timeFormat)} · ${it.detail}`}
                      </span>
                    </span>
                    <span className="row-actions">
                      {(it.occ || it.kind === 'weeklyPlanning') && (
                        <Button size="sm" onClick={() => openItem(it)}>
                          Open
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => snoozeReminder(it.key, it.title, it.remindAt, 10)} aria-label={`Snooze ${it.title} for 10 minutes`}>
                        Snooze 10 min
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => dismissReminder(it.key, it.title, it.remindAt)} aria-label={`Dismiss ${it.title}`}>
                        Dismiss
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {state.held > 0 && (
              <p className="small muted">
                {state.held} more {state.held === 1 ? 'reminder is' : 'reminders are'} held back {state.heldReason === 'quiet' ? 'during your quiet hours' : 'by your daily limit'}.
              </p>
            )}
            {state.upcoming.length > 0 && (
              <>
                <h3 className="h-sm mt-2">Later (next 24 hours)</h3>
                <ul className="list">
                  {state.upcoming.slice(0, 6).map((it) => (
                    <li key={it.key} className="list-row compact">
                      <span className="grow">
                        {it.title} <span className="small muted">· reminder at {fmtTime(it.remindAt, prefs.timeFormat)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        </div>
      </Modal>
    </>
  );
}
