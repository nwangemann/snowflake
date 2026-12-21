// What the scissors draw on the SVG overlay: the raw finger path, the fitted amber line and
// the shaded, hatched pieces that would fall. It keeps everything in paper coordinates and
// maps to the screen on each redraw, so a pan, zoom or resize (the stage's view change)
// leaves it where the paper is. Plain DOM calls: nothing here goes through React.

import { toRings, type Region } from '../../core/paper.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen, type View, type ViewFrame } from '../../scene/view.ts';
import { SCISSORS } from './constants.ts';

const NS = 'http://www.w3.org/2000/svg';

export interface OverlayPort {
  getFrame: () => ViewFrame | null;
  getView: () => View | null;
}

/** What is drawn: all in paper coordinates. */
export interface ScissorsDrawing {
  raw: readonly Vec2[];
  fitted: readonly Vec2[] | null;
  /** Closed fitted paths draw closed. */
  closed: boolean;
  /** Regions to shade: the falling pieces, or the hole a closed loop would open. */
  shaded: Region[];
}

function element<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

const num = (v: number): string => (Math.round(v * 100) / 100).toString();

export class ScissorsOverlay {
  private readonly root: SVGGElement;
  private readonly fill: SVGPathElement;
  private readonly hatch: SVGPathElement;
  private readonly raw: SVGPathElement;
  private readonly fitted: SVGPathElement;
  private drawing: ScissorsDrawing | null = null;
  private shaking: Animation | null = null;
  private readonly port: OverlayPort;
  private readonly defs: SVGDefsElement;

  constructor(svg: SVGSVGElement, port: OverlayPort) {
    this.port = port;
    const id = 'scissors-hatch';
    const { fallen, raw, fitted } = SCISSORS;
    const defs = element('defs', {});
    const pattern = element('pattern', {
      id,
      width: String(fallen.hatchGap),
      height: String(fallen.hatchGap),
      patternUnits: 'userSpaceOnUse',
      patternTransform: `rotate(${fallen.hatchAngle})`,
    });
    pattern.append(
      element('line', {
        x1: '0',
        y1: '0',
        x2: '0',
        y2: String(fallen.hatchGap),
        stroke: colors.amber,
        'stroke-opacity': String(fallen.hatchOpacity),
        'stroke-width': String(fallen.hatchWidth),
      }),
    );
    defs.append(pattern);
    this.root = element('g', { class: 'scissors', 'pointer-events': 'none' });
    this.fill = element('path', {
      fill: colors.amber,
      'fill-opacity': String(fallen.opacity),
      'fill-rule': 'evenodd',
    });
    this.hatch = element('path', { fill: `url(#${id})`, 'fill-rule': 'evenodd' });
    this.raw = element('path', {
      fill: 'none',
      stroke: '#FFFFFF',
      'stroke-opacity': String(raw.opacity),
      'stroke-width': String(raw.width),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    this.fitted = element('path', {
      fill: 'none',
      stroke: colors.amber,
      'stroke-width': String(fitted.width),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    this.root.append(this.fill, this.hatch, this.raw, this.fitted);
    this.defs = defs;
    svg.append(defs, this.root);
  }

  /** Shows a drawing (paper coordinates); null clears. */
  set(drawing: ScissorsDrawing | null): void {
    this.stopShake();
    this.drawing = drawing;
    this.redraw();
  }

  /** Redraws from the paper-space drawing at the stage's current view. */
  redraw(): void {
    const frame = this.port.getFrame();
    const view = this.port.getView();
    const d = this.drawing;
    if (!d || !frame || !view) {
      for (const el of [this.fill, this.hatch, this.raw, this.fitted]) el.removeAttribute('d');
      return;
    }
    const line = (pts: readonly Vec2[], closed: boolean): string => {
      if (pts.length === 0) return '';
      const s = pts.map((p) => paperToScreen(frame, view, p));
      return `M${s.map(([x, y]) => `${num(x)} ${num(y)}`).join('L')}${closed ? 'Z' : ''}`;
    };
    const shade = d.shaded
      .flatMap((region) => toRings(region))
      .map((ring) => line(ring, true))
      .join('');
    this.fill.setAttribute('d', shade);
    this.hatch.setAttribute('d', shade);
    this.raw.setAttribute('d', line(d.raw, false));
    this.fitted.setAttribute('d', d.fitted ? line(d.fitted, d.closed) : '');
  }

  /** The line that was drawn shakes sideways and fades, then the drawing clears. */
  shake(reducedMotion: boolean): void {
    const { distance, times, ms } = SCISSORS.shake;
    this.stopShake();
    const target = this.drawing?.fitted ? this.fitted : this.raw;
    const steps = times * 2;
    const frames: Keyframe[] = [{ transform: 'translateX(0)', opacity: 1, offset: 0 }];
    for (let i = 1; i <= steps; i++) {
      const sign = i % 2 === 1 ? 1 : -1;
      frames.push({ transform: `translateX(${sign * distance}px)`, offset: i / (steps + 1) });
    }
    frames.push({ transform: 'translateX(0)', opacity: 0, offset: 1 });
    const keyframes = reducedMotion ? [{ opacity: 1 }, { opacity: 0 }] : frames;
    this.fill.setAttribute('d', '');
    this.hatch.setAttribute('d', '');
    for (const el of [this.raw, this.fitted]) if (el !== target) el.setAttribute('d', '');
    const animation = target.animate(keyframes, { duration: ms, easing: 'linear', fill: 'both' });
    this.shaking = animation;
    void animation.finished.then(
      () => {
        if (this.shaking === animation) this.set(null);
      },
      () => {},
    );
  }

  /** Takes the layer out of the SVG again. */
  destroy(): void {
    this.stopShake();
    this.root.remove();
    this.defs.remove();
  }

  private stopShake(): void {
    this.shaking?.cancel();
    this.shaking = null;
  }
}
