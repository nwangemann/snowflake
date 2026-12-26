import { EndType, JoinType, inflatePaths } from 'clipper2-ts';
import { describe, expect, it } from 'vitest';
import {
  DECOR,
  DECOR_STYLE,
  DECOR_STYLES,
  contours,
  decorate,
  laidOut,
  rowPlaces,
  trueEdges,
  turn,
  type Contour,
  type DecorSpec,
  type DecorStyle,
} from './decor.ts';
import { QUANT, depthSteps, quantise, validateDocument, type CutSource } from './document.ts';
import { currentPaper, newHistory, tryCut, type History } from './history.ts';
import {
  GRID,
  applyCut,
  containsPoint,
  joined,
  regionArea,
  sheetRegion,
  toRegion,
  toRings,
  type Region,
  type Ring,
} from './paper.ts';
import { PATTERN } from './patterns.ts';
import { STARTING_SHAPES } from './shapes.ts';
import { STAMP_IDS, type StampId } from './stamps.ts';
import { chooseSurprise } from './surprise.ts';
import {
  flatSymmetry,
  foldPlan,
  type FoldPlan,
  type SymmetryOrder,
  type Vec2,
} from './symmetry.ts';

const TAU = Math.PI * 2;
const circle = (x: number, y: number, r: number, n = 24): Vec2[] =>
  Array.from({ length: n }, (_, i): Vec2 => [
    x + r * Math.cos((i / n) * TAU),
    y + r * Math.sin((i / n) * TAU),
  ]);
const on = (r: number, a: number): Vec2 => [r * Math.cos(a), r * Math.sin(a)];
const closed = (points: Vec2[]): CutSource =>
  quantise({ tool: 'scissors', closed: true, points, keep: 0 });

/** A paper cut by hand: the center out, a notch on each fold, a window, a V in the rim, a thin arm. */
function cutByHand(n: SymmetryOrder): { plan: FoldPlan; paper: Region } {
  const plan = foldPlan(n);
  const w = plan.omega;
  let history: History = newHistory(n);
  for (const source of [
    closed(circle(0, 0, 0.1, 32)),
    closed(circle(0.3, 0, 0.05)),
    closed(circle(...on(0.55, w), 0.07)),
    closed(circle(...on(0.5, w / 2), 0.045)),
    closed([on(0.99, w * 0.3), on(1.1, w * 0.5), on(0.99, w * 0.7), on(0.86, w * 0.5)]),
    closed(circle(...on(0.74, w * 0.22), 0.03, 5)),
  ]) {
    const tried = tryCut(history, source);
    if (tried.history) history = tried.history;
  }
  return { plan, paper: currentPaper(history) };
}

/** How long a piece of work takes, in ms: the least of three runs. */
function leastOf3(work: () => void): number {
  let least = Infinity;
  for (let i = 0; i < 3; i++) {
    const from = performance.now();
    work();
    least = Math.min(least, performance.now() - from);
  }
  return least;
}

/** The distance from a point to the straight line between two others. */
function toLine([px, py]: Vec2, [ax, ay]: Vec2, [bx, by]: Vec2): number {
  const [vx, vy] = [bx - ax, by - ay];
  const t = ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy);
  const at = Math.min(1, Math.max(0, t));
  return Math.hypot(px - ax - vx * at, py - ay - vy * at);
}

const RANK = { whole: 2, pairs: 1, loose: 0 } as const;

/** The seeded papers: over 1 min on a quiet machine, 4 on a busy one, longer on a very busy one. */
const SEEDED_TIMEOUT_MS = 900_000;

/** Every ask on three hand-cut papers: 3 to 4 s on a quiet machine, up to 20 on a very busy one. */
const LONGEST_TIMEOUT_MS = 60_000;
/** The same asks worked out twice: about 1 s on a quiet machine, up to 11 on a very busy one. */
const HEAVY_TIMEOUT_MS = 30_000;

