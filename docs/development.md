# Development

Requires Node 24 or newer and npm.

- `npm run dev`: dev server on port 5185.
- `npm run build`, then `npm run preview`: production build served on port 4199.
- `npm run check`: type check, lint (oxlint, warnings fail), format check (Prettier), unit tests (Vitest) and the docs check. Required before every commit.
- `npm test`: unit tests only. `npm run test:watch` runs them on every change.
- `npm run test:e2e`: builds the app, serves it on port 4200 and runs the Playwright browser tests, all but the two marked `@papers`, including the phone-size core loop (cut, undo, redo, unfold, card), which opens the app with `?debug` to reach the script handle.
- `npm run test:e2e:papers`: the two browser tests marked `@papers`, which replay every kind of paper there is and so take long: `e2e/engines.spec.ts`, and in `e2e/links.spec.ts` every link sent so far. They guard the file format: a paper, a name or a link that is out must stay what it is.
- `npm run test:e2e:all`: every browser test, as CI runs them, one after the other with one worker: `npm run test:e2e` in Chromium, the tests marked `@every-engine` in WebKit and Firefox, and `npm run test:e2e:papers` in all three engines. **Run it before a release, and after any change to `src/core`, to the code that saves (`src/state`) or to how a link is opened**: `npm run test:e2e` alone leaves the papers out. It stops at the first part that fails, and needs all three browsers (`npx playwright install chromium webkit firefox`). The notes below hold for all three commands.
  - They run in Chromium. `E2E_ENGINES` adds the other engines Playwright has installed: a comma-separated list of `chromium`, `webkit` and `firefox`, or `all` (`E2E_ENGINES=all npm run test:e2e`; `npx playwright install webkit firefox` fetches them).
  - `@every-engine` in a test's title marks the ones that CI runs in WebKit and Firefox too: the core loop, a stroke and its Undo, a sheet started from the menu, the loop by the keys alone, a reload, a link and a saved snowflake opened, two tabs, and all of `menu`, `keys`, `fault` and `stored`. `E2E_ENGINES=webkit,firefox npm run test:e2e -- --grep @every-engine` runs them. The others can be run there as well. A new test gets the mark when what it holds could differ between browsers: focus, storage, input, how a page loads. A stroke is drawn with the mouse, which every engine has; only the core loop, in Chromium, moves a finger, through the DevTools protocol.
  - With one worker, as in CI, on an Apple silicon Mac: `npm run test:e2e` takes 5.4 minutes, the `@every-engine` tests in WebKit and Firefox together 3.6, the `@papers` tests in all three engines 4.2, and `npm run test:e2e:all` 13 in all. Without `--workers=1` Playwright runs several tests at once and is quicker. Each is meant to stay near five minutes, so a slow new test goes to the shorter part or makes room for itself.
  - `E2E_PORT` serves the build on another port than 4200 (`E2E_PORT=4201 npm run test:e2e`), so that two checkouts can be tested at once.
  - `e2e/menu.spec.ts` checks where the focus goes as the menu opens and closes, and that it wears its ring only after a key. It matters most in WebKit, which does not focus a clicked button.
  - `e2e/sizes.spec.ts` checks that every control takes a finger over 44 px at four sizes, that the handles of a small stamp stand apart, that the card can be used on a small phone and with large words, the title of a printed page, and the way back from the saved snowflakes by key.
  - `e2e/keys.spec.ts` checks `Enter`, the focus, the sliders' ring and what a screen reader is told while something waits to be cut.
  - Making a snowflake, on the paths a visitor takes, with the mouse and the keys:
    - `e2e/making.spec.ts`: a scissors stroke that cuts and one that does not, Undo and Redo, a stamp shaped by its handles, painted patches, and a reload that brings back cuts of every tool.
    - `e2e/decorate.spec.ts`: the sets, a border round the rim or round the windows, and Decorate pressed before its chunk has loaded or after it was refused.
    - `e2e/surprise.spec.ts`: Surprise tapped until the sheet is ready at every number of points. The shape limits every cut must keep are written in the test and measured from the paper. `Math.random` is seeded in the page, so each run makes the same choices.
    - `e2e/newSheet.spec.ts`: another sheet from the menu, the paper before taken back in each way there is, or found folded after a reload.
  - The open snowflake, its card and what is kept:
    - `e2e/reveal.spec.ts`: the reveal and its times, the flake turned, zoomed and left alone, the fold back, the quicker second reveal, a click or a key that skips it, and the same loop by the keys alone with reduced motion.
    - `e2e/card.spec.ts`: the card at three sizes, the dots of "How it grew", the points dial with "Save this one" and its Undo, and the files. A saved picture is compared with the paper point by point, the drawing as a whole.
    - `e2e/links.spec.ts`: a link made, opened by somebody else and loaded again; links that cannot be read; and every link in `src/core/codec.fixtures.ts`.
    - `e2e/saved.spec.ts`: a saved snowflake opened, shared, taken up to cut and deleted, on the device in `e2e/stored`.
  - `e2e/app.ts` holds what these share: opening the page, where a point of the paper is on the screen, and reading the state. Only `reveal.spec.ts` measures motion. The others ask for reduced motion where they unfold, which opens the flake sooner.
  - `e2e/engines.spec.ts` checks that a paper is the same in the browser as in Node. It bundles `e2e/engines/probe.ts` with the core, runs it in both, and compares one value for each thing an engine's arithmetic could change: every link fixture's paper, id, name, link text, open snowflake, traits and its paper at each other number of points; each starting shape at each order; every stamp at many turns, sizes and stretches; every pattern at many angles and densities; a fill on every starting shape at every order, on both lattices, at fifteen odd amounts; every other decoration style at every place over its range of amounts and depths; ninety papers of many cuts; the same ninety each wearing four decorations one inside the other, replayed whole; and the ninety again wearing two of the other edge treatments, one cut into the other. A new step on the path from a document to its paper gets a case there.
  - `e2e/stored.spec.ts` checks that what an earlier release left on a visitor's device still opens. See "Stored devices" below.
  - `e2e/fault.spec.ts` causes what can keep the page from running (no WebGL, no JavaScript, a script that is missing, unreadable or stops, an error in the interface or in every frame, a lost context) and checks what the page says.
  - `e2e/firstLoad.spec.ts` fails when the JavaScript the page loads before it can start is over its 350 kB gzipped, or when Surprise or the Decorate part is no longer a late chunk of its own: preloaded, imported at once, or moved into the first load. The line and the least size of each late chunk are at the top of the file.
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

