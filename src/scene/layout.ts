// Scene and screen-layout numbers: sizes in pixels or paper units, as each comment says.

/** Paper thickness in paper units: the height of one layer in the folded stack. */
export const THICKNESS = 0.0015;

/** Largest device pixel ratio the canvases use. */
export const MAX_PIXEL_RATIO = 2;

/**
 * When the stage says it cannot draw: after `tries` frames in a row that threw, or once a lost
 * WebGL context has stayed away for `lostMs` with the page in view (most are back at once).
 */
export const TROUBLE = { tries: 3, lostMs: 3000 } as const;

/** Control bar sizes in CSS pixels. */
export const BARS = {
  bottom: 64,
  options: 44,
  /** What Decorate's options take more than that on an upright phone, for the row of named tiles. */
  tiles: 82,
  leftRail: 72,
  top: 56,
  /** The strip along the bottom that Unfold stands in on wide screens. */
  unfoldBelow: 60,
} as const;

/**
 * Where the sound switch sits, in CSS pixels: beside the menu on a phone held upright, from the
 * right edge in the left-rail layouts, and clear of Unfold on a phone on its side.
 */
export const MUTE_PLACE = { left: 60, right: 16, rightBesideUnfold: 124 } as const;

/**
 * Undo and Redo, in CSS pixels: each half is `width` × `height`. On a wide screen and on a phone on
 * its side they are a joined pair at the top, `left` from the screen's edge (on its side that is
 * clear of the rail, which starts higher there); on an upright phone they stand in the bottom bar.
 */
export const HISTORY_PAIR = {
  wide: { width: 72, height: 52, left: 60 },
  onSide: { width: 52, height: 48, left: 80 },
  inBar: { width: 56, height: 48 },
} as const;

/**
 * The messages at the foot of the free area, in CSS pixels: `gap` above the bars and `gap` between
 * them. A line that is only read is `line` high: on an upright phone 390 wide that leaves at least
 * 8 px between it and the wedge's tip, which FIT_MARGIN_SHARE holds 47 px above the bars.
 */
export const DOCK = { gap: 8, line: 30 } as const;

/**
 * The menu's panel, in CSS pixels. Up to a window `sheetTo` wide it is a sheet across the screen,
 * `margin` from each edge and under the top bar. From there it stands in the top left corner and
 * grows with the window, from `narrow` to `wide` at a window `wideAt` wide, and rises from under
 * the top bar to `margin` from the top by a window `raisedAt` wide. A points tile's picture grows
 * with the panel, from its small size in a panel `pictureFrom` wide to its large one at `wide`.
 */
export const MENU_PANEL = {
  margin: 8,
  sheetTo: 440,
  narrow: 424,
  wide: 480,
  wideAt: 1280,
  raisedAt: 600,
  pictureFrom: 374,
} as const;

/**
 * Room for the open menu: the wedge on the table keeps `gap` CSS pixels from the panel and `edge`
 * from the bars and the screen's sides while it stands aside, and at least `least` of its size.
 */
export const MENU_ROOM = { gap: 8, edge: 12, least: 0.3 } as const;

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

/** A view this close to home (zoom, and CSS pixels of pan) counts as the home view. */
export const HOME_TOLERANCE = { zoom: 1e-6, px: 0.5 } as const;

/** Zoom limits of the cutting view, the wheel's exponent per pixel and the zoom keys' step. */
export const ZOOM = { min: 1, max: 8, wheelExponent: 0.0015, keyStep: 1.25 } as const;

/** Camera vertical field of view, in degrees. */
export const CAMERA_FOV_DEG = 30;

/** Viewport width from which the tools sit in a left rail instead of a bottom bar. */
export const DESKTOP_MIN_WIDTH = 900;

/** Camera clip planes, as shares of the camera's height above the paper: tight, for depth precision. */
export const CAMERA_CLIP = { near: 0.25, far: 4 } as const;

/**
 * Lights: colors as hex, directions as positions aimed at the origin, intensities.
 * Tuned so flat paper facing the camera reads between #ECEAE4 and #F8F6F1 on screen
 * (it measures #F4F1EB): the light is all but white, as the paper color already is the target.
 * The hemisphere carries most of it, so a flake turned 40° away from the key still reads light
 * (#D3D1CC) rather than gray; the key gives the fiber and the edges their modeling.
 */
export const LIGHTS = {
  /** Sky toward the viewer (+z), ground toward the table under the paper (−z). */
  hemisphere: { sky: '#FFFFFF', ground: '#2A1D1A', intensity: 2.0, position: [0, 0, 1] },
  key: { color: '#FFFDF9', position: [-0.6, 0.8, 1.6], intensity: 1.35 },
  /** Cool rim light from behind; dark while cutting, raised during the reveal. */
  rim: { position: [0.5, 0.4, -1.2], intensity: 0 },
} as const;

