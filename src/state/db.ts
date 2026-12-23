// IndexedDB: the working document and the shelf. Every call is wrapped: when storage
// is missing or throws (private browsing, a full disk), the call resolves to null or
// false and the app carries on without saving.
//
// The shelf holds two kinds of record under one shape: a flake that was unfolded, and a paper
// that was put away before it ever was (`folded`), which is kept so that it can be cut again and
// is never shown open. The mark is optional, so a record written before it existed is a flake.

import {
  validateCuts,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from '../core/document.ts';
import { keeping } from './shelf.ts';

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

/**
 * A record on the shelf: a flake, or a paper put away folded. Its id is its document's
 * (`documentId`), so a document is kept once.
 */
export interface ShelfFlake {
  id: string;
  doc: FlakeDocument;
  name: string;
  number: number;
  /** When it was first unfolded (a folded paper: when it was put away), in milliseconds since 1970. */
  createdAt: number;
  /** A small PNG of the flake alone on a clear ground; null when none could be drawn. */
  thumb: Blob | null;
  /** Set on a paper that was put away before it was ever unfolded; absent on a flake. */
  folded?: true;
  /** A folded paper's undone cuts, the next one to redo last, so it comes back as it was left. */
  redo?: CutSource[];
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

/** One transaction on one store: `act`'s request's result once it has completed, null on failure. */
async function run<T>(
  store: typeof WORK | typeof FLAKES,
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<{ value: T } | null> {
  try {
    const db = await open();
    try {
      return await new Promise<{ value: T }>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = act(tx.objectStore(store));
        tx.addEventListener('complete', () => resolve({ value: request.result }));
        tx.addEventListener('error', () => reject(tx.error));
        tx.addEventListener('abort', () => reject(tx.error));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** A stored value as a work record, checked field by field; null when anything is off. */
function toRecord(value: unknown): WorkRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const doc = validateDocument(v.doc);
  const redo = validateCuts(v.redo);
  return doc && redo ? { doc, redo } : null;
}

/** The saved working document, or null when there is none, it is malformed or storage fails. */
export async function loadWork(): Promise<WorkRecord | null> {
  const found = await run(WORK, 'readonly', (s) => s.get(CURRENT));
  return toRecord(found?.value);
}

/** Saves the working document; failures are swallowed. */
export async function saveWork(record: WorkRecord): Promise<void> {
  await run(WORK, 'readwrite', (s) => s.put(record, CURRENT));
}

/**
 * A stored value as a shelf record, checked field by field; null when anything is off. Only the
 * fields a record has are kept. A folded paper whose undone cuts cannot be read keeps its cuts.
 */
export function toFlake(value: unknown): ShelfFlake | null {
  if (typeof value !== 'object' || value === null) return null;
  const {
    id,
    doc: stored,
    name,
    number,
    createdAt,
    thumb,
    folded,
    redo,
  } = value as Record<string, unknown>;
  const doc = validateDocument(stored);
  if (!doc || typeof id !== 'string' || typeof name !== 'string') return null;
  if (typeof number !== 'number' || !Number.isFinite(createdAt)) return null;
  return {
    id,
    doc,
    name,
    number,
    createdAt: createdAt as number,
    thumb: thumb instanceof Blob ? thumb : null,
    ...(folded === true ? { folded, redo: validateCuts(redo) ?? [] } : {}),
  };
}

/** The shelf, newest first, without any record that fails its check; null when storage fails. */
export async function loadFlakes(): Promise<ShelfFlake[] | null> {
  const found = await run<unknown[]>(FLAKES, 'readonly', (s) => s.index('createdAt').getAll());
  if (!found) return null;
  return found.value
    .map(toFlake)
    .filter((flake) => flake !== null)
    .toReversed();
}

/**
 * Goes on in the same transaction once a request has succeeded. An error thrown there would reach
 * the page and leave the transaction half done, so it undoes the transaction instead.
 */
function next<T>(request: IDBRequest<T>, act: (value: T) => void): void {
  request.addEventListener('success', () => {
    try {
      act(request.result);
    } catch {
      try {
        request.transaction?.abort();
      } catch {
        // It had already been undone.
      }
    }
  });
}

/**
 * Keeps a flake or a folded paper, in one transaction. One already there stays as it is (it only
 * gains a picture it lacks), except that an unfolded flake is written over the folded record of
 * its own paper (`keeping` in `shelf.ts`). With `replaces`, that entry makes way for this one,
 * which takes over its date. Says whether the record is new on the shelf (`added`) or was there
 * (`known`); null when storage fails.
 */
export async function keepFlake(
  flake: ShelfFlake,
  replaces: string | null,
): Promise<'added' | 'known' | null> {
  let outcome: 'added' | 'known' = 'added';
  const done = await run(FLAKES, 'readwrite', (s) => {
    const same = s.get(flake.id);
    next(same, (value) => {
      const kept = keeping(toFlake(value), flake);
      outcome = kept.outcome;
      if (kept.outcome === 'known') {
        if (kept.put) s.put(kept.put);
        return;
      }
      if (replaces === null) {
        s.put(flake);
        return;
      }
      next(s.get(replaces), (old) => {
        const createdAt = toFlake(old)?.createdAt ?? flake.createdAt;
        s.delete(replaces);
        s.put({ ...flake, createdAt });
      });
    });
    return same;
  });
  return done && outcome;
}

/** Puts a flake back as it was; false when storage fails. */
export async function restoreFlake(flake: ShelfFlake): Promise<boolean> {
  return (await run(FLAKES, 'readwrite', (s) => s.put(flake))) !== null;
}

/** Takes a flake off the shelf; false when storage fails. */
export async function removeFlake(id: string): Promise<boolean> {
  return (await run(FLAKES, 'readwrite', (s) => s.delete(id))) !== null;
}

/**
 * Takes a folded paper's record off the shelf, when the record under this id is one: a flake that
 * was unfolded meanwhile stays. False when storage fails.
 */
export async function removeFolded(id: string): Promise<boolean> {
  const done = await run(FLAKES, 'readwrite', (s) => {
    const same = s.get(id);
    next(same, (value) => {
      if (toFlake(value)?.folded) s.delete(id);
    });
    return same;
  });
  return done !== null;
}

/**
 * Gives the folded paper under this id the picture it lacks, in one transaction. A record that
 * has gone meanwhile, was unfolded or has a picture is left alone. True when it was written.
 */
export async function pictureFolded(id: string, thumb: Blob): Promise<boolean> {
  let written = false;
  const done = await run(FLAKES, 'readwrite', (s) => {
    const same = s.get(id);
    next(same, (value) => {
      const known = toFlake(value);
      if (!known?.folded || known.thumb) return;
      s.put({ ...known, thumb });
      written = true;
    });
    return same;
  });
  return done !== null && written;
}