## Stored devices

Each JSON file in `e2e/stored` is everything one release had stored in a browser after real use: the database with its version, stores and index, the settings in localStorage, and the pictures' bytes as text. `papers` holds a fingerprint of each paper as that release made it. `e2e/stored.spec.ts` puts each file into a new browser profile and opens the page. It checks the paper on the table, each saved snowflake's name, number and place, that opening changes nothing stored (a folded paper without a picture gains one), and that opening, taking up, deleting with Undo and saving a new one work. One test puts a picture in as a Blob, the way versions before the first release stored it, and checks that it is shown and that it comes back from a delete as bytes. A failure there means a release that would lose somebody's snowflakes: mend the app, never the file.

**A file is never made again once its release is public.** A later release adds its own beside it, and the test then runs on both. Until the first release is public, `first-release.json` is replaced whenever what is stored changes.

`npm run build`, then `node scripts/stored-device.mjs --out e2e/stored/<release>.json [--shots <dir>]` makes one. It serves the build and uses it in Chromium with the mouse for about two minutes, and it refuses to write over a file that is there. When the app stores something new, give the script a step that brings it about. What the file holds:

- `work`: `current` with undone cuts, `highest` above the number of every snowflake that is left (one was deleted), and `rescue`.
- `flakes`: snowflakes cut by hand, by Surprise, with a pattern and with decorations; an order kept from the dial (`variantOf`); one with `redo`; folded papers with and without undone cuts, and one with `draft`; with a picture and without. Most snowflakes there have none, to keep the file small.

What it does not hold: `rescue-2` and `rescue-3` (the same value under another key), `variantOf: null` (written only when a snowflake has no number, which no release leaves), `snowflake.protectAsked` (Firefox alone keeps it, while its question is unanswered), and anything of a snowflake opened from a link, because none of it is stored (the script opens one and checks that). Two things are arranged, since no visitor can bring them about at will: the saved work of a newer release, which the app then sets aside as `rescue`, and a browser that will not draw a picture.

## Performance readout

`?perf` (in the dev server and the built app) shows a few small lines under the top row at the right: frames a second over the last second, the average and worst (after ≤) time between frames, the average and worst work of a frame (stepping the animations and the render call), the last frame's draw calls and triangles, the app's version, and, in Chromium, the main thread's long tasks (over 50 ms) in the last second. It reads the stage's frame record (`Stage.stats`) twice a second and does nothing per frame itself. "still" means the stage drew nothing in the last second, as it should when nothing moves.

The budget (60 frames a second on a mid-range phone while cutting and through the reveal, the first load's JavaScript at most 350 KB gzipped) is measured on the production build at phone size with Chromium's CPU throttled four times: build, serve it with `npx vite preview --port 4199 --host 127.0.0.1`, and drive real touch strokes, a stamp drag, the reveal, Present and the fold-back against it, reading frame intervals from an animation-frame loop and long tasks from a `PerformanceObserver`. `npm run build` prints the bundle's gzipped size.

## Hooks and CI

- Husky runs `npm run check` before each commit, and commitlint checks the message against Conventional Commits.
- `.github/workflows/check.yml` runs the check and the browser tests on pushes and pull requests, in four jobs side by side. The last three together are `npm run test:e2e:all`:
  - `check`: `npm run check`.
  - `e2e`: `npm run test:e2e`, in Chromium.
  - `engines`: `E2E_ENGINES=webkit,firefox npm run test:e2e -- --grep @every-engine`.
  - `papers`: `E2E_ENGINES=all npm run test:e2e:papers`, in all three engines.

## Docs

- The README is the front page, for visitors only; anything about checks, tests, hooks or layout belongs here.
- `docs/adr/`: decision records.
