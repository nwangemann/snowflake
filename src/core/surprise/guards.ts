// Surprise's guards: what a cut must leave true of the paper, one small named check each
// (`GUARD`), and the judging of one cut against them in order, the cheap ones first (`judge`).
// Every measure is a share of the starting sheet.

import {
  bridgeBeside,
  bridgeWithin,
  narrowestFoldNeck,
  outlineReach,
  paperOutline,
  rimLength as rimKept,
  shortestFoldRun,
  type Outline,
} from '../calm.ts';
import { EPS } from '../constants.ts';
import { DECOR_STYLE } from '../decor.ts';
import type { CutSource } from '../document.ts';
import { removalOf } from '../document.ts';
import { applyCut, joined, regionArea, toRings } from '../paper.ts';
import type { CutOutcome, Region } from '../paper.ts';
import { startingShape, type StartingShape } from '../shapes.ts';
import type { FoldPlan } from '../symmetry.ts';
import { heldAs, heldTo, surpriseProgress, surpriseStage } from './arc.ts';
import {
  kindOf,
  madeOn,
  openStroke,
  startingSheet,
  type Sheet,
  type SurpriseContext,
} from './sheet.ts';
import { SURPRISE, type ShareRange } from './table.ts';

export const RANK = { whole: 0, pairs: 1, loose: 2 } as const;

/** A paper as the guards see it, every measure a share of its starting sheet. */
export interface Standing {
  /** The paper's area over the sheet's. */
  left: number;
  /** Its farthest point over the sheet's. */
  reach: number;
  /** The length of the sheet's rim that is still paper, over the whole rim. */
  rim: number;
  /** The shortest stretch of paper crossing a fold line (Infinity when none does). */
  crossing: number;
  /** The narrowest neck between a cut edge and a fold line (Infinity when there is none). */
  neck: number;
}

/** What one cut does to a paper, as the guards see it. */
export interface CutMeasure {
  /** The narrowest bridge the cut leaves beside it (Infinity when none is near). */
  bridge: number;
  /** The narrowest bridge between the cut's own holes (Infinity for a cut of one outline). */
  apart: number;
  /** True when the sheet is in the last stage of its arc, where a cut only adorns. */
  adorning: boolean;
  /** True for an edge treatment, the one adorning cut made in the rim itself. */
  edging: boolean;
  /** False when the cut left the paper as it was. */
  changed: boolean;
  /** The share of the sheet it took. */
  share: number;
  /** The share that fell only because it was cut loose. */
  loose: number;
  /** The paper before and after it. */
  before: Standing;
  after: Standing;
  /** How the paper was joined, and is after it: 0 whole, 1 in pairs, 2 loose. */
  rankBefore: number;
  rankAfter: number;
  /** The share one cut may take at this point of the sheet. */
  range: ShareRange;
}

/** The share a cut may take when it leaves less paper than the finishing band's start. */
export function finishingRange(range: ShareRange): ShareRange {
  const { share } = SURPRISE.guards.finishing;
  return [Math.min(range[0], share[0]), Math.min(range[1], share[1])];
}

/**
 * The guards, one small check each: true when the cut may be made. The reach and the rim are held
 * to their limit or, on a paper already past it, to where they are: a sheet the person has cut
 * down is not made worse, and is not refused every cut either.
 */
