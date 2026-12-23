// The paper as line drawings: the open flake as an SVG file, and the parts of the print template
// (the sheet with its fold lines in folding order, and the wedge's cut lines). Pure strings and
// numbers: whoever shows them picks the colours and the page.

import { toRings, unfold, type Region } from './paper.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export const DRAWING = {
  /** Half the drawing's side, in paper units: the sheet reaches 1, the rest is margin. */
  half: 1.05,
  /** Decimals kept in the drawing's coordinates (paper units). */
  decimals: 5,
  /** The size the file asks for: the sheet is this many millimetres across, as the template's. */
  sheetMm: 180,
  /** An edge within this distance (paper units) of a side of the wedge lies on that side. */
  sideTolerance: 1e-5,
} as const;

/** Where a point of the paper goes on the page. */
export type Place = (p: Vec2) => Vec2;

/** Turns by `spin`, scales, moves the sheet's centre to `at`, and flips y (pages count down). */
export function placing(spin: number, scale = 1, at: Vec2 = [0, 0]): Place {
  const c = Math.cos(spin) * scale;
  const s = Math.sin(spin) * scale;
  return (p) => [at[0] + p[0] * c - p[1] * s, at[1] - p[0] * s - p[1] * c];
}

/** A coordinate as short text ("-0" and trailing zeros dropped). */
const short = (v: number, decimals: number): string => String(Number(v.toFixed(decimals)) + 0);

function pathOf(points: readonly Vec2[], closed: boolean, place: Place, decimals: number): string {
  const at = points.map((p) => {
    const [x, y] = place(p);
    return `${short(x, decimals)} ${short(y, decimals)}`;
  });
  return `M${at.join('L')}${closed ? 'Z' : ''}`;
}

/** A region as one path, holes included; fill it by the even-odd rule. */
export function regionPath(region: Region, place: Place, decimals: number): string {
  return toRings(region)
    .map((ring) => pathOf(ring, true, place, decimals))
    .join('');
}

/** The open flake's outline as one even-odd path in paper units, turned by `spin`. */
export function flakePath(
  plan: FoldPlan,
  paper: Region,
  spin: number,
  decimals: number = DRAWING.decimals,
): string {
  return regionPath(unfold(plan, paper), placing(spin), decimals);
}

/**
 * The same outline as `flakePath`, made without joining the layers: every layer's copy of the
 * paper side by side in one path, to be filled by the non-zero rule. Several times quicker, and
 * alike when filled small; its fold edges are still in it, so it is no use to a cutter.
 */
export function layersPath(
  plan: FoldPlan,
  paper: Region,
  spin: number,
  decimals: number = DRAWING.decimals,
): string {
  const rings = toRings(paper);
  const back = rings.map((ring) => ring.map(([x, y]): Vec2 => [x, -y]).toReversed());
  let out = '';
  for (let k = 0; k < plan.layers; k++) {
    // Odd layers are mirrored; turned round, they wind the same way as the even ones.
    const odd = k % 2 === 1;
    const place = placing(spin + (odd ? k + 1 : k) * plan.omega);
    for (const ring of odd ? back : rings) out += pathOf(ring, true, place, decimals);
  }
  return out;
}

/** The open flake as an SVG file: one path on a clear ground, turned by `spin`. */
export function flakeSvg(plan: FoldPlan, paper: Region, spin: number, fill: string): string {
  const { half, sheetMm } = DRAWING;
  const mm = short(half * sheetMm, 3);
  const path = flakePath(plan, paper, spin);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${mm}mm" height="${mm}mm" ` +
    `viewBox="${-half} ${-half} ${2 * half} ${2 * half}">` +
    `<path fill="${fill}" fill-rule="evenodd" d="${path}"/></svg>\n`
  );
}

export interface FoldLine {
  /** From the sheet's centre to its edge. */
  end: Vec2;
  /** The fold that makes this crease: 1 for the first. */
  fold: number;
}

/** Every crease of the open sheet, one per ray from the centre, counter-clockwise from +x. */
export function foldLines(plan: FoldPlan): FoldLine[] {
  // Fold j leaves sectors `sizes[j]` wedges wide; a ray belongs to the first fold that stops at it.
  let size = plan.layers;
  const sizes = plan.accordions.map((m) => (size /= m));
  return Array.from({ length: plan.layers }, (_, k) => {
    // Even rays are copies of the wedge's edge A, odd ones of its edge B.
    const reach = hypot(...plan.wedge[k % 2 === 0 ? 1 : 2]!);
    const angle = k * plan.omega;
    return {
      end: [reach * Math.cos(angle), reach * Math.sin(angle)],
      fold: sizes.findIndex((s) => k % s === 0) + 1,
    };
  });
}

/** True when both points lie on one side of the wedge: a fold edge or the sheet's own rim. */
function onSide(plan: FoldPlan, p: Vec2, q: Vec2): boolean {
  return plan.wedge.some((a, i) => {
    const b = plan.wedge[(i + 1) % plan.wedge.length]!;
    const length = hypot(b[0] - a[0], b[1] - a[1]);
    const off = (r: Vec2): number =>
      Math.abs((b[0] - a[0]) * (r[1] - a[1]) - (b[1] - a[1]) * (r[0] - a[0])) / length;
    return off(p) <= DRAWING.sideTolerance && off(q) <= DRAWING.sideTolerance;
  });
}

/** The edges scissors made: the paper's outline without the wedge's own three sides. */
export function cutLinesPath(
  plan: FoldPlan,
  paper: Region,
  place: Place,
  decimals: number,
): string {
  let out = '';
  for (const ring of toRings(paper)) {
    const cut = ring.map((p, i) => !onSide(plan, p, ring[(i + 1) % ring.length]!));
    const gap = cut.indexOf(false);
    if (gap < 0) {
      out += pathOf(ring, true, place, decimals);
      continue;
    }
    // Walk once round from just after an edge that is not a cut, one open line per run of cuts.
    let run: Vec2[] = [];
    for (let step = 1; step <= ring.length; step++) {
      const i = (gap + step) % ring.length;
      if (cut[i]) {
        if (run.length === 0) run.push(ring[i]!);
        run.push(ring[(i + 1) % ring.length]!);
      } else if (run.length > 0) {
        out += pathOf(run, false, place, decimals);
        run = [];
      }
    }
  }
  return out;
}
