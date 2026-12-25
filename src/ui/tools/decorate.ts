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
//
// Stacking: a border asked where the sheet already wears one is moved in past it (`decorStack`),
// and the Depth slider shows where it went. "Just here": while the brush is on, a drag on the
// paper leaves patches along its way and the decoration is kept to them; they are stored with
// it. "For this one": the tool tries what `decorSuggest` would offer on the paper as it is and
// hands back the first few that cut enough to be worth a tile.
//
// On a paper with windows a border goes round the rim, the windows or both (`place`). The choice
// is kept for the next border; a paper without windows has it round the rim.
//
// A set (`core/decorSets.ts`) is pending in the same way, all its parts at once, and is kept as
// one step. Amount moves all of it, Depth and the brush are not for it, and the arrows go from
// set to set.

import {
  decorate,
  DECOR_STYLE,
  DECOR_STYLES,
  trueEdges,
  type Decoration,
  type DecorSpec,
  type DecorStyle,
  type Place,
  type TrueEdges,
} from '../../core/decor.ts';
import { DECOR_SET_IDS, isDressed, type DecorSetId, type Dressed } from '../../core/decorSets.ts';
import { QUANT, type CutSource } from '../../core/document.ts';
import { FORMAT_LIMITS } from '../../core/formatLimits.ts';
import type { History } from '../../core/history.ts';
import { currentPaper, tryCut, type TriedCut } from '../../core/history.ts';
import type { Region } from '../../core/paper.ts';
import type { Patch } from '../../core/patterns.ts';
import type { StampId } from '../../core/stamps.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { paperToScreen, screenToPaper, type ViewFrame } from '../../scene/view.ts';
import { NO_INPUT, type ScreenPoint, type ToolInput } from '../input/pointerInput.ts';
import { actionsAt, type ScreenBox } from './actions.ts';
import { DECORATE, PATTERNS } from './constants.ts';
import type { DecorOverlay } from './decorOverlay.ts';
import { dressed } from './decorSet.ts';
import { ownCuts, steppedDepth } from './decorStack.ts';
import {
  sameSuggestion,
  sheetStamps,
  suggestionPool,
  type PaletteOf,
  type Suggestion,
} from './decorSuggest.ts';
import { styleOrder } from './decorTile.ts';
import { createPendingFocus } from './pendingFocus.ts';
import { isTextField, takesArrows } from '../input/textField.ts';
import type { OverlayPort, Tool } from './tool.ts';

export interface DecorateDeps {
  port: OverlayPort;
  overlay: DecorOverlay;
  /** The element the confirm and discard buttons go in; it covers the screen. */
  host: HTMLElement;
  /** The stack of messages and sliders at the foot of the free area; the buttons keep off it. */
  dock: HTMLElement;
  history: () => History;
  commit: (source: CutSource, tried?: TriedCut) => void;
  /** Commits a set that was tried, its parts one step. */
  commitTried: (tried: TriedCut) => void;
  /** Arms a set: the one a tile shows as chosen. */
  setSet: (set: DecorSetId) => void;
  /** The armed set, and the amount a set is asked at. */
  set: () => { armed: DecorSetId | null; amount: number };
  /** Arms a style: the one a tile shows as chosen. */
  setStyle: (style: DecorStyle) => void;
  /** The armed style, and the first style of the shelf that shows. */
  style: () => { armed: DecorStyle | null; first: DecorStyle };
  /**
   * What is asked of a style: its first place, and the amount and depth the sliders stand at.
   * `fresh` leaves out a depth shown for the decoration now pending.
   */
  spec: (style: DecorStyle, fresh: boolean) => DecorSpec;
  /** A decoration came to be pending, or stopped being so. */
  setPending: (pending: boolean) => void;
  /** The depth a border was moved in to, in steps of the length grid, for the slider to show. */
  setDepth: (steps: number | null) => void;
  /** Where borders go, as last chosen on the switch, and choosing it. */
  where: () => Place;
  setWhere: (where: Place) => void;
  /** Where the pending border goes; null when it has no choice of place. */
  setWhereNow: (where: Place | null) => void;
  /** Whether a drag on the paper brushes the pending decoration, and switching that. */
  brush: () => boolean;
  setBrush: (on: boolean) => void;
  /** Says a line in the dock. */
  say: (text: string) => void;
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
  pick: (style: DecorStyle, at?: Suggestion) => boolean;
  /** The same for a set. False when too little of it finds room on this paper. */
  pickSet: (set: DecorSetId) => boolean;
  /**
   * Moves to the next style (1) or the one before (-1) that cuts anything on this paper, round
   * the whole list, and shows it; from a set, to the next set. False when no other one does.
   */
  step: (by: 1 | -1) => boolean;
  /**
   * A slider moved: what is pending is asked again as the sliders now stand. `resting` when the
   * slider was let go.
   */
  adjust: (resting: boolean) => void;
  /**
   * Moves the pending border to the rim, the windows or both, and keeps that place for the
   * borders after it. One with nothing to cut there stays pending with no holes, and says so.
   */
  place: (where: Place) => void;
  /**
   * Turns the brush on or off. On, a drag on the paper keeps what is pending to where it
   * passes; off, the decoration is on the whole sheet again.
   */
  brush: (on: boolean) => void;
  /**
   * Picks the decorations to offer for the sheet as it is and hands them to `done`, a little
   * later, or at once when they are known for this paper and these sliders. `h` is the work as it stands, `tray`
   * the stamp chosen in the stamps' tray, `paletteOf` Surprise's way to a sheet's palette once
   * it has arrived. The answer is a call to stop waiting.
   */
  suggest: (
    done: (list: readonly Suggestion[]) => void,
    h: History,
    tray: StampId,
    paletteOf: PaletteOf | null,
  ) => () => void;
}

