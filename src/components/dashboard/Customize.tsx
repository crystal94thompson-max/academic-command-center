import { ArrowDown, ArrowUp } from 'lucide-react';
import { ALL_WIDGETS, defaultDashboard, VIEW_PRESETS } from '../../db/preferences';
import type { DashboardView, WidgetId } from '../../db/schema';
import { usePreferences } from '../../state/PreferencesContext';
import { Button, Modal, Segmented } from '../ui';
import { WIDGET_TITLES } from './widgets';

/** Rearrange, show/hide and choose a view. Everything saves as you change it. */
export function CustomizeDashboard({ onClose }: { onClose: () => void }) {
  const { prefs, update } = usePreferences();
  const d = prefs.dashboard;
  const save = (patch: Partial<typeof d>) => update({ dashboard: { ...d, ...patch } });
  const move = (i: number, dir: -1 | 1) => {
    const order = [...d.order];
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    save({ order, view: 'custom' });
  };
  const toggle = (w: WidgetId, show: boolean) => save({ hidden: show ? d.hidden.filter((x) => x !== w) : [...d.hidden, w], view: 'custom' });
  const applyView = (v: DashboardView) => {
    if (v === 'custom') return save({ view: 'custom' });
    save({ view: v, hidden: ALL_WIDGETS.filter((w) => !VIEW_PRESETS[v].shows.includes(w)) });
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Customize your dashboard"
      actions={
        <>
          <Button variant="ghost" style={{ marginRight: 'auto' }} onClick={() => save({ ...defaultDashboard(), filters: d.filters, priorityOverride: d.priorityOverride })}>
            Reset layout
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="stack-sm">
        <p className="small muted">Changes save as you make them.</p>
        <Segmented<DashboardView>
          legend="Dashboard view"
          name="dashboardView"
          value={d.view}
          onChange={applyView}
          options={[
            { value: 'complete', label: 'Complete' },
            { value: 'today', label: 'Today' },
            { value: 'planning', label: 'Planning' },
            { value: 'custom', label: 'Custom' },
          ]}
          hint={d.view === 'custom' ? 'Your own selection, below.' : VIEW_PRESETS[d.view].description}
        />
        <Segmented
          legend="Detail level"
          name="interfaceModeDash"
          value={prefs.interfaceMode}
          onChange={(v) => update({ interfaceMode: v })}
          options={[
            { value: 'simple', label: 'Simple' },
            { value: 'standard', label: 'Standard' },
            { value: 'detailed', label: 'Detailed' },
          ]}
          hint={prefs.interfaceMode === 'simple' ? 'Simple shows only your main focus, today’s schedule and quick actions.' : undefined}
        />
        <fieldset>
          <legend>Sections and their order</legend>
          <ol className="list">
            {d.order.map((w, i) => (
              <li key={w} className="list-row compact">
                <label className="check grow">
                  <input type="checkbox" checked={!d.hidden.includes(w)} onChange={(e) => toggle(w, e.target.checked)} />
                  {WIDGET_TITLES[w]}
                </label>
                <span className="row-actions">
                  <Button size="sm" variant="ghost" aria-label={`Move ${WIDGET_TITLES[w]} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Move ${WIDGET_TITLES[w]} down`} disabled={i === d.order.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ol>
        </fieldset>
        <p className="small muted">Each section and course card can also be folded away with its arrow; that is remembered too. Course colours are changed from each course card.</p>
      </div>
    </Modal>
  );
}
