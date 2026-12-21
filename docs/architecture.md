# Architecture

Snowflake is a single-page browser app with no server. A folded paper wedge is cut in 2D; the snowflake is that wedge repeated by the twelve symmetries of a hexagon and drawn in 3D.

## Layers

| Layer        | What it is                                                                                                                                                                        | May import                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `src/core`   | Pure TypeScript: geometry, symmetry, the paper polygon, fitting, stamps, patterns, history, the share codec and naming. No React, no three, no DOM, so it runs in Node and tests. | nothing outside `core`    |
| `src/scene`  | Imperative three.js: one `Stage` class owns the renderer, camera and meshes and renders on demand. Nothing per frame goes through React.                                          | `core`, `design`          |
| `src/ui`     | React DOM controls and an SVG overlay for cutting.                                                                                                                                | `core`, `state`, `design` |
| `src/state`  | One zustand store, the single source of truth the interface and the stage both read.                                                                                              | `core`                    |
| `src/design` | Design tokens (palette, type, sizes) and colour helpers.                                                                                                                          | nothing                   |

Numbers that size, time, colour or threshold anything live in a named table in `src/core` (beside the algorithm they tune), `src/design/tokens.ts` or `src/scene/layout.ts`, never inline in a component or an algorithm.

## Core modules

- `core/geom`: 2D vectors (`vec.ts`), lines and segments (`line.ts`) and rigid transforms, possibly mirrored (`iso.ts`), over the plain types in `types.ts`.
- `core/constants.ts`: tolerances.

