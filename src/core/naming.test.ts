import { describe, expect, it } from 'vitest';
import { documentBytes } from './codec.ts';
import type { FlakeDocument } from './document.ts';
import { nameOf, pickOf } from './naming.ts';

const doc: FlakeDocument = {
  version: 1,
  n: 6,
  cuts: [
    {
      tool: 'scissors',
      closed: false,
      points: [
        [0.25, -0.0625],
        [0.5, 0.125],
      ],
      keep: 0,
    },
    {
      tool: 'stamp',
      placement: { stamp: 'heart', x: 0.75, y: 0.125, size: 0.125, stretch: 1, rotation: 0 },
      keep: 0,
    },
  ],
};

describe('naming', () => {
  it('gives a fixed document a fixed name and number', () => {
    expect([...documentBytes(doc)]).toEqual([
      1, 6, 2, 0, 2, 128, 64, 255, 15, 128, 64, 128, 48, 1, 6, 128, 192, 1, 128, 32, 128, 32, 128,
      2, 0,
    ]);
    expect(nameOf(doc)).toEqual({ name: 'Sleeping Fern', number: 79231, label: 'No. 79,231' });
    expect(nameOf({ version: 1, n: 6, cuts: [] })).toEqual({
      name: 'Hearth Lullaby',
      number: 65618,
      label: 'No. 65,618',
    });
  });

  it('gives a fixed document fixed picks, the second apart from the first', () => {
    expect([pickOf(doc, 3), pickOf(doc, 10, 'second')]).toEqual([2, 7]);
    expect(pickOf(doc, 10, 'second')).toBe(pickOf(doc, 10, 'second'));
    // Documents that share a first pick do not share the second: every pair of picks turns up.
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const other: FlakeDocument = {
        version: 1,
        n: 6,
        cuts: [
          {
            tool: 'scissors',
            closed: false,
            points: [
              [i / 1024, 0],
              [0.75, 0.125],
            ],
            keep: 0,
          },
        ],
      };
      seen.add(`${pickOf(other, 3)}-${pickOf(other, 10, 'second')}`);
    }
    expect(seen.size).toBe(30);
  });
});
