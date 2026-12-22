import { describe, expect, it } from 'vitest';
import { contrast, over } from './contrast.ts';
import { colors, controlStates } from './tokens.ts';

describe('contrast', () => {
  it('reads paper on night at 12:1 or better', () => {
    expect(contrast(colors.paper, colors.night)).toBeGreaterThanOrEqual(12);
  });

  it('runs from 1 (same colour) to 21 (black on white)', () => {
    expect(contrast('#15111A', '#15111A')).toBeCloseTo(1, 12);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 12);
  });
});

describe('control states', () => {
  const { veil, rest, hover, pressed, on } = controlStates;
  // Panels let a little of the backdrop through; the lamp pool is the brightest thing behind them.
  const [r, g, b, alpha] = colors.panel.match(/[\d.]+/g)!.map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const panel = `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
  const grounds = [colors.night, colors.lamp].map((under) => over(panel, alpha, under));

  for (const [state, wash, onWash] of [
    ['rest', rest.veil, rest.veil],
    ['hover', hover.veil, on.hoverVeil],
    ['pressed', pressed.veil, on.pressedVeil],
  ] as const) {
    it(`reads text on every control at 4.5:1 or better: ${state}`, () => {
      for (const ground of grounds) {
        const off = over(veil.color, wash, ground);
        expect(contrast(colors.ink, off)).toBeGreaterThanOrEqual(4.5);
        const chosen = over(veil.color, onWash, over(colors.amber, on.fill, ground));
        expect(contrast(colors.amber, chosen)).toBeGreaterThanOrEqual(4.5);
      }
      const filled = over(veil.color, wash, colors.amber);
      expect(contrast(colors.amberInk, filled)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('draws the outline and the mark of a control that is on at 3:1 or better', () => {
    for (const ground of grounds) {
      expect(contrast(colors.amber, ground)).toBeGreaterThanOrEqual(3);
      expect(contrast(colors.amber, over(colors.amber, on.fill, ground))).toBeGreaterThanOrEqual(3);
    }
  });
});
