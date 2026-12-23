// The same paper in every engine: what a browser makes of the core, as text to compare.
//
// A paper is replayed from its document, and the replay passes through each engine's own
// `Math.sin`, `Math.cos`, `Math.atan2` and `Math.acos` before a point is rounded to the grid.
// The engines do not agree to the last digit, so a paper could in principle differ between the
// phone that made a link and the laptop that opens it. `probe` walks every such path and
// returns one short value for each; `engines.spec.ts` runs it in Node and in the browser and
// expects the two to match.
//
// This file is bundled and run inside a page, so it imports the core only.

import { LINK_FIXTURES } from '../../src/core/codec.fixtures.ts';
import { decode, encode } from '../../src/core/codec.ts';
import {
  quantise,
  replayDocument,
  type CutSource,
  type FlakeDocument,
} from '../../src/core/document.ts';
import { currentPaper, newHistory, tryCut } from '../../src/core/history.ts';
import { documentId, nameOf } from '../../src/core/naming.ts';
import { unfold, type GridPoint, type Region } from '../../src/core/paper.ts';
import { MOTIFS } from '../../src/core/patterns.ts';
import { STARTING_SHAPES, startingShape } from '../../src/core/shapes.ts';
import { STAMP_IDS } from '../../src/core/stamps.ts';
import { chooseSurprise } from '../../src/core/surprise.ts';
import { OFFERED_ORDERS, foldPlan, type SymmetryOrder } from '../../src/core/symmetry.ts';
import { traitsOf } from '../../src/core/traits.ts';
import { warpDocument } from '../../src/core/warp.ts';

const TAU = Math.PI * 2;

/** Every order a document can hold; `OFFERED_ORDERS` leaves out 3. */
const ALL_ORDERS: readonly SymmetryOrder[] = [3, 4, 5, 6, 8, 12];

/** Steps in a turn, as the document's angles are stored. */
const TURN_STEPS = 4096;

/**
 * What the sweeps cover. Each walks a few values that share no factor with the others, so the
 * turns, sizes and places come in many combinations without a nested loop over all of them.
 */
const SWEEP = {
  stamp: {
    /** One stamp every this many turn steps: 111 turns of each stamp on each order. */
    turnStride: 37,
    x: { from: 0.12, step: 0.013, count: 7 },
    y: { from: 0.25, step: 0.031, count: 11 },
    size: { from: 0.05, step: 0.021, count: 5 },
    stretch: { from: 0.6, step: 0.2, count: 9 },
  },
  pattern: {
    /** One lattice angle every this many turn steps: 13 angles. */
    turnStride: 341,
    densities: [0, 0.37, 1],
    /** How far out the one patch sits, on the wedge's middle line. */
    reach: 0.5,
    size: { from: 0.08, step: 0.04, count: 4 },
  },
  surprise: {
    /** Seeded papers of each order and starting shape. */
    seeds: 6,
    /** Cuts asked for: `base + seed * perSeed`. */
    base: 4,
    perSeed: 3,
    /** The seed of a paper: `seed * seedScale + order`. */
    seedScale: 1000,
  },
} as const;

const walk = (range: { from: number; step: number; count: number }, i: number): number =>
  range.from + (i % range.count) * range.step;

const before = (a: GridPoint, b: GridPoint): number => a.x - b.x || a.y - b.y;

/**
 * FNV-1a, 32 bits, over a paper's rings on the integer grid. Each ring is first turned to start
 * at its lowest point and the rings sorted, so two papers that differ only in where a ring
 * starts hash alike.
 */
