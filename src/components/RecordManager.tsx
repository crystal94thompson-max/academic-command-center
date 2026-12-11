import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { db } from '../db/database';
import { IMPORTANT_TABLES } from '../db/relations';
import { archiveRecord, createRecord, deleteRecord, describeImpact, getImpact, restoreRecord, updateRecord, type NewRecord } from '../db/repository';
import { TABLE_LABELS, type BaseRecord, type EntityTable } from '../db/schema';
import { useDraft } from '../hooks/useDraft';
import { recordTitle } from '../lib/format';
import { useToast } from '../state/Toast';
import { Badge, Button, ConfirmDialog, Field, Notice } from './ui';

export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'url' | 'date' | 'select' | 'number';
  required?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  /** Allow leaving a select empty (stored as null). */
  optional?: boolean;
}

type FormValues = Record<string, string>;
type Row = BaseRecord & Record<string, unknown>;

/**
 * Reusable list + form for a table: add, edit, archive, restore and delete,
 * with saved drafts and impact-aware delete confirmations. Built for Settings
 * in Phase 1 and meant to be reused by modules in later phases.
 */
export function RecordManager({
  table,
  fields,
  subtitle,
  validate,
  filter,
  emptyText,
  addLabel,
}: {
  table: EntityTable;
  fields: FieldDef[];
  subtitle?: (r: Row) => string;
  validate?: (v: FormValues) => Record<string, string>;
  filter?: (r: Row) => boolean;
  emptyText: string;
  addLabel: string;
}) {
  const label = TABLE_LABELS[table];
  const toast = useToast();
  const rows = useLiveQuery(() => db.table(table).toArray() as Promise<Row[]>, [table]);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ row: Row; details: string[]; heavy: boolean } | null>(null);

  const visible = (rows ?? []).filter((r) => !filter || filter(r)).sort((a, b) => recordTitle(table, a).localeCompare(recordTitle(table, b)));
  const active = visible.filter((r) => r.archived === 0);
  const archived = visible.filter((r) => r.archived === 1);

  const askDelete = async (row: Row) => {
    const impact = await getImpact(table, row.id);
    const details = describeImpact(table, impact);
    const cascadeCount = Object.values(impact.cascade).reduce((n, ids) => n + (ids?.length ?? 0), 0) - 1;
    setPendingDelete({ row, details, heavy: IMPORTANT_TABLES.includes(table) && cascadeCount > 0 });
  };

  const doArchive = async (row: Row) => {
    await archiveRecord(table, row.id);
    toast(`Archived “${recordTitle(table, row)}”. Its history is kept.`, { label: 'Undo', run: () => restoreRecord(table, row.id) });
  };

  return (
    <div className="stack-sm">
      {active.length === 0 && editing !== 'new' && <p className="muted">{emptyText}</p>}
      {active.length > 0 && (
        <ul className="list" aria-label={label.many}>
          {active.map((r) =>
            editing === r.id ? (
              <li key={r.id} className="list-row" style={{ display: 'block' }}>
                <RecordForm
                  table={table}
                  fields={fields}
                  validate={validate}
                  existing={r}
                  onDone={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={r.id} className="list-row">
                {typeof r.color === 'string' && <span className="swatch" style={{ background: r.color }} aria-hidden />}
                <span className="grow">
                  <strong>{recordTitle(table, r)}</strong>
                  {subtitle && <span className="small muted" style={{ display: 'block' }}>{subtitle(r)}</span>}
                </span>
                {r.isDemo === 1 && <Badge tone="gold">Sample</Badge>}
                <span className="row-actions">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r.id)} aria-label={`Edit ${recordTitle(table, r)}`}>
                    <Pencil size={16} aria-hidden /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => doArchive(r)} aria-label={`Archive ${recordTitle(table, r)}`}>
                    <Archive size={16} aria-hidden /> Archive
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => askDelete(r)} aria-label={`Delete ${recordTitle(table, r)}`}>
                    <Trash2 size={16} aria-hidden /> Delete
                  </Button>
                </span>
              </li>
            ),
          )}
        </ul>
      )}

      {editing === 'new' ? (
        <RecordForm table={table} fields={fields} validate={validate} onDone={() => setEditing(null)} />
      ) : (
        <Button variant="secondary" onClick={() => setEditing('new')} disabled={editing !== null}>
          <Plus size={18} aria-hidden /> {addLabel}
        </Button>
      )}

      {archived.length > 0 && (
        <div>
          <Button size="sm" variant="ghost" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'Hide' : 'Show'} archived ({archived.length})
          </Button>
          {showArchived && (
            <ul className="list" aria-label={`Archived ${label.many}`}>
              {archived.map((r) => (
                <li key={r.id} className="list-row">
                  <span className="grow muted">{recordTitle(table, r)}</span>
                  <Badge tone="neutral">Archived</Badge>
                  <span className="row-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const n = await restoreRecord(table, r.id);
                        toast(n > 1 ? `Restored “${recordTitle(table, r)}” and ${n - 1} linked records.` : `Restored “${recordTitle(table, r)}”.`);
                      }}
                    >
                      <ArchiveRestore size={16} aria-hidden /> Restore
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => askDelete(r)} aria-label={`Delete ${recordTitle(table, r)} permanently`}>
                      <Trash2 size={16} aria-hidden /> Delete
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title={`Delete this ${label.one}?`}
        body={
          pendingDelete && (
            <>
              <p>
                “{recordTitle(table, pendingDelete.row)}” will be permanently removed. If you might want it later, <strong>Archive</strong> keeps it out of
                the way without losing anything.
              </p>
            </>
          )
        }
        details={pendingDelete?.details}
        requireText={pendingDelete?.heavy ? 'delete' : undefined}
        confirmLabel="Delete permanently"
        onCancel={() => setPendingDelete(null)}
        onConfirm={async () => {
          const row = pendingDelete!.row;
          await deleteRecord(table, row.id);
          setPendingDelete(null);
          toast(`Deleted “${recordTitle(table, row)}”.`);
        }}
      />
    </div>
  );
}

function initialValues(fields: FieldDef[], existing?: Row): FormValues {
  return Object.fromEntries(
    fields.map((f) => {
      const v = existing?.[f.key];
      if (v !== undefined && v !== null) return [f.key, String(v)];
      if (f.type === 'select' && !f.optional && f.options?.length) return [f.key, f.options[0].value];
      return [f.key, ''];
    }),
  );
}

function RecordForm({
  table,
  fields,
  validate,
  existing,
  onDone,
}: {
  table: EntityTable;
  fields: FieldDef[];
  validate?: (v: FormValues) => Record<string, string>;
  existing?: Row;
  onDone: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const draftKey = `form.${table}.${existing?.id ?? 'new'}`;
  const { value, setValue, restored, reset } = useDraft<FormValues>(draftKey, initialValues(fields, existing));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    for (const f of fields) if (f.required && !value[f.key]?.trim()) errs[f.key] = `${f.label} is needed.`;
    Object.assign(errs, validate?.(value) ?? {});
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.getElementById(`${formId}-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    const data: Record<string, unknown> = {};
    for (const f of fields) {
      const v = value[f.key]?.trim() ?? '';
      data[f.key] = f.type === 'number' ? (v === '' ? null : Number(v)) : v === '' ? (f.type === 'select' || f.type === 'date' ? null : '') : v;
    }
    if (existing) await updateRecord(table, existing.id, data as never);
    else await createRecord(table, data as unknown as NewRecord<typeof table>);
    await reset();
    toast(existing ? 'Changes saved.' : `${TABLE_LABELS[table].one[0].toUpperCase()}${TABLE_LABELS[table].one.slice(1)} added.`);
    onDone();
  };

  return (
    <form onSubmit={submit} noValidate aria-label={existing ? `Edit ${TABLE_LABELS[table].one}` : `New ${TABLE_LABELS[table].one}`} style={{ paddingTop: 8 }}>
      {restored && (
        <div style={{ marginBottom: 12 }}>
          <Notice tone="sage">We kept what you had typed last time. Carry on where you left off.</Notice>
        </div>
      )}
      <div className="form-grid">
        {fields.map((f) => {
          const id = `${formId}-${f.key}`;
          const common = {
            id,
            value: value[f.key] ?? '',
            'aria-invalid': errors[f.key] ? true : undefined,
            'aria-required': f.required || undefined,
            onChange: (e: { target: { value: string } }) => setValue((v) => ({ ...v, [f.key]: e.target.value })),
          };
          return (
            <Field key={f.key} label={f.required ? `${f.label} (required)` : f.label} hint={f.hint} error={errors[f.key]} htmlFor={id}>
              {f.type === 'select' ? (
                <select className="select" {...common}>
                  {f.optional && <option value="">— None —</option>}
                  {(f.options ?? []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="input" type={f.type} inputMode={f.type === 'number' ? 'decimal' : undefined} {...common} />
              )}
            </Field>
          );
        })}
      </div>
      <div className="form-actions">
        <Button type="submit" variant="primary">
          {existing ? 'Save changes' : 'Save'}
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            await reset();
            onDone();
          }}
        >
          Cancel
        </Button>
        <span className="small muted">Your typing is saved as a draft automatically.</span>
      </div>
    </form>
  );
}
