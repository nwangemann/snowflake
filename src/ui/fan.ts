// The picture of a sheet as its folded wedge repeated: one path for each layer, all of them the
// wedge itself, each turned to its own place by a transform. Playing it folds the sheet up and
// fans it out again, which shows what a number of points is. Every other layer is the wedge turned
// over, so it flips as it goes, as the paper does.

import type { FoldPlan } from '../core/symmetry.ts';
import { motion } from '../design/tokens.ts';
import { reducedMotion } from './reducedMotion.ts';

const placed = (turn: number, flip: 1 | -1): string => `rotate(${turn}rad) scaleY(${flip})`;

/** Where layer `k` lies on the open sheet (`flatSymmetry` in `core/symmetry.ts`, as a transform). */
export function openPlace(plan: FoldPlan, k: number): string {
  const odd = k % 2 === 1;
  return placed((odd ? k + 1 : k) * plan.omega, odd ? -1 : 1);
}

/** Where every layer lies once the sheet is folded up. */
export const FOLDED = placed(0, 1);

/**
 * Folds and unfolds the picture inside `host` once; nothing while it is already playing, and
 * nothing under reduced motion.
 */
export function playFan(host: Element): void {
  if (reducedMotion()) return;
  const layers = [...host.querySelectorAll<SVGPathElement>('[data-layer]')];
  if (layers.some((layer) => layer.getAnimations().length > 0)) return;
  const { foldMs, fanMs, foldEase, controlEase } = motion;
  for (const layer of layers) {
    const open = layer.style.transform;
    layer.animate(
      [
        { transform: open, easing: foldEase },
        { transform: FOLDED, offset: foldMs / (foldMs + fanMs), easing: controlEase },
        { transform: open },
      ],
      { duration: foldMs + fanMs },
    );
  }
}
