// The copy: everything a visitor has saved, as one JSON file they can keep and open on another
// device. This module turns what the database holds into the file's text and back. It neither reads
// nor writes the database, and shows nothing.
//
// A COPY IS KEPT BY ITS OWNER AND CAN COME BACK YEARS LATER, so its form is frozen once a release
// writes it, like a link's: every later release opens it. `docs/file-format.md` describes it field
// by field, and ADR 0013 has the reasons. A new field is optional and an older page passes over it.
// `COPY_VERSION` goes up only when an older page would read the file wrongly.
//
// Writing. Whatever the app can save, a copy can hold: saved work has none of a link's limits, and a
// copy has none either. What cannot be read here is carried as it is stored (`unread`), because a
// later release may read it. No picture goes in, and no name, number or id: all of them are worked
// out from the document.
//
// Reading trusts nothing. Every document goes through `validateDocument`, only known fields are
// taken, a record that cannot be read is passed over and counted, and nothing of it is handed on. No
// cut goes without a word: of undone cuts that cannot all be read, those that can still be redone
// come in and the record is named in `partial`; and undone cuts that have no place on the shelf under
// their paper's id come in as that paper with the next of them made again (`madeAgain`). A
// number that would do harm where it is stored (a date that is none, an `ordinal` past which no more
// can be given) is dropped and its snowflake kept.

import {
  isNewerWork,
  NO_LIMITS,
  validateCuts,
  validateDocument,
  type CutSource,
  type DocumentLimits,
  type FlakeDocument,
} from '../core/document.ts';
import { documentId, nameOf } from '../core/naming.ts';
import { userCuts } from '../core/shapes.ts';
import type { ShelfFlake, WorkRecord } from './db.ts';
import { keeping, putAway } from './shelf.ts';

/** What the file says it is. */
export const COPY_KIND = 'snowflake-copy';

/** The version of the file's form, a number of its own: not the engine's and not the database's. */
export const COPY_VERSION = 1;

/**
 * The most a copy may be. THESE MAY BE RAISED, NEVER LOWERED: a lower one would refuse copies
 * people keep. They are there so that a wrong file cannot use up a phone's memory.
 */
export const COPY_LIMITS = {
  /**
   * Bytes in the file, all of them plain ASCII. An ordinary snowflake takes 0.3 to 2 kB, a point
   * of a scissors line 34 bytes. A thousand heavy ones, 4,000 points each, come to 138 MB, which
   * a laptop writes in about 1 s and reads in 2.
   */
  bytes: 200_000_000,
  /** Records of every kind together, the unread ones included. */
  records: 50_000,
  /**
   * The largest length in a document, in whole steps: 131,072 times the sheet's radius, far past
   * anything a hand can reach. Working out an id from a length without end would never be done.
   */
  steps: 2 ** 31 - 1,
  /** The largest `ordinal`: the numbers given after it must stay whole numbers. */
  ordinal: 1_000_000_000,
  /** The latest moment a date can hold, in milliseconds since 1970. */
  time: 8.64e15,
} as const;

/** Bytes of a file read at a time. */
const PART_BYTES = 32_000_000;

/** What the database holds, each value as it is stored: nothing here has been checked. */
export interface Held {
  /** Every record of the shelf. */
  flakes: readonly unknown[];
  /** The paper on the table; undefined when there is none. */
  table: unknown;
  /** The work that was put aside (`rescue` and the others), without the empty places. */
  aside: readonly unknown[];
  /** The highest number given to a snowflake. */
  highest: unknown;
}

/** Where a value that could not be read was stored. */
type Place = 'flakes' | 'table' | 'aside';

/** A copy that was read. Nothing in it has been stored yet. */
export interface OpenedCopy {
  is: 'copy';
  /**
   * The snowflakes and folded papers, each document once, in the file's order and without pictures.
   * Work that was put aside is among them as folded papers, dated by the copy.
   */
  flakes: ShelfFlake[];
  /**
   * The ids of those of `flakes` that lack undone cuts the file has, since this page cannot read
   * them. Storing one makes the loss last, unless its undone cuts can be filled in later.
   */
  partial: string[];
  /** The paper that was on the table; null when there was none. */
  table: WorkRecord | null;
  /** The highest number given on the device the copy is of; 0 when none was. */
  highest: number;
  /** Records that could not be read, or not whole: those of `partial` and `newer` are included. */
  unread: number;
  /** How many of them a newer release made. */
  newer: number;
}

