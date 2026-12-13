import { CheckCircle2, RotateCcw, SkipForward, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { db } from '../../db/database';
import { ValidationError } from '../../db/assignmentActions';
import { completeBlock, reopenBlock, saveBlock, skipBlock } from '../../db/calendarActions';
import { deleteRecord } from '../../db/repository';
import type { StudySession, TimeBlockType } from '../../db/schema';
import { dateKey, formatMinutes, isDone } from '../../lib/academics';
import { atTime, BLOCK_TYPES, blockTypeOf, hhmm } from '../../lib/calendar';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { useToast } from '../../state/Toast';
import { FormModal } from '../dashboard/forms';
import { Button, ConfirmDialog, Notice, SelectInput, TextArea, TextInput } from '../ui';
import { ReminderPicker, useCourseOpts } from './bits';

export interface NewBlockDefaults {
  start?: Date;
  end?: Date;
  blockType?: TimeBlockType;
  assignmentId?: string | null;
  examId?: string | null;
  courseId?: string | null;
  conceptId?: string | null;
  title?: string;
}

/** A time block: study, assignment work, exam prep, reading, meals, exercise, breaks, travel… */
export function BlockDialog({ data, blockId, defaults, onClose, onOpenAssignment }: { data: ScheduleData; blockId?: string; defaults?: NewBlockDefaults; onClose: () => void; onOpenAssignment: (id: string) => void }) {
  const b = blockId ? data.sessions.find((s) => s.id === blockId) : undefined;
  if (blockId && !b)
    return (
      <FormModal title="Block not found" onClose={onClose}>
        <p>This time block was deleted.</p>
      </FormModal>
    );
  return <BlockForm data={data} b={b} defaults={defaults} onClose={onClose} onOpenAssignment={onOpenAssignment} />;
}

function BlockForm({ data, b, defaults, onClose, onOpenAssignment }: { data: ScheduleData; b?: StudySession; defaults?: NewBlockDefaults; onClose: () => void; onOpenAssignment: (id: string) => void }) {
  const toast = useToast();
  const courseOpts = useCourseOpts(data);
  const s0 = b?.plannedStart ? new Date(b.plannedStart) : (defaults?.start ?? atTime(dateKey(new Date()), '16:00'));
  const e0 = b?.plannedEnd ? new Date(b.plannedEnd) : (defaults?.end ?? new Date(s0.getTime() + 50 * 60000));
  const linked = data.assignments.find((a) => a.id === (b?.assignmentId ?? defaults?.assignmentId));
  const conceptId = b ? b.conceptId : defaults?.conceptId;
  const concept = useLiveQuery(() => (conceptId ? db.concepts.get(conceptId) : undefined), [conceptId]);
  const [v, setV] = useState({
    title: b?.title ?? defaults?.title ?? (linked ? `Work on ${linked.title}` : ''),
    blockType: (b ? blockTypeOf(b) : (defaults?.blockType ?? (defaults?.assignmentId ? 'assignment' : defaults?.examId ? 'exam_prep' : 'study'))) as TimeBlockType,
    date: dateKey(s0),
    start: hhmm(s0),
    end: hhmm(e0),
    courseId: b?.courseId ?? defaults?.courseId ?? linked?.courseId ?? '',
    assignmentId: b?.assignmentId ?? defaults?.assignmentId ?? '',
    examId: b?.examId ?? defaults?.examId ?? '',
    location: b?.location ?? '',
    notes: b?.notes ?? '',
    reminders: b?.reminderOffsets ?? [],
  });
  const [actual, setActual] = useState(b?.actualMinutes != null ? String(b.actualMinutes) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => setV((p) => ({ ...p, [k]: x }));
  const planned = b?.plannedStart && b.plannedEnd ? Math.round((new Date(b.plannedEnd).getTime() - new Date(b.plannedStart).getTime()) / 60000) : null;
  const openAssignments = data.assignments.filter((a) => !isDone(a) || a.id === v.assignmentId).sort((x, y) => (x.dueAt ?? '9').localeCompare(y.dueAt ?? '9'));
  const exams = data.exams.filter((e) => e.status === 'upcoming' || e.id === v.examId);

  const submit = async () => {
    const start = atTime(v.date, v.start);
    let end = atTime(v.date, v.end);
    if (v.end && v.start && end <= start) end = new Date(end.getTime() + 864e5);
    const errs: Record<string, string> = {};
    if (!v.start) errs.start = 'Add a start time.';
    if (!v.end) errs.end = 'Add an end time.';
    setErrors(errs);
    if (Object.keys(errs).length) return false;
    try {
      await saveBlock({ title: v.title, blockType: v.blockType, start: start.toISOString(), end: end.toISOString(), courseId: v.courseId || null, assignmentId: v.assignmentId || null, examId: v.examId || null, conceptId: b ? (b.conceptId ?? null) : (defaults?.conceptId ?? null), location: v.location, notes: v.notes, reminderOffsets: v.reminders }, b?.id);
      toast(b ? 'Block saved. Official deadlines are unchanged.' : 'Time block added.');
    } catch (err) {
      if (err instanceof ValidationError) {
        setErrors(err.fields);
        return false;
      }
      throw err;
    }
  };

  return (
    <>
      <FormModal
        title={b ? 'Edit time block' : 'New time block'}
        onClose={onClose}
        onSubmit={submit}
        wide
        extraActions={
          b ? (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} aria-hidden /> Delete
            </Button>
          ) : undefined
        }
      >
        {b && (
          <div className="block-status">
            <p className="small">
              <strong>Status:</strong> {b.status === 'completed' ? `Done · ${formatMinutes(b.actualMinutes ?? 0)} actual` : b.status === 'skipped' ? 'Skipped' : b.status === 'in_progress' ? 'In progress' : 'Planned'}
              {planned != null && ` · ${formatMinutes(planned)} planned`}
              {b.rescheduledCount ? ` · moved ${b.rescheduledCount} time${b.rescheduledCount === 1 ? '' : 's'}` : ''}
            </p>
            {b.status !== 'completed' ? (
              <div className="inline-add">
                <TextInput label="Minutes you actually worked" type="number" min={0} max={1440} value={actual} onChange={setActual} placeholder={planned != null ? String(planned) : ''} error={errors.actualMinutes} />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    try {
                      await completeBlock(b.id, actual.trim() === '' ? null : Number(actual));
                      toast('Marked as done. Nice work.');
                      onClose();
                    } catch (err) {
                      if (err instanceof ValidationError) setErrors(err.fields);
                    }
                  }}
                >
                  <CheckCircle2 size={16} aria-hidden /> Mark done
                </Button>
                {b.status !== 'skipped' && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      await skipBlock(b.id);
                      toast('Skipped. You can reschedule it any time.');
                      onClose();
                    }}
                  >
                    <SkipForward size={16} aria-hidden /> Skip
                  </Button>
                )}
              </div>
            ) : (
              <Button
                size="sm"
                onClick={async () => {
                  await reopenBlock(b.id);
                  toast('Back to planned.');
                }}
              >
                <RotateCcw size={16} aria-hidden /> Mark not done
              </Button>
            )}
          </div>
        )}
        {concept && (
          <Notice tone="sage">
            Studying{' '}
            <Link to={`/study/concept/${concept.id}`} onClick={onClose}>
              {concept.title}
            </Link>
            . Completing this block logs your time; it does not change the concept’s mastery.
          </Notice>
        )}
        {linked && (
          <Notice tone="sage">
            For{' '}
            <button type="button" className="link-btn" onClick={() => onOpenAssignment(linked.id)}>
              {linked.title}
            </button>
            . Moving this block never changes the official deadline.
          </Notice>
        )}
        <div className="form-grid">
          <TextInput label="Title" value={v.title} onChange={set('title')} required error={errors.title} autoFocus={!b} />
          <SelectInput label="Type" value={v.blockType} onChange={(x) => set('blockType')(x as TimeBlockType)} options={BLOCK_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
        </div>
        <div className="form-grid">
          <TextInput label="Date" type="date" value={v.date} onChange={set('date')} required />
          <TextInput label="Starts" type="time" value={v.start} onChange={set('start')} required error={errors.start} />
          <TextInput label="Ends" type="time" value={v.end} onChange={set('end')} required error={errors.end} />
        </div>
        <div className="form-grid">
          <SelectInput label="Course" value={v.courseId ?? ''} onChange={set('courseId')} options={courseOpts} emptyLabel="— None —" />
          <SelectInput
            label="Assignment"
            value={v.assignmentId ?? ''}
            onChange={(x) => {
              const a = data.assignments.find((y) => y.id === x);
              setV((p) => ({ ...p, assignmentId: x, courseId: a?.courseId ?? p.courseId, blockType: x && p.blockType === 'study' ? 'assignment' : p.blockType }));
            }}
            options={openAssignments.map((a) => ({ value: a.id, label: a.title }))}
            emptyLabel="— None —"
          />
          {exams.length > 0 && <SelectInput label="Exam" value={v.examId ?? ''} onChange={set('examId')} options={exams.map((e) => ({ value: e.id, label: e.title }))} emptyLabel="— None —" />}
          <TextInput label="Where" value={v.location} onChange={set('location')} />
        </div>
        <TextArea label="Notes" value={v.notes} onChange={set('notes')} rows={2} />
        <ReminderPicker value={v.reminders} onChange={set('reminders')} />
      </FormModal>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this time block?"
        body={<p>“{b?.title}” and any time recorded on it will be removed. The assignment itself is not affected.</p>}
        confirmLabel="Delete block"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteRecord('studySessions', b!.id);
          setConfirmDelete(false);
          toast('Block deleted.');
          onClose();
        }}
      />
    </>
  );
}
