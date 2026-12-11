import type { Table } from 'dexie';
import { db } from './database';
import { relationsForParent } from './relations';
import { ENTITY_TABLES, TABLE_LABELS, type BaseRecord, type EntityTable, type ID, type TableRecordMap } from './schema';

/**
 * Generic data access used by every module, so create / edit / archive /
 * restore / delete behave the same way everywhere and relationship rules are
 * always applied.
 */

export function newId(): ID {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Fallback for very old browsers: RFC 4122 v4 from getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const nowISO = () => new Date().toISOString();

type RecordOf<T extends EntityTable> = TableRecordMap[T];
/** Fields the caller supplies; base fields are filled in automatically. */
export type NewRecord<T extends EntityTable> = Omit<RecordOf<T>, keyof BaseRecord> & Partial<BaseRecord>;

function table<T extends EntityTable>(name: T): Table<RecordOf<T>, string> {
  return db.table(name) as Table<RecordOf<T>, string>;
}

export async function createRecord<T extends EntityTable>(name: T, data: NewRecord<T>): Promise<RecordOf<T>> {
  const ts = nowISO();
  const record = {
    archived: 0,
    archivedAt: null,
    archiveBatchId: null,
    isDemo: 0,
    source: { kind: 'manual' },
    ...data,
    id: data.id ?? newId(),
    createdAt: data.createdAt ?? ts,
    updatedAt: ts,
  } as RecordOf<T>;
  await table(name).add(record);
  return record;
}

export async function updateRecord<T extends EntityTable>(
  name: T,
  id: ID,
  patch: Partial<Omit<RecordOf<T>, 'id' | 'createdAt'>>,
): Promise<void> {
  const changed = await table(name).update(id, { ...patch, updatedAt: nowISO() } as never);
  if (!changed) throw new Error(`Could not find that ${TABLE_LABELS[name].one} to update.`);
}

export function getRecord<T extends EntityTable>(name: T, id: ID) {
  return table(name).get(id);
}

export function listActive<T extends EntityTable>(name: T) {
  return table(name).where('archived').equals(0).toArray();
}

export function listArchived<T extends EntityTable>(name: T) {
  return table(name).where('archived').equals(1).toArray();
}

/* ───────────────────────── Relationship walking ───────────────────────── */

export interface Impact {
  /** Records removed (or archived) along with the root, per table, root included. */
  cascade: Partial<Record<EntityTable, ID[]>>;
  /** Records that will keep existing but lose their link. */
  unlink: { table: EntityTable; field: string; ids: ID[] }[];
}

async function childIds(parentTable: EntityTable, parentId: ID, kind: 'cascade' | 'nullify') {
  const out: { table: EntityTable; field: string; ids: ID[] }[] = [];
  for (const rel of relationsForParent(parentTable)) {
    if (rel.onDelete !== kind) continue;
    let rows = (await db.table(rel.child).where(rel.field).equals(parentId).toArray()) as Record<string, unknown>[];
    if (rel.when) rows = rows.filter((r) => r[rel.when!.field] === rel.when!.equals);
    if (rows.length) out.push({ table: rel.child, field: rel.field, ids: rows.map((r) => r.id as ID) });
  }
  return out;
}

/** Works out everything a delete would touch, without changing anything. */
export async function getImpact(name: EntityTable, id: ID): Promise<Impact> {
  const cascade: Partial<Record<EntityTable, Set<ID>>> = { [name]: new Set([id]) };
  const queue: [EntityTable, ID][] = [[name, id]];
  while (queue.length) {
    const [t, pid] = queue.shift()!;
    for (const c of await childIds(t, pid, 'cascade')) {
      const set = (cascade[c.table] ??= new Set());
      for (const cid of c.ids) {
        if (!set.has(cid)) {
          set.add(cid);
          queue.push([c.table, cid]);
        }
      }
    }
  }
  // Nullify links from any record being deleted, skipping records that are themselves deleted.
  const unlinkMap = new Map<string, { table: EntityTable; field: string; ids: Set<ID> }>();
  for (const [t, ids] of Object.entries(cascade) as [EntityTable, Set<ID>][]) {
    for (const pid of ids) {
      for (const n of await childIds(t, pid, 'nullify')) {
        const keep = n.ids.filter((cid) => !cascade[n.table]?.has(cid));
        if (!keep.length) continue;
        const key = `${n.table}.${n.field}`;
        const entry = unlinkMap.get(key) ?? { table: n.table, field: n.field, ids: new Set<ID>() };
        keep.forEach((k) => entry.ids.add(k));
        unlinkMap.set(key, entry);
      }
    }
  }
  return {
    cascade: Object.fromEntries(Object.entries(cascade).map(([k, v]) => [k, [...v!]])),
    unlink: [...unlinkMap.values()].map((u) => ({ ...u, ids: [...u.ids] })),
  };
}

/** Plain-language summary for confirmation dialogs. */
export function describeImpact(root: EntityTable, impact: Impact): string[] {
  const lines: string[] = [];
  for (const [t, ids] of Object.entries(impact.cascade) as [EntityTable, ID[]][]) {
    const n = t === root ? ids.length - 1 : ids.length;
    if (n > 0) lines.push(`${n} ${n === 1 ? TABLE_LABELS[t].one : TABLE_LABELS[t].many} will also be removed`);
  }
  const unlinkCounts = new Map<EntityTable, Set<ID>>();
  for (const u of impact.unlink) {
    const s = unlinkCounts.get(u.table) ?? new Set();
    u.ids.forEach((i) => s.add(i));
    unlinkCounts.set(u.table, s);
  }
  for (const [t, s] of unlinkCounts) {
    lines.push(`${s.size} ${s.size === 1 ? TABLE_LABELS[t].one : TABLE_LABELS[t].many} will be kept, just no longer linked`);
  }
  return lines;
}

const ALL_TABLES = () => db.tables;

/** Permanently deletes a record and applies relationship rules. Confirm in the UI first. */
export async function deleteRecord(name: EntityTable, id: ID): Promise<Impact> {
  return db.transaction('rw', ALL_TABLES(), async () => {
    const impact = await getImpact(name, id);
    const ts = nowISO();
    for (const u of impact.unlink) {
      await db.table(u.table).where('id').anyOf(u.ids).modify({ [u.field]: null, updatedAt: ts });
    }
    for (const [t, ids] of Object.entries(impact.cascade) as [EntityTable, ID[]][]) {
      await db.table(t).bulkDelete(ids);
      if (t === 'documents') await db.documentBlobs.bulkDelete(ids);
    }
    return impact;
  });
}

/**
 * Archives a record and everything that depends on it, as one batch. Nothing
 * is lost; restoreRecord brings the whole batch back.
 */
export async function archiveRecord(name: EntityTable, id: ID): Promise<ID> {
  const batchId = newId();
  await db.transaction('rw', ALL_TABLES(), async () => {
    const impact = await getImpact(name, id);
    const ts = nowISO();
    for (const [t, ids] of Object.entries(impact.cascade) as [EntityTable, ID[]][]) {
      await db
        .table(t)
        .where('id')
        .anyOf(ids)
        .filter((r: BaseRecord) => r.archived === 0)
        .modify({ archived: 1, archivedAt: ts, archiveBatchId: batchId, updatedAt: ts });
    }
  });
  return batchId;
}

/** Restores an archived record together with everything archived in the same batch. */
export async function restoreRecord(name: EntityTable, id: ID): Promise<number> {
  return db.transaction('rw', ALL_TABLES(), async () => {
    const rec = (await db.table(name).get(id)) as BaseRecord | undefined;
    if (!rec) throw new Error(`Could not find that ${TABLE_LABELS[name].one}.`);
    const ts = nowISO();
    const patch = { archived: 0, archivedAt: null, archiveBatchId: null, updatedAt: ts };
    if (!rec.archiveBatchId) {
      await db.table(name).update(id, patch);
      return 1;
    }
    let n = 0;
    for (const t of ENTITY_TABLES) {
      n += await db
        .table(t)
        .where('archived')
        .equals(1)
        .filter((r: BaseRecord) => r.archiveBatchId === rec.archiveBatchId)
        .modify(patch);
    }
    return n;
  });
}

/** Record counts per table — used by module pages and the dashboard. */
export async function countActive(): Promise<Record<EntityTable, number>> {
  const entries = await Promise.all(
    ENTITY_TABLES.map(async (t) => [t, await db.table(t).where('archived').equals(0).count()] as const),
  );
  return Object.fromEntries(entries) as Record<EntityTable, number>;
}
