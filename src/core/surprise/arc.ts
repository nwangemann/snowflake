// A sheet's arc: how far it is from its first cut to finished (`surpriseProgress`), and what
// that makes of the next cut (`surpriseStage`): the kinds' weights, the share of the sheet it
// takes, a patch's size and the fill, each blended from one stage's numbers into the next.

import { regionArea } from '../paper.ts';
import type { Region } from '../paper.ts';
import { startingShape } from '../shapes.ts';
import type { FoldPlan } from '../symmetry.ts';
import { KINDS } from './kinds.ts';
import { bayTaken, madeOn, startingSheet, type SurpriseContext } from './sheet.ts';
import {
  SURPRISE,
  SURPRISE_KINDS,
  type ShareRange,
  type Stage,
  type SurpriseKind,
} from './table.ts';

/** The stage at progress `p`: each number runs from one stage's into the next over the blend. */
export function surpriseStage(p: number): Stage {
  const { shape, detail, adorn, blend } = SURPRISE.arc;
  const toward = (until: number): number => Math.min(1, Math.max(0, (p - (until - blend)) / blend));
  const toDetail = toward(shape.until);
  const toAdorn = toward(detail.until);
  const mix = (a: number, b: number, c: number): number =>
    (a * (1 - toDetail) + b * toDetail) * (1 - toAdorn) + c * toAdorn;
  const pair = (key: 'share' | 'patch'): [number, number] => [
    mix(shape[key][0], detail[key][0], adorn[key][0]),
    mix(shape[key][1], detail[key][1], adorn[key][1]),
  ];
  const weights = {} as Record<SurpriseKind, number>;
  for (const kind of SURPRISE_KINDS) {
    const own = KINDS[kind].weights;
    weights[kind] = mix(own.shape, own.detail, own.adorn);
  }
  return {
    p,
    weights,
    share: pair('share'),
    patch: pair('patch'),
    fill: mix(shape.fill, detail.fill, adorn.fill),
    adorning: toAdorn >= 1,
  };
}

/** The cuts that bring a flake of this many points to the end of its arc. */
const arcCuts = (points: number): number =>
  SURPRISE.arc.cuts.findLast((from) => points >= from.points)!.count;

/**
 * How far a sheet is on its arc, 0 to 1: the larger of its cuts over its order's
 * `SURPRISE.arc.cuts` (every cut made on it after its starting shape, whoever made it) and the
 * paper taken over `SURPRISE.arc.taken` of the sheet. What a bay took is left out of the paper
 * taken: it is one cut toward the end, and the cuts after it have as far to go as on any sheet.
 */
export function surpriseProgress(plan: FoldPlan, paper: Region, context?: SurpriseContext): number {
  const shape = context ? startingShape(context.doc) : 'plain';
  const cuts = context ? madeOn(context.doc, shape).length : 0;
  const bay = context ? bayTaken(plan, shape, context) : 0;
  const taken = 1 - bay - regionArea(paper) / startingSheet(plan, shape).area;
  return Math.min(1, Math.max(cuts / arcCuts(plan.layers / 2), taken / SURPRISE.arc.taken, 0));
}

/** The share one cut is held to at a stage: no less than any stage's least, at most its own. */
export const heldTo = (stage: Stage): ShareRange => [SURPRISE.share[0], stage.share[1]];

/** The share a cut of this kind is held to: a bay has a range of its own at any stage. */
export const heldAs = (kind: SurpriseKind | null, range: ShareRange): ShareRange =>
  kind === 'bay' ? SURPRISE.bay.share : range;
