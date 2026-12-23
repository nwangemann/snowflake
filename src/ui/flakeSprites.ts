// Small pictures of the open flake, filled from its outline into 2D canvases: two for its copies
// in the snow behind it, one for the sprites of the snow burst.

import { DRAWING } from '../core/drawing.ts';
import { colors } from '../design/tokens.ts';
import { COPIES, type FlakeCopies } from '../scene/backdrop.ts';
import { BURST, MAX_PIXEL_RATIO } from '../scene/layout.ts';

export interface FlakeSprites {
  copies: FlakeCopies;
  burst: OffscreenCanvas;
}

/** The outline filled into a square canvas `side` pixels wide, with the drawing's margin. */
function fillInto(outline: Path2D, side: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(side, side);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const scale = side / (2 * DRAWING.half);
    ctx.setTransform(scale, 0, 0, scale, side / 2, side / 2);
    ctx.fillStyle = colors.paper;
    ctx.fill(outline);
  }
  return canvas;
}

/** The pictures of one flake, from its outline (`outlineOf`), each as wide as it is ever shown. */
export function makeSprites(path: string): FlakeSprites {
  const outline = new Path2D(path);
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  return {
    copies: {
      small: fillInto(outline, Math.ceil(COPIES.smallSize[1] * ratio)).transferToImageBitmap(),
      large: fillInto(outline, Math.ceil(COPIES.largeSize[1] * ratio)).transferToImageBitmap(),
    },
    burst: fillInto(outline, BURST.pixels),
  };
}
