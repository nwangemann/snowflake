// The stamps (S6.3): place a stamp, shape it, move it, confirm or discard it. A stamp that is
// pending is drawn as the hole it would make, with eight box handles and a rotate handle at a
// constant screen size; a two-finger pinch and twist scale and turn it, soft snaps show a dashed
// guide, and the keys nudge, turn, resize and stretch it. Every edit goes through `clampPlacement`.
// Confirming runs the cut; a stamp that is off the paper shakes and stays pending. After a confirm the same stamp stays armed: a tap on the paper
// places another. Another tool, the Unfold button, Enter, the check button or a tap outside the
// stamp confirm it; Esc and the cross discard it.

import type { CutSource } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper, tryCut, type TriedCut } from '../../core/history.ts';
import { containsPoint, outlineRegion, overlapRegion, type Region } from '../../core/paper.ts';
import { placeStamp, STAMP_LIMITS, type StampId, type StampPlacement } from '../../core/stamps.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { freeCentre, paperToScreen, screenToPaper, unitPerPixel } from '../../scene/view.ts';
import type { FingerPair, ScreenPoint } from '../input/pointerInput.ts';
import { actionsAt } from './actions.ts';
import { STAMPS } from './constants.ts';
import type { Notice } from './scissors.ts';
import type { OverlayPort, Tool } from './tool.ts';
import {
  axesOf,
  dragBox,
  dragRotate,
  HANDLE_IDS,
  handlePoint,
  hitSizes,
  snapCentre,
  snapLines,
  snapRotation,
  type HandleId,
} from './stampHandles.ts';
import type { StampOverlay } from './stampOverlay.ts';

export interface StampDeps {
  port: OverlayPort;
  overlay: StampOverlay;
  /** The element the confirm and discard buttons go in; it covers the screen. */
  host: HTMLElement;
  /** The overlay element, to turn pointer positions into overlay coordinates. */
  surface: Element;
  history: () => History;
  commit: (source: CutSource, tried?: TriedCut) => void;
  notify: (notice: Notice) => void;
  reducedMotion: () => boolean;
  /** The stamp the tray has armed. */
  stampId: () => StampId;
  setStampId: (id: StampId) => void;
  /** Makes the stamps the active tool (a drag or tap from the tray). */
  arm: () => void;
  /** A confirm that cut nothing (it shook, or let the stamp go). */
  onMiss?: () => void;
}

