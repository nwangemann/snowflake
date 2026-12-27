import { EndType, JoinType, inflatePaths } from 'clipper2-ts';
import { describe, expect, it } from 'vitest';
import { commit, currentPaper, newHistory, tryCut, type History } from './history.ts';
import { sheetRim, type StartingShape } from './shapes.ts';
import { OFFERED_ORDERS, type FoldPlan, type Vec2 } from './symmetry.ts';
import type { CutSource } from './document.ts';
import { bridgeWithin } from './calm.ts';
import { DECOR_STYLE, type DecorSpec } from './decor.ts';
import { removalOf, validateDocument } from './document.ts';
import {
  GRID,
  containsPoint,
  joined,
  pieces,
  regionArea,
  toRings,
  unfold,
  type Region,
} from './paper.ts';
import {
  GUARD,
  SURPRISE,
  chooseSurprise,
  surpriseProgress,
  surpriseRefusal,
  type Random,
} from './surprise.ts';

function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A clock that is past the budget every time it is read. */
function alwaysLate(): () => number {
  let now = 0;
  return () => (now += SURPRISE.budgetMs * 2);
}

/** The farthest point of a paper from the center. */
function reachOf(paper: Region): number {
  let far = 0;
  for (const ring of toRings(paper)) for (const p of ring) far = Math.max(far, Math.hypot(...p));
  return far;
}

/** One tap that cut: where the sheet was on its arc, and what the cut did, as shares of the sheet. */
interface Tap {
  p: number;
  share: number;
  /** What fell beyond the cut itself (an open stroke frees one piece: its largest). */
  loose: number;
  reachBefore: number;
  reachAfter: number;
  /** The length of the sheet's own rim before and after it. */
  rimBefore: number;
  rimAfter: number;
  kind: string;
  decorates: boolean;
}

let taps: Tap[] | null = null;

/** Seeded runs of Surprise taps over the offered orders and the starting shapes, made once. */
function arcTaps(): Tap[] {
  if (taps) return taps;
  taps = [];
  const shapes = ['plain', 'round', 'pointed'] as const;
  for (const [i, n] of OFFERED_ORDERS.entries()) {
    for (const seed of [11, 23]) {
      const random = seeded(seed * 1000 + n);
      const shape = shapes[(i + seed) % shapes.length]!;
      let history = newHistory(n, shape);
      const sheet = regionArea(currentPaper(history));
      for (let tap = 0; tap < 16; tap++) {
        const paper = currentPaper(history);
        const p = surpriseProgress(history.plan, paper, history);
        const found = chooseSurprise(history.plan, paper, random, history);
        if (typeof found === 'string') break;
        const tried = tryCut(history, found.source);
        const fell = tried.fallen.map(regionArea);
        const open = found.source.tool === 'scissors' && !found.source.closed;
        const after = currentPaper(tried.history);
        taps.push({
          p,
          share: (regionArea(paper) - regionArea(after)) / sheet,
          loose: (fell.reduce((sum, a) => sum + a, 0) - (open ? Math.max(0, ...fell) : 0)) / sheet,
          reachBefore: reachOf(paper),
          reachAfter: reachOf(after),
          rimBefore: outlineOf(history.plan, shape, paper).rimKept,
          rimAfter: outlineOf(history.plan, shape, after).rimKept,
          kind: found.kind,
          decorates: found.source.tool === 'decor',
        });
        history = tried.history;
      }
    }
  }
  return taps;
}

/** The shares taken by the taps made with the sheet's progress in a range, but for a bay's. */
const shares = (from: number, until: number): number[] =>
  arcTaps()
    .filter((tap) => tap.p >= from && tap.p < until && tap.kind !== 'bay')
    .map((tap) => tap.share);

