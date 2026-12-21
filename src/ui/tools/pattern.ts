// The patterns (S6.4): drop round or square patches on the paper and fill them with a lattice of
// holes. A tap drops a patch of the default size; a drag from empty paper sizes one from its
// centre; a drag inside a patch moves it and a drag from its edge resizes it. Any number of
// patches stay pending, drawn as the holes `patternRegion` would cut (recomputed at most once per
// frame) with dashed amber outlines. Confirming (the check button, Enter, another tool, Unfold)
// is one cut; a patch that makes no holes shakes and is dropped. Esc and the cross discard all.

import type { CutSource } from '../../core/document.ts';
import { quantise, removalOf } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper } from '../../core/history.ts';
import { applyCut, type Region } from '../../core/paper.ts';
import { PATTERN, patternRegion, type Patch, type PatternSpec } from '../../core/patterns.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { paperToScreen, screenToPaper, unitPerPixel } from '../../scene/view.ts';
import { useStore, type Tool } from '../../state/store.ts';
import type { ScreenPoint, ToolInput } from '../input/pointerInput.ts';
import { PATTERNS } from './constants.ts';
import { patchOutline, type PatternOverlay } from './patternOverlay.ts';
import type { OverlayPort } from './scissorsOverlay.ts';

export interface PatternDeps {
  port: OverlayPort;
  overlay: PatternOverlay;
  /** The element the confirm and discard buttons go in; it covers the screen. */
  host: HTMLElement;
  history: () => History;
  commit: (source: CutSource) => void;
  reducedMotion: () => boolean;
}

export interface Pattern extends ToolInput {
  /** The view changed: redraw. */
  refresh: () => void;
  /** Confirms the pending patches if they make a cut; patches that make none are dropped. */
  settle: () => void;
  dispose: () => void;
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

const specOf = (list: readonly Patch[]): PatternSpec => {
  const s = useStore.getState();
  return {
    motif: s.patternMotif,
    density: s.patternDensity,
    angle: (s.patternAngle * Math.PI) / 180,
    patches: [...list],
  };
};

const keepInReach = (at: Vec2): Vec2 => [
  clamp(at[0], -PATTERNS.reach, PATTERNS.reach),
  clamp(at[1], -PATTERNS.reach, PATTERNS.reach),
];

type Drag = { kind: 'move'; index: number; last: Vec2 } | { kind: 'size'; index: number } | null;

export function createPattern(deps: PatternDeps): Pattern {
  const { port, overlay, host } = deps;
  let patches: Patch[] = [];
  let drag: Drag = null;
  let frameRequest = 0;
  let dropTimer: ReturnType<typeof setTimeout> | undefined;

  const actions = document.createElement('div');
  actions.className = 'stamp-actions pattern-actions';
  actions.hidden = true;
  actions.append(
    makeButton('Cut the pattern', '✓', () => confirm(false)),
    makeButton('Discard the pattern', '✕', () => clear()),
  );
  host.append(actions);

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
      actions.hidden = true;
      return;
    }
    let bottom = -Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (const patch of patches) {
      for (const point of patchOutline(patch)) {
        const [x, y] = paperToScreen(frame, view, point);
        bottom = Math.max(bottom, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    const { size, gap, between } = PATTERNS.actions;
    const width = size * 2 + between;
    actions.hidden = false;
    actions.style.left = `${clamp((left + right) / 2 - width / 2, 4, frame.width - width - 4)}px`;
    actions.style.top = `${clamp(bottom + gap, 4, frame.height - size - 4)}px`;
  };

  /** The holes for the patches, computed once per frame however many edits came in. */
  const recompute = (): void => {
    frameRequest = 0;
    const h = deps.history();
    const region: Region =
      patches.length > 0 ? patternRegion(currentPaper(h), specOf(patches)) : [];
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
      const out = applyCut(h.plan, paper, removalOf(quantise(source), paper), { keep: 0 });
      if (out.changed) {
        clear();
        deps.commit(source);
        if (empty.length > 0 && !drop) shakeAndDrop(empty);
        return;
      }
      empty.push(...kept);
    }
    if (drop) clear();
    else shakeAndDrop(empty);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (patches.length === 0 || event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      confirm(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clear();
    }
  };
  window.addEventListener('keydown', onKey);

  // Leaving the patterns for another tool confirms what is pending.
  let tool: Tool = useStore.getState().tool;
  // A change to an option shows at once on every pending patch.
  let shape = useStore.getState().patternShape;
  const unsubscribe = useStore.subscribe((state, prev) => {
    if (state.tool !== tool) {
      tool = state.tool;
      if (tool !== 'pattern') confirm(true);
    }
    if (state.patternShape !== shape) {
      shape = state.patternShape;
      patches = patches.map((p) => ({ ...p, shape }));
    }
    if (
      patches.length > 0 &&
      (state.patternMotif !== prev.patternMotif ||
        state.patternDensity !== prev.patternDensity ||
        state.patternAngle !== prev.patternAngle ||
        state.patternShape !== prev.patternShape)
    )
      requestPreview();
  });

  const drop = (at: Vec2, size: number): void => {
    const [x, y] = keepInReach(at);
    patches = [...patches, { shape: useStore.getState().patternShape, x, y, size }];
    requestPreview();
  };

  return {
    tap: (p) => {
      if (hit(p)) return;
      const at = toPaper(p);
      if (at) drop(at, PATTERN.defaultPatch);
    },
    strokeStart: (p) => {
      const found = hit(p);
      const at = toPaper(p);
      if (!at) return;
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
    refresh: () => {
      overlay.redraw();
      place();
    },
    settle: () => confirm(true),
    dispose: () => {
      clearTimeout(dropTimer);
      if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
      unsubscribe();
      window.removeEventListener('keydown', onKey);
      actions.remove();
      overlay.destroy();
    },
  };
}
