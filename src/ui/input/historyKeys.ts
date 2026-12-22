// The undo and redo keys (S5): ⌘/Ctrl+Z undoes, ⇧⌘Z and Ctrl+Y redo. They act only when no
// text field has focus and `enabled` allows (not while the flake is playing or open, nor under an
// open panel). A held key goes on with the keyboard's own repeats until the action says to stop; it
// then does nothing more until it is pressed again.

export interface HistoryKeyActions {
  /** `repeat` is true while the key is held and the keyboard repeats it; false stops the hold. */
  undo: (repeat: boolean) => boolean;
  redo: (repeat: boolean) => boolean;
  enabled: () => boolean;
}

const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Listens on the window; returns a function that stops. */
export function attachHistoryKeys(actions: HistoryKeyActions): () => void {
  let stopped = false;
  const run = (event: KeyboardEvent, action: 'undo' | 'redo'): void => {
    event.preventDefault();
    if (event.repeat && stopped) return;
    stopped = !actions[action](event.repeat);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (isTextField(event.target) || event.altKey || !actions.enabled()) return;
    const command = event.metaKey || event.ctrlKey;
    if (!command) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      run(event, event.shiftKey ? 'redo' : 'undo');
    } else if (key === 'y' && event.ctrlKey && !event.metaKey) {
      run(event, 'redo');
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
