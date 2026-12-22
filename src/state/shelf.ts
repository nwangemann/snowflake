// The shelf's rules, as pure functions: which entry a newly unfolded flake takes the place of, and
// what a flake kept from the shelf displaces. The records themselves are in `db.ts`.

import type { FlakeDocument } from '../core/document.ts';
import { canRedo, canUndo, type History } from '../core/history.ts';
import { documentId } from '../core/naming.ts';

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

/** True when a history holds anything that could be lost: cuts, or undone cuts. */
export const hasWork = (h: History): boolean => canUndo(h) || canRedo(h);

/** True when two documents are the same flake. */
export const sameFlake = (a: FlakeDocument, b: FlakeDocument): boolean =>
  documentId(a) === documentId(b);