const mean = (values: number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

// The measures below are the tests' own: they read the paper's outline and the unfolded flake
// directly, and share nothing with the chooser's guards.

const SHAPES = ['plain', 'round', 'pointed'] as const;
/** A point this close to a fold edge or the rim is on it (a round rim's chords bow 1.6e-4). */
const ON = 2e-4;
const THIRDS = 3;
/** The narrowest bridge of paper a flake may show, stated here and not read from the table. */
const BRIDGE = 0.02;

/** Two points just outside the two fold edges, at radius `r`: a snip from fold to fold. */
const foldToFold = (plan: FoldPlan, r: number): [Vec2, Vec2] => {
  const [c, s] = [Math.cos(plan.omega), Math.sin(plan.omega)];
  return [
    [r, -0.05],
    [r * c - 0.05 * s, r * s + 0.05 * c],
  ];
};

/** A point `out` beyond a plain sheet's rim, a share `turn` of the way round the wedge. */
const offRimAt = (plan: FoldPlan, out: number, turn = 0.5): Vec2 => {
  const angle = plan.omega * turn;
  const r = sheetRim(plan, 'plain')(angle) + out;
  return [r * Math.cos(angle), r * Math.sin(angle)];
};

/** Which third of the way from the center to the sheet's rim a point is in. */
function thirdOf(plan: FoldPlan, shape: StartingShape, p: Vec2): number {
  const angle = Math.min(plan.omega, Math.max(0, Math.atan2(p[1], p[0])));
  const share = Math.hypot(p[0], p[1]) / sheetRim(plan, shape)(angle);
  return Math.min(THIRDS - 1, Math.max(0, Math.floor(share * THIRDS)));
}

/** A paper's outline, read segment by segment: its reach, its rim, and where its cut edges lie. */
function outlineOf(plan: FoldPlan, shape: StartingShape, paper: Region) {
  const rim = sheetRim(plan, shape);
  const offRim = (p: Vec2): number =>
    Math.abs(
      Math.hypot(p[0], p[1]) - rim(Math.min(plan.omega, Math.max(0, Math.atan2(p[1], p[0])))),
    );
  const offFold = (p: Vec2): number =>
    Math.min(Math.abs(p[1]), Math.abs(p[1] * Math.cos(plan.omega) - p[0] * Math.sin(plan.omega)));
  let reach = 0;
  let rimKept = 0;
  const cutIn = Array.from({ length: THIRDS }, () => false);
  for (const ring of toRings(paper)) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      reach = Math.max(reach, Math.hypot(a[0], a[1]));
      if (offFold(a) < ON && offFold(b) < ON && offFold(mid) < ON) continue;
      if (offRim(a) < ON && offRim(b) < ON && offRim(mid) < ON) rimKept += length;
      else if (length > ON) cutIn[thirdOf(plan, shape, mid)] = true;
    }
  }
  return { reach, rimKept, cutIn };
}

const grow = (region: Region, by: number): Region =>
  inflatePaths(region, by * GRID, JoinType.Miter, EndType.Polygon, 2);

/** How many pieces and holes the unfolded flake has, after shrinking its paper by `inset`. */
function flakeShape(plan: FoldPlan, paper: Region, inset: number): string {
  // The unfolded copies meet along hairline seams, which are not edges of the paper: close them.
  let flat = grow(grow(unfold(plan, paper), 5e-4), -5e-4);
  // Round joins: a mitred star point would reach far past the inset.
  if (inset > 0)
    flat = inflatePaths(flat, -inset * GRID, JoinType.Round, EndType.Polygon, 2, 2.5e-4 * GRID);
  const parts = pieces(plan, flat);
  return `${parts.length} pieces, ${parts.reduce((sum, part) => sum + part.region.length - 1, 0)} holes`;
}

/** How far out the paper reaches along the ray at this angle. */
const reachAlong = (paper: Region, angle: number): number => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  let far = 0;
  for (const ring of toRings(paper))
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length]!;
      const [da, db] = [a[1] * c - a[0] * s, b[1] * c - b[0] * s];
      if (da > 0 === db > 0) continue;
      const t = da / (da - db);
      far = Math.max(far, (a[0] + (b[0] - a[0]) * t) * c + (a[1] + (b[1] - a[1]) * t) * s);
    }
  return far;
};

/** Three small diamonds along the bisector, all in one third of the way to the rim. */
function crowdedCuts(plan: FoldPlan, shape: StartingShape, third: number): CutSource[] {
  const half = plan.omega / 2;
  const rim = sheetRim(plan, shape)(half);
  const along: Vec2 = [Math.cos(half), Math.sin(half)];
  return [-1, 0, 1].map((k): CutSource => {
    const r = rim * ((third + 0.5) / THIRDS + k * 0.09);
    const size = Math.min(0.035, r * Math.tan(half) * 0.45);
    const corners: Vec2[] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];
    const points = corners.map(([u, v]): Vec2 => [
      r * along[0] + size * (u * along[0] - v * along[1]),
      r * along[1] + size * (u * along[1] + v * along[0]),
    ]);
    return { tool: 'scissors', closed: true, points, keep: 0 };
  });
}

const shelf = (spec: DecorSpec): string => DECOR_STYLE[spec.style].shelf;

