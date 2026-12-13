import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ID } from '../../db/schema';
import type { StudyData } from '../../hooks/useLearningData';
import { dependentsOf, foundationsOf, indexConcepts, isSolid, layoutMap, learningSequence, LEVELS, masteryLabel, missingFoundations } from '../../lib/learning';
import { Button, Card, Notice, SelectInput } from '../ui';
import { ConceptLink, courseOptions, currentCourseId, MasteryBadge, useLearningPrefs } from './bits';

const NODE_W = 180;
const NODE_H = 52;
const COL = 230;
const ROW = 76;
const PAD = 16;

/**
 * Prerequisites flow left to right: foundations on the left, application on
 * the right. Click a concept to see what it rests on and what builds on it.
 */
export function ConceptMapTab({ data }: { data: StudyData }) {
  const { learning, set } = useLearningPrefs();
  const courseId = currentCourseId(data, learning.courseId);
  const unitId = learning.unitId && data.units.some((u) => u.id === learning.unitId && u.courseId === courseId) ? learning.unitId : null;
  const [selected, setSelected] = useState<ID | null>(null);
  const [showRelated, setShowRelated] = useState(true);
  const concepts = useMemo(() => data.concepts.filter((c) => c.courseId === courseId && (!unitId || c.unitId === unitId)), [data.concepts, courseId, unitId]);
  const byId = useMemo(() => indexConcepts(data.concepts), [data.concepts]);
  const map = useMemo(() => layoutMap(concepts, { colWidth: COL, rowHeight: ROW, pad: PAD }), [concepts]);
  const seq = useMemo(() => learningSequence(concepts), [concepts]);
  const pos = new Map(map.nodes.map((n) => [n.c.id, n]));
  const sel = selected ? byId.get(selected) : undefined;
  const lineage = useMemo(() => {
    if (!sel) return null;
    const ids = new Set<ID>([sel.id, ...foundationsOf(sel.id, byId).map((c) => c.id), ...dependentsOf(sel.id, data.concepts).map((c) => c.id), ...sel.related]);
    return ids;
  }, [sel, byId, data.concepts]);
  const missingIds = new Set(sel ? missingFoundations(sel.id, byId).map((c) => c.id) : []);

  return (
    <div className="stack">
      <Card tint>
        <div className="form-grid">
          <SelectInput label="Course" value={courseId ?? ''} onChange={(x) => set({ courseId: x, unitId: null })} options={courseOptions(data)} />
          <SelectInput
            label="Unit or module"
            value={unitId ?? ''}
            onChange={(x) => set({ unitId: x || null })}
            emptyLabel="All units"
            options={data.units.filter((u) => u.courseId === courseId).map((u) => ({ value: u.id, label: u.title }))}
          />
        </div>
        <ul className="map-legend small" aria-label="Legend">
          <li><span className="key key-solid" aria-hidden /> Understood or better</li>
          <li><span className="key key-learning" aria-hidden /> Still learning</li>
          <li><span className="key key-confused" aria-hidden /> Marked confusing</li>
          <li><span className="key key-missing" aria-hidden /> Missing foundation (for the selected concept)</li>
          <li><span className="key key-arrow" aria-hidden /> Arrow: foundation → builds on it</li>
        </ul>
        <label className="check small">
          <input type="checkbox" checked={showRelated} onChange={(e) => setShowRelated(e.target.checked)} /> Show related-concept links (dotted)
        </label>
      </Card>

      {!concepts.length ? (
        <Card>
          <p className="muted">No concepts in this course yet. Add some on the Learn tab, then link each one to the concepts it depends on.</p>
        </Card>
      ) : (
        <div className="map-layout">
          <Card className="map-card" title="Concept map">
            <div className="map-scroll" role="group" aria-label="Concept map. Each concept is a button; the list below the map has the same information.">
              <div className="map-canvas" style={{ width: map.width, height: map.height + 24 }}>
                <svg width={map.width} height={map.height + 24} aria-hidden className="map-edges">
                  <defs>
                    <marker id="map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
                    </marker>
                  </defs>
                  {map.columns.map((l, i) => (
                    <text key={l} x={PAD + i * COL} y={map.height + 16} className="map-col-label">
                      {LEVELS.find((x) => x.key === l)?.short}
                    </text>
                  ))}
                  {map.edges
                    .filter((e) => showRelated || e.kind === 'prereq')
                    .map((e) => {
                      const a = pos.get(e.from);
                      const b = pos.get(e.to);
                      if (!a || !b) return null;
                      const ax = a.x + NODE_W;
                      const ay = a.y + NODE_H / 2;
                      const bx = b.x;
                      const by = b.y + NODE_H / 2;
                      const back = bx <= ax;
                      const d = e.kind === 'related' || back ? `M${a.x + NODE_W / 2},${a.y + NODE_H} C${a.x + NODE_W / 2},${ay + 60} ${b.x + NODE_W / 2},${by + 60} ${b.x + NODE_W / 2},${b.y + NODE_H}` : `M${ax},${ay} C${ax + 30},${ay} ${bx - 30},${by} ${bx},${by}`;
                      const dim = lineage && !(lineage.has(e.from) && lineage.has(e.to));
                      return <path key={`${e.from}-${e.to}-${e.kind}`} d={d} className={`map-edge map-edge-${e.kind} ${dim ? 'is-dim' : ''}`} markerEnd={e.kind === 'prereq' ? 'url(#map-arrow)' : undefined} />;
                    })}
                </svg>
                {map.nodes.map((n) => {
                  const c = n.c;
                  const cls = [
                    'map-node',
                    isSolid(c) ? 'is-solid' : 'is-learning',
                    c.confused ? 'is-confused' : '',
                    missingIds.has(c.id) ? 'is-missing' : '',
                    selected === c.id ? 'is-selected' : '',
                    lineage && !lineage.has(c.id) ? 'is-dim' : '',
                  ].join(' ');
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={cls}
                      style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
                      aria-pressed={selected === c.id}
                      onClick={() => setSelected(selected === c.id ? null : c.id)}
                    >
                      <span className="map-node-title">{c.title}</span>
                      <span className="map-node-meta">
                        {masteryLabel(c.mastery)}
                        {c.confused ? ' · confusing' : ''}
                        {missingIds.has(c.id) ? ' · review first' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card className="map-detail" title={sel ? sel.title : 'Select a concept'}>
            {!sel ? (
              <p className="muted small">Choose a concept on the map to see the foundations it rests on, what builds on it, and anything you should review first.</p>
            ) : (
              <ConceptDetail id={sel.id} data={data} onSelect={setSelected} />
            )}
          </Card>
        </div>
      )}

      {concepts.length > 0 && (
        <Card title="Recommended learning sequence">
          <p className="small muted">Every concept comes after the ones it depends on. Concepts you already understand are marked.</p>
          {seq.looped.length > 0 && (
            <Notice tone="gold">
              These concepts depend on each other in a loop, so they cannot be put in order: {seq.looped.map((c) => c.title).join(', ')}. Remove one of the links to fix it.
            </Notice>
          )}
          <ol className="sequence">
            {seq.order.map((c) => (
              <li key={c.id} className={isSolid(c) ? 'is-done' : ''}>
                <ConceptLink c={c} /> <MasteryBadge level={c.mastery} />
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}

function ConceptDetail({ id, data, onSelect }: { id: ID; data: StudyData; onSelect: (id: ID | null) => void }) {
  const byId = indexConcepts(data.concepts);
  const c = byId.get(id)!;
  const prereqs = c.prerequisites.map((p) => byId.get(p)).filter((x) => !!x);
  const deps = dependentsOf(c.id, data.concepts);
  const related = c.related.map((p) => byId.get(p)).filter((x) => !!x);
  const missing = missingFoundations(c.id, byId);
  const Item = ({ x }: { x: NonNullable<ReturnType<typeof byId.get>> }) => (
    <li>
      <button type="button" className="link-btn" onClick={() => onSelect(x.id)}>
        {x.title}
      </button>{' '}
      <span className="small muted">({masteryLabel(x.mastery)})</span>
    </li>
  );
  return (
    <div className="stack-sm">
      <p>
        <MasteryBadge level={c.mastery} />
      </p>
      {c.summary && <p className="small">{c.summary}</p>}
      {c.confused ? <Notice tone="gold">You marked this as confusing{c.confusionNote ? `: “${c.confusionNote}”` : '.'}</Notice> : null}
      {missing.length > 0 && (
        <div>
          <h3 className="h-xs">Review these first</h3>
          <ul className="inline-list">{missing.map((x) => <Item key={x.id} x={x} />)}</ul>
        </div>
      )}
      <div>
        <h3 className="h-xs">Builds on</h3>
        {prereqs.length ? <ul className="inline-list">{prereqs.map((x) => <Item key={x.id} x={x} />)}</ul> : <p className="small muted">No foundations linked yet.</p>}
      </div>
      <div>
        <h3 className="h-xs">Leads to</h3>
        {deps.length ? <ul className="inline-list">{deps.map((x) => <Item key={x.id} x={x} />)}</ul> : <p className="small muted">Nothing builds on it yet.</p>}
      </div>
      {related.length > 0 && (
        <div>
          <h3 className="h-xs">Related</h3>
          <ul className="inline-list">{related.map((x) => <Item key={x.id} x={x} />)}</ul>
        </div>
      )}
      <div className="row-actions">
        <Link className="btn btn-primary btn-sm" to={`/study/concept/${c.id}`}>
          Open concept
        </Link>
        <Button size="sm" variant="ghost" onClick={() => onSelect(null)}>
          Clear selection
        </Button>
      </div>
    </div>
  );
}
