// Surprise on the screen: the one-tap random cut (its lines stroke on together, then the cut happens) and
// the arrival cue (a dotted arc sweeps across the rim corner after a quiet spell). Both draw on
// the SVG overlay in paper coordinates, so a pan or zoom leaves them on the paper.
//
// A tap that cuts nothing is a miss (`SurpriseDeps.miss`): the button shakes. When the chooser
// says the sheet is ready, the screen keeps that answer (`SurpriseDeps.held`): the chooser draws
// sizes and turns at random, so a second asking might still find a small cut, and a sheet that
// was called ready would be cut again. Held taps do not ask the chooser at all. The choice is
// given a clock, so once it has a cut to offer it stops building candidates at its time budget.

import { currentPaper, hasUserCuts, type History } from '../../core/history.ts';
import type { CutSource } from '../../core/document.ts';
import { sheetMarks, startingShape } from '../../core/shapes.ts';
import { chooseSurprise, cueArc, type Random } from '../../core/surprise.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { IDLE_CUE, SURPRISE_DRAW } from './constants.ts';
import { CUE_ENDS } from './lateSurprise.ts';
import type { OverlayPort } from './tool.ts';

// The sheet's palette, for whoever else wants a decoration to match the sheet: it arrives with
// the rest of this late part.
export { surprisePalette } from '../../core/surprise/palette.ts';

const NS = 'http://www.w3.org/2000/svg';
const num = (v: number): string => (Math.round(v * 100) / 100).toString();
/** Where the spark stands, as a CSS transform. */
const moveTo = ([x, y]: Vec2): string => `translate(${num(x)}px, ${num(y)}px)`;
const clock = (): number => performance.now();

export interface SurpriseDeps {
  port: OverlayPort;
  svg: SVGSVGElement;
  history: () => History;
  commit: (source: CutSource) => void;
  /** True while cutting is possible (the flake is not open or playing). */
  enabled: () => boolean;
  /** Confirms what another tool still holds pending. */
  settle: () => void;
  reducedMotion: () => boolean;
  /** True while this sheet, as it is now, has already answered that it is ready. */
  held: () => boolean;
  /** A tap that cut nothing; `ready` when the chooser found nothing more to cut. */
  miss: (ready: boolean) => void;
  /**
   * When the quiet spell before the arrival cue began, on the `performance.now` clock; null when
   * an input has already ended the cue. Left out, the spell begins now.
   */
  quietSince?: number | null;
  random?: Random;
  /** The middle of Surprise's button on the overlay, in CSS pixels, where the spark leaves from. */
  button?: () => Vec2 | null;
}

export interface SurpriseControl {
  /**
   * Makes one random cut; false if nothing was done (busy, not cutting, or no candidate fits).
   * True also for a tap that waits for this module to arrive.
   */
  run: () => boolean;
  /** Keeps the cue in step with the paper after the view changed. */
  refresh: () => void;
  /** Takes away a line still stroking on; its cut is not made. */
  cancel: () => void;
  dispose: () => void;
}

