// How a saved snowflake and a folded paper are drawn small from their documents, into any 2D canvas: on
// the page, or in the worker (`shelfPicture.worker.ts`). A snowflake that was unfolded here has the
// stage's own picture instead; this one is for those that have none, and looks like it: the
// flake with an arm straight up, as large in its square as the stage draws it.

import { layersPath, placing, regionPath } from '../core/drawing.ts';
import { toRings, type Region } from '../core/paper.ts';
import type { FoldPlan } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import { OPEN_SPIN, SNAPSHOT } from '../scene/layout.ts';
import { wedgeAngle } from '../scene/view.ts';
import { SHELF } from './constants.ts';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Fills the outline with `color`, the whole canvas being `side` pixels square. */
function fillWith(
  ctx: Context,
  outline: Path2D,
  { rule, color, side }: { rule: CanvasFillRule; color: string; side: number },
): void {
  ctx.fillStyle = color;
  ctx.clip(outline, rule);
  ctx.fillRect(0, 0, side, side);
}

/**
 * The folded paper alone on a clear ground, SHELF.thumb pixels square, standing as it lies on the
 * table. The uncut wedge of its fold sets its size and place, so papers of one fold are drawn
 * alike however much of each is cut away.
 */
export function drawFolded(ctx: Context, plan: FoldPlan, paper: Region): void {
  const spin = wedgeAngle(plan);
  const corners = plan.wedge.map(placing(spin));
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const scale = (SHELF.thumb * SHELF.foldedFill) / Math.max(right - left, bottom - top);
  const place = placing(spin, scale, [
    SHELF.thumb / 2 - (scale * (left + right)) / 2,
    SHELF.thumb / 2 - (scale * (top + bottom)) / 2,
  ]);
  fillWith(ctx, new Path2D(regionPath(paper, place, SHELF.foldedDecimals)), {
    rule: 'evenodd',
    color: colors.paper,
    side: SHELF.thumb,
  });
}

/**
 * The open flake alone on a clear ground, SHELF.render pixels square, to be made smaller as the
 * stage's picture is; what is left of the flake fills it.
 */
export function drawOpen(ctx: Context, plan: FoldPlan, paper: Region): void {
  let reach = 0;
  for (const ring of toRings(paper))
    for (const [x, y] of ring) reach = Math.max(reach, Math.hypot(x, y));
  if (reach === 0) return;
  const scale = (SHELF.render * SNAPSHOT.thumbFill) / (2 * reach);
  const outline = new Path2D();
  outline.addPath(
    new Path2D(layersPath(plan, paper, OPEN_SPIN)),
    new DOMMatrix([scale, 0, 0, scale, SHELF.render / 2, SHELF.render / 2]),
  );
  fillWith(ctx, outline, { rule: 'nonzero', color: colors.paperLit, side: SHELF.render });
}
