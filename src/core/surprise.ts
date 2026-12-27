// Surprise: one random cut that always changes the paper and never lets go of a fold. A pure
// chooser: it takes a random source (`Math.random` in the app, a seeded one in tests), builds
// up to `SURPRISE.candidates` candidates, drops those a guard refuses, scores the rest and returns
// one of the best, or says why there is none.
//
// Every candidate is aimed. The calm map (`calm.ts`) says how much room each part of the paper
// has; a few targets are drawn from the calmest part, and at each a kind of cut is built, sized so
// that it reaches over at most its stage's `fill` of the room and so leaves a bridge to the cuts
// round it: a stamp on the target, a stamp on the nearest fold edge or rim, a notch in the nearest
// fold edge, a trim across a rim corner near by, a pattern patch on the target, one of the sheet's
// stamps cut again one step beside itself (a row), or, late on a sheet, a decoration (`adorn.ts`).
//
// A sheet keeps to a palette: two stamps and one pattern motif, read from the document (the first
// ones cut on the sheet, whoever cut them; the rest drawn from a seed taken from its first cut), so
// a flake repeats a few shapes at different sizes. The kind of the sheet's last cut is not offered
// next, and a kind is offered less the more of it the sheet has.
//
// The guards (`GUARD`) keep a sheet a flake however often Surprise is tapped. They are shares of
// the starting sheet, not of what is left: what one cut takes, what falls loose with it, the paper
// left, the sheet's reach and rim, the join, and the bridge beside the cut. A round or pointed
// sheet is judged against itself.
//
// A sheet has an arc (`SURPRISE.arc`). Its progress runs from 0 to 1 with the cuts on it and the
// paper taken, through three stages that blend into each other: Shape (notches, trims, edge
// stamps, large stamps; a cut takes a few percent), Detail (smaller stamps, patches, rows) and
// Adorn (decorations, each taking very little). An adorning cut is cosmetic by rule: it leaves the
// reach as it is, and the rim too unless it is the one edge treatment, and drops nothing but itself.
// When nothing more fits, the answer is `'ready'`: the only answer besides a cut.
//
// Candidates that pass are scored (`SURPRISE.score`): how well the cut uses the calmest room, how
// new its kind and its stamp are to the sheet, and how evenly the cut edges would then lie
// between the center and the rim. Three things go before the score. While a sheet is being shaped
// and its rim is uncut, a cut in the rim goes before any other, so the silhouette leads. Once a
// sheet has a few cuts, a third of the way from center to rim that has no cut edge yet is cut
// first, and a third that already holds most of the sheet's cuts is left alone, even for the
// rim's sake. The rim is cut once at most.
//
// Some sheets open with a bay (`SURPRISE.bay`): one large cut between two arms, held to a share
// range of its own. It is the sheet's rim cut, and does not count in the paper taken.
// Some, with a bay or without, are opened in the middle by their second cut (`SURPRISE.center`).
//
// The parts, each a module in `surprise/`: `table` (the kinds' names and every number),
// `palette` (the sheet's stamps and motif, and what they measure), `sheet` (reading the document
// and the starting sheet), `kinds` (one entry a kind: its builder, when it fits, its weights),
// `adorn` (building the kinds that are decorations),
// `arc` (progress and the stage), `guards` (`GUARD` and the judging of one cut). This module is
// the choice itself, and the one the rest of the app imports from.

import { bandOf, cutCentre, cutSpread, mostRoom, pickTarget, type Outline } from './calm.ts';
import { EPS } from './constants.ts';
import { trueEdges, type TrueEdges } from './decor.ts';
import type { CutSource } from './document.ts';
import { toRings, type Region } from './paper.ts';
import { sheetRim } from './shapes.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';
import { heldAs, heldTo, surpriseProgress, surpriseStage } from './surprise/arc.ts';
import { finishingRange, groundOf, judge, opens, type Ground } from './surprise/guards.ts';
import {
  KINDS,
  drawKind,
  kindsAt,
  rowSpots,
  sub,
  takeAim,
  weightOf,
  type Aim,
  type Candidate,
  type Confirmed,
  type RowSpot,
} from './surprise/kinds.ts';
import {
  cutsRim,
  kindOf,
  likeLast,
  madeOn,
  styleOf,
  surpriseMap,
  type Style,
  type SurpriseContext,
} from './surprise/sheet.ts';
import {
  SURPRISE,
  SURPRISE_KINDS,
  type Random,
  type ShareRange,
  type Stage,
  type Surprise,
  type SurpriseKind,
} from './surprise/table.ts';