export const GUARD = {
  /** The bridge of paper beside the cut is not hair-thin. */
  bridge: (m: Pick<CutMeasure, 'bridge'>) => m.bridge >= SURPRISE.guards.bridge,
  /** The cut changes the paper. */
  changed: (m: Pick<CutMeasure, 'changed'>) => m.changed,
  /** The cut is ambitious enough to see. */
  least: (m: Pick<CutMeasure, 'share' | 'after' | 'range'>) =>
    m.share >=
    (m.after.left < SURPRISE.guards.finishing.from ? finishingRange(m.range) : m.range)[0],
  /** The cut is never a chunk. */
  most: (m: Pick<CutMeasure, 'share' | 'range'>) => m.share <= m.range[1],
  /** The holes of one cut leave a bridge between them too. */
  apart: (m: Pick<CutMeasure, 'apart'>) => m.apart >= SURPRISE.guards.bridge,
  /** Half the sheet stays; only adorning cuts go on below the finishing band's start. */
  floor: (m: Pick<CutMeasure, 'after' | 'adorning'>) =>
    m.after.left >= (m.adorning ? SURPRISE.guards.floor : SURPRISE.guards.finishing.from),
  /** Below the finishing band's start only finishing touches are made. */
  finishing: (m: Pick<CutMeasure, 'share' | 'after' | 'range'>) =>
    m.after.left >= SURPRISE.guards.finishing.from || m.share <= finishingRange(m.range)[1],
  /** Nothing is lopped off: little falls beyond what was drawn. */
  loose: (m: Pick<CutMeasure, 'loose'>) => m.loose <= SURPRISE.guards.loose,
  /** The flake keeps its size. */
  reach: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.reach >= Math.min(SURPRISE.guards.reach, m.before.reach) - EPS,
  /** The silhouette stays recognisable. */
  rim: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.rim >= Math.min(SURPRISE.guards.rim, m.before.rim) - EPS,
  /** No hair of paper is left crossing a fold line, where it would join the cut's two halves. */
  crossing: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.crossing >=
    Math.min(SURPRISE.guards.bridge, m.before.crossing) - SURPRISE.guards.settle,
  /** No tongue of paper is left along a fold, held by a neck between a cut and its mirror image. */
  neck: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.neck >= Math.min(SURPRISE.guards.bridge, m.before.neck) - SURPRISE.guards.settle,
  /**
   * An adorning cut is cosmetic: the reach and the rim stay as they are (to within what a cut's
   * clean-up moves them by, `drift`) and no piece falls. An edge treatment works in the rim, so it
   * may shorten what is left of the sheet's own line; the reach stays for it too.
   */
  cosmetic: (m: Pick<CutMeasure, 'adorning' | 'edging' | 'loose' | 'before' | 'after'>) =>
    !m.adorning ||
    (m.loose <= SURPRISE.guards.speck &&
      m.after.reach >= m.before.reach - SURPRISE.guards.drift &&
      (m.edging || m.after.rim >= m.before.rim - SURPRISE.guards.drift)),
  /** One continuous piece: never looser than before. */
  joined: (m: Pick<CutMeasure, 'rankBefore' | 'rankAfter'>) => m.rankAfter <= m.rankBefore,
} as const;

export type SurpriseGuard = keyof typeof GUARD;

/** How a paper stands against its sheet. `outline` is the paper's, if it is already made. */
function standingOf(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  sheet: Sheet,
  outline: Outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet),
): Standing {
  const { touch, bridge, neckRise } = SURPRISE.guards;
  return {
    left: regionArea(paper) / sheet.area,
    reach: outlineReach(outline) / sheet.reach,
    rim: rimKept(outline) / sheet.rim,
    crossing: shortestFoldRun(outline, SURPRISE.guards.touch),
    neck: narrowestFoldNeck(plan, paper, outline, touch, bridge, neckRise),
  };
}

/** The paper a cut is judged on, measured once for every candidate. */
export interface Ground {
  plan: FoldPlan;
  paper: Region;
  shape: StartingShape;
  sheet: Sheet;
  outline: Outline;
  before: Standing;
  rankBefore: number;
  range: ShareRange;
  adorning: boolean;
}

/** A cut as judged: the guard that refuses it, or its share and the outline it would leave. */
type Verdict = { refused: SurpriseGuard } | { refused: null; outline: Outline; share: number };

const refuse = (refused: SurpriseGuard): Verdict => ({ refused });

/**
 * The first guard that refuses this cut, or the paper's outline after it when it may be made.
 * The cheap guards come first: the bridge needs no cut at all, and a stamp wholly on the paper
 * takes its own area at least, so one that is too large is refused before it is tried. `quick`
 * cuts without the neck and slit clean-up: enough to compare candidates, not to commit one.
 * `removal` is what the source removes, when it has been worked out already, and `tried` the
 * paper with that cut in full.
 */
