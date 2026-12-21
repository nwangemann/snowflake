import { describe, expect, it } from 'vitest';
import { contrast } from './contrast.ts';
import { colors } from './tokens.ts';

describe('contrast', () => {
  it('reads paper on night at 12:1 or better', () => {
    expect(contrast(colors.paper, colors.night)).toBeGreaterThanOrEqual(12);
  });

  it('runs from 1 (same colour) to 21 (black on white)', () => {
    expect(contrast('#15111A', '#15111A')).toBeCloseTo(1, 12);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 12);
  });
});
