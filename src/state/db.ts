// IndexedDB: the working document and the shelf. Every call is wrapped: when storage
// is missing or throws (private browsing, a full disk), the call resolves to null or
// false and the app carries on without saving.
//
// The shelf holds two kinds of record under one shape: a flake that was unfolded, and a paper
// that was put away before it ever was (`folded`), which is kept so that it can be cut again and
// is never shown open. The mark is optional, so a record written before it existed is a flake.
//
// A flake keeps the number it was given when it was first unfolded and saved (`ordinal`). The
// highest number given is kept beside the working document, under a key of its own in the `work`
// store, so a number is never given twice, even after its flake was deleted.
//
// Saved work that cannot be read (it fails its check, or its replay) may still be read by a later
// release, so it is never lost: the save that takes its place first copies it, as it was stored, to
// a free key of `RESCUES` in the `work` store, in one transaction. A copy is never written over, and
// where none can be made nothing is saved. Work that makes the page fail each time it opens goes to
// the same keys when the visitor asks for a new sheet (`setWorkAside`). Nothing reads the copies yet.
//
// A folded paper that is taken up from the shelf keeps its record until the working document really
// holds it: the save that writes it there takes the record away in the same transaction.
//
// The rule for every record that is taken away other than by the visitor's own Delete (`supersede`
// is the one place that does it): a saved record is deleted only in the transaction that writes, or
// finds written, the very paper it holds or one that contains it.
//
// A picture is stored as its file's bytes, an ArrayBuffer and nothing beside it: an image file says
// in its first bytes what type it is, and every engine reads that. It is not stored as a Blob: a
// private window of Safari refuses those, and Safari and Firefox refuse one that was read from a
// record that has gone since. A Blob an earlier version stored is read all the same. It is copied
// into bytes (`holdPicture`) as its record is opened or taken up, so the record can be brought back
// with it whichever tab takes it away; a write that only gives the record a number or takes its draft
// mark leaves the Blob as it is. Anything else in a picture's place is no picture, and its record is
// as good as any other.
//
// A picture never costs the paper it is of: where storage has no room for a record with its picture,
// it is written without.
//
// A copy of everything saved, of this device or another, is merged into what is here in one
// transaction (`mergeCopy`; `merging` in `shelf.ts` is the rule): all of it comes in, or nothing.
//
// A record that is changed is written as it is stored, with the change (`changed`). Read through
// `toFlake` first it would lose undone cuts that only a later release can read.
//
// Only one tab saves the working document (`paperLock.ts`). A paper cut in another tab meanwhile is
// kept on the shelf as that tab's `draft`, written anew after every change (`keepAside`). A draft is
// to its tab what the working document is to the other: the tab may write over it, and only that
// tab. Once the paper is put away, by any tab, it is a saved record like the others.
//
// A browser may clear what a site keeps when the device runs short of room. `protect` asks it not
// to, and nothing is said whatever it answers. Most browsers answer by themselves at once; one
// (Firefox) puts the question to the visitor and answers when they do. A question the visitor has
// seen is not put again on a later visit: a mark in localStorage is set before asking and taken
// away only by an answer that came too fast to be a person's.

