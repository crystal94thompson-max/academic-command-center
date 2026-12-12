import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { updateAssignment, ValidationError } from '../../db/assignmentActions';
import { editRecurring, moveBlock, moveEvent, movePatternDay, type EditScope } from '../../db/calendarActions';
import { updateRecord } from '../../db/repository';
import type { ScheduleException } from '../../db/schema';
import { addDays, startOfDay } from '../../lib/academics';
import { collectOccurrences, type Occ } from '../../lib/calendar';
import { overlapsWith, type Suggestion } from '../../lib/scheduling';
import { useScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { useAssignmentPanel } from '../assignments/PanelProvider';
import { FormModal } from '../dashboard/forms';
import { ConfirmDialog } from '../ui';
import { AssistantList, type AssistantScope } from './Assistant';
import { BlockDialog, type NewBlockDefaults } from './BlockDialog';
import { EventDialog, ScopeDialog, type NewEventDefaults } from './EventDialog';
import { OccurrenceDialog } from './OccurrenceDialog';
import { ClassScheduleForm, CommitmentForm, LogHoursForm, RotationForm } from './PatternForms';
import { fmtDay, fmtTime } from './bits';

type Dialog =
  | { kind: 'event'; eventId?: string; date?: string; defaults?: NewEventDefaults }
  | { kind: 'block'; blockId?: string; defaults?: NewBlockDefaults }
  | { kind: 'occ'; occ: Occ }
  | { kind: 'class'; id?: string; courseId?: string }
  | { kind: 'commitment'; id?: string }
  | { kind: 'rotation'; id?: string }
  | { kind: 'hours'; rotationId: string; date?: string }
  | { kind: 'assistant'; scope?: AssistantScope };

interface Pending {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  run: () => Promise<void>;
}

export interface ScheduleUI {
  /** Opens whatever the item is: the assignment panel, an event, a block, or session details. */
  openOcc: (o: Occ) => void;
  newEvent: (d?: NewEventDefaults) => void;
  newBlock: (d?: NewBlockDefaults) => void;
  editBlock: (id: string) => void;
  classSchedule: (opts?: { id?: string; courseId?: string }) => void;
  commitment: (id?: string) => void;
  rotation: (id?: string) => void;
  logHours: (rotationId: string, date?: string) => void;
  assistant: (scope?: AssistantScope) => void;
  /** Drag-and-drop or keyboard moves. Asks first whenever an official date or a repeating series would change. */
  moveOcc: (o: Occ, start: Date, end: Date) => Promise<void>;
}

const noop = () => {};
const Ctx = createContext<ScheduleUI>({ openOcc: noop, newEvent: noop, newBlock: noop, editBlock: noop, classSchedule: noop, commitment: noop, rotation: noop, logHours: noop, assistant: noop, moveOcc: async () => {} });
export const useScheduleUI = () => useContext(Ctx);

export function ScheduleUIProvider({ children }: { children: ReactNode }) {
  const data = useScheduleData();
  const { prefs } = usePreferences();
  const toast = useToast();
  const { openAssignment } = useAssignmentPanel();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [scopeFor, setScopeFor] = useState<{ o: Occ; start: Date; end: Date } | null>(null);

  const open = useCallback((d: Dialog) => {
    setDialog(null);
    requestAnimationFrame(() => setDialog(d));
  }, []);
  const close = useCallback(() => setDialog(null), []);

  /** Tell you when a move lands on top of something — never moves anything else. */
  const overlapNote = useCallback(
    (o: Occ, start: Date, end: Date) => {
      if (!data || o.allDay) return '';
      const around = collectOccurrences(data, startOfDay(start), addDays(startOfDay(start), 2));
      const hits = overlapsWith(around, start, end, o.key).filter((x) => x.source.id !== o.source.id);
      return hits.length ? ` Heads up: it now overlaps “${hits[0].title}”${hits.length > 1 ? ` and ${hits.length - 1} more` : ''}.` : '';
    },
    [data],
  );

  const moveOcc = useCallback(
    async (o: Occ, start: Date, end: Date) => {
      const when = `${fmtDay(start)}, ${fmtTime(start, prefs.timeFormat)}`;
      try {
        switch (o.kind) {
          case 'block': {
            const prevStart = o.start;
            const prevEnd = o.end;
            await moveBlock(o.source.id, start, end);
            toast(`Block moved. Official deadlines did not change.${overlapNote(o, start, end)}`, { label: 'Undo', run: () => void moveBlock(o.source.id, prevStart, prevEnd) });
            return;
          }
          case 'event': {
            if (o.recurring && o.source.date) {
              setScopeFor({ o, start, end });
              return;
            }
            const prev = { s: o.start, e: o.end };
            await moveEvent(o.source.id, start, o.allDay ? null : end);
            toast(`Event moved.${overlapNote(o, start, end)}`, { label: 'Undo', run: () => void moveEvent(o.source.id, prev.s, o.allDay ? null : prev.e) });
            return;
          }
          case 'target':
            await updateRecord('assignments', o.source.id, { targetAt: start.toISOString() });
            toast(`Your own target moved to ${when}. The official deadline is unchanged.`);
            return;
          case 'assignment': {
            const a = data?.assignments.find((x) => x.id === o.source.id);
            setPending({
              title: 'Change the official deadline?',
              body: (
                <>
                  <p>
                    “{o.title}” is officially due {fmtDay(o.start)}, {fmtTime(o.start, prefs.timeFormat)}. Change it to <strong>{when}</strong>?
                  </p>
                  <p className="small muted">Only do this if your instructor changed the due date. To plan your own earlier finish, set a personal target in the assignment instead.</p>
                </>
              ),
              confirmLabel: 'Change official deadline',
              run: async () => {
                await updateAssignment(o.source.id, { dueAt: start.toISOString() });
                toast('Official deadline changed.', { label: 'Undo', run: () => void updateAssignment(o.source.id, { dueAt: a?.dueAt ?? o.start.toISOString() }) });
              },
            });
            return;
          }
          case 'exam':
            setPending({
              title: 'Change the exam time?',
              body: <p>Move “{o.title}” to {when}? Only do this if the exam was actually rescheduled.</p>,
              confirmLabel: 'Change exam time',
              run: async () => {
                await updateRecord('exams', o.source.id, { startsAt: start.toISOString() });
                toast('Exam time changed.');
              },
            });
            return;
          case 'session':
            setPending({
              title: 'Move this class session?',
              body: <p>Move “{o.title}” to {when}?</p>,
              confirmLabel: 'Move session',
              run: async () => {
                await updateRecord('learningItems', o.source.id, { startsAt: start.toISOString() });
                toast('Session moved.');
              },
            });
            return;
          case 'class':
          case 'clinical':
          case 'commitment':
            setPending({
              title: `Move this ${o.kind === 'clinical' ? 'shift' : o.kind === 'class' ? 'class' : 'commitment'} for one day?`,
              body: <p>Only the {fmtDay(o.start)} occurrence of “{o.title}” moves to {when}. The regular weekly pattern stays the same.</p>,
              confirmLabel: 'Move for this day',
              run: async () => {
                await movePatternDay(o.source.table as ScheduleException['targetTable'], o.source.id, o.source.date!, start, end);
                toast(`Moved for that day only.${overlapNote(o, start, end)}`);
              },
            });
            return;
          default:
            toast('Term dates are changed in the term settings.');
        }
      } catch (err) {
        toast(err instanceof ValidationError || err instanceof Error ? err.message : 'That could not be moved.');
      }
    },
    [data, prefs.timeFormat, toast, overlapNote],
  );

  const applyScope = async (scope: EditScope) => {
    if (!scopeFor) return;
    const { o, start, end } = scopeFor;
    setScopeFor(null);
    try {
      await editRecurring(o.source.id, o.source.date!, { startsAt: start.toISOString(), endsAt: o.allDay ? null : end.toISOString() }, scope);
      toast(`${scope === 'this' ? 'Moved this occurrence.' : scope === 'future' ? 'Moved this and following occurrences.' : 'Moved every occurrence.'}${overlapNote(o, start, end)}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'That could not be moved.');
    }
  };

  const value = useMemo<ScheduleUI>(
    () => ({
      openOcc: (o) => {
        if (o.kind === 'assignment' || o.kind === 'target') return openAssignment(o.source.id);
        if (o.kind === 'event') return open({ kind: 'event', eventId: o.source.id, date: o.source.date });
        if (o.kind === 'block') return open({ kind: 'block', blockId: o.source.id });
        open({ kind: 'occ', occ: o });
      },
      newEvent: (d) => open({ kind: 'event', defaults: d }),
      newBlock: (d) => open({ kind: 'block', defaults: d }),
      editBlock: (id) => open({ kind: 'block', blockId: id }),
      classSchedule: (o) => open({ kind: 'class', id: o?.id, courseId: o?.courseId }),
      commitment: (id) => open({ kind: 'commitment', id }),
      rotation: (id) => open({ kind: 'rotation', id }),
      logHours: (rotationId, date) => open({ kind: 'hours', rotationId, date }),
      assistant: (scope) => open({ kind: 'assistant', scope }),
      moveOcc,
    }),
    [open, openAssignment, moveOcc],
  );

  const adjust = (s: Suggestion) => open({ kind: 'block', defaults: { start: s.start, end: s.end, assignmentId: s.assignmentId, examId: s.examId, courseId: s.courseId, blockType: s.blockType, title: s.title } });

  return (
    <Ctx.Provider value={value}>
      {children}
      {data && dialog?.kind === 'event' && <EventDialog data={data} eventId={dialog.eventId} date={dialog.date} defaults={dialog.defaults} onClose={close} onOpenEvent={(id, date) => open({ kind: 'event', eventId: id, date })} />}
      {data && dialog?.kind === 'block' && <BlockDialog data={data} blockId={dialog.blockId} defaults={dialog.defaults} onClose={close} onOpenAssignment={(id) => { close(); openAssignment(id); }} />}
      {data && dialog?.kind === 'occ' && (
        <OccurrenceDialog
          data={data}
          occ={dialog.occ}
          onClose={close}
          actions={{
            editClassSchedule: (id) => open({ kind: 'class', id }),
            editCommitment: (id) => open({ kind: 'commitment', id }),
            editRotation: (id) => open({ kind: 'rotation', id }),
            logHours: (rotationId, date) => open({ kind: 'hours', rotationId, date }),
            newBlock: (d) => open({ kind: 'block', defaults: d }),
          }}
        />
      )}
      {data && dialog?.kind === 'class' && <ClassScheduleForm data={data} id={dialog.id} courseId={dialog.courseId} onClose={close} />}
      {data && dialog?.kind === 'commitment' && <CommitmentForm data={data} id={dialog.id} onClose={close} />}
      {data && dialog?.kind === 'rotation' && <RotationForm data={data} id={dialog.id} onClose={close} />}
      {data && dialog?.kind === 'hours' && <LogHoursForm data={data} rotationId={dialog.rotationId} date={dialog.date} onClose={close} />}
      {data && dialog?.kind === 'assistant' && (
        <FormModal title="Find study time" wide onClose={close}>
          <AssistantList data={data} scope={dialog.scope} onAdjust={adjust} onOpenAssignment={(id) => { close(); openAssignment(id); }} />
        </FormModal>
      )}
      <ScopeDialog open={!!scopeFor} title="Move a repeating event" onCancel={() => setScopeFor(null)} onChoose={applyScope} />
      <ConfirmDialog
        open={!!pending}
        title={pending?.title ?? ''}
        body={pending?.body}
        confirmLabel={pending?.confirmLabel ?? 'Confirm'}
        cancelLabel="Leave it as it is"
        tone="primary"
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          const p = pending!;
          setPending(null);
          try {
            await p.run();
          } catch (err) {
            toast(err instanceof Error ? err.message : 'That could not be changed.');
          }
        }}
      />
    </Ctx.Provider>
  );
}
