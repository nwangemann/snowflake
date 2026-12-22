// What a control's tooltip says: its name and its key. `tooltip.ts` shows them.

/** A key as it is shown, and as `aria-keyshortcuts` spells it. */
export interface Shortcut {
  shown: string;
  aria: string;
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export const letterKey = (key: string): Shortcut => {
  const shown = key.toUpperCase();
  return { shown, aria: shown };
};

export const ESCAPE: Shortcut = { shown: 'Esc', aria: 'Escape' };

/** The keys of Undo and Redo as `input/historyKeys.ts` reads them. */
export const HISTORY_KEYS: Readonly<Record<'undo' | 'redo', Shortcut>> = MAC
  ? { undo: { shown: '⌘Z', aria: 'Meta+Z' }, redo: { shown: '⇧⌘Z', aria: 'Meta+Shift+Z' } }
  : {
      undo: { shown: 'Ctrl+Z', aria: 'Control+Z' },
      redo: { shown: 'Ctrl+Y', aria: 'Control+Y' },
    };

/** The attributes that give a control its tooltip. */
export const tip = (name: string, key?: Shortcut) => ({
  'data-tip': name,
  'data-tip-key': key?.shown,
  'aria-keyshortcuts': key?.aria,
});
