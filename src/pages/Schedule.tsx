import { CalendarDays, Plus, Sparkles, Timer } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Insights } from '../components/schedule/Insights';
import { ClinicalsManager, RecurringManager } from '../components/schedule/Manage';
import { DailyPlanner } from '../components/schedule/Planner';
import { useScheduleUI } from '../components/schedule/ScheduleUI';
import { WeekPlan } from '../components/schedule/WeekPlan';
import { Button, PageHeader } from '../components/ui';
import { useNow, useScheduleData } from '../hooks/useCalendarData';

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'recurring', label: 'Classes & commitments' },
  { id: 'clinicals', label: 'Clinicals' },
  { id: 'insights', label: 'Conflicts & insights' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function Schedule() {
  const data = useScheduleData();
  const now = useNow();
  const ui = useScheduleUI();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = TABS.some((t) => t.id === raw) ? (raw as Tab) : 'today';
  const go = (t: Tab) => {
    const next = new URLSearchParams(params);
    next.set('tab', t);
    setParams(next, { replace: true });
  };
  return (
    <>
      <PageHeader
        eyebrow="Planning & time"
        title="Weekly Schedule"
        lede="Plan today and this week, keep your repeating classes and commitments up to date, and track clinical hours."
        action={
          <span className="row-actions">
            <Button variant="primary" onClick={() => ui.newBlock()}>
              <Timer size={18} aria-hidden /> Time block
            </Button>
            <Button onClick={() => ui.assistant()}>
              <Sparkles size={18} aria-hidden /> Find study time
            </Button>
            <Link className="btn" to="/calendar">
              <CalendarDays size={18} aria-hidden /> Calendar
            </Link>
          </span>
        }
      />
      <div className="view-switch tabs-switch" role="group" aria-label="Schedule section">
        {TABS.map((t) => (
          <button key={t.id} type="button" className="view-btn" aria-pressed={tab === t.id} onClick={() => go(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {!data ? (
        <div aria-busy="true" style={{ minHeight: '50vh' }} />
      ) : tab === 'today' ? (
        <DailyPlanner data={data} now={now} />
      ) : tab === 'week' ? (
        <WeekPlan data={data} now={now} />
      ) : tab === 'recurring' ? (
        <RecurringManager data={data} />
      ) : tab === 'clinicals' ? (
        <ClinicalsManager data={data} now={now} />
      ) : (
        <Insights data={data} now={now} />
      )}
      {tab === 'recurring' && data && data.courses.length > 0 && data.classSchedules.length === 0 && (
        <p className="small muted mt-2">
          <Plus size={14} aria-hidden /> Tip: adding term dates first lets class sessions stop at the end of the term.
        </p>
      )}
    </>
  );
}
