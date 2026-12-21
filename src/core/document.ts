// The document: a fold order and the list of cuts made on it, stored as
// sources (what the user did) rather than as paper. Replaying the sources from
// the uncut sheet gives the same paper every time, on every device.
//
// Sources are quantised when they are created: coordinates and sizes to
// 1/16384, angles to 1/4096 of a turn, stretch and density to 1/256. A
// removal is always computed from the quantised source, so a document, its
// saved copy and its share link all replay to the identical paper.

import { applyCut, kerfRegion, outlineRegion, sheetRegion, type Region } from './paper.ts';
import { patternRegion, type Patch, type PatternSpec } from './patterns.ts';
import { placeStamp, type StampPlacement } from './stamps.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';

export type CutSource =
  | { tool: 'scissors'; closed: boolean; points: Vec2[]; keep: 0 | 1 } // the fitted path, ends already carried
  | { tool: 'stamp'; placement: StampPlacement; keep: 0 | 1 }
  | { tool: 'pattern'; spec: PatternSpec; keep: 0 };

export interface FlakeDocument {
  version: 1;
  n: SymmetryOrder;
  cuts: CutSource[];
}

/** Steps per unit of the quantised values: the codec stores these integers. */
export const QUANT = {
  /** Coordinates and sizes, in steps per paper unit. */
  length: 16384,
  /** Angles, in steps per full turn. */
  turn: 4096,
  /** Stretch and density, in steps per 1. */
  ratio: 256,
} as const;

const TAU = Math.PI * 2;

/** `+ 0` turns -0 into 0, so a quantised value always compares equal to itself. */
const snap = (v: number, steps: number): number => Math.round(v * steps) / steps + 0;
const length = (v: number): number => snap(v, QUANT.length);
const ratio = (v: number): number => snap(v, QUANT.ratio);
/** An angle in radians, rounded to a whole step of a turn and wrapped into [0, 2π). */
const angle = (v: number): number => {
  const steps = Math.round((v / TAU) * QUANT.turn);
  const wrapped = ((steps % QUANT.turn) + QUANT.turn) % QUANT.turn;
  return (wrapped / QUANT.turn) * TAU;
};

const quantisePatch = (p: Patch): Patch => ({
  shape: p.shape,
  x: length(p.x),
  y: length(p.y),
  size: length(p.size),
});

/** Round a source to the grid the share link stores. Quantising twice changes nothing. */
export function quantise(source: CutSource): CutSource {
  switch (source.tool) {
    case 'scissors':
      return {
        tool: 'scissors',
        closed: source.closed,
        points: source.points.map((p): Vec2 => [length(p[0]), length(p[1])]),
        keep: source.keep,
      };
    case 'stamp': {
      const p = source.placement;
      return {
        tool: 'stamp',
        placement: {
          stamp: p.stamp,
          x: length(p.x),
          y: length(p.y),
          size: length(p.size),
          stretch: ratio(p.stretch),
          rotation: angle(p.rotation),
        },
        keep: source.keep,
      };
    }
    case 'pattern': {
      const s = source.spec;
      return {
        tool: 'pattern',
        spec: {
          motif: s.motif,
          density: ratio(s.density),
          angle: angle(s.angle),
          patches: s.patches.map(quantisePatch),
        },
        keep: 0,
      };
    }
  }
}

/** The shape a source takes away from `paperBefore`, computed from the quantised source. */
export function removalOf(source: CutSource, paperBefore: Region): Region {
  const q = quantise(source);
  switch (q.tool) {
    case 'scissors':
      return q.closed ? outlineRegion([q.points]) : kerfRegion(q.points);
    case 'stamp':
      return outlineRegion([placeStamp(q.placement)]);
    case 'pattern':
      return patternRegion(paperBefore, q.spec);
  }
}

/**
 * Replay a document from the uncut sheet. `papers[i]` is the paper after i
 * cuts, so `papers[0]` is the sheet. A cut that changes nothing leaves the
 * paper as it was and stays in the list.
 */
export function replayDocument(doc: FlakeDocument): { plan: FoldPlan; papers: Region[] } {
  const plan = foldPlan(doc.n);
  const papers: Region[] = [sheetRegion(plan)];
  for (const source of doc.cuts) {
    const before = papers[papers.length - 1]!;
    const outcome = applyCut(plan, before, removalOf(source, before), { keep: source.keep });
    papers.push(outcome.paper);
  }
  return { plan, papers };
}
