import { describe, expect, it } from 'vitest';
import { documentBytes } from './codec.ts';
import type { FlakeDocument } from './document.ts';
import { nameOf } from './naming.ts';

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
});
