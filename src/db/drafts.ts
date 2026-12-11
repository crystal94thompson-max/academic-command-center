import { db } from './database';
import { nowISO } from './repository';

/** Saved incomplete work: forms write here as you type and read back on return. */
export async function saveDraft(key: string, data: unknown) {
  await db.drafts.put({ id: key, data, updatedAt: nowISO() });
}

export async function loadDraft<T>(key: string): Promise<T | undefined> {
  return (await db.drafts.get(key))?.data as T | undefined;
}

export async function clearDraft(key: string) {
  await db.drafts.delete(key);
}
