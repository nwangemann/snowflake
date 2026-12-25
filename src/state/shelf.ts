// The shelf's rules, as pure functions: which entry a newly unfolded flake takes the place of,
// what a flake kept from the shelf displaces, which number a flake has and keeps, and when a
// paper that was never unfolded is put away among them and taken back. The records themselves
// are in `db.ts`.

import type { FlakeDocument } from '../core/document.ts';
import type { History } from '../core/history.ts';
import { documentId, nameOf } from '../core/naming.ts';
import { userCuts } from '../core/shapes.ts';
import type { ShelfFlake } from './db.ts';

/** True when `later` is `earlier` with more cuts made on it. */
function extendsDocument(later: FlakeDocument, earlier: FlakeDocument): boolean {
  return (
    later.n === earlier.n &&
    later.cuts.length > earlier.cuts.length &&
    earlier.cuts.every((cut, i) => JSON.stringify(cut) === JSON.stringify(later.cuts[i]))
  );
}

/** True when `later` is the paper `earlier`, or that paper with more cuts made on it. */
export const contains = (later: FlakeDocument, earlier: FlakeDocument): boolean =>
  later.cuts.length >= earlier.cuts.length &&
  sameFlake({ ...later, cuts: later.cuts.slice(0, earlier.cuts.length) }, earlier);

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
 * Which of the visitor's snowflakes this one is: the number it was given when it was first
 * unfolded and saved, which it keeps for good (deleting another leaves a gap). One not saved yet
 * will take over the number of `replaces`, the flake it carries on from (`carriesOn`), or be given
 * the one after `highest`, the highest number given so far; a paper put away folded has not been
 * unfolded, so it is in that case too. An order kept from the dial has no number of its own and
 * answers with that of the flake it came from. Null when there is no number to show.
 */
export function ordinalOf(
  doc: FlakeDocument,
  shelf: readonly ShelfFlake[],
  replaces: string | null,
  highest: number,
): number | null {
  const id = documentId(doc);
  const known = shelf.find((flake) => flake.id === id && !flake.folded);
  if (known) return known.variantOf === undefined ? (known.ordinal ?? null) : known.variantOf;
  const earlier = shelf.find((flake) => flake.id === replaces)?.ordinal;
  return earlier ?? highest + 1;
}

/** True for a record that has a number or is to get one: an unfolded flake, not a kept order. */
const counted = (flake: ShelfFlake): boolean => !flake.folded && flake.variantOf === undefined;

/**
 * The numbers to give to records that have none, by id, and the highest number given after that.
 * Every counted record without a number gets the next one, oldest first. `highest` is the highest
 * as it was stored; a record that holds a higher one raises it.
 */
export function numbering(
  flakes: readonly ShelfFlake[],
  highest: number,
): { given: Map<string, number>; highest: number } {
  const given = new Map<string, number>();
  let top = Math.max(highest, ...flakes.map((flake) => flake.ordinal ?? 0));
  for (const flake of flakes.toSorted((a, b) => a.createdAt - b.createdAt))
    if (counted(flake) && flake.ordinal === undefined) given.set(flake.id, (top += 1));
  return { given, highest: top };
}

/**
 * The record to save when the paper `before` leaves the table for another, or null. A paper with
 * a cut of the visitor's own goes among the saved ones, folded and with its undone cuts, at the
 * time `now`, unless its document is saved already (as a flake, or folded). A sheet with no such
 * cut, or with undone cuts only, is not saved.
 */
export function putAway(
  before: Pick<History, 'doc' | 'redo'>,
  shelf: readonly ShelfFlake[],
  now: number,
): ShelfFlake | null {
  if (userCuts(before.doc) === 0) return null;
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
 * there stays, and only gains a picture of its own kind that it lacks; one that was another tab's
 * draft is put away for good and loses that mark. The one exception is a paper unfolded while its
 * folded record is still there: the flake is written in its place, with its own date and without the
 * mark.
 */
export function keeping(
  known: ShelfFlake | null,
  flake: ShelfFlake,
): { put: ShelfFlake | null; outcome: 'added' | 'known' } {
  if (!known || (known.folded && !flake.folded)) return { put: flake, outcome: 'added' };
  const sameKind = Boolean(known.folded) === Boolean(flake.folded);
  const gains = !known.thumb && flake.thumb !== null && sameKind;
  const { draft, ...settled } = known;
  if (draft === undefined && !gains) return { put: null, outcome: 'known' };
  return { put: gains ? { ...settled, thumb: flake.thumb } : settled, outcome: 'known' };
}

/**
 * The whole of keeping `flake`: `keeping`, and then the flake's date and number. `replaced` is the
 * record it carries on from, which makes way for it (null when there is none or it has gone), and
 * `highest` the highest number given so far. A flake that carries on is the same flake cut
 * further: it takes over that record's date and number. Any other flake newly unfolded, a folded
 * paper's first unfolding included, is given the next number, and the highest goes up by one. A
 * folded paper and an order kept from the dial are given none.
 */
export function saving(
  known: ShelfFlake | null,
  flake: ShelfFlake,
  replaced: ShelfFlake | null,
  highest: number,
): { put: ShelfFlake | null; outcome: 'added' | 'known'; highest: number } {
  const { put, outcome } = keeping(known, flake);
  if (!put || outcome === 'known') return { put, outcome, highest };
  const record = replaced ? { ...put, createdAt: replaced.createdAt } : put;
  if (!counted(record)) return { put: record, outcome, highest };
  if (replaced?.ordinal !== undefined)
    return { put: { ...record, ordinal: replaced.ordinal }, outcome, highest };
  return { put: { ...record, ordinal: highest + 1 }, outcome, highest: highest + 1 };
}

/** True when two documents are the same flake. */
export const sameFlake = (a: FlakeDocument, b: FlakeDocument): boolean =>
  documentId(a) === documentId(b);
