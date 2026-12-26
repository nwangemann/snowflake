import { describe, expect, it } from 'vitest';
import { DECOR_SET, DECOR_SETS, DECOR_SET_IDS, dress, isDressed } from './decorSets.ts';
import { validateDocument } from './document.ts';
import { currentPaper, newHistory, tryCut, type History } from './history.ts';
import { joined, regionArea, sheetRegion } from './paper.ts';
import { STARTING_SHAPES } from './shapes.ts';
import { chooseSurprise } from './surprise.ts';

/** The seeded papers: 40 s on a quiet machine, 2.5 min on a busy one, longer on a very busy one. */
const SEEDED_TIMEOUT_MS = 900_000;
/** Every set tried on every plain sheet: under 1 s on a quiet machine, 5 on a very busy one. */
const OFFERED_TIMEOUT_MS = 20_000;

/** Papers of 2 to 13 cuts by Surprise, each wearing every set; the amounts walk their range. */
const SEEDED = { seeds: 14, seedScale: 1000, taps: 2, tapSpread: 12 };
const AMOUNTS = [0.5, 0, 0.25, 1, 0.75, 0.5, 0.9];
const RANK = { whole: 2, pairs: 1, loose: 0 } as const;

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

const share = (from: History, to: History): number =>
  (regionArea(currentPaper(from)) - regionArea(currentPaper(to))) /
  regionArea(sheetRegion(from.plan));

describe('sets of decorations', () => {
  it(
    'leave none of 210 seeded papers looser, drop no piece and keep to their share',
    () => {
      let papers = 0;
      let asked = 0;
      let offered = 0;
      for (const n of [4, 5, 6, 8, 12] as const) {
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
            const before = RANK[joined(history.plan, currentPaper(history))];
            for (const set of DECOR_SET_IDS) {
              const amount = AMOUNTS[asked++ % AMOUNTS.length]!;
              const made = dress(history, set, { amount });
              const label = `${n} ${shape} seed ${seed}: ${set} at ${amount}`;
              const { doc } = made.history;
              expect(doc.cuts.length - history.doc.cuts.length, label).toBe(made.parts);
              expect(validateDocument(doc), label).toEqual(doc);
              expect(made.fallen, label).toHaveLength(0);
              const after = RANK[joined(history.plan, currentPaper(made.history))];
              expect(after, label).toBeGreaterThanOrEqual(before);
              expect(share(history, made.history), label).toBeLessThanOrEqual(DECOR_SET.cap);
              if (isDressed(made)) offered++;
            }
          }
        }
      }
      expect(papers).toBe(210);
      expect(offered).toBeGreaterThan(asked / 2);
    },
    SEEDED_TIMEOUT_MS,
  );

  it(
    'are offered on every plain sheet, and not on one that wears them',
    { timeout: OFFERED_TIMEOUT_MS },
    () => {
      for (const n of [4, 5, 6, 8, 12] as const)
        for (const set of DECOR_SET_IDS) {
          const once = dress(newHistory(n), set);
          expect(isDressed(once), `${set} at ${n}`).toBe(true);
          expect(DECOR_SETS[set].length).toBeGreaterThanOrEqual(once.parts);
          const twice = dress(once.history, set);
          expect(isDressed(twice), `${set} at ${n} again`).toBe(false);
        }
    },
  );
});
