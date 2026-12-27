// The cutting view: where the folded wedge sits on screen, and the exact map
// between screen pixels and paper coordinates that the overlay and every tool use.
//
// The paper group is turned by `90° − ω/2` about z so the wedge's bisector
// points up the screen and its point (O) is at the bottom. A view
// `{ cx, cy, zoom }` is in those turned coordinates ("world"): the camera sits
// at (cx, cy, d) looking straight down −z, so the paper is parallel to the image
// plane and screen ↔ paper is an exact similarity, `unit` paper units per CSS
// pixel. Screen coordinates are CSS pixels from the canvas's top-left corner,
// y down; paper coordinates are the core's, y up.
//
// Pure arithmetic: no three.js, no DOM, so it is unit-tested.

import type { FoldPlan, Vec2 } from '../core/symmetry.ts';
import {
  BARS,
  CAMERA_FOV_DEG,
  DESKTOP_MIN_WIDTH,
  FIT_MARGIN_SHARE,
  HOME_TOLERANCE,
  LANDSCAPE_PHONE_MAX_HEIGHT,
  MENU_PANEL,
  MENU_ROOM,
  ZOOM,
} from './layout.ts';

export interface View {
  /** Camera center in world (turned paper) coordinates. */
  cx: number;
  cy: number;
  /** 1 shows the whole wedge fitted; larger is closer. */
  zoom: number;
}

/** Space taken from each side of the screen, in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Axis-aligned bounds in world coordinates. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Everything about the screen and the wedge that the view needs, fixed until a resize or a new sheet. */
export interface ViewFrame {
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  /** World units the canvas height shows at zoom 1. */
  baseHeight: number;
  /** The group's turn about z, in radians: world = rotate(paper, angle). */
  angle: number;
  /** The wedge's bounds in world coordinates. */
  bounds: Bounds;
  /** The view that fits the wedge (zoom 1): where "fit" returns to. */
  home: View;
  /** The space the bars and the device's safe areas take, which the fit leaves free. */
  insets: Insets;
  /**
   * Convex polygon (world coordinates) the focus point may not leave: the hull of
   * the wedge outline and its bounding box's center, which the home view looks at.
   */
  hull: Vec2[];
}

/** What fitting the folded paper on a screen needs of a fold plan. */
export type WedgePlan = Pick<FoldPlan, 'omega' | 'wedge'>;

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The group's turn about z for a fold plan: the wedge points down the screen. */
export function wedgeAngle(plan: WedgePlan): number {
  return Math.PI / 2 - plan.omega / 2;
}

/** Space the control bars take for a screen size, plus the device's safe areas. */
export function barInsets(width: number, height: number, safe: Insets = NO_INSETS): Insets {
  if (height < LANDSCAPE_PHONE_MAX_HEIGHT) {
    // Landscape phone: tools in a left rail, options across the top.
    return {
      top: safe.top + BARS.options,
      right: safe.right,
      bottom: safe.bottom,
      left: safe.left + BARS.leftRail,
    };
  }
  if (width >= DESKTOP_MIN_WIDTH) {
    // Desktop: tools in a left rail, menu, undo and options along the top.
    return {
      top: safe.top + BARS.top,
      right: safe.right,
      bottom: safe.bottom,
      left: safe.left + BARS.leftRail,
    };
  }
  // Phone portrait: menu and Unfold on top, options strip and tool bar below.
  return {
    top: safe.top + BARS.top,
    right: safe.right,
    bottom: safe.bottom + BARS.bottom + BARS.options,
    left: safe.left,
  };
}

/**
 * What the drifting thumbnails keep clear of while cutting: the bars and, where Unfold sits in the
 * lower right corner instead of the top row, the strip it stands in.
 */
export function snowfallInsets(width: number, height: number, safe: Insets = NO_INSETS): Insets {
  const bars = barInsets(width, height, safe);
  const unfoldBelow = width >= DESKTOP_MIN_WIDTH && height >= LANDSCAPE_PHONE_MAX_HEIGHT;
  return unfoldBelow ? { ...bars, bottom: bars.bottom + BARS.unfoldBelow } : bars;
}

/** Where the fitted wedge is centered on screen: the middle of the area the bars leave free. */
export function freeCentre(
  width: number,
  height: number,
  insets: Insets = barInsets(width, height),
): { x: number; y: number } {
  return {
    x: (insets.left + width - insets.right) / 2,
    y: (insets.top + height - insets.bottom) / 2,
  };
}

