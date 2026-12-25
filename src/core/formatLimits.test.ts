import { describe, expect, it } from 'vitest';
import { DECOR_STYLE, DECOR_STYLES } from './decor.ts';
import { DECOR_SETS, type SetPart } from './decorSets.ts';
import { QUANT, depthSteps } from './document.ts';
import { FORMAT_LIMITS, type FormatLimits, type StepRange } from './formatLimits.ts';
import { PATTERN } from './patterns.ts';
import { STAMP_LIMITS } from './stamps.ts';
import { SURPRISE } from './surprise.ts';

/**
 * The ranges of the first links, written out a second time so that narrowing the table fails
 * here. Nothing in this copy may ever be made narrower; a style added later adds its own line.
 */
const BORDER = { places: ['rim', 'windows', 'all'], depth: [492, 1474] } as const;
const EDGE = { places: ['rim'], depth: [328, 983] } as const;
const FILL = { places: ['open'], depth: [0, 0] } as const;
const FIRST: FormatLimits = {
  patchSize: [655, 6554],
  stampSize: [492, 9830],
  stampStretch: [90, 717],
  decorPatches: [0, 16],
  decor: {
    beads: BORDER,
    scallops: EDGE,
    echo: BORDER,
    graded: FILL,
    pinking: EDGE,
    fringe: EDGE,
    picots: EDGE,
    eyelets: BORDER,
    stitches: BORDER,
    teardrops: BORDER,
    leaves: BORDER,
    ladder: BORDER,
    stamps: BORDER,
    rings: FILL,
    rays: FILL,
  },
};

/** Expects `inner` to lie within `outer`, both ends included. */
function expectWithin(inner: StepRange, outer: StepRange, what: string): void {
  expect(inner[0], `${what}: least`).toBeGreaterThanOrEqual(outer[0]);
  expect(inner[1], `${what}: greatest`).toBeLessThanOrEqual(outer[1]);
  expect(inner[0], `${what}: order`).toBeLessThanOrEqual(inner[1]);
}

/** A tool's range as the document rounds its ends. */
const stepsOf = (least: number, greatest: number, steps: number): StepRange => [
  Math.round(least * steps),
  Math.round(greatest * steps),
];

const RANGES = ['patchSize', 'stampSize', 'stampStretch', 'decorPatches'] as const;

describe('format limits', () => {
  it('still hold everything the first links could hold', () => {
    for (const key of RANGES) expectWithin(FIRST[key], FORMAT_LIMITS[key], key);
    for (const style of DECOR_STYLES) {
      const first = FIRST.decor[style];
      const now = FORMAT_LIMITS.decor[style];
      expectWithin(first.depth, now.depth, style);
      expect(now.places, style).toEqual(expect.arrayContaining([...first.places]));
    }
  });

  it("hold every range the tools' own tables offer", () => {
    const { patchSize, stampSize, stampStretch, decorPatches, decor } = FORMAT_LIMITS;
    const { minPatch, maxPatch, defaultPatch } = PATTERN;
    expectWithin(stepsOf(minPatch, maxPatch, QUANT.length), patchSize, 'patch size');
    expectWithin(stepsOf(defaultPatch, defaultPatch, QUANT.length), patchSize, 'usual patch');
    const { minSize, maxSize, minStretch, maxStretch, defaultSize } = STAMP_LIMITS;
    expectWithin(stepsOf(minSize, maxSize, QUANT.length), stampSize, 'stamp size');
    expectWithin(stepsOf(defaultSize, defaultSize, QUANT.length), stampSize, 'usual stamp');
    expectWithin(stepsOf(minStretch, maxStretch, QUANT.ratio), stampStretch, 'stamp stretch');
    for (const style of DECOR_STYLES) {
      expectWithin(depthSteps(style), decor[style].depth, style);
      expect(decor[style].places, style).toEqual(
        expect.arrayContaining([...DECOR_STYLE[style].places]),
      );
    }
    for (const [id, parts] of Object.entries<readonly SetPart[]>(DECOR_SETS))
      for (const { style, where } of parts) expect(decor[style].places, id).toContain(where);
    // Surprise draws sizes of its own.
    const { stampFloor, stampMost, arc, adorn } = SURPRISE;
    expectWithin(stepsOf(stampFloor, stampMost, QUANT.length), stampSize, 'Surprise: stamp');
    for (const { patch } of [arc.shape, arc.detail, arc.adorn])
      expectWithin(stepsOf(patch[0], patch[1], QUANT.length), patchSize, 'Surprise: patch');
    expectWithin([0, adorn.patches], decorPatches, 'Surprise: patches');
  });

  it('weigh a pattern by a whole wedge that never grows', () => {
    // A larger one makes links already sent heavier, and could refuse them.
    expect(PATTERN.wholePatch).toBeLessThanOrEqual(0.4);
  });
});
