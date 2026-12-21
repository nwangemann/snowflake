// The undo and redo keys (S5): ⌘/Ctrl+Z undoes, ⇧⌘Z and Ctrl+Y redo. They act only when no
// text field has focus and `enabled` allows (not while the flake is playing or open).

export interface HistoryKeyActions {
  undo: () => void;
  redo: () => void;
  enabled: () => boolean;
}

const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Listens on the window; returns a function that stops. */
export function attachHistoryKeys(actions: HistoryKeyActions): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (isTextField(event.target) || event.altKey || !actions.enabled()) return;
    const command = event.metaKey || event.ctrlKey;
    if (!command) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) actions.redo();
      else actions.undo();
    } else if (key === 'y' && event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      actions.redo();
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
