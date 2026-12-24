// Decorate (S18.5): one tap on a style's tile shows that decoration on the whole sheet, drawn as
// the holes it would cut, with a check and a cross under the paper. The check, Enter, another
// tool or Unfold keep it as one cut; the cross or Esc drop it. The style stays armed either way.
//
// The preview is the real result: `decorate` on the paper as it is, with the paper's true edges
// worked out once and handed in again for as long as the paper stays the same. A paper that
// changes under a pending decoration (an undo, a redo) has it worked out again, once a frame at
// most. What is cut is what was asked, as a `decor` source, so the document replays it anywhere.
//
// Amount and Depth change what is pending: the holes follow once a frame, or, for a decoration
// that takes longer than a frame allows to work out, when the slider rests, the last holes
// showing dimmed meanwhile. The left and right arrow keys, and `step`, move to the next style
// that cuts anything, shelf after shelf, with the preview following.

import {
  decorate,
  trueEdges,
  type DecorSpec,
  type DecorStyle,
  type TrueEdges,
} from '../../core/decor.ts';
import type { CutSource } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper, tryCut, type TriedCut } from '../../core/history.ts';
import type { Region } from '../../core/paper.ts';
import { paperToScreen } from '../../scene/view.ts';
import { NO_INPUT } from '../input/pointerInput.ts';
import { actionsAt } from './actions.ts';
import { DECORATE } from './constants.ts';
import type { DecorOverlay } from './decorOverlay.ts';
import { styleOrder } from './decorTile.ts';
import type { OverlayPort, Tool } from './tool.ts';

export interface DecorateDeps {
  port: OverlayPort;
  overlay: DecorOverlay;
  /** The element the confirm and discard buttons go in; it covers the screen. */
  host: HTMLElement;
  history: () => History;
  commit: (source: CutSource, tried?: TriedCut) => void;
  /** Arms a style: the one a tile shows as chosen. */
  setStyle: (style: DecorStyle) => void;
  /** The armed style, and the first style of the shelf that shows. */
  style: () => { armed: DecorStyle | null; first: DecorStyle };
  /** What is asked of a style: its place, and the amount and depth the sliders stand at. */
  spec: (style: DecorStyle) => DecorSpec;
  /** A decoration came to be pending, or stopped being so. */
  setPending: (pending: boolean) => void;
  /** True while this is the tool in hand and the paper is being cut. */
  active: () => boolean;
  reducedMotion: () => boolean;
  /** A style had nothing to cut on this paper. */
  onMiss?: () => void;
}

export interface Decorate extends Tool {
  /**
   * Arms a style and shows it on the whole sheet, pending. False when the style has nothing to
   * cut on this paper: nothing is then pending.
   */
  pick: (style: DecorStyle) => boolean;
  /**
   * Moves to the next style (1) or the one before (-1) that cuts anything on this paper, round
   * the whole list, and shows it. False when no other style does.
   */
  step: (by: 1 | -1) => boolean;
  /**
   * A slider moved: what is pending is asked again as the sliders now stand. `resting` when the
   * slider was let go.
   */
  adjust: (resting: boolean) => void;
}

const makeButton = (label: string, glyph: string, onClick: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'control stamp-action';
  b.setAttribute('aria-label', label);
  b.textContent = glyph;
  b.addEventListener('click', onClick);
  return b;
};

