import { describe, expect, it } from 'vitest';
import { commit, currentPaper, newHistory } from './history.ts';
import { OFFERED_ORDERS } from './symmetry.ts';
import { chooseSurprise, type Random } from './surprise.ts';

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
});
