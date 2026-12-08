// Key storage in the browser (r13-s1 requirement 8): its own IndexedDB `boardy-keys` (store `keys`, key = workspace id,
// value { keyId, key: base64 }) – apart from the main database DB_NAME, so the key is never part of a backup, an export or
// the flags. Without IndexedDB (private window in some browsers) nothing is kept: the next run asks for the recovery key.
// r13-s2: other secrets (the connection with its credentials, the recovery key) in the same store under `secret:<name>` – a key
// that is never a workspace id (UUID).

import { KEY_ID_RE, type WorkspaceKey } from '@/core/sync/aesGcm';
import { base64Decode, base64Encode } from '@/core/sync/bytes';

import type { SyncKeyStore } from './types';

/** Gespeicherter Name (S-E4, tests/unit/storedNames.test.ts) – nie die Haupt-Datenbank DB_NAME. */
export const KEY_DB_NAME = 'boardy-keys';
const STORE = 'keys';
/** Key prefix of the other secrets in the store (stored name, S-E4). */
export const SECRET_KEY_PREFIX = 'secret:';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const syncKeyStore: SyncKeyStore = {
  async get(workspaceId) {
    const v = (await withStore<unknown>('readonly', (s) => s.get(workspaceId))) as { keyId?: unknown; key?: unknown } | undefined;
    if (!v || typeof v.keyId !== 'string' || !KEY_ID_RE.test(v.keyId) || typeof v.key !== 'string') return undefined;
    const key = base64Decode(v.key);
    return key ? ({ keyId: v.keyId, key } satisfies WorkspaceKey) : undefined;
  },
  async put(workspaceId, k) {
    await withStore('readwrite', (s) => s.put({ keyId: k.keyId, key: base64Encode(k.key) }, workspaceId));
  },
  async remove(workspaceId) {
    await withStore('readwrite', (s) => s.delete(workspaceId));
  },
  async getSecret(name) {
    const v = await withStore<unknown>('readonly', (s) => s.get(`${SECRET_KEY_PREFIX}${name}`));
    return typeof v === 'string' ? v : undefined;
  },
  async putSecret(name, value) {
    await withStore('readwrite', (s) => s.put(value, `${SECRET_KEY_PREFIX}${name}`));
  },
  async removeSecret(name) {
    await withStore('readwrite', (s) => s.delete(`${SECRET_KEY_PREFIX}${name}`));
  },
};
