// The patterns (S6.4): drop round or square patches on the paper and fill them with a lattice of
// holes. A tap drops a patch of the default size; a drag from empty paper sizes one from its
// centre; a drag inside a patch moves it and a drag from its edge resizes it. Any number of
// patches stay pending, drawn as the holes `patternRegion` would cut (recomputed at most once per
// frame) with dashed amber outlines. Confirming (the check button, Enter, another tool, Unfold)
// is one cut; a patch that makes no holes shakes and is dropped. Esc and the cross discard all.
// By keys: a swatch lays a patch in the middle, the arrows move it and `+` `-` resize it.

import type { CutSource } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper, tryCut, type TriedCut } from '../../core/history.ts';
import { type Region } from '../../core/paper.ts';
import {
  PATTERN,
  patternRegion,
  type Motif,
  type Patch,
  type PatternSpec,
} from '../../core/patterns.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { paperToScreen, screenToPaper, unitPerPixel } from '../../scene/view.ts';
import type { ScreenPoint } from '../input/pointerInput.ts';
import { isTextField, takesArrows } from '../input/textField.ts';
import { actionsAt } from './actions.ts';
import { PATTERNS, STAMPS } from './constants.ts';
import { patchOutline, type PatternOverlay } from './patternOverlay.ts';
import { createPendingFocus } from './pendingFocus.ts';
import { ARROWS, nudged, SCALES, visibleCentre } from './placing.ts';
import type { OverlayPort, Tool } from './tool.ts';

/** The pattern options the options row edits: density 0 to 1, the lattice angle in degrees. */
export interface PatternOptions {
  motif: Motif;
  density: number;
  shape: 'circle' | 'square';
  angle: number;
}

export interface PatternDeps {
  port: OverlayPort;
  overlay: PatternOverlay;
  /** The element the confirm and discard buttons go in; it covers the screen. */
  host: HTMLElement;
  history: () => History;
  commit: (source: CutSource, tried?: TriedCut) => void;
  options: () => PatternOptions;
  /** True while this is the tool in hand and the paper is being cut. */
  active: () => boolean;
  reducedMotion: () => boolean;
  /** Patches that made no holes (they shook and were let go). */
  onMiss?: () => void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The patch size from a pointer's distance to the centre, kept inside the limits. */
export function clampSize(size: number): number {
  return clamp(size, PATTERN.minPatch, PATTERN.maxPatch);
}

/** How far a point is from a patch's centre, in the patch's own measure (circle or square). */
export function reachOf(patch: Patch, at: Vec2): number {
  const dx = at[0] - patch.x;
  const dy = at[1] - patch.y;
  return patch.shape === 'circle' ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy));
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

const keepInReach = (at: Vec2): Vec2 => [
  clamp(at[0], -PATTERNS.reach, PATTERNS.reach),
  clamp(at[1], -PATTERNS.reach, PATTERNS.reach),
];

type Drag = { kind: 'move'; index: number; last: Vec2 } | { kind: 'size'; index: number } | null;

