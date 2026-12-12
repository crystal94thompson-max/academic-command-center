import { ClipboardPaste } from 'lucide-react';
import { useState } from 'react';
import { DuplicateError } from '../../db/actions';
import { createAssignment, ValidationError } from '../../db/assignmentActions';
import type { AssignmentKind } from '../../db/schema';
import { useAcademicData } from '../../hooks/useAcademicData';
import { ASSIGNMENT_CATEGORIES, parsePasted, type PasteFindings } from '../../lib/assignments';
import { useToast } from '../../state/Toast';
import { toISO } from '../dashboard/context';
import { Button, Modal, Notice, SelectInput, TextArea, TextInput } from '../ui';
import { courseOptions } from './bits';

export interface CaptureDefaults {
  courseId?: string | null;
  kind?: AssignmentKind;
  dueDate?: string;
}

const fmt = (d: { date: string; time: string | null }) =>
  `${new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}${d.time ? `, ${d.time}` : ''}`;

/**
 * Quick add: only a title is needed. Anything without a course and due date
 * waits in the Assignment Inbox. Pasted Canvas / Brightspace text is kept as
 * the instructions; dates and points found in it are offered, never assumed.
 */
export function QuickCapture({ defaults, onClose, onOpen }: { defaults?: CaptureDefaults; onClose: () => void; onOpen: (id: string) => void }) {
  const data = useAcademicData();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(defaults?.courseId ?? '');
  const [kind, setKind] = useState<AssignmentKind>(defaults?.kind ?? 'assignment');
  const [dueDate, setDueDate] = useState(defaults?.dueDate ?? '');
  const [dueTime, setDueTime] = useState('');
  const [paste, setPaste] = useState('');
  const [found, setFound] = useState<PasteFindings | null>(null);
  const [use, setUse] = useState({ due: false, available: false, points: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const courses = data.courses.filter((c) => c.archived === 0 && c.status !== 'completed' && c.status !== 'withdrawn');

  const read = (text: string) => {
    setPaste(text);
    const f = text.trim() ? parsePasted(text, new Date()) : null;
    setFound(f);
    // Findings start ticked and are shown with any note (e.g. a year that was not written) — untick anything that is wrong.
    setUse({ due: !!f?.due, available: !!f?.available, points: !!f?.points });
  };

  const save = async (andOpen: boolean) => {
    const t = title.trim() || (found?.title?.value ?? '');
    if (!t) return setError('Give it a title (that is all you need).');
    setError(null);
    setBusy(true);
    try {
      const due = use.due && found?.due ? toISO(found.due.value.date, found.due.value.time ?? '23:59') : dueDate ? toISO(dueDate, dueTime || '23:59') : null;
      const a = await createAssignment({
        title: t,
        courseId: courseId || null,
        kind,
        dueAt: due,
        availableAt: use.available && found?.available ? toISO(found.available.value.date, found.available.value.time ?? '00:00') : null,
        pointsPossible: use.points && found?.points ? found.points.value : null,
        description: paste.trim() || undefined,
        inbox: true,
      });
      const filed = !!(courseId && due);
      onClose();
      if (andOpen) onOpen(a.id);
      else toast(filed ? `Added “${a.title}”.` : `Saved “${a.title}” to your Assignment Inbox.`, { label: 'Open', run: () => onOpen(a.id) });
    } catch (err) {
      setError(err instanceof ValidationError ? Object.values(err.fields)[0] : err instanceof DuplicateError || err instanceof Error ? err.message : 'That could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Quick add"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={() => save(true)}>
            Save and add details
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => save(false)}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <TextInput label="What is it?" required value={title} onChange={setTitle} error={error ?? undefined} autoFocus placeholder="e.g. Week 4 discussion post" />
        <p className="small muted">Everything else is optional. Without a course and due date it waits in your Assignment Inbox until you sort it.</p>
        <div className="form-grid">
          <SelectInput label="Course" value={courseId} onChange={setCourseId} emptyLabel="— Decide later —" options={courseOptions(courses, data.terms, data.schools)} />
          <SelectInput label="Category" value={kind} onChange={(v) => setKind(v as AssignmentKind)} options={ASSIGNMENT_CATEGORIES} />
          <TextInput label="Due date" type="date" value={dueDate} onChange={setDueDate} hint={use.due ? 'Using the date from your pasted text.' : undefined} />
          <TextInput label="Due time" type="time" value={dueTime} onChange={setDueTime} hint="Blank means 11:59 PM." />
        </div>
        <TextArea label="Paste instructions (optional)" value={paste} onChange={read} rows={5} hint="From Canvas, Brightspace or a syllabus. It is saved as the instructions, word for word." />
        {found && (found.title || found.due || found.available || found.points) && (
          <Notice tone="sage" icon={<ClipboardPaste size={18} aria-hidden />}>
            <p>
              <strong>Found in your pasted text.</strong> Tick only what is right.
            </p>
            <div className="stack-sm mt-2">
              {found.title && !title.trim() && (
                <Button size="sm" onClick={() => setTitle(found.title!.value)}>
                  Use “{found.title.value}” as the title
                </Button>
              )}
              {found.due && (
                <label className="check">
                  <input type="checkbox" checked={use.due} onChange={(e) => setUse((u) => ({ ...u, due: e.target.checked }))} />
                  <span>
                    Due {fmt(found.due.value)}
                    {found.due.check && <span className="small muted"> — {found.due.check}</span>}
                  </span>
                </label>
              )}
              {found.available && (
                <label className="check">
                  <input type="checkbox" checked={use.available} onChange={(e) => setUse((u) => ({ ...u, available: e.target.checked }))} />
                  <span>
                    Available from {fmt(found.available.value)}
                    {found.available.check && <span className="small muted"> — {found.available.check}</span>}
                  </span>
                </label>
              )}
              {found.points && (
                <label className="check">
                  <input type="checkbox" checked={use.points} onChange={(e) => setUse((u) => ({ ...u, points: e.target.checked }))} />
                  <span>{found.points.value} points</span>
                </label>
              )}
            </div>
          </Notice>
        )}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
