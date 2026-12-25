// Where the confirm and discard buttons of a pending stamp or pattern go: centered under what is
// pending; above it when below would run into the messages at the foot of the free area; beside
// it when neither fits; and failing all of those, inside the free area as near below as it can.

import type { ViewFrame } from '../../scene/view.ts';
import { STAMPS } from './constants.ts';

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(Math.max(v, lo), Math.max(lo, hi));

/** A box on screen, in CSS pixels. */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The buttons' top-left corner, in CSS pixels, for a pending shape whose drawing (with its
 * handles) fills `box` on screen. `dock` is how much of the foot of the free area to keep clear.
 */
export function actionsAt(
  frame: ViewFrame,
  box: ScreenBox,
  dock: number = STAMPS.actions.dock,
): { left: number; top: number } {
  const { size, gap, between, edge } = STAMPS.actions;
  const width = size * 2 + between;
  const ceiling = frame.insets.top + edge;
  const floor = frame.height - frame.insets.bottom - dock;
  const leftmost = frame.insets.left + edge;
  const rightmost = frame.width - frame.insets.right - edge;
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const x = clamp(cx - width / 2, leftmost, rightmost - width);
  const below = { left: x, top: box.bottom + gap };
  const tries = [
    below,
    { left: x, top: box.top - gap - size },
    { left: box.right + gap, top: cy - size / 2 },
    { left: box.left - gap - width, top: cy - size / 2 },
  ];
  const fits = (at: { left: number; top: number }): boolean =>
    at.top >= ceiling &&
    at.top + size <= floor &&
    at.left >= leftmost &&
    at.left + width <= rightmost;
  const at = tries.find(fits);
  if (at) return at;
  return { left: x, top: clamp(below.top, ceiling, floor - size) };
}
