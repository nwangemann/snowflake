// The shelf's rules, as pure functions: which entry a newly unfolded flake takes the place of,
// what a flake kept from the shelf displaces, which of the visitor's flakes one is, and when a
// paper that was never unfolded is put away among them and taken back. The records themselves
// are in `db.ts`.

import type { FlakeDocument } from '../core/document.ts';
import { hasUserCuts, type History } from '../core/history.ts';
import { documentId, nameOf } from '../core/naming.ts';
import type { ShelfFlake } from './db.ts';

/** True when `later` is `earlier` with more cuts made on it. */
function extendsDocument(later: FlakeDocument, earlier: FlakeDocument): boolean {
  return (
    later.n === earlier.n &&
    later.cuts.length > earlier.cuts.length &&
    earlier.cuts.every((cut, i) => JSON.stringify(cut) === JSON.stringify(later.cuts[i]))
  );
}

/**
 * The entry a flake unfolded now replaces: of those made in this session (id → document), the
 * one it carries on from with more cuts, the longest if several; null when it is a new flake. A
 * flake whose cuts were undone and made differently is a new one, so the earlier is never lost.
 */
export function carriesOn(
  doc: FlakeDocument,
  session: ReadonlyMap<string, FlakeDocument>,
): string | null {
  let best: string | null = null;
  let most = 0;
  for (const [id, earlier] of session) {
    if (earlier.cuts.length > most && extendsDocument(doc, earlier)) {
      best = id;
      most = earlier.cuts.length;
    }
  }
  return best;
}

/**
 * Which of the visitor's unfolded snowflakes this one is: 1 for the first. `shelf` is newest
 * first. A flake not there yet will take the place of `replaces` (`carriesOn`), or be the next.
 * Every "Your 5th snowflake" is counted here. A paper put away folded has not been unfolded, so
 * it is not counted, and is the next one when it is.
 */
export function ordinalOf(
  doc: FlakeDocument,
  shelf: readonly ShelfFlake[],
  replaces: string | null,
): number {
  const id = documentId(doc);
  const flakes = shelf.filter((flake) => !flake.folded);
  let at = flakes.findIndex((flake) => flake.id === id);
  if (at < 0) at = flakes.findIndex((flake) => flake.id === replaces);
  return at < 0 ? flakes.length + 1 : flakes.length - at;
}

/**
 * The record to save when the paper `before` leaves the table for another, or null. A paper with
 * a cut of the visitor's own goes among the saved ones, folded and with its undone cuts, at the
 * time `now`, unless its document is saved already (as a flake, or folded). A sheet with no such
 * cut, or with undone cuts only, is not saved.
 */
export function putAway(
  before: History,
  shelf: readonly ShelfFlake[],
  now: number,
): ShelfFlake | null {
  if (!hasUserCuts(before)) return null;
  const id = documentId(before.doc);
  if (shelf.some((flake) => flake.id === id)) return null;
  const { name, number } = nameOf(before.doc);
  return {
    id,
    doc: before.doc,
    name,
    number,
    createdAt: now,
    thumb: null,
    folded: true,
    redo: before.redo,
  };
}

/**
 * The id of the folded record to take away now that the paper `after` is on the table, or null. A
 * flake's record is never taken away by this: only a paper that was put away folded.
 */
export function takenBack(after: History, shelf: readonly ShelfFlake[]): string | null {
  const id = documentId(after.doc);
  return shelf.some((flake) => flake.id === id && flake.folded) ? id : null;
}

/**
 * What keeping `flake` does when `known` is the record already under its id (null when there is
 * none): the record to write, if any, and whether the flake is new on the shelf. A record that is
 * there stays, and only gains a picture of its own kind that it lacks. The one exception is a
 * paper unfolded while its folded record is still there: the flake is written in its place, with
 * its own date and without the mark.
 */
export function keeping(
  known: ShelfFlake | null,
  flake: ShelfFlake,
): { put: ShelfFlake | null; outcome: 'added' | 'known' } {
  if (!known || (known.folded && !flake.folded)) return { put: flake, outcome: 'added' };
  const sameKind = Boolean(known.folded) === Boolean(flake.folded);
  const gains = !known.thumb && flake.thumb !== null && sameKind;
  return { put: gains ? { ...known, thumb: flake.thumb } : null, outcome: 'known' };
}

/** True when two documents are the same flake. */
export const sameFlake = (a: FlakeDocument, b: FlakeDocument): boolean =>
  documentId(a) === documentId(b);
