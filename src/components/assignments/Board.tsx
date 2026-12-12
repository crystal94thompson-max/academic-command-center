import { GripVertical } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { setStage } from '../../db/assignmentActions';
import type { Assignment, AssignmentStatus } from '../../db/schema';
import { isDone } from '../../lib/academics';
import { STAGES, STATUS_LABELS } from '../../lib/assignments';
import { useToast } from '../../state/Toast';
import { Button, ProgressBar } from '../ui';
import { CourseChip, DeadlineBadge, deadlineOf, PriorityBadge, StageSelect } from './bits';
import type { AssignmentModel } from './model';

const DONE_LIMIT = 8;

/**
 * Kanban board. Drag a card by its handle (mouse, pen or touch), or use the
 * stage menu on each card — both update the assignment everywhere.
 */
export function Board({ list, model, onOpen }: { list: Assignment[]; model: AssignmentModel; onOpen: (id: string) => void }) {
  const toast = useToast();
  const boardRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; title: string; from: AssignmentStatus; x: number; y: number; over: AssignmentStatus | null } | null>(null);
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const aside = list.filter((a) => a.status === 'excused' || a.status === 'skipped').length;

  const move = async (a: Pick<Assignment, 'id' | 'title'>, to: AssignmentStatus) => {
    await setStage(a.id, to);
    const graded = model.data.grades.some((g) => g.archived === 0 && g.assignmentId === a.id);
    if (to === 'graded' && !graded) toast(`Moved “${a.title}” to Graded. Record the grade?`, { label: 'Record grade', run: () => onOpen(a.id) });
    else toast(`Moved “${a.title}” to ${STATUS_LABELS[to]}.`);
  };

  const stageAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-stage]');
    return (el?.dataset.stage as AssignmentStatus | undefined) ?? null;
  };

  const onDown = (e: RPointerEvent, a: Assignment) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id: a.id, title: a.title, from: a.status, x: e.clientX, y: e.clientY, over: a.status });
  };
  // While dragging near an edge, keep scrolling (the board sideways, the page up or down).
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = () => {
      const p = pointer.current;
      const b = boardRef.current;
      if (p && b) {
        const r = b.getBoundingClientRect();
        const dx = p.x < r.left + 56 ? -14 : p.x > r.right - 56 ? 14 : 0;
        const dy = p.y < 72 ? -12 : p.y > window.innerHeight - 72 ? 12 : 0;
        if (dx) b.scrollLeft += dx;
        if (dy) window.scrollBy(0, dy);
        if (dx || dy) setDrag((d) => (d ? { ...d, over: stageAt(p.x, p.y) } : d));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dragging]);
  const onMove = (e: RPointerEvent) => {
    if (!drag) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    setDrag({ ...drag, x: e.clientX, y: e.clientY, over: stageAt(e.clientX, e.clientY) });
  };
  const onUp = (e: RPointerEvent) => {
    if (!drag) return;
    const to = stageAt(e.clientX, e.clientY);
    const d = drag;
    pointer.current = null;
    setDrag(null);
    if (to && to !== d.from) void move({ id: d.id, title: d.title }, to);
  };

  return (
    <>
      <p className="small muted" id="board-help">
        Drag a card by its handle, or choose a stage from the menu on the card. Submitted and graded work no longer counts as unfinished.
        {aside > 0 && ` ${aside} excused or set-aside item${aside === 1 ? ' is' : 's are'} not shown on the board.`}
      </p>
      <div className={`board ${drag ? 'is-dragging' : ''}`} ref={boardRef}>
        {STAGES.map((s) => {
          const items = list
            .filter((a) => a.status === s.id)
            .sort((x, y) => (isDone(x) ? y.updatedAt.localeCompare(x.updatedAt) : (x.dueAt ?? '9').localeCompare(y.dueAt ?? '9')));
          const limited = isDone({ status: s.id }) && !showAll[s.id] ? items.slice(0, DONE_LIMIT) : items;
          return (
            <section key={s.id} className={`board-col ${drag?.over === s.id && drag.from !== s.id ? 'is-over' : ''}`} data-stage={s.id} aria-label={`${s.label}, ${items.length}`}>
              <h2 className="board-col-head">
                {s.label} <span className="count">{items.length}</span>
              </h2>
              {items.length === 0 ? (
                <p className="board-empty small muted">Nothing here.</p>
              ) : (
                <ul className="board-list">
                  {limited.map((a) => (
                    <BoardCard key={a.id} a={a} model={model} onOpen={onOpen} dragging={drag?.id === a.id} onDown={onDown} onMove={onMove} onUp={onUp} onCancel={() => setDrag(null)} onStage={(to) => move(a, to)} />
                  ))}
                </ul>
              )}
              {limited.length < items.length && (
                <Button size="sm" variant="ghost" onClick={() => setShowAll((p) => ({ ...p, [s.id]: true }))}>
                  Show all {items.length}
                </Button>
              )}
            </section>
          );
        })}
      </div>
      {drag && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
          {drag.title}
        </div>
      )}
    </>
  );
}

function BoardCard({
  a,
  model,
  onOpen,
  dragging,
  onDown,
  onMove,
  onUp,
  onCancel,
  onStage,
}: {
  a: Assignment;
  model: AssignmentModel;
  onOpen: (id: string) => void;
  dragging: boolean;
  onDown: (e: RPointerEvent, a: Assignment) => void;
  onMove: (e: RPointerEvent) => void;
  onUp: (e: RPointerEvent) => void;
  onCancel: () => void;
  onStage: (s: AssignmentStatus) => void;
}) {
  const course = a.courseId ? model.courseById.get(a.courseId) : undefined;
  const p = model.priorities.get(a.id);
  const dl = deadlineOf(a, model.now, model.weekStartsOn);
  const steps = model.stepsOf(a.id);
  return (
    <li className={`board-card ${dragging ? 'is-dragging' : ''} tone-${dl.tone}`} style={{ borderLeftColor: course?.color ?? 'var(--taupe)' }} data-assignment={a.id}>
      <div className="board-card-top">
        <span
          className="drag-handle"
          aria-hidden
          title="Drag to another stage"
          onPointerDown={(e) => onDown(e, a)}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
        >
          <GripVertical size={18} />
        </span>
        <button type="button" className="link-btn board-card-title" onClick={() => onOpen(a.id)}>
          {a.title}
        </button>
      </div>
      <div className="badges">
        <CourseChip course={course} />
        <DeadlineBadge info={dl} />
        {p && !isDone(a) && (p.level === 'critical' || p.level === 'high') && <PriorityBadge level={p.level} overridden={p.overridden} />}
      </div>
      {steps.length > 0 && p?.progress != null && !isDone(a) && (
        <div className="inline-progress">
          <ProgressBar value={p.progress} label={`Progress on ${a.title}`} />
          <span className="small">
            {steps.filter((s) => s.done).length}/{steps.length}
          </span>
        </div>
      )}
      <StageSelect a={a} compact onChange={onStage} />
    </li>
  );
}