/** A small seeded random source (mulberry32), the same numbers for the same seed. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ORDERS = [3, 4, 5, 6, 8, 12] as const;

/** The round sheet with its rim cut into a comb of thin fingers. */
function comb(n: SymmetryOrder): { plan: FoldPlan; paper: Region } {
  const plan = foldPlan(n);
  const w = plan.omega;
  const fingers = Math.max(2, Math.round(w / 0.09));
  const half = 0.012 / 0.62;
  const slots = Array.from({ length: fingers }, (_, i): Vec2[] => {
    const mid = (w * (i + 0.5)) / fingers;
    return [on(2, mid - half), on(2, mid + half), on(0.62, mid + half), on(0.62, mid - half)];
  });
  const sheet = currentPaper(newHistory(n, 'round'));
  return { plan, paper: applyCut(plan, sheet, toRegion(slots)).paper };
}

/** The middles of a decoration's holes as they lie on the open flake, in paper units. */
function unfolded(plan: FoldPlan, removal: Region): Vec2[] {
  const out: Vec2[] = [];
  for (const ring of removal) {
    const x = ring.reduce((sum, p) => sum + p.x, 0) / ring.length / GRID;
    const y = ring.reduce((sum, p) => sum + p.y, 0) / ring.length / GRID;
    for (let k = 0; k < plan.layers; k++) {
      const [a, b, c, d] = flatSymmetry(plan, k);
      out.push([a * x + c * y, b * x + d * y]);
    }
  }
  return out;
}

/** Every style at every place it offers, at its usual numbers and at both ends of each. */
function everyAsk(): DecorSpec[] {
  const out: DecorSpec[] = [];
  for (const style of DECOR_STYLES) {
    const [least, greatest, usual] = DECOR_STYLE[style].depth;
    for (const where of DECOR_STYLE[style].places)
      for (const [amount, depth] of [
        [DECOR_STYLE[style].amount, usual],
        [0, least],
        [1, greatest],
      ] as const)
        out.push({
          style,
          where,
          amount,
          depth,
          // A row of a stamp walks the stamp list.
          ...(style === 'stamps' ? { stamp: STAMP_IDS[out.length % STAMP_IDS.length]! } : {}),
        });
  }
  return out;
}

/** A square window, or the crumb in one, on the grid. */
const square = (x: number, y: number, half: number, hole = false): Ring => {
  const ring = [
    [x - half, y - half],
    [x + half, y - half],
    [x + half, y + half],
    [x - half, y + half],
  ].map(([u, v]) => ({ x: Math.round(u! * GRID), y: Math.round(v! * GRID) }));
  return hole ? ring.toReversed() : ring;
};
const lengthOf = (found: Contour[]): number => found.reduce((s, c) => s + c.length, 0);

