// The document: a fold order and the list of cuts made on it, stored as
// sources (what the user did) rather than as paper. Replaying the sources from
// the uncut sheet gives the same paper every time, on every device.
//
// Sources are quantised when they are created: coordinates and sizes to
// 1/16384, angles to 1/4096 of a turn, stretch and density to 1/256. A
// removal is always computed from the quantised source, so a document, its
// saved copy and its share link all replay to the identical paper.
//
// A document read from outside (the saved work, a share link) goes through
// `validateDocument` first, which checks every field and returns it quantised.
// Patch and stamp sizes, stamp stretch and a decoration's depth and patches
// must lie within `SOURCE_LIMITS`, the tools' own ranges, whatever other limits
// apply.
//
// A decoration is stored as what was asked for (style, where, amount, depth,
// and for a row of a stamp which stamp, by its name in the stamp list),
// never as its holes and never as the amount and depth the guards eased it to:
// the holes are worked out again from the paper before it at every replay.

import {
  DECOR_LATTICES,
  DECOR_STYLE,
  DECOR_STYLES,
  decorate,
  takesLattice,
  takesStamp,
  type DecorSpec,
  type DecorStyle,
} from './decor.ts';
import { applyCut, kerfRegion, outlineRegion, sheetRegion, type Region } from './paper.ts';
import {
  MOTIFS,
  PATTERN,
  patternPlaces,
  patternRegion,
  type Patch,
  type PatternSpec,
} from './patterns.ts';
import { STAMP_IDS, STAMP_LIMITS, placeStamp, type StampPlacement } from './stamps.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';

export type CutSource =
  | { tool: 'scissors'; closed: boolean; points: Vec2[]; keep: 0 | 1 } // the fitted path, ends already carried
  | { tool: 'stamp'; placement: StampPlacement; keep: 0 | 1 }
  | { tool: 'pattern'; spec: PatternSpec; keep: 0 }
  | { tool: 'decor'; spec: DecorSpec; keep: 0 }; // what was asked for; the holes come from the paper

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

const quantisePattern = (s: PatternSpec): PatternSpec => ({
  motif: s.motif,
  density: ratio(s.density),
  angle: angle(s.angle),
  patches: s.patches.map(quantisePatch),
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
    case 'pattern':
      return { tool: 'pattern', spec: quantisePattern(source.spec), keep: 0 };
    case 'decor': {
      const s = source.spec;
      return {
        tool: 'decor',
        spec: {
          style: s.style,
          where: s.where,
          amount: ratio(s.amount),
          depth: length(s.depth),
          // A style that stands on no lattice keeps none; one that does always names its own.
          ...(takesLattice(s.style) ? { lattice: s.lattice ?? DECOR_LATTICES[0] } : {}),
          // Likewise the stamp of a row of a stamp.
          ...(takesStamp(s.style) ? { stamp: s.stamp ?? STAMP_IDS[0] } : {}),
          patches: (s.patches ?? []).map(quantisePatch),
        },
        keep: 0,
      };
    }
  }
}

/**
 * The shape a source takes away from `paperBefore`, computed from the quantised source. A
 * pattern and a decoration are worked out from the paper; a decoration needs the fold as well.
 */
export function removalOf(source: CutSource, paperBefore: Region, plan: FoldPlan): Region {
  const q = quantise(source);
  switch (q.tool) {
    case 'scissors':
      return q.closed ? outlineRegion([q.points]) : kerfRegion(q.points);
    case 'stamp':
      return outlineRegion([placeStamp(q.placement)]);
    case 'pattern':
      return patternRegion(paperBefore, q.spec);
    case 'decor':
      return decorate(plan, paperBefore, q.spec).removal;
  }
}

/**
 * A replay that runs one cut at a time: `papers` grows by one paper at each `step()`, and
 * `step()` returns false once every cut has been replayed. A caller that must not block (a page
 * opening a link, a worker) runs a few steps and yields between them.
 */
