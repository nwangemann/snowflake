// The cutting history: the document, the paper after every cut, and the cuts
// that were undone and can be redone. Pure and immutable: every function
// returns a new history and leaves its argument alone.
//
// `papers[i]` is the paper after i cuts, so the current paper is
// `papers[doc.cuts.length]`. Committing clears redo; there is no limit.

import {
  quantise,
  removalOf,
  replayDocument,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { applyCut, sheetRegion, type Region } from './paper.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder } from './symmetry.ts';

export interface History {
  doc: FlakeDocument;
  plan: FoldPlan;
  /** The paper after 0, 1, … cuts. */
  papers: Region[];
  /** Undone cuts, the next one to redo last. */
  redo: CutSource[];
}

/** An uncut sheet folded to order `n`. */
export function newHistory(n: SymmetryOrder): History {
  const plan = foldPlan(n);
  return { doc: { version: 1, n, cuts: [] }, plan, papers: [sheetRegion(plan)], redo: [] };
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

function push(h: History, source: CutSource, undone: CutSource[]): History {
  const q = quantise(source);
  const before = currentPaper(h);
  const { paper } = applyCut(h.plan, before, removalOf(q, before), { keep: q.keep });
  return {
    doc: { ...h.doc, cuts: [...h.doc.cuts, q] },
    plan: h.plan,
    papers: [...h.papers, paper],
    redo: undone,
  };
}

/** Adds a cut (quantised here) and clears redo. */
export function commit(h: History, source: CutSource): History {
  return push(h, source, []);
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
  return push(h, h.redo[h.redo.length - 1]!, h.redo.slice(0, -1));
}
