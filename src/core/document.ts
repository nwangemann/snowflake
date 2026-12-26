// The document: a fold order and the list of cuts made on it, stored as
// sources (what the user did) rather than as paper. Replaying the sources from
// the uncut sheet gives the same paper every time, on every device.
//
// Sources are quantized when they are created: coordinates and sizes to
// 1/16384, angles to 1/4096 of a turn, stretch and density to 1/256. A
// removal is always computed from the quantized source, so a document, its
// saved copy and its share link all replay to the identical paper.
//
// A document read from outside (the saved work, a share link) goes through
// `validateDocument` first, which checks every field and returns it quantized.
// Patch and stamp sizes, stamp stretch and a decoration's depth and patches
// must lie within `FORMAT_LIMITS`, the format's own table of plain numbers and
// never the tools' ranges, whatever other limits apply.
//
// A decoration is stored as what was asked for (style, where, amount, depth,
// and for a row of a stamp which stamp, by its name in the stamp list),
// never as its holes and never as the amount and depth the guards eased it to:
// the holes are worked out again from the paper before it at every replay.

import {
  DECOR_LATTICES,
  DECOR_STYLE,
  DECOR_STYLES,
  takesLattice,
  takesStamp,
  type DecorSpec,
  type DecorStyle,
} from './decor.ts';
import { engineFor, isEngineVersion, NEW_SHEET_VERSION, type EngineVersion } from './engine.ts';
import type { Region } from './paper.ts';
import { FORMAT_LIMITS } from './formatLimits.ts';
import { MOTIFS, patternPlaces, type Patch, type PatternSpec } from './patterns.ts';
import { STAMP_IDS, type StampPlacement } from './stamps.ts';
import type { FoldPlan, SymmetryOrder, Vec2 } from './symmetry.ts';
import { tangleOf, type Tangle } from './tangle.ts';

export type CutSource =
  | { tool: 'scissors'; closed: boolean; points: Vec2[]; keep: 0 | 1 } // the fitted path, ends already carried
  | { tool: 'stamp'; placement: StampPlacement; keep: 0 | 1 }
  | { tool: 'pattern'; spec: PatternSpec; keep: 0 }
  | { tool: 'decor'; spec: DecorSpec; keep: 0 }; // what was asked for; the holes come from the paper

export interface FlakeDocument {
  /** The engine that makes its paper (`engine.ts`): kept for good, whatever is cut later. */
  version: EngineVersion;
  n: SymmetryOrder;
  cuts: CutSource[];
}

/** Steps per unit of the quantized values: the codec stores these integers. */
export const QUANT = {
  /** Coordinates and sizes, in steps per paper unit. */
  length: 16384,
  /** Angles, in steps per full turn. */
  turn: 4096,
  /** Stretch and density, in steps per 1. */
  ratio: 256,
} as const;

const TAU = Math.PI * 2;

/** `+ 0` turns -0 into 0, so a quantized value always compares equal to itself. */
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

/** Round a source to the grid the share link stores. Quantizing twice changes nothing. */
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
 * The shape a source takes away from `paperBefore`, computed from the quantized source. A
 * pattern and a decoration are worked out from the paper; a decoration needs the fold as well.
 * It uses the engine of a new sheet. A caller that works on an open document must be given that
 * document's engine before there is a second one (ADR 0009).
 */
