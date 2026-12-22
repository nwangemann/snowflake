// The arrow keys move the focus among a group of buttons laid out in rows, to the next one that way
// as they stand on the screen, however they have wrapped. Tab still visits every one of them. With
// nothing further that way the key is left to the browser, which may scroll.

import { ARROWS } from './constants.ts';

const WAYS: Readonly<Record<string, { axis: 'x' | 'y'; sign: 1 | -1 }>> = {
  ArrowRight: { axis: 'x', sign: 1 },
  ArrowLeft: { axis: 'x', sign: -1 },
  ArrowDown: { axis: 'y', sign: 1 },
  ArrowUp: { axis: 'y', sign: -1 },
};

/** A box as its start and end along the way moved, and across it. */
function spans(el: Element, axis: 'x' | 'y') {
  const { left, right, top, bottom } = el.getBoundingClientRect();
  return axis === 'x'
    ? { from: left, to: right, sideFrom: top, sideTo: bottom }
    : { from: top, to: bottom, sideFrom: left, sideTo: right };
}

/** Handles a key pressed on one of the buttons in `group`. */
export function arrowFocus(group: Element, event: KeyboardEvent): void {
  const way = WAYS[event.key];
  if (!way || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = [...group.querySelectorAll('button')];
  const from = buttons.find((button) => button === event.target);
  if (!from) return;
  const at = spans(from, way.axis);
  let next: HTMLButtonElement | null = null;
  let best = Infinity;
  for (const button of buttons) {
    const box = spans(button, way.axis);
    const gap = way.sign === 1 ? box.from - at.to : at.from - box.to;
    if (button === from || gap < -ARROWS.slack) continue;
    const aside = Math.abs((box.sideFrom + box.sideTo - at.sideFrom - at.sideTo) / 2);
    const inLine = box.sideFrom < at.sideTo && box.sideTo > at.sideFrom;
    // One in the same row or column comes before any that is not.
    const score = gap + ARROWS.asideWeight * aside + (inLine ? 0 : ARROWS.outOfLine);
    if (score < best) {
      best = score;
      next = button;
    }
  }
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