export function createDecorate(deps: DecorateDeps): Decorate {
  const { port, overlay, host } = deps;

  /** What is pending: what was asked, and the paper its holes were worked out on. */
  let pending: { spec: DecorSpec; paper: Region } | null = null;
  /** The true edges of the paper last decorated, kept while that paper is the current one. */
  let kept: { paper: Region; edges: TrueEdges } | null = null;
  let frameRequest = 0;
  /** The last decoration took longer to work out than a moving slider can wait for. */
  let slow = false;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  let dropTimer: ReturnType<typeof setTimeout> | undefined;

  const actions = document.createElement('div');
  actions.className = 'stamp-actions decor-actions';
  actions.hidden = true;
  actions.append(
    makeButton('Keep the decoration', '✓', () => confirm(false)),
    makeButton('Discard the decoration', '✕', () => clear()),
  );
  host.append(actions);

  /**
   * The buttons go under the paper, or above or beside it, as a stamp's do. A sheet that leaves
   * no such room (a phone's) has them at the foot of the free area, beside the paper there.
   */
  const place = (): void => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) {
      actions.hidden = true;
      return;
    }
    const outline = deps.history().plan.wedge.map((p) => paperToScreen(frame, view, p));
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const [x, y] of outline) {
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
    let at = actionsAt(frame, box);
    const { size, gap, between, edge } = DECORATE.actions;
    const width = size * 2 + between;
    const over =
      at.left < box.right &&
      at.left + width > box.left &&
      at.top < box.bottom &&
      at.top + size > box.top;
    if (over) {
      // How far the paper reaches to either side within the buttons' own height.
      let least = Infinity;
      let most = -Infinity;
      const reach = (x: number): void => {
        least = Math.min(least, x);
        most = Math.max(most, x);
      };
      for (let i = 0; i < outline.length; i++) {
        const [x0, y0] = outline[i]!;
        const [x1, y1] = outline[(i + 1) % outline.length]!;
        if (y0 >= at.top && y0 <= at.top + size) reach(x0);
        for (const y of [at.top, at.top + size]) {
          if ((y0 - y) * (y1 - y) < 0) reach(x0 + ((x1 - x0) * (y - y0)) / (y1 - y0));
        }
      }
      const rightmost = frame.width - frame.insets.right - edge;
      const leftmost = frame.insets.left + edge;
      if (most + gap + width <= rightmost) at = { left: most + gap, top: at.top };
      else if (least - gap - width >= leftmost) at = { left: least - gap - width, top: at.top };
    }
    actions.hidden = false;
    actions.style.left = `${at.left}px`;
    actions.style.top = `${at.top}px`;
  };

  /** Stops everything that is waiting to happen; what is pending stays. */
  const halt = (): void => {
    clearTimeout(dropTimer);
    dropTimer = undefined;
    clearTimeout(restTimer);
    restTimer = undefined;
    if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
  };

  const clear = (): void => {
    halt();
    pending = null;
    overlay.set([]);
    place();
    deps.setPending(false);
  };

  /**
   * The holes of what was asked, on the paper as it is now; true when there are any. With `hold`
   * a request that cuts nothing is pending all the same, showing no holes: a slider is on it.
   */
  const work = (spec: DecorSpec, hold = false): boolean => {
    const h = deps.history();
    const paper = currentPaper(h);
    if (kept?.paper !== paper) kept = { paper, edges: trueEdges(h.plan, paper) };
    const before = performance.now();
    const { removal } = decorate(h.plan, paper, spec, undefined, kept.edges);
    slow = performance.now() - before > DECORATE.live.budgetMs;
    if (removal.length === 0 && !hold) return false;
    pending = { spec, paper };
    overlay.set(removal);
    place();
    deps.setPending(true);
    return true;
  };

  /**
   * What is pending is worked out again. A paper that changed under it lets it go if nothing is
   * left; a slider that moved keeps it, whatever it cuts.
   */
  const rework = (): void => {
    frameRequest = 0;
    clearTimeout(restTimer);
    restTimer = undefined;
    if (!pending) return;
    const moved = pending.paper === currentPaper(deps.history());
    if (!work(pending.spec, moved)) clear();
  };

  /** Arms a style and shows it, pending; false, and nothing pending, when it cuts nothing. */
  const show = (style: DecorStyle): boolean => {
    halt();
    deps.setStyle(style);
    if (work(deps.spec(style))) return true;
    clear();
    return false;
  };

  /** Shakes the holes, then lets them go: the decoration turned out to cut nothing. */
  const shakeAndDrop = (): void => {
    overlay.shake(deps.reducedMotion());
    deps.onMiss?.();
    dropTimer = setTimeout(clear, deps.reducedMotion() ? 0 : DECORATE.shake.ms);
  };

  /** One cut with what is pending. `drop` lets a decoration that cuts nothing go without a shake. */
  const confirm = (drop: boolean): void => {
    if (!pending || dropTimer !== undefined) return;
    const source: CutSource = { tool: 'decor', spec: pending.spec, keep: 0 };
    const out = tryCut(deps.history(), source);
    if (out.changed) {
      clear();
      deps.commit(source, out);
    } else if (drop) clear();
    else shakeAndDrop();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (!pending || event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    // A slider takes neither key; a field for words takes both.
    if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
    if (event.key === 'Enter') {
      event.preventDefault();
      confirm(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clear();
    }
  };

  const step = (by: 1 | -1): boolean => {
    if (dropTimer !== undefined) return false;
    const order = styleOrder();
    const { armed, first } = deps.style();
    // With no style armed yet, the first step forward lands on the first tile that shows.
    let at = armed ? order.indexOf(armed) : order.indexOf(first) - (by === 1 ? 1 : 0);
    for (let tried = 1; tried < order.length + (armed ? 0 : 1); tried++) {
      at = (at + by + order.length) % order.length;
      const style = order[at]!;
      if (work(deps.spec(style))) {
        halt();
        deps.setStyle(style);
        return true;
      }
    }
    return false;
  };

  /** Left and right move through the styles while this is the tool in hand. */
  const onArrow = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (!deps.active() || document.querySelector('dialog[open]')) return;
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    if (!step(event.key === 'ArrowRight' ? 1 : -1)) deps.onMiss?.();
  };
  window.addEventListener('keydown', onArrow);
  window.addEventListener('keydown', onKey);

  return {
    // The whole sheet is decorated: a tap or a stroke on the paper does nothing.
    input: NO_INPUT,
    pick: (style) => {
      if (show(style)) return true;
      deps.onMiss?.();
      return false;
    },
    step,
    adjust: (resting) => {
      if (!pending || dropTimer !== undefined) return;
      pending = { spec: deps.spec(pending.spec.style), paper: pending.paper };
      if (slow && !resting) {
        overlay.stale(true);
        clearTimeout(restTimer);
        restTimer = setTimeout(rework, DECORATE.live.restMs);
      } else if (frameRequest === 0) frameRequest = requestAnimationFrame(rework);
    },
    focus: () => null,
    /** The view or the paper changed: a new paper works the holes out again, a new view redraws. */
    refresh: () => {
      if (pending && pending.paper !== currentPaper(deps.history())) {
        if (frameRequest === 0) frameRequest = requestAnimationFrame(rework);
        return;
      }
      overlay.redraw();
      place();
    },
    /** Keeps the pending decoration if it cuts anything. */
    settle: () => confirm(true),
    /** Drops the pending decoration; one already shaking finishes its shake. */
    cancel: () => {
      if (pending && dropTimer === undefined) clear();
    },
    dispose: () => {
      halt();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onArrow);
      actions.remove();
      overlay.destroy();
    },
  };
}
