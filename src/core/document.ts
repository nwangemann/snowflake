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
// Patch and stamp sizes and stamp stretch must lie within `SOURCE_LIMITS`, the
// tools' own ranges, whatever other limits apply.

import { applyCut, kerfRegion, outlineRegion, sheetRegion, type Region } from './paper.ts';
import { MOTIFS, PATTERN, patternRegion, type Patch, type PatternSpec } from './patterns.ts';
import { STAMP_IDS, STAMP_LIMITS, placeStamp, type StampPlacement } from './stamps.ts';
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
      const outcome = applyCut(plan, before, removalOf(source, before), { keep: source.keep });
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
}

/** No limit beyond a well-formed document: the app's own undo is unlimited. */
export const NO_LIMITS: DocumentLimits = {
  cuts: Infinity,
  points: Infinity,
  patches: Infinity,
  steps: Infinity,
};

/** What a share link may hold (S3.3); `steps` keeps every stored integer within 32 bits. */
export const SHARE_LIMITS: DocumentLimits = {
  cuts: 400,
  points: 4000,
  patches: 64,
  steps: 2 ** 31 - 1,
};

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
  return (value as CutSource[]).map(quantise);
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
