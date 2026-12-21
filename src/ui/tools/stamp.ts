// The stamps (S6.3), first part: place a stamp, move it, confirm or discard it. A stamp that is
// pending is drawn as the hole it would make. Confirming runs the cut; a stamp that is off the
// paper shakes and stays pending. After a confirm the same stamp stays armed: a tap on the paper
// places another. Another tool, the Unfold button, Enter, the check button or a tap outside the
// stamp confirm it; Esc and the cross discard it.

import type { CutSource } from '../../core/document.ts';
import { quantise, removalOf } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper } from '../../core/history.ts';
import {
  applyCut,
  containsPoint,
  outlineRegion,
  overlapRegion,
  type Region,
} from '../../core/paper.ts';
import { placeStamp, STAMP_LIMITS, type StampId, type StampPlacement } from '../../core/stamps.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { freeCentre, paperToScreen, screenToPaper } from '../../scene/view.ts';
import { useStore, type Tool } from '../../state/store.ts';
import type { ScreenPoint, ToolInput } from '../input/pointerInput.ts';
import { STAMPS } from './constants.ts';
import type { Notice } from './scissors.ts';
import type { OverlayPort } from './scissorsOverlay.ts';
import type { StampOverlay } from './stampOverlay.ts';

export interface StampDeps {
  port: OverlayPort;
  overlay: StampOverlay;
  /** The element the confirm and discard buttons go in; it covers the screen. */
  host: HTMLElement;
  /** The overlay element, to turn pointer positions into overlay coordinates. */
  surface: Element;
  history: () => History;
  commit: (source: CutSource) => void;
  notify: (notice: Notice) => void;
  reducedMotion: () => boolean;
}

