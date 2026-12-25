import { useMemo } from 'react';
import { documentId } from '../core/naming.ts';
import type { ShelfFlake } from '../state/db.ts';
import { useStore } from '../state/store.ts';

/**
 * The saved ones, without a folded one whose paper is on the table: another tab may have put it
 * away, and here it is not among them.
 */
export function useListed(): ShelfFlake[] | null {
  const shelf = useStore((s) => s.shelf);
  const table = useStore((s) => s.history.doc);
  return useMemo(() => {
    const id = documentId(table);
    return shelf && shelf.filter((flake) => !flake.folded || flake.id !== id);
  }, [shelf, table]);
}
