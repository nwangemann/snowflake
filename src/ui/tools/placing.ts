// Placing by keys, shared by the stamps and the patches: where a new one goes, and what an arrow
// or a size key does to the one in hand.

import { currentPaper, type History } from '../../core/history.ts';
import { containsPoint } from '../../core/paper.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { freeCentre, paperToScreen, screenToPaper } from '../../scene/view.ts';
import { STAMPS } from './constants.ts';
import type { OverlayPort } from './tool.ts';

/** The way each arrow key points, on the screen. */
export const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Larger or smaller. */
export const SCALES: Readonly<Record<string, 1 | -1>> = { '+': 1, '=': 1, '-': -1, _: -1 };

/** The centre of the visible paper: the middle of the free area if that is on the paper, else the wedge's middle. */
export function visibleCentre(port: OverlayPort, h: History): Vec2 {
  const frame = port.getFrame();
  const view = port.getView();
  if (frame && view) {
    const c = freeCentre(frame.width, frame.height, frame.insets);
    const at = screenToPaper(frame, view, c.x, c.y);
    if (containsPoint(currentPaper(h), at)) return at;
  }
  const w = h.plan.wedge;
  return [w.reduce((s, p) => s + p[0], 0) / w.length, w.reduce((s, p) => s + p[1], 0) / w.length];
}

/** Where an arrow key moves what stands `at`: 2 px on the screen, 10 with Shift. */
export function nudged(port: OverlayPort, at: Vec2, event: KeyboardEvent): Vec2 {
  const frame = port.getFrame();
  const view = port.getView();
  const way = ARROWS[event.key];
  if (!frame || !view || !way) return at;
  const step = event.shiftKey ? STAMPS.keys.nudgeShiftPx : STAMPS.keys.nudgePx;
  const [x, y] = paperToScreen(frame, view, at);
  return screenToPaper(frame, view, x + way[0] * step, y + way[1] * step);
}
