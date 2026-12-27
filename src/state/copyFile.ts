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
// taken, a record that cannot be read is passed over and counted, and nothing of it is handed on. A
// number that would do harm where it is stored (a date that is none, an `ordinal` past which no more
// can be given) is dropped and its snowflake kept.

import {
  isNewerWork,
  NO_LIMITS,
  validateCuts,
  validateDocument,
  type DocumentLimits,
  type FlakeDocument,
} from '../core/document.ts';
import { documentId, nameOf } from '../core/naming.ts';
import { toFlake, toRecord, type ShelfFlake, type WorkRecord } from './db.ts';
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
   * a laptop writes in 2.7 s and reads in 2.1.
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
  /** The paper that was on the table; null when there was none. */
  table: WorkRecord | null;
  /** The highest number given on the device the copy is of; 0 when none was. */
  highest: number;
  /** Records that could not be read, those of `newer` included. */
  unread: number;
  /** How many of them a newer release made. */
  newer: number;
}

/**
 * What opening a file answers: the copy, or why there is none. `newer`: a newer release wrote it, and
 * this page, loaded again, may read it. `large`: past `COPY_LIMITS`. `broken`: no copy, or damaged.
 */
export type CopyRead = OpenedCopy | { is: 'newer' } | { is: 'large' } | { is: 'broken' };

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

/** A paper with its undone cuts, checked, or null. */
function readWork(value: unknown): WorkRecord | null {
  if (!isObject(value)) return null;
  const doc = readDocument(value.doc);
  const redo = validateCuts(value.redo, LIMITS);
  return doc && redo && toRecord({ doc, redo });
}

/**
 * A snowflake or folded paper from outside as a shelf record, or null. Its id, name and number are
 * its document's own. One without a date it can have gets `savedAt`, the copy's.
 */
function readFlake(value: unknown, savedAt: number): ShelfFlake | null {
  if (!isObject(value)) return null;
  const doc = readDocument(value.doc);
  if (!doc) return null;
  const { createdAt, folded, redo, ordinal, variantOf } = value;
  return toFlake({
    id: documentId(doc),
    doc,
    number: nameOf(doc).number,
    createdAt: isTime(createdAt) ? createdAt : savedAt,
    thumb: null,
    folded,
    redo: validateCuts(redo, LIMITS),
    ordinal: isOrdinal(ordinal) ? ordinal : undefined,
    // An order kept from the dial stays one when the number it names cannot be used.
    variantOf: variantOf === undefined || isOrdinal(variantOf) ? variantOf : null,
  });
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
  const flake = safely(() => readFlake(value, 0));
  if (!flake) return null;
  const { createdAt, redo: stored } = value as Loose;
  const { doc, folded, ordinal, variantOf } = flake;
  // Undone cuts that cannot be read go in as they are stored: a later release may read them.
  const redo = stored === undefined || validateCuts(stored, LIMITS) ? flake.redo : asStored(stored);
  return {
    doc,
    ...(isTime(createdAt) ? { createdAt } : {}),
    ...(folded ? { folded } : {}),
    ...(redo === undefined ? {} : { redo }),
    ...(ordinal === undefined ? {} : { ordinal }),
    ...(variantOf === undefined ? {} : { variantOf }),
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
  const known = new Map<string, ShelfFlake>();
  const copy: OpenedCopy = {
    is: 'copy',
    flakes: [],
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
  /** A document that is in the file twice comes in once, unfolded if it is so in either place. */
  const add = (flake: ShelfFlake): void => {
    const { put } = keeping(known.get(flake.id) ?? null, flake);
    if (put) known.set(flake.id, put);
  };
  const take: Record<Place, (value: unknown) => void> = {
    flakes: (value) => {
      const flake = safely(() => readFlake(value, savedAt));
      if (flake) add(flake);
      else pass(value);
    },
    table: (value) => {
      const work = safely(() => readWork(value));
      if (work) copy.table = work;
      else pass(value);
    },
    aside: (value) => {
      const work = safely(() => readWork(value));
      if (!work) {
        pass(value);
        return;
      }
      // By the rule for a paper that leaves the table: a sheet with no cut of one's own is not kept.
      const folded = putAway(work, [], savedAt);
      if (folded) add(folded);
    },
  };
  for (const value of flakes) take.flakes(value);
  if (file.table !== undefined) take.table(file.table);
  for (const value of aside) take.aside(value);
  // What the page that wrote the copy could not read, this one may.
  for (const entry of unread) {
    const { from, value } = isObject(entry) ? entry : {};
    if (from === 'flakes' || from === 'aside' || from === 'table') take[from](value);
    else pass(value);
  }
  copy.flakes = [...known.values()];
  return copy;
}

/** Reads a file somebody chose. One that is too large is refused before it is loaded. */
export async function readCopyFile(file: Blob): Promise<CopyRead> {
  if (file.size > COPY_LIMITS.bytes) return { is: 'large' };
  try {
    return readCopy(await file.text());
  } catch {
    return { is: 'broken' };
  }
}
