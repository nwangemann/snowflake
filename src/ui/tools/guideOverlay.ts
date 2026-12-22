// The paper's guides on the SVG overlay: the dashed `iceBlue` line along a fold the paper has
// let go of, and the first-visit labels "fold", "edge" and "centre". Kept in paper coordinates
// and mapped to the screen on each redraw, like the tools' drawings. Plain DOM calls.

import type { SheetMarks } from '../../core/shapes.ts';
import type { FoldPlan, Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { GUIDES } from './constants.ts';
import type { OverlayPort } from './tool.ts';

const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

const NS = 'http://www.w3.org/2000/svg';

export interface Guides {
  plan: FoldPlan;
  /** Where the sheet's own edges are (a round or pointed sheet ends short of the wedge's). */
  marks: SheetMarks;
  /** Edge A and edge B draw dashed when the paper no longer touches them. */
  looseA: boolean;
  looseB: boolean;
  /** The first-visit labels are showing (false fades them out). */
  labels: boolean;
}

export class GuideOverlay {
  private readonly root: SVGGElement;
  private readonly lines: SVGPathElement;
  private readonly texts: SVGTextElement[];
  private guides: Guides | null = null;

  private readonly port: OverlayPort;

  constructor(svg: SVGSVGElement, port: OverlayPort) {
    this.port = port;
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('pointer-events', 'none');
    this.lines = document.createElementNS(NS, 'path');
    for (const [k, v] of Object.entries({
      fill: 'none',
      stroke: colors.iceBlue,
      'stroke-opacity': String(GUIDES.fold.opacity),
      'stroke-width': String(GUIDES.fold.width),
      'stroke-dasharray': GUIDES.fold.dash,
      'stroke-linecap': 'round',
    }))
      this.lines.setAttribute(k, v);
    this.texts = [GUIDES.words.fold, GUIDES.words.fold, GUIDES.words.edge, GUIDES.words.centre].map(
      (word) => {
        const t = document.createElementNS(NS, 'text');
        t.textContent = word;
        t.setAttribute('fill', colors.ink);
        t.setAttribute('font-size', String(GUIDES.label.size));
        t.setAttribute('text-anchor', 'middle');
        t.setAttribute('dominant-baseline', 'middle');
        t.style.transition = `opacity ${GUIDES.label.fadeMs}ms ease-out`;
        return t;
      },
    );
    this.root.append(this.lines, ...this.texts);
    svg.prepend(this.root);
  }

  set(guides: Guides | null): void {
    this.guides = guides;
    this.redraw();
  }

  redraw(): void {
    const frame = this.port.getFrame();
    const view = this.port.getView();
    const g = this.guides;
    if (!g || !frame || !view) {
      this.lines.removeAttribute('d');
      for (const t of this.texts) t.style.opacity = '0';
      return;
    }
    const { wedge, omega } = g.plan;
    const o: Vec2 = wedge[0]!;
    const aEnd = wedge[1]!;
    const bEnd = wedge[wedge.length - 1]!;
    const px = (p: Vec2) => paperToScreen(frame, view, p);
    const [ox, oy] = px(o);
    const seg = (end: Vec2) => {
      const [x, y] = px(end);
      return `M${ox.toFixed(1)} ${oy.toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`;
    };
    this.lines.setAttribute('d', (g.looseA ? seg(aEnd) : '') + (g.looseB ? seg(bEnd) : ''));
    // Each label sits at a paper point, pushed outward on the screen by a fixed distance.
    const put = (t: SVGTextElement, at: Vec2, away: Vec2) => {
      const [x, y] = px(at);
      const [x2, y2] = px([at[0] + away[0], at[1] + away[1]]);
      const len = Math.hypot(x2 - x, y2 - y) || 1;
      const d = GUIDES.label.offsetPx;
      t.setAttribute('x', (x + ((x2 - x) / len) * d).toFixed(1));
      t.setAttribute('y', (y + ((y2 - y) / len) * d).toFixed(1));
      t.style.opacity = g.labels ? String(GUIDES.label.opacity) : '0';
    };
    const [tA, tB, tEdge, tCentre] = this.texts as [
      SVGTextElement,
      SVGTextElement,
      SVGTextElement,
      SVGTextElement,
    ];
    const { marks } = g;
    put(tA, mid(o, marks.aEnd), [0, -1]);
    put(tB, mid(o, marks.bEnd), [-Math.sin(omega), Math.cos(omega)]);
    put(tEdge, marks.rim, marks.out);
    put(tCentre, o, [-marks.rim[0], -marks.rim[1]]);
  }

  destroy(): void {
    this.root.remove();
  }
}
