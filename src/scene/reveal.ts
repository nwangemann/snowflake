// The reveal: how the folded stack opens into the flat flake.
//
// Unfold progress p runs 0 (folded) to 1 (flat). The folds open one after
// another, the last one made first, each over its share of p (UNFOLD_SHARES in
// layout.ts) and eased in and out, so each fold starts and ends at rest and
// there is no jump where one fold hands over to the next.
//
// Pure arithmetic: no three.js, no DOM.

import { unfoldAngles, type FoldPlan } from '../core/symmetry.ts';
import { UNFOLD_SHARES } from './layout.ts';

/** Cubic ease in and out on [0, 1]. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Each fold's share of the unfold, in opening order, for a plan. */
export function unfoldShares(plan: FoldPlan): readonly number[] {
  const shares = UNFOLD_SHARES[plan.accordions.length];
  if (!shares) throw new Error(`no unfold shares for ${plan.accordions.length} folds`);
  return shares;
}

/** The fold angles (π folded, 0 open) at unfold progress p, clamped to [0, 1]. */
export function unfoldThetas(plan: FoldPlan, p: number): number[] {
  return unfoldAngles(plan, Math.min(1, Math.max(0, p)), unfoldShares(plan), easeInOutCubic);
}