export function createPattern(deps: PatternDeps): Tool {
  const { port, overlay, host } = deps;

  const specOf = (list: readonly Patch[]): PatternSpec => {
    const o = deps.options();
    return {
      motif: o.motif,
      density: o.density,
      angle: (o.angle * Math.PI) / 180,
      patches: [...list],
    };
  };

  let patches: Patch[] = [];
  let drag: Drag = null;
  /** Where the pointer is while a patch is dragged: what the loupe shows. */
  let dragAt: ScreenPoint | null = null;
  let frameRequest = 0;
  /** The paper the holes on show were worked out on. */
  let drawnOn: Region | null = null;
  let dropTimer: ReturnType<typeof setTimeout> | undefined;

  const actions = document.createElement('div');
  actions.className = 'stamp-actions pattern-actions';
  actions.hidden = true;
  actions.append(
    makeButton('Cut the pattern', '✓', () => confirm(false)),
    makeButton('Discard the pattern', '✕', () => clear()),
  );
  host.append(actions);
  const focus = createPendingFocus(actions);

  const toPaper = (p: { x: number; y: number }): Vec2 | null => {
    const frame = port.getFrame();
    const view = port.getView();
    return frame && view ? screenToPaper(frame, view, p.x, p.y) : null;
  };

  const unitNow = (): number => {
    const frame = port.getFrame();
    const view = port.getView();
    return frame && view ? unitPerPixel(frame, view) : 1;
  };

  /** The topmost patch whose edge is under the point (resize), else whose inside is (move). */
  const hit = (p: { x: number; y: number }): { index: number; edge: boolean } | null => {
    const at = toPaper(p);
    if (!at) return null;
    const edgeBand = PATTERNS.edgeGrabPx * unitNow();
    for (let i = patches.length - 1; i >= 0; i--) {
      const patch = patches[i]!;
      if (Math.abs(reachOf(patch, at) - patch.size) <= edgeBand) return { index: i, edge: true };
    }
    for (let i = patches.length - 1; i >= 0; i--) {
      if (reachOf(patches[i]!, at) < patches[i]!.size) return { index: i, edge: false };
    }
    return null;
  };

  /** Draws the patches now, and the buttons below them. */
  const place = (): void => {
    const frame = port.getFrame();
    const view = port.getView();
    if (patches.length === 0 || !frame || !view) {
      focus.hide();
      return;
    }
    let bottom = -Infinity;
    let top = Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (const patch of patches) {
      for (const point of patchOutline(patch)) {
        const [x, y] = paperToScreen(frame, view, point);
        bottom = Math.max(bottom, y);
        top = Math.min(top, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    const at = actionsAt(frame, { left, top, right, bottom });
    actions.hidden = false;
    actions.style.left = `${at.left}px`;
    actions.style.top = `${at.top}px`;
  };

  /** The holes for the patches, computed once per frame however many edits came in. */
  const recompute = (): void => {
    frameRequest = 0;
    drawnOn = currentPaper(deps.history());
    const region: Region = patches.length > 0 ? patternRegion(drawnOn, specOf(patches)) : [];
    overlay.set(patches, region);
    place();
  };

  const requestPreview = (): void => {
    overlay.setPatches(patches);
    place();
    if (frameRequest === 0) frameRequest = requestAnimationFrame(recompute);
  };

  const clear = (): void => {
    clearTimeout(dropTimer);
    dropTimer = undefined;
    patches = [];
    drag = null;
    if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    overlay.set([], []);
    place();
  };

  /** Shakes these patches, then lets them go. */
  const shakeAndDrop = (empty: Patch[]): void => {
    patches = empty;
    recompute();
    overlay.shake(deps.reducedMotion());
    deps.onMiss?.();
    clearTimeout(dropTimer);
    dropTimer = setTimeout(
      () => {
        dropTimer = undefined;
        if (patches === empty) clear();
      },
      deps.reducedMotion() ? 0 : PATTERNS.shake.ms,
    );
  };

  /**
   * One cut with every patch that makes holes. Patches that make none shake and drop; with no
   * patch making any, `drop` lets them go at once (leaving the tool) instead of shaking.
   */
  const confirm = (drop: boolean): void => {
    if (patches.length === 0 || dropTimer !== undefined) return;
    const h = deps.history();
    const paper = currentPaper(h);
    const kept: Patch[] = [];
    const empty: Patch[] = [];
    for (const patch of patches) {
      (patternRegion(paper, specOf([patch])).length > 0 ? kept : empty).push(patch);
    }
    if (kept.length > 0) {
      const source: CutSource = { tool: 'pattern', spec: specOf(kept), keep: 0 };
      const out = tryCut(h, source);
      if (out.changed) {
        clear();
        deps.commit(source, out);
        if (empty.length > 0 && !drop) shakeAndDrop(empty);
        return;
      }
      empty.push(...kept);
    }
    if (drop) clear();
    else shakeAndDrop(empty);
  };

  /** A key changes the last patch laid: an arrow moves it, `+` and `-` resize it. */
  const shape = (event: KeyboardEvent): void => {
    const last = patches.at(-1);
    if (!last || dropTimer !== undefined) return;
    let next: Patch;
    if (event.key in SCALES) {
      next = { ...last, size: clampSize(last.size * STAMPS.keys.scale ** SCALES[event.key]!) };
    } else if (event.key in ARROWS && !takesArrows(event.target)) {
      const [x, y] = keepInReach(nudged(port, [last.x, last.y], event));
      next = { ...last, x, y };
    } else return;
    event.preventDefault();
    patches = [...patches.slice(0, -1), next];
    requestPreview();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (patches.length === 0) {
      // A swatch pressed by a key lays a patch in the middle of the paper: there is no pointer to
      // say where. The press still chooses the swatch.
      const pressed = !event.repeat && (event.key === 'Enter' || event.key === ' ');
      const swatch = event.target instanceof Element && event.target.closest('.swatch');
      if (pressed && swatch && deps.active())
        drop(visibleCentre(port, deps.history()), PATTERN.defaultPatch);
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (isTextField(event.target)) return;
    if (event.key === 'Enter') {
      if (!focus.confirms(event)) return;
      event.preventDefault();
      confirm(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clear();
    } else shape(event);
  };
  window.addEventListener('keydown', onKey);

  /** The options last drawn with; a change shows at once on every pending patch. */
  let seen = deps.options();
  const restyled = (): boolean => {
    const o = deps.options();
    const changed =
      o.motif !== seen.motif ||
      o.density !== seen.density ||
      o.shape !== seen.shape ||
      o.angle !== seen.angle;
    if (o.shape !== seen.shape) patches = patches.map((p) => ({ ...p, shape: o.shape }));
    seen = o;
    return changed;
  };

  const drop = (at: Vec2, size: number): void => {
    const [x, y] = keepInReach(at);
    patches = [...patches, { shape: deps.options().shape, x, y, size }];
    focus.asked();
    requestPreview();
  };

  return {
    input: {
      tap: (p) => {
        if (hit(p)) return;
        const at = toPaper(p);
        if (at) drop(at, PATTERN.defaultPatch);
      },
      strokeStart: (p) => {
        const found = hit(p);
        const at = toPaper(p);
        if (!at) return;
        dragAt = p;
        if (found?.edge) drag = { kind: 'size', index: found.index };
        else if (found) drag = { kind: 'move', index: found.index, last: at };
        else {
          drop(at, PATTERN.minPatch);
          drag = { kind: 'size', index: patches.length - 1 };
        }
      },
      strokeMove: (points: ScreenPoint[]) => {
        if (!drag) return;
        const d = drag;
        for (const point of points) {
          dragAt = point;
          const at = toPaper(point);
          const patch = patches[d.index];
          if (!at || !patch) continue;
          let next: Patch;
          if (d.kind === 'size') {
            next = { ...patch, size: clampSize(reachOf(patch, at)) };
          } else {
            const [x, y] = keepInReach([patch.x + at[0] - d.last[0], patch.y + at[1] - d.last[1]]);
            d.last = at;
            next = { ...patch, x, y };
          }
          patches = patches.map((q, i) => (i === d.index ? next : q));
        }
        requestPreview();
      },
      strokeEnd: () => {
        drag = null;
      },
      strokeCancel: () => {
        drag = null;
      },
      holding: () => patches.length > 0,
    },
    focus: () => {
      const patch = drag ? patches[drag.index] : undefined;
      return patch && dragAt
        ? { at: { x: dragAt.x, y: dragAt.y }, line: patchOutline(patch), closed: true, hole: false }
        : null;
    },
    /**
     * The view, the options or the paper changed: a new option or another paper recomputes the
     * holes, a new view only redraws.
     */
    refresh: () => {
      const moved = drawnOn !== null && drawnOn !== currentPaper(deps.history());
      if ((restyled() || moved) && patches.length > 0 && dropTimer === undefined) {
        requestPreview();
        return;
      }
      overlay.redraw();
      place();
    },
    /** Confirms the pending patches if they make a cut; patches that make none are dropped. */
    settle: () => confirm(true),
    /** Drops the pending patches and any drag of one; patches already shaking finish their shake. */
    cancel: () => {
      drag = null;
      if (patches.length > 0 && dropTimer === undefined) clear();
    },
    dispose: () => {
      clearTimeout(dropTimer);
      if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
      window.removeEventListener('keydown', onKey);
      actions.remove();
      focus.dispose();
      overlay.destroy();
    },
  };
}