describe('decorations', () => {
  it('rounds to the document grid and leaves the bridge patterns leave', () => {
    expect(DECOR.grid).toBe(QUANT.length);
    expect(DECOR.bridge).toBe(PATTERN.bridge);
  });

  it(
    'never leaves a paper looser, drops a piece or takes more than its share',
    () => {
      let cut = 0;
      for (const n of [5, 6, 12] as const) {
        const { plan, paper } = cutByHand(n);
        const sheet = regionArea(sheetRegion(plan));
        const edges = trueEdges(plan, paper);
        for (const ask of everyAsk()) {
          const made = decorate(plan, paper, ask, DECOR, edges);
          expect(made.refused).not.toBe('invalid');
          if (made.removal.length === 0) continue;
          cut++;
          const after = applyCut(plan, paper, made.removal);
          expect(after.fallen).toHaveLength(0);
          expect(RANK[joined(plan, after.paper)]).toBeGreaterThanOrEqual(RANK[joined(plan, paper)]);
          const share = (regionArea(paper) - regionArea(after.paper)) / sheet;
          const cap = DECOR_STYLE[ask.style].shelf === 'edges' ? DECOR.edgeCap : DECOR.cap;
          expect(share).toBeLessThanOrEqual(cap);
        }
      }
      expect(cut).toBeGreaterThan(40);
    },
    LONGEST_TIMEOUT_MS,
  );

  it(
    'leaves none of 210 seeded papers looser and drops no piece, cut as a document cuts it',
    () => {
      // Papers of 2 to 13 cuts by Surprise from fixed seeds. Each wears every style at every
      // place in turn, as a stored cut; the amounts and depths walk their whole ranges, both
      // ends and odd steps among them, a different pair for each paper and style.
      const SEEDED = { seeds: 14, seedScale: 1000, taps: 2, tapSpread: 12, depthParts: 6 };
      const amounts = [0, 1, 37, 64, 91, 128, 165, 192, 219, 255, 256];
      const orders = [4, 5, 6, 8, 12] as const;
      let papers = 0;
      let asked = 0;
      let cut = 0;
      for (const n of orders) {
        for (const shape of STARTING_SHAPES) {
          for (let seed = 1; seed <= SEEDED.seeds; seed++) {
            let history = newHistory(n, shape);
            const random = seeded(seed * SEEDED.seedScale + n);
            for (let i = 0; i < SEEDED.taps + (seed % SEEDED.tapSpread); i++) {
              const found = chooseSurprise(history.plan, currentPaper(history), random, history);
              if (found === 'ready') break;
              history = tryCut(history, found.source).history;
            }
            papers++;
            const { plan } = history;
            const paper = currentPaper(history);
            const sheet = regionArea(sheetRegion(plan));
            const before = RANK[joined(plan, paper)];
            for (const style of DECOR_STYLES) {
              const [least, greatest] = depthSteps(style);
              for (const where of DECOR_STYLE[style].places) {
                asked++;
                const part = asked % (SEEDED.depthParts + 1);
                const source: CutSource = {
                  tool: 'decor',
                  spec: {
                    style,
                    where,
                    amount: amounts[asked % amounts.length]! / QUANT.ratio,
                    depth:
                      (least + Math.floor(((greatest - least) * part) / SEEDED.depthParts)) /
                      QUANT.length,
                    ...(style === 'stamps' ? { stamp: STAMP_IDS[asked % STAMP_IDS.length]! } : {}),
                  },
                  keep: 0,
                };
                const tried = tryCut(history, source);
                const label = `${n} ${shape} seed ${seed}: ${JSON.stringify(source.spec)}`;
                expect(validateDocument(tried.history.doc), label).toEqual(tried.history.doc);
                expect(tried.fallen, label).toHaveLength(0);
                if (!tried.changed) continue;
                cut++;
                const after = currentPaper(tried.history);
                expect(RANK[joined(plan, after)], label).toBeGreaterThanOrEqual(before);
                const share = (regionArea(paper) - regionArea(after)) / sheet;
                const cap = DECOR_STYLE[style].shelf === 'edges' ? DECOR.edgeCap : DECOR.cap;
                expect(share, label).toBeLessThanOrEqual(cap);
              }
            }
          }
        }
      }
      expect(papers).toBe(210);
      const places = DECOR_STYLES.reduce((sum, style) => sum + DECOR_STYLE[style].places.length, 0);
      expect(asked).toBe(210 * places);
      expect(cut).toBeGreaterThan(asked / 2);
    },
    SEEDED_TIMEOUT_MS,
  );

  it('measures an edge treatment by what cutting it takes, the clean-up included', () => {
    const { plan, paper } = comb(12);
    const sheet = regionArea(sheetRegion(plan));
    let cut = 0;
    for (const depth of DECOR_STYLE.scallops.depth)
      for (const amount of [0, 0.5, 1]) {
        const made = decorate(plan, paper, { style: 'scallops', where: 'rim', amount, depth });
        if (made.removal.length === 0) continue;
        cut++;
        const after = applyCut(plan, paper, made.removal);
        expect((regionArea(paper) - regionArea(after.paper)) / sheet).toBeLessThanOrEqual(
          DECOR.edgeCap,
        );
      }
    expect(cut).toBeGreaterThan(3);
  });

  it('lays a fill that runs on across both folds at every number of points', () => {
    for (const n of ORDERS)
      for (const lattice of ['honeycomb', 'dots'] as const) {
        const plan = foldPlan(n);
        const amount = DECOR_STYLE.graded.amount;
        const made = decorate(plan, sheetRegion(plan), {
          style: 'graded',
          where: 'open',
          amount,
          depth: 0,
          lattice,
        });
        const spacing =
          DECOR.graded.spacing[0] + (DECOR.graded.spacing[1] - DECOR.graded.spacing[0]) * amount;
        const dots = unfolded(plan, made.removal);
        // No row doubled at a fold: apart from a dot on a fold line meeting itself, no two dots
        // of the open flake stand much nearer than the lattice puts them.
        let nearest = Infinity;
        for (let i = 0; i < dots.length; i++)
          for (let j = i + 1; j < dots.length; j++) {
            const d = Math.hypot(dots[i]![0] - dots[j]![0], dots[i]![1] - dots[j]![1]);
            if (d > DECOR.bridge) nearest = Math.min(nearest, d);
          }
        expect(nearest).toBeGreaterThan(0.6 * spacing);
        // No bare strip along a fold: every place on either fold line has a dot nearby.
        for (const fold of [0, plan.omega])
          for (let r = 0.2; r <= 0.6; r += 0.004) {
            const [x, y] = on(r, fold);
            let near = Infinity;
            for (const dot of dots) near = Math.min(near, Math.hypot(dot[0] - x, dot[1] - y));
            expect(near).toBeLessThan(0.85 * spacing);
          }
      }
  });

  it('keeps the honeycomb at six points and the square lattice at four', () => {
    for (const [n, lattice, turns] of [
      [6, 'honeycomb', 6],
      [4, 'dots', 4],
    ] as const) {
      const plan = foldPlan(n);
      const made = decorate(plan, sheetRegion(plan), {
        style: 'graded',
        where: 'open',
        amount: 1,
        depth: 0,
        lattice,
      });
      const spacing =
        DECOR.graded.spacing[0] + (DECOR.graded.spacing[1] - DECOR.graded.spacing[0]) * made.amount;
      // Every dot away from the rim has its ring of nearest neighbors at one spacing.
      const dots = unfolded(plan, made.removal);
      let inner = 0;
      for (const dot of dots) {
        if (Math.hypot(dot[0], dot[1]) > 0.5) continue;
        inner++;
        const ring = new Set<number>();
        for (const other of dots) {
          const d = Math.hypot(other[0] - dot[0], other[1] - dot[1]);
          if (d < DECOR.bridge || d > 1.2 * spacing) continue;
          expect(Math.abs(d - spacing)).toBeLessThan(2 / DECOR.grid);
          const share = Math.atan2(other[1] - dot[1], other[0] - dot[0]) / TAU;
          ring.add((Math.round(share * 2 * turns) + 2 * turns) % (2 * turns));
        }
        expect(ring.size).toBe(turns);
      }
      expect(inner).toBeGreaterThan(100);
    }
  });

  it('never rounds a row of a fill at the toss of a coin', () => {
    // A row's count is its length in half steps, rounded: that length is never close to half way
    // between two whole numbers, so every engine rounds it the same way.
    for (const n of ORDERS)
      for (const [row, along] of Object.values(DECOR.graded.lattices)) {
        const halves = (2 * row * Math.tan(foldPlan(n).omega)) / along;
        for (let k = 1; k * row * DECOR.graded.spacing[1] <= DECOR.graded.rows; k++) {
          const part = k * halves - Math.floor(k * halves);
          expect(Math.abs(part - 0.5)).toBeGreaterThan(1e-3);
        }
      }
  });

  it('works an angle out to the last bit or two without the engine', () => {
    for (const sides of [6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 96])
      for (let i = 0; i < sides; i++) {
        const [c, s] = turn(i, sides);
        // The engine's own answer is for an angle already rounded: it is the looser of the two.
        expect(Math.abs(c - Math.cos((i / sides) * TAU))).toBeLessThan(1e-15);
        expect(Math.abs(s - Math.sin((i / sides) * TAU))).toBeLessThan(1e-15);
        expect(Math.abs(c * c + s * s - 1)).toBeLessThan(5e-16);
        // Another time round is the same two numbers, and the far side their negatives.
        expect(turn(i + sides, sides)).toEqual([c, s]);
        expect(turn(i - sides, sides)).toEqual([c, s]);
        if (sides % 2 === 0) expect(turn(i + sides / 2, sides)).toEqual([-c + 0, -s + 0]);
      }
    // Quarter turns are exact.
    expect(turn(0, 24)).toEqual([1, 0]);
    expect(turn(6, 24)).toEqual([0, 1]);
    expect(turn(12, 24)).toEqual([-1, 0]);
    expect(turn(18, 24)).toEqual([0, -1]);
  });

  it('rounds a dot that falls half way between two steps up, whatever the last bit says', () => {
    // On the honeycomb at six points a dot's x is a whole number of quarter steps: the row's
    // number, the place in the row and the spacing in steps decide it, and no cosine does.
    const plan = foldPlan(6);
    const sides = DECOR.graded.sides;
    let ties = 0;
    for (let a = 0; a <= 64; a++) {
      const made = decorate(plan, sheetRegion(plan), {
        style: 'graded',
        where: 'open',
        amount: a / 64,
        depth: 0,
      });
      const [from, to] = DECOR.graded.spacing;
      const spacing = Math.round((from + (to - from) * made.amount) * DECOR.grid);
      const offered = new Map<number, number>();
      for (let k = 0; k * spacing < 2 * DECOR.grid; k++)
        for (let j = k % 2; j <= k; j += 2) {
          const quarters = spacing * (3 * k + j);
          offered.set(Math.floor((quarters + 2) / 4), quarters % 4);
        }
      for (const ring of made.removal) {
        // A dot's first and middle corners lie level with its middle, a radius to either side.
        const x = ((ring[0]!.x + ring[sides / 2]!.x) / 2 / GRID) * DECOR.grid;
        const step = Math.round(x);
        expect(Math.abs(x - step)).toBeLessThan(0.02);
        expect(offered.has(step)).toBe(true);
        if (offered.get(step) === 2) ties++;
      }
    }
    expect(ties).toBeGreaterThan(100);
  });

  it('bites the corner of the rim on a fold instead of leaving a sliver there', () => {
    for (const n of [4, 5, 6, 8, 12] as const) {
      const plan = foldPlan(n);
      const paper = sheetRegion(plan);
      const corner = plan.wedge[1]!;
      const made = decorate(plan, paper, {
        style: 'scallops',
        where: 'rim',
        amount: DECOR_STYLE.scallops.amount,
        depth: DECOR_STYLE.scallops.depth[2],
      });
      // The corner is bitten off, or it is too sharp for a bite and none stands within a bite's
      // width of it: either way no sliver is left between a bite and its mirror image.
      const after = applyCut(plan, paper, made.removal).paper;
      const inside: Vec2 = [corner[0] - made.depth / 2, DECOR.scallops.skin];
      expect(containsPoint(paper, inside)).toBe(true);
      if (containsPoint(after, inside)) {
        expect(n).toBe(4);
        for (const [x, y] of unfolded(plan, made.removal))
          expect(Math.hypot(x - corner[0], y - corner[1])).toBeGreaterThan(2 * made.depth);
      }
    }
  });

  it('keeps every bite clear of its own mirror images or squarely on a fold', () => {
    for (const n of [4, 5, 6, 8, 12] as const)
      for (const shape of STARTING_SHAPES) {
        const plan = foldPlan(n);
        const paper = currentPaper(newHistory(n, shape));
        for (const amount of [0, 0.5, 1]) {
          const made = decorate(plan, paper, {
            style: 'scallops',
            where: 'rim',
            amount,
            depth: DECOR_STYLE.scallops.depth[2],
          });
          const bites = unfolded(plan, made.removal);
          for (let i = 0; i < bites.length; i++)
            for (let j = i + 1; j < bites.length; j++) {
              // Two images of one bite: the same place, or a whole bite and a bridge apart.
              if (Math.floor(i / plan.layers) !== Math.floor(j / plan.layers)) continue;
              const d = Math.hypot(bites[i]![0] - bites[j]![0], bites[i]![1] - bites[j]![1]);
              if (d > DECOR.scallops.skin)
                expect(d).toBeGreaterThanOrEqual(2 * made.depth + DECOR.bridge - 1e-9);
            }
        }
      }
  });

  it('works the same decoration out twice', { timeout: HEAVY_TIMEOUT_MS }, () => {
    const { plan, paper } = cutByHand(6);
    for (const ask of everyAsk())
      expect(decorate(plan, paper, ask).removal).toEqual(decorate(plan, paper, ask).removal);
  });

  it(
    'cuts the same holes from work kept for a paper as from none',
    { timeout: HEAVY_TIMEOUT_MS },
    () => {
      for (const n of [5, 12] as const) {
        const { plan, paper } = cutByHand(n);
        const edges = trueEdges(plan, paper);
        const asks = everyAsk();
        const cold = asks.map((ask) => decorate(plan, paper, ask));
        // Twice through on one paper's edges, the second time backward: every answer is the cold one.
        for (const order of [asks.keys(), [...asks.keys()].toReversed()])
          for (const i of order)
            expect(decorate(plan, paper, asks[i]!, DECOR, edges)).toEqual(cold[i]);
      }
    },
  );

  it(
    'works a border out a window at a time on a paper that wears rows of a stamp',
    () => {
      // Eight rows of moons, one inside the other: some ninety windows of eighty points each.
      const plan = foldPlan(6);
      const [lo, hi] = depthSteps('stamps');
      const depth = (row: number): number =>
        (lo + Math.round(((hi - lo) * row) / 23)) / QUANT.length;
      const border = (row: number, style: DecorStyle): DecorSpec => ({
        style,
        where: 'all',
        amount: 1,
        depth: depth(row),
        ...(style === 'stamps' ? { stamp: 'moon' } : {}),
      });
      let paper = sheetRegion(plan);
      for (let row = 0; row < 8; row++)
        paper = applyCut(plan, paper, decorate(plan, paper, border(row, 'stamps')).removal).paper;
      expect(paper.length).toBeGreaterThan(50);
      // The slow way, asked of the polygon library itself: what is not paper and its two mirror
      // images, grown in one call. It is the measure of that cost on this machine at this moment.
      const { outside, windows } = trueEdges(plan, paper);
      const voids = [...outside, ...windows];
      const [c, s] = [Math.cos(2 * plan.omega), Math.sin(2 * plan.omega)];
      const around = [
        ...voids,
        ...voids.map((ring) => ring.map(({ x, y }) => ({ x, y: -y })).toReversed()),
        ...voids.map((ring) =>
          ring
            .map(({ x, y }) => ({ x: Math.round(c * x + s * y), y: Math.round(s * x - c * y) }))
            .toReversed(),
        ),
      ];
      const { miter, arc } = DECOR;
      const slow = leastOf3(() =>
        inflatePaths(around, depth(8) * GRID, JoinType.Round, EndType.Polygon, miter, arc * GRID),
      );
      // A border needs such an outline for its contour and for its bridge, and yet all of it costs
      // a part of that: a row of moons a tenth, Beads a sixth, Echo with its three lines a third.
      // With the windows grown together they took 0.9, 1.5 and 4.4 times that. Each run finds the
      // paper's edges afresh, so nothing is kept from the one before.
      for (const [style, most] of [
        ['stamps', 1 / 3],
        ['beads', 1 / 3],
        ['echo', 1],
      ] as const) {
        const spec = border(8, style);
        expect(decorate(plan, paper, spec).kept, style).toBeGreaterThan(0);
        const took = leastOf3(() => decorate(plan, paper, spec));
        expect(took, style).toBeLessThan(slow * most);
      }
    },
    SEEDED_TIMEOUT_MS,
  );

  it('cuts the same holes from units already laid out as from none', () => {
    const { plan, paper } = cutByHand(6);
    const edges = trueEdges(plan, paper);
    for (const style of DECOR_STYLES) {
      const { places, depth, amount } = DECOR_STYLE[style];
      const spec: DecorSpec = { style, where: places[0]!, amount, depth: depth[2] };
      const laid = laidOut(plan, paper, spec, edges);
      expect(laid.placed, style).toBeGreaterThan(0);
      expect(decorate(plan, paper, spec, DECOR, edges), style).toEqual(decorate(plan, paper, spec));
    }
  });

  it('names where a row stands, and a disc there that every unit of it covers', () => {
    const { plan, paper } = cutByHand(5);
    const edges = trueEdges(plan, paper);
    const rows = [
      { style: 'beads' as const },
      ...STAMP_IDS.map((stamp) => ({ style: 'stamps' as const, stamp })),
    ];
    for (const row of rows) {
      const spec = { ...row, where: 'rim' as const, amount: 0.5, depth: 0.05 };
      const { at, core } = rowPlaces(edges, spec);
      const laid = laidOut(plan, paper, spec, edges);
      const what = JSON.stringify(row);
      expect(laid.placed, what).toBe(at.length);
      expect(laid.kept, what).toBeGreaterThan(0);
      for (const ring of toRings(laid.removal)) {
        const covers = at.some((p) =>
          ring.every((q, i) => toLine(p, q, ring[(i + 1) % ring.length]!) >= core - 2 / GRID),
        );
        expect(covers, what).toBe(true);
      }
    }
  });

  it('sets a border thinner still where its least amount would take too much', () => {
    // Twelve points, five cuts of Surprise: the edges are long for so small a wedge, and a row
    // round all of them at the least depth passes its share even at the least amount.
    let history: History = newHistory(12, 'plain');
    const random = seeded(3012);
    for (let i = 0; i < 5; i++) {
      const found = chooseSurprise(history.plan, currentPaper(history), random, history);
      if (typeof found === 'string') break;
      history = tryCut(history, found.source).history ?? history;
    }
    const { plan } = history;
    const paper = currentPaper(history);
    const most = DECOR.cap * regionArea(sheetRegion(plan));
    for (const [style, stamp] of [
      ['leaves', undefined],
      ['teardrops', undefined],
      ['stamps', 'heart'],
      ['stamps', 'circle'],
    ] as const) {
      const ask: DecorSpec = {
        style,
        where: 'all',
        amount: 0,
        depth: DECOR_STYLE[style].depth[0],
        ...(stamp ? { stamp } : {}),
      };
      // With no cap the least amount cuts more than the cap allows: the paper is such a one.
      const free = decorate(plan, paper, ask, { ...DECOR, cap: 1 });
      expect(regionArea(free.removal), style).toBeGreaterThan(most);
      for (const amount of [0, 0.5, 1]) {
        const made = decorate(plan, paper, { ...ask, amount });
        expect(made.refused, `${style} ${stamp} ${amount}`).toBeUndefined();
        expect(made.amount).toBe(0);
        expect(made.kept).toBeGreaterThan(0);
        expect(made.kept).toBeLessThan(free.kept);
        expect(regionArea(made.removal)).toBeLessThanOrEqual(most);
        const cut = applyCut(plan, paper, made.removal);
        expect(cut.fallen).toHaveLength(0);
        expect(RANK[joined(plan, cut.paper)]).toBeGreaterThanOrEqual(RANK[joined(plan, paper)]);
      }
    }
  });

  it('grows a window with a crumb of paper in it with its own crumb, beside any others', () => {
    const { plan } = newHistory(6);
    const crumbed = [square(0.6, 0.15, 0.05), square(0.6, 0.15, 0.03, true)];
    const lengths = (windows: Region, depth: number): number[] =>
      contours({ plan, outside: [], windows }, 'windows', depth)
        .map((c) => c.length)
        .toSorted((a, b) => a - b);
    // round the window, and round the inside of what is left of the crumb
    const [inner, outer] = lengths(crumbed, 0.01);
    expect(inner).toBeCloseTo(8 * 0.02, 4);
    expect(outer).toBeCloseTo(8 * 0.05 + 2 * Math.PI * 0.01, 2);
    // a crumb narrower than twice the depth has no line in it
    expect(lengths(crumbed, 0.035)).toHaveLength(1);
    // the same beside a window on either side of it in the list
    const alone = lengths([square(0.8, 0.15, 0.02)], 0.01);
    for (const windows of [
      [square(0.8, 0.15, 0.02), ...crumbed],
      [...crumbed, square(0.8, 0.15, 0.02)],
    ])
      expect(lengths(windows, 0.01)).toEqual([inner, ...alone, outer].toSorted((a, b) => a! - b!));
  });

  it('joins very many windows a few at a time to the outline one call would give', () => {
    const { plan } = newHistory(3);
    const windows: Region = [];
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 16; j++) {
        const [x, y] = [0.25 + i * 0.02, 0.02 + j * 0.02].map((v) => Math.round(v * GRID));
        const r = 0.004 * GRID;
        windows.push([
          { x: x! + r, y: y! },
          { x: x!, y: y! + r },
          { x: x! - r, y: y! },
          { x: x!, y: y! - r },
        ]);
      }
    expect(windows.length).toBeGreaterThan(DECOR.joinAtOnce.from);
    const once = { ...DECOR, joinAtOnce: { from: Infinity, of: 1 } };
    // apart, some of them run together, all of them one
    for (const depth of [0.003, 0.0062, 0.03]) {
      const lines = (numbers: typeof DECOR): Contour[] =>
        contours({ plan, outside: [], windows }, 'windows', depth, numbers);
      const [few, all] = [lines(DECOR), lines(once)];
      expect(few.length).toBe(all.length);
      expect(Math.abs(lengthOf(few) - lengthOf(all)) / lengthOf(all)).toBeLessThan(1e-4);
    }
  });

  it('grows a window of very many corners in stretches to the outline one call would give', () => {
    const { plan } = newHistory(3);
    const [x, y] = [0.55, 0.3];
    const windows: Region = [
      Array.from({ length: 600 }, (_corner, i) => {
        const reach = 0.1 + (i % 2 ? 0.002 : -0.002);
        const angle = (2 * Math.PI * i) / 600;
        return {
          x: Math.round((x + reach * Math.cos(angle)) * GRID),
          y: Math.round((y + reach * Math.sin(angle)) * GRID),
        };
      }),
    ];
    expect(windows[0]!.length).toBeGreaterThan(DECOR.growAtOnce.from);
    const once = { ...DECOR, growAtOnce: { from: Infinity, of: 1 } };
    for (const depth of [0.003, 0.03, 0.09]) {
      const lines = (numbers: typeof DECOR): Contour[] =>
        contours({ plan, outside: [], windows }, 'windows', depth, numbers);
      const [stretches, all] = [lines(DECOR), lines(once)];
      expect(stretches.length).toBe(all.length);
      expect(Math.abs(lengthOf(stretches) - lengthOf(all)) / lengthOf(all)).toBeLessThan(1e-3);
    }
  });

  it('has no contour at a depth that is nothing, next to nothing, negative or not a number', () => {
    const { plan, paper } = cutByHand(6);
    const edges = trueEdges(plan, paper);
    for (const depth of [0, 1e-6, -0.05, Number.NaN, Infinity, 0.3])
      expect(contours(edges, 'all', depth)).toEqual([]);
    expect(contours(edges, 'rim', 0.05).length).toBeGreaterThan(0);
  });

  it('refuses what a style does not offer and cuts nothing', () => {
    const { plan, paper } = cutByHand(6);
    const usual: DecorSpec = { style: 'beads', where: 'rim', amount: 0.5, depth: 0.05 };
    for (const ask of [
      { ...usual, depth: 0 },
      { ...usual, depth: 1e-6 },
      { ...usual, depth: -0.05 },
      { ...usual, depth: Number.NaN },
      { ...usual, depth: 0.2 },
      { ...usual, amount: 1.5 },
      { ...usual, amount: Number.NaN },
      { ...usual, where: 'open' },
      { ...usual, style: 'scallops', where: 'windows', depth: 0.035 },
      { ...usual, style: 'ribbons' },
      { ...usual, style: 'stamps', stamp: 'rocket' as StampId },
    ] as DecorSpec[]) {
      const made = decorate(plan, paper, ask);
      expect(made.refused).toBe('invalid');
      expect(made.removal).toEqual([]);
    }
  });

  it('says so when the sheet has nothing the style applies to', () => {
    const plan = foldPlan(6);
    const made = decorate(plan, sheetRegion(plan), {
      style: 'beads',
      where: 'windows',
      amount: 0.5,
      depth: 0.05,
    });
    expect(made.refused).toBe('nothing');
  });
});