/**
 * What opening a file answers: the copy, or why there is none. `newer`: a newer release wrote it, and
 * this page, loaded again, may read it. `large`: past `COPY_LIMITS`. `broken`: no copy, or damaged.
 * `failed` is no answer: the browser did not give what is in the file, which may be a good copy.
 */
export type CopyRead =
  OpenedCopy | { is: 'newer' } | { is: 'large' } | { is: 'broken' } | { is: 'failed' };

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const LIMITS: DocumentLimits = { ...NO_LIMITS, steps: COPY_LIMITS.steps };

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Math.abs(value) <= COPY_LIMITS.time;

const isOrdinal = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= COPY_LIMITS.ordinal;

/** `read`'s answer, null where it throws: one bad record never costs the others. */
function safely<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/**
 * A document from outside, checked, or null. It is checked again as it came out: an angle too large to
 * be brought into one turn passes the first time and is no number afterward.
 */
function readDocument(value: unknown): FlakeDocument | null {
  const doc = validateDocument(value, LIMITS);
  return doc && validateDocument(doc, LIMITS);
}

/** A list of cuts from outside, checked likewise, or null. */
function readCuts(value: unknown): CutSource[] | null {
  const cuts = validateCuts(value, LIMITS);
  return cuts && validateCuts(cuts, LIMITS);
}

/** A paper with its undone cuts, checked, or null. */
function readWork(value: unknown): WorkRecord | null {
  if (!isObject(value)) return null;
  const doc = readDocument(value.doc);
  const redo = readCuts(value.redo);
  return doc && redo && { doc, redo };
}

/**
 * Undone cuts from outside. Where one cannot be read, those that are redone before it still can be:
 * the ones after it in the list. `whole` is false when any is missing.
 */
function readUndone(value: unknown): { redo: CutSource[]; whole: boolean } {
  if (value === undefined) return { redo: [], whole: true };
  const all = safely(() => readCuts(value));
  if (all) return { redo: all, whole: true };
  const redo: CutSource[] = [];
  for (const cut of Array.isArray(value) ? value.toReversed() : []) {
    const read = safely(() => readCuts([cut]));
    if (!read) break;
    redo.push(...read);
  }
  return { redo: redo.toReversed(), whole: false };
}

/** What a snowflake or folded paper has besides what its document gives. */
type Fields = Pick<ShelfFlake, 'doc' | 'folded' | 'redo' | 'ordinal' | 'variantOf'>;

/** A record of the shelf from outside, by the rules of `toFlake`, or null; and whether it is whole. */
function readFields(value: unknown): { fields: Fields; whole: boolean } | null {
  if (!isObject(value)) return null;
  const doc = readDocument(value.doc);
  if (!doc) return null;
  const { folded, ordinal, variantOf } = value;
  const { redo, whole } = readUndone(value.redo);
  const fields: Fields = {
    doc,
    ...(folded === true ? { folded } : {}),
    ...(folded === true || redo.length > 0 ? { redo } : {}),
    ...(isOrdinal(ordinal) ? { ordinal } : {}),
    // An order kept from the dial stays one when the number it names cannot be used.
    ...(variantOf === undefined ? {} : { variantOf: isOrdinal(variantOf) ? variantOf : null }),
  };
  return { fields, whole };
}

/** A record as the shelf holds it: its id, name and number are its document's own. */
const named = (fields: Fields, createdAt: number): ShelfFlake => ({
  id: documentId(fields.doc),
  ...nameAndNumber(fields.doc),
  createdAt,
  thumb: null,
  ...fields,
});

function nameAndNumber(doc: FlakeDocument): Pick<ShelfFlake, 'name' | 'number'> {
  const { name, number } = nameOf(doc);
  return { name, number };
}

/** The paper with the cut undone last made again; null when there is none. */
function madeAgain({ doc, redo }: WorkRecord): WorkRecord | null {
  const next = redo.at(-1);
  return next ? { doc: { ...doc, cuts: [...doc.cuts, next] }, redo: redo.slice(0, -1) } : null;
}

/**
 * Work as a folded paper of the shelf, dated `at`. The shelf has no place for a sheet without a cut
 * of one's own: an empty sheet on the table would take its record away. So where every cut was
 * undone, the first is made again. Null when there never was one: nothing was made there.
 */
