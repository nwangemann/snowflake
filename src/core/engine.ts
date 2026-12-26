// The engine: what turns a list of cuts into paper. A document's `version` is the version of the
// engine that makes its paper, and `engineFor` is the one place that turns the number into code.
//
// AN ENGINE IS FROZEN ONCE SNOWFLAKES MADE WITH IT ARE OUT. The same cuts must give the same paper
// for good, point for point, so nothing an engine reaches may change what it makes: a fix or a
// better clean-up is a new engine beside this one, under the next number. ADR 0009 lists what
// engine 1 is made of, and how a second is added.
//
// `document.ts` imports this file, so this file, and whatever an engine is made of, may import
// types from there and nothing else.

import { decorate } from './decor.ts';
import type { CutSource } from './document.ts';
import {
  applyCut,
  kerfRegion,
  outlineRegion,
  sheetRegion,
  type CutOptions,
  type CutOutcome,
  type Region,
} from './paper.ts';
import { patternRegion } from './patterns.ts';
import { placeStamp } from './stamps.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder } from './symmetry.ts';

/** Every engine there is. A document of any other version is refused. */
export type EngineVersion = 1;

/** The engine a new sheet is cut with. A document keeps the version it began with. */
export const NEW_SHEET_VERSION: EngineVersion = 1;

export interface Engine {
  /** The fold, with the wedge that is cut. */
  foldPlan: (n: SymmetryOrder) => FoldPlan;
  /** The uncut wedge as paper. */
  sheetRegion: (plan: FoldPlan) => Region;
  /** The shape a source, quantized already, takes away from the paper before it. */
  removalOf: (source: CutSource, paperBefore: Region, plan: FoldPlan) => Region;
  /** Takes a shape away from the paper, cleans up and keeps one piece. */
  applyCut: (plan: FoldPlan, paper: Region, removal: Region, options?: CutOptions) => CutOutcome;
}

/**
 * What a decoration's holes left of the paper when it was tried on a copy, by the holes: that is
 * the cut itself, so it is not worked out a second time. It changes how long a cut takes and never
 * what it gives.
 */
const TRIED = new WeakMap<Region, { plan: FoldPlan; paper: Region; outcome: CutOutcome }>();

const ENGINES: Readonly<Record<EngineVersion, Engine>> = {
  1: {
    foldPlan,
    sheetRegion,
    removalOf: (source, paperBefore, plan) => {
      switch (source.tool) {
        case 'scissors':
          return source.closed ? outlineRegion([source.points]) : kerfRegion(source.points);
        case 'stamp':
          return outlineRegion([placeStamp(source.placement)]);
        case 'pattern':
          return patternRegion(paperBefore, source.spec);
        case 'decor': {
          const { removal, tried } = decorate(plan, paperBefore, source.spec);
          if (tried) TRIED.set(removal, { plan, paper: paperBefore, outcome: tried });
          return removal;
        }
      }
    },
    applyCut: (plan, paper, removal, options = {}) => {
      const had = TRIED.get(removal);
      if (had?.plan === plan && had.paper === paper && !options.keep && !options.quick)
        return had.outcome;
      return applyCut(plan, paper, removal, options);
    },
  },
};

/** True for a version this release has an engine for. */
export const isEngineVersion = (version: unknown): version is EngineVersion =>
  typeof version === 'number' && Object.hasOwn(ENGINES, version);

/** True for a version later than any this release knows: the work of a newer release. */
export const isNewerVersion = (version: unknown): boolean =>
  Number.isSafeInteger(version) &&
  (version as number) > Math.max(...Object.keys(ENGINES).map(Number));

/** The engine that makes a document's paper. Throws for a version there is none for. */
export function engineFor(version: EngineVersion): Engine {
  if (!isEngineVersion(version)) throw new RangeError(`no engine for version ${String(version)}`);
  return ENGINES[version];
}