export function createSurprise(deps: SurpriseDeps): SurpriseControl {
  const random = deps.random ?? Math.random;
  const root = document.createElementNS(NS, 'g');
  root.setAttribute('pointer-events', 'none');
  deps.svg.append(root);
  /** The cut's lines, stroked on together: a path each in one group. */
  let drawing: { guide: Vec2[][]; closed: boolean; lines: SVGGElement } | null = null;
  let animation: Animation | null = null;
  /** The outline of the last cut as it glows, and the spark on its way to the next. */
  let glow: { guide: Vec2[][]; closed: boolean; lines: SVGGElement } | null = null;
  let spark: SVGCircleElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cueDots: { at: Vec2; el: SVGCircleElement }[] = [];

  const toScreen = (p: Vec2): Vec2 | null => {
    const frame = deps.port.getFrame();
    const view = deps.port.getView();
    return frame && view ? paperToScreen(frame, view, p) : null;
  };

  const pathOf = (guide: readonly Vec2[], closed: boolean): string => {
    const pts = guide.map(toScreen);
    if (pts.some((p) => p === null)) return '';
    return `M${pts.map((p) => `${num(p![0])} ${num(p![1])}`).join('L')}${closed ? 'Z' : ''}`;
  };

  /** An outline in amber, `width` px wide, one path for each part. */
  const outline = (guide: Vec2[][], closed: boolean, width: number): SVGGElement => {
    const lines = document.createElementNS(NS, 'g');
    lines.setAttribute('fill', 'none');
    lines.setAttribute('stroke', colors.amber);
    lines.setAttribute('stroke-width', String(width));
    lines.setAttribute('stroke-linecap', 'round');
    lines.setAttribute('stroke-linejoin', 'round');
    for (const part of guide) {
      const line = document.createElementNS(NS, 'path');
      line.setAttribute('d', pathOf(part, closed));
      lines.append(line);
    }
    root.append(lines);
    return lines;
  };

  const clearGlow = (): void => {
    glow?.lines.remove();
    glow = null;
  };

  /** The cut just made shows where it is: its outline glows and fades. */
  const showCut = (guide: Vec2[][], closed: boolean): void => {
    clearGlow();
    const lines = outline(guide, closed, SURPRISE_DRAW.glowWidth);
    const mine = { guide, closed, lines };
    glow = mine;
    const done = (): void => {
      if (glow === mine) clearGlow();
    };
    void lines
      .animate([{ opacity: 0.9 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0 }], {
        duration: SURPRISE_DRAW.glowMs,
        easing: 'ease-out',
        fill: 'forwards',
      })
      .finished.then(done, done);
  };

  /** A spark from the button to where the cut begins; null when there is no button to leave from. */
  const fly = (guide: Vec2[][]): Animation | null => {
    const from = deps.button?.();
    const to = guide[0]?.[0] && toScreen(guide[0][0]);
    if (!from || !to) return null;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const { bow } = SURPRISE_DRAW;
    const via: Vec2 = [from[0] + dx / 2 - dy * bow, from[1] + dy / 2 + dx * bow];
    const el = document.createElementNS(NS, 'circle');
    el.setAttribute('r', String(SURPRISE_DRAW.spark));
    el.setAttribute('fill', colors.amber);
    root.append(el);
    spark = el;
    return el.animate(
      [{ transform: moveTo(from) }, { transform: moveTo(via) }, { transform: moveTo(to) }],
      {
        duration: SURPRISE_DRAW.flyMs,
        easing: 'ease-in-out',
        fill: 'forwards',
      },
    );
  };

  const clearSpark = (): void => {
    spark?.remove();
    spark = null;
  };

  const clearLine = (): void => {
    clearSpark();
    animation?.cancel();
    animation = null;
    drawing?.lines.remove();
    drawing = null;
  };

  const clearCue = (): void => {
    for (const d of cueDots) d.el.remove();
    cueDots = [];
  };

  const run = (): boolean => {
    if (drawing || !deps.enabled()) return false;
    cancelCue();
    deps.settle();
    if (deps.held()) {
      deps.miss(false);
      return false;
    }
    const history = deps.history();
    const found = chooseSurprise(history.plan, currentPaper(history), random, {
      doc: history.doc,
      papers: history.papers,
      now: clock,
    });
    if (found === 'ready') {
      deps.miss(true);
      return false;
    }
    if (deps.reducedMotion()) {
      deps.commit(found.source);
      showCut(found.guide, found.closed);
      return true;
    }
    const lines = outline(found.guide, found.closed, SURPRISE_DRAW.width);
    // Each line counts as one long, so the group's one offset draws them all in the same time.
    for (const line of lines.children) {
      line.setAttribute('pathLength', '1');
      line.setAttribute('stroke-dasharray', '1');
    }
    drawing = { guide: found.guide, closed: found.closed, lines };
    const flight = fly(found.guide);
    const stroke = lines.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: SURPRISE_DRAW.drawMs,
      delay: flight ? SURPRISE_DRAW.flyMs : 0,
      easing: 'ease-out',
      fill: 'both',
    });
    animation = stroke;
    void flight?.finished.then(clearSpark, clearSpark);
    void stroke.finished.then(
      () => {
        if (animation !== stroke) return;
        clearLine();
        // The paper may have changed under the animation (an Undo, an Unfold): then no cut.
        if (!deps.enabled() || deps.history() !== history) return;
        deps.commit(found.source);
        showCut(found.guide, found.closed);
      },
      () => {},
    );
    return true;
  };

  // The arrival cue: once, after a quiet spell, while nothing has been cut.
  let cueDone = deps.quietSince === null;
  const cancelCue = (): void => {
    clearTimeout(timer);
    timer = undefined;
    cueDone = true;
    clearCue();
    removeListeners();
  };
  const playCue = (): void => {
    timer = undefined;
    if (cueDone || !deps.enabled() || hasUserCuts(deps.history())) return;
    cueDone = true;
    removeListeners();
    // On a round sheet the corner on edge A lies nearer the center: the arc is drawn across it.
    const { plan, doc } = deps.history();
    const reach = Math.hypot(...sheetMarks(plan, startingShape(doc)).aEnd);
    const arc = cueArc(plan).map((p): Vec2 => [p[0] * reach, p[1] * reach]);
    const { dots, dotRadius, sweepMs, dotMs, opacity } = IDLE_CUE;
    for (let i = 0; i < dots; i++) {
      const t = (i / (dots - 1)) * (arc.length - 1);
      const k = Math.min(arc.length - 2, Math.floor(t));
      const at: Vec2 = [
        arc[k]![0] + (arc[k + 1]![0] - arc[k]![0]) * (t - k),
        arc[k]![1] + (arc[k + 1]![1] - arc[k]![1]) * (t - k),
      ];
      const el = document.createElementNS(NS, 'circle');
      el.setAttribute('r', String(dotRadius));
      el.setAttribute('fill', colors.amber);
      el.style.opacity = '0';
      root.append(el);
      cueDots.push({ at, el });
      const keys = deps.reducedMotion()
        ? [{ opacity: 0 }, { opacity }, { opacity }, { opacity: 0 }]
        : [{ opacity: 0 }, { opacity, offset: 0.25 }, { opacity: 0 }];
      el.animate(keys, {
        duration: dotMs,
        delay: (i / (dots - 1)) * (sweepMs - dotMs),
        fill: 'both',
      });
    }
    placeDots();
    window.setTimeout(clearCue, sweepMs + IDLE_CUE.clearAfterMs);
  };
  const placeDots = (): void => {
    for (const { at, el } of cueDots) {
      const s = toScreen(at);
      if (!s) continue;
      el.setAttribute('cx', num(s[0]));
      el.setAttribute('cy', num(s[1]));
    }
  };
  const onInput = (): void => cancelCue();
  const removeListeners = (): void => {
    for (const name of CUE_ENDS) window.removeEventListener(name, onInput, true);
  };
  if (!cueDone) {
    for (const name of CUE_ENDS) window.addEventListener(name, onInput, true);
    const waited = deps.quietSince == null ? 0 : clock() - deps.quietSince;
    timer = setTimeout(playCue, Math.max(0, IDLE_CUE.afterMs - waited));
  }

  return {
    run,
    refresh: () => {
      for (const shown of [drawing, glow])
        for (const [k, guide] of (shown?.guide ?? []).entries())
          shown!.lines.children[k]?.setAttribute('d', pathOf(guide, shown!.closed));
      placeDots();
    },
    cancel: () => {
      clearLine();
      clearGlow();
    },
    dispose: () => {
      clearTimeout(timer);
      removeListeners();
      clearLine();
      clearGlow();
      clearCue();
      root.remove();
    },
  };
}
