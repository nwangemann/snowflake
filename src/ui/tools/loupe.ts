// The loupe: while a finger drags a tool (a scissors stroke, a stamp or a patch being moved
// or shaped), a small round lens shows the area under the finger at twice the view's size, with
// the line that would be cut, above the finger (below it near the top of the screen). Touch only:
// a mouse or pen never shows it.
// The paper's outline is kept on the overlay as an unrendered path in screen pixels, in step
// with the paper and the view; the lens draws it with an SVG `<use>`, scaled about the finger
// inside a clip circle, as a flat paper-colored shape. The tools report the finger and the line
// through `Tool.focus`; the lens reads it once per animation frame after a touch event. A stamp's
// outline is filled as the hole it would make. While the lens shows, the root element carries
// `data-loupe`, so the stamp's handle discs and buttons (DOM, above the overlay) step aside.

import { toRings, type Region } from '../../core/paper.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { LOUPE } from './constants.ts';
import type { DragFocus, OverlayPort } from './tool.ts';

const NS = 'http://www.w3.org/2000/svg';
const PAPER_ID = 'loupe-paper';
const CLIP_ID = 'loupe-clip';

function element<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

const num = (v: number): string => (Math.round(v * 100) / 100).toString();

/** Where the lens sits for a finger at (x, y) on a `width` × `height` px overlay. */
export function lensCentre(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const { diameter, offset, flipWithin, margin } = LOUPE;
  const r = diameter / 2;
  const below = y < flipWithin;
  const lo = r + margin;
  const keep = (v: number, hi: number): number => Math.min(Math.max(lo, hi), Math.max(lo, v));
  return {
    x: keep(x, width - r - margin),
    y: keep(below ? y + offset : y - offset, height - r - margin),
  };
}

export interface LoupeDeps {
  port: OverlayPort;
  /** The paper as it is now (the top layer while cutting). */
  paper: () => Region;
  /** The drag in progress, if any tool has one. */
  focus: () => DragFocus | null;
}

export class Loupe {
  private readonly deps: LoupeDeps;
  private readonly defs: SVGDefsElement;
  private readonly outline: SVGPathElement;
  private readonly clipCircle: SVGCircleElement;
  private readonly root: SVGGElement;
  private readonly ground: SVGCircleElement;
  private readonly zoomed: SVGGElement;
  private readonly line: SVGPathElement;
  private readonly ring: SVGCircleElement;
  private readonly shadow: SVGCircleElement;
  /** Touch pointers down anywhere on the page. */
  private readonly touches = new Set<number>();
  private frameRequest = 0;
  private outlineStale = true;
  private shown = false;

  /** Draws in `svg` before `mark`, so that what is drawn later than it stays over this. */
  constructor(svg: SVGSVGElement, deps: LoupeDeps, mark: Node) {
    this.deps = deps;
    const r = String(LOUPE.diameter / 2);
    this.defs = element('defs', {});
    this.outline = element('path', { id: PAPER_ID, fill: colors.paper, 'fill-rule': 'evenodd' });
    const clip = element('clipPath', { id: CLIP_ID });
    this.clipCircle = element('circle', { r });
    clip.append(this.clipCircle);
    this.defs.append(this.outline, clip);

    this.root = element('g', { class: 'loupe', 'pointer-events': 'none', visibility: 'hidden' });
    const lens = element('g', { 'clip-path': `url(#${CLIP_ID})` });
    this.ground = element('circle', { r, fill: colors.night });
    this.zoomed = element('g', {});
    this.zoomed.append(element('use', { href: `#${PAPER_ID}` }));
    this.line = element('path', {
      fill: 'none',
      stroke: colors.amber,
      'stroke-width': String(LOUPE.line.width),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'vector-effect': 'non-scaling-stroke',
      'fill-rule': 'evenodd',
    });
    this.zoomed.append(this.line);
    lens.append(this.ground, this.zoomed);
    this.shadow = element('circle', {
      r: String(LOUPE.diameter / 2 + LOUPE.shadow.width / 2),
      fill: 'none',
      stroke: colors.night,
      'stroke-opacity': String(LOUPE.shadow.opacity),
      'stroke-width': String(LOUPE.shadow.width),
    });
    this.ring = element('circle', {
      r,
      fill: 'none',
      stroke: colors.ink,
      'stroke-opacity': String(LOUPE.ring.opacity),
      'stroke-width': String(LOUPE.ring.width),
    });
    this.root.append(this.shadow, lens, this.ring);
    svg.insertBefore(this.defs, mark);
    svg.insertBefore(this.root, mark);

    window.addEventListener('pointerdown', this.onPointer);
    window.addEventListener('pointermove', this.onPointer);
    window.addEventListener('pointerup', this.onPointer);
    window.addEventListener('pointercancel', this.onPointer);
  }

