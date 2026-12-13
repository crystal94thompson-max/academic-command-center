import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../db/database';
import { setLinkedConcepts } from '../../db/learningActions';
import type { ID } from '../../db/schema';
import { isSolid } from '../../lib/learning';
import { Button } from '../ui';
import { MasteryBadge } from './bits';
import { LinkConceptsForm } from './Tabs';

/**
 * The concepts an assignment or exam is about, with their mastery. Linking
 * here never changes mastery: completing the work and understanding the
 * concept are tracked separately.
 */
export function LinkedConcepts({ table, id, courseId, conceptIds, title }: { table: 'assignments' | 'exams'; id: ID; courseId: ID; conceptIds: ID[]; title: string }) {
  const concepts = useLiveQuery(() => db.concepts.where('courseId').equals(courseId).filter((c) => c.archived === 0).toArray(), [courseId]);
  const [open, setOpen] = useState(false);
  if (!concepts) return null;
  const linked = concepts.filter((c) => conceptIds.includes(c.id));
  const solid = linked.filter(isSolid).length;
  return (
    <div className="stack-sm">
      {linked.length ? (
        <>
          <ul className="list">
            {linked.map((c) => (
              <li key={c.id} className="list-row compact">
                <span className="grow">
                  <Link className="concept-link" to={`/study/concept/${c.id}`}>
                    {c.title}
                  </Link>
                </span>
                <MasteryBadge level={c.mastery} />
              </li>
            ))}
          </ul>
          <p className="small muted">
            {solid} of {linked.length} understood or better. Finishing the work does not change mastery.
          </p>
        </>
      ) : (
        <p className="small muted">{concepts.length ? 'No concepts linked yet.' : 'This course has no concepts yet. Add them in the Study Center.'}</p>
      )}
      <div className="row-actions">
        {concepts.length > 0 && (
          <Button size="sm" onClick={() => setOpen(true)}>
            Choose concepts
          </Button>
        )}
        <Link className="btn btn-ghost btn-sm" to="/study">
          Study Center
        </Link>
      </div>
      {open && <LinkConceptsForm title={title} courseId={courseId} data={{ concepts }} selected={conceptIds} onSave={(ids) => setLinkedConcepts(table, id, ids)} onClose={() => setOpen(false)} />}
    </div>
  );
}
