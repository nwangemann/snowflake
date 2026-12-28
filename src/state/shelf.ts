// The shelf's rules, as pure functions: which entry a newly unfolded flake takes the place of,
// what a flake kept from the shelf displaces, which number a flake has and keeps, and when a
// paper that was never unfolded is put away among them and taken back, and what comes in from a copy
// of everything saved on this device or another (`merging`). The records themselves are in `db.ts`.

import type { CutSource, FlakeDocument } from '../core/document.ts';
import type { History } from '../core/history.ts';
import { documentId, nameOf } from '../core/naming.ts';
import { userCuts } from '../core/shapes.ts';
import type { OpenedCopy } from './copyFile.ts';
import type { ShelfFlake, WorkRecord } from './db.ts';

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

/** A paper as it is with every undone cut made again: all that can be got back from it. */
const whole = ({ doc, redo = [] }: Pick<ShelfFlake, 'doc' | 'redo'>): FlakeDocument => ({
  ...doc,
  cuts: [...doc.cuts, ...redo.toReversed()],
});

/** True when all that can be got back from `paper` can be got back from `kept`, by Undo and Redo. */
export const givesBack = (
  kept: Pick<ShelfFlake, 'doc' | 'redo'>,
  paper: Pick<ShelfFlake, 'doc' | 'redo'>,
): boolean => contains(whole(kept), whole(paper));

/**
 * True when `kept` is the paper `paper`, or was cut further from it, and has its undone cuts too:
 * then `paper` need not be kept.
 */
export const holds = (
  kept: Pick<ShelfFlake, 'doc' | 'redo'>,
  paper: Pick<ShelfFlake, 'doc' | 'redo'>,
): boolean => contains(kept.doc, paper.doc) && (!paper.redo?.length || givesBack(kept, paper));

/**
 * True when `later` may be written where `earlier` is stored, and nowhere else: everything in it can
 * be got back from `later`, or `later` was cut further from it, which gives up its undone cuts as any
 * new cut does.
 */
export const goesOver = (later: WorkRecord, earlier: WorkRecord): boolean =>
  givesBack(later, earlier) ||
  (later.doc.cuts.length > earlier.doc.cuts.length && contains(later.doc, earlier.doc));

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
export const endsWith = (later: readonly CutSource[], redo: readonly CutSource[]): boolean =>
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

/**
 * What must be saved besides `known` so that nothing that can be redone from `other`, a record of the
 * same document, is lost: null when `known` has it all, else `other` as a folded paper with the next
 * of its undone cuts made again. Unlike in `joined`, `known` stays as it is.
 */
export function beside(
  known: Pick<ShelfFlake, 'redo'>,
  other: Pick<ShelfFlake, 'doc' | 'redo' | 'createdAt'>,
): ShelfFlake | null {
  const redo = other.redo ?? [];
  if (endsWith(known.redo ?? [], redo)) return null;
  const further = madeAgain({ doc: other.doc, redo });
  return further && asFolded(further, other.createdAt);
}

/** What is saved on this device, as far as merging a copy into it asks. */
export interface Here {
  /** The record under an id: null when there is one that cannot be read, undefined when none is. */
  find: (id: string) => ShelfFlake | null | undefined;
  /** The numbers that snowflakes here have, each with the id of its snowflake. */
  numbers: ReadonlyMap<number, string>;
  /** The highest number given here so far. */
  highest: number;
  /** The paper on the table; null when there is none, or it cannot be read. */
  table: WorkRecord | null;
}

/** What merging a copy writes, and what became of each of its papers. */
export interface Merging {
  /** Records under ids that nothing here has. */
  add: ShelfFlake[];
  /** Snowflakes that are here as folded papers, never unfolded: these are unfolded now. */
  unfold: ShelfFlake[];
  /** The ids of folded papers that stay as they are, but are no tab's draft to write over any more. */
  settle: string[];
  /** The highest number given after it. */
  highest: number;
  /**
   * How many of the copy's papers came in, in whole or in part, and how many were here already.
   * `refused` counts what could not come in: a record that cannot be read has its place, or working
   * out its id failed.
   */
  came: number;
  here: number;
  refused: number;
}

/**
 * Merging a copy into what is here. The rule for what is here is that it stays: nothing is deleted, no
 * snowflake changes its number, date, cuts or undone cuts, and what is missing is added.
 *
 * - A paper that is here already is left alone. The one change is that a paper saved here folded, and
 *   unfolded where the copy was made, becomes that snowflake, as when it is unfolded here (`keeping`).
 * - Undone cuts that the copy has and the record here has not come in as a folded paper of their own
 *   (`beside`). The record itself is not given them: a tab may have that paper on the table, and
 *   would take the record away with its next save.
 * - The paper on the copy's table comes in as a folded paper. One that is on the table here is not
 *   put among the saved ones too, unless every cut of the table's was undone: that sheet is not put
 *   away when it leaves, and the copy's paper would go with it.
 * - A snowflake keeps its number unless another here has it. Then it gets the next one after the highest
 *   given on either device, the oldest first. An order kept from the dial follows the snowflake it
 *   is an order of; its mark is null where that one is not in the copy.
 */
