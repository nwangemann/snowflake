// The paper's guides on the SVG overlay: the dashed `iceBlue` line along a fold the paper has
// let go of, and on a first visit the labels "fold", "edge" and "center" and the faint lines of the
// whole sheet the wedge is folded from. Kept in paper coordinates
// and mapped to the screen on each redraw, like the tools' drawings. Plain DOM calls.

import type { SheetLines, SheetMarks } from '../../core/shapes.ts';
import type { FoldPlan, Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { GUIDES } from './constants.ts';
import type { OverlayPort } from './tool.ts';

const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** A screen point as path text. */
const text = ([x, y]: Vec2): string => `${x.toFixed(1)} ${y.toFixed(1)}`;

const NS = 'http://www.w3.org/2000/svg';

/** A path that is only a stroke, in the guides' color. */
function strokePath(attributes: Record<string, string>): SVGPathElement {
  const path = document.createElementNS(NS, 'path');
  const all = { fill: 'none', stroke: colors.iceBlue, 'stroke-linecap': 'round', ...attributes };
  for (const [k, v] of Object.entries(all)) path.setAttribute(k, v);
  return path;
}

/** A sheet line's element: faint, and fading as the labels do. */
function sheetPath(opacity: number, more: Record<string, string> = {}): SVGPathElement {
  const path = strokePath({
    'stroke-width': String(GUIDES.sheet.width),
    'stroke-opacity': String(opacity),
    'stroke-linejoin': 'round',
    ...more,
  });
  path.style.opacity = '0';
  path.style.transition = `opacity ${GUIDES.label.fadeMs}ms ease-out`;
  return path;
}

export interface Guides {
  plan: FoldPlan;
  /** Where the sheet's own edges are (a round or pointed sheet ends short of the wedge's). */
  marks: SheetMarks;
  /** The rest of the open sheet; it shows and fades with the labels. */
  sheet: SheetLines;
  /** Edge A and edge B draw dashed when the paper no longer touches them. */
  looseA: boolean;
  looseB: boolean;
  /** The first-visit labels are showing (false fades them out). */
  labels: boolean;
}

export class GuideOverlay {
  private readonly root: SVGGElement;
  private readonly rim: SVGPathElement;
  private readonly creases: SVGPathElement;
  private readonly lines: SVGPathElement;
  private readonly texts: SVGTextElement[];
  private guides: Guides | null = null;

  private readonly port: OverlayPort;

  constructor(svg: SVGSVGElement, port: OverlayPort) {
    this.port = port;
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('pointer-events', 'none');
    this.rim = sheetPath(GUIDES.sheet.rimOpacity);
    this.creases = sheetPath(GUIDES.sheet.creaseOpacity, {
      'stroke-dasharray': GUIDES.sheet.creaseDash,
    });
    this.lines = strokePath({
      'stroke-opacity': String(GUIDES.fold.opacity),
      'stroke-width': String(GUIDES.fold.width),
      'stroke-dasharray': GUIDES.fold.dash,
    });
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
    this.root.append(this.rim, this.creases, this.lines, ...this.texts);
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
      this.rim.style.opacity = this.creases.style.opacity = '0';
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
    this.drawSheet(g, px);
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

  /** The sheet round the wedge. Its lines stay as they were while they fade. */
  private drawSheet({ sheet, labels }: Guides, px: (p: Vec2) => Vec2): void {
    this.rim.style.opacity = this.creases.style.opacity = labels ? '1' : '0';
    if (!labels) return;
    const o = px([0, 0]);
    this.rim.setAttribute('d', `M${sheet.rim.map((p) => text(px(p))).join('L')}`);
    const crease = (end: Vec2) => {
      const e = px(end);
      const share = GUIDES.sheet.gapPx / Math.hypot(e[0] - o[0], e[1] - o[1]);
      if (share >= 1) return '';
      return `M${text([o[0] + (e[0] - o[0]) * share, o[1] + (e[1] - o[1]) * share])}L${text(e)}`;
    };
    this.creases.setAttribute('d', sheet.creases.map(crease).join(''));
  }

  destroy(): void {
    this.root.remove();
  }
}