export function asFolded(work: WorkRecord, at: number): ShelfFlake | null {
  let paper: WorkRecord | null = work;
  while (paper && userCuts(paper.doc) === 0) paper = madeAgain(paper);
  return paper && putAway(paper, [], at);
}

/** True when `later` ends as `redo` does: whatever can be redone from `redo` can be from it. */
const endsWith = (later: readonly CutSource[], redo: readonly CutSource[]): boolean =>
  later.length >= redo.length &&
  (redo.length === 0 || JSON.stringify(later.slice(-redo.length)) === JSON.stringify(redo));

/**
 * Two records of one document as records with ids of their own, so that no undone cut of either is
 * lost. `keeping` says which of them stays; it takes the other's undone cuts where its own are the
 * end of them. Where the two went different ways, `rest` is the other as a folded paper, with the
 * next of its undone cuts made again.
 */
export function joined(
  known: ShelfFlake,
  flake: ShelfFlake,
): { stays: ShelfFlake; rest: ShelfFlake | null } {
  const stays = keeping(known, flake).put ?? known;
  const other = stays === flake ? known : flake;
  const mine = stays.redo ?? [];
  const others = other.redo ?? [];
  if (endsWith(mine, others)) return { stays, rest: null };
  if (endsWith(others, mine)) return { stays: { ...stays, redo: others }, rest: null };
  const further = madeAgain({ doc: other.doc, redo: others });
  return { stays, rest: further && asFolded(further, other.createdAt) };
}

/** A stored value as JSON can hold it, without its picture; null when it cannot be written at all. */
function asStored(value: unknown): unknown {
  return safely(() => {
    const plain = isObject(value) ? { ...value, thumb: undefined } : value;
    return JSON.parse(JSON.stringify(plain) ?? 'null') as unknown;
  });
}

/** What a shelf record is in the file; null for one that cannot be read. */
function writeFlake(value: unknown): object | null {
  // Read as opening the copy will read it, so what is written there is known to come back.
  const read = readFields(value);
  if (!read) return null;
  const { createdAt, redo } = value as Loose;
  return {
    ...read.fields,
    ...(isTime(createdAt) ? { createdAt } : {}),
    // Undone cuts that cannot be read go in as they are stored: a later release may read them.
    ...(read.whole ? {} : { redo: asStored(redo) }),
  };
}

/**
 * The text of a copy of all that is `held`, made at the time `savedAt`; null when it would be past
 * `COPY_LIMITS`, since no page would open it.
 */
