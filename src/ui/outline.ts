// The open flake's outline as a path, worked out once per flake and shared by everything small
// that is drawn from it: the seal on the card and the copies in the snow. It is asked for as the
// flake starts to open, so it waits until a frame has been shown, and never holds up the tap.

import { layersPath } from '../core/drawing.ts';
import { currentPaper, type History } from '../core/history.ts';
import { OPEN_SPIN } from '../scene/layout.ts';
import { OUTLINE } from './constants.ts';

/** Resolves in a task of its own, after the next frame has been handed to the screen. */
export const afterFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve));
  });

const made = new WeakMap<History, Promise<string>>();

/** A flake's outline, upright, in paper units; fill it by the non-zero rule. */
export function outlineOf(history: History): Promise<string> {
  let path = made.get(history);
  if (!path) {
    path = afterFrame().then(() =>
      layersPath(history.plan, currentPaper(history), OPEN_SPIN, OUTLINE.decimals),
    );
    made.set(history, path);
  }
  return path;
}
