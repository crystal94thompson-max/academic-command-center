import { db, DB_SCHEMA_VERSION } from './database';
import { normalizePreferences } from './preferences';
import { nowISO } from './repository';
import { ENTITY_TABLES, type EntityTable, type UserPreferences } from './schema';

/**
 * Full backups as a single JSON file. Optionally encrypted on this device with
 * a passphrase (AES-GCM, key from PBKDF2-SHA-256). The passphrase is never
 * stored; without it an encrypted backup cannot be opened.
 */

export const BACKUP_APP_ID = 'academic-command-center';
export const BACKUP_FORMAT = 1;

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  format: number;
  schemaVersion: number;
  exportedAt: string;
  tables: Partial<Record<EntityTable, Record<string, unknown>[]>>;
  preferences: UserPreferences | null;
  files: { id: string; type: string; base64: string }[];
}

interface EncryptedBackupFile {
  app: typeof BACKUP_APP_ID;
  format: number;
  encrypted: true;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  iv: string;
  ciphertext: string;
}

const toB64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export async function createBackup(): Promise<BackupFile> {
  const tables: BackupFile['tables'] = {};
  for (const t of ENTITY_TABLES) tables[t] = await db.table(t).toArray();
  const blobs = await db.documentBlobs.toArray();
  const files = await Promise.all(
    blobs.map(async (b) => ({ id: b.id, type: b.data.type, base64: toB64(await b.data.arrayBuffer()) })),
  );
  return {
    app: BACKUP_APP_ID,
    format: BACKUP_FORMAT,
    schemaVersion: DB_SCHEMA_VERSION,
    exportedAt: nowISO(),
    tables,
    preferences: (await db.preferences.get('user')) ?? null,
    files,
  };
}

const ITERATIONS = 250_000;

async function deriveKey(passphrase: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function serializeBackup(backup: BackupFile, passphrase?: string): Promise<string> {
  const json = JSON.stringify(backup);
  if (!passphrase) return json;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json));
  const out: EncryptedBackupFile = {
    app: BACKUP_APP_ID,
    format: BACKUP_FORMAT,
    encrypted: true,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toB64(salt) },
    iv: toB64(iv),
    ciphertext: toB64(ct),
  };
  return JSON.stringify(out);
}

export class BackupError extends Error {}

export function isEncryptedBackup(text: string): boolean {
  try {
    return JSON.parse(text)?.encrypted === true;
  } catch {
    return false;
  }
}

export async function parseBackup(text: string, passphrase?: string): Promise<BackupFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not a readable backup (it is not valid JSON).');
  }
  const obj = raw as Partial<EncryptedBackupFile & BackupFile>;
  if (obj?.app !== BACKUP_APP_ID) throw new BackupError('This file was not made by Academic Command Center.');
  if (obj.encrypted) {
    if (!passphrase) throw new BackupError('This backup is protected. Enter its passphrase to open it.');
    try {
      const key = await deriveKey(passphrase, fromB64(obj.kdf!.salt));
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(obj.iv!) as BufferSource }, key, fromB64(obj.ciphertext!) as BufferSource);
      raw = JSON.parse(new TextDecoder().decode(pt));
    } catch {
      throw new BackupError('That passphrase did not open this backup. Check it and try again.');
    }
  }
  return validateBackup(raw);
}

function validateBackup(raw: unknown): BackupFile {
  const b = raw as BackupFile;
  if (!b || b.app !== BACKUP_APP_ID || typeof b.tables !== 'object' || b.tables === null) {
    throw new BackupError('This backup is missing its data section.');
  }
  if (typeof b.format !== 'number' || b.format > BACKUP_FORMAT) {
    throw new BackupError('This backup was made by a newer version of the app.');
  }
  for (const [name, rows] of Object.entries(b.tables)) {
    if (!ENTITY_TABLES.includes(name as EntityTable)) throw new BackupError(`Unknown section in backup: "${name}".`);
    if (!Array.isArray(rows)) throw new BackupError(`Section "${name}" is not a list.`);
    for (const r of rows) {
      if (!r || typeof r !== 'object' || typeof (r as { id?: unknown }).id !== 'string') {
        throw new BackupError(`A record in "${name}" has no valid id.`);
      }
    }
  }
  if (b.files && !Array.isArray(b.files)) throw new BackupError('Attached files section is damaged.');
  return { ...b, files: b.files ?? [], preferences: b.preferences ?? null };
}

/** Replaces all local data with the backup, in one transaction (all or nothing). */
export async function restoreBackup(backup: BackupFile): Promise<{ records: number }> {
  let records = 0;
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear();
    for (const t of ENTITY_TABLES) {
      const rows = (backup.tables[t] ?? []).map((r) => ({ archived: 0, isDemo: 0, ...r }));
      records += rows.length;
      if (rows.length) await db.table(t).bulkAdd(rows);
    }
    if (backup.files.length) {
      await db.documentBlobs.bulkAdd(
        backup.files.map((f) => ({ id: f.id, data: new Blob([fromB64(f.base64) as BlobPart], { type: f.type }) })),
      );
    }
    await db.preferences.put(normalizePreferences(backup.preferences ?? undefined));
  });
  return { records };
}

/** Removes every record, file, draft and preference on this device. */
export async function eraseAllData() {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear();
  });
}

export function backupFileName(date = new Date()) {
  const d = date.toISOString().slice(0, 10);
  return `academic-command-center-backup-${d}.json`;
}