export { surpriseProgress, surpriseStage } from './surprise/arc.ts';
export { GUARD, surpriseRefusal } from './surprise/guards.ts';
export type { CutMeasure, Standing, SurpriseGuard } from './surprise/guards.ts';
export { surprisePalette, type Palette } from './surprise/palette.ts';
export { surpriseMap, type SurpriseContext } from './surprise/sheet.ts';
export { SURPRISE, SURPRISE_KINDS } from './surprise/table.ts';
export type { Random, ShareRange, Stage, Surprise, SurpriseKind } from './surprise/table.ts';

/** The corner at the end of the A edge or the B edge, with the points it joins. */
function corner(plan: FoldPlan, atA: boolean): { at: Vec2; edge: Vec2; rim: Vec2 } {
  const w = plan.wedge;
  const o = w[0]!;
  const a = w[1]!;
  const b = w[w.length - 1]!;
  return atA ? { at: a, edge: o, rim: b } : { at: b, edge: o, rim: a };
}

const lerp = (p: Vec2, q: Vec2, t: number): Vec2 => [
  p[0] + (q[0] - p[0]) * t,
  p[1] + (q[1] - p[1]) * t,
];

/**
 * How new a candidate is to the sheet, 0 to 1: its kind's weight against the heaviest kind's,
 * scaled down for the stamp used last and for a stamp near the size it was last cut at.
 */
function noveltyOf(style: Style, stage: Stage, cut: Surprise): number {
  let heaviest = 0;
  for (const kind of SURPRISE_KINDS)
    if (kind !== style.lastKind) heaviest = Math.max(heaviest, weightOf(style, stage, kind));
  let novelty = heaviest > EPS ? weightOf(style, stage, cut.kind) / heaviest : 0;
  // A row repeats its stamp and size on purpose.
  if (cut.source.tool === 'stamp' && cut.kind !== 'row') {
    const { stamp, size } = cut.source.placement;
    if (stamp === style.lastStamp) novelty *= SURPRISE.palette.repeat;
    if (likeLast(style, stamp, size)) novelty *= SURPRISE.palette.repeat;
  }
  return novelty;
}

/**
 * How evenly a paper's cut edges lie between the center and the rim, 0 to 1: the entropy of
 * their lengths over the bands, 1 when every band has the same length of cut edge.
 */
function evenness(lengths: readonly number[]): number {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total < EPS) return 1;
  let entropy = 0;
  for (const length of lengths) {
    if (length > EPS) entropy -= (length / total) * Math.log(length / total);
  }
  return entropy / Math.log(SURPRISE.bands);
}

/**
 * Why Surprise made no cut: the sheet has had its cuts. It is at its floor, or a search that ran
 * to its end found nothing that would add to it. A clock never gives this answer: it only ends a
 * search that already has a cut to offer.
 */
export type NoSurprise = 'ready';

/** A candidate every guard let through, with what its score is made of. */
interface Passed {
  cut: Surprise;
  /** Its source as text: two candidates with the same one are the same cut. */
  key: string;
  /** What it removes, when that was worked out to build it. */
  removal: Region | undefined;
  /** Works that out as the cut will be made, when `removal` is only a cheap first look. */
  confirm: (() => Confirmed) | undefined;
  /** True when it puts a cut edge in a band of the sheet that had none. */
  fills: boolean;
  /** True when its middle lies in the sheet's crowded band. */
  crowds: boolean;
  /** True when it cuts the rim of a sheet that is still being shaped and has no cut there. */
  shapes: boolean;
  /** The share of the sheet it takes. */
  share: number;
  room: number;
  novelty: number;
  even: number;
  score: number;
}