export function merging(
  copy: Pick<OpenedCopy, 'flakes' | 'table' | 'highest' | 'savedAt'>,
  here: Here,
): Merging {
  const added = new Map<string, ShelfFlake>();
  const unfolded = new Map<string, ShelfFlake>();
  const settle = new Set<string>();
  // A sheet with every cut undone is not put away when another takes its place, so it holds nothing.
  const onTable = here.table && userCuts(here.table.doc) > 0 ? asFolded(here.table, 0) : null;
  const find = (id: string) => added.get(id) ?? unfolded.get(id) ?? here.find(id);
  /** Puts one paper in its place: whether it is new here, and what is left of it for another place. */
  const place = (flake: ShelfFlake): { isNew: boolean; rest: ShelfFlake | null } | null => {
    const there = find(flake.id);
    if (there === null) return null;
    const table = flake.folded && onTable?.id === flake.id ? onTable : null;
    if (!there && !table) {
      added.set(flake.id, flake);
      return { isNew: true, rest: null };
    }
    const rests = [there, table].flatMap((held) => (held ? [beside(held, flake)] : []));
    const rest = rests.includes(null) ? null : rests[0]!;
    // Nothing above has changed anything, so a paper that throws there leaves all as it was.
    const opens = Boolean(there?.folded && !flake.folded);
    if (opens) unfolded.set(flake.id, { ...flake, redo: there?.redo ?? [] });
    else if (there?.draft !== undefined) settle.add(flake.id);
    return { isNew: opens, rest };
  };

  /** By its place in the copy, whether anything of a paper is new here. */
  const outcome = new Map<number, boolean>();
  let refused = 0;
  /** One bad paper is counted and costs no other. */
  const guarded = <T>(act: () => T | null): T | null => {
    let done: T | null = null;
    try {
      done = act();
    } catch {
      refused += 1;
    }
    return done;
  };
  const table = copy.table && guarded(() => asFolded(copy.table!, copy.savedAt));
  let papers = [...copy.flakes, ...(table ? [table] : [])].flatMap((flake, of) => {
    // A folded sheet with nothing cut has no place on the shelf (`asFolded`).
    const paper = flake.folded && userCuts(flake.doc) === 0 ? guarded(() => madeUp(flake)) : flake;
    return paper ? [{ flake: paper, of }] : [];
  });
  // What is left of any goes after all of them: it is folded, and may be here unfolded by then.
  while (papers.length > 0) {
    papers = papers.flatMap(({ flake, of }) => {
      const placed = guarded(() => {
        const answer = place(flake);
        if (!answer) refused += 1;
        return answer;
      });
      if (!placed) return [];
      outcome.set(of, outcome.get(of) || placed.isNew);
      return placed.rest ? [{ flake: placed.rest, of }] : [];
    });
  }
  const came = [...outcome.values()].filter(Boolean).length;

  const { numbers, highest } = renumbered([...added.values(), ...unfolded.values()], copy, here);
  const marks = marksOf(copy.flakes, (id) => {
    const now = find(id);
    if (!now || now.folded) return null;
    return numbers.get(id) ?? now.variantOf ?? (counted(now) ? (now.ordinal ?? null) : null);
  });
  const finished = (flake: ShelfFlake): ShelfFlake => {
    const record = { ...flake };
    delete record.ordinal;
    delete record.draft;
    if (flake.folded) return record;
    const { variantOf } = flake;
    if (variantOf !== undefined)
      return { ...record, variantOf: variantOf === null ? null : (marks.get(variantOf) ?? null) };
    return { ...record, ordinal: numbers.get(flake.id)! };
  };
  return {
    add: [...added.values()].map(finished),
    unfold: [...unfolded.values()].map(finished),
    settle: [...settle].filter((id) => !unfolded.has(id)),
    highest,
    came,
    here: outcome.size - came,
    refused,
  };
}

/** A folded record without a cut of one's own, with the first of its undone cuts made again, or null. */
const madeUp = ({ doc, redo = [], createdAt }: ShelfFlake): ShelfFlake | null =>
  asFolded({ doc, redo }, createdAt);

const oldestFirst = (flakes: readonly ShelfFlake[]): ShelfFlake[] =>
  flakes.toSorted((a, b) => a.createdAt - b.createdAt);

/** The numbers of the snowflakes among `newcomers`, by id, and the highest number given after that. */
function renumbered(
  newcomers: readonly ShelfFlake[],
  copy: Pick<OpenedCopy, 'highest'>,
  here: Here,
): { numbers: Map<string, number>; highest: number } {
  const numbers = new Map<string, number>();
  const taken = new Map(here.numbers);
  // One that was deleted here, and can still be brought back, has its number from here.
  const owned = new Map([...here.numbers].map(([number, id]) => [id, number]));
  const without: string[] = [];
  for (const { id, ordinal: theirs } of oldestFirst(newcomers.filter(counted))) {
    const ordinal = owned.get(id) ?? theirs;
    if (ordinal === undefined || (taken.get(ordinal) ?? id) !== id) without.push(id);
    else {
      taken.set(ordinal, id);
      numbers.set(id, ordinal);
    }
  }
  let highest = Math.max(here.highest, copy.highest);
  for (const number of taken.keys()) highest = Math.max(highest, number);
  for (const id of without) numbers.set(id, (highest += 1));
  return { numbers, highest };
}

/** For each number a snowflake of the copy has there, the one it has here by `numberOf` its id. */
function marksOf(
  flakes: readonly ShelfFlake[],
  numberOf: (id: string) => number | null,
): Map<number, number | null> {
  const marks = new Map<number, number | null>();
  for (const { id, ordinal } of oldestFirst(flakes.filter(counted)))
    if (ordinal !== undefined && !marks.has(ordinal)) marks.set(ordinal, numberOf(id));
  return marks;
}