export function judge(
  ground: Ground,
  source: CutSource,
  onPaper: boolean,
  quick: boolean,
  removal: Region = removalOf(source, ground.paper, ground.plan),
  tried?: CutOutcome,
): Verdict {
  const { plan, paper, shape, sheet, before, rankBefore, range, adorning } = ground;
  const { bridge: narrow, touch } = SURPRISE.guards;
  const rings = toRings(removal);
  const bridge = bridgeBeside(ground.outline, rings, touch, narrow);
  if (!GUARD.bridge({ bridge })) return refuse('bridge');
  if (!GUARD.apart({ apart: bridgeWithin(rings, narrow) })) return refuse('apart');
  // In order: a cut too large for any sheet, then one too large for the paper left on this one.
  const sized = (share: number, left: number): SurpriseGuard | null => {
    const after = { ...before, left };
    if (!GUARD.most({ share, range })) return 'most';
    if (!GUARD.floor({ after, adorning })) return 'floor';
    if (!GUARD.finishing({ share, after, range })) return 'finishing';
    return null;
  };
  if (onPaper) {
    const drawn = regionArea(removal) / sheet.area;
    const early = sized(drawn, before.left - drawn);
    if (early) return refuse(early);
  }
  const outcome = tried ?? applyCut(plan, paper, removal, { keep: source.keep, quick });
  if (!GUARD.changed(outcome)) return refuse('changed');
  const left = regionArea(outcome.paper) / sheet.area;
  const share = before.left - left;
  const large = sized(share, left);
  if (large) return refuse(large);
  if (!GUARD.least({ share, after: { ...before, left }, range })) return refuse('least');
  // What fell beyond the drawn shape. An open stroke is drawn to free one piece: its largest.
  let fell = 0;
  let largest = 0;
  for (const piece of outcome.fallen) {
    const area = regionArea(piece);
    fell += area;
    largest = Math.max(largest, area);
  }
  const open = source.tool === 'scissors' && !source.closed;
  const loose = (fell - (open ? largest : 0)) / sheet.area;
  if (!GUARD.loose({ loose })) return refuse('loose');
  const outline = paperOutline(plan, outcome.paper, shape, SURPRISE.calm.onSheet);
  const after = standingOf(plan, outcome.paper, shape, sheet, outline);
  const edging = source.tool === 'decor' && DECOR_STYLE[source.spec.style].shelf === 'edges';
  if (!GUARD.cosmetic({ adorning, edging, loose, before, after })) return refuse('cosmetic');
  if (!GUARD.reach({ before, after })) return refuse('reach');
  if (!GUARD.rim({ before, after })) return refuse('rim');
  if (!GUARD.crossing({ before, after })) return refuse('crossing');
  if (!GUARD.neck({ before, after })) return refuse('neck');
  if (!GUARD.joined({ rankBefore, rankAfter: RANK[joined(plan, outcome.paper)] }))
    return refuse('joined');
  return { refused: null, outline, share };
}

/** The paper every candidate of one choice is judged on. */
export function groundOf(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  outline: Outline,
  range: ShareRange,
  adorning: boolean,
): Ground {
  const sheet = startingSheet(plan, shape);
  const before = standingOf(plan, paper, shape, sheet, outline);
  const rankBefore = RANK[joined(plan, paper)];
  return { plan, paper, shape, sheet, outline, before, rankBefore, range, adorning };
}

/** True when the next cut opens the sheet: none is made on it and all of its paper is there. */
export const opens = (ground: Ground, cuts: number): boolean =>
  cuts === 0 && ground.before.left > 1 - EPS;

/**
 * The guard that refuses `source` on this paper, or null when Surprise may make it. `range` is
 * the share of the sheet one cut may take; by default what the sheet's stage holds a cut to, or
 * a bay's own for a bay that opens the sheet.
 */
export function surpriseRefusal(
  plan: FoldPlan,
  paper: Region,
  source: CutSource,
  context?: SurpriseContext,
  range?: ShareRange,
): SurpriseGuard | null {
  const shape = context ? startingShape(context.doc) : 'plain';
  const outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet);
  const stage = surpriseStage(surpriseProgress(plan, paper, context));
  const ground = groundOf(plan, paper, shape, outline, range ?? heldTo(stage), stage.adorning);
  if (!range && opens(ground, context ? madeOn(context.doc, shape).length : 0)) {
    const after = (): Region =>
      applyCut(plan, paper, removalOf(source, paper, plan), { keep: source.keep }).paper;
    const kind = kindOf(plan, shape, source, [], () => openStroke(plan, shape, paper, after()));
    ground.range = heldAs(kind, ground.range);
  }
  return judge(ground, source, false, false).refused;
}
