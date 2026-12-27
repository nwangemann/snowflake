---
name: snowflake-dev
description: Run, check and preview the Snowflake paper-cutting app. Use before running any npm or npx command in this repo, before core or scene work, and when the preview misbehaves.
---

# Working on Snowflake

## Shared know-how

Load the `web-stack` skill first (a user-level skill, kept outside this repository). It covers Node on PATH, lint, formatting, commit hooks, Vite, the preview pane and Playwright. For scene work also read its `three.md`; this project drives three.js imperatively (no React Three Fiber), so take the three.js parts. This file holds only what is particular to Snowflake.

## Commands

- `npm run dev`: dev server on port 5185.
- `npm run check`: types, lint, formatting, unit tests and the docs check. Required before every commit (the hook runs it).
- `npm run test:e2e`: builds, serves on port 4200 and runs the Playwright browser tests.
- `npm run preview`: serves the production build on port 4199 (after `npm run build`).
- `npx prettier --write <files>`: fixes formatting failures.

## Preview pane

The repo's `.claude/launch.json` defines `snowflake-web` (dev server, port 5185) and `snowflake-build` (production build, port 4199). Playwright uses 4200.

## Gotchas

- `src/core` is written and tested (fold, cutting, fitting, stamps, patterns). Read a module's header before using it; do not rewrite one to make a step easier.
- `clipper2-ts` works on integers: convert with `toRegion` / `toRings` from `core/paper.ts`, never pass paper-unit floats to it.
- A reflected ring must be reversed before it goes into a union (the fill rule is non-zero), as `mirrorA` does.
- A clipping call's result is not local: what else is in the call can move a point elsewhere by a few grid units or drop a near-collinear one. Leaving far-off outlines out of the neck clean-up's mirror images did that on 3.5% of cuts and failed a golden paper, though no outline within reach was touched. So a geometric argument that a change is safe is not enough: any change to what goes into a clipping call (fewer rings, another order, a clipped input) is a change to the saved format. Compare old and new code side by side over thousands of cuts, with a control setting that must match exactly, before believing it.
- Speed-ups come in two kinds. Those that leave every clipping call's input as it is (keeping a replayed paper, not replaying a document twice, skipping a call whose result is unused) cannot move a paper and are always open. Those that change an input can, and are closed once papers are public. Before either, time the thing a person waits for on the build (opening a saved paper, a view of many saved ones), not `applyCut` alone: the cutting preview already skips the clean-up, and a committed cut costs a few milliseconds.
- Vitest compares `-0` and `0` as different in `toEqual`: add `+ 0` to rounded values.
- To look at core output without the app: build an SVG string in a scratch script, then screenshot it with the installed Playwright (`chromium.launch()`, `page.setContent`, `page.screenshot`), importing `@playwright/test` by its absolute path in `node_modules`.
- To film `playReveal` or `foldBack` frame by frame, replace `window.requestAnimationFrame` in the page with a queue and flush it at 1/60 s steps of a virtual clock, passing the virtual time as the timestamp; set `stage.request = 0` first so the stage queues afresh. Playwright's `page.clock` with `pauseAt` hangs `page.screenshot`, and without pausing the clock runs on in real time between steps.
- When swapping in the faked frame clock after the real one has run (e.g. after the open flake's idle turn), a frame the real clock still owes can fire with a real timestamp and start the reveal's clock on real time, so the reveal ends at once. Wait about 100 ms after replacing `requestAnimationFrame`, then set `stage.request = 0` and start the fake time above `performance.now()`.
- The open flake turns by itself in Present (the idle turn), so the stage draws every frame there; a check for "nothing draws when idle" holds only under reduced motion (`page.emulateMedia({ reducedMotion: 'reduce' })`, read live).
- `page.evaluate('stage.playReveal(...)')` waits for the returned promise; with a faked frame clock it never settles. End the expression with `; 0`.
- The options strip hides itself (`visibility: hidden`, so its buttons vanish from the accessibility tree and Playwright cannot find them) when it holds only an empty hint. A new kind of option content must be named in the `:has(...)` exception in `index.css`.
- Interactive children of the options strip need `pointer-events: auto`; the strip and the controls layer let clicks through to the overlay.
- In a shots script, pick an off-paper point from the wedge (the middle of the rim times 1.12), not a fixed paper point: far points fall off screen on a phone.
- Two clicks at one spot within 300 ms are a double tap (the view refits) unless the view is already home, where the second goes to the tool; a shots script that zooms or pans, then drops, discards and drops again at the same point must wait about 450 ms between them.
- To compare two paints of a 2D canvas (e.g. with and without lights), paint both on the same canvas and read each back: two canvases give a faint all-over difference from the cached grain pattern.
- The cut-edge band is the walls widened in their vertex shader (`widenWalls` in `paperMesh.ts`): it pushes each wall's far edge, not its top edge, because a pushed quad facing away is culled for half the layers (mirrored ones). To judge paper colour, measure the screenshot (median of a patch on a projected paper point), not the WebGL canvas; `dev/scripts/paper-4_2.mjs` does it for every pose.
- An `inert` element (the card when closed or swiped down, the controls in Present) leaves the accessibility tree, so `getByRole` waits on it until it times out. Read its attributes through a CSS locator (`page.locator('.card')`).
- Safe areas can be tried in headless Chromium: CDP `Emulation.setSafeAreaInsetsOverride` with `{ insets: { top, right, bottom, left } }` sets `env(safe-area-inset-*)`; dispatch a `resize` afterwards so the app reads them again.
- The open flake's place on screen includes the camera's view offset (it is framed clear of the card): project through `stage.camera` (as `card-4_6.mjs` does), never assume the canvas centre.
- A tray icon scrolled out of the stamp tray is clipped, not hidden: a tap at its box lands on the paper and places a stamp there. Call `scrollIntoViewIfNeeded()` on it first.
- A `vite preview` left running (for a measurement on the build) makes `npm run test:e2e` fail at once: Vite's command lock refuses a second preview server for the project. Stop it first.
- To measure frame time, drive the production build (`npm run build`, `npx vite preview --port 4199 --host 127.0.0.1`), not the dev server, with CDP `Emulation.setCPUThrottlingRate` and a rAF interval loop plus a `longtask` PerformanceObserver added by `addInitScript`; the dev server's script handle imports (`/src/...`) do not exist there, so compute screen points from `stage.getFrame()`/`getView()` in the page. Headless Chromium's rAF runs at 60 Hz here, its GPU is the Mac's, and `new AudioContext()` takes about 200 ms on the main thread even unthrottled.
- To test an unfolded flake for thin bridges by shrinking it (`inflatePaths` with a negative delta) and counting pieces and holes: first close it by about 5e-4 (grow, then shrink), since `unfold` leaves hairline slivers along its seams that merge holes on some copies only; and shrink with round joins, since a mitred star point reaches several times the delta.
- Vite refuses a second dev server for this project while one runs ("Found another Vite dev process", its command lock), so a script that spawns its own server on another port fails with a refused connection. Stop the other dev server first, or pass `--bypass-lock`.
- A decoration's depth must be a whole grid step inside its style's range (`depthSteps` in `core/document.ts`). The ends of a range are not on the grid: 0.09 rounds to step 1475, one past the last allowed, and `validateDocument` refuses the cut. A tool or a script clamps the depth in steps, then divides by `QUANT.length`.
- `e2e/engines.spec.ts` bundles the probe afresh for each engine but runs the Node side from the modules loaded when the run started. Editing `e2e/engines/probe.ts` or `src/core` while it runs makes a later engine fail on values the Node side does not have. Leave both alone until the run ends.
- A limit in `SHARE_LIMITS` and a weight in `WORK` can be eased but never tightened once links are out; `codec.test.ts` pins the weights of the usual taps, so a change to a pattern's spacing or to `WORK` fails there on purpose.
- Judge a finger's drag on an iPhone in the iOS Simulator's Safari, not in Playwright's WebKit: Safari turned every drag with some height in it into a scroll of the page and canceled the cut (it reads `touch-action` from the canvas under the overlay), and the WebKit tests passed all the same.
- Each browser test file sets its own window size, and `decorate`, `newSheet` and `loop` run at an upright phone's. There Decorate keeps its sets and the picks for the sheet under the Ideas tab: press it first (`ideas(page)` in `e2e/decorate.spec.ts`), or their tiles are not found. On a wide screen there is no such tab.
- To seed Surprise in the page, replace `Math.random` in an init script (`addInitScript`), not after the load: the app takes its reference when it loads, so a later replacement is never called. Other code draws from it too, so for one known cut seed only the calls whose stack names `core/surprise` (dev server).