/** The paper's material. */
export const PAPER_MATERIAL = {
  roughness: 0.92,
  metalness: 0,
  /**
   * Strength of the fiber bump (`FIBRE`). three.js measures the height's change per screen
   * pixel, so the fiber is clearest at the size the open flake is seen and fades as the
   * cutting view zooms in.
   */
  bumpScale: 1.3,
  /** Walls (cut edges) glow this much of `paperEdge` so they read a touch brighter. */
  edgeEmissive: 0.7,
  /** Walls reach this share of THICKNESS above and below each layer's plane. */
  wallHalfHeight: 0.4,
} as const;

/**
 * The fiber height map: `size`² texels with a fixed `seed`, laid `repeat` times per paper unit
 * (the sheet's radius). Smooth noise octaves as [lattice period in texels, weight] give the
 * cloudy formation; `fibres` short fibers of `fibreLength` texels add `fibreWeight` at their
 * middle. Sampled with mipmaps and `anisotropy` so it holds still while the flake turns.
 */
export const FIBRE = {
  size: 256,
  seed: 0x5eed,
  repeat: 1.5,
  octaves: [
    [64, 0.15],
    [32, 0.2],
    [16, 0.3],
    [8, 0.35],
    [4, 0.25],
  ],
  fibres: 1500,
  fibreLength: [3, 10],
  fibreWeight: 0.25,
  anisotropy: 4,
} as const;

/**
 * The cut edges: each wall's far edge is pushed out across the screen by `widthPx` CSS pixels
 * and its near edge back over the face by `overlapPx`; the walls draw over the faces with this
 * polygon offset (negative: toward the camera).
 */
export const EDGE = { widthPx: 1, overlapPx: 0.5, polygonOffset: -2 } as const;

/** The soft shadow under the folded stack. */
export const SHADOW = {
  alpha: 0.38,
  /** Offset on screen, in paper units: down and to the right of the paper. */
  offset: [0.012, -0.018],
  /** Grown beyond the wedge's bounds by this share. */
  margin: 0.08,
  /** The gradient is solid out to this share of its radius, then fades to clear at the edge. */
  core: 0.45,
  /** Size of the generated radial-gradient texture, in texels. */
  textureSize: 128,
  /** Below the bottom layer, in THICKNESS. */
  depth: 1,
} as const;

/**
 * The unfold: each fold's share of the unfold's time, in opening order (the last fold made
 * opens first and slowest, each later one quicker), keyed by the plan's number of folds.
 * Shares do not overlap: one fold finishes opening before the next begins.
 */
export const UNFOLD_SHARES: Readonly<Record<number, readonly number[]>> = {
  2: [1.3, 1.0],
  3: [1.25, 1.0, 0.8],
  4: [1.2, 1.0, 0.85, 0.7],
};

/**
 * A ring edge within this distance of fold edge A or B at both ends is a hinge, not a cut,
 * and gets no wall: four steps of the core's integer grid (10⁶ per unit), in paper units.
 */
export const HINGE_TOLERANCE = 4e-6;

/** Layers in the deepest stack the core can fold (order 12): the paper meshes' instance room. */
export const MAX_LAYERS = 24;

/**
 * The reveal's camera: while the stack opens, the camera keeps the bounding circle of
 * everything unfolded so far in frame, grown by this share of its radius, on the shorter
 * screen side (the controls are away during the reveal, so the whole canvas is free).
 */
export const REVEAL_FIT_MARGIN = 0.14;

/**
 * While the reveal plays, every corner of the paper stays inside the screen narrowed by this
 * share on both axes: the hard limit under the planned camera. The unfold starts from the
 * cutting view's own framing and eases out to REVEAL_FIT_MARGIN's comfortable fit over the
 * first fold; this keeps the paper on screen until then.
 */
export const REVEAL_SCREEN_MARGIN = 0.04;

/**
 * The hush: the backdrop's lamp pool narrows to `lampRadius` of its resting radius (and returns
 * over the fold-back's camera glide).
 */
export const REVEAL_HUSH = { lampRadius: 0.7 } as const;

/**
 * The settle at the end of each fold: the whole flake grows by `overshoot` of its size and back
 * over `seconds` (a smooth pulse, sin²), about the middle of the screen.
 */
export const REVEAL_SETTLE = { overshoot: 0.02, seconds: 0.12 } as const;

/** After the unfold the flake rises this far toward the camera, in paper units (radius 1). */
export const REVEAL_LIFT = 0.25;

