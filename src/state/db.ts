// IndexedDB: the working document and, later, the shelf. Every call is wrapped:
// when storage is missing or throws (private browsing, a full disk), the call
// resolves to nothing and the app carries on without saving.

import type { CutSource, FlakeDocument } from '../core/document.ts';

const DB_NAME = 'snowflake';
const DB_VERSION = 1;
const WORK = 'work';
const FLAKES = 'flakes';
const CURRENT = 'current';

/** What the working slot holds: the document and the cuts that were undone. */
export interface WorkRecord {
  doc: FlakeDocument;
  redo: CutSource[];
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.addEventListener('upgradeneeded', () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORK)) db.createObjectStore(WORK);
      if (!db.objectStoreNames.contains(FLAKES)) {
        db.createObjectStore(FLAKES, { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
      }
    });
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
    request.addEventListener('blocked', () => reject(new Error('blocked')));
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  try {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(WORK, mode);
        const request = act(tx.objectStore(WORK));
        tx.addEventListener('complete', () => resolve(request.result));
        tx.addEventListener('error', () => reject(tx.error));
        tx.addEventListener('abort', () => reject(tx.error));
      });
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is WorkRecord => {
  const r = v as WorkRecord | undefined;
  return (
    !!r && !!r.doc && r.doc.version === 1 && Array.isArray(r.doc.cuts) && Array.isArray(r.redo)
  );
};

/** The saved working document, or null when there is none or storage fails. */
export async function loadWork(): Promise<WorkRecord | null> {
  const value = await run('readonly', (s) => s.get(CURRENT));
  return isRecord(value) ? value : null;
}

/** Saves the working document; failures are swallowed. */
export async function saveWork(record: WorkRecord): Promise<void> {
  await run('readwrite', (s) => s.put(record, CURRENT));
}
