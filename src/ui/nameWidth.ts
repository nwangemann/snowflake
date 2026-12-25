// How wide a snowflake's name is in the serif it is set in, which is another one on every system:
// measured on a canvas, so that the style sheet can set a long name small enough for one line.

import { nameType } from '../design/tokens.ts';

/** The size the measuring is done at, in pixels: large, so rounding does not show. */
const MEASURED_PX = 100;

let ctx: CanvasRenderingContext2D | null = null;

/** The width of `name` in ems, with a little to spare. */
export function emsOf(name: string): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return 0;
  ctx.font = `${nameType.weight} ${MEASURED_PX}px ${nameType.family}`;
  return (ctx.measureText(name).width / MEASURED_PX) * (1 + nameType.slack);
}
