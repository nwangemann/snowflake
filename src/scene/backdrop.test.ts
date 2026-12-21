import { describe, expect, it } from 'vitest';
import { contrast, luminance } from '../design/contrast.ts';
import { colors } from '../design/tokens.ts';
import {
  clampLuminance,
  PAPER_ZONE_MAX_LUMINANCE,
  paperZoneColors,
  withGrain,
} from './backdrop.ts';

describe('backdrop paper zone', () => {
  it.each(['table', 'window'] as const)('keeps every %s colour dark enough for paper', (mode) => {
    for (const c of paperZoneColors(mode)) {
      expect(luminance(c)).toBeLessThanOrEqual(PAPER_ZONE_MAX_LUMINANCE);
      expect(contrast(colors.paper, c)).toBeGreaterThanOrEqual(12);
    }
  });

  it('leaves dark colours alone and darkens bright ones to the limit', () => {
    expect(clampLuminance(colors.night)).toBe(colors.night);
    const bright = clampLuminance('#FFD090');
    expect(luminance(bright)).toBeLessThanOrEqual(PAPER_ZONE_MAX_LUMINANCE);
    expect(luminance(bright)).toBeGreaterThan(PAPER_ZONE_MAX_LUMINANCE * 0.9);
  });

  it('counts the grain: the lamp with grain still passes', () => {
    expect(luminance(withGrain(colors.lamp))).toBeLessThanOrEqual(PAPER_ZONE_MAX_LUMINANCE);
  });
});