/**
 * The paper group's turn about z once open, in radians: edge A, a mirror line of the flake,
 * points straight up the screen, so an arm stands upright and the back view is the same
 * picture as the front. The unfold eases the group to it from the cutting view's `90° − ω/2`;
 * folding back eases it home.
 */
export const OPEN_SPIN = Math.PI / 2;

/**
 * The reveal's segments in seconds, the turn the lift makes about the screen's vertical
 * axis, in radians (it ends at yaw 0, face-on, so it starts at −turn), and when the snow burst leaves, in seconds into the lift. The first reveal
 * of a session runs 7.0 s with a whole turn and the burst at 4.6 s; later ones run 2.6 s with
 * a half turn and the burst at the same share of their shorter lift.
 */
export const REVEAL_TIMING = {
  first: { hush: 0.4, unfold: 3.5, lift: 1.5, present: 1.6, turn: 2 * Math.PI, burst: 0.7 },
  later: { hush: 0.2, unfold: 1.4, lift: 0.6, present: 0.4, turn: Math.PI, burst: 0.28 },
} as const;

/**
 * A reveal skipped by a tap, click or key jumps to its end under a cross-fade of `skipSeconds`.
 * With reduced motion the reveal is only a cross-fade of `reducedSeconds` from the wedge to the
 * flat, face-on flake: no camera travel, no turn, no burst; and folding back is only a cross-fade
 * of `foldBackSeconds` from the flake to the wedge.
 */
export const REVEAL_FADE = { skipSeconds: 0.3, reducedSeconds: 0.6, foldBackSeconds: 0.3 } as const;

/**
 * The snow burst at the reveal's `burst` cue: `count` small sprites (one draw call), each a
 * picture of the flake `pixels` wide and turned its own way, leave from behind the flake, each from
 * a point `startRadius` of the way out from the sheet's center to the paper's farthest point,
 * `behind` paper units behind the flake's plane, so the paper hides them until they pass its edge
 * or a hole. Each moves straight out at a speed in `speed` (units per second),
 * is `size` units across and as opaque as `alpha`, which it reaches over the first `fadeIn` of
 * its `seconds` and loses, easing, over the rest. Placed by a fixed `seed`.
 */
export const BURST = {
  count: 140,
  speed: [0.3, 0.9],
  seconds: 1.2,
  fadeIn: 0.1,
  startRadius: [0.55, 0.95],
  behind: 0.08,
  size: [0.02, 0.05],
  alpha: [0.5, 0.95],
  pixels: 32,
  seed: 0xb0257,
} as const;

/**
 * The reveal's look channels at rest, where the reveal and the fold-back hold them until they
 * are animated: the flake's scale, the rim and key light intensities (as in LIGHTS), the
 * shadow as a share of SHADOW.alpha, the backdrop's blend (0 "table", 1 "window") and the
 * lamp pool's radius as a multiple of LAMP_RADIUS_SHARE.
 */
export const REVEAL_LOOK = {
  scale: 1,
  rim: LIGHTS.rim.intensity,
  key: LIGHTS.key.intensity,
  shadow: 1,
  backdropBlend: 0,
  lampRadius: 1,
} as const;

/**
 * The look once the flake has lifted, reached over the lift with the backdrop's cross-fade (and
 * left again with it while folding back): the cool rim light from behind rises, the key light
 * drops a little so the lit cut edges stand out, and the shadow on the table is gone.
 */
export const REVEAL_OPEN_LOOK = {
  rim: 1.4,
  key: 1.15,
  shadow: 0,
} as const;

/**
 * Folding back (Keep cutting), 0.9 s in all, each part a window in seconds from the tap:
 * the flake turns face-on and comes down to the table while the layers fold back to π in
 * reverse order and the camera returns to the cutting view. Every window is eased in and out
 * except `fold`, whose progress runs linearly: each fold's own ease (`unfoldThetas`) already
 * starts and ends it at rest, and a second ease would hold the folds still for a quarter of a
 * second and then close each in a few frames. The paper's turn back to the cutting view's angle
 * keeps its ease over the same window. The fold window opens at the tap and runs nearly the
 * whole fold-back, so every fold of a 12-point flake takes at least ten frames at 60 Hz.
 * The camera's height is planned over `samples` steps, widened and averaged over `spread`
 * either side.
 */
export const FOLD_BACK_TIMING = {
  duration: 0.9,
  turn: [0, 0.45],
  lower: [0, 0.3],
  fold: [0, 0.86],
  camera: [0.15, 0.9],
  samples: 90,
  spread: 12,
} as const;

/**
 * While folding back, every corner of the paper stays inside the screen narrowed by this
 * share on both axes (smaller than the cutting view's own margin, so the glide home never
 * has to stop short of it).
 */