export interface ReplaySteps {
  readonly plan: FoldPlan;
  /** The paper after 0, 1, … of the cuts replayed so far. */
  readonly papers: Region[];
  /** Cuts in the document. */
  readonly total: number;
  /** Replays the next cut; false when there was none left. */
  step: () => boolean;
}

/** Starts a replay of a document from the uncut sheet, cut by cut (see `ReplaySteps`). */
export function replaySteps(doc: FlakeDocument): ReplaySteps {
  const plan = foldPlan(doc.n);
  const papers: Region[] = [sheetRegion(plan)];
  return {
    plan,
    papers,
    total: doc.cuts.length,
    step: () => {
      const source = doc.cuts[papers.length - 1];
      if (!source) return false;
      const before = papers[papers.length - 1]!;
      const outcome = applyCut(plan, before, removalOf(source, before, plan), {
        keep: source.keep,
      });
      papers.push(outcome.paper);
      return true;
    },
  };
}

/**
 * Replay a document from the uncut sheet. `papers[i]` is the paper after i
 * cuts, so `papers[0]` is the sheet. A cut that changes nothing leaves the
 * paper as it was and stays in the list.
 */
export function replayDocument(doc: FlakeDocument): { plan: FoldPlan; papers: Region[] } {
  const replay = replaySteps(doc);
  while (replay.step());
  return { plan: replay.plan, papers: replay.papers };
}

/** Limits a document is checked against. The saved work has none; a share link has `SHARE_LIMITS`. */
export interface DocumentLimits {
  /** Cuts in the document. */
  cuts: number;
  /** Points in one scissors path. */
  points: number;
  /** Patches in one pattern. */
  patches: number;
  /** Largest magnitude of a quantised integer (a length or a stretch in steps). */
  steps: number;
  /** Decorations in the document. */
  decorations: number;
  /** The work of replaying every cut, in the units of `WORK`. */
  work: number;
}

/** No limit beyond a well-formed document: the app's own undo is unlimited. */
export const NO_LIMITS: DocumentLimits = {
  cuts: Infinity,
  points: Infinity,
  patches: Infinity,
  steps: Infinity,
  decorations: Infinity,
  work: Infinity,
};

/**
 * What a share link may hold; `steps` keeps every stored integer within 32 bits. `work` is the
 * cap on what opening the link costs, counted from the document alone (`workOf`), so a link
 * that holds too much is refused before anything is replayed. A LIMIT HERE CAN BE RAISED LATER
 * BUT NEVER LOWERED: a lower one would refuse links already sent.
 */
export const SHARE_LIMITS: DocumentLimits = {
  cuts: 400,
  points: 4000,
  patches: 64,
  steps: 2 ** 31 - 1,
  decorations: 24,
  work: 4000,
};

/**
 * What replaying a cut costs, in units of about a millisecond on a laptop: the weights a link's
 * `work` limit is counted with. They are measured, not exact, and lean high.
 * - A scissors or stamp cut costs the same wherever it is.
 * - A decoration is worked out from the whole paper, whatever was asked.
 * - A row of a stamp is a decoration whose holes have a stamp's many corners, and the cut after
 *   it is the dearer for them: it weighs twice the others.
 * - A pattern's work grows with the places of its lattice that its patches cover
 *   (`patternPlaces`): `made` for each place up to as many as cover the whole wedge, where a
 *   hole is built, tested and cut, and `tried` for every place, since one that makes no hole is
 *   built and tested all the same. Thin curved motifs cost several times the plain ones.
 * THE WEIGHTS ARE PART OF THE LINK FORMAT: one raised, or a new one above what it replaces,
 * would refuse links already sent. Lower them freely.
 */
export const WORK = {
  cut: 3,
  decoration: 100,
  stamps: 200,
  pattern: {
    dots: { made: 0.12, tried: 0.007 },
    honeycomb: { made: 0.12, tried: 0.007 },
    dashes: { made: 0.12, tried: 0.007 },
    chevrons: { made: 0.12, tried: 0.007 },
    diamonds: { made: 0.12, tried: 0.007 },
    stars: { made: 0.12, tried: 0.007 },
    spirals: { made: 1.25, tried: 0.05 },
    ripples: { made: 0.3, tried: 0.015 },
  } satisfies Record<PatternSpec['motif'], { made: number; tried: number }>,
} as const;

