// The keyboard's focus around something that is pending (a stamp, patches, a decoration). Enter
// cuts it, but only where Enter has nothing else to press: with the focus on no control, or still
// on the tile that asked for it. On any other button Enter presses that button. A cut or a discard
// by a key on the ✓ or ✕ gives the focus back to the tile, so the next one is a key press away.

/** Where a tile that asks for something stands. */
const TILES = '.options';
/** What Enter presses. A slider is not among them: Enter does nothing to it. */
const PRESSED = 'button:not([role="slider"]), a[href], summary';

export interface PendingFocus {
  /** Something came to be pending: the tile that has the focus, if one has, asked for it. */
  asked: () => void;
  /** True when this press of Enter is for what is pending. A held key is never one. */
  confirms: (event: KeyboardEvent) => boolean;
  /** Hides the ✓ and ✕, giving the focus back when a key had one of them. */
  hide: () => void;
}

/** `actions` holds the ✓ and ✕. */
export function createPendingFocus(actions: HTMLElement): PendingFocus {
  let tile: HTMLElement | null = null;
  return {
    asked: () => {
      const at = document.activeElement;
      tile = at instanceof HTMLElement && at.closest(TILES) ? at : null;
    },
    confirms: (event) => {
      const control = event.target instanceof Element ? event.target.closest(PRESSED) : null;
      return !event.repeat && (control === null || control === tile);
    },
    hide: () => {
      if (actions.hidden) return;
      const held = actions.querySelector(':focus-visible') !== null;
      actions.hidden = true;
      if (!held) return;
      const back = tile?.isConnected ? tile : null;
      (back ?? document.querySelector<HTMLElement>('.tools [aria-pressed="true"]'))?.focus();
    },
  };
}
