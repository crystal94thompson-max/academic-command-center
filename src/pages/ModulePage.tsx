import { useLiveQuery } from 'dexie-react-hooks';
import { Hammer } from 'lucide-react';
import { db } from '../db/database';
import { RELATIONS } from '../db/relations';
import { TABLE_LABELS, type BaseRecord } from '../db/schema';
import { Badge, Card, Collapsible, Notice, PageHeader, Tile } from '../components/ui';
import { useCounts } from '../hooks/useCounts';
import { recordTitle, withArticle } from '../lib/format';
import type { ModuleDef } from '../modules/registry';

const PREVIEW_LIMIT = 5;

function Preview({ mod }: { mod: ModuleDef }) {
  const p = mod.preview!;
  const rows = useLiveQuery(
    () => db.table(p.table).where('archived').equals(0).limit(PREVIEW_LIMIT).toArray() as Promise<(BaseRecord & Record<string, unknown>)[]>,
    [p.table],
  );
  if (!rows) return null;
  return (
    <Card title={p.label} action={<Badge tone="neutral">Read-only preview</Badge>}>
      {rows.length === 0 ? (
        <p className="muted">No {TABLE_LABELS[p.table].many} yet. They will appear here as soon as they are added anywhere in the app.</p>
      ) : (
        <ul className="list">
          {rows.map((r) => (
            <li key={r.id} className="list-row">
              {typeof r.color === 'string' && <span className="swatch" style={{ background: r.color }} aria-hidden />}
              <span className="grow">{recordTitle(p.table, r)}</span>
              {r.isDemo === 1 && <Badge tone="gold">Sample</Badge>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * Phase 1 page for a module: what it is for, what is coming, and the live data
 * it is already connected to.
 */
export default function ModulePage({ mod }: { mod: ModuleDef }) {
  const counts = useCounts();
  const links = RELATIONS.filter((r) => mod.tables.includes(r.child) || mod.tables.includes(r.parent));
  return (
    <>
      <PageHeader eyebrow="Module" title={mod.label} lede={mod.purpose} />

      <div className="stack">
        <Notice tone="sage" icon={<Hammer size={18} aria-hidden />}>
          <strong>The foundation for this space is ready.</strong> Its tools — starting with “{mod.primaryAction}” — arrive in build phase {mod.phase}.
          Records added elsewhere already show up here.
        </Notice>

        {mod.preview && <Preview mod={mod} />}

        <div className="standard-up">
          <Collapsible id={`mod-${mod.id}-planned`} title="What this space will do" defaultOpen={false}>
            <ul className="feature-list">
              {mod.plannedFeatures.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </Collapsible>
        </div>

        <div className="detail-only">
          <Collapsible id={`mod-${mod.id}-data`} title="Connected data">
            {counts && (
              <div className="tiles">
                {mod.tables.map((t) => (
                  <Tile key={t} value={counts[t]} label={TABLE_LABELS[t].many} />
                ))}
              </div>
            )}
            {links.length > 0 && (
              <>
                <h3 style={{ marginTop: 24, marginBottom: 8 }}>How it links</h3>
                <ul className="feature-list small">
                  {links.map((r) => (
                    <li key={`${r.child}.${r.field}.${r.parent}`}>
                      Each {TABLE_LABELS[r.child].one} can link to {withArticle(TABLE_LABELS[r.parent].one)}.{' '}
                      {r.onDelete === 'cascade'
                        ? `Removing the ${TABLE_LABELS[r.parent].one} removes it too (after confirmation).`
                        : `Removing the ${TABLE_LABELS[r.parent].one} keeps it, unlinked.`}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Collapsible>
        </div>
      </div>
    </>
  );
}
