// The tool keys (S5): `S`, `T` and `D` pick a tool, `P` the patterns inside Decorate, `E` flips Smooth and Exact, `R` is Surprise, `U` unfolds. They act only when no text field
// has focus, no modifier is held and `enabled` allows (not while the flake plays, or a menu is open).

import { KEYS, SURPRISE, TOOLS } from '../constants.ts';
import type { ToolId } from '../../state/store.ts';

export interface ToolKeyActions {
  setTool: (tool: ToolId) => void;
  unfold: () => void;
  /** `R`: one random cut. */
  surprise: () => void;
  /** `E`: flips the scissors between Smooth and Exact. */
  toggleMode: () => void;
  enabled: () => boolean;
}

const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Listens on the window; returns a function that stops. */
export function attachToolKeys(actions: ToolKeyActions): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (isTextField(event.target) || !actions.enabled()) return;
    const key = event.key.toLowerCase();
    if (key === KEYS.unfold) {
      event.preventDefault();
      actions.unfold();
      return;
    }
    if (key === SURPRISE.key) {
      event.preventDefault();
      actions.surprise();
      return;
    }
    if (key === KEYS.mode) {
      event.preventDefault();
      actions.toggleMode();
      return;
    }
    if (key === KEYS.patterns) {
      event.preventDefault();
      actions.setTool('pattern');
      return;
    }
    const tool = TOOLS.find((t) => t.key === key && t.ready);
    if (tool) {
      event.preventDefault();
      actions.setTool(tool.id);
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