/**
 * One random cut for this paper, or why there is none. The sheet's place on its arc
 * (`surpriseProgress`, `surpriseStage`) sets the kinds' weights and the share a cut takes. A few
 * targets are drawn from the calm part of the paper (`surpriseMap`); candidates are built at them
 * in turn, each of a kind drawn by its weight on this sheet and sized to the room; those a guard
 * (`GUARD`) refuses are dropped, the rest scored, and one of the best is cut in full and judged
 * again. A cut smaller than the stage asks for is taken only when none of the stage's size
 * passes. The search goes on, through fresh targets and then the last sweep, until a cut passes
 * in full or the sweep is done: only then is the answer `'ready'`. `context` is the document the
 * paper came from (and a clock, if the choice is to keep to its time budget: once a candidate
 * has passed, no more are built once `SURPRISE.budgetMs` is up but for the `SURPRISE.fullMs` the
 * chosen cut needs; a search with none yet runs on);
 * `range`, when given, replaces the share of the sheet the arc would hold a cut to.
 */
export function chooseSurprise(
  plan: FoldPlan,
  paper: Region,
  random: Random,
  context?: SurpriseContext,
  range?: ShareRange,
): Surprise | NoSurprise {
  const started = context?.now?.();
  const after = (ms: number): boolean => started !== undefined && context!.now!() - started > ms;
  const late = (): boolean => after(SURPRISE.budgetMs);
  const { map, shape } = surpriseMap(plan, paper, context);
  const stage = surpriseStage(surpriseProgress(plan, paper, context));
  const held = range ?? heldTo(stage);
  const share = range ?? stage.share;
  const ground = groundOf(plan, paper, shape, map.outline, held, stage.adorning);
  // The smallest cut allowed would already pass the floor: no candidate is worth building.
  if (ground.before.left - finishingRange(held)[0] < SURPRISE.guards.floor) return 'ready';
  // A bay is judged by its own share range, every other cut by its stage's.
  const groundFor = (kind: SurpriseKind): Ground => ({ ...ground, range: heldAs(kind, held) });
  const style = styleOf(plan, shape, context, random);
  let most = 0;
  for (let k = 0; k < map.room.length; k++) if (map.on[k]) most = Math.max(most, map.room[k]!);
  const sheetArea = ground.sheet.area;
  const rows = rowSpots(paper, map, style, held, sheetArea, most);
  let followed: TrueEdges | undefined;
  const common = {
    plan,
    paper,
    edges: () => (followed ??= trueEdges(plan, paper)),
    asked: new Set<string>(),
    laid: new Map(),
    drawn: new Map(),
    map,
    shape,
    style,
    stage,
    share,
    sheetArea,
    least: finishingRange(held)[0],
    enough: (): boolean => enough(),
    rows,
  };
  const rim = sheetRim(plan, shape);
  const spreadOf = (outline: Outline): number[] =>
    cutSpread(outline, rim, plan.omega, SURPRISE.bands, SURPRISE.bandStep);
  // The bands with no cut edge yet, once the sheet has enough cuts for that to be a gap.
  const cuts = context ? madeOn(context.doc, shape) : [];
  const settled = cuts.length >= SURPRISE.bareAfter;
  const bare = settled ? spreadOf(map.outline).map((length) => length < EPS) : [];
  const band = (x: number, y: number): number => bandOf(x, y, rim, plan.omega, SURPRISE.bands);
  const inBare = (x: number, y: number): boolean => bare[band(x, y)] === true;
  // The band most of the sheet's cuts have their middles in, if one holds that many.
  const middles = Array.from({ length: SURPRISE.bands }, () => 0);
  for (const source of cuts) {
    const middle = cutCentre(source);
    if (middle) middles[band(...middle)]!++;
  }
  const crowded = settled ? middles.findIndex((n) => n >= cuts.length * SURPRISE.crowded) : -1;
  const offCrowd = (x: number, y: number): boolean => band(x, y) !== crowded;
  const crowds = (source: CutSource): boolean => {
    const middle = cutCentre(source);
    return middle !== null && !offCrowd(...middle);
  };
  // While the sheet is being shaped, its silhouette comes first: the rim is cut before the rest.
  const rimFirst = stage.p < SURPRISE.arc.shape.until && style.rimCuts === 0;
  const passed: Passed[] = [];
  // Out of time with a cut to offer: build no more. With none yet, the search runs to its end.
  const enough = (): boolean => passed.length > 0 && after(SURPRISE.budgetMs - SURPRISE.fullMs);
  // The sources a full cut was refused for: built again, they are not judged again.
  const spent = new Set<string>();
  /**
   * Builds one candidate of a kind at a target and keeps it if every guard lets it through. One
   * that is refused may have a lighter one to try instead.
   */
  const attempt = (aim: Aim, built: SurpriseKind, spot?: RowSpot): void => {
    let made = KINDS[built].build(spot ? { ...aim, rows: [spot] } : aim, random);
    while (made && !passes(aim, built, made) && !enough()) made = made.next?.() ?? null;
  };
  /** True when a guard lets this candidate through, or it is not wanted: nothing more to try. */
  const passes = (aim: Aim, built: SurpriseKind, made: Candidate): boolean => {
    // The cut is named as the sheet will remember it, so the next tap knows what it follows.
    const { cut } = made;
    // An open stroke Surprise builds is a notch in a fold edge, crosses the tip, or runs off the rim.
    const stroke = built === 'bay' || built === 'center' ? built : 'trim';
    cut.kind = kindOf(plan, shape, cut.source, style.stamps, () => stroke) ?? built;
    if (cut.kind === style.lastKind) return true;
    const key = JSON.stringify(cut.source);
    if (spent.has(key)) return false;
    const verdict = judge(
      groundFor(cut.kind),
      cut.source,
      KINDS[built].onPaper,
      true,
      made.removal,
    );
    if (verdict.refused) return false;
    const lengths = spreadOf(verdict.outline);
    passed.push({
      cut,
      key,
      removal: made.removal,
      confirm: made.confirm,
      fills: lengths.some((length, k) => bare[k] === true && length >= EPS),
      crowds: crowds(cut.source),
      shapes: rimFirst && cutsRim(plan, shape, cut.source, cut.kind),
      share: verdict.share,
      room: Math.min(1, made.use) * (made.calm ?? aim.calm),
      novelty: noveltyOf(style, stage, cut),
      even: evenness(lengths),
      score: 0,
    });
    return true;
  };
  /**
   * The answer among the candidates that passed, or null when a full cut is refused for each of
   * them. They are then forgotten, and the search goes on without them.
   */
  const settle = (): Surprise | null => {
    if (passed.length === 0) return null;
    // A cut away from a crowded band goes before any in it; then the first cut in the rim of a
    // sheet still being shaped before any other; then one that reaches a bare band before any
    // that does not; then one of the stage's own size before a smaller one, however they score.
    let pool = passed;
    for (const wanted of [
      (p: Passed) => !p.crowds,
      (p: Passed) => p.shapes,
      (p: Passed) => p.fills,
      (p: Passed) => p.share >= share[0],
    ]) {
      const kept = pool.filter(wanted);
      if (kept.length > 0) pool = kept;
    }
    // Balance is compared among the candidates: the most even outcome scores 1, the least 0.
    let least = Infinity;
    let top = -Infinity;
    for (const p of pool) {
      least = Math.min(least, p.even);
      top = Math.max(top, p.even);
    }
    const weights = SURPRISE.score;
    for (const p of pool) {
      const balance = top - least > EPS ? (p.even - least) / (top - least) : 1;
      p.score = weights.room * p.room + weights.novelty * p.novelty + weights.balance * balance;
    }
    const ranked = pool.toSorted((p, q) => q.score - p.score);
    // One of the best, drawn evenly; out of time, the best. It is then cut in full, as the paper
    // will be: if the clean-up makes a guard refuse it after all, the next best is tried, and
    // after the stage's own size the smaller cuts. The same source is cut in full once.
    const first = late() ? 0 : Math.floor(random() * Math.min(SURPRISE.best, ranked.length));
    const rest = passed.filter((p) => !pool.includes(p));
    for (const p of [...ranked.splice(first, 1), ...ranked, ...rest]) {
      const { cut, key } = p;
      if (spent.has(key)) continue;
      const { onPaper } = KINDS[cut.kind];
      const sure = p.confirm?.();
      const removal = sure ? sure.removal : p.removal;
      if (!judge(groundFor(cut.kind), cut.source, onPaper, false, removal, sure?.tried).refused)
        return sure ? { ...cut, guide: toRings(sure.removal) } : cut;
      spent.add(key);
    }
    passed.length = 0;
    return null;
  };
  // Some sheets open with a bay, which gives the flake its arms, and some are opened in the
  // middle by their second cut.
  const special = opens(ground, cuts.length) ? 'bay' : cuts.length === 1 ? 'center' : null;
  if (!range && special && random() < SURPRISE[special].chance) {
    const [calmest] = mostRoom(map, 1);
    const aim = calmest && takeAim(common, most, calmest);
    if (aim)
      for (let i = 0; i < SURPRISE[special].tries && passed.length === 0; i++)
        attempt(aim, special);
    const cut = settle();
    if (cut) return cut;
  }
  for (let round = 0; round < SURPRISE.rounds; round++) {
    const aims: { aim: Aim; kinds: [SurpriseKind, number][] }[] = [];
    for (let t = 0; t < SURPRISE.targets; t++) {
      // The first round aims at a bare band, if the sheet has one; none at a crowded band.
      const among = round === 0 && bare.includes(true) ? inBare : offCrowd;
      const picked = pickTarget(map, random, SURPRISE.calm, among);
      const aim = picked && takeAim(common, most, picked);
      const kinds = aim ? kindsAt(aim) : [];
      if (aim && kinds.length > 0) aims.push({ aim, kinds });
    }
    for (let i = 0; i < SURPRISE.candidates && aims.length > 0 && !enough(); i++) {
      const { aim, kinds } = aims[i % aims.length]!;
      attempt(aim, drawKind(kinds, random));
    }
    const cut = settle();
    if (cut) return cut;
  }
  // The last sweep: where the paper has the most room, whatever was cut there last.
  let rowsTried = false;
  for (const picked of mostRoom(map, SURPRISE.sweep)) {
    if (enough()) break;
    const aim = takeAim(common, most, picked);
    for (const [kind] of kindsAt(aim)) {
      if (kind !== 'row') attempt(aim, kind);
      else if (!rowsTried) for (const spot of rows) attempt(aim, kind, spot);
      if (kind === 'row') rowsTried = true;
    }
  }
  // Nothing fits, even where the paper has the most room: the sheet has had its cuts.
  return settle() ?? 'ready';
}

/** The dotted arc the arrival cue sweeps: across the corner at the end of the A edge. */
export function cueArc(plan: FoldPlan): Vec2[] {
  const { at, edge, rim } = corner(plan, true);
  const p = lerp(at, edge, SURPRISE.trimReach[1]! * 1.6);
  const q = lerp(at, rim, 0.55);
  const mid: Vec2 = lerp(p, q, 0.5);
  const toward = sub(at, mid);
  const out: Vec2[] = [];
  for (let i = 0; i <= SURPRISE.arcPoints; i++) {
    const t = i / SURPRISE.arcPoints;
    const k = Math.sin(t * Math.PI) * 0.4;
    out.push([p[0] + (q[0] - p[0]) * t + toward[0] * k, p[1] + (q[1] - p[1]) * t + toward[1] * k]);
  }
  return out;
}
