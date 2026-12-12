import { AlertTriangle, CheckCircle2, Clock, Flag, Repeat } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { addDays, dateKey, startOfDay } from '../../lib/academics';
import { layoutDay, onDay, type Occ } from '../../lib/calendar';
import { fmtDay, fmtTime, occTimeLabel } from './bits';

const HOUR = 48; // px per hour
const MIN = 60000;

export const canMove = (o: Occ) => !o.cancelled && !['term', 'break'].includes(o.kind) && !(o.kind === 'block' && o.done);
export const canResize = (o: Occ) => canMove(o) && !o.point && !o.allDay && ['event', 'block', 'class', 'clinical', 'commitment'].includes(o.kind);

interface Drag {
  occ?: Occ;
  mode: 'move' | 'resize' | 'create';
  x0: number;
  y0: number;
  day0: number;
  start: Date;
  end: Date;
  moved: boolean;
  pointerId: number;
}

export interface GridProps {
  days: Date[];
  rows: Occ[];
  colorOf: (o: Occ) => string;
  now: Date;
  timeFormat: '12h' | '24h';
  onOpen: (o: Occ) => void;
  onMove: (o: Occ, start: Date, end: Date) => void;
  onCreate: (start: Date, end: Date, allDay: boolean) => void;
  onPickDay?: (d: Date) => void;
  /** Hour to scroll to on first show. */
  scrollHour?: number;
}

