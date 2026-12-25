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
//
// Every cut is made with the document's own engine (`engineFor`), so a paper that is cut further
// stays the paper its document replays to.
//
// Cuts made by one press (a set of decorations) are one step to take back or put back. Which cuts
// those are is kept here, in `sets`, and nowhere else: the document holds them as the ordinary
// cuts they are, so a paper that was saved and read again takes them back one at a time.

import { quantise, replayDocument, type CutSource, type FlakeDocument } from './document.ts';
import { engineFor, NEW_SHEET_VERSION } from './engine.ts';
import type { Region } from './paper.ts';
import { shapeOfSource, shapeSource, userCuts, type StartingShape } from './shapes.ts';
import type { FoldPlan, SymmetryOrder } from './symmetry.ts';

export interface History {
  doc: FlakeDocument;
  plan: FoldPlan;
  /** The paper after 0, 1, … cuts. */
  papers: Region[];
  /** Undone cuts, the next one to redo last. */
  redo: CutSource[];
  /**
   * The runs of cuts made by one press, each from its first cut to the one after its last, counted
   * along every cut there is: the ones made, then the undone ones in the order Redo puts them
   * back. Undo and Redo only move along that line, so they leave this as it is. None when absent.
   */
  sets?: readonly CutRun[];
}

/** A run of cuts: the index of its first, and of the one after its last. */
export type CutRun = readonly [from: number, to: number];

/**
 * A fresh sheet folded to order `n`. One that starts round or pointed has that shape as its
 * first cut (see `shapes.ts`).
 */