/** The middle of a cut as it was made. */
function middleOf(source: CutSource): Vec2 {
  if (source.tool === 'stamp') return [source.placement.x, source.placement.y];
  const points: Vec2[] =
    source.tool === 'scissors'
      ? source.points.map((p): Vec2 => [p[0], p[1]])
      : (source.spec.patches ?? []).map((p): Vec2 => [p.x, p.y]);
  return [
    points.reduce((sum, p) => sum + p[0], 0) / points.length,
    points.reduce((sum, p) => sum + p[1], 0) / points.length,
  ];
}

/** How far along its arc a plain sheet is after three small cuts. */
function afterThree(n: (typeof OFFERED_ORDERS)[number]): number {
  let history = newHistory(n);
  const w = history.plan.omega / 2;
  const bit = 0.01;
  for (const r of [0.3, 0.5, 0.7]) {
    const [x, y] = [r * Math.cos(w), r * Math.sin(w)];
    const points: Vec2[] = [
      [x + bit, y],
      [x, y + bit],
      [x - bit, y],
      [x, y - bit],
    ];
    history = commit(history, { tool: 'scissors', closed: true, points, keep: 0 });
  }
  return surpriseProgress(history.plan, currentPaper(history), history);
}

/** Runs of many taps over the orders: 1 to 1.5 s on a quiet machine, up to 10 on a very busy one. */
const HEAVY_TIMEOUT_MS = 20_000;
/** The longest such runs: 3 to 4 s on a quiet machine, up to 20 on a very busy one. */
const LONGEST_TIMEOUT_MS = 60_000;

