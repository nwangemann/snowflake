// The way to the fault page in `index.html`, which shows by itself when this code never runs.

import type { Trouble } from './scene/Stage.ts';

declare global {
  interface Window {
    snowFault?: {
      /** The app's script has run: failures from here on are told by the app. */
      started: () => void;
      /** Covers the page. Only `lost` can be taken back. */
      show: (what: Trouble | 'webgl') => void;
      clear: () => void;
    };
  }
}

/** What the stage says of itself. */
export function showTrouble(trouble: Trouble | null): void {
  if (trouble) window.snowFault?.show(trouble);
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
  window.snowFault?.show(hasWebGL() ? 'broken' : 'webgl');
}
