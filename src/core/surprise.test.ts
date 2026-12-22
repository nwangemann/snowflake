import { describe, expect, it } from 'vitest';
import { commit, currentPaper, newHistory } from './history.ts';
import { sheetRim } from './shapes.ts';
import { OFFERED_ORDERS } from './symmetry.ts';
import type { CutSource } from './document.ts';
import { chooseSurprise, surpriseRefusal, type Random } from './surprise.ts';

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
});