describe('chooseSurprise', () => {
  it(
    'keeps every guard on every tap of seeded runs over the orders and starting shapes',
    () => {
      const { guards, share, bands, bay } = SURPRISE;
      expect(bands).toBe(THIRDS);
      for (const [i, n] of OFFERED_ORDERS.entries()) {
        for (const [j, shape] of SHAPES.entries()) {
          const random = seeded((37 + 4 * i + 22 * j) * 1000 + n);
          let history: History = newHistory(n, shape);
          const { plan } = history;
          const start = currentPaper(history);
          const sheet = { area: regionArea(start), ...outlineOf(plan, shape, start) };
          const at = `${n} points, ${shape}`;
          let lastKind: string | null = null;
          let cuts = 0;
          for (let tap = 1; tap <= 24; tap++) {
            const paper = currentPaper(history);
            const found = chooseSurprise(plan, paper, random, history);
            // A sheet that is ready has had its cuts.
            if (typeof found === 'string') {
              expect(found, at).toBe('ready');
              break;
            }
            const where = `${at}, tap ${tap}, ${found.kind}`;
            // No two taps running make the same kind of cut.
            expect(found.kind, where).not.toBe(lastKind);
            lastKind = found.kind;
            const tried = tryCut(history, found.source);
            history = tried.history;
            cuts++;
            const after = currentPaper(history);
            const left = regionArea(after) / sheet.area;
            const took = regionArea(paper) / sheet.area - left;
            const fell = tried.fallen.map(regionArea);
            const open = found.source.tool === 'scissors' && !found.source.closed;
            const loose = fell.reduce((sum, a) => sum + a, 0) - (open ? Math.max(0, ...fell) : 0);
            const outline = outlineOf(plan, shape, after);
            // Never a chunk, never a speck, nothing lopped off.
            // Only the bay that may open a sheet takes more, within a range of its own.
            if (found.kind === 'bay') expect(tap, where).toBe(1);
            const range = found.kind === 'bay' ? bay.share : share;
            expect(took, where).toBeGreaterThanOrEqual(range[0]);
            expect(took, where).toBeLessThanOrEqual(range[1]);
            expect(loose / sheet.area, where).toBeLessThanOrEqual(guards.loose);
            // The flake stays a flake: half its paper, its size, its silhouette, in one piece.
            expect(left, where).toBeGreaterThanOrEqual(guards.floor);
            if (left < guards.finishing.from)
              expect(took, where).toBeLessThanOrEqual(guards.finishing.share[1]);
            expect(outline.reach / sheet.reach, where).toBeGreaterThanOrEqual(guards.reach);
            expect(outline.rimKept / sheet.rimKept, where).toBeGreaterThanOrEqual(guards.rim);
            expect(joined(plan, after), where).toBe('whole');
            // By the eighth cut no third of the wedge is left without a cut edge.
            if (cuts >= 8) expect(outline.cutIn, where).toEqual([true, true, true]);
          }
          const end = currentPaper(history);
          expect(cuts, at).toBeGreaterThanOrEqual(5);
          expect(outlineOf(plan, shape, end).cutIn, at).toEqual([true, true, true]);
          // No bridge is hair-thin: shrinking the unfolded flake's paper by just under half the
          // narrowest bridge neither parts it nor joins two of its openings.
          const thinned = flakeShape(plan, end, BRIDGE / 2 - 0.0012);
          expect(thinned, at).toBe(flakeShape(plan, end, 0));
        }
      }
    },
    LONGEST_TIMEOUT_MS,
  );

  it('cuts away from three hand cuts crowded in one third of the sheet', () => {
    let checked = 0;
    for (const [i, n] of OFFERED_ORDERS.entries()) {
      for (const seed of [3, 8, 13]) {
        const shape = SHAPES[(i + seed) % SHAPES.length]!;
        const third = (i + seed) % THIRDS;
        let history = newHistory(n, shape);
        for (const cut of crowdedCuts(history.plan, shape, third)) history = commit(history, cut);
        expect(history.doc.cuts.length).toBe(shape === 'plain' ? 3 : 4);
        const random = seeded(seed * 1000 + n);
        for (let tap = 0; tap < 3; tap++) {
          const found = chooseSurprise(history.plan, currentPaper(history), random, history);
          const where = `${n} points, ${shape}, third ${third}, seed ${seed}, cut ${tap + 1}`;
          if (typeof found === 'string') throw new Error(`${where}: ${found}`);
          // A flake of many points may adorn by the third tap: a decoration has no one middle.
          if (found.source.tool === 'decor') {
            const p = surpriseProgress(history.plan, currentPaper(history), history);
            expect(p, where).toBeGreaterThan(SURPRISE.arc.detail.until - SURPRISE.arc.blend);
          } else {
            expect(thirdOf(history.plan, shape, middleOf(found.source)), where).not.toBe(third);
            checked++;
          }
          history = commit(history, found.source);
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(OFFERED_ORDERS.length * 2 * 3);
  });

  it(
    'cuts the rim of nearly every sheet before it starts to adorn',
    { timeout: HEAVY_TIMEOUT_MS },
    () => {
      // A trim or a stamp hung on the rim goes before any other cut while a sheet is being shaped,
      // so few keep the plain outline they started from (an adorning cut leaves the rim): over 600
      // sheets of every order and starting shape, 7% did.
      let sheets = 0;
      let plain = 0;
      for (const n of OFFERED_ORDERS) {
        for (const seed of [11, 23, 37, 41, 59, 73]) {
          const random = seeded(seed * 1000 + n);
          let history = newHistory(n);
          const { plan } = history;
          const whole = outlineOf(plan, 'plain', currentPaper(history)).rimKept;
          const where = `${n} points, seed ${seed}`;
          while (
            surpriseProgress(plan, currentPaper(history), history) < SURPRISE.arc.detail.until
          ) {
            const found = chooseSurprise(plan, currentPaper(history), random, history);
            if (typeof found === 'string') throw new Error(`${where}: ${found}`);
            history = commit(history, found.source);
          }
          const kept = outlineOf(plan, 'plain', currentPaper(history)).rimKept;
          sheets++;
          if (kept / whole >= 0.99) plain++;
        }
      }
      expect(plain / sheets).toBeLessThanOrEqual(0.15);
    },
  );

  it('opens some sheets with a bay, which leaves an arm on every corner', () => {
    // The paper is measured along two rays: down the middle of a side, where the bay is cut in, and
    // out to the corner, where the arm keeps the sheet's whole reach.
    const SEEDS = 40;
    for (const n of OFFERED_ORDERS) {
      for (const shape of SHAPES) {
        const where = `${n} points, ${shape}`;
        const fresh = newHistory(n, shape);
        const { plan } = fresh;
        const [side, tip] = [plan.omega * 0.995, plan.omega * 0.005];
        const sheet = currentPaper(fresh);
        let bays = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
          const found = chooseSurprise(plan, sheet, seeded(seed * 1000 + n), fresh);
          if (typeof found === 'string') throw new Error(`${where}: ${found}`);
          if (found.kind !== 'bay') continue;
          bays++;
          expect(surpriseRefusal(plan, sheet, found.source, fresh), where).toBeNull();
          const after = commit(fresh, found.source);
          const paper = currentPaper(after);
          expect(reachAlong(paper, side) / reachAlong(sheet, side), where).toBeLessThan(0.75);
          expect(reachAlong(paper, tip) / reachAlong(sheet, tip), where).toBeGreaterThan(0.99);
          // It is one cut toward the end of the sheet, however much paper it took.
          expect(surpriseProgress(plan, paper, after), where).toBeLessThan(0.2);
        }
        // Some, not all.
        expect(bays / SEEDS, where).toBeGreaterThan(0.2);
        expect(bays / SEEDS, where).toBeLessThan(0.7);
      }
    }
  });

  it('never cuts a bay into a sheet somebody has begun', () => {
    for (const n of OFFERED_ORDERS) {
      let history = newHistory(n);
      history = commit(history, crowdedCuts(history.plan, 'plain', 1)[1]!);
      for (let seed = 1; seed <= 12; seed++) {
        const found = chooseSurprise(history.plan, currentPaper(history), seeded(seed), history);
        if (typeof found !== 'string') expect(found.kind, `${n} points`).not.toBe('bay');
      }
    }
  });

  it.each(OFFERED_ORDERS)(
    'opens some sheets of %i points in the middle with their second cut, a solid ring round it',
    (n) => {
      // The paper is measured along rays from the center: none lies near it in any direction, and the
      // paper beyond is as wide as the ring, whatever the first cut was.
      const SEEDS = 40;
      // The scissors take a line about 0.001 wide, so the paper starts that far beyond the stroke.
      const [CLEAR, LINE, RING] = [0.04, 0.005, 0.1];
      for (const shape of SHAPES) {
        const where = `${n} points, ${shape}`;
        let centers = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
          const random = seeded(seed * 1000 + n);
          let history = newHistory(n, shape);
          const { plan } = history;
          for (const second of [false, true]) {
            const before = currentPaper(history);
            const found = chooseSurprise(plan, before, random, history);
            if (typeof found === 'string') throw new Error(`${where}: ${found}`);
            if (!second) expect(found.kind, where).not.toBe('center');
            else if (found.kind === 'center') {
              centers++;
              expect(surpriseRefusal(plan, before, found.source, history), where).toBeNull();
              const paper = currentPaper(commit(history, found.source));
              const reach = Math.max(...found.guide.flat().map(([x, y]) => Math.hypot(x, y)));
              for (let k = 1; k < 20; k++) {
                const angle = (plan.omega * k) / 20;
                const at = (radius: number): Vec2 => [
                  radius * Math.cos(angle),
                  radius * Math.sin(angle),
                ];
                expect(containsPoint(paper, at(CLEAR)), where).toBe(false);
                expect(containsPoint(paper, at(reach + LINE)), where).toBe(true);
                expect(containsPoint(paper, at(reach + RING)), where).toBe(true);
              }
            }
            history = commit(history, found.source);
          }
        }
        // Some, not all.
        expect(centers / SEEDS, where).toBeGreaterThan(0.05);
        expect(centers / SEEDS, where).toBeLessThan(0.5);
      }
    },
  );

  it('never opens the middle of a sheet with more than one cut, or one already open', () => {
    for (const n of OFFERED_ORDERS) {
      const fresh = newHistory(n);
      const { plan } = fresh;
      const [first, second] = crowdedCuts(plan, 'plain', 1);
      const snip: CutSource = {
        tool: 'scissors',
        closed: false,
        points: foldToFold(plan, 0.15),
        keep: 0,
      };
      for (const history of [commit(commit(fresh, first!), second!), commit(fresh, snip)]) {
        for (let seed = 1; seed <= 12; seed++) {
          const found = chooseSurprise(plan, currentPaper(history), seeded(seed), history);
          if (typeof found !== 'string') expect(found.kind, `${n} points`).not.toBe('center');
        }
      }
    }
  });

  it(
    'counts a hand stroke as the rim cut only when it takes some of the rim',
    () => {
      // A snip across the center, fold to fold; a slit in from the rim, which heals; and a stroke
      // whose tip only touches the rim. Each leaves the rim whole, so Surprise still cuts it. A V in
      // the rim is the sheet's rim cut: no trim and no stamp on the rim follows it.
      const strokes: Record<string, (plan: FoldPlan) => Vec2[]> = {
        snip: (plan) => foldToFold(plan, 0.15),
        slit: (plan) => [offRimAt(plan, 0.05), offRimAt(plan, -0.2)],
        touch: (plan) => [
          offRimAt(plan, 0.0003, 0.499),
          offRimAt(plan, -0.1),
          offRimAt(plan, 0.0003, 0.501),
        ],
        vee: (plan) => [
          offRimAt(plan, 0.03, 0.3),
          offRimAt(plan, -0.12),
          offRimAt(plan, 0.03, 0.7),
        ],
      };
      for (const [name, points] of Object.entries(strokes)) {
        let followed = 0;
        for (const n of OFFERED_ORDERS) {
          for (const seed of [11, 23, 37]) {
            const random = seeded(seed * 1000 + n);
            let history = newHistory(n);
            const { plan } = history;
            const hand: CutSource = {
              tool: 'scissors',
              closed: false,
              points: points(plan),
              keep: 0,
            };
            history = commit(history, hand);
            const before = outlineOf(plan, 'plain', currentPaper(history)).rimKept;
            for (let tap = 0; tap < 6; tap++) {
              const found = chooseSurprise(plan, currentPaper(history), random, history);
              // An edge treatment is no cut that shapes the rim: a sheet may have one as well.
              if (typeof found === 'string' || found.kind === 'edging') break;
              history = commit(history, found.source);
            }
            const after = outlineOf(plan, 'plain', currentPaper(history)).rimKept;
            if (after < before * 0.99) followed++;
          }
        }
        if (name === 'vee') expect(followed, name).toBe(0);
        else expect(followed, name).toBeGreaterThan(OFFERED_ORDERS.length);
      }
    },
    LONGEST_TIMEOUT_MS,
  );

  it(
    'builds a trim on a pointed sheet without leaving its rim',
    { timeout: HEAVY_TIMEOUT_MS },
    () => {
      // A trim follows the rim by angle; on a narrow pointed sheet the angle once ran past the fold.
      for (const n of OFFERED_ORDERS) {
        for (const seed of [5, 9, 10]) {
          const random = seeded(seed);
          let history = newHistory(n, 'pointed');
          for (let tap = 0; tap < 12; tap++) {
            const found = chooseSurprise(history.plan, currentPaper(history), random, history);
            if (typeof found === 'string') continue;
            expect(found.guide.flat(2).every(Number.isFinite)).toBe(true);
            history = commit(history, found.source);
          }
        }
      }
    },
  );

  it('refuses a stamp on a fold edge that leaves a tongue of paper along the fold', () => {
    // A crescent hung on fold edge A with one horn curling back to 0.003 from the fold. Unfolded,
    // the paper in its hollow hangs by a neck 0.006 wide between the horn and its mirror image.
    const history = newHistory(4, 'pointed');
    const source: CutSource = {
      tool: 'stamp',
      placement: {
        stamp: 'moon',
        size: 0.0667,
        x: 0.1236,
        y: 0,
        stretch: 1,
        rotation: (225 * Math.PI) / 180,
      },
      keep: 0,
    };
    expect(surpriseRefusal(history.plan, currentPaper(history), source, history)).toBe('neck');
  });

  it('lets a stamp hang on the rim of a round sheet', () => {
    // The round rim is a run of short chords. The chords next to the ones a stamp crosses lie
    // close beside it, and were once taken for hair-thin bridges, so no stamp could sit there.
    for (const n of OFFERED_ORDERS) {
      const history = newHistory(n, 'round');
      const angle = history.plan.omega * 0.4;
      const reach = sheetRim(history.plan, 'round')(angle);
      const source: CutSource = {
        tool: 'stamp',
        placement: {
          stamp: 'circle',
          size: 0.1,
          x: reach * Math.cos(angle),
          y: reach * Math.sin(angle),
          stretch: 1,
          rotation: 0,
        },
        keep: 0,
      };
      expect(surpriseRefusal(history.plan, currentPaper(history), source, history)).toBeNull();
    }
  });

  it('refuses a pattern whose holes leave less than the bridge between them', () => {
    // Dense dots stand 0.011 apart: unfolded, a lattice of necks half the narrowest bridge wide.
    const history = newHistory(6);
    const at = history.plan.omega / 2;
    const source: CutSource = {
      tool: 'pattern',
      spec: {
        motif: 'dots',
        density: 0.9,
        angle: 0,
        patches: [{ shape: 'circle', x: 0.55 * Math.cos(at), y: 0.55 * Math.sin(at), size: 0.1 }],
      },
      keep: 0,
    };
    expect(surpriseRefusal(history.plan, currentPaper(history), source, history)).toBe('apart');
  });

  it(
    'cuts no pattern whose holes stand closer than the bridge',
    { timeout: HEAVY_TIMEOUT_MS },
    () => {
      let patterns = 0;
      for (const n of OFFERED_ORDERS) {
        for (const seed of [11, 23, 59]) {
          const random = seeded(seed * 1000 + n);
          let history = newHistory(n);
          for (let tap = 0; tap < 8; tap++) {
            const paper = currentPaper(history);
            const found = chooseSurprise(history.plan, paper, random, history);
            if (typeof found === 'string') continue;
            if (found.kind === 'pattern') {
              patterns++;
              const holes = toRings(removalOf(found.source, paper, history.plan));
              const { bridge } = SURPRISE.guards;
              expect(bridgeWithin(holes, bridge)).toBeGreaterThanOrEqual(bridge);
            }
            history = commit(history, found.source);
          }
        }
      }
      expect(patterns).toBeGreaterThan(0);
    },
  );

  it('still adorns a sheet whose earlier cut meets the rim', () => {
    // A cut made in full shifts the corner where an older cut meets the rim by a hair. On this
    // sheet that hair once read as a change to the rim, and every adorning cut was refused.
    const random = seeded(10 * 1000 + 5);
    let history = newHistory(5);
    const CUTS = 8;
    while (history.doc.cuts.length < CUTS) {
      const found = chooseSurprise(history.plan, currentPaper(history), random, history);
      if (typeof found === 'string') throw new Error(`no cut: ${found}`);
      history = commit(history, found.source);
    }
    const paper = currentPaper(history);
    expect(surpriseProgress(history.plan, paper, history)).toBeGreaterThanOrEqual(0.75);
    const next = chooseSurprise(history.plan, paper, random, history);
    expect(typeof next, String(next)).not.toBe('string');
  });

  it('looks further when a full cut refuses every candidate of a round', () => {
    // With no allowance for the hair a full cut's clean-up moves the rim by, every candidate of a
    // round on this sheet passes when compared and is refused once cut in full, for the last of
    // these seeds; a later round finds one that stands.
    const random = seeded(127 * 1000 + 6);
    let history = newHistory(6);
    const CUTS = 7;
    while (history.doc.cuts.length < CUTS) {
      const found = chooseSurprise(history.plan, currentPaper(history), random, history);
      if (typeof found === 'string') throw new Error(`no cut: ${found}`);
      history = commit(history, found.source);
    }
    const paper = currentPaper(history);
    const guards: { drift: number } = SURPRISE.guards;
    const allowed = guards.drift;
    guards.drift = 0;
    try {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const found = chooseSurprise(history.plan, paper, seeded(seed), history);
        if (typeof found === 'string') throw new Error(`seed ${seed}: ${found}`);
        expect(surpriseRefusal(history.plan, paper, found.source, history)).toBeNull();
      }
    } finally {
      guards.drift = allowed;
    }
  });

  it('says a full sheet is ready however late its clock runs', () => {
    // The sheet is tapped until a search finds nothing. A clock that is past the budget at every
    // reading must not turn that answer into anything else.
    const random = seeded(59 * 1000 + 5);
    let history = newHistory(5);
    for (let tap = 0; tap < 40; tap++) {
      const found = chooseSurprise(history.plan, currentPaper(history), random, history);
      if (typeof found === 'string') break;
      history = commit(history, found.source);
    }
    const paper = currentPaper(history);
    let full = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const unhurried = chooseSurprise(history.plan, paper, seeded(seed), history);
      const hurried = chooseSurprise(history.plan, paper, seeded(seed), {
        doc: history.doc,
        now: alwaysLate(),
      });
      if (unhurried !== 'ready') continue;
      full++;
      expect(hurried, `seed ${seed}`).toBe('ready');
    }
    expect(full).toBeGreaterThan(0);
  });

  it('cuts a fresh sheet however late its clock runs', () => {
    for (const n of OFFERED_ORDERS) {
      const history = newHistory(n);
      const found = chooseSurprise(history.plan, currentPaper(history), seeded(n), {
        doc: history.doc,
        now: alwaysLate(),
      });
      expect(typeof found, `${n} points: ${String(found)}`).toBe('object');
    }
  });

  it(
    'takes less with each cut the further a sheet is on its arc',
    { timeout: HEAVY_TIMEOUT_MS },
    () => {
      const { shape, detail, adorn } = SURPRISE.arc;
      const shaping = shares(0, shape.until);
      const detailing = shares(shape.until, detail.until);
      const adorning = shares(detail.until, Infinity);
      expect(Math.min(shaping.length, detailing.length, adorning.length)).toBeGreaterThan(10);
      expect(mean(shaping)).toBeGreaterThan(mean(detailing));
      expect(mean(detailing)).toBeGreaterThan(mean(adorning));
      // No cut takes more than its stage's most, nor less than the least of any stage.
      expect(Math.max(...shaping)).toBeLessThanOrEqual(shape.share[1]);
      expect(Math.max(...detailing)).toBeLessThanOrEqual(detail.share[1]);
      expect(Math.max(...adorning)).toBeLessThanOrEqual(adorn.share[1]);
      expect(Math.min(...shaping, ...detailing, ...adorning)).toBeGreaterThanOrEqual(
        adorn.share[0],
      );
    },
  );

  it('only adorns from the last stage on: the reach stays and no piece falls', () => {
    const adorning = arcTaps().filter((tap) => tap.p >= SURPRISE.arc.detail.until);
    expect(adorning.length).toBeGreaterThan(10);
    for (const tap of adorning) {
      expect(tap.reachAfter).toBeCloseTo(tap.reachBefore, 3);
      expect(tap.loose).toBeLessThanOrEqual(SURPRISE.guards.speck);
      // The rim's outline is left alone too, but for the one edge treatment.
      if (tap.kind !== 'edging') expect(tap.rimAfter / tap.rimBefore).toBeGreaterThan(0.998);
    }
  });

  it('brings a flake of many points to its decorations in fewer cuts', () => {
    expect(afterThree(4)).toBeCloseTo(afterThree(6), 6);
    expect(afterThree(8)).toBeGreaterThan(afterThree(6));
    expect(afterThree(12)).toBeGreaterThan(afterThree(8));
  });

  it('cuts a sheet while it is young and decorates it once it is not', () => {
    const { detail } = SURPRISE.arc;
    const blending = detail.until - SURPRISE.arc.blend;
    for (const tap of arcTaps()) {
      if (tap.p >= detail.until) expect(tap.decorates, tap.kind).toBe(true);
      if (tap.p <= blending) expect(tap.decorates, tap.kind).toBe(false);
    }
  });

  it(
    'gives a sheet shaped by nine hand cuts adornments only, within their numbers',
    { timeout: HEAVY_TIMEOUT_MS },
    () => {
      const made = new Set<string>();
      for (const [i, n] of OFFERED_ORDERS.entries()) {
        for (const seed of [11, 23]) {
          const shape = SHAPES[(i + seed) % SHAPES.length]!;
          const where = `${n} points, ${shape}, seed ${seed}`;
          let history = newHistory(n, shape);
          for (let third = 0; third < THIRDS; third++)
            for (const cut of crowdedCuts(history.plan, shape, third))
              history = commit(history, cut);
          const hand = history.doc.cuts.length;
          expect(hand, where).toBe(shape === 'plain' ? 9 : 10);
          const random = seeded(seed * 1000 + n);
          for (let tap = 0; tap < 12; tap++) {
            const found = chooseSurprise(history.plan, currentPaper(history), random, history);
            if (typeof found === 'string') break;
            expect(found.source.tool, where).toBe('decor');
            made.add(found.kind);
            history = commit(history, found.source);
          }
          const worn = history.doc.cuts.flatMap((cut) => (cut.tool === 'decor' ? [cut.spec] : []));
          expect(worn.length, where).toBeGreaterThan(0);
          expect(worn.filter((spec) => shelf(spec) === 'edges').length, where).toBeLessThan(2);
          expect(
            worn.filter((spec) => shelf(spec) === 'borders' && spec.where === 'rim').length,
            where,
          ).toBeLessThan(2);
          expect(worn.filter((spec) => shelf(spec) === 'fills').length, where).toBeLessThan(3);
          // Each is a decoration anyone could have asked for: the document is one the app opens.
          expect(validateDocument(history.doc), where).toEqual(history.doc);
          expect(joined(history.plan, currentPaper(history)), where).toBe('whole');
        }
      }
      expect(made.size).toBeGreaterThan(2);
    },
  );

  it('allows an adorning cut in the rim only as an edge treatment, and never a shorter reach', () => {
    const still = { left: 0.8, reach: 1, rim: 0.9, crossing: Infinity, neck: Infinity };
    const measure = { adorning: true, edging: false, loose: 0, before: still };
    const notched = { ...still, rim: 0.7 };
    const shorter = { ...still, reach: 0.95 };
    expect(GUARD.cosmetic({ ...measure, after: still })).toBe(true);
    expect(GUARD.cosmetic({ ...measure, after: notched })).toBe(false);
    expect(GUARD.cosmetic({ ...measure, edging: true, after: notched })).toBe(true);
    expect(GUARD.cosmetic({ ...measure, edging: true, after: shorter })).toBe(false);
    expect(GUARD.cosmetic({ ...measure, edging: true, loose: 0.01, after: still })).toBe(false);
  });
});
