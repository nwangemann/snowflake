// The cutting history: the document, the paper after every cut, and the cuts
// that were undone and can be redone. Pure and immutable: every function
// returns a new history and leaves its argument alone.
//
// `papers[i]` is the paper after i cuts, so the current paper is
// `papers[doc.cuts.length]`. Committing clears redo; there is no limit.
//
// A cut is worked out once: `tryCut` runs it and returns the history it would make with what
// it did, so a tool can check it, commit it and drop its pieces from the same result. The
// pieces a cut let fall are remembered beside the paper it made (`fallenOfLast` reads them
// back), so the scraps never need the cut run again.

import {
  quantise,
  removalOf,
  replayDocument,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { applyCut, sheetRegion, type Region } from './paper.ts';
import { shapeOfSource, shapeSource, userCuts, type StartingShape } from './shapes.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder } from './symmetry.ts';

export interface History {
  doc: FlakeDocument;
  plan: FoldPlan;
  /** The paper after 0, 1, … cuts. */
  papers: Region[];
  /** Undone cuts, the next one to redo last. */
  redo: CutSource[];
}

/**
 * A fresh sheet folded to order `n`. One that starts round or pointed has that shape as its
 * first cut (see `shapes.ts`).
 */
export function newHistory(n: SymmetryOrder, shape: StartingShape = 'plain'): History {
  const plan = foldPlan(n);
  const sheet: History = {
    doc: { version: 1, n, cuts: [] },
    plan,
    papers: [sheetRegion(plan)],
    redo: [],
  };
  const source = shapeSource(n, shape);
  return source ? push(sheet, source, []).history : sheet;
}

/** A history rebuilt from a stored document (and the cuts that were undone). */
export function historyFromDocument(doc: FlakeDocument, undone: CutSource[] = []): History {
  const { plan, papers } = replayDocument(doc);
  return { doc, plan, papers, redo: undone };
}

/** The paper as it is now. */
export function currentPaper(h: History): Region {
  return h.papers[h.doc.cuts.length]!;
}

export const canUndo = (h: History): boolean => h.doc.cuts.length > 0;
export const canRedo = (h: History): boolean => h.redo.length > 0;

/**
 * True when the sheet has been cut by the visitor: it holds a cut besides its starting shape.
 * This is the one test for "has anything been made here"; a fresh round or pointed sheet has a
 * cut in its document and is still untouched.
 */
export const hasUserCuts = (h: History): boolean => userCuts(h.doc) > 0;

/**
 * True when a history holds anything that could be lost: a cut of the visitor's own, made or
 * undone. A starting shape that was taken off (and can be redone) is not work.
 */
export function hasWork(h: History): boolean {
  if (hasUserCuts(h)) return true;
  if (h.redo.length === 0) return false;
  const onlyShape =
    h.redo.length === 1 && h.doc.cuts.length === 0 && shapeOfSource(h.doc.n, h.redo[0]) !== 'plain';
  return !onlyShape;
}

/** The pieces each cut let fall, keyed by the paper it made (a paper is never shared). */
const fallenBy = new WeakMap<Region, Region[]>();

/** A cut worked out on a history: the history it makes and what it did to the paper. */
export interface TriedCut {
  /** The history the cut was tried on. */
  from: History;
  /** `from` with the cut added (quantised) and redo cleared. */
  history: History;
  /** False when the cut removed nothing (a slit, or a stroke that missed). */
  changed: boolean;
  /** How many pieces could have been kept; "keep the other piece" needs at least 2. */
  choices: number;
  /** The pieces that fell. */
  fallen: Region[];
}

function push(h: History, source: CutSource, undone: CutSource[]): TriedCut {
  const q = quantise(source);
  const before = currentPaper(h);
  const out = applyCut(h.plan, before, removalOf(q, before, h.plan), { keep: q.keep });
  if (out.paper !== before) fallenBy.set(out.paper, out.fallen);
  return {
    from: h,
    history: {
      doc: { ...h.doc, cuts: [...h.doc.cuts, q] },
      plan: h.plan,
      papers: [...h.papers, out.paper],
      redo: undone,
    },
    changed: out.changed,
    choices: out.choices,
    fallen: out.fallen,
  };
}

/**
 * Runs a cut (quantised here) on `h` without committing it: the tools check `changed` and
 * `choices`, then commit `history` as it is.
 */
export function tryCut(h: History, source: CutSource): TriedCut {
  return push(h, source, []);
}

/** Adds a cut (quantised here) and clears redo. */
export function commit(h: History, source: CutSource): History {
  return push(h, source, []).history;
}

/** Takes the last cut back; it can be redone. A history with no cuts is returned as it is. */
export function undo(h: History): History {
  if (!canUndo(h)) return h;
  const cuts = h.doc.cuts.slice(0, -1);
  return {
    doc: { ...h.doc, cuts },
    plan: h.plan,
    papers: h.papers.slice(0, cuts.length + 1),
    redo: [...h.redo, h.doc.cuts[cuts.length]!],
  };
}

/** Puts the last undone cut back. A history with nothing to redo is returned as it is. */
export function redo(h: History): History {
  if (!canRedo(h)) return h;
  return push(h, h.redo[h.redo.length - 1]!, h.redo.slice(0, -1)).history;
}

/** The pieces the last cut let fall, as the full cut finds them (none for an empty history). */
export function fallenOfLast(h: History): Region[] {
  const last = h.doc.cuts[h.doc.cuts.length - 1];
  if (!last) return [];
  const before = h.papers[h.doc.cuts.length - 1]!;
  const after = h.papers[h.doc.cuts.length]!;
  // A cut that changed nothing leaves the same paper, whose entry belongs to an earlier cut.
  const known = after === before ? undefined : fallenBy.get(after);
  if (known) return known;
  return applyCut(h.plan, before, removalOf(last, before, h.plan), { keep: last.keep }).fallen;
}

/** How one history became another when it was by a single cut: pieces to drop or to bring back. */
export type Change = { kind: 'cut' | 'undo'; pieces: Region[] };

/**
 * Describes the step from `from` to `to` when it is one cut made (`cut`, including a redo and
 * a cut that replaces the last one) or one cut taken back (`undo`); null for anything else
 * (a new sheet, a restored document).
 */
export function changeBetween(from: History, to: History): Change | null {
  // Histories that share no paper are different documents (a new sheet, a restored one).
  if (from.papers[0] !== to.papers[0]) return null;
  const a = from.doc.cuts;
  const b = to.doc.cuts;
  let shared = 0;
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
  if (b.length === shared + 1 && a.length <= shared + 1 && a.length >= shared) {
    return { kind: 'cut', pieces: fallenOfLast(to) };
  }
  if (a.length === shared + 1 && b.length === shared) {
    return { kind: 'undo', pieces: fallenOfLast(from) };
  }
  return null;
}
