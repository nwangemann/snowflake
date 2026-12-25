import { describe, expect, it } from 'vitest';
import { QUANT } from '../../core/document.ts';
import { FORMAT_LIMITS } from '../../core/formatLimits.ts';
import { DECORATE } from './constants.ts';

describe('the Decorate brush', () => {
  it('leaves patches of a size that a document may hold', () => {
    const [least, most] = FORMAT_LIMITS.patchSize;
    const size = Math.round(DECORATE.brush.radius * QUANT.length);
    expect(size).toBeGreaterThanOrEqual(least);
    expect(size).toBeLessThanOrEqual(most);
  });
});
