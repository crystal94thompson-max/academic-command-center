import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DuplicateError } from '../../db/actions';
import { updateAssignment, ValidationError, type AssignmentFields } from '../../db/assignmentActions';
import type { ID } from '../../db/schema';
import { Field } from '../ui';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/** Saves single fields as you edit, and keeps each field's own error message. */
export function useAutosave(id: ID) {
  const [state, setState] = useState<SaveState>('idle');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useCallback(
    async (patch: Partial<AssignmentFields>) => {
      const keys = Object.keys(patch);
      setState('saving');
      try {
        await updateAssignment(id, patch);
        setErrors((e) => {
          const n = { ...e };
          for (const k of keys) delete n[k];
          return n;
        });
        setState('saved');
        return true;
      } catch (err) {
        if (err instanceof ValidationError) setErrors((e) => ({ ...e, ...err.fields }));
        else {
          const msg = err instanceof DuplicateError || err instanceof Error ? err.message : 'That could not be saved.';
          setErrors((e) => ({ ...e, ...Object.fromEntries(keys.map((k) => [k, msg])) }));
        }
        setState('error');
        return false;
      }
    },
    [id],
  );
  return { state, errors, save };
}

export function SaveIndicator({ state }: { state: SaveState }) {
  return (
    <span className={`save-state save-${state}`} role="status" aria-live="polite">
      {state === 'saving' ? 'Saving…' : state === 'saved' ? 'All changes saved' : state === 'error' ? 'Not saved — see the message below' : 'Changes save automatically'}
    </span>
  );
}

/**
 * A text/number/date field that saves itself shortly after you stop typing,
 * and immediately when you leave it.
 */
export function AutoField({
  label,
  initial,
  onCommit,
  error,
  type = 'text',
  multiline,
  rows = 4,
  hint,
  min,
  max,
  placeholder,
  className,
}: {
  label: string;
  initial: string;
  onCommit: (v: string) => void | Promise<unknown>;
  error?: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'url';
  multiline?: boolean;
  rows?: number;
  hint?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  className?: string;
}) {
  const id = useId();
  const [v, setV] = useState(initial);
  const last = useRef(initial);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(v);
  latest.current = v;
  const commit = useCallback(() => {
    window.clearTimeout(timer.current);
    if (latest.current === last.current) return;
    last.current = latest.current;
    void onCommit(latest.current);
  }, [onCommit]);
  // Follow changes made elsewhere (e.g. on the board) when you are not editing this field.
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current && initial !== last.current) {
      last.current = initial;
      setV(initial);
    }
  }, [initial]);
  useEffect(() => () => commit(), [commit]);
  const change = (x: string) => {
    setV(x);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(commit, type === 'date' || type === 'time' ? 300 : 800);
  };
  const common = {
    id,
    value: v,
    'aria-invalid': error ? true : undefined,
    onFocus: () => (focused.current = true),
    onBlur: () => {
      focused.current = false;
      commit();
    },
  } as const;
  return (
    <div className={className}>
      <Field label={label} hint={hint} error={error} htmlFor={id}>
        {multiline ? (
          <textarea {...common} className="input" rows={rows} onChange={(e) => change(e.target.value)} placeholder={placeholder} />
        ) : (
          <input {...common} className="input" type={type} inputMode={type === 'number' ? 'decimal' : undefined} min={min} max={max} placeholder={placeholder} onChange={(e) => change(e.target.value)} />
        )}
      </Field>
    </div>
  );
}

export const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));

/** A checkbox that ticks instantly; the saved value follows a moment later. */
export function InstantCheck({ checked, onToggle, label, className }: { checked: boolean; onToggle: () => unknown; label?: string; className?: string }) {
  const [on, setOn] = useState(checked);
  useEffect(() => setOn(checked), [checked]);
  return (
    <input
      type="checkbox"
      className={className}
      checked={on}
      aria-label={label}
      onChange={() => {
        setOn(!on);
        void onToggle();
      }}
    />
  );
}
