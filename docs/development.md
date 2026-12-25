# Development

Requires Node 24 or newer and npm.

- `npm run dev`: dev server on port 5185.
- `npm run build`, then `npm run preview`: production build served on port 4199.
- `npm run check`: type check, lint (oxlint, warnings fail), format check (Prettier), unit tests (Vitest) and the docs check. Required before every commit.
- `npm test`: unit tests only. `npm run test:watch` runs them on every change.
- `npm run test:e2e`: builds the app, serves it on port 4200 and runs the Playwright browser tests, including the phone-size core loop (cut, undo, redo, unfold, card), which opens the app with `?debug` to reach the script handle.
  - They run in Chromium. `E2E_ENGINES` adds the other engines Playwright has installed: a comma-separated list of `chromium`, `webkit` and `firefox`, or `all` (`E2E_ENGINES=all npm run test:e2e`; `npx playwright install webkit firefox` fetches them). The core loop is skipped outside Chromium, because its finger is driven through the DevTools protocol.
  - `e2e/menu.spec.ts` checks where the focus goes as the menu opens and closes, and that it wears its ring only after a key. It matters most in WebKit, which does not focus a clicked button.
  - `e2e/engines.spec.ts` checks that a paper is the same in the browser as in Node. It bundles `e2e/engines/probe.ts` with the core, runs it in both, and compares one value for each thing an engine's arithmetic could change: every link fixture's paper, id, name, link text, open snowflake, traits and its paper at each other number of points; each starting shape at each order; every stamp at many turns, sizes and stretches; every pattern at many angles and densities; a fill on every starting shape at every order, on both lattices, at fifteen odd amounts; every other decoration style at every place over its range of amounts and depths; ninety papers of many cuts; the same ninety each wearing four decorations one inside the other, replayed whole; and the ninety again wearing two of the other edge treatments, one cut into the other. A new step on the path from a document to its paper gets a case there.
- `npm run docs:check`: every installed package has a row in `docs/dependencies.md` (and no row lacks a package), and the README holds no development detail.
- `npm run format`: format everything with Prettier.

## Screenshots

`node scripts/shots.mjs --out <dir>` starts the dev server on a free port, opens headless Chromium on the GPU and writes one PNG per size into `<dir>` (`desktop.png`, `phone.png`, `landscape.png` by default).

- `--sizes 1280x800,390x844,844x390`: the sizes, `W×H` in CSS pixels. Sizes under 900 px wide are shot at device pixel ratio 2.
- `--url <query>`: appended to the app's URL, such as `?fixture=6`.
- `--do <module>`: a module whose default export `async (page, size) => {}` drives the page before each shot.

The script waits for the stage on `window.__snow` (the script handle, on in the dev server and with `?debug`) and two frames before it shoots.

## Fixture

In the dev server, `?fixture=<n>` (n one of 4, 5, 6, 8, 12) opens a sheet folded to n arms with six cuts already made through the core (a rim notch, a round notch on a fold edge, a straight scissors line across a corner, two stamps and a patch of dots), for looking at the stage before cutting by hand. `window.__snow.stage` is set once it shows. With the fixture, the `U` key plays the reveal (the first of the session, then the quicker later one) and, pressed again, folds the flake back.

## Performance readout

`?perf` (in the dev server and the built app) shows a few small lines under the top row at the right: frames a second over the last second, the average and worst (after ≤) time between frames, the average and worst work of a frame (stepping the animations and the render call), the last frame's draw calls and triangles, the app's version, and, in Chromium, the main thread's long tasks (over 50 ms) in the last second. It reads the stage's frame record (`Stage.stats`) twice a second and does nothing per frame itself. "still" means the stage drew nothing in the last second, as it should when nothing moves.

The budget (60 frames a second on a mid-range phone while cutting and through the reveal, the first load's JavaScript at most 350 KB gzipped) is measured on the production build at phone size with Chromium's CPU throttled four times: build, serve it with `npx vite preview --port 4199 --host 127.0.0.1`, and drive real touch strokes, a stamp drag, the reveal, Present and the fold-back against it, reading frame intervals from an animation-frame loop and long tasks from a `PerformanceObserver`. `npm run build` prints the bundle's gzipped size.

## Hooks and CI

- Husky runs `npm run check` before each commit, and commitlint checks the message against Conventional Commits.
- `.github/workflows/check.yml` runs the check and the browser tests on pushes and pull requests: the check, every browser test in Chromium, and `e2e/engines.spec.ts` in WebKit and Firefox (`E2E_ENGINES=webkit,firefox npm run test:e2e -- e2e/engines.spec.ts`), each as a job of its own.

## Docs

- The README is the front page, for visitors only; anything about checks, tests, hooks or layout belongs here.
- `docs/adr/`: decision records.