export const FOLD_BACK_FIT_MARGIN = 0.04;

/**
 * How the reveal's camera height is planned: sampled this many times over the unfold, then
 * widened and averaged over this many samples either side so it moves without corners
 * (`laterSpread` for a later reveal, whose unfold is quicker, so its breath is spread wider).
 */
export const REVEAL_CAMERA_SMOOTHING = { samples: 256, spread: 4, laterSpread: 24 } as const;

/**
 * The pieces a cut drops. Each fallen piece starts in place on top of the stack and
 * moves for `duration` seconds: away from the wedge's center at a speed in `speed` (paper
 * units per second), down the screen with `gravity` (units per second squared), spinning up
 * to `spin` radians per second about a random in-plane axis, opaque until the last
 * `fadeTail` seconds. At most `max` (the largest) animate; with reduced motion they fade in
 * place over `reducedFade`. Undo fades the pieces back in over `returnFade`.
 */
export const SCRAPS = {
  max: 24,
  duration: 0.9,
  fadeTail: 0.4,
  speed: [0.25, 0.5],
  gravity: 0.6,
  spin: 3,
  reducedFade: 0.2,
  returnFade: 0.25,
  /** Either way while Undo or Redo is held and repeats: each step is over before the next. */
  quick: 0.12,
  /** Start this far above the top layer, in THICKNESS, so the piece never fights its neighbors. */
  lift: 1.5,
  /** The hidden piece that keeps the pieces' shader built: a triangle this long a side. */
  speck: 0.001,
} as const;

/**
 * Turning the open flake (Present): a drag turns it by `degPerPx` per pixel (pitch limited to
 * `pitchMaxDeg`); on release it coasts, its speed halving every `halfLife` seconds, until it is
 * slower than `stopSpeed` radians per second. A release counts as a fling only when the last
 * move was less than `flingWindowMs` before it. Left alone it makes the `idle` turn: yaw swings
 * ±`yawDeg` over `yawSeconds` and pitch ±`pitchDeg` over `pitchSeconds` about face-on, faded in
 * from rest over `fadeInSeconds` (none under reduced motion). After `idleMs` untouched it eases
 * back into the idle turn over `returnSeconds` (so does a double tap, with the zoom). Zoom is a multiple of the fitted distance, between
 * `zoomMin` and `zoomMax`, a wheel notch scaling it by `exp(-deltaY * wheelExponent)`.
 */
export const PRESENT = {
  degPerPx: 0.4,
  pitchMaxDeg: 65,
  halfLife: 0.35,
  stopSpeed: 0.03,
  flingWindowMs: 80,
  idleMs: 4000,
  returnSeconds: 0.9,
  idle: { yawDeg: 14, yawSeconds: 9, pitchDeg: 5, pitchSeconds: 13, fadeInSeconds: 2 },
  zoomMin: 0.6,
  zoomMax: 3,
  wheelExponent: 0.0015,
  /** A frame longer than this many seconds steps as if it were this long. */
  maxStep: 0.05,
  /**
   * While nothing but the idle turn moves, the stage draws at most this many frames a second
   * (a drag, a coast, a return and everything else draw at the display's rate). A display
   * frame that comes up to `idleSlackMs` early still draws, so a 60 Hz screen gets every
   * other frame rather than every third.
   */
  idleFps: 30,
  idleSlackMs: 4,
} as const;

/** The `?perf` readout's record: how many of the last frames drawn it keeps. */
export const FRAME_STATS = { frames: 240 } as const;

/**
 * Save picture: the open flake drawn face-on into a picture of its own. Its radius (the paper's
 * reach) is `fill` of half the picture's shorter side, so the whole flake shows with room for
 * the name below it. The picture is drawn as if on a screen whose shorter side is `shortCss` CSS
 * pixels: its pixels per CSS pixel are the shorter side over `shortCss`, which scales the cut
 * edges' band and the backdrop's grain and snow as they look on screen.
 * `thumbFill` is the fill of a shelf picture, which has no name to leave room for.
 */
export const SNAPSHOT = { fill: 0.78, thumbFill: 0.94, shortCss: 800 } as const;

/**
 * The twin: a second copy of the open flake `behind` paper units behind the first, turned about
 * the sheet's center by the wedge's angle and `scale` times its size, so the gaps of one show the
 * arms of the other. Its paper is the `iceBlue` token mixed `mix` into `paper`. Turning it on or
 * off is a cross-fade of `fadeMs` milliseconds.
 */
export const TWIN = { behind: 0.04, scale: 1.04, mix: 0.35, fadeMs: 250 } as const;
