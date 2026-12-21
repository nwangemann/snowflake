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
  LANDSCAPE_PHONE_MAX_HEIGHT,
} from './layout.ts';

export interface View {
  /** Camera centre in world (turned paper) coordinates. */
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
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The group's turn about z for a fold plan: the wedge points down the screen. */
export function wedgeAngle(plan: FoldPlan): number {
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

function turn(p: Vec2, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1]];
}

/** The wedge outline's bounds after the group's turn. */
export function wedgeBounds(plan: FoldPlan): Bounds {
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
 * and the home view (zoom 1, the wedge centred in the free area).
 */
export function fitView(
  plan: FoldPlan,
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
  const frame: ViewFrame = {
    width,
    height,
    baseHeight: unit * height,
    angle: wedgeAngle(plan),
    bounds,
  };
  // The free area's centre in pixels, and how far it is from the canvas centre.
  const freeCx = insets.left + (width - insets.left - insets.right) / 2;
  const freeCy = insets.top + (height - insets.top - insets.bottom) / 2;
  const view: View = {
    cx: (bounds.minX + bounds.maxX) / 2 - (freeCx - width / 2) * unit,
    cy: (bounds.minY + bounds.maxY) / 2 + (freeCy - height / 2) * unit,
    zoom: 1,
  };
  return { frame, view };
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
