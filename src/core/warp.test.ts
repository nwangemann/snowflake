import { describe, expect, it } from 'vitest';
import { replayDocument, validateDocument, type FlakeDocument } from './document.ts';
import { OFFERED_ORDERS } from './symmetry.ts';
import { warpDocument } from './warp.ts';

/** One cut of every kind on a six-point fold, with a stroke that starts outside the wedge. */
const doc = validateDocument({
  version: 1,
  n: 6,
  cuts: [
    {
      tool: 'scissors',
      closed: false,
      points: [
        [0.35, -0.02],
        [0.42, 0.08],
        [0.5, -0.02],
      ],
      keep: 0,
    },
    {
      tool: 'scissors',
      closed: true,
      points: [
        [0.6, 0.14],
        [0.7, 0.16],
        [0.64, 0.22],
      ],
      keep: 0,
    },
    {
      tool: 'stamp',
      placement: { stamp: 'heart', x: 0.82, y: 0.1, size: 0.14, stretch: 1.25, rotation: -0.5 },
      keep: 0,
    },
    {
      tool: 'pattern',
      spec: {
        motif: 'dots',
        density: 0.5,
        angle: 0.3,
        patches: [{ shape: 'circle', x: 0.3, y: 0.08, size: 0.06 }],
      },
      keep: 0,
    },
  ],
} satisfies FlakeDocument)!;

describe('warp', () => {
  it('warping to the same order is the identity', () => {
    expect(warpDocument(doc, doc.n)).toEqual(doc);
  });

  it('warping to every offered order gives a valid document that replays', () => {
    for (const n of OFFERED_ORDERS) {
      const warped = warpDocument(doc, n);
      expect(warped).not.toBeNull();
      expect(warped!.n).toBe(n);
      expect(validateDocument(warped)).toEqual(warped);
      const { papers } = replayDocument(warped!);
      expect(papers).toHaveLength(doc.cuts.length + 1);
    }
  });
});