import {
  isNewerWork,
  validateCuts,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from '../core/document.ts';
import { documentId, nameOf } from '../core/naming.ts';
import { PROTECT, PROTECT_ASKED_KEY } from './constants.ts';
import type { Held, OpenedCopy } from './copyFile.ts';
import {
  beside,
  contains,
  endsWith,
  givesBack,
  goesOver,
  keeping,
  merging,
  numbering,
  saving,
  type Merging,
} from './shelf.ts';

const DB_NAME = 'snowflake';
const DB_VERSION = 1;
const WORK = 'work';
const FLAKES = 'flakes';
const CURRENT = 'current';
const HIGHEST = 'highest';
/** The keys saved work that cannot be read or shown goes to, the first free one taken. */
const RESCUES = ['rescue', 'rescue-2', 'rescue-3'] as const;

/** What the working slot holds: the document and the cuts that were undone. */
export interface WorkRecord {
  doc: FlakeDocument;
  redo: CutSource[];
}

/**
 * Saved work that cannot be read: `record` when it passed its check and could not be replayed,
 * null when it failed the check. `newer` is set when it failed because a newer release made it.
 */
export interface Unreadable {
  is: 'unreadable';
  record: WorkRecord | null;
  newer?: true;
}

/**
 * What reading the saved work answers. `failed` is no answer: storage did not say what is there,
 * which may be good work.
 */
export type SavedWork =
  { is: 'work'; record: WorkRecord } | { is: 'none' } | { is: 'failed' } | Unreadable;

/** A picture as it is stored: an image file's bytes, or the Blob an earlier version stored. */
export type StoredPicture = ArrayBuffer | Blob;

/**
 * A record on the shelf: a flake, or a paper put away folded. Its id is its document's
 * (`documentId`), so a document is kept once.
 */
export interface ShelfFlake {
  id: string;
  doc: FlakeDocument;
  /** Always the document's own (`nameOf`): worked out again when a record is read. */
  name: string;
  number: number;
  /** When it was first unfolded (a folded paper: when it was put away), in milliseconds since 1970. */
  createdAt: number;
  /** A small PNG of the flake alone on a clear ground; null when none could be drawn or stored. */
  thumb: StoredPicture | null;
  /** Set on a paper that was put away before it was ever unfolded; absent on a flake. */
  folded?: true;
  /**
   * A folded paper's undone cuts, the next one to redo last, so it comes back as it was left. A
   * flake has them only when it was unfolded before the working document held them (`keepFlake`).
   */
  redo?: CutSource[];
  /**
   * Which of the visitor's snowflakes it is, 1 for the first: given once, when the flake is first
   * unfolded and saved, and kept for good. Not the catalog `number`. A folded paper has none, nor
   * has an order kept from the dial.
   */
  ordinal?: number;
  /**
   * Set only on an order kept from the dial: the `ordinal` of the flake it is another order of,
   * or null when that is not known.
   */
  variantOf?: number | null;
  /** Set on a folded paper that is still being cut in a tab that does not save the work: that tab. */
  draft?: string;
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

type StoreName = typeof WORK | typeof FLAKES;

/** One transaction on one store: `act`'s request's result once it has completed, null on failure. */
const run = <T>(
  store: StoreName,
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<{ value: T } | null> => transact([store], mode, (tx) => act(tx.objectStore(store)));

/** One transaction on these stores: `act`'s request's result once it has completed, null on failure. */
async function transact<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  act: (tx: IDBTransaction) => IDBRequest<T>,
): Promise<{ value: T } | null> {
  try {
    const db = await open();
    try {
      return await new Promise<{ value: T }>((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        const request = act(tx);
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
export function toRecord(value: unknown): WorkRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  try {
    const doc = validateDocument(v.doc);
    const redo = validateCuts(v.redo);
    return doc && redo ? { doc, redo } : null;
  } catch {
    return null;
  }
}

/** The saved working document, or why there is none to use. */
export async function loadWork(): Promise<SavedWork> {
  const found = await run<unknown>(WORK, 'readonly', (s) => s.get(CURRENT));
  return found ? asSaved(found.value) : { is: 'failed' };
}

/** What a stored value is as the saved work. */
function asSaved(value: unknown): SavedWork {
  if (value === undefined) return { is: 'none' };
  const record = toRecord(value);
  if (record) return { is: 'work', record };
  const { doc, redo } = (value ?? {}) as { doc?: unknown; redo?: unknown };
  return { is: 'unreadable', record, ...(isNewerWork(doc, redo) ? { newer: true } : {}) };
}

/** True when two answers of `loadWork` say the same. Neither may be `failed`. */
export function sameWork(a: SavedWork, b: SavedWork): boolean {
  // Through the check, so a record that was never stored has its fields in the stored order.
  const text = (saved: SavedWork) =>
    saved.is === 'work' ? JSON.stringify(toRecord(saved.record)) : saved.is;
  return text(a) === text(b);
}

/** True when `value`, as it is stored, is the work that was found to be `unreadable`. */
function isThat(value: unknown, unreadable: Unreadable): boolean {
  if (value === undefined) return false;
  const record = toRecord(value);
  return record === null || JSON.stringify(record) === JSON.stringify(unreadable.record);
}

/** A record that came to the table, with the undone cuts it had there: another tab may add some. */
export type Taken = Pick<ShelfFlake, 'id' | 'redo'>;

/** True for a stored record with undone cuts that only a later release can read. */
function hasUnreadUndone(value: unknown): boolean {
  const { redo } = (value ?? {}) as { redo?: unknown };
  return redo !== undefined && !validateCuts(redo);
}

/**
 * Takes these records away where `paper`, which this transaction writes or has found written, holds
 * all that is in them; the others stay, and so does one with undone cuts that cannot be read here. Folded records only, unless `flake` says that an unfolded
 * one was cut further. A draft of the tab `draft` goes too: it is that tab's to write over. Undone
 * cuts that neither the paper nor the tab that took the record knows of were saved there by another
 * tab since, and get a record of their own. So do `rests`, once every record that goes has gone: one
 * of them may be what held a rest until now.
 */
function supersede(
  flakes: IDBObjectStore,
  paper: Pick<ShelfFlake, 'doc' | 'redo'>,
  taken: readonly Taken[],
  { flake = false, draft }: { flake?: boolean; draft?: string | undefined } = {},
  rests: readonly ShelfFlake[] = [],
): void {
  const [known, ...others] = taken;
  if (!known) {
    keepRests(flakes, rests);
    return;
  }
  next<unknown>(flakes.get(known.id), (value) => {
    const record = toFlake(value);
    const mine = draft !== undefined && record?.draft === draft;
    const goes =
      record !== null &&
      !hasUnreadUndone(value) &&
      (record.folded === true || flake) &&
      (mine || contains(paper.doc, record.doc));
    if (goes) flakes.delete(known.id);
    const rest = goes && !mine && !givesBack(paper, record) ? beside(known, record) : null;
    supersede(flakes, paper, others, { flake, draft }, rest ? [...rests, rest] : rests);
  });
}

/**
 * Saves the working document; false when storage fails. All in one transaction:
 * - `over` is the work that could not be read: it is copied to a free key first, unless another
 *   save has already taken its place. When it cannot be copied nothing is written.
 * - `takenUp` are the folded records this paper came from: they are taken away by the
 *   rule of `supersede`, `draft` being this tab.
 */
export async function saveWork(
  record: WorkRecord,
  {
    over,
    takenUp = [],
    draft,
  }: { over?: Unreadable | undefined; takenUp?: readonly Taken[]; draft?: string } = {},
): Promise<boolean> {
  let written = false;
  const stores: StoreName[] = takenUp.length > 0 ? [WORK, FLAKES] : [WORK];
  const done = await transact<unknown>(stores, 'readwrite', (tx): IDBRequest => {
    const s = tx.objectStore(WORK);
    const save = () => {
      const put = s.put(record, CURRENT);
      written = true;
      if (takenUp.length > 0) supersede(tx.objectStore(FLAKES), record, takenUp, { draft });
      return put;
    };
    if (!over) return save();
    const there = s.get(CURRENT);
    next<unknown>(there, (value) => {
      if (!isThat(value, over)) {
        save();
        return;
      }
      next(s.getAllKeys(), (keys) => {
        const free = RESCUES.find((key) => !keys.includes(key));
        if (free === undefined) return;
        // After it, as in `inTurn`.
        next(s.put(value, free), save);
      });
    });
    return there;
  });
  return done !== null && written;
}

/**
 * Takes the work off the table: `saved`, and `newer`, a paper that was to be saved over it and that
 * the database does not have yet. Each goes to a free key of `RESCUES` as `current` is emptied, in
 * one transaction; `saved` needs none when `newer` holds it. False, and nothing is changed, when
 * storage fails, there are not enough free keys, or something else is the work by now.
 */
export async function setWorkAside(saved: SavedWork, newer: WorkRecord | null): Promise<boolean> {
  if (saved.is === 'failed') return false;
  let done = false;
  const ended = await run<unknown>(WORK, 'readwrite', (s) => {
    const there = s.get(CURRENT);
    next<unknown>(there, (value) => {
      const now = asSaved(value);
      if (!sameWork(now, saved)) return;
      const isHeld = now.is === 'work' && newer !== null && goesOver(newer, now.record);
      const papers: unknown[] = newer ? [newer] : [];
      if (now.is !== 'none' && !isHeld) papers.push(value);
      next(s.getAllKeys(), (keys) => {
        const free = RESCUES.filter((key) => !keys.includes(key));
        if (free.length < papers.length) return;
        inTurn([...papers.map((paper, i) => () => s.put(paper, free[i])), () => s.delete(CURRENT)]);
        done = true;
      });
    });
    return there;
  });
  return ended !== null && done;
}

/** True for a number a flake can have: 1 or more, whole. */
const isOrdinal = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

/** True for a stored value that is a picture; whether it can be drawn shows when it is. */
const isPicture = (value: unknown): value is StoredPicture =>
  value instanceof Blob || (value instanceof ArrayBuffer && value.byteLength > 0);

/**
 * A stored value as a shelf record, checked field by field; null when anything is off. Only the
 * fields a record has are kept, and the name is worked out from the document, whatever name was
 * stored, so the shelf and the card never show two names for one flake. A folded paper whose
 * undone cuts cannot be read keeps its cuts.
 */
export function toFlake(value: unknown): ShelfFlake | null {
  if (typeof value !== 'object' || value === null) return null;
  const {
    id,
    doc: stored,
    number,
    createdAt,
    thumb,
    folded,
    redo,
    ordinal,
    variantOf,
    draft,
  } = value as Record<string, unknown>;
  const doc = validateDocument(stored);
  const undone = validateCuts(redo) ?? [];
  if (!doc || typeof id !== 'string') return null;
  if (typeof number !== 'number' || !Number.isFinite(createdAt)) return null;
  return {
    id,
    doc,
    name: nameOf(doc).name,
    number,
    createdAt: createdAt as number,
    thumb: isPicture(thumb) ? thumb : null,
    ...(folded === true ? { folded } : {}),
    ...(folded === true || undone.length > 0 ? { redo: undone } : {}),
    ...(isOrdinal(ordinal) ? { ordinal } : {}),
    ...(variantOf === null || isOrdinal(variantOf) ? { variantOf } : {}),
    ...(folded === true && typeof draft === 'string' ? { draft } : {}),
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

/** Everything that is stored, as it is stored, read in one transaction; null when storage fails. */
export async function readHeld(): Promise<Held | null> {
  const work: { read?: () => Omit<Held, 'flakes'> } = {};
  const found = await transact<unknown[]>([FLAKES, WORK], 'readonly', (tx) => {
    const get = (key: string): IDBRequest<unknown> => tx.objectStore(WORK).get(key);
    const [table, highest, aside] = [get(CURRENT), get(HIGHEST), RESCUES.map(get)];
    work.read = () => ({
      table: table.result,
      highest: highest.result,
      aside: aside.map(({ result }) => result).filter((value) => value !== undefined),
    });
    return tx.objectStore(FLAKES).getAll();
  });
  return found && work.read ? { flakes: found.value, ...work.read() } : null;
}

/** The keys of everything that is stored, and the highest number given. */
export interface HeldKeys {
  flakes: string[];
  work: string[];
  highest: number;
}

/** What is stored, by its keys alone, read in one transaction; null when storage fails. */
export async function readKeys(): Promise<HeldKeys | null> {
  const asked: { read?: () => HeldKeys } = {};
  const found = await transact<unknown>([FLAKES, WORK], 'readonly', (tx) => {
    const flakes = tx.objectStore(FLAKES).getAllKeys();
    const work = tx.objectStore(WORK).getAllKeys();
    const highest: IDBRequest<unknown> = tx.objectStore(WORK).get(HIGHEST);
    asked.read = () => ({
      flakes: flakes.result.map(String),
      work: work.result.map(String),
      highest: isOrdinal(highest.result) ? highest.result : 0,
    });
    return highest;
  });
  return found && asked.read ? asked.read() : null;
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
 * Makes these writes one after another, each once the one before it has succeeded. Asked for all at
 * once, some of them land in Firefox although storage ran full and the transaction was undone.
 */
function inTurn(writes: readonly (() => IDBRequest)[], at = 0): void {
  const write = writes[at];
  if (write) next(write(), () => inTurn(writes, at + 1));
}

/** The highest number given to a flake so far, 0 when none was; null when storage fails. */
export async function loadHighest(): Promise<number | null> {
  const found = await run<unknown>(WORK, 'readonly', (s) => s.get(HIGHEST));
  return found && (isOrdinal(found.value) ? found.value : 0);
}

/**
 * Gives a number to every flake that has none (a record saved before numbers were kept), oldest
 * first, in one transaction over both stores (`numbering` in `shelf.ts` is the rule). It writes
 * nothing when there is nothing to number, so it can run at every start. The highest number given
 * after it, or null when storage fails.
 */
export async function numberFlakes(): Promise<number | null> {
  let highest = 0;
  const done = await transact<unknown[]>([FLAKES, WORK], 'readwrite', (tx) => {
    const flakes = tx.objectStore(FLAKES);
    const work = tx.objectStore(WORK);
    const all = flakes.getAll();
    next(all, (values) =>
      next<unknown>(work.get(HIGHEST), (stored) => {
        const was = isOrdinal(stored) ? stored : 0;
        const checked = values.map(toFlake);
        const read = checked.filter((flake) => flake !== null);
        const result = numbering(read, was);
        // The record as it is stored gains the number: nothing else in it is touched.
        const numbered = values.flatMap((value, at) => {
          const ordinal = result.given.get(checked[at]?.id ?? '');
          return ordinal === undefined ? [] : [{ ...(value as object), ordinal }];
        });
        inTurn([
          ...numbered.map((record) => () => flakes.put(record)),
          ...(result.highest === was ? [] : [() => work.put(result.highest, HIGHEST)]),
        ]);
        ({ highest } = result);
      }),
    );
    return all;
  });
  return done && highest;
}

/** A record as it is stored, with these fields changed; one set to undefined is taken away. */
function changed(stored: unknown, fields: Partial<Record<keyof ShelfFlake, unknown>>): object {
  const record: Record<string, unknown> = { ...(stored as object), ...fields };
  for (const [field, value] of Object.entries(fields))
    if (value === undefined) delete record[field];
  return record;
}

/** The record as one that is no tab's draft. */
function settled(flake: ShelfFlake): ShelfFlake {
  const record = { ...flake };
  delete record.draft;
  return record;
}

/** Writes a record; where that fails and it has a picture, writes it without. Null when both fail. */
async function withOrWithoutPicture<T>(
  flake: ShelfFlake,
  write: (flake: ShelfFlake) => Promise<T | null>,
): Promise<T | null> {
  const done = await write(flake);
  return done !== null || flake.thumb === null ? done : write({ ...flake, thumb: null });
}

/**
 * The record with its picture as bytes, so that it can be written again once the stored record has
 * gone, which a Blob read from it cannot; without one when the Blob cannot be read any more.
 */
export async function holdPicture(flake: ShelfFlake): Promise<ShelfFlake> {
  if (!(flake.thumb instanceof Blob)) return flake;
  try {
    return { ...flake, thumb: await flake.thumb.arrayBuffer() };
  } catch {
    return { ...flake, thumb: null };
  }
}

/**
 * Keeps a flake or a folded paper, in one transaction over both stores. One already there stays
 * as it is (it only gains a picture it lacks), except that an unfolded flake is written over the
 * folded record of its own paper. With `replaces`, that entry makes way for this one, which takes
 * over its date and its number; any other flake newly unfolded is given the next number (`saving`
 * in `shelf.ts` is the rule). A folded record that is written over leaves its undone cuts to the
 * flake: it is still there only when no save of the working document has taken it. A paper that is
 * there already is given the undone cuts it lacks (`withUndone`). Says whether the
 * record is new on the shelf (`added`) or was there (`known`); null when storage fails.
 */
export const keepFlake = (
  kept: ShelfFlake,
  replaces: string | null,
): Promise<'added' | 'known' | null> =>
  withOrWithoutPicture(settled(kept), (flake) => keepRecord(flake, replaces));

/** One try at `keepFlake`. */
async function keepRecord(
  flake: ShelfFlake,
  replaces: string | null,
): Promise<'added' | 'known' | null> {
  let outcome: 'added' | 'known' = 'added';
  const done = await transact([FLAKES, WORK], 'readwrite', (tx) => {
    const flakes = tx.objectStore(FLAKES);
    const work = tx.objectStore(WORK);
    const same = flakes.get(flake.id);
    next<unknown>(same, (value) => {
      const decide = (old: unknown) =>
        next<unknown>(work.get(HIGHEST), (stored) => {
          const was = isOrdinal(stored) ? stored : 0;
          const result = saving(toFlake(value), flake, toFlake(old), was);
          ({ outcome } = result);
          const { put } = result;
          const isNew = put !== null && outcome === 'added';
          const rests = isNew
            ? putInPlace(flakes, value, put)
            : keepKnown(flakes, value, flake, put?.thumb);
          const taken = isNew && replaces !== null ? [{ id: replaces }] : [];
          supersede(flakes, flake, taken, { flake: true }, rests);
          if (result.highest !== was) work.put(result.highest, HIGHEST);
        });
      if (replaces === null) decide(undefined);
      else
        next<unknown>(flakes.get(replaces), (old) =>
          // One that stays (`supersede`) keeps its number too.
          decide(hasUnreadUndone(old) ? undefined : old),
        );
    });
    return same;
  });
  return done && outcome;
}

/**
 * Keeps the paper being cut in a tab that does not save the working document, as the draft of the
 * tab `draft`, in place of the records it came from (`from`, by the rule of `supersede`).
 * A paper that is on the shelf already is only given the undone cuts it lacks. One that is the
 * working document gets its record all the same: the tab that saves may undo it there the next
 * moment. False when storage fails.
 */
export async function keepAside(
  paper: ShelfFlake,
  from: readonly Taken[],
  draft: string,
): Promise<boolean> {
  const done = await run<unknown>(FLAKES, 'readwrite', (flakes) => {
    const same = flakes.get(paper.id);
    next<unknown>(same, (there) => {
      const known = toFlake(there);
      let rests: ShelfFlake[] = [];
      // One that cannot be read holds nothing: the records this paper came from go below.
      if (!known) flakes.put({ ...paper, draft });
      else if (known.draft === draft) flakes.put(changed(there, { redo: paper.redo }));
      // The same paper cut in two tabs in line: neither may write over it from now on.
      else rests = keepKnown(flakes, there, paper);
      const others = from.filter(({ id }) => id !== paper.id);
      supersede(flakes, paper, others, { draft }, rests);
    });
    return same;
  });
  return done !== null;
}

/**
 * Puts a deleted record back; false when storage fails. What was saved in its place meanwhile, by
 * another tab or from a copy, stays, and gains only what it lacks (`keeping`). A flake comes back with
 * its number, unless that has been given to another since: then it gets the next one. All of it is
 * looked up in the transaction that writes.
 */
export async function restoreFlake(deleted: ShelfFlake): Promise<boolean> {
  const done = await withOrWithoutPicture(settled(deleted), (flake) =>
    transact([FLAKES, WORK], 'readwrite', (tx) => {
      const flakes = tx.objectStore(FLAKES);
      const work = tx.objectStore(WORK);
      const all = flakes.getAll();
      next(all, (values: ShelfFlake[]) =>
        next<unknown>(work.get(HIGHEST), (stored) => {
          const value = values.find(({ id }) => id === flake.id);
          const unread = flake.redo?.length ? undefined : unreadUndone.get(flake.id);
          const { put, outcome } = keeping(toFlake(value), flake);
          const write = (record: ShelfFlake) => {
            if (value === undefined && unread !== undefined)
              flakes.put(changed(record, { redo: unread }));
            else keepRests(flakes, putInPlace(flakes, value, record));
          };
          if (!put || outcome === 'known') {
            keepRests(flakes, keepKnown(flakes, value, flake, put?.thumb));
            return;
          }
          const mine = put.ordinal;
          if (mine === undefined) {
            write(put);
            return;
          }
          const others = values.flatMap(({ id, ordinal }) =>
            id !== flake.id && isOrdinal(ordinal) ? [ordinal] : [],
          );
          const was = isOrdinal(stored) ? stored : 0;
          const highest = others.reduce((a, b) => Math.max(a, b), was);
          const ordinal = others.includes(mine) ? highest + 1 : mine;
          write({ ...put, ordinal });
          if (ordinal > was) work.put(ordinal, HIGHEST);
        }),
      );
      return all;
    }),
  );
  return done !== null;
}

/**
 * The undone cuts for the record that is stored as `value`, now that `other`, the same paper, is to be
 * kept as well. They are the longer list where one is the end of the other. Where the two went
 * different ways, or those stored cannot be read here, they stay, and `rests` has the others as a
 * paper that must get a record of its own (`keepRests`).
 */
function withUndone(
  value: unknown,
  other: Pick<ShelfFlake, 'doc' | 'redo' | 'createdAt'>,
): { redo: unknown; rests: ShelfFlake[] } {
  const { redo: stored } = value as { redo?: unknown };
  const mine = stored === undefined ? [] : validateCuts(stored);
  const others = other.redo ?? [];
  if (mine && !endsWith(mine, others) && endsWith(others, mine)) return { redo: others, rests: [] };
  const rest = beside({ redo: mine ?? [] }, other);
  return { redo: stored, rests: rest ? [rest] : [] };
}

/**
 * Writes `flake` where `value` is stored under its id, with the undone cuts of the folded paper it
 * takes the place of. What is still to be kept beside it.
 */
function putInPlace(flakes: IDBObjectStore, value: unknown, flake: ShelfFlake): ShelfFlake[] {
  const { redo, rests } = toFlake(value)
    ? withUndone(value, flake)
    : { redo: flake.redo, rests: [] };
  flakes.put(redo === undefined ? flake : { ...flake, redo });
  return rests;
}

/**
 * Lets the record that is stored as `value` stay when `paper`, the same paper, is to be kept: it is no
 * tab's draft any more, and gains the undone cuts it lacks, and the picture `thumb`. Nothing is
 * written when that changes nothing. What is still to be kept beside it.
 */
function keepKnown(
  flakes: IDBObjectStore,
  value: unknown,
  paper: ShelfFlake,
  thumb?: StoredPicture | null,
): ShelfFlake[] {
  const { redo, rests } = withUndone(value, paper);
  const gains = !toFlake(value)?.thumb && thumb ? { thumb } : {};
  const { redo: stored, draft } = value as Record<string, unknown>;
  if (draft !== undefined || redo !== stored || 'thumb' in gains)
    flakes.put(changed(value, { draft: undefined, redo, ...gains }));
  return rests;
}

/**
 * Keeps these papers, one after another, since two may be the same one. It is called when every
 * record that this transaction takes away has been taken away: what it finds stays. A record that
 * is there already is no tab's draft from then on, or that tab could write over it.
 */
function keepRests(flakes: IDBObjectStore, rests: readonly ShelfFlake[]): void {
  const [rest, ...others] = rests;
  if (!rest) return;
  next<unknown>(flakes.get(rest.id), (value) => {
    const further = toFlake(value) ? keepKnown(flakes, value, rest) : [];
    if (!toFlake(value)) flakes.put(rest);
    keepRests(flakes, [...further, ...others]);
  });
}

/**
 * Undone cuts that only a later release can read, of records this page has deleted, by id: a record
 * that is brought back has them again.
 */
const unreadUndone = new Map<string, unknown>();

/** What was taken away, as it was stored, so that Undo brings all of it back; null when nothing was. */
export interface Removed {
  was: ShelfFlake | null;
}

/** Takes a flake off the shelf; null when storage fails. */
export const removeFlake = (id: string): Promise<Removed | null> => remove(id, () => true);

/**
 * Takes a folded paper's record off the shelf, when the record under this id is one: a flake that
 * was unfolded meanwhile stays. Null when storage fails.
 */
export const removeFolded = (id: string): Promise<Removed | null> =>
  remove(id, (there) => there?.folded === true);

async function remove(
  id: string,
  mayGo: (there: ShelfFlake | null) => boolean,
): Promise<Removed | null> {
  const removed: Removed = { was: null };
  const done = await run<unknown>(FLAKES, 'readwrite', (s) => {
    const there = s.get(id);
    next(there, (value) => {
      const record = toFlake(value);
      if (!mayGo(record)) return;
      removed.was = record;
      const { redo } = (value ?? {}) as { redo?: unknown };
      if (hasUnreadUndone(value)) unreadUndone.set(id, redo);
      else unreadUndone.delete(id);
      s.delete(id);
    });
    return there;
  });
  return done && removed;
}

/**
 * Takes a folded paper's record off the shelf, but only when the working document, as it is stored,
 * is that paper. True when it was: a folded record is left only where `supersede` keeps it.
 */
export async function removeIfWork(id: string): Promise<boolean> {
  let holds = false;
  const done = await transact<unknown>([WORK, FLAKES], 'readwrite', (tx) => {
    const current = tx.objectStore(WORK).get(CURRENT);
    next<unknown>(current, (value) => {
      const work = toRecord(value);
      holds = work !== null && documentId(work.doc) === id;
      if (work && holds) supersede(tx.objectStore(FLAKES), work, [{ id }]);
    });
    return current;
  });
  return done !== null && holds;
}

/**
 * Merges a copy of everything saved into what is here, in one transaction over both stores: all of it
 * is saved, or nothing has changed. `merging` in `shelf.ts` is the rule. What is new goes in with
 * `add`, which cannot write over anything. `deleted` is a snowflake that can still be brought back: its
 * number is not given to another. What was done, or null when storage fails.
 */
export async function mergeCopy(
  copy: Pick<OpenedCopy, 'flakes' | 'table' | 'highest' | 'savedAt'>,
  deleted: ShelfFlake | null = null,
): Promise<Merging | null> {
  let result: Merging | null = null;
  const done = await transact([FLAKES, WORK], 'readwrite', (tx) => {
    const flakes = tx.objectStore(FLAKES);
    const work = tx.objectStore(WORK);
    const merge = (values: readonly unknown[], current: unknown, stored: unknown): void => {
      const known = new Map(values.map((value) => [(value as ShelfFlake).id, value]));
      const numbers = new Map<number, string>();
      for (const { id, ordinal } of [...(values as ShelfFlake[]), ...(deleted ? [deleted] : [])])
        if (isOrdinal(ordinal) && !numbers.has(ordinal)) numbers.set(ordinal, id);
      const was = isOrdinal(stored) ? stored : 0;
      const merged = merging(copy, {
        find: (id) => (known.has(id) ? toFlake(known.get(id)) : undefined),
        numbers,
        highest: was,
        table: toRecord(current),
      });
      const unfolded = merged.unfold.map(({ id, createdAt, ordinal, variantOf }) =>
        changed(known.get(id), {
          folded: undefined,
          draft: undefined,
          // It is of the folded paper.
          thumb: null,
          createdAt,
          ordinal,
          variantOf,
        }),
      );
      const settledOnes = merged.settle.map((id) => changed(known.get(id), { draft: undefined }));
      inTurn([
        ...merged.add.map((flake) => () => flakes.add(flake)),
        ...[...unfolded, ...settledOnes].map((record) => () => flakes.put(record)),
        ...(merged.highest === was ? [] : [() => work.put(merged.highest, HIGHEST)]),
      ]);
      result = merged;
    };
    const all = flakes.getAll();
    next<unknown[]>(all, (values) =>
      next<unknown>(work.get(CURRENT), (current) =>
        next<unknown>(work.get(HIGHEST), (stored) => merge(values, current, stored)),
      ),
    );
    return all;
  });
  return done && result;
}

/** A picture that was drawn for a record that had none. */
export interface DrawnPicture {
  id: string;
  /** Whether it is of a folded paper: one that was unfolded meanwhile looks different. */
  folded: boolean;
  thumb: ArrayBuffer;
}

/**
 * Gives records the pictures they lack, in one transaction. A record that has gone meanwhile, was
 * unfolded or has a picture is left alone. The ids of those that were written; none when storage fails.
 */
export async function savePictures(pictures: readonly DrawnPicture[]): Promise<string[]> {
  const written: string[] = [];
  const done = await run(FLAKES, 'readwrite', (s) => {
    for (const { id, folded, thumb } of pictures)
      next<unknown>(s.get(id), (value) => {
        const known = toFlake(value);
        if (!known || known.thumb || Boolean(known.folded) !== folded) return;
        s.put(changed(value, { thumb }));
        written.push(id);
      });
    return s.count();
  });
  return done ? written : [];
}

/** Whether an earlier visit left the browser's question with the visitor; failing storage says no. */
function leftWithVisitor(): boolean {
  try {
    return localStorage.getItem(PROTECT_ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

function noteAsked(asked: boolean): void {
  try {
    if (asked) localStorage.setItem(PROTECT_ASKED_KEY, '1');
    else localStorage.removeItem(PROTECT_ASKED_KEY);
  } catch {
    // Storage that fails only means a browser that asks its visitor may ask on another visit.
  }
}

/**
 * Asks the browser to keep what is saved here when the device runs short of room
 * (`navigator.storage.persist()`), where it can be asked and does not keep it already. Whatever
 * the answer, and whether or not the browser can be asked at all, nothing changes and nothing is
 * said. A browser that took the question to the visitor on an earlier visit is not asked again.
 */
export async function protect(): Promise<void> {
  let askedAt: number | null = null;
  try {
    const storage = globalThis.navigator?.storage;
    if (typeof storage?.persist !== 'function') return;
    if (leftWithVisitor()) return;
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return;
    noteAsked(true);
    askedAt = Date.now();
    await storage.persist();
  } catch {
    // A browser that refuses, or cannot answer, keeps the snowflakes as it did before.
  }
  if (askedAt !== null && Date.now() - askedAt < PROTECT.quietMs) noteAsked(false);
}