export function removalOf(source: CutSource, paperBefore: Region, plan: FoldPlan): Region {
  return engineFor(NEW_SHEET_VERSION).removalOf(quantise(source), paperBefore, plan);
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

/**
 * Starts a replay of a document from the uncut sheet, cut by cut (see `ReplaySteps`), with the
 * document's own engine. Throws for a version there is no engine for.
 */
export function replaySteps(doc: FlakeDocument): ReplaySteps {
  const engine = engineFor(doc.version);
  const plan = engine.foldPlan(doc.n);
  const papers: Region[] = [engine.sheetRegion(plan)];
  return {
    plan,
    papers,
    total: doc.cuts.length,
    step: () => {
      const source = doc.cuts[papers.length - 1];
      if (!source) return false;
      const before = papers[papers.length - 1]!;
      const removal = engine.removalOf(quantise(source), before, plan);
      const outcome = engine.applyCut(plan, before, removal, { keep: source.keep });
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
  /** Largest magnitude of a quantized integer (a length or a stretch in steps). */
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
 * - A scissors line that is tangled costs far more, in three ways (`tangle.ts`). `crossed`: each
 *   crossing leaves a small hole, and the clean-up holds every hole against those near it; the
 *   crossings in a cell, squared and summed over the cells. An open line is cut as a gap with two
 *   edges, so its crossings count `gap` times. `beside`: the stretches of the line in a cell,
 *   likewise. `across`: the points at the heights each stretch spans, since the library passes
 *   every stretch at every height; a comb of tall teeth is dear with no two of them near. `cell`
 *   is in steps of the grid: 0.006, the reach of the clean-up.
 *   What `free` holds weighs nothing, so a line with a few loops weighs what a plain one does.
 *   Past it a unit is `per` of the sum for a small sum, and the weight doubles at `long`: one cut
 *   is one step that nothing can interrupt, so a long one weighs more than its time.
 *   The margins, one line in a link: `crossed` up to 8,800 (4,400 open), `beside` 149,000 and
 *   `across` 156,000. Half a minute of scribbling by hand comes to 3,600, 55,000 and 55,000 (or
 *   145,000 zoomed in ten times). The lightest lines found to hold a page well over three seconds
 *   at a fourth of a laptop's speed come to 7,400 (open, over a pattern), 310,000 and 400,000.
 *   The dearest that weighs less than a link holds, of some 12,000 lines tried, takes 0.9 s in
 *   Node on a laptop, and about three seconds in a page so slowed.
 * - A decoration is worked out from the whole paper, whatever was asked, and takes about as long
 *   as the paper has corners. How many a stamp or a pattern can leave is bounded by the room for
 *   its holes; how many a line can is not, so the lines before it are counted (`points`): each
 *   point is a corner, and up to `most` when it stands nearer than `near` grid steps to the one
 *   before it, which is `near / step` of them. Past `decorated.free` the weight grows as a
 *   tangle's does, for every decoration that follows: a link holds none after some 6,500. The
 *   dearest decoration found in one takes a second in Node, and under three in a page so slowed.
 *   A hundred strokes of a hand come to 3,000 to
 *   5,000, half a minute of scribbling to 1,200, and to 2,800 zoomed in as far as it goes.
 *   `all` weighs a link's own count past 24,000: every later cut goes over all of them.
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
  tangle: {
    cell: 96,
    gap: 2,
    crossed: { free: 64, per: 40, long: 500 },
    beside: { free: 10_000, per: 1000, long: 5000 },
    across: { free: 130_000, per: 50, long: 4000 },
  },
  decoration: 100,
  stamps: 200,
  points: {
    near: 48,
    most: 4,
    all: { free: 24_000, per: 4 },
    decorated: { free: 5000, per: 1, long: 1000 },
  },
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

/** What one sum of a line's tangle weighs, by its row in `WORK.tangle`. */
function weighed(sum: number, row: { free: number; per: number; long: number }): number {
  const past = Math.max(0, sum - row.free);
  return (past / row.per) * (1 + past / row.long);
}

/**
 * What a scissors line weighs for its tangle, over the weight of a plain cut. The count stops
 * as soon as it is past `most`, so a very tangled line takes no longer to weigh than one at it.
 */
function workOfTangle(points: readonly Vec2[], closed: boolean, most: number): number {
  const { cell, gap, crossed, beside, across } = WORK.tangle;
  const steps = points.map((p): Vec2 => [
    Math.round(p[0] * QUANT.length),
    Math.round(p[1] * QUANT.length),
  ]);
  const weight = (sum: Tangle): number =>
    Math.floor(
      weighed(sum.crossed * (closed ? 1 : gap), crossed) +
        weighed(sum.beside, beside) +
        weighed(sum.across, across),
    );
  return weight(tangleOf(steps, closed, cell, (sum) => weight(sum) > most));
}

/**
 * The work of replaying one cut, a whole number of `WORK`'s units. A tangled line that weighs
 * more than `most` is not counted to its end: the answer is then some number above `most`.
 */
export function workOfCut(source: CutSource, most: number = SHARE_LIMITS.work): number {
  switch (source.tool) {
    case 'scissors':
      return WORK.cut + workOfTangle(source.points, source.closed, most);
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

/**
 * How many corners a line counts for under a decoration: one for each point, and up to `most` for
 * one that stands nearer to the point before it than `near`, since the clean-up's lines round
 * corners that near cross each other.
 */
export function cornersOf(line: readonly Vec2[]): number {
  const { near, most } = WORK.points;
  let corners = 0;
  for (let i = 0; i < line.length; i++) {
    const p = line[i]!;
    const q = line[i === 0 ? line.length - 1 : i - 1]!;
    const dx = Math.round(p[0] * QUANT.length) - Math.round(q[0] * QUANT.length);
    const dy = Math.round(p[1] * QUANT.length) - Math.round(q[1] * QUANT.length);
    const step = Math.max(1, Math.abs(dx), Math.abs(dy));
    corners += Math.min(most, Math.max(1, Math.floor(near / step)));
  }
  return corners;
}

/**
 * The work of replaying these cuts: what a link's `work` limit is held against. The count stops
 * once it is past `most`, and the answer is then some number above it.
 */
export function workOf(cuts: readonly CutSource[], most: number = SHARE_LIMITS.work): number {
  const { all, decorated } = WORK.points;
  let work = 0;
  let points = 0;
  for (const source of cuts) {
    if (source.tool === 'decor') work += Math.floor(weighed(points, decorated));
    if (source.tool === 'scissors') {
      const before = points;
      points += cornersOf(source.points);
      work += Math.floor((Math.max(points, all.free) - Math.max(before, all.free)) / all.per);
    }
    if (work <= most) work += workOfCut(source, most - work);
    if (work > most) break;
  }
  return work;
}

/**
 * The depths a style is offered at (`DECOR_STYLE`), on the length grid: the first step at or above
 * its least, the last at or below its greatest. This is the tools' range, for sliders and for
 * whatever picks a depth; what a document may hold is `FORMAT_LIMITS.decor`.
 */
export function depthSteps(style: DecorStyle): readonly [number, number] {
  const [least, greatest] = DECOR_STYLE[style].depth;
  return [Math.ceil(least * QUANT.length), Math.floor(greatest * QUANT.length)];
}

/** The orders a document may be folded to. */
const ORDERS: readonly number[] = [3, 4, 5, 6, 8, 12] satisfies SymmetryOrder[];

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null;
const isKeep = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A length (or stretch) whose quantized step count stays within the limit. */
const inSteps = (v: unknown, steps: number, limits: DocumentLimits): v is number =>
  finite(v) && Math.abs(Math.round(v * steps)) <= limits.steps;

/** A value whose quantized step count lies within `range` (both ends included). */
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
    inRange(v.size, QUANT.length, FORMAT_LIMITS.patchSize)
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
        inRange(p.size, QUANT.length, FORMAT_LIMITS.stampSize) &&
        inRange(p.stretch, QUANT.ratio, FORMAT_LIMITS.stampStretch) &&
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
        (FORMAT_LIMITS.decor[style].places as readonly unknown[]).includes(s.where) &&
        finite(s.amount) &&
        s.amount >= 0 &&
        s.amount <= 1 &&
        inRange(s.depth, QUANT.length, FORMAT_LIMITS.decor[style].depth) &&
        // Only a style that stands on a lattice may name one.
        (s.lattice === undefined ||
          (takesLattice(style) && (DECOR_LATTICES as readonly unknown[]).includes(s.lattice))) &&
        // Only a row of a stamp may name a stamp, and only one of the list.
        (s.stamp === undefined ||
          (takesStamp(style) && (STAMP_IDS as readonly unknown[]).includes(s.stamp))) &&
        Array.isArray(patches) &&
        patches.length <= FORMAT_LIMITS.decorPatches[1] &&
        patches.every((p) => isPatch(p, limits))
      );
    }
    default:
      return false;
  }
}

/**
 * Checks a list of cut sources read from outside (storage, a link) and returns
 * it quantized, or null when anything is missing, of the wrong kind or past the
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
  if (limits.work < Infinity && workOf(cuts, limits.work) > limits.work) return null;
  return cuts;
}

/**
 * Checks a document read from outside (storage, a link) and returns it
 * quantized, or null when it is malformed, past the limits or of a version there
 * is no engine for. A document that passes replays without reading anything it
 * does not have.
 */
export function validateDocument(
  value: unknown,
  limits: DocumentLimits = NO_LIMITS,
): FlakeDocument | null {
  if (!isObject(value) || !isEngineVersion(value.version)) return null;
  if (!ORDERS.includes(value.n as number)) return null;
  const cuts = validateCuts(value.cuts, limits);
  return cuts ? { version: value.version, n: value.n as SymmetryOrder, cuts } : null;
}
