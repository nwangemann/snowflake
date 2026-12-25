// The keyboard's focus around something that is pending (a stamp, patches, a decoration). Enter
// cuts it, but only where Enter has nothing else to press: with the focus on no control, on the
// tile that asked for it, on an option just chosen for it (choosing it again does nothing), or on
// a button that a mouse pressed and left the focus on. On any other button Enter presses that
// button. A cut or a discard by a key on the ✓ or ✕ gives the focus back to the tile, so the next
// one is a key press away.

import { chosenTool } from '../input/keptFocus.ts';

/** Where a tile that asks for something stands. */
const TILES = '.options';
/** Where the options of what is pending stand. "Just here" is not one: it goes on and off. */
const OPTIONS = `${TILES}, .decor-where`;
/** What Enter presses. A slider is not among them: Enter does nothing to it. */
const PRESSED = 'button:not([role="slider"]), a[href], summary';

export interface PendingFocus {
  /** Something came to be pending: the tile that has the focus, if one has, asked for it. */
  asked: () => void;
  /** True when this press of Enter is for what is pending. A held key is never one. */
  confirms: (event: KeyboardEvent) => boolean;
  /** Hides the ✓ and ✕, giving the focus back when a key had one of them. */
  hide: () => void;
  dispose: () => void;
}

const controlAt = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(PRESSED) : null;

/** `actions` holds the ✓ and ✕. */
export function createPendingFocus(actions: HTMLElement): PendingFocus {
  let tile: HTMLElement | null = null;
  /** The control last pressed that Enter has nothing more to do to, while the focus stays on it. */
  let spent: HTMLElement | null = null;
  const onClick = (event: MouseEvent): void => {
    const control = controlAt(event.target);
    // A click made by a key has no count.
    spent = control && (event.detail > 0 || control.closest(OPTIONS)) ? control : null;
  };
  const onFocus = (event: FocusEvent): void => {
    if (event.target !== spent) spent = null;
  };
  // Before the button's own answer to the click: one that redraws itself (Sound changes its icon) would
  // leave the click aimed at a piece that is no longer in any button.
  document.addEventListener('click', onClick, { capture: true });
  document.addEventListener('focusin', onFocus);
  return {
    asked: () => {
      const at = document.activeElement;
      tile = at instanceof HTMLElement && at.closest(TILES) ? at : null;
    },
    confirms: (event) => {
      const control = controlAt(event.target);
      return !event.repeat && (control === null || control === tile || control === spent);
    },
    hide: () => {
      if (actions.hidden) return;
      const held = actions.querySelector(':focus-visible') !== null;
      actions.hidden = true;
      if (held) (tile?.isConnected ? tile : chosenTool())?.focus();
    },
    dispose: () => {
      document.removeEventListener('click', onClick, { capture: true });
      document.removeEventListener('focusin', onFocus);
    },
  };
}
