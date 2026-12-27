// Reading the sheet: what Surprise knows of a paper before it builds anything. The document
// says what the sheet started as, which kind each of its cuts is (as Surprise names them), the
// stamps it has and how many cuts are in its rim; the starting sheet, measured once per order and
// shape, is what every share is a share of.

import {
  calmMap,
  cutCentre,
  outlineReach,
  paperOutline,
  rimLength as rimKept,
  type CalmMap,
} from '../calm.ts';
import { DECOR_STYLE, type DecorSpec } from '../decor.ts';
import type { CutSource, FlakeDocument } from '../document.ts';
import { removalOf, replayDocument } from '../document.ts';
import { hypot } from '../geom/vec.ts';
import { applyCut, containsPoint, regionArea, sheetRegion } from '../paper.ts';
import type { Region } from '../paper.ts';
import { shapeSource, sheetRim, startingShape, type StartingShape } from '../shapes.ts';
import type { StampId, StampPlacement } from '../stamps.ts';
import type { FoldPlan, Vec2 } from '../symmetry.ts';
import { rowStep, surprisePalette, type Palette } from './palette.ts';
import { SURPRISE, SURPRISE_KINDS, type Random, type SurpriseKind } from './table.ts';

/** What the chooser may know beyond the paper: the document the paper was cut from. */
export interface SurpriseContext {
  readonly doc: FlakeDocument;
  /**
   * The paper after 0, 1, … of the document's cuts, as a history keeps them. They say what a cut
   * did to the rim; without them the document is replayed when that has to be known.
   */
  readonly papers?: readonly Region[];
  /**
   * A clock in milliseconds (`performance.now` in the app). With one, a choice that has a
   * candidate builds no more once only the time for the full cut is left of
   * `SURPRISE.budgetMs`, and takes the best it has; without one it builds them all, and the same
   * random source always gives the same cut.
   */
  readonly now?: () => number;
}

/** The cuts made on a sheet after its starting shape. */
export const madeOn = (doc: FlakeDocument, shape: StartingShape): CutSource[] =>
  doc.cuts.slice(shape === 'plain' ? 0 : 1);

/**
 * The calm map Surprise aims by. With a document it knows what the sheet started as (a round or
 * pointed sheet's rim is not a cut edge) and where the last cuts of any tool were made; without
 * one the sheet is taken as plain and nothing as recent.
 */
export function surpriseMap(
  plan: FoldPlan,
  paper: Region,
  context?: SurpriseContext,
): { map: CalmMap; shape: StartingShape } {
  const shape = context ? startingShape(context.doc) : 'plain';
  const made = context ? madeOn(context.doc, shape) : [];
  // A decoration has no middle to be recent about: the last cuts that have one count.
  const recent = made
    .map(cutCentre)
    .filter((c) => c !== null)
    .slice(-SURPRISE.recentCuts);
  return { map: calmMap(plan, paper, shape, recent, SURPRISE.calm), shape };
}

/** What the sheet already has, read from its document: what the next cut should differ from. */
export interface Style {
  palette: Palette;
  /** The kind of the sheet's last cut, if it is one Surprise makes. */
  lastKind: SurpriseKind | null;
  /** How many cuts of each kind the sheet has. */
  counts: Record<SurpriseKind, number>;
  /** The stamp cut last, and the size each stamp was last cut at. */
  lastStamp: StampId | null;
  sizes: ReadonlyMap<StampId, number>;
  /** The stamps cut clear of the sheet's edges, oldest first: what a row may carry on from. */
  stamps: readonly StampPlacement[];
  /** How many cuts the sheet has in its rim: trims, a bay, stamps hung on the rim, an edge treatment. */
  rimCuts: number;
  /** The decorations it wears. */
  worn: readonly DecorSpec[];
}

/** True when a stamp of `size` is neither clearly larger nor clearly smaller than its last use. */
export function likeLast(style: Style, stamp: StampId, size: number): boolean {
  const last = style.sizes.get(stamp);
  const { resize } = SURPRISE.palette;
  return last !== undefined && size < last * resize && size > last / resize;
}

/** How far a point lies outside fold edge A. */
const pastA = (p: Vec2): number => -p[1];

