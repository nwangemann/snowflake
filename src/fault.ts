// The way to the fault page in `index.html`, which shows by itself when this code never runs.

import type { Trouble } from './scene/Stage.ts';
import { useStore } from './state/store.ts';

declare global {
  interface Window {
    snowFault?: {
      /** The app's script has run: failures from here on are told by the app. */
      started: () => void;
      /** The app's style sheet has loaded. */
      styled: () => boolean;
      /** The app is about to show: what was said while the page loaded is taken back. */
      opened: () => void;
      /**
       * Covers the page. Only `lost` can be taken back. `other` is true while a saved or shared
       * snowflake is on show: the paper on the table is then never offered to be set aside.
       */
      show: (what: Trouble | 'webgl', other: boolean) => void;
      clear: () => void;
    };
  }
}

/**
 * Calls `open` once the app's style sheet has loaded. WebKit runs the script without it. If it never
 * loads, the fault page says so and the app does not open. The dev server has no such file.
 */
export function whenStyled(open: () => void): void {
  const style = document.querySelector<HTMLLinkElement>('link[data-app="style"]');
  // Its `sheet` does not tell: WebKit and Firefox give an empty one to a file that is about to fail.
  if (style && window.snowFault?.styled() === false) {
    style.addEventListener('load', () => whenStyled(open), { once: true });
    return;
  }
  window.snowFault?.opened();
  open();
}

/** True while something else than the visitor's own work is on show. */
const showsOther = (): boolean => useStore.getState().origin !== 'work';

/** What the stage says of itself. */
export function showTrouble(trouble: Trouble | null): void {
  if (trouble) window.snowFault?.show(trouble, showsOther());
  else window.snowFault?.clear();
}

/** True when the browser can make a WebGL context for the stage. */
export function hasWebGL(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

/** React has taken the app off the page. */
export function showBroken(error: unknown): void {
  reportError(error);
  // The app is still listening here, and is about to stop. The visit ends as a closed page's does:
  // what is not saved yet is saved.
  window.dispatchEvent(new Event('pagehide'));
  window.snowFault?.show(hasWebGL() ? 'broken' : 'webgl', showsOther());
}
