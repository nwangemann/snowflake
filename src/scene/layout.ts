// Scene and screen-layout numbers: sizes in pixels or paper units, as each comment says.

/** Paper thickness in paper units: the height of one layer in the folded stack. */
export const THICKNESS = 0.0015;

/** Largest device pixel ratio the canvases use. */
export const MAX_PIXEL_RATIO = 2;

/** Control bar sizes in CSS pixels. */
export const BARS = {
  bottom: 64,
  options: 44,
  leftRail: 72,
  top: 56,
} as const;

/** Smallest supported viewport, in CSS pixels. */
export const MIN_VIEWPORT = { width: 320, height: 480 } as const;

/** Below this viewport height (landscape phones) tools move to the left rail, options to the top. */
export const LANDSCAPE_PHONE_MAX_HEIGHT = 480;

/** The paper zone: the central share of the shorter screen side that backdrops keep dark. */
export const PAPER_ZONE_SHARE = 0.7;

/** The lamp pool's radius, as a share of the shorter side, before `lampRadius` scales it. */
export const LAMP_RADIUS_SHARE = 0.55;

/** Margin around the wedge when it is fitted to the screen, as a share of the shorter side. */
export const FIT_MARGIN_SHARE = 0.12;

/** Camera vertical field of view, in degrees. */
export const CAMERA_FOV_DEG = 30;

/** Viewport width from which the tools sit in a left rail instead of a bottom bar. */
export const DESKTOP_MIN_WIDTH = 900;