export function newHistory(n: SymmetryOrder, shape: StartingShape = 'plain'): History {
  const engine = engineFor(NEW_SHEET_VERSION);
  const plan = engine.foldPlan(n);
  const sheet: History = {
    doc: { version: NEW_SHEET_VERSION, n, cuts: [] },
    plan,
    papers: [engine.sheetRegion(plan)],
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

/** How many cuts Undo takes off: one, or all of a run made by one press. */
function undoRun(h: History): number {
  const made = h.doc.cuts.length;
  const run = h.sets?.find(([, to]) => to === made);
  return run ? run[1] - run[0] : Math.min(1, made);
}

/** How many cuts Redo puts back: one, or all of a run taken off by one press. */
function redoRun(h: History): number {
  const made = h.doc.cuts.length;
  const run = h.sets?.find(([from]) => from === made);
  return run ? run[1] - run[0] : Math.min(1, h.redo.length);
}

/** Cuts from `from` to `to` that are a step with the cut before them, not one of their own. */
const joinedOn = (h: History, from: number, to: number): number =>
  (h.sets ?? []).reduce((n, [a, b]) => (a >= from && b <= to ? n + (b - a - 1) : n), 0);

/** How many presses of Undo take off every cut of the visitor's own (a starting shape is none). */
export const undoSteps = (h: History): number =>
  userCuts(h.doc) - joinedOn(h, 0, h.doc.cuts.length);

/** How many presses of Redo put back every undone cut. */
export const redoSteps = (h: History): number => {
  const made = h.doc.cuts.length;
  return h.redo.length - joinedOn(h, made, made + h.redo.length);
};

/** The pieces each cut let fall, keyed by the paper it made (a paper is never shared). */
const fallenBy = new WeakMap<Region, Region[]>();

/** A cut worked out on a history: the history it makes and what it did to the paper. */
export interface TriedCut {
  /** The history the cut was tried on. */
  from: History;
  /** `from` with the cut added (quantized) and redo cleared. */
  history: History;
  /** What the cut takes away, as it was worked out: the holes of a decoration, a scissors line's gap. */
  removal: Region;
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
  // A new cut takes the place of the undone ones, and of the runs among them.
  const sets = undone.length > 0 ? h.sets : h.sets?.filter(([, to]) => to <= h.doc.cuts.length);
  const engine = engineFor(h.doc.version);
  const removal = engine.removalOf(q, before, h.plan);
  const out = engine.applyCut(h.plan, before, removal, { keep: q.keep });
  if (out.paper !== before) fallenBy.set(out.paper, out.fallen);
  return {
    from: h,
    history: {
      doc: { ...h.doc, cuts: [...h.doc.cuts, q] },
      plan: h.plan,
      papers: [...h.papers, out.paper],
      redo: undone,
      ...(sets && sets.length > 0 ? { sets } : {}),
    },
    removal,
    changed: out.changed,
    choices: out.choices,
    fallen: out.fallen,
  };
}

/**
 * Runs a cut (quantized here) on `h` without committing it: the tools check `changed` and
 * `choices`, then commit `history` as it is.
 */
export function tryCut(h: History, source: CutSource): TriedCut {
  return push(h, source, []);
}

/** Adds a cut (quantized here) and clears redo. */
export function commit(h: History, source: CutSource): History {
  return push(h, source, []).history;
}

/** The history with its cuts from `from` on made one step: one press takes them all off. */
export function asOneStep(h: History, from: number): History {
  const to = h.doc.cuts.length;
  if (to - from < 2) return h;
  const before = (h.sets ?? []).filter((run) => run[1] <= from);
  return { ...h, sets: [...before, [from, to]] };
}

/**
 * Takes the last cut back, or every cut of the last press where that made several; it can be
 * redone. A history with no cuts is returned as it is.
 */
export function undo(h: History): History {
  if (!canUndo(h)) return h;
  const left = h.doc.cuts.length - undoRun(h);
  return {
    ...h,
    doc: { ...h.doc, cuts: h.doc.cuts.slice(0, left) },
    papers: h.papers.slice(0, left + 1),
    redo: [...h.redo, ...h.doc.cuts.slice(left).toReversed()],
  };
}

/** Puts back what the last Undo took off. A history with nothing to redo is returned as it is. */
export function redo(h: History): History {
  let back = h;
  for (let left = redoRun(h); left > 0; left--)
    back = push(back, back.redo.at(-1)!, back.redo.slice(0, -1)).history;
  // The last of them leaves nothing to redo, which `push` reads as a new cut: the runs stand.
  return h.sets && back !== h ? { ...back, sets: h.sets } : back;
}

/** The pieces the cut at `at` let fall, as the full cut finds them. */
function fallenAt(h: History, at: number): Region[] {
  const last = h.doc.cuts[at];
  if (!last) return [];
  const before = h.papers[at]!;
  const after = h.papers[at + 1]!;
  // A cut that changed nothing leaves the same paper, whose entry belongs to an earlier cut.
  const known = after === before ? undefined : fallenBy.get(after);
  if (known) return known;
  const engine = engineFor(h.doc.version);
  const removal = engine.removalOf(quantise(last), before, h.plan);
  return engine.applyCut(h.plan, before, removal, { keep: last.keep }).fallen;
}

/** The pieces the last cut let fall (none for an empty history). */
export const fallenOfLast = (h: History): Region[] => fallenAt(h, h.doc.cuts.length - 1);

/** The pieces every cut from `from` on let fall. */
const fallenFrom = (h: History, from: number): Region[] =>
  h.doc.cuts.slice(from).flatMap((_, i) => fallenAt(h, from + i));

/** How one history became another when it was by a single step: pieces to drop or to bring back. */
export type Change = { kind: 'cut' | 'undo'; pieces: Region[] };

/**
 * Describes the step from `from` to `to` when it is one cut made (`cut`, including a redo and
 * a cut that replaces the last one) or one cut taken back (`undo`), or the same of a run of cuts
 * that is one step; null for anything else (a new sheet, a restored document).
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
  if (b.length > shared && a.length === shared && b.length - undoRun(to) === shared) {
    return { kind: 'cut', pieces: fallenFrom(to, shared) };
  }
  if (a.length > shared && b.length === shared && a.length - undoRun(from) === shared) {
    return { kind: 'undo', pieces: fallenFrom(from, shared) };
  }
  return null;
}