/** The work of replaying one cut, a whole number of `WORK`'s units. */
export function workOfCut(source: CutSource): number {
  switch (source.tool) {
    case 'scissors':
    case 'stamp':
      return WORK.cut;
    case 'decor':
      return takesStamp(source.spec.style) ? WORK.stamps : WORK.decoration;
    case 'pattern': {
      const spec = quantisePattern(source.spec);
      const { places, whole } = patternPlaces(spec);
      const { made, tried } = WORK.pattern[spec.motif];
      return WORK.cut + Math.ceil(made * Math.min(places, whole) + tried * places);
    }
  }
}

/** The work of replaying these cuts: what a link's `work` limit is held against. */
export function workOf(cuts: readonly CutSource[]): number {
  let work = 0;
  for (const source of cuts) work += workOfCut(source);
  return work;
}

/** A style's depths on the length grid: the first step at or above its least, the last at or below its greatest. */
export function depthSteps(style: DecorStyle): readonly [number, number] {
  const [least, greatest] = DECOR_STYLE[style].depth;
  return [Math.ceil(least * QUANT.length), Math.floor(greatest * QUANT.length)];
}

/**
 * Ranges every document must keep, saved work and links alike, in quantised
 * steps: the tools' own limits (`PATTERN`, `STAMP_LIMITS`) on the grid a
 * clamped value is quantised to. A pattern's work grows with its patch area,
 * so a patch past the pattern tool's largest would let a short link freeze or
 * crash the tab; nothing the tools make falls outside these ranges.
 */
export const SOURCE_LIMITS = {
  /** A patch's size (radius or half side), in length steps. */
  patchSize: [
    Math.round(PATTERN.minPatch * QUANT.length),
    Math.round(PATTERN.maxPatch * QUANT.length),
  ],
  /** A stamp's size, in length steps. */
  stampSize: [
    Math.round(STAMP_LIMITS.minSize * QUANT.length),
    Math.round(STAMP_LIMITS.maxSize * QUANT.length),
  ],
  /** A stamp's stretch, in ratio steps. */
  stampStretch: [
    Math.round(STAMP_LIMITS.minStretch * QUANT.ratio),
    Math.round(STAMP_LIMITS.maxStretch * QUANT.ratio),
  ],
  /** Patches a decoration is kept to; none means the whole sheet. */
  decorPatches: [0, 16],
} as const satisfies Record<string, readonly [number, number]>;

/** The orders a document may be folded to. */
const ORDERS: readonly number[] = [3, 4, 5, 6, 8, 12] satisfies SymmetryOrder[];

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null;
const isKeep = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A length (or stretch) whose quantised step count stays within the limit. */
const inSteps = (v: unknown, steps: number, limits: DocumentLimits): v is number =>
  finite(v) && Math.abs(Math.round(v * steps)) <= limits.steps;

/** A value whose quantised step count lies within `range` (both ends included). */
const inRange = (v: unknown, steps: number, range: readonly [number, number]): v is number => {
  if (!finite(v)) return false;
  const q = Math.round(v * steps);
  return q >= range[0] && q <= range[1];
};

function isPoint(v: unknown, limits: DocumentLimits): v is Vec2 {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    inSteps(v[0], QUANT.length, limits) &&
    inSteps(v[1], QUANT.length, limits)
  );
}

function isPatch(v: unknown, limits: DocumentLimits): v is Patch {
  return (
    isObject(v) &&
    (v.shape === 'circle' || v.shape === 'square') &&
    inSteps(v.x, QUANT.length, limits) &&
    inSteps(v.y, QUANT.length, limits) &&
    inRange(v.size, QUANT.length, SOURCE_LIMITS.patchSize)
  );
}