function turn(p: Vec2, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1]];
}

/** The wedge outline's bounds after the group's turn. */
export function wedgeBounds(plan: WedgePlan): Bounds {
  const angle = wedgeAngle(plan);
  const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of plan.wedge) {
    const [x, y] = turn(p, angle);
    b.minX = Math.min(b.minX, x);
    b.minY = Math.min(b.minY, y);
    b.maxX = Math.max(b.maxX, x);
    b.maxY = Math.max(b.maxY, y);
  }
  return b;
}

/**
 * Fits the wedge into the screen area the bars leave free, with a margin of
 * FIT_MARGIN_SHARE of the shorter screen side on every side. Returns the frame
 * and the home view (zoom 1, the wedge centered in the free area).
 */
export function fitView(
  plan: WedgePlan,
  width: number,
  height: number,
  insets: Insets = barInsets(width, height),
): { frame: ViewFrame; view: View } {
  const bounds = wedgeBounds(plan);
  const margin = FIT_MARGIN_SHARE * Math.min(width, height);
  // Never let the free area collapse: on a tiny screen fit into what is left of the canvas.
  const freeW = Math.max(1, width - insets.left - insets.right - 2 * margin);
  const freeH = Math.max(1, height - insets.top - insets.bottom - 2 * margin);
  const unit = Math.max((bounds.maxX - bounds.minX) / freeW, (bounds.maxY - bounds.minY) / freeH);
  const angle = wedgeAngle(plan);
  const centre: Vec2 = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
  const frame: ViewFrame = {
    width,
    height,
    baseHeight: unit * height,
    angle,
    bounds,
    home: { cx: 0, cy: 0, zoom: 1 },
    insets: { ...insets },
    hull: convexHull([...plan.wedge.map((p) => turn(p, angle)), centre]),
  };
  // The free area's center in pixels, and how far it is from the canvas center.
  const freeCx = insets.left + (width - insets.left - insets.right) / 2;
  const freeCy = insets.top + (height - insets.top - insets.bottom) / 2;
  const view: View = {
    cx: (bounds.minX + bounds.maxX) / 2 - (freeCx - width / 2) * unit,
    cy: (bounds.minY + bounds.maxY) / 2 + (freeCy - height / 2) * unit,
    zoom: 1,
  };
  frame.home = view;
  return { frame, view: { ...view } };
}

/** True when a view is the home view, to within half a pixel and a millionth of zoom. */
export function isHome(frame: ViewFrame, view: View): boolean {
  const unit = unitPerPixel(frame, frame.home);
  return (
    Math.abs(view.zoom - frame.home.zoom) < HOME_TOLERANCE.zoom &&
    Math.hypot(view.cx - frame.home.cx, view.cy - frame.home.cy) / unit < HOME_TOLERANCE.px
  );
}

/** A screen rectangle in CSS pixels. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The fitted wedge's box on the screen at the home view. */
function homeBox(frame: ViewFrame): Area {
  const { bounds, home } = frame;
  const unit = unitPerPixel(frame, home);
  const width = (bounds.maxX - bounds.minX) / unit;
  const height = (bounds.maxY - bounds.minY) / unit;
  return {
    x: frame.width / 2 + (bounds.minX - home.cx) / unit,
    y: frame.height / 2 - (bounds.maxY - home.cy) / unit,
    width,
    height,
  };
}

/**
 * The view that stands the fitted wedge aside for a panel laid over the screen's top left (the
 * open menu): in the room beside the panel or the room under it, whichever shows the wedge larger,
 * and at equal size whichever moves it less. The wedge moves no further than it must to be clear
 * by `MENU_ROOM.gap`, so one already clear stays at home, and it shrinks only where the room is
 * smaller than it is, and never under `MENU_ROOM.least` of its size. On a window as narrow as a phone, where the panel is a sheet across the
 * screen, and on a phone on its side the wedge stays where it is; between a phone's width and
 * `MENU_PANEL.raisedAt` the move comes in by degrees, so no width changes it at a stroke.
 */
