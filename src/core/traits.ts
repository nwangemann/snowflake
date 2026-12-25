// What was made: a few true facts about a flake, read from its document and its folded paper.
//
// The windows are the holes of the open flake. They are counted on the folded wedge, without
// unfolding it, from Euler's characteristic (pieces minus holes). The open flake is `layers`
// copies of the wedge's paper, glued along the parts of the two fold lines the paper still
// reaches, and all meeting in the sheet's centre when the tip is still there. A count on the
// unfolded outline would depend on the hairline seams rounding leaves between the copies.

import { userCuts } from './shapes.ts';
import type { DecorStyle } from './decor.ts';
import type { FlakeDocument } from './document.ts';
import { GRID, MIN_CONTACT, ON_EDGE, regionArea, sheetRegion } from './paper.ts';
import type { Region } from './paper.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export interface Traits {
  /** The points of the flake: its fold order. */
  points: number;
  /** Cuts made after the starting shape, by hand and by Surprise together. */
  cuts: number;
  /** Holes in the open flake; one at the very centre counts too. */
  windows: number;
  /** The share of the uncut sheet that is still paper, 0 to 1. */
  paperShare: number;
  /** How many decorations it wears; the parts of a set count one by one. */
  decorations: number;
  /** The style of the one made last; null when it wears none. */
  wears: DecorStyle | null;
}

/** Where the paper reaches the fold line through the centre with this normal. */
function contact(paper: Region, [nx, ny]: Vec2): { runs: number; centre: boolean } {
  const on = (p: { x: number; y: number }): boolean => Math.abs(p.x * nx + p.y * ny) <= ON_EDGE;
  let runs = 0;
  let centre = false;
  for (const ring of paper) {
    const lies = ring.map((p, i) => on(p) && on(ring[(i + 1) % ring.length]!));
    const start = lies.indexOf(false);
    // From an edge that is off the line, once round: each run of edges on it is one contact.
    let length = 0;
    let tip = false;
    for (let step = 1; step <= ring.length; step++) {
      const i = (start + step) % ring.length;
      if (lies[i]) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        length += hypot(q.x - p.x, q.y - p.y);
        tip ||= Math.min(hypot(p.x, p.y), hypot(q.x, q.y)) <= ON_EDGE;
        continue;
      }
      if (length >= MIN_CONTACT * GRID) {
        runs += 1;
        centre ||= tip;
      }
      length = 0;
      tip = false;
    }
  }
  return { runs, centre };
}

/** The holes of the open flake whose folded paper is `paper`. */
export function windowsOf(plan: FoldPlan, paper: Region): number {
  if (paper.length === 0) return 0;
  const a = contact(paper, [0, 1]);
  const b = contact(paper, [-Math.sin(plan.omega), Math.cos(plan.omega)]);
  const centre = a.centre || b.centre;
  // Pieces minus holes, of the wedge's paper and then of the whole.
  const wedge = paper.reduce((sum, ring) => sum + (regionArea([ring]) > 0 ? 1 : -1), 0);
  const { layers } = plan;
  const whole = layers * wedge - (layers / 2) * (a.runs + b.runs) + (centre ? 1 : 0);
  // A flake that has let go of a fold opens into pairs, or into single copies.
  let parts = layers;
  if (centre || (a.runs > 0 && b.runs > 0)) parts = 1;
  else if (a.runs > 0 || b.runs > 0) parts = layers / 2;
  return Math.max(0, parts - whole);
}

/** The facts of a flake; `paper` is the folded paper its document replays to. */
export function traitsOf(doc: FlakeDocument, plan: FoldPlan, paper: Region): Traits {
  const worn = doc.cuts.filter((cut) => cut.tool === 'decor');
  return {
    points: doc.n,
    cuts: userCuts(doc),
    windows: windowsOf(plan, paper),
    paperShare: regionArea(paper) / regionArea(sheetRegion(plan)),
    decorations: worn.length,
    wears: worn.at(-1)?.spec.style ?? null,
  };
}
