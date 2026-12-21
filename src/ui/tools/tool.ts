// What every cutting tool shares: the port it reads the view through, and its life cycle. The
// conductor holds the tools in a record keyed by tool id, hands the armed tool's `input` to the
// pointer handler, and calls the rest: `refresh` when the view or the tool's options change,
// `settle` and then `cancel` when the tool is left, `cancel` on every tool when the mode leaves
// cutting, and `dispose` at the end.

import type { View, ViewFrame } from '../../scene/view.ts';
import type { ToolInput } from '../input/pointerInput.ts';

/** How the overlay and the tools read the stage's view, without knowing the stage. */
export interface OverlayPort {
  getFrame: () => ViewFrame | null;
  getView: () => View | null;
}

export interface Tool {
  /** Taps, strokes and pinches; the pointer handler holds on to it for the length of a gesture. */
  readonly input: ToolInput;
  /** Something it draws from changed (the view, or the tool's options): redraw. */
  refresh: () => void;
  /** Confirms what the tool holds pending, as leaving the tool does: a cut if it makes one. */
  settle: () => void;
  /**
   * Drops what is in hand without cutting: a stroke or drag in progress, and anything pending.
   * Whatever is left of the gesture does nothing.
   */
  cancel: () => void;
  dispose: () => void;
}