export function writeCopy(held: Held, savedAt: number): string | null {
  const unread: { from: Place; value: unknown }[] = [];
  const written = <T>(from: Place, value: unknown, write: (value: unknown) => T | null): T[] => {
    const record = safely(() => write(value));
    if (record !== null) return [record];
    unread.push({ from, value: asStored(value) });
    return [];
  };
  const flakes = held.flakes.flatMap((value) => written('flakes', value, writeFlake));
  const [table] = held.table === undefined ? [] : written('table', held.table, readWork);
  const aside = held.aside.flatMap((value) => written('aside', value, readWork));
  const records = flakes.length + (table ? 1 : 0) + aside.length + unread.length;
  if (records > COPY_LIMITS.records) return null;
  return safely(() => {
    const text = JSON.stringify({
      kind: COPY_KIND,
      version: COPY_VERSION,
      savedAt,
      highest: isOrdinal(held.highest) ? held.highest : 0,
      flakes,
      ...(table ? { table } : {}),
      aside,
      unread,
      // Plain ASCII, so that the file has a byte for each character and any encoding reads it alike.
    }).replace(
      /[\u007f-\uffff]/g,
      (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    return text.length > COPY_LIMITS.bytes ? null : text;
  });
}

/** A list of the file: empty where it is left out, null where something else is in its place. */
const listOf = (value: unknown): readonly unknown[] | null =>
  value === undefined ? [] : Array.isArray(value) ? value : null;

/** Reads the text of a copy. It never throws, whatever the text is. */
export function readCopy(text: string): CopyRead {
  if (text.length > COPY_LIMITS.bytes) return { is: 'large' };
  const file = safely(() => JSON.parse(text) as unknown);
  if (!isObject(file) || file.kind !== COPY_KIND) return { is: 'broken' };
  const { version } = file;
  if (!Number.isSafeInteger(version) || (version as number) < 1) return { is: 'broken' };
  if ((version as number) > COPY_VERSION) return { is: 'newer' };
  const flakes = listOf(file.flakes);
  const aside = listOf(file.aside);
  const unread = listOf(file.unread);
  if (!flakes || !aside || !unread) return { is: 'broken' };
  const records = flakes.length + aside.length + unread.length + (file.table === undefined ? 0 : 1);
  if (records > COPY_LIMITS.records) return { is: 'large' };

  const savedAt = isTime(file.savedAt) ? file.savedAt : 0;
  /** By id, each with whether all of it could be read. */
  const known = new Map<string, { flake: ShelfFlake; whole: boolean }>();
  const copy: OpenedCopy = {
    is: 'copy',
    flakes: [],
    partial: [],
    table: null,
    highest: isOrdinal(file.highest) ? file.highest : 0,
    unread: 0,
    newer: 0,
  };
  const pass = (value: unknown): void => {
    copy.unread += 1;
    const { doc, redo } = isObject(value) ? value : {};
    if (isNewerWork(doc, redo)) copy.newer += 1;
  };
  /**
   * A document that is in the file twice comes in once, unfolded if it is so in either place. Where
   * anything throws on the way, `known` is as it was.
   */
  const add = (flake: ShelfFlake, whole = true): void => {
    const changed: { flake: ShelfFlake; whole: boolean }[] = [];
    let next: { flake: ShelfFlake; whole: boolean } | null = { flake, whole };
    while (next) {
      const there = known.get(next.flake.id);
      if (!there) {
        changed.push(next);
        break;
      }
      const { stays, rest } = joined(there.flake, next.flake);
      // Which of the two the missing cuts were of no longer shows, so both are said to lack some.
      const both: boolean = there.whole && next.whole;
      changed.push({ flake: stays, whole: both });
      // It has a cut more, so it meets none of those in `changed`.
      next = rest && { flake: rest, whole: both };
    }
    for (const record of changed) known.set(record.flake.id, record);
  };
  /** Takes in one value; false when it could not be read, or not whole. Any of them may throw. */
  const taking: Record<Place, (value: unknown) => boolean> = {
    flakes: (value) => {
      const read = readFields(value);
      if (!read) return false;
      const { createdAt } = value as Loose;
      add(named(read.fields, isTime(createdAt) ? createdAt : savedAt), read.whole);
      return read.whole;
    },
    table: (value) => {
      const work = readWork(value);
      if (!work) return false;
      // Whoever stores it needs its id, so one that can have none is not handed on.
      documentId(work.doc);
      copy.table = work;
      return true;
    },
    aside: (value) => {
      const work = readWork(value);
      if (!work) return false;
      const folded = asFolded(work, savedAt);
      if (folded) add(folded);
      return true;
    },
  };
  /** All that is done for one record is done in here, so a bad one is counted and costs no other. */
  const take = (from: Place, value: unknown): void => {
    if (!safely(() => taking[from](value))) pass(value);
  };
  for (const value of flakes) take('flakes', value);
  if (file.table !== undefined) take('table', file.table);
  for (const value of aside) take('aside', value);
  // What the page that wrote the copy could not read, this one may.
  for (const entry of unread) {
    const { from, value } = isObject(entry) ? entry : {};
    if (from === 'flakes' || from === 'aside' || from === 'table') take(from, value);
    else pass(value);
  }
  for (const { flake, whole } of known.values()) {
    copy.flakes.push(flake);
    if (!whole) copy.partial.push(flake.id);
  }
  return copy;
}

/**
 * The text of a file, read in parts: WebKit refuses to read a large one that it holds in memory in
 * one go. Throws when the browser cannot read it. A file that has gone since it was chosen has the
 * size 0, and only reading it as a whole tells it from an empty one.
 */
async function textOf(file: Blob): Promise<string> {
  const decoder = new TextDecoder();
  if (file.size === 0) return decoder.decode(await file.arrayBuffer());
  let text = '';
  for (let at = 0; at < file.size; at += PART_BYTES) {
    const part = await file.slice(at, at + PART_BYTES).arrayBuffer();
    text += decoder.decode(part, { stream: true });
  }
  return text + decoder.decode();
}

/** Reads a file somebody chose. One that is too large is refused before it is loaded. */
export async function readCopyFile(file: Blob): Promise<CopyRead> {
  if (file.size > COPY_LIMITS.bytes) return { is: 'large' };
  let text: string;
  try {
    text = await textOf(file);
  } catch {
    return { is: 'failed' };
  }
  return readCopy(text);
}