export function viewAside(frame: ViewFrame, panel: Area): View {
  const { width, height, insets, bounds, home } = frame;
  const { sheetTo, raisedAt } = MENU_PANEL;
  const share = Math.max(0, Math.min(1, (width - sheetTo) / (raisedAt - sheetTo)));
  if (height < LANDSCAPE_PHONE_MAX_HEIGHT || share === 0) return { ...home };
  const box = homeBox(frame);
  const left = insets.left + MENU_ROOM.edge;
  const top = insets.top + MENU_ROOM.edge;
  const right = width - insets.right - MENU_ROOM.edge;
  const bottom = height - insets.bottom - MENU_ROOM.edge;
  const rooms: Area[] = [
    { x: Math.max(left, panel.x + panel.width + MENU_ROOM.gap), y: top, width: 0, height: 0 },
    { x: left, y: Math.max(top, panel.y + panel.height + MENU_ROOM.gap), width: 0, height: 0 },
  ];
  let best = { fit: -Infinity, scale: 1, travel: Infinity, x: 0, y: 0 };
  for (const room of rooms) {
    room.width = right - room.x;
    room.height = bottom - room.y;
    // How much of its size the wedge keeps in this room; never under the least, where it then
    // reaches back under the panel rather than off the screen.
    const fit = Math.min(1, room.width / box.width, room.height / box.height);
    const scale = Math.max(MENU_ROOM.least, fit);
    const halfW = (box.width * scale) / 2;
    const halfH = (box.height * scale) / 2;
    // The box's middle, as near home as the room lets it be.
    const x = Math.min(right - halfW, Math.max(room.x + halfW, box.x + box.width / 2));
    const y = Math.min(bottom - halfH, Math.max(room.y + halfH, box.y + box.height / 2));
    const travel = Math.hypot(x - box.x - box.width / 2, y - box.y - box.height / 2);
    const larger = fit > best.fit + HOME_TOLERANCE.zoom;
    const same = Math.abs(fit - best.fit) <= HOME_TOLERANCE.zoom;
    if (larger || (same && travel < best.travel)) best = { fit, scale, travel, x, y };
  }
  const zoom = home.zoom * (1 + (best.scale - 1) * share);
  const x = box.x + box.width / 2 + (best.x - box.x - box.width / 2) * share;
  const y = box.y + box.height / 2 + (best.y - box.y - box.height / 2) * share;
  const unit = unitPerPixel(frame, { ...home, zoom });
  return {
    cx: (bounds.minX + bounds.maxX) / 2 - (x - width / 2) * unit,
    cy: (bounds.minY + bounds.maxY) / 2 + (y - height / 2) * unit,
    zoom,
  };
}

/**
 * Where the open flake is framed: the larger (by its shorter side) of the area above the card
 * and the area to its left, inside the safe areas. Without a card, the whole safe area.
 */
export function openArea(width: number, height: number, safe: Insets, card: Area | null): Area {
  const left = safe.left;
  const top = safe.top;
  const right = width - safe.right;
  const bottom = height - safe.bottom;
  const whole: Area = { x: left, y: top, width: right - left, height: bottom - top };
  if (!card || card.width <= 0 || card.height <= 0) return whole;
  const above: Area = { ...whole, height: Math.max(1, Math.min(bottom, card.y) - top) };
  const beside: Area = { ...whole, width: Math.max(1, Math.min(right, card.x) - left) };
  const side = (a: Area): number => Math.min(a.width, a.height);
  return side(above) >= side(beside) ? above : beside;
}

/**
 * The 2D move that takes the reveal's framing (planned for the whole canvas) into an area:
 * a scale about the canvas center, never above 1, by the ratio of the area's shorter side
 * to the canvas's, and the canvas center moved onto the area's center.
 */
export function openShift(
  width: number,
  height: number,
  area: Area,
): { scale: number; x: number; y: number } {
  return {
    scale: Math.min(1, Math.min(area.width, area.height) / Math.min(width, height)),
    x: area.x + area.width / 2,
    y: area.y + area.height / 2,
  };
}

/** Paper units per CSS pixel at a view. */
export function unitPerPixel(frame: ViewFrame, view: View): number {
  return frame.baseHeight / view.zoom / frame.height;
}

/** The camera's height above the paper for a view (fov from layout). */
export function cameraDistance(frame: ViewFrame, view: View): number {
  const viewHeight = frame.baseHeight / view.zoom;
  return viewHeight / (2 * Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180));
}

