// Making a copy of everything saved: what the database holds and what it does not have yet, as one
// file. It runs in the copy's worker, and on the page where none starts (`copyAway.ts`).

import { writeCopy, type Held } from './copyFile.ts';
import { userCuts } from '../core/shapes.ts';
import { readHeld, toRecord, type ShelfFlake, type WorkRecord } from './db.ts';
import { goesOver, holds } from './shelf.ts';

/** What the page knows of and storage may not have. */
export interface NotStored {
  /** The paper on the table. */
  table: WorkRecord | null;
  /** The papers of notes that pages have left (`unsaved.ts`). */
  papers: WorkRecord[];
  /** Records on their way to the saved ones. */
  flakes: ShelfFlake[];
}

/** The file, or why there is none: there is too much for one, or storage does not answer. */
export type MadeCopy = { is: 'made'; file: Blob } | { is: 'large' } | { is: 'failed' };

/**
 * `held` with what storage may not have. The paper on the table takes the place of the stored one
 * when that is an earlier state of it. Any other paper goes beside it unless the one on the table
 * holds it: a copy opened brings one paper back once, however often it is in the file.
 */
export function withNotStored(held: Held, { table, papers, flakes }: NotStored): Held {
  const saved = toRecord(held.table);
  const takesOver =
    table !== null && (held.table === undefined || (saved && goesOver(table, saved)));
  const onTable = takesOver ? table : saved;
  const others = [...(table && !takesOver ? [table] : []), ...papers].filter(
    (paper) =>
      userCuts(paper.doc) + paper.redo.length > 0 && !(onTable !== null && holds(onTable, paper)),
  );
  return {
    ...held,
    table: takesOver ? table : held.table,
    aside: [...held.aside, ...others],
    flakes: [...held.flakes, ...flakes],
  };
}

/** Reads everything saved and makes the file, dated `savedAt`. */
export async function makeCopy(notStored: NotStored, savedAt: number): Promise<MadeCopy> {
  const held = await readHeld();
  if (!held) return { is: 'failed' };
  const text = writeCopy(withNotStored(held, notStored), savedAt);
  return text === null
    ? { is: 'large' }
    : { is: 'made', file: new Blob([text], { type: 'application/json' }) };
}