  /** The paper or the view changed: the outline is redrawn now if the lens shows, else when it next does. */
  refresh(): void {
    this.outlineStale = true;
    if (this.shown) this.update();
  }

  /** Hides the lens until the next touch event finds a drag in progress. */
  cancel(): void {
    this.hide();
  }

  dispose(): void {
    if (this.frameRequest !== 0) cancelAnimationFrame(this.frameRequest);
    window.removeEventListener('pointerdown', this.onPointer);
    window.removeEventListener('pointermove', this.onPointer);
    window.removeEventListener('pointerup', this.onPointer);
    window.removeEventListener('pointercancel', this.onPointer);
    this.hide();
    this.root.remove();
    this.defs.remove();
  }

  /** Every touch event: track the finger, then look at the drag after the tools have had it. */
  private readonly onPointer = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') {
      if (this.shown) this.hide();
      return;
    }
    if (event.type === 'pointerup' || event.type === 'pointercancel') {
      this.touches.delete(event.pointerId);
    } else {
      this.touches.add(event.pointerId);
    }
    if (this.frameRequest === 0) {
      this.frameRequest = requestAnimationFrame(() => {
        this.frameRequest = 0;
        this.update();
      });
    }
  };

  private update(): void {
    const focus = this.touches.size > 0 ? this.deps.focus() : null;
    const frame = this.deps.port.getFrame();
    const view = this.deps.port.getView();
    if (!focus || !frame || !view) {
      this.hide();
      return;
    }
    const toScreen = (p: Vec2): string => {
      const [x, y] = paperToScreen(frame, view, p);
      return `${num(x)} ${num(y)}`;
    };
    const path = (ring: readonly Vec2[], closed: boolean): string =>
      ring.length === 0 ? '' : `M${ring.map(toScreen).join('L')}${closed ? 'Z' : ''}`;
    if (this.outlineStale) {
      this.outlineStale = false;
      const d = toRings(this.deps.paper())
        .map((ring) => path(ring, true))
        .join('');
      this.outline.setAttribute('d', d);
    }
    this.line.setAttribute('d', path(focus.line, focus.closed));
    this.line.setAttribute('fill', focus.hole ? colors.night : 'none');
    this.line.setAttribute('fill-opacity', String(LOUPE.holeOpacity));
    const { x, y } = focus.at;
    const c = lensCentre(x, y, frame.width, frame.height);
    const s = LOUPE.scale;
    this.zoomed.setAttribute(
      'transform',
      `translate(${num(c.x)} ${num(c.y)}) scale(${s}) translate(${num(-x)} ${num(-y)})`,
    );
    for (const circle of [this.clipCircle, this.ground, this.shadow, this.ring]) {
      circle.setAttribute('cx', num(c.x));
      circle.setAttribute('cy', num(c.y));
    }
    this.root.setAttribute('visibility', 'visible');
    document.documentElement.toggleAttribute('data-loupe', true);
    this.shown = true;
  }

  private hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.setAttribute('visibility', 'hidden');
    document.documentElement.toggleAttribute('data-loupe', false);
  }
}