export interface Stamp extends Tool {
  /** Places the armed stamp (or swaps the pending one for it) at the centre of the visible paper. */
  pick: (id: StampId) => void;
  /** A press on a tray icon: a tap places at the centre, a drag out of the tray places where it is dropped. */
  trayDown: (id: StampId, event: PointerEvent, tray: Element) => void;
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

const num = (v: number): string => (Math.round(v * 100) / 100).toString();

const makeButton = (label: string, glyph: string, onClick: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'control stamp-action';
  b.setAttribute('aria-label', label);
  b.textContent = glyph;
  b.addEventListener('click', onClick);
  return b;
};

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const SCALES: Record<string, number> = { '+': 1, '=': 1, '-': -1, _: -1 };

export function createStamp(deps: StampDeps): Stamp {
  const { port, overlay, host } = deps;
  let pending: StampPlacement | null = null;
  /** A body drag: the pointer's last paper position and the centre before any snap. */
  let moving: { last: Vec2; raw: Vec2 } | null = null;
  /** The fold line (index into `snapLines`) the centre is held on, and whether the rotation is held. */
  let heldLine: number | null = null;
  let heldRotation = false;
  let cleanupHandle: (() => void) | null = null;
  let noticeId = 0;
  let cleanupDrag: (() => void) | null = null;
  /** Where the pointer is while the stamp is dragged (body, handle or from the tray); else null. */
  let dragAt: { x: number; y: number } | null = null;

  const actions = document.createElement('div');
  actions.className = 'stamp-actions';
  actions.hidden = true;
  const confirmButton = makeButton('Cut the stamp', '✓', () => confirm(false));
  const discardButton = makeButton('Discard the stamp', '✕', () => discard());
  actions.append(confirmButton, discardButton);

  const handleEls = new Map<HandleId, HTMLElement>();
  const handleLayer = document.createElement('div');
  handleLayer.className = 'stamp-handles';
  for (const id of HANDLE_IDS) {
    const el = document.createElement('div');
    el.className = 'stamp-handle';
    el.dataset.handle = id;
    el.addEventListener('pointerdown', (event) => beginHandle(id, event));
    handleLayer.append(el);
    handleEls.set(id, el);
  }
  handleLayer.hidden = true;
  host.append(handleLayer, actions);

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
      const c = freeCentre(frame.width, frame.height, frame.insets);
      const at = screenToPaper(frame, view, c.x, c.y);
      if (containsPoint(paper, at)) return at;
    }
    const w = h.plan.wedge;
    return [w.reduce((s, p) => s + p[0], 0) / w.length, w.reduce((s, p) => s + p[1], 0) / w.length];
  };

  const holeOf = (p: StampPlacement): Region =>
    overlapRegion(outlineRegion([placeStamp(p)]), currentPaper(deps.history()));

  /** The dashed guides for the snaps that hold now: a fold line, or the stamp's own up axis. */
  const guidesOf = (p: StampPlacement): [Vec2, Vec2][] => {
    const guides: [Vec2, Vec2][] = [];
    const { length } = STAMPS.guide;
    if (heldLine !== null) {
      const angle = snapLines(deps.history().plan.omega)[heldLine]!;
      guides.push([
        [0, 0],
        [Math.cos(angle) * length, Math.sin(angle) * length],
      ]);
    }
    if (heldRotation) {
      const { v } = axesOf(p.rotation);
      const half = p.size * STAMPS.guide.rotateReach;
      guides.push([
        [p.x - v[0] * half, p.y - v[1] * half],
        [p.x + v[0] * half, p.y + v[1] * half],
      ]);
    }
    return guides;
  };

  /**
   * Every edit of the pending stamp goes through here. It is drawn at the next frame, once
   * however many pointer samples arrive before it (the hole is a clipper intersect); a key
   * press draws at once.
   */
  const edit = (next: StampPlacement): void => {
    pending = clampPlacement(next);
    schedule();
  };

  /** Paper units per screen pixel at the current view. */
  const unitNow = (): number => {
    const frame = port.getFrame();
    const view = port.getView();
    return frame && view ? unitPerPixel(frame, view) : 1;
  };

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

  let frameRequest = 0;
  const schedule = (): void => {
    if (frameRequest === 0) frameRequest = requestAnimationFrame(render);
  };

  /** Draws the pending stamp and puts the buttons beside it, now (a frame asked for is dropped). */
  const render = (): void => {
    if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) {
      overlay.set(null);
      actions.hidden = true;
      handleLayer.hidden = true;
      return;
    }
    const outline = placeStamp(pending);
    overlay.set({ outline, hole: holeOf(pending), guides: guidesOf(pending) });
    const screen = outline.map((p) => paperToScreen(frame, view, p));
    const unit = unitPerPixel(frame, view);
    const handles = HANDLE_IDS.map((id) =>
      paperToScreen(frame, view, handlePoint(pending!, id, STAMPS.handle.stalk * unit)),
    );
    const hits = hitSizes(handles);
    handleLayer.hidden = false;
    HANDLE_IDS.forEach((id, i) => {
      const el = handleEls.get(id)!;
      const [x, y] = handles[i]!;
      const hit = hits[i]!;
      el.style.width = `${hit}px`;
      el.style.height = `${hit}px`;
      el.style.transform = `translate(${num(x - hit / 2)}px, ${num(y - hit / 2)}px)`;
    });
    // The buttons keep clear of the outline and the handles' hit areas.
    const xs = [...screen.map((p) => p[0]), ...handles.map((p) => p[0])];
    const ys = [...screen.map((p) => p[1]), ...handles.map((p) => p[1])];
    const reach = Math.max(...hits) / 2;
    const at = actionsAt(frame, {
      left: Math.min(...xs) - reach,
      top: Math.min(...ys) - reach,
      right: Math.max(...xs) + reach,
      bottom: Math.max(...ys) + reach,
    });
    actions.hidden = false;
    actions.style.left = `${at.left}px`;
    actions.style.top = `${at.top}px`;
  };

  const clear = (): void => {
    pending = null;
    moving = null;
    dragAt = null;
    heldLine = null;
    heldRotation = false;
    cleanupHandle?.();
    render();
  };

  /** Cuts with the pending stamp. Unchanged: a shake and it stays, unless `drop` says to let it go. */
  const confirm = (drop: boolean): void => {
    if (!pending) return;
    const source: CutSource = { tool: 'stamp', placement: clampPlacement(pending), keep: 0 };
    const out = tryCut(deps.history(), source);
    if (!out.changed) {
      deps.onMiss?.();
      if (drop) clear();
      else overlay.shake(deps.reducedMotion());
      return;
    }
    clear();
    deps.commit(source, out);
    if (out.choices >= 2) {
      noticeId += 1;
      deps.notify({ kind: 'keep', history: deps.history(), at: { x: 0, y: 0 }, id: noticeId });
    }
  };

  const discard = (): void => clear();

  const grabs = (screenPoint: { x: number; y: number }): boolean => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) return false;
    const at = screenToPaper(frame, view, screenPoint.x, screenPoint.y);
    if (containsPoint(outlineRegion([placeStamp(pending)]), at)) return true;
    const c = paperToScreen(frame, view, [pending.x, pending.y]);
    return Math.hypot(c[0] - screenPoint.x, c[1] - screenPoint.y) <= STAMPS.grabRadius;
  };

  /** A body drag: the centre follows the pointer, and lands on a fold line that is close. */
  const moveBy = (drag: { last: Vec2; raw: Vec2 }, to: Vec2): void => {
    if (!pending) return;
    drag.raw = [drag.raw[0] + to[0] - drag.last[0], drag.raw[1] + to[1] - drag.last[1]];
    drag.last = to;
    const snapped = snapCentre(drag.raw, heldLine, deps.history().plan.omega, unitNow());
    heldLine = snapped.line;
    edit({ ...pending, x: snapped.centre[0], y: snapped.centre[1] });
  };

  /** A press on a handle: drags it until the pointer lifts. */
  const beginHandle = (id: HandleId, event: PointerEvent): void => {
    if (!pending || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const from = toPaper(local(event));
    if (!from) return;
    event.preventDefault();
    event.stopPropagation();
    cleanupHandle?.();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const start = pending;
    heldRotation = false;
    dragAt = local(event);
    const onMove = (e: PointerEvent): void => {
      if (e.pointerId !== event.pointerId || !pending) return;
      dragAt = local(e);
      const to = toPaper(dragAt);
      if (!to) return;
      if (id === 'rotate') {
        const radius = Math.hypot(to[0] - start.x, to[1] - start.y) / unitNow();
        const turned = snapRotation(dragRotate(start, from, to), heldRotation, radius);
        heldRotation = turned.held;
        edit({ ...pending, rotation: turned.value });
      } else {
        edit(dragBox(start, id, from, to));
      }
    };
    const stop = (e?: PointerEvent): void => {
      if (e && e.pointerId !== event.pointerId) return;
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
      if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
      cleanupHandle = null;
      dragAt = null;
      heldRotation = false;
      render();
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
    cleanupHandle = stop;
  };

  /** Two fingers on a pending stamp: scale and turn it about its centre, and carry it with them. */
  const pinch = (from: FingerPair, to: FingerPair): void => {
    if (!pending) return;
    const a0 = toPaper(from[0]);
    const b0 = toPaper(from[1]);
    const a1 = toPaper(to[0]);
    const b1 = toPaper(to[1]);
    if (!a0 || !b0 || !a1 || !b1) return;
    const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
    const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
    const turn =
      Math.atan2(b1[1] - a1[1], b1[0] - a1[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0]);
    edit({
      ...pending,
      x: pending.x + (a1[0] + b1[0] - a0[0] - b0[0]) / 2,
      y: pending.y + (a1[1] + b1[1] - a0[1] - b0[1]) / 2,
      size: d0 > 0 && d1 > 0 ? pending.size * (d1 / d0) : pending.size,
      rotation: pending.rotation + Math.atan2(Math.sin(turn), Math.cos(turn)),
    });
  };

  /** A key moves the stamp: arrows by 2 px (Shift 10), `[` `]` turn, `+` `-` resize, `,` `.` stretch. */
  const nudge = (dx: number, dy: number, big: boolean): void => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) return;
    const step = big ? STAMPS.keys.nudgeShiftPx : STAMPS.keys.nudgePx;
    const here = paperToScreen(frame, view, [pending.x, pending.y]);
    const there = screenToPaper(frame, view, here[0] + dx * step, here[1] + dy * step);
    heldLine = null;
    edit({ ...pending, x: there[0], y: there[1] });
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
      heldRotation = false;
      edit({ ...pending, rotation: pending.rotation + turn });
    } else if (event.key in ARROWS) {
      event.preventDefault();
      const [dx, dy] = ARROWS[event.key]!;
      nudge(dx, dy, event.shiftKey);
    } else if (event.key in SCALES) {
      event.preventDefault();
      const f = STAMPS.keys.scale ** SCALES[event.key]!;
      edit({ ...pending, size: pending.size * f });
    } else if (event.key === ',' || event.key === '.') {
      event.preventDefault();
      const f = STAMPS.keys.scale ** (event.key === '.' ? 1 : -1);
      edit({ ...pending, stretch: pending.stretch * f });
    } else if (event.key === 'Escape') {
      event.preventDefault();
      discard();
    }
    // A key press is one edit, not a stream of samples: it is drawn at once.
    if (frameRequest !== 0) render();
  };
  window.addEventListener('keydown', onKey);

  return {
    pick: (id) => {
      deps.setStampId(id);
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
          deps.setStampId(id);
          deps.arm();
          if (pending) pending = { ...pending, stamp: id };
        }
        if (!dragging) return;
        dragAt = local(e);
        const at = toPaper(dragAt);
        if (!at) return;
        if (pending) edit({ ...pending, x: at[0], y: at[1] });
        else place(id, at);
      };
      const end = (e: PointerEvent): void => {
        if (e.pointerId !== event.pointerId) return;
        stop();
        if (!dragging && e.type === 'pointerup') {
          // A tap on the icon (a keyboard press clicks without pointer events).
          deps.arm();
          if (pending) {
            pending = { ...pending, stamp: id };
            deps.setStampId(id);
            render();
          } else {
            deps.setStampId(id);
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
        dragAt = null;
      };
      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerup', end);
      target.addEventListener('pointercancel', end);
      cleanupDrag = stop;
    },
    input: {
      tap: (p) => {
        if (pending) {
          if (!grabs(p)) confirm(false);
          return;
        }
        const at = toPaper(p);
        if (at) place(deps.stampId(), at);
      },
      strokeStart: (p) => {
        const at = toPaper(p);
        moving = pending && at && grabs(p) ? { last: at, raw: [pending.x, pending.y] } : null;
        dragAt = moving ? p : null;
        heldLine = null;
      },
      strokeMove: (points) => {
        if (!moving) return;
        for (const p of points) {
          const at = toPaper(p);
          if (!at) continue;
          dragAt = p;
          moveBy(moving, at);
        }
      },
      strokeEnd: () => {
        moving = null;
        dragAt = null;
        heldLine = null;
        render();
      },
      strokeCancel: () => {
        moving = null;
        dragAt = null;
        heldLine = null;
        render();
      },
      holding: () => pending !== null,
      pinch,
    },
    refresh: () => render(),
    focus: () =>
      pending && dragAt
        ? { at: { x: dragAt.x, y: dragAt.y }, line: placeStamp(pending), closed: true, hole: true }
        : null,
    /** Confirms the pending stamp if it makes a cut, otherwise drops it. */
    settle: () => confirm(true),
    /** Drops the pending stamp and any drag of it, its handles or a tray icon. */
    cancel: () => {
      cleanupDrag?.();
      clear();
    },
    dispose: () => {
      cleanupDrag?.();
      if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
      window.removeEventListener('keydown', onKey);
      cleanupHandle?.();
      handleLayer.remove();
      actions.remove();
      overlay.destroy();
    },
  };
}