const snap = (v: number): number => Math.round(v * QUANT.length) / QUANT.length + 0;

const makeButton = (label: string, glyph: string, onClick: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'control stamp-action';
  b.setAttribute('aria-label', label);
  b.textContent = glyph;
  b.addEventListener('click', onClick);
  return b;
};

/**
 * Where the buttons go when `foot` px at the foot of the free area are kept free: under the
 * paper, or above or beside it, as a stamp's do. A sheet that leaves no such room (a phone's)
 * has them at the foot of the free area, beside the paper there.
 */
function spot(
  frame: ViewFrame,
  outline: readonly Vec2[],
  box: ScreenBox,
  foot: number,
): { left: number; top: number } {
  let at = actionsAt(frame, box, foot);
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
  return at;
}

export function createDecorate(deps: DecorateDeps): Decorate {
  const { port, overlay, host, dock } = deps;

  /**
   * What is pending: what was asked, and the paper its holes were worked out on. A set keeps what
   * it came to as well, until its amount moves.
   */
  let pending:
    | { spec: DecorSpec; paper: Region }
    | { set: DecorSetId; made: Dressed | null; paper: Region }
    | null = null;
  /** The true edges of the paper last decorated, kept while that paper is the current one. */
  let kept: { paper: Region; edges: TrueEdges } | null = null;
  let frameRequest = 0;
  /** The last decoration took longer to work out than a moving slider can wait for. */
  let slow = false;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  let dropTimer: ReturnType<typeof setTimeout> | undefined;
  /** Where the brush has passed: what is pending is kept to these. None is the whole sheet. */
  let patches: Patch[] = [];
  /**
   * Where borders go for as long as something is pending, when that is not the switch's own
   * place: a suggestion brought its own, or the switch's had no room.
   */
  let placeNow: Place | null = null;
  /** The last style asked for came to no holes. */
  let bare = false;
  /** Why the last request cut nothing. */
  let refused: Decoration['refused'];
  /** What was last picked for a paper, with which stamps and with the sliders standing where. */
  let offered: { paper: Region; key: string; list: readonly Suggestion[] } | null = null;

  const actions = document.createElement('div');
  actions.className = 'stamp-actions decor-actions';
  actions.hidden = true;
  actions.append(
    makeButton('Keep the decoration', '✓', () => confirm(false)),
    makeButton('Discard the decoration', '✕', () => clear()),
  );
  host.append(actions);
  const focus = createPendingFocus(actions);

  /** What stands in the dock, in CSS pixels, a slide of the controls left out. */
  let docked: ScreenBox[] = [];

  const place = (): void => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) {
      focus.hide();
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
    const { size, gap, between } = DECORATE.actions;
    let at = spot(frame, outline, box, DECORATE.actions.dock);
    // A message beside the sliders makes the dock taller: the buttons then stand above all of it.
    const met = docked.some(
      (d) =>
        at.left < d.right &&
        at.left + size * 2 + between > d.left &&
        at.top < d.bottom &&
        at.top + size > d.top,
    );
    if (met) {
      const top = Math.min(...docked.map((d) => d.top));
      at = spot(frame, outline, box, frame.height - frame.insets.bottom - top + gap);
    }
    actions.hidden = false;
    actions.style.left = `${at.left}px`;
    actions.style.top = `${at.top}px`;
  };

  /** The dock is read again whenever its height changes: a message came or went, or the sliders did. */
  const dockSize = new ResizeObserver(() => {
    docked = [...dock.children]
      .filter((e): e is HTMLElement => e instanceof HTMLElement && e.offsetWidth > 0)
      .map((e) => {
        const left = dock.offsetLeft + e.offsetLeft;
        const top = dock.offsetTop + e.offsetTop;
        return { left, top, right: left + e.offsetWidth, bottom: top + e.offsetHeight };
      });
    place();
  });
  dockSize.observe(dock);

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
    patches = [];
    placeNow = null;
    overlay.setPatches(patches);
    overlay.set([]);
    place();
    deps.setWhereNow(null);
    deps.setPending(false);
    deps.setDepth(null);
    deps.setBrush(false);
  };

  /** The paper's true edges, worked out once for as long as the paper is the current one. */
  const edgesNow = (): TrueEdges => {
    const h = deps.history();
    const paper = currentPaper(h);
    if (kept?.paper !== paper) kept = { paper, edges: trueEdges(h.plan, paper) };
    return kept.edges;
  };

  /** True for a style that has a choice of place on this paper: a border where there are windows. */
  const hasChoice = (style: DecorStyle): boolean =>
    DECOR_STYLE[style].places.length > 1 && edgesNow().windows.length > 0;

  /**
   * A style as it is first asked: at its place (or a suggestion's), at the sliders' amount and
   * depth, a border moved in past any border the sheet already wears there.
   */
  const build = (style: DecorStyle, at?: Suggestion): { spec: DecorSpec; moved: number | null } => {
    const base = deps.spec(style, true);
    const asked: DecorSpec = {
      ...base,
      ...(at ? { where: at.where } : hasChoice(style) ? { where: placeNow ?? deps.where() } : {}),
      ...(at?.stamp !== undefined ? { stamp: at.stamp } : {}),
    };
    const steps = steppedDepth(ownCuts(deps.history()), asked);
    const moved = steps !== Math.round(asked.depth * QUANT.length);
    return {
      spec: moved ? { ...asked, depth: steps / QUANT.length } : asked,
      moved: moved ? steps : null,
    };
  };

  /** What is pending, kept to where the brush has passed. */
  const brushed = (spec: DecorSpec): DecorSpec => {
    const { patches: _, ...whole } = spec;
    return patches.length > 0 ? { ...whole, patches } : whole;
  };

  /**
   * The holes of what was asked, on the paper as it is now; true when there are any. With `hold`
   * a request that cuts nothing is pending all the same, showing no holes: a slider is on it.
   */
  const work = (spec: DecorSpec, hold = false): boolean => {
    const h = deps.history();
    const paper = currentPaper(h);
    const edges = edgesNow();
    const before = performance.now();
    const made = decorate(h.plan, paper, spec, undefined, edges);
    const { removal } = made;
    slow = performance.now() - before > DECORATE.live.budgetMs;
    refused = made.refused;
    bare = removal.length === 0;
    if (bare && !hold) return false;
    pending = { spec, paper };
    overlay.set(removal);
    place();
    deps.setWhereNow(hasChoice(spec.style) ? spec.where : null);
    deps.setPending(true);
    return true;
  };

  /** The holes of a whole set, in the same way; true when enough of it finds room. */
  const workSet = (set: DecorSetId, hold = false): boolean => {
    const h = deps.history();
    const before = performance.now();
    const made = dressed(h, set, deps.set().amount);
    slow = performance.now() - before > DECORATE.live.budgetMs;
    if (!isDressed(made) && !hold) return false;
    pending = { set, made, paper: currentPaper(h) };
    overlay.set(made.removal);
    place();
    deps.setWhereNow(null);
    deps.setPending(true);
    return true;
  };

  /** Arms a set and shows it, pending; false, and nothing pending, when it finds too little room. */
  const showSet = (set: DecorSetId): boolean => {
    clear();
    deps.setSet(set);
    return workSet(set);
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
    // The windows a border went round are gone (an undo): it goes round the rim.
    if ('spec' in pending && DECOR_STYLE[pending.spec.style].places.length > 1) {
      const { style, where, stamp } = pending.spec;
      if (where !== 'rim' && !hasChoice(style)) {
        const asked = build(style, { style, where: 'rim', ...(stamp ? { stamp } : {}) });
        pending = { spec: brushed(asked.spec), paper: pending.paper };
        deps.setDepth(asked.moved);
      }
    }
    const holds =
      'set' in pending
        ? workSet(pending.set, moved)
        : work(pending.spec, moved || patches.length > 0);
    if (!holds) clear();
  };

  /** Arms a style and shows it, pending; false, and nothing pending, when it cuts nothing. */
  const show = (style: DecorStyle, at?: Suggestion): boolean => {
    halt();
    deps.setStyle(style);
    if (at && hasChoice(style)) placeNow = at.where;
    const { spec, moved } = build(style, at);
    if (work(brushed(spec), patches.length > 0)) {
      deps.setDepth(moved);
      return true;
    }
    // No room at the place last chosen: the rim, so that a tile never fails for a choice made
    // on another sheet, with no switch showing to take it back.
    if (!at && spec.where !== DECOR_STYLE[style].places[0]) {
      placeNow = DECOR_STYLE[style].places[0]!;
      return show(style);
    }
    clear();
    return false;
  };

  /** Where the sliders stand for every style: what a try of a suggestion is worked out with. */
  const slidersNow = (): string =>
    DECOR_STYLES.map((style) => {
      const { amount, depth } = deps.spec(style, true);
      return `${amount} ${depth}`;
    }).join();

  /** The dock's line for a style that had nothing to cut. */
  const line = (style: DecorStyle, at?: Suggestion): string => {
    const where = at?.where ?? DECOR_STYLE[style].places[0];
    if (where === 'windows' && edgesNow().windows.length === 0) return DECORATE.lines.windows;
    return refused === 'harm' ? DECORATE.lines.harm : DECORATE.lines.nothing;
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
    if ('set' in pending) {
      const h = deps.history();
      const { set, made } = pending;
      const out = made?.from === h ? made : dressed(h, set, deps.set().amount);
      if (isDressed(out)) {
        clear();
        deps.commitTried(out);
      } else if (drop) clear();
      else shakeAndDrop();
      return;
    }
    const source: CutSource = { tool: 'decor', spec: pending.spec, keep: 0 };
    const out = tryCut(deps.history(), source);
    if (out.changed) {
      clear();
      deps.commit(source, out);
    } else if (drop) clear();
    else {
      if (patches.length > 0) deps.say(DECORATE.lines.brush);
      shakeAndDrop();
    }
  };

  const onKey = (event: KeyboardEvent): void => {
    if (!pending || event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (isTextField(event.target)) return;
    if (event.key === 'Enter') {
      if (!focus.confirms(event)) return;
      event.preventDefault();
      confirm(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clear();
    }
  };

  const step = (by: 1 | -1): boolean => {
    if (dropTimer !== undefined) return false;
    const from = deps.set().armed;
    if (from) {
      const count = DECOR_SET_IDS.length;
      const here = DECOR_SET_IDS.indexOf(from);
      for (let tried = 1; tried < count; tried++) {
        const set = DECOR_SET_IDS[(here + by * tried + count) % count]!;
        if (!workSet(set)) continue;
        halt();
        deps.setSet(set);
        return true;
      }
      return false;
    }
    const order = styleOrder();
    const { armed, first } = deps.style();
    // With no style armed yet, the first step forward lands on the first tile that shows.
    let at = armed ? order.indexOf(armed) : order.indexOf(first) - (by === 1 ? 1 : 0);
    for (let tried = 1; tried < order.length + (armed ? 0 : 1); tried++) {
      at = (at + by + order.length) % order.length;
      const style = order[at]!;
      const { spec, moved } = build(style);
      if (work(brushed(spec))) {
        halt();
        deps.setStyle(style);
        deps.setDepth(moved);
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
    if (event.defaultPrevented || takesArrows(event.target)) return;
    event.preventDefault();
    if (!step(event.key === 'ArrowRight' ? 1 : -1)) deps.onMiss?.();
  };
  window.addEventListener('keydown', onArrow);
  window.addEventListener('keydown', onKey);

  /** The last place the brush left a patch, in paper units. */
  let last: readonly [number, number] | null = null;

  /** Leaves a patch where the brush is, once it has moved a step on from the last one. */
  const dab = (p: { x: number; y: number }, always: boolean): boolean => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!pending || !frame || !view) return false;
    if (patches.length >= FORMAT_LIMITS.decorPatches[1]) return false;
    const [x, y] = screenToPaper(frame, view, p.x, p.y);
    const { radius, step: apart } = DECORATE.brush;
    if (!always && last && Math.hypot(x - last[0], y - last[1]) < apart) return false;
    const { reach } = PATTERNS;
    if (Math.abs(x) > reach || Math.abs(y) > reach) return false;
    last = [x, y];
    patches = [...patches, { shape: 'circle', x: snap(x), y: snap(y), size: snap(radius) }];
    return true;
  };

  /** The patches changed: the outlines follow at once, the holes on the next frame. */
  const repaint = (): void => {
    if (!pending || 'set' in pending) return;
    pending = { spec: brushed(pending.spec), paper: pending.paper };
    overlay.setPatches(patches);
    if (frameRequest === 0) frameRequest = requestAnimationFrame(rework);
  };

  /** The brush: a tap leaves one patch, a drag a patch every step of its way. */
  const brushInput: ToolInput = {
    tap: (p) => {
      if (dab(p, true)) repaint();
    },
    strokeStart: (p) => {
      if (dab(p, true)) repaint();
    },
    strokeMove: (points: ScreenPoint[]) => {
      let added = false;
      for (const point of points) added = dab(point, false) || added;
      if (added) repaint();
    },
  };

  let offering: ReturnType<typeof setTimeout> | undefined;

  return {
    // The whole sheet is decorated, so a tap or a stroke on the paper does nothing, unless the
    // brush is on and something is pending for it to keep to a place.
    get input(): ToolInput {
      return pending && dropTimer === undefined && deps.brush() ? brushInput : NO_INPUT;
    },
    pick: (style, at) => {
      focus.asked();
      if (show(style, at)) return true;
      deps.say(line(style, at));
      deps.onMiss?.();
      return false;
    },
    pickSet: (set) => {
      focus.asked();
      if (showSet(set)) return true;
      deps.say(DECORATE.lines.nothing);
      deps.onMiss?.();
      return false;
    },
    step,
    place: (where) => {
      if (!pending || !('spec' in pending) || dropTimer !== undefined) return;
      const { style, stamp } = pending.spec;
      halt();
      placeNow = null;
      deps.setWhere(where);
      const { spec, moved } = build(style, {
        style,
        where,
        ...(stamp !== undefined ? { stamp } : {}),
      });
      work(brushed(spec), true);
      deps.setDepth(moved);
      if (bare) deps.say(patches.length > 0 ? DECORATE.lines.brush : line(style, { style, where }));
    },
    brush: (on) => {
      deps.setBrush(on && pending !== null && 'spec' in pending);
      last = null;
      if (!on && patches.length > 0) {
        patches = [];
        repaint();
      }
    },
    suggest: (done, h, tray, paletteOf) => {
      clearTimeout(offering);
      const paper = currentPaper(h);
      const stamps = sheetStamps(h, tray, paletteOf);
      const key = `${stamps.join(' ')} ${slidersNow()}`;
      if (offered?.paper === paper && offered.key === key) {
        done(offered.list);
        return () => {};
      }
      const { count, least, waitMs } = DECORATE.suggest;
      const list: Suggestion[] = [];
      let pool: Suggestion[] | null = null;
      // One try a turn, so a paper that takes long to decorate holds no frame for all of them.
      const next = (): void => {
        offering = undefined;
        if (currentPaper(deps.history()) !== paper) return;
        const edges = edgesNow();
        pool ??= suggestionPool(h, edges, stamps);
        const s = pool.shift();
        if (s) {
          const made = decorate(h.plan, paper, build(s.style, s).spec, undefined, edges);
          if (
            made.kept >= least[DECOR_STYLE[s.style].shelf] &&
            !list.some((o) => sameSuggestion(o, s))
          )
            list.push(s);
        }
        if (s && list.length < count) {
          offering = setTimeout(next, 0);
          return;
        }
        offered = { paper, key, list };
        done(list);
      };
      offering = setTimeout(next, waitMs);
      return () => clearTimeout(offering);
    },
    adjust: (resting) => {
      if (!pending || dropTimer !== undefined) return;
      if ('set' in pending) pending = { ...pending, made: null };
      else {
        const { where, stamp } = pending.spec;
        pending = {
          spec: brushed({
            ...deps.spec(pending.spec.style, false),
            where,
            ...(stamp !== undefined ? { stamp } : {}),
          }),
          paper: pending.paper,
        };
      }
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
      clearTimeout(offering);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onArrow);
      dockSize.disconnect();
      actions.remove();
      focus.dispose();
      overlay.destroy();
    },
  };
}
