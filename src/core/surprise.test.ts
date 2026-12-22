import { describe, expect, it } from 'vitest';
import { commit, currentPaper, newHistory, tryCut } from './history.ts';
import { sheetRim } from './shapes.ts';
import { OFFERED_ORDERS } from './symmetry.ts';
import type { CutSource } from './document.ts';
import { bridgeWithin } from './calm.ts';
import { removalOf } from './document.ts';
import { regionArea, toRings, type Region } from './paper.ts';
import {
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

/** The farthest point of a paper from the centre. */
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
      let history = newHistory(n, shapes[(i + seed) % shapes.length]);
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
        });
        history = tried.history;
      }
    }
  }
  return taps;
}

/** The shares taken by the taps made with the sheet's progress in a range. */
const shares = (from: number, until: number): number[] =>
  arcTaps()
    .filter((tap) => tap.p >= from && tap.p < until)
    .map((tap) => tap.share);

const mean = (values: number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

describe('chooseSurprise', () => {
  it('builds a trim on a pointed sheet without leaving its rim', () => {
    // A trim follows the rim by angle; on a narrow pointed sheet the angle once ran past the fold.
    for (const n of OFFERED_ORDERS) {
      for (const seed of [5, 9, 10]) {
        const random = seeded(seed);
        let history = newHistory(n, 'pointed');
        for (let tap = 0; tap < 12; tap++) {
          const found = chooseSurprise(history.plan, currentPaper(history), random, history);
          if (typeof found === 'string') continue;
          expect(found.guide.flat().every(Number.isFinite)).toBe(true);
          history = commit(history, found.source);
        }
      }
    }
  });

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

  it('cuts no pattern whose holes stand closer than the bridge', () => {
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
            const holes = toRings(removalOf(found.source, paper));
            const { bridge } = SURPRISE.guards;
            expect(bridgeWithin(holes, bridge)).toBeGreaterThanOrEqual(bridge);
          }
          history = commit(history, found.source);
        }
      }
    }
    expect(patterns).toBeGreaterThan(0);
  });

  it('takes less with each cut the further a sheet is on its arc', () => {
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
    expect(Math.min(...shaping, ...detailing, ...adorning)).toBeGreaterThanOrEqual(adorn.share[0]);
  });

  it('only adorns from the last stage on: the reach stays and no piece falls', () => {
    const adorning = arcTaps().filter((tap) => tap.p >= SURPRISE.arc.detail.until);
    expect(adorning.length).toBeGreaterThan(10);
    for (const tap of adorning) {
      expect(tap.reachAfter).toBeCloseTo(tap.reachBefore, 3);
      expect(tap.loose).toBeLessThanOrEqual(SURPRISE.guards.speck);
    }
  });
});
