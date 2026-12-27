// What a page had not saved when it went away. A write to IndexedDB begun as a page closes does not
// land in any browser, and one to localStorage does, so a page that is hidden or closed with
// something unsaved leaves a note of it there (`connectAutosave` in `store.ts` writes and reads
// them; ADR 0010). The database is still where everything is kept: the note is gone as soon as the
// database holds what is in it, and a page that had nothing to save leaves none.
//
// Each page writes under a key of its own, so tabs never write over each other's. A note this
// release cannot read is left where it is, for the one that can.

import { documentId } from '../core/naming.ts';
import { userCuts } from '../core/shapes.ts';
import { NEW_SHEET_KEY, SHOWN_KEY, UNSAVED_KEY } from './constants.ts';
import { toFlake, toRecord, type SavedWork, type ShelfFlake, type WorkRecord } from './db.ts';
import { contains, holds, sameFlake } from './shelf.ts';

/**
 * Leaves the paper this tab shows for the page that is loaded in its place, and for no other: a tab
 * that is closed takes it along. Null takes away what an earlier page left.
 */
export function leaveShown(paper: WorkRecord | null): void {
  try {
    if (paper) sessionStorage.setItem(SHOWN_KEY, JSON.stringify(paper));
    else sessionStorage.removeItem(SHOWN_KEY);
  } catch {
    // Then the page that comes shows what is saved, and no more.
  }
}

/** The paper the page before this one showed in this tab, if it left one. */
export function readShown(): WorkRecord | null {
  try {
    return toRecord(JSON.parse(sessionStorage.getItem(SHOWN_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

/** True when the visitor chose a new sheet on the fault page, before this page was loaded. */
export function wantsNewSheet(): boolean {
  try {
    return sessionStorage.getItem(NEW_SHEET_KEY) !== null;
  } catch {
    return false;
  }
}

/** The new sheet is asked for once: the page after this one opens as usual. */
export function forgetNewSheet(): void {
  try {
    sessionStorage.removeItem(NEW_SHEET_KEY);
  } catch {
    // It could not have been read either.
  }
}

/** The paper that was on the table. */
export interface UnsavedTable extends WorkRecord {
  /** True when that page was the one that saves the work, or knew of no other. */
  saves: boolean;
  /**
   * The ids of the documents that may be saved as the work and that this paper took the place of:
   * the one last read or written there, and those being written.
   */
  bases: string[];
  /** True when the saved work could not be read, and was still to be copied aside. */
  over: boolean;
  /** The ids of the folded records it came from. */
  from: string[];
  /** The id of the paper the visitor had just deleted, if any: it is not kept again for being the work. */
  gone: string[];
}

export interface Unsaved {
  /** The page's name on its drafts. */
  tab: string;
  /** When it was written, in milliseconds since 1970. */
  at: number;
  table: UnsavedTable | null;
  /** Records on their way to the saved ones, without their pictures. */
  aside: ShelfFlake[];
}

/** A note as it was found, under its key. */
export interface Found extends Unsaved {
  key: string;
  /** The note itself: a page that is still there may have written another since. */
  text: string | null;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];

/** A stored text as a note; null when anything in it cannot be read. */
function toNote(key: string, text: string | null): Found | null {
  try {
    const { tab, at, table, aside } = JSON.parse(text ?? '') as Record<string, unknown>;
    if (typeof tab !== 'string' || typeof at !== 'number' || !Array.isArray(aside)) return null;
    const record = table === null ? null : toRecord(table);
    const flakes = aside.map(toFlake).filter((flake) => flake !== null);
    if ((table !== null && !record) || flakes.length < aside.length) return null;
    const { saves, over, bases, from, gone } = (table ?? {}) as Record<string, unknown>;
    return {
      key,
      text,
      tab,
      at,
      table: record && {
        ...record,
        saves: saves === true,
        over: over === true,
        bases: strings(bases),
        from: strings(from),
        gone: strings(gone),
      },
      aside: flakes,
    };
  } catch {
    return null;
  }
}

/** Leaves this page's note, in place of its last one. How long it is; 0 when the browser refuses. */
export function leaveNote(note: Unsaved): number {
  try {
    const text = JSON.stringify(note);
    localStorage.setItem(UNSAVED_KEY + note.tab, text);
    return text.length;
  } catch {
    return 0;
  }
}

/** The key of the note of the page `tab`. */
export const noteKey = (tab: string): string => UNSAVED_KEY + tab;

export function forgetNote(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // It is read again on the next visit, and found to be saved.
  }
}

/** Takes a note of another page away, unless that page has written a newer one since. */
export function forgetFound({ key, text }: Found): void {
  try {
    if (localStorage.getItem(key) === text) localStorage.removeItem(key);
  } catch {
    // As above.
  }
}

/** Every note but those under the keys `mine`, the newest first. */
export function readNotes(mine: readonly string[]): Found[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(UNSAVED_KEY) && !mine.includes(key))
      .map((key) => toNote(key, localStorage.getItem(key)))
      .filter((note) => note !== null)
      .toSorted((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/**
 * Where the paper of a note belongs, with `saved` as the work:
 * - `table`: it is what that page would have saved over `saved`.
 * - `held`: `saved` holds it already, or there is nothing on it to keep.
 * - `aside`: something else has been saved since, or another tab saves: among the saved ones.
 */
export function placeOf({ table }: Unsaved, saved: SavedWork): 'table' | 'held' | 'aside' {
  if (!table) return 'held';
  const bare = userCuts(table.doc) === 0;
  if (!table.saves) return bare ? 'held' : 'aside';
  if (saved.is === 'failed') return bare ? 'held' : 'table';
  if (saved.is !== 'work') return 'table';
  const { doc, redo } = saved.record;
  if (sameFlake(doc, table.doc) && JSON.stringify(redo) === JSON.stringify(table.redo))
    return 'held';
  const goesOver =
    userCuts(doc) + redo.length === 0 ||
    table.bases.includes(documentId(doc)) ||
    contains(table.doc, doc);
  if (goesOver) return 'table';
  return bare || holds(saved.record, table) ? 'held' : 'aside';
}