/** True when a stamp is one step of a row on from one of `earlier`, the same stamp at its size. */
function carriesOn(placement: StampPlacement, earlier: readonly StampPlacement[]): boolean {
  const { same } = SURPRISE.row;
  const step = rowStep(placement.stamp, placement.size);
  return earlier.some(
    (from) =>
      from.stamp === placement.stamp &&
      Math.abs(from.size - placement.size) < same &&
      Math.abs(hypot(from.x - placement.x, from.y - placement.y) - step) < same,
  );
}

/** How far a point lies from the sheet's rim, along its ray from the center. */
function offRim(plan: FoldPlan, shape: StartingShape, at: Vec2): number {
  const angle = Math.min(plan.omega, Math.max(0, Math.atan2(at[1], at[0])));
  return Math.abs(hypot(at[0], at[1]) - sheetRim(plan, shape)(angle));
}

/** True when a cut of this kind is in the sheet's rim: a trim, a bay, an edging, a stamp hung on it. */
export function cutsRim(
  plan: FoldPlan,
  shape: StartingShape,
  source: CutSource,
  kind: SurpriseKind | null,
): boolean {
  if (kind === 'trim' || kind === 'bay' || kind === 'edging') return true;
  if (kind !== 'edge' || source.tool !== 'stamp') return false;
  return offRim(plan, shape, [source.placement.x, source.placement.y]) < SURPRISE.palette.onEdge;
}

/**
 * True when a cut took a piece of the sheet's rim that reads as one: at least as long as the
 * smallest notch Surprise makes is deep. A stroke that misses the rim takes none, one that only
 * touches it a hair, and its clean-up shifts the rim by less than that.
 */
function tookRim(plan: FoldPlan, shape: StartingShape, before: Region, after: Region): boolean {
  if (after === before) return false;
  const kept = (paper: Region): number =>
    rimKept(paperOutline(plan, paper, shape, SURPRISE.calm.onSheet));
  return kept(before) - kept(after) >= SURPRISE.notchFloor;
}

/** True when a cut took the paper round the center, which was there before it. */
function tookCenter(plan: FoldPlan, before: Region, after: Region): boolean {
  const { tip } = SURPRISE.center;
  const at: Vec2 = [tip * Math.cos(plan.omega / 2), tip * Math.sin(plan.omega / 2)];
  return containsPoint(before, at) && !containsPoint(after, at);
}

/** What an open stroke that is no notch did to the paper: a trim, a bay, an open center, or none. */
export type OpenStroke = 'trim' | 'bay' | 'center' | null;

/** Reads that from the paper before and after it: a bay takes more than any other cut may, and an open center leaves the rim whole. */
export function openStroke(
  plan: FoldPlan,
  shape: StartingShape,
  before: Region,
  after: Region,
): OpenStroke {
  if (!tookRim(plan, shape, before, after))
    return tookCenter(plan, before, after) ? 'center' : null;
  const share = (regionArea(before) - regionArea(after)) / startingSheet(plan, shape).area;
  return share > SURPRISE.share[1] ? 'bay' : 'trim';
}

/**
 * The share of the sheet its bays took, at most what one of Surprise's own may: a person who cut
 * most of the sheet away has not left it as far to go as a whole one.
 */
export function bayTaken(plan: FoldPlan, shape: StartingShape, context: SurpriseContext): number {
  const { cuts } = context.doc;
  let papers = context.papers;
  let taken = 0;
  for (let at = shape === 'plain' ? 0 : 1; at < cuts.length; at++) {
    const cut = cuts[at]!;
    if (cut.tool !== 'scissors' || cut.closed) continue;
    papers ??= replayDocument(context.doc).papers;
    const before = papers[at]!;
    const after = papers[at + 1]!;
    if (kindOf(plan, shape, cut, [], () => openStroke(plan, shape, before, after)) === 'bay')
      taken += (regionArea(before) - regionArea(after)) / startingSheet(plan, shape).area;
  }
  return Math.min(SURPRISE.bay.share[1], taken);
}

/** The kind a decoration is: by its shelf, and a border by whether it goes round windows alone. */
function decorKind({ style, where }: DecorSpec): SurpriseKind {
  const { shelf } = DECOR_STYLE[style];
  if (shelf === 'edges') return 'edging';
  if (shelf === 'fills') return 'fill';
  if (where !== 'windows') return 'border';
  return style === 'echo' ? 'echo' : 'beading';
}