function paperHash(region: Region): string {
  const rings = region
    .map((ring) => {
      let first = 0;
      ring.forEach((p, i) => {
        if (before(p, ring[first]!) < 0) first = i;
      });
      return ring.map((_, i) => ring[(first + i) % ring.length]!);
    })
    .toSorted((a, b) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const d = before(a[i]!, b[i]!);
        if (d !== 0) return d;
      }
      return a.length - b.length;
    });
  let h = 0x811c9dc5;
  const put = (v: number): void => {
    for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((v >> (k * 8)) & 255), 0x01000193) >>> 0;
  };
  for (const ring of rings) {
    put(ring.length);
    for (const p of ring) {
      put(p.x);
      put(p.y);
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** Many hashes folded into one short value. */
function fold(text: string): string {
  let h = 0;
  for (let k = 0; k < text.length; k++) h = (Math.imul(h, 31) + text.charCodeAt(k)) >>> 0;
  return h.toString(16);
}

const lastPaper = (doc: FlakeDocument): Region => replayDocument(doc).papers.at(-1)!;

const oneCut = (n: SymmetryOrder, source: CutSource): FlakeDocument => ({
  version: 1,
  n,
  cuts: [quantise(source)],
});

/** A small seeded random source (mulberry32), the same in every engine. */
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

/**
 * Papers cut by Surprise from seeded random sources. Making them runs code that replaying does
 * not, so they are made once, in Node, and handed to each engine to replay.
 */
export function surpriseDocuments(): FlakeDocument[] {
  const { seeds, base, perSeed, seedScale } = SWEEP.surprise;
  const docs: FlakeDocument[] = [];
  for (const n of OFFERED_ORDERS) {
    for (const shape of STARTING_SHAPES) {
      for (let seed = 1; seed <= seeds; seed++) {
        let history = newHistory(n, shape);
        const random = seeded(seed * seedScale + n);
        for (let i = 0; i < base + seed * perSeed; i++) {
          const found = chooseSurprise(history.plan, currentPaper(history), random, history);
          if (found === 'ready') break;
          history = tryCut(history, found.source).history;
        }
        docs.push(history.doc);
      }
    }
  }
  return docs;
}

/** One value for each thing an engine could get wrong, keyed by what it covers. */
export async function probe(docs: readonly FlakeDocument[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};

  // Each link fixture, from its link text: the paper, its id and name, the text it encodes back
  // to, the starting shape it is read as, and the open snowflake.
  for (const fixture of LINK_FIXTURES) {
    const doc = (await decode(fixture.raw))!;
    const { plan, papers } = replayDocument(doc);
    const paper = papers.at(-1)!;
    const named = nameOf(doc);
    const sameText = (await encode(doc, { compress: false })) === fixture.raw;
    out[`fixture:${fixture.key}`] = [
      paperHash(paper),
      documentId(doc),
      named.name,
      named.number,
      sameText,
      startingShape(doc),
    ].join('|');
    out[`open:${fixture.key}`] = paperHash(unfold(plan, paper));
    out[`traits:${fixture.key}`] = JSON.stringify(traitsOf(fixture.document, plan, paper));
    for (const n of OFFERED_ORDERS) {
      const warped = warpDocument(fixture.document, n);
      out[`dialled:${fixture.key}:${n}`] =
        warped === null ? 'null' : `${documentId(warped)}|${paperHash(lastPaper(warped))}`;
    }
  }

  // Every starting shape at every order, folded and open.
  for (const n of ALL_ORDERS) {
    for (const shape of STARTING_SHAPES) {
      const history = newHistory(n, shape);
      const paper = currentPaper(history);
      out[`shape:${n}:${shape}`] = [
        documentId(history.doc),
        startingShape(history.doc),
        paperHash(paper),
        paperHash(unfold(history.plan, paper)),
      ].join('|');
    }
  }

  // Every stamp at many turns, sizes, stretches and places.
  let stampIndex = 0;
  for (const n of OFFERED_ORDERS) {
    for (const stamp of STAMP_IDS) {
      let hashes = '';
      for (let turn = 0; turn < TURN_STEPS; turn += SWEEP.stamp.turnStride) {
        stampIndex++;
        const doc = oneCut(n, {
          tool: 'stamp',
          keep: 0,
          placement: {
            stamp,
            x: walk(SWEEP.stamp.x, stampIndex),
            y: walk(SWEEP.stamp.y, stampIndex),
            size: walk(SWEEP.stamp.size, stampIndex),
            stretch: walk(SWEEP.stamp.stretch, stampIndex),
            rotation: (turn / TURN_STEPS) * TAU,
          },
        });
        hashes += paperHash(lastPaper(doc));
      }
      out[`stamp:${n}:${stamp}`] = fold(hashes);
    }
  }

  // Every motif at many angles and densities, in round and square patches.
  for (const n of OFFERED_ORDERS) {
    const middle = foldPlan(n).omega / 2;
    for (const motif of MOTIFS) {
      let hashes = '';
      let patchIndex = 0;
      for (let turn = 0; turn < TURN_STEPS; turn += SWEEP.pattern.turnStride) {
        for (const density of SWEEP.pattern.densities) {
          patchIndex++;
          const doc = oneCut(n, {
            tool: 'pattern',
            keep: 0,
            spec: {
              motif,
              density,
              angle: (turn / TURN_STEPS) * TAU,
              patches: [
                {
                  shape: patchIndex % 2 === 1 ? 'circle' : 'square',
                  x: SWEEP.pattern.reach * Math.cos(middle),
                  y: SWEEP.pattern.reach * Math.sin(middle),
                  size: walk(SWEEP.pattern.size, patchIndex),
                },
              ],
            },
          });
          hashes += paperHash(lastPaper(doc));
        }
      }
      out[`pattern:${n}:${motif}`] = fold(hashes);
    }
  }

  // Papers of many cuts, made elsewhere: replayed, opened, named and described here.
  docs.forEach((doc, i) => {
    const { plan, papers } = replayDocument(doc);
    const paper = papers.at(-1)!;
    out[`surprise:${i}`] = [
      paperHash(paper),
      paperHash(unfold(plan, paper)),
      documentId(doc),
      nameOf(doc).name,
      JSON.stringify(traitsOf(doc, plan, paper)),
    ].join('|');
  });

  return out;
}
