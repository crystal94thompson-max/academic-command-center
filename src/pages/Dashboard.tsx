import { ArrowRight, Play, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ActionModal } from '../components/dashboard/forms';
import { CustomizeDashboard } from '../components/dashboard/Customize';
import { DashboardContext, useDashboard, type ModalSpec } from '../components/dashboard/context';
import { FocusView } from '../components/dashboard/FocusView';
import { WIDGET_TITLES, WIDGETS } from '../components/dashboard/widgets';
import { Button, Card, Collapsible, PageHeader, SelectInput } from '../components/ui';
import { elapsedSeconds, ensureDefaultRoutines, resumeFocus, setFocusMode } from '../db/actions';
import { loadDemoData } from '../db/demoData';
import type { WidgetId } from '../db/schema';
import { useDashboardModel, type DashboardModel } from '../hooks/useDashboardData';
import { formatMinutes } from '../lib/academics';
import { formatDate, greeting } from '../lib/format';
import { usePreferences } from '../state/PreferencesContext';
import { useToast } from '../state/Toast';

/** Shown in Simple mode: one priority, today, and quick actions. */
const SIMPLE_WIDGETS: WidgetId[] = ['priorities', 'schedule', 'quickActions'];

function FilterBar({ model }: { model: DashboardModel }) {
  const { prefs, update } = usePreferences();
  const f = prefs.dashboard.filters;
  const set = (patch: Partial<typeof f>) => update({ dashboard: { ...prefs.dashboard, filters: { ...f, ...patch } } });
  const terms = model.raw.terms.filter((t) => !f.schoolId || t.schoolId === f.schoolId);
  const courses = model.raw.courses.filter((c) => (c.status === 'active' || c.status === 'planned') && (!f.schoolId || c.schoolId === f.schoolId) && (!f.termId || c.termId === f.termId));
  if (model.raw.courses.length === 0) return null;
  return (
    <section className="filter-bar" aria-label="Dashboard filters">
      {model.raw.schools.length > 1 && (
        <SelectInput label="School" value={f.schoolId ?? ''} onChange={(v) => set({ schoolId: v || null, termId: null, courseId: null })} options={model.raw.schools.map((s) => ({ value: s.id, label: s.name }))} emptyLabel="All schools" />
      )}
      <SelectInput label="Term" value={f.termId ?? ''} onChange={(v) => set({ termId: v || null, courseId: null })} options={terms.map((t) => ({ value: t.id, label: t.name }))} emptyLabel="All terms" />
      <SelectInput label="Course" value={f.courseId ?? ''} onChange={(v) => set({ courseId: v || null })} options={courses.map((c) => ({ value: c.id, label: c.code }))} emptyLabel="All courses" />
      {model.filtered && (
        <Button size="sm" variant="ghost" onClick={() => set({ schoolId: null, termId: null, courseId: null })}>
          Clear filters
        </Button>
      )}
    </section>
  );
}

function SetupCard({ model }: { model: DashboardModel }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const { schools, terms, courses } = model.raw;
  if (courses.length) return null;
  const step = !schools.length
    ? { title: 'Add your school', body: 'Start with one school and your current term. Everything else builds from there, one piece at a time.', link: '/courses/new', cta: 'Set up my school' }
    : !terms.length
      ? { title: 'Add your current term', body: 'Add the dates of the term you are in now. Accelerated sessions and competency periods work too.', link: '/courses/new', cta: 'Add a term' }
      : { title: 'Add your first course', body: 'Add a course and the dashboard begins to fill in: priorities, deadlines, grades and workload.', link: null, cta: 'Add a course' };
  return (
    <Card tint>
      <div className="next-step">
        <div className="grow">
          <p className="eyebrow">Your next step</p>
          <h2>{step.title}</h2>
          <p className="muted">{step.body}</p>
        </div>
        {step.link ? (
          <Link to={step.link} className="btn btn-primary">
            {step.cta} <ArrowRight size={18} aria-hidden />
          </Link>
        ) : (
          <OpenCourseButton />
        )}
      </div>
      {!prefs.demoDataLoaded && (
        <p className="small muted" style={{ marginTop: 16 }}>
          Want to look around first?{' '}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await loadDemoData();
              toast('Sample data added. You can remove it any time in Settings → Your data.');
            }}
          >
            <Sparkles size={16} aria-hidden /> Explore with sample data
          </button>
        </p>
      )}
    </Card>
  );
}

function OpenCourseButton() {
  const { open } = useDashboard();
  return (
    <Button variant="primary" onClick={() => open({ kind: 'course' })}>
      Add a course <ArrowRight size={18} aria-hidden />
    </Button>
  );
}

function ResumeBanner() {
  const { prefs } = usePreferences();
  const fs = prefs.focusSession;
  if (!fs || prefs.focusMode) return null;
  return (
    <div className="resume-banner" role="region" aria-label="Paused study session">
      <span>
        <strong>{fs.title}</strong> — paused at {formatMinutes(Math.floor(elapsedSeconds(fs) / 60))}. Your progress is saved.
      </span>
      <Button
        variant="primary"
        size="sm"
        onClick={async () => {
          await setFocusMode(true);
          await resumeFocus();
        }}
      >
        <Play size={16} aria-hidden /> Resume focus
      </Button>
    </div>
  );
}

export default function Dashboard() {
  const { prefs } = usePreferences();
  const model = useDashboardModel(prefs);
  const [modal, setModal] = useState<ModalSpec | null>(null);

  useEffect(() => {
    ensureDefaultRoutines();
  }, []);

  const ctx = useMemo(() => (model ? { model, open: setModal, close: () => setModal(null) } : null), [model]);
  if (!model || !ctx) return <div aria-busy="true" className="muted">Loading your planner…</div>;

  const name = prefs.displayName.trim();
  const visible = prefs.dashboard.order.filter((w) => !prefs.dashboard.hidden.includes(w)).filter((w) => prefs.interfaceMode !== 'simple' || SIMPLE_WIDGETS.includes(w));
  const modals = modal && (modal.kind === 'customize' ? <CustomizeDashboard onClose={() => setModal(null)} /> : <ActionModal key={JSON.stringify(modal)} spec={modal} onClose={() => setModal(null)} />);

  if (prefs.focusMode) {
    return (
      <DashboardContext.Provider value={ctx}>
        <h1 className="visually-hidden" tabIndex={-1} data-page-heading>
          Focus
        </h1>
        <FocusView />
        {modals}
      </DashboardContext.Provider>
    );
  }

  return (
    <DashboardContext.Provider value={ctx}>
      <PageHeader
        eyebrow={formatDate(model.now.toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })}
        title={name ? `${greeting(model.now)}, ${name}` : greeting(model.now)}
        lede="Here is what matters today. One step at a time."
        action={
          <Button onClick={() => setModal({ kind: 'customize' })}>
            <SlidersHorizontal size={18} aria-hidden /> Customize
          </Button>
        }
      />
      <div className="stack">
        <ResumeBanner />
        <SetupCard model={model} />
        <FilterBar model={model} />
        {visible.length === 0 && (
          <Card>
            <p className="muted">All sections are hidden. Choose what to show with Customize.</p>
          </Card>
        )}
        {visible.map((w) => {
          const W = WIDGETS[w];
          return (
            <Collapsible key={w} id={`w-${w}`} title={WIDGET_TITLES[w]} className={`widget widget-${w}`}>
              <W />
            </Collapsible>
          );
        })}
      </div>
      {modals}
    </DashboardContext.Provider>
  );
}