export interface Stamp extends ToolInput {
  /** Places the armed stamp (or swaps the pending one for it) at the centre of the visible paper. */
  pick: (id: StampId) => void;
  /** A press on a tray icon: a tap places at the centre, a drag out of the tray places where it is dropped. */
  trayDown: (id: StampId, event: PointerEvent, tray: Element) => void;
  /** The view changed: redraw. */
  refresh: () => void;
  /** Confirms the pending stamp if it makes a cut, otherwise drops it. */
  settle: () => void;
  dispose: () => void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** A placement with every number inside its limits (the tools clamp before committing). */
export function clampPlacement(p: StampPlacement): StampPlacement {
  const { minSize, maxSize, minStretch, maxStretch } = STAMP_LIMITS;
  const reach = STAMPS.reach;
  return {
    ...p,
    x: clamp(p.x, -reach, reach),
    y: clamp(p.y, -reach, reach),
    size: clamp(p.size, minSize, maxSize),
    stretch: clamp(p.stretch, minStretch, maxStretch),
  };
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

export function createStamp(deps: StampDeps): Stamp {
  const { port, overlay, host } = deps;
  let pending: StampPlacement | null = null;
  let moving: { last: Vec2 } | null = null;
  let noticeId = 0;
  let cleanupDrag: (() => void) | null = null;

  const actions = document.createElement('div');
  actions.className = 'stamp-actions';
  actions.hidden = true;
  const confirmButton = makeButton('Cut the stamp', '✓', () => confirm(false));
  const discardButton = makeButton('Discard the stamp', '✕', () => discard());
  actions.append(confirmButton, discardButton);
  host.append(actions);

  const local = (event: { clientX: number; clientY: number }): ScreenPoint => {
    const rect = deps.surface.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, t: 0 };
  };

  const toPaper = (p: { x: number; y: number }): Vec2 | null => {
    const frame = port.getFrame();
    const view = port.getView();
    return frame && view ? screenToPaper(frame, view, p.x, p.y) : null;
  };

  /** The centre of the visible paper: the middle of the free area if that is on the paper, else the wedge's middle. */
  const visibleCentre = (): Vec2 => {
    const frame = port.getFrame();
    const view = port.getView();
    const h = deps.history();
    const paper = currentPaper(h);
    if (frame && view) {
      const c = freeCentre(frame.width, frame.height);
      const at = screenToPaper(frame, view, c.x, c.y);
      if (containsPoint(paper, at)) return at;
    }
    const w = h.plan.wedge;
    return [w.reduce((s, p) => s + p[0], 0) / w.length, w.reduce((s, p) => s + p[1], 0) / w.length];
  };

  const holeOf = (p: StampPlacement): Region =>
    overlapRegion(outlineRegion([placeStamp(p)]), currentPaper(deps.history()));

  const place = (id: StampId, at: Vec2): void => {
    pending = clampPlacement({
      stamp: id,
      x: at[0],
      y: at[1],
      size: STAMP_LIMITS.defaultSize,
      stretch: 1,
      rotation: 0,
    });
    render();
  };

  /** Draws the pending stamp and puts the buttons beside it. */
  const render = (): void => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) {
      overlay.set(null);
      actions.hidden = true;
      return;
    }
    const outline = placeStamp(pending);
    overlay.set({ outline, hole: holeOf(pending) });
    const screen = outline.map((p) => paperToScreen(frame, view, p));
    const cx = screen.reduce((s, p) => s + p[0], 0) / screen.length;
    const bottom = Math.max(...screen.map((p) => p[1]));
    const { size, gap, between } = STAMPS.actions;
    const width = size * 2 + between;
    actions.hidden = false;
    actions.style.left = `${clamp(cx - width / 2, 4, frame.width - width - 4)}px`;
    actions.style.top = `${clamp(bottom + gap, 4, frame.height - size - 4)}px`;
  };

  const clear = (): void => {
    pending = null;
    moving = null;
    render();
  };

  /** Cuts with the pending stamp. Unchanged: a shake and it stays, unless `drop` says to let it go. */
  const confirm = (drop: boolean): void => {
    if (!pending) return;
    const source: CutSource = { tool: 'stamp', placement: clampPlacement(pending), keep: 0 };
    const h = deps.history();
    const before = currentPaper(h);
    const out = applyCut(h.plan, before, removalOf(quantise(source), before), { keep: 0 });
    if (!out.changed) {
      if (drop) clear();
      else overlay.shake(deps.reducedMotion());
      return;
    }
    clear();
    deps.commit(source);
    if (out.choices >= 2) {
      noticeId += 1;
      deps.notify({ kind: 'keep', history: deps.history(), at: { x: 0, y: 0 }, id: noticeId });
    }
  };

  const discard = (): void => clear();

  const hits = (screenPoint: { x: number; y: number }): boolean => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) return false;
    const at = screenToPaper(frame, view, screenPoint.x, screenPoint.y);
    if (containsPoint(outlineRegion([placeStamp(pending)]), at)) return true;
    const c = paperToScreen(frame, view, [pending.x, pending.y]);
    return Math.hypot(c[0] - screenPoint.x, c[1] - screenPoint.y) <= STAMPS.grabRadius;
  };

  const moveBy = (from: Vec2, to: Vec2): void => {
    if (!pending) return;
    pending = clampPlacement({
      ...pending,
      x: pending.x + to[0] - from[0],
      y: pending.y + to[1] - from[1],
    });
    render();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (!pending || event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      confirm(false);
    } else if (event.key === '[' || event.key === ']') {
      event.preventDefault();
      const turn = ((event.key === ']' ? 1 : -1) * STAMPS.rotateKeyDeg * Math.PI) / 180;
      pending = { ...pending, rotation: pending.rotation + turn };
      render();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      discard();
    }
  };
  window.addEventListener('keydown', onKey);

  // Leaving the stamps for another tool confirms the stamp.
  let tool: Tool = useStore.getState().tool;
  const unsubscribe = useStore.subscribe((state) => {
    if (state.tool !== tool) {
      tool = state.tool;
      if (tool !== 'stamp') confirm(true);
    }
  });

  return {
    pick: (id) => {
      useStore.getState().setStampId(id);
      if (pending) {
        pending = { ...pending, stamp: id };
        render();
      } else {
        place(id, visibleCentre());
      }
    },
    trayDown: (id, event, tray) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.currentTarget as HTMLElement;
      cleanupDrag?.();
      target.setPointerCapture(event.pointerId);
      let dragging = false;
      const onMove = (e: PointerEvent): void => {
        if (e.pointerId !== event.pointerId) return;
        const rect = tray.getBoundingClientRect();
        const outside =
          e.clientY < rect.top ||
          e.clientY > rect.bottom ||
          e.clientX < rect.left ||
          e.clientX > rect.right;
        if (!dragging && outside) {
          dragging = true;
          useStore.getState().setStampId(id);
          useStore.getState().setTool('stamp');
          if (pending) pending = { ...pending, stamp: id };
        }
        if (!dragging) return;
        const at = toPaper(local(e));
        if (!at) return;
        if (pending) {
          pending = clampPlacement({ ...pending, x: at[0], y: at[1] });
          render();
        } else place(id, at);
      };
      const end = (e: PointerEvent): void => {
        if (e.pointerId !== event.pointerId) return;
        stop();
        if (!dragging && e.type === 'pointerup') {
          // A tap on the icon (a keyboard press clicks without pointer events).
          useStore.getState().setTool('stamp');
          if (pending) {
            pending = { ...pending, stamp: id };
            useStore.getState().setStampId(id);
            render();
          } else {
            useStore.getState().setStampId(id);
            place(id, visibleCentre());
          }
        }
      };
      const stop = (): void => {
        target.removeEventListener('pointermove', onMove);
        target.removeEventListener('pointerup', end);
        target.removeEventListener('pointercancel', end);
        if (target.hasPointerCapture(event.pointerId))
          target.releasePointerCapture(event.pointerId);
        cleanupDrag = null;
      };
      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerup', end);
      target.addEventListener('pointercancel', end);
      cleanupDrag = stop;
    },
    tap: (p) => {
      if (pending) {
        if (!hits(p)) confirm(false);
        return;
      }
      const at = toPaper(p);
      if (at) place(useStore.getState().stampId, at);
    },
    strokeStart: (p) => {
      const at = toPaper(p);
      moving = pending && at && hits(p) ? { last: at } : null;
    },
    strokeMove: (points) => {
      if (!moving) return;
      for (const p of points) {
        const at = toPaper(p);
        if (!at) continue;
        moveBy(moving.last, at);
        moving.last = at;
      }
    },
    strokeEnd: () => {
      moving = null;
    },
    strokeCancel: () => {
      moving = null;
    },
    refresh: () => render(),
    settle: () => confirm(true),
    dispose: () => {
      cleanupDrag?.();
      unsubscribe();
      window.removeEventListener('keydown', onKey);
      actions.remove();
      overlay.destroy();
    },
  };
}
