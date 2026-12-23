import { describe, expect, it } from 'vitest';
import {
  DECOR,
  DECOR_STYLE,
  DECOR_STYLES,
  contours,
  decorate,
  trueEdges,
  type DecorSpec,
} from './decor.ts';
import { QUANT, quantise, type CutSource } from './document.ts';
import { currentPaper, newHistory, tryCut, type History } from './history.ts';
import { applyCut, joined, regionArea, sheetRegion, type Region } from './paper.ts';
import { PATTERN } from './patterns.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';

const TAU = Math.PI * 2;
const circle = (x: number, y: number, r: number, n = 24): Vec2[] =>
  Array.from({ length: n }, (_, i): Vec2 => [
    x + r * Math.cos((i / n) * TAU),
    y + r * Math.sin((i / n) * TAU),
  ]);
const on = (r: number, a: number): Vec2 => [r * Math.cos(a), r * Math.sin(a)];
const closed = (points: Vec2[]): CutSource =>
  quantise({ tool: 'scissors', closed: true, points, keep: 0 });

/** A paper cut by hand: the centre out, a notch on each fold, a window, a V in the rim, a thin arm. */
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

const RANK = { whole: 2, pairs: 1, loose: 0 } as const;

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
        out.push({ style, where, amount, depth });
  }
  return out;
}

describe('decorations', () => {
  it('rounds to the document grid and leaves the bridge patterns leave', () => {
    expect(DECOR.grid).toBe(QUANT.length);
    expect(DECOR.bridge).toBe(PATTERN.bridge);
  });

  it('never leaves a paper looser, drops a piece or takes more than its share', () => {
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
        // The clean-up after a cut may take a sliver more than the holes themselves.
        expect(share).toBeLessThan(cap + 0.004);
      }
    }
    expect(cut).toBeGreaterThan(40);
  });

  it('works the same decoration out twice', () => {
    const { plan, paper } = cutByHand(6);
    for (const ask of everyAsk())
      expect(decorate(plan, paper, ask).removal).toEqual(decorate(plan, paper, ask).removal);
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
