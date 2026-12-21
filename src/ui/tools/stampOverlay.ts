// What the stamp tool draws on the SVG overlay: the pending stamp as the hole it would make
// (the night ground showing through, where it lies on the paper) with an amber outline. It keeps
// paper coordinates and maps to the screen on each redraw, so a pan or zoom leaves it in place.
// Plain DOM calls: nothing here goes through React.

import { toRings, type Region } from '../../core/paper.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { STAMPS } from './constants.ts';
import type { OverlayPort } from './scissorsOverlay.ts';

const NS = 'http://www.w3.org/2000/svg';

export interface StampDrawing {
  /** The stamp's outline, in paper units. */
  outline: readonly Vec2[];
  /** The part of it on the paper: the hole it would make. */
  hole: Region;
  /** Dashed guide lines (paper coordinates) that show a soft snap. */
  guides?: readonly (readonly [Vec2, Vec2])[];
}

const num = (v: number): string => (Math.round(v * 100) / 100).toString();

export class StampOverlay {
  private readonly root: SVGGElement;
  private readonly hole: SVGPathElement;
  private readonly outline: SVGPathElement;
  private readonly guides: SVGPathElement;
  private drawing: StampDrawing | null = null;
  private shaking: Animation | null = null;

  private readonly port: OverlayPort;

  constructor(svg: SVGSVGElement, port: OverlayPort) {
    this.port = port;
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('class', 'stamp');
    this.root.setAttribute('pointer-events', 'none');
    this.hole = document.createElementNS(NS, 'path');
    this.hole.setAttribute('fill', colors.night);
    this.hole.setAttribute('fill-opacity', String(STAMPS.hole.opacity));
    this.hole.setAttribute('fill-rule', 'evenodd');
    this.outline = document.createElementNS(NS, 'path');
    this.outline.setAttribute('fill', 'none');
    this.outline.setAttribute('stroke', colors.amber);
    this.outline.setAttribute('stroke-width', String(STAMPS.outline.width));
    this.outline.setAttribute('stroke-linejoin', 'round');
    this.guides = document.createElementNS(NS, 'path');
    this.guides.setAttribute('fill', 'none');
    this.guides.setAttribute('stroke', colors.amber);
    this.guides.setAttribute('stroke-width', String(STAMPS.guide.width));
    this.guides.setAttribute('stroke-dasharray', STAMPS.guide.dash);
    this.guides.setAttribute('stroke-opacity', String(STAMPS.guide.opacity));
    this.guides.setAttribute('class', 'stamp-guides');
    this.root.append(this.hole, this.outline, this.guides);
    svg.append(this.root);
  }

  /** Shows a stamp (paper coordinates); null clears. */
  set(drawing: StampDrawing | null): void {
    this.drawing = drawing;
    this.redraw();
  }

  redraw(): void {
    const frame = this.port.getFrame();
    const view = this.port.getView();
    const d = this.drawing;
    if (!d || !frame || !view) {
      this.hole.removeAttribute('d');
      this.outline.removeAttribute('d');
      this.guides.removeAttribute('d');
      return;
    }
    const line = (pts: readonly Vec2[]): string => {
      const s = pts.map((p) => paperToScreen(frame, view, p));
      return `M${s.map(([x, y]) => `${num(x)} ${num(y)}`).join('L')}Z`;
    };
    this.hole.setAttribute('d', toRings(d.hole).map(line).join(''));
    this.outline.setAttribute('d', line(d.outline));
    const open = (pts: readonly Vec2[]): string =>
      pts
        .map((p) => paperToScreen(frame, view, p))
        .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${num(x)} ${num(y)}`)
        .join('');
    const guides = (d.guides ?? []).map(open).join('');
    if (guides) this.guides.setAttribute('d', guides);
    else this.guides.removeAttribute('d');
  }

  /** The stamp shakes sideways and stays where it is. */
  shake(reducedMotion: boolean): void {
    const { distance, times, ms } = STAMPS.shake;
    this.shaking?.cancel();
    if (reducedMotion) return;
    const steps = times * 2;
    const frames: Keyframe[] = [{ transform: 'translateX(0)', offset: 0 }];
    for (let i = 1; i <= steps; i++) {
      frames.push({
        transform: `translateX(${(i % 2 === 1 ? 1 : -1) * distance}px)`,
        offset: i / (steps + 1),
      });
    }
    frames.push({ transform: 'translateX(0)', offset: 1 });
    this.shaking = this.root.animate(frames, { duration: ms, easing: 'linear' });
  }

  /** Takes the layer out of the SVG again. */
  destroy(): void {
    this.shaking?.cancel();
    this.root.remove();
  }
}
