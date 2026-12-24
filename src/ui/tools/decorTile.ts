// The picture on a decoration style's tile: a small square of an uncut six-point flake wearing
// the style, worked out by the engine itself, so the tile shows what the style cuts. A side of
// the flake runs level across the top of the picture; a fill is shown further in, on the open
// paper.

import { decorate, DECOR_STYLE, type DecorSpec, type DecorStyle } from '../../core/decor.ts';
import { depthSteps, QUANT } from '../../core/document.ts';
import { layersPath } from '../../core/drawing.ts';
import { hypot } from '../../core/geom/vec.ts';
import { applyCut, sheetRegion } from '../../core/paper.ts';
import { foldPlan } from '../../core/symmetry.ts';
import { DECORATE } from './constants.ts';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * A style as it is first asked for: on the first of its places, at its usual amount and at its
 * usual depth, taken to a step of the document's length grid inside the style's range.
 */
export function usualSpec(style: DecorStyle, amount = DECOR_STYLE[style].amount): DecorSpec {
  const { places, depth } = DECOR_STYLE[style];
  const [least, greatest] = depthSteps(style);
  const steps = clamp(Math.round(depth[2] * QUANT.length), least, greatest);
  return { style, where: places[0]!, amount, depth: steps / QUANT.length };
}

export interface TilePicture {
  /** The flake's layers as one path, to be filled by the non-zero rule. */
  d: string;
  viewBox: string;
}

const pictures = new Map<DecorStyle, TilePicture>();

/** The picture for a style's tile; worked out once. */
export function tilePicture(style: DecorStyle): TilePicture {
  const known = pictures.get(style);
  if (known) return known;
  const { span, inset, fillInset, amount, decimals } = DECORATE.tile;
  const plan = foldPlan(6);
  const sheet = sheetRegion(plan);
  const { removal } = decorate(plan, sheet, usualSpec(style, amount));
  const paper = removal.length > 0 ? applyCut(plan, sheet, removal).paper : sheet;
  // The end of the wedge's stretch of rim that is nearer the centre is the middle of a side of
  // the flake: turned to point straight up, the side runs level across the picture.
  const a = plan.wedge[1]!;
  const b = plan.wedge[plan.wedge.length - 1]!;
  const mid = hypot(a[0], a[1]) <= hypot(b[0], b[1]) ? a : b;
  const spin = Math.PI / 2 - Math.atan2(mid[1], mid[0]);
  const fill = DECOR_STYLE[style].shelf === 'fills';
  const up = hypot(mid[0], mid[1]) - (fill ? fillInset : inset);
  const picture: TilePicture = {
    d: layersPath(plan, paper, spin, decimals),
    viewBox: `${-span / 2} ${-up - span / 2} ${span} ${span}`,
  };
  pictures.set(style, picture);
  return picture;
}