/**
 * The kind of cut a stored source is, as Surprise names them; null for one it does not make: a
 * closed outline, or an open stroke that is no notch and leaves both the rim and the center whole. `earlier` holds the stamps cut clear of the edges before it; `didTo` says what the
 * cut did to the paper, and is asked only for an open stroke that is no notch.
 */
export function kindOf(
  plan: FoldPlan,
  shape: StartingShape,
  source: CutSource,
  earlier: readonly StampPlacement[],
  didTo: () => OpenStroke,
): SurpriseKind | null {
  const pastB = (p: Vec2): number => p[1] * Math.cos(plan.omega) - p[0] * Math.sin(plan.omega);
  if (source.tool === 'decor') return decorKind(source.spec);
  if (source.tool === 'pattern') return 'pattern';
  if (source.tool === 'stamp') {
    const at: Vec2 = [source.placement.x, source.placement.y];
    const off = Math.min(Math.abs(pastA(at)), Math.abs(pastB(at)), offRim(plan, shape, at));
    if (off < SURPRISE.palette.onEdge) return 'edge';
    return carriesOn(source.placement, earlier) ? 'row' : 'interior';
  }
  if (source.closed || source.points.length === 0) return null;
  // A notch starts and ends outside the same fold edge. Any other open stroke is a trim or a bay
  // if it cut the rim, an open center if it took the tip: its shape alone does not say, since a stroke from fold to fold frees either side.
  const first = source.points[0]!;
  const last = source.points[source.points.length - 1]!;
  const out = SURPRISE.overshoot / 2;
  const notch = [pastA, pastB].some((past) => past(first) > out && past(last) > out);
  if (notch) return 'notch';
  return didTo();
}

/** What the sheet already has: its palette, the kinds cut so far and the stamps' last sizes. */
export function styleOf(
  plan: FoldPlan,
  shape: StartingShape,
  context: SurpriseContext | undefined,
  random: Random,
): Style {
  const cuts = context ? madeOn(context.doc, shape) : [];
  const counts = Object.fromEntries(SURPRISE_KINDS.map((kind) => [kind, 0])) as Record<
    SurpriseKind,
    number
  >;
  const sizes = new Map<StampId, number>();
  const stamps: StampPlacement[] = [];
  let lastKind: SurpriseKind | null = null;
  let lastStamp: StampId | null = null;
  let rimCuts = 0;
  // The paper before and after each cut: the history's own, or replayed when there is none.
  let papers = context?.papers;
  const openStrokeAt = (index: number): OpenStroke => {
    if (!context) return null;
    papers ??= replayDocument(context.doc).papers;
    const at = context.doc.cuts.length - cuts.length + index;
    return openStroke(plan, shape, papers[at]!, papers[at + 1]!);
  };
  for (const [index, cut] of cuts.entries()) {
    lastKind = kindOf(plan, shape, cut, stamps, () => openStrokeAt(index));
    if (lastKind) counts[lastKind]++;
    if (cutsRim(plan, shape, cut, lastKind)) rimCuts++;
    if (cut.tool !== 'stamp') continue;
    lastStamp = cut.placement.stamp;
    sizes.set(lastStamp, cut.placement.size);
    if (lastKind !== 'edge') stamps.push(cut.placement);
  }
  return {
    palette: surprisePalette(cuts, random),
    lastKind,
    counts,
    lastStamp,
    sizes,
    stamps,
    rimCuts,
    worn: cuts.flatMap((cut) => (cut.tool === 'decor' ? [cut.spec] : [])),
  };
}

/** What the guards compare a paper with: the sheet it started as. */
export interface Sheet {
  area: number;
  /** The farthest point from the center. */
  reach: number;
  /** The length of its rim. */
  rim: number;
}

const sheets = new Map<string, Sheet>();

/** The starting sheet of this plan and shape, measured once and shared. */
export function startingSheet(plan: FoldPlan, shape: StartingShape): Sheet {
  const key = `${plan.n}:${shape}`;
  const known = sheets.get(key);
  if (known) return known;
  let paper = sheetRegion(plan);
  const source = shapeSource(plan.n, shape);
  if (source)
    paper = applyCut(plan, paper, removalOf(source, paper, plan), { keep: source.keep }).paper;
  const outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet);
  const sheet = { area: regionArea(paper), reach: outlineReach(outline), rim: rimKept(outline) };
  sheets.set(key, sheet);
  return sheet;
}
