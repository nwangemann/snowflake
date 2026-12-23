// The shelf's rules, as pure functions: which entry a newly unfolded flake takes the place of,
// what a flake kept from the shelf displaces, and which of the visitor's flakes one is. The records themselves are in `db.ts`.

import type { FlakeDocument } from '../core/document.ts';
import { documentId } from '../core/naming.ts';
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
 * Every "Your 5th snowflake" is counted here, so a record that is not of an unfolded flake is to
 * be left out here.
 */
export function ordinalOf(
  doc: FlakeDocument,
  shelf: readonly ShelfFlake[],
  replaces: string | null,
): number {
  const id = documentId(doc);
  let at = shelf.findIndex((flake) => flake.id === id);
  if (at < 0) at = shelf.findIndex((flake) => flake.id === replaces);
  return at < 0 ? shelf.length + 1 : shelf.length - at;
}

/** True when two documents are the same flake. */
export const sameFlake = (a: FlakeDocument, b: FlakeDocument): boolean =>
  documentId(a) === documentId(b);
