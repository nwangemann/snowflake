// The picture on a decoration style's tile: a small square of an uncut six-point flake wearing
// the style, worked out by the engine itself, so the tile shows what the style cuts. A side of
// the flake runs level across the top of the picture; a fill is shown further in, on the open
// paper.

import {
  decorate,
  DECOR_STYLE,
  DECOR_STYLES,
  takesStamp,
  type DecorSpec,
  type DecorStyle,
} from '../../core/decor.ts';
import { dress, type DecorSetId } from '../../core/decorSets.ts';
import { depthSteps, QUANT } from '../../core/document.ts';
import { layersPath } from '../../core/drawing.ts';
import { hypot } from '../../core/geom/vec.ts';
import { currentPaper, newHistory } from '../../core/history.ts';
import { applyCut, sheetRegion, type Region } from '../../core/paper.ts';
import type { StampId } from '../../core/stamps.ts';
import { foldPlan, type FoldPlan } from '../../core/symmetry.ts';
import type { DecorShelf } from '../../state/store.ts';
import { DECOR_SHELVES, DECORATE } from './constants.ts';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** A style's usual depth, in steps of the document's length grid, inside the style's range. */
export function usualDepth(style: DecorStyle): number {
  const [least, greatest] = depthSteps(style);
  return clamp(Math.round(DECOR_STYLE[style].depth[2] * QUANT.length), least, greatest);
}

/** What may be chosen for a style; whatever is left out is the style's usual. */
export interface DecorChoice {
  /** 0 to 1. */
  amount?: number | null;
  /** In steps of the document's length grid; brought inside the style's range. */
  depth?: number | null;
  /** The unit of a row of a stamp; other styles take none. */
  stamp?: StampId | undefined;
}

/**
 * A style as it is asked for: on the first of its places, at the amount and depth chosen, or at
 * its usual ones, the depth on a step of the document's length grid inside the style's range.
 */
export function usualSpec(style: DecorStyle, choice: DecorChoice = {}): DecorSpec {
  const [least, greatest] = depthSteps(style);
  const steps = clamp(choice.depth ?? usualDepth(style), least, greatest);
  return {
    style,
    where: DECOR_STYLE[style].places[0]!,
    amount: choice.amount ?? DECOR_STYLE[style].amount,
    depth: steps / QUANT.length,
    ...(takesStamp(style) && choice.stamp !== undefined ? { stamp: choice.stamp } : {}),
  };
}

/** The stamp a row of a stamp is made of, given the one chosen in the stamps' tray. */
export const rowStamp = (chosen: StampId): StampId =>
  chosen === 'circle' ? DECORATE.rowStamp : chosen;

/** The styles of one shelf, in the order of the list. */
export const shelfStyles = (shelf: DecorShelf): DecorStyle[] =>
  DECOR_STYLES.filter((style) => DECOR_STYLE[style].shelf === shelf);

/** Every style, shelf after shelf: the order the arrow keys and a swipe move through. */
export const styleOrder = (): DecorStyle[] => DECOR_SHELVES.flatMap(({ id }) => shelfStyles(id));

export interface TilePicture {
  /** The flake's layers as one path, to be filled by the non-zero rule. */
  d: string;
  viewBox: string;
}

const pictures = new Map<string, TilePicture>();

/** The picture for a style's tile, a row of a stamp with that stamp; worked out once. */
export function tilePicture(style: DecorStyle, stamp?: StampId): TilePicture {
  const key = takesStamp(style) ? `${style} ${stamp}` : style;
  const known = pictures.get(key);
  if (known) return known;
  const { fillInset, amount, views } = DECORATE.tile;
  const fill = DECOR_STYLE[style].shelf === 'fills';
  const view = views[style];
  const span = view?.span ?? DECORATE.tile.span;
  const inset = view?.inset ?? (fill ? fillInset : DECORATE.tile.inset);
  const plan = foldPlan(6);
  const sheet = sheetRegion(plan);
  const { removal } = decorate(plan, sheet, usualSpec(style, { amount, stamp }));
  const paper = removal.length > 0 ? applyCut(plan, sheet, removal).paper : sheet;
  const picture = framed(plan, paper, span, inset);
  pictures.set(key, picture);
  return picture;
}

/** A set's picture if it has been worked out already. */
export const knownSetPicture = (set: DecorSetId): TilePicture | null =>
  pictures.get(`set ${set}`) ?? null;

/** The picture for a set's tile: the uncut flake's edge wearing every part of it. */
export function setPicture(set: DecorSetId): TilePicture {
  const key = `set ${set}`;
  const known = pictures.get(key);
  if (known) return known;
  const { history } = dress(newHistory(6), set);
  const { span, inset } = DECORATE.sets.views[set];
  const picture = framed(history.plan, currentPaper(history), span, inset);
  pictures.set(key, picture);
  return picture;
}

/** A square of the open flake, `span` a side, its middle `inset` in from the middle of a side. */
function framed(plan: FoldPlan, paper: Region, span: number, inset: number): TilePicture {
  // The end of the wedge's stretch of rim that is nearer the centre is the middle of a side of
  // the flake: turned to point straight up, the side runs level across the picture.
  const a = plan.wedge[1]!;
  const b = plan.wedge[plan.wedge.length - 1]!;
  const mid = hypot(a[0], a[1]) <= hypot(b[0], b[1]) ? a : b;
  const spin = Math.PI / 2 - Math.atan2(mid[1], mid[0]);
  const up = hypot(mid[0], mid[1]) - inset;
  return {
    d: layersPath(plan, paper, spin, DECORATE.tile.decimals),
    viewBox: `${-span / 2} ${-up - span / 2} ${span} ${span}`,
  };
}