- `core/symmetry.ts`: the fold for a symmetry order n. The cut wedge, the accordion folds that stack the sheet onto it, and `layerMatrix`, the rigid pose of every layer at any moment of unfolding.
- `core/paper.ts`: the paper as a polygon on an integer grid, and `applyCut`: subtract a shape, clean up, keep the piece that is largest once unfolded. Also point queries, `joined` (is the unfolded sheet one piece) and `unfold` for export.
- `core/fit.ts`: Exact and Smooth fitting of a hand-drawn stroke (line, arc, curve, corners, circle, ellipse, polygon, or the hand's own path).
- `core/stroke.ts`: from a pointer path to a cut, carrying ends that stop just short of the paper's edge over it.
- `core/document.ts`: the saved form of a flake: a fold order and a list of cut sources (scissors path, stamp placement or pattern spec). Sources are quantised when made (1/16384 for lengths, 1/4096 of a turn for angles, 1/256 for stretch and density), a removal is always computed from the quantised source, and `replayDocument` rebuilds the paper after every cut, so a document, its saved copy and its share link replay to the same paper.
- `core/stamps.ts`: the stamp outlines and their placement.
- `core/patterns.ts`: lattices of small holes laid through patches, with the rules that keep the sheet in one piece.

Each algorithm's tuning table is exported beside it (`FIT`, `PATTERN`, `STAMP_LIMITS`, and the clean-up widths at the top of `paper.ts`), in paper units or screen pixels as its comment says.

- `core/history.ts`: the cutting history as an immutable value: the document, its plan, the paper after every cut and the undone cuts. `commit`, `undo` and `redo` return new histories (a cut is quantised and applied here); the current paper is `papers[cuts.length]`.

Later modules (`codec`, `naming`) sit beside these in `src/core`.

## Scene

- `scene/layout.ts`: paper thickness, bar sizes, the paper zone and other scene numbers.
- `scene/backdrop.ts`: `paintBackdrop` draws the night ground, the lamp pool, the vignette and a fine grain on a 2D canvas. Every colour inside the paper zone is held to a luminance that keeps paper at 12:1 or more.
- `scene/view.ts`: the cutting view. `fitView` fits the wedge, point down, into the screen area the control bars leave free (`barInsets`); `screenToPaper` and `paperToScreen` are the one exact map between CSS pixels and paper coordinates that the overlay and every tool use. `clampView`, `zoomAt` and `panBy` move the view: zoom stays within 1–8 (`ZOOM` in `layout.ts`), and the point under the middle of the free screen area must stay inside the convex hull of the wedge outline and its bounding box's centre (the frame carries that `hull` and the `home` view), so the paper cannot be lost off screen and the home view is always allowed. Pure arithmetic, unit-tested.
- `scene/paperMesh.ts`: the paper's meshes. The cut wedge becomes a face geometry (outlines grouped with their holes and triangulated with earcut) and a wall geometry (a thin quad on every cut edge, so cut edges have thickness; edges lying on the two fold edges are hinges, where the paper carries on into its mirrored neighbour, and get none, so no wall glows through a crease while the stack opens). Two instanced meshes draw one instance per layer of the folded stack, placed by the core's `layerMatrix`; changing the fold rewrites only the instance matrices. The face material carries a generated fibre bump map; the walls glow slightly so cut edges read brighter.
- `scene/Stage.ts`: the one class that owns three.js. It holds the renderer (a transparent canvas over the backdrop), the camera (placed from the view, with clip planes kept tight around the paper for depth precision), the lights (a near-white key from the upper left and a hemisphere light whose sky faces the viewer and whose ground is the table, set so flat paper shows close to its own colour, with no tone mapping), the paper group turned so the wedge points down, and a soft radial shadow offset under the stack. The paper group sits in a flake group that rises and turns about the sheet's centre. `setPaper` and `setView` change what is shown (the camera follows the cutting view), `setUnfold(p)` opens the stack from folded (0) to flat (1) with the camera on the reveal's path, `setReveal(kind, t)` shows the reveal at a moment (the unfold, then the lift and turn), and `setTurn(yaw, pitch)` turns the flake; `invalidate()` asks for one frame, and nothing is drawn otherwise. `playReveal(kind)` and `foldBack()` play on the same loop: while one runs, each frame steps it by the frame's time and asks for the next, and the loop stops when it ends and its promise resolves. `playReveal` starts from wherever the camera is and eases it onto the reveal's path during the hush, so there is no jump from the cutting view; it resolves when the lift ends, face-on. `foldBack` turns the flake face-on, lowers it and closes the folds in reverse order while the camera glides back to the cutting view; it resolves with the stack folded and the view home. Any other call to the stage stops a running animation where it is.
- `scene/reveal.ts`: the reveal's timeline. `unfoldThetas(plan, p)` turns one progress number into every fold's angle: the folds open one at a time, the last made first, each over its share of the time (`UNFOLD_SHARES` in `layout.ts`) with a cubic ease in and out, so each fold starts and stops at rest. `revealPath` plans the camera for a sheet and a screen: the target moves with each fold from the folded wedge's centre to the sheet's centre, and the height keeps every corner of every layer (raised layers measured in perspective) inside a circle 14% wider than their own on the shorter screen side. Because layers swing up toward the camera mid-fold, the height needed rises and falls; the path keeps it to one smooth breath out and back, and `revealCamera` checks each moment against the exact need, so the paper never leaves the frame. `revealPose(kind, t)` gives the unfold progress, the lift and the turn at a time from the tap (`REVEAL_TIMING`). `foldBackPose` is the fold-back's timeline (`FOLD_BACK_TIMING`), and `foldBackPath` plans its camera: a glide from where the camera is to the cutting view, pulled back only where the closing layers would leave the screen (each corner kept inside the screen narrowed by `FOLD_BACK_FIT_MARGIN`), as one breath with the extra softened; `foldBackCamera` checks each moment against the exact need. Pure arithmetic.
- `scene/fixture.ts`: a sheet with six cuts already made through the core, for each offered order, opened in the dev server with `?fixture=<n>`.
- `scene/scraps.ts`: the pieces a cut drops. `Stage.dropScraps` turns each fallen region (the 24 largest) into a faces-only paper mesh that starts in place on top of the stack and, for 0.9 s, drifts away from the wedge's centre, falls down the screen, spins about a random in-plane axis and fades (reduced motion: fades in place over 0.2 s). `Stage.returnScraps` is the undo's version: the pieces fade in over 0.25 s on the paper as it was, then the caller shows the restored paper. Pieces step on the stage's render loop without allocating; numbers are `SCRAPS` in `layout.ts`.
- `ui/input/historyKeys.ts`: `Cmd/Ctrl+Z`, `Shift+Cmd+Z` and `Ctrl+Y`. `pointerInput.ts` also recognises a two-finger tap (undo) and a three-finger tap (redo): every finger down and up within 250 ms, each moving under 10 px.
- `ui/HistoryButtons.tsx` and `ui/Toast.tsx`: plain Undo, Redo and Start-a-new-one buttons, and the eight-second Undo message after starting a new sheet.
- `ui/input/pointerInput.ts`: the one pointer handler on the SVG overlay (`touch-action: none`, pointer capture, coalesced events). One finger, mouse or pen is a tap or, after 4 px of travel, a stroke, handed to the active tool through optional callbacks. A second finger pinches and pans the view; it cancels a stroke begun within 150 ms or 10 px of travel, and is otherwise ignored. The wheel zooms at the cursor, Space-drag or middle-drag pans, a double tap or double click and `0` return to the home view, `+`/`-` zoom. It reads and writes the view through a small `ViewPort` and does nothing while the flake is open or playing. Numbers are in `ui/input/constants.ts`. A resize sends the view home.
- `ui/tools/scissors.ts`: the scissors tool, handed to the pointer handler while the scissors are armed in the cutting mode. Once per animation frame during a stroke it fits the path (`strokeToCut`) and runs the quick cut; on release it runs the full cut, commits a change to the store, or shakes the line (the first two misses of a session also show a hint). A cut that left a choice offers "Keep the other piece", which replaces the last cut with the same source and `keep: 1` (`keepOther` in the store). `ui/tools/scissorsOverlay.ts` draws the raw line, the fitted amber line and the shaded, hatched falling pieces on the SVG overlay. It keeps them in paper coordinates and redraws when the stage reports a view change (`Stage.onViewChange`), so a pan, zoom or resize leaves them on the paper. `ui/Notices.tsx` shows the hint and the chip. Numbers are in `ui/tools/constants.ts`.
- `App.tsx` stacks four full-screen layers: backdrop canvas, stage canvas, SVG overlay and the controls root. Canvases follow the window size and the device pixel ratio (at most 2). It mounts the stage once and shows the uncut sheet, folded to six arms.

## Script handle

## State

- `state/store.ts`: the zustand store: mode, tool and the cutting history, with actions for committing, undoing, redoing and starting a new sheet. `connectStage` shows the store's current paper on the stage whenever the history changes; when the change is one cut made (`changeBetween` in `core/history.ts`) the cut's fallen pieces drop, and when it is one cut taken back they fade in before the paper is replaced. "Start a new one" keeps the replaced history in the store (`discarded`) so `undoNew` can restore it while the new sheet is untouched.
- `state/db.ts`: IndexedDB database `snowflake` with the stores `work` (the working document under the key `current`, with its undone cuts) and `flakes`. Every call is wrapped: when storage is missing or throws, the app runs without saving and says nothing.
- `connectAutosave` restores the saved work on load and saves 300 ms after each change (at once when the page is hidden).

`debug.ts` sets `window.__snow` in the dev server, or when the URL carries `?debug`, and other modules add the objects scripts need to it (`exposeDebug`). Browser tests and the screenshot script read state and drive the stage through it. In a normal visit nothing is exposed.

## Design

- `design/tokens.ts`: the palette, radii and control motion.
- `design/contrast.ts`: WCAG 2 relative luminance and contrast ratio, used to keep text readable on every surface.

## Testing

- Unit tests (Vitest) sit beside the modules they cover in `src/core` and `src/design` as `*.test.ts`, and `scene/view.test.ts` covers the screen ↔ paper round trip.
- Browser tests (Playwright) in `e2e/` run against the production build.
