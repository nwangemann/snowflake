// A decoration tried on the open flake: what is asked for when one of the card's tiles is pressed,
// and why a style could not be shown. It is the tool's own way of asking: the style at its usual
// place, amount and depth, a border moved in past any the flake already wears.

import { decorate, type DecorSpec, type DecorStyle } from '../core/decor.ts';
import { QUANT, type CutSource } from '../core/document.ts';
import { currentPaper, type History } from '../core/history.ts';
import type { StampId } from '../core/stamps.ts';
import { DECORATE } from './tools/constants.ts';
import { steppedDepth } from './tools/decorStack.ts';
import { ownCuts } from './tools/decorSuggest.ts';
import { rowStamp, usualSpec } from './tools/decorTile.ts';

/** The cut that puts `style` on the flake `h`; `tray` is the stamp chosen in the stamps' tray. */
export function borderCut(h: History, style: DecorStyle, tray: StampId): CutSource {
  const usual = usualSpec(style, { stamp: rowStamp(tray) });
  const spec: DecorSpec = { ...usual, depth: steppedDepth(ownCuts(h), usual) / QUANT.length };
  return { tool: 'decor', spec, keep: 0 };
}

/** What is said about a style that cut nothing on this flake. */
export function whyNot(h: History, cut: CutSource): string {
  const { lines } = DECORATE;
  if (cut.tool !== 'decor') return lines.nothing;
  return decorate(h.plan, currentPaper(h), cut.spec).refused === 'harm'
    ? lines.harm
    : lines.nothing;
}