/** A screen point (CSS px, y down) to paper coordinates. */
export function screenToPaper(frame: ViewFrame, view: View, sx: number, sy: number): Vec2 {
  const unit = unitPerPixel(frame, view);
  const wx = view.cx + (sx - frame.width / 2) * unit;
  const wy = view.cy - (sy - frame.height / 2) * unit;
  return turn([wx, wy], -frame.angle);
}

/** A paper point to screen coordinates (CSS px, y down). */
export function paperToScreen(frame: ViewFrame, view: View, p: Vec2): Vec2 {
  const unit = unitPerPixel(frame, view);
  const [wx, wy] = turn(p, frame.angle);
  return [frame.width / 2 + (wx - view.cx) / unit, frame.height / 2 - (wy - view.cy) / unit];
}

const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

const halfHull = (list: Vec2[]): Vec2[] => {
  const out: Vec2[] = [];
  for (const p of list) {
    while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) {
      out.pop();
    }
    out.push(p);
  }
  out.pop();
  return out;
};

/** Convex hull of points, counter-clockwise (monotone chain). */
export function convexHull(points: readonly Vec2[]): Vec2[] {
  const pts = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  return [...halfHull(pts), ...halfHull(pts.toReversed())];
}

/** The point of a convex counter-clockwise polygon nearest to p (p itself when inside). */
export function nearestInHull(hull: readonly Vec2[], p: Vec2): Vec2 {
  if (hull.length === 0) return p;
  if (hull.length === 1) return hull[0]!;
  let inside = hull.length > 2;
  let best: Vec2 = hull[0]!;
  let bestD = Infinity;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    if (ex * (p[1] - a[1]) - ey * (p[0] - a[0]) < 0) inside = false;
    const len2 = ex * ex + ey * ey;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / len2));
    const q: Vec2 = [a[0] + t * ex, a[1] + t * ey];
    const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return inside ? p : best;
}

/**
 * The world point under the middle of the screen area the bars leave free: the
 * point the clamp keeps on the paper. At the home view it is the wedge's center.
 */
function focusOf(frame: ViewFrame, view: View): Vec2 {
  const unitHome = unitPerPixel(frame, frame.home);
  const unit = unitPerPixel(frame, view);
  const centre: Vec2 = [
    (frame.bounds.minX + frame.bounds.maxX) / 2,
    (frame.bounds.minY + frame.bounds.maxY) / 2,
  ];
  // The free area's center sits at a fixed pixel offset from the canvas center.
  const offX = (centre[0] - frame.home.cx) / unitHome;
  const offY = (centre[1] - frame.home.cy) / unitHome;
  return [view.cx + offX * unit, view.cy + offY * unit];
}

/**
 * Keeps a view usable: zoom within ZOOM.min..max, and the focus point (the middle of
 * the free screen area) inside the wedge's hull, so the paper cannot be lost off screen.
 */
export function clampView(frame: ViewFrame, view: View): View {
  const zoom = Math.max(ZOOM.min, Math.min(ZOOM.max, view.zoom));
  const zoomed: View = { cx: view.cx, cy: view.cy, zoom };
  const focus = focusOf(frame, zoomed);
  const target = nearestInHull(frame.hull, focus);
  return { cx: view.cx + target[0] - focus[0], cy: view.cy + target[1] - focus[1], zoom };
}

/** Scales the zoom by `factor` keeping the paper under screen point (sx, sy) where it is. */
export function zoomAt(frame: ViewFrame, view: View, factor: number, sx: number, sy: number): View {
  const zoom = Math.max(ZOOM.min, Math.min(ZOOM.max, view.zoom * factor));
  const before = unitPerPixel(frame, view);
  const after = unitPerPixel(frame, { ...view, zoom });
  const wx = view.cx + (sx - frame.width / 2) * before;
  const wy = view.cy - (sy - frame.height / 2) * before;
  return clampView(frame, {
    cx: wx - (sx - frame.width / 2) * after,
    cy: wy + (sy - frame.height / 2) * after,
    zoom,
  });
}

/** Moves the paper with the finger: a drag of (dx, dy) CSS pixels. */
export function panBy(frame: ViewFrame, view: View, dx: number, dy: number): View {
  const unit = unitPerPixel(frame, view);
  return clampView(frame, { cx: view.cx - dx * unit, cy: view.cy + dy * unit, zoom: view.zoom });
}
