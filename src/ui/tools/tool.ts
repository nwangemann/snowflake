// What every cutting tool shares: the port it reads the view through, and its life cycle. The
// conductor holds the tools in a record keyed by tool id, hands the armed tool's `input` to the
// pointer handler, and calls the rest: `refresh` when the view or the tool's options change,
// `settle` and then `cancel` when the tool is left, `cancel` on every tool when the mode leaves
// cutting, and `dispose` at the end. While a drag is under way each tool also reports, through
// `focus`, the screen point it is dragging and the line it would cut, for the loupe.

import type { Vec2 } from '../../core/symmetry.ts';
import type { View, ViewFrame } from '../../scene/view.ts';
import type { ToolInput } from '../input/pointerInput.ts';

/** How the overlay and the tools read the stage's view, without knowing the stage. */
export interface OverlayPort {
  getFrame: () => ViewFrame | null;
  getView: () => View | null;
}

/** What a drag in progress is doing: where the pointer is and the line it would cut. */
export interface DragFocus {
  /** The pointer, in CSS pixels from the overlay's top-left corner. */
  at: { x: number; y: number };
  /** The cut line in paper coordinates: the fitted stroke, a stamp's or a patch's outline. */
  line: readonly Vec2[];
  closed: boolean;
  /** The line encloses the hole it would cut (a stamp): the lens shows the ground through it. */
  hole: boolean;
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
  /** The drag in progress (a stroke, a stamp or a patch being moved or shaped); null when none. */
  focus: () => DragFocus | null;
  dispose: () => void;
}