function isSource(v: unknown, limits: DocumentLimits): boolean {
  if (!isObject(v)) return false;
  switch (v.tool) {
    case 'scissors':
      return (
        typeof v.closed === 'boolean' &&
        isKeep(v.keep) &&
        Array.isArray(v.points) &&
        v.points.length >= 2 &&
        v.points.length <= limits.points &&
        v.points.every((p) => isPoint(p, limits))
      );
    case 'stamp': {
      const p = v.placement;
      return (
        isKeep(v.keep) &&
        isObject(p) &&
        (STAMP_IDS as readonly unknown[]).includes(p.stamp) &&
        inSteps(p.x, QUANT.length, limits) &&
        inSteps(p.y, QUANT.length, limits) &&
        inRange(p.size, QUANT.length, SOURCE_LIMITS.stampSize) &&
        inRange(p.stretch, QUANT.ratio, SOURCE_LIMITS.stampStretch) &&
        finite(p.rotation)
      );
    }
    case 'pattern': {
      const s = v.spec;
      return (
        v.keep === 0 &&
        isObject(s) &&
        (MOTIFS as readonly unknown[]).includes(s.motif) &&
        finite(s.density) &&
        s.density >= 0 &&
        s.density <= 1 &&
        finite(s.angle) &&
        Array.isArray(s.patches) &&
        s.patches.length <= limits.patches &&
        s.patches.every((p) => isPatch(p, limits))
      );
    }
    case 'decor': {
      const s = v.spec;
      if (v.keep !== 0 || !isObject(s)) return false;
      if (!(DECOR_STYLES as readonly unknown[]).includes(s.style)) return false;
      const style = s.style as DecorStyle;
      const patches = s.patches ?? [];
      return (
        (DECOR_STYLE[style].places as readonly unknown[]).includes(s.where) &&
        finite(s.amount) &&
        s.amount >= 0 &&
        s.amount <= 1 &&
        inRange(s.depth, QUANT.length, depthSteps(style)) &&
        // Only a style that stands on a lattice may name one.
        (s.lattice === undefined ||
          (takesLattice(style) && (DECOR_LATTICES as readonly unknown[]).includes(s.lattice))) &&
        // Only a row of a stamp may name a stamp, and only one of the list.
        (s.stamp === undefined ||
          (takesStamp(style) && (STAMP_IDS as readonly unknown[]).includes(s.stamp))) &&
        Array.isArray(patches) &&
        patches.length <= SOURCE_LIMITS.decorPatches[1] &&
        patches.every((p) => isPatch(p, limits))
      );
    }
    default:
      return false;
  }
}

/**
 * Checks a list of cut sources read from outside (storage, a link) and returns
 * it quantised, or null when anything is missing, of the wrong kind or past the
 * limits. Only the fields a source has are kept.
 */
export function validateCuts(
  value: unknown,
  limits: DocumentLimits = NO_LIMITS,
): CutSource[] | null {
  if (!Array.isArray(value) || value.length > limits.cuts) return null;
  if (!value.every((v) => isSource(v, limits))) return null;
  const cuts = (value as CutSource[]).map(quantise);
  if (limits.decorations < cuts.length) {
    let decorations = 0;
    for (const source of cuts) if (source.tool === 'decor') decorations++;
    if (decorations > limits.decorations) return null;
  }
  if (limits.work < Infinity && workOf(cuts) > limits.work) return null;
  return cuts;
}

/**
 * Checks a document read from outside (storage, a link) and returns it
 * quantised, or null when it is malformed or past the limits. A document that
 * passes replays without reading anything it does not have.
 */
export function validateDocument(
  value: unknown,
  limits: DocumentLimits = NO_LIMITS,
): FlakeDocument | null {
  if (!isObject(value) || value.version !== 1 || !ORDERS.includes(value.n as number)) return null;
  const cuts = validateCuts(value.cuts, limits);
  return cuts ? { version: 1, n: value.n as SymmetryOrder, cuts } : null;
}