/** Day and week views: a time grid with drag-to-move, drag-to-resize and click-or-drag to create. */
export function TimeGrid({ days, rows, colorOf, now, timeFormat, onOpen, onMove, onCreate, onPickDay, scrollHour = 7 }: GridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const autoScroll = useRef<{ v: number; raf: number }>({ v: 0, raf: 0 });

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollHour * HOUR - 8;
  }, [scrollHour]);
  useEffect(() => () => cancelAnimationFrame(autoScroll.current.raf), []);

  const dayIndexAt = (clientX: number) => {
    const cols = colsRef.current?.querySelectorAll<HTMLElement>('[data-col]');
    if (!cols) return 0;
    let best = 0;
    cols.forEach((c, i) => {
      const r = c.getBoundingClientRect();
      if (clientX >= r.left) best = i;
    });
    return best;
  };
  const minutesAt = (clientY: number) => {
    const r = colsRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(24 * 60, ((clientY - r.top) / HOUR) * 60));
  };

  const update = (d: Drag, clientX: number, clientY: number) => {
    const dy = clientY - d.y0;
    const dx = clientX - d.x0;
    const moved = d.moved || Math.abs(dy) > 4 || Math.abs(dx) > 4;
    const deltaMin = Math.round(((dy / HOUR) * 60) / 15) * 15;
    let start = d.start;
    let end = d.end;
    if (d.mode === 'move' && d.occ) {
      const dayDelta = dayIndexAt(clientX) - d.day0;
      start = new Date(d.occ.start.getTime() + deltaMin * MIN);
      start = addDays(start, dayDelta);
      end = new Date(start.getTime() + (d.occ.end.getTime() - d.occ.start.getTime()));
    } else if (d.mode === 'resize' && d.occ) {
      end = new Date(Math.max(d.occ.start.getTime() + 15 * MIN, d.occ.end.getTime() + deltaMin * MIN));
      start = d.occ.start;
    } else if (d.mode === 'create') {
      const day = days[dayIndexAt(clientX)] ?? days[0];
      const m = Math.round(minutesAt(clientY) / 15) * 15;
      const anchor = d.start;
      const cur = new Date(startOfDay(day).getTime() + m * MIN);
      start = cur < anchor ? cur : anchor;
      end = cur < anchor ? new Date(anchor.getTime() + 15 * MIN) : new Date(Math.max(cur.getTime(), anchor.getTime() + 15 * MIN));
    }
    const next = { ...d, start, end, moved };
    dragRef.current = next;
    setDrag(next);
  };

  const runAutoScroll = () => {
    const el = scrollRef.current;
    const a = autoScroll.current;
    if (!el || !a.v) return;
    el.scrollTop += a.v;
    a.raf = requestAnimationFrame(runAutoScroll);
  };

  const begin = (e: RPointerEvent, d: Omit<Drag, 'x0' | 'y0' | 'moved' | 'pointerId'>) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const nd = { ...d, x0: e.clientX, y0: e.clientY, moved: false, pointerId: e.pointerId };
    dragRef.current = nd;
    setDrag(nd);
  };
  const onPointerMove = (e: RPointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    update(d, e.clientX, e.clientY);
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    const edge = 40;
    const v = e.clientY < r.top + edge ? -8 : e.clientY > r.bottom - edge ? 8 : 0;
    const a = autoScroll.current;
    if (v && !a.v) {
      a.v = v;
      a.raf = requestAnimationFrame(runAutoScroll);
    } else if (!v && a.v) {
      a.v = 0;
      cancelAnimationFrame(a.raf);
    } else a.v = v;
  };
  const finish = (e: RPointerEvent, cancelled = false) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    autoScroll.current.v = 0;
    cancelAnimationFrame(autoScroll.current.raf);
    dragRef.current = null;
    setDrag(null);
    if (cancelled) return;
    if (d.mode === 'create') {
      if (!d.moved) onCreate(d.start, new Date(d.start.getTime() + 60 * MIN), false);
      else onCreate(d.start, d.end, false);
      return;
    }
    if (!d.occ) return;
    if (!d.moved) return onOpen(d.occ);
    if (d.start.getTime() === d.occ.start.getTime() && d.end.getTime() === d.occ.end.getTime()) return;
    onMove(d.occ, d.start, d.end);
  };

  const keyMove = (e: KeyboardEvent, o: Occ) => {
    if (!e.altKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    if (e.shiftKey && canResize(o) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const end = new Date(Math.max(o.start.getTime() + 15 * MIN, o.end.getTime() + (e.key === 'ArrowUp' ? -15 : 15) * MIN));
      return onMove(o, o.start, end);
    }
    if (!canMove(o)) return;
    const shift = e.key === 'ArrowUp' ? -15 * MIN : e.key === 'ArrowDown' ? 15 * MIN : e.key === 'ArrowLeft' ? -864e5 : 864e5;
    const s = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? addDays(o.start, shift > 0 ? 1 : -1) : new Date(o.start.getTime() + shift);
    onMove(o, s, new Date(s.getTime() + (o.end.getTime() - o.start.getTime())));
  };

  const today = dateKey(now);
  const allDay = days.map((d) => onDay(rows, d).filter((o) => o.allDay));
  const hasAllDay = allDay.some((x) => x.length);
  const hours = Array.from({ length: 24 }, (_, h) => h);

  return (
    <div className={`timegrid ${drag ? 'is-dragging' : ''}`} style={{ ['--days' as string]: days.length }}>
      <div className="tg-head" aria-hidden={days.length === 1 ? undefined : undefined}>
        <div className="tg-gutter" />
        {days.map((d) => (
          <div key={dateKey(d)} className={`tg-dayhead ${dateKey(d) === today ? 'is-today' : ''}`}>
            {onPickDay && days.length > 1 ? (
              <button type="button" className="link-btn" onClick={() => onPickDay(d)} aria-label={`${fmtDay(d, { weekday: 'short' })} ${d.getDate()}: show ${fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}`}>
                <span className="tg-dow">{fmtDay(d, { weekday: 'short' })}</span> <span className="tg-dnum">{d.getDate()}</span>
              </button>
            ) : (
              <span>
                <span className="tg-dow">{fmtDay(d, { weekday: 'long' })}</span> <span className="tg-dnum">{d.getDate()}</span>
              </span>
            )}
          </div>
        ))}
      </div>
      {hasAllDay && (
        <div className="tg-allday">
          <div className="tg-gutter small muted">All day</div>
          {allDay.map((list, i) => (
            <div key={i} className="tg-allday-cell">
              {list.map((o) => (
                <OccChip key={o.key} o={o} color={colorOf(o)} timeFormat={timeFormat} onClick={() => onOpen(o)} />
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="tg-scroll" ref={scrollRef}>
        <div className="tg-body">
          <div className="tg-gutter">
            {hours.map((h) => (
              <div key={h} className="tg-hour-label" style={{ height: HOUR }}>
                {h === 0 ? '' : fmtTime(new Date(2000, 0, 1, h), timeFormat).replace(':00', '')}
              </div>
            ))}
          </div>
          <div className="tg-cols" ref={colsRef}>
            {days.map((d, di) => {
              const dayRows = onDay(rows, d).filter((o) => !o.allDay);
              const laid = layoutDay(dayRows.map((o) => clip(o, d)));
              const nowTop = dateKey(d) === today ? ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR : null;
              return (
                <div
                  key={dateKey(d)}
                  className={`tg-col ${dateKey(d) === today ? 'is-today' : ''}`}
                  data-col={di}
                  style={{ height: 24 * HOUR }}
                  onPointerDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    const m = Math.floor(minutesAt(e.clientY) / 30) * 30;
                    const s = new Date(startOfDay(d).getTime() + m * MIN);
                    begin(e, { mode: 'create', day0: di, start: s, end: new Date(s.getTime() + 30 * MIN) });
                  }}
                  onPointerMove={onPointerMove}
                  onPointerUp={(e) => finish(e)}
                  onPointerCancel={(e) => finish(e, true)}
                >
                  {hours.map((h) => (
                    <div key={h} className="tg-line" style={{ top: h * HOUR }} aria-hidden />
                  ))}
                  {nowTop != null && <div className="tg-now" style={{ top: nowTop }} aria-hidden />}
                  {laid.map(({ occ, col, cols }) => {
                    const orig = dayRows.find((x) => x.key === occ.key)!;
                    const dragging = drag?.occ?.key === orig.key && drag.moved;
                    const top = ((occ.start.getTime() - startOfDay(d).getTime()) / 3600000) * HOUR;
                    const h = occ.point ? 24 : Math.max(20, ((occ.end.getTime() - occ.start.getTime()) / 3600000) * HOUR - 2);
                    return (
                      <div
                        key={occ.key}
                        className={`tg-event ${occ.point ? 'is-point' : ''} ${orig.cancelled ? 'is-cancelled' : ''} ${orig.done ? 'is-done' : ''} ${dragging ? 'is-ghosted' : ''} kind-${occ.kind}`}
                        style={{ top, height: h, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`, ['--c' as string]: colorOf(orig) }}
                      >
                        <button
                          type="button"
                          className="tg-event-btn"
                          aria-describedby="tg-keys"
                          onPointerDown={(e) => {
                            if (!canMove(orig)) return;
                            e.stopPropagation();
                            begin(e, { occ: orig, mode: 'move', day0: di, start: orig.start, end: orig.end });
                          }}
                          onPointerMove={onPointerMove}
                          onPointerUp={(e) => finish(e)}
                          onPointerCancel={(e) => finish(e, true)}
                          onClick={(e) => {
                            // Pointer clicks are handled in finish(); this is for keyboard activation.
                            if (e.detail === 0 || !canMove(orig)) onOpen(orig);
                          }}
                          onKeyDown={(e) => keyMove(e, orig)}
                        >
                          <OccBody o={orig} timeFormat={timeFormat} short={h < 40} />
                          <span className="visually-hidden">
                            , {fmtDay(orig.start)}
                            {h < 40 ? `, ${occTimeLabel(orig, timeFormat)}` : ''}
                            {orig.cancelled ? ', cancelled' : ''}
                            {orig.done ? ', done' : ''}
                          </span>
                        </button>
                        {canResize(orig) && h >= 28 && (
                          <span
                            className="tg-resize"
                            aria-hidden
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              begin(e, { occ: orig, mode: 'resize', day0: di, start: orig.start, end: orig.end });
                            }}
                            onPointerMove={onPointerMove}
                            onPointerUp={(e) => finish(e)}
                            onPointerCancel={(e) => finish(e, true)}
                          />
                        )}
                      </div>
                    );
                  })}
                  {drag && drag.moved && (drag.mode !== 'move' || drag.occ) && sameDay(drag.start, d) && (
                    <div
                      className="tg-ghost"
                      style={{ top: ((drag.start.getTime() - startOfDay(d).getTime()) / 3600000) * HOUR, height: Math.max(18, ((drag.end.getTime() - drag.start.getTime()) / 3600000) * HOUR), ['--c' as string]: drag.occ ? colorOf(drag.occ) : 'var(--rose)' }}
                      aria-hidden
                    >
                      {fmtTime(drag.start, timeFormat)}–{fmtTime(drag.occ?.point ? drag.start : drag.end, timeFormat)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <p id="tg-keys" className="visually-hidden">
        Press Enter to open. Alt with the arrow keys moves it 15 minutes or a day; Alt, Shift and up or down changes its length.
      </p>
    </div>
  );
}

const sameDay = (a: Date, b: Date) => dateKey(a) === dateKey(b);

/** Overnight items are drawn only within the day shown. */
function clip(o: Occ, day: Date): Occ {
  const d0 = startOfDay(day);
  const d1 = addDays(d0, 1);
  if (o.start >= d0 && o.end <= d1) return o;
  return { ...o, start: o.start < d0 ? d0 : o.start, end: o.end > d1 ? d1 : o.end };
}

export function OccBody({ o, timeFormat, short }: { o: Occ; timeFormat: '12h' | '24h'; short?: boolean }) {
  return (
    <>
      <span className="occ-title">
        {o.kind === 'assignment' && <Flag size={12} aria-hidden />}
        {o.kind === 'target' && <Clock size={12} aria-hidden />}
        {o.done && <CheckCircle2 size={12} aria-hidden />}
        {o.recurring && o.kind === 'event' && <Repeat size={12} aria-hidden />}
        {o.changed && !o.cancelled && <AlertTriangle size={12} aria-hidden />}
        {o.title}
      </span>
      {!short && (
        <span className="occ-meta">
          {occTimeLabel(o, timeFormat)}
          {o.location ? ` · ${o.location}` : ''}
          {o.assignment && o.kind === 'assignment' && o.assignment.progress != null ? ` · ${o.assignment.progress}%` : ''}
        </span>
      )}
    </>
  );
}

export function OccChip({ o, color, timeFormat, onClick, showTime }: { o: Occ; color: string; timeFormat: '12h' | '24h'; onClick: () => void; showTime?: boolean }) {
  return (
    <button type="button" className={`occ-chip kind-${o.kind} ${o.cancelled ? 'is-cancelled' : ''} ${o.done ? 'is-done' : ''}`} style={{ ['--c' as string]: color }} onClick={onClick}>
      {showTime && !o.allDay && <span className="occ-chip-time">{fmtTime(o.start, timeFormat)} </span>}
      <span className="occ-chip-title">{o.title}</span>
      <span className="visually-hidden">
        , {occTimeLabel(o, timeFormat)}
        {o.cancelled ? ', cancelled' : ''}
        {o.done ? ', done' : ''}
      </span>
    </button>
  );
}
