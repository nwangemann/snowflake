# Development

Requires Node 24 or newer and npm.

- `npm run dev`: dev server on port 5185.
- `npm run build`, then `npm run preview`: production build served on port 4199. `SITE_URL` builds for one address instead of the root of any: see "Publishing" below.
- `npm run check`: type check, lint (oxlint, warnings fail), format check (Prettier), unit tests (Vitest) and the docs check. Required before every commit.
- `npm test`: unit tests only. `npm run test:watch` runs them on every change.
- `npm run test:e2e`: builds the app, serves it on port 4200 and runs the Playwright browser tests, all but the two marked `@papers`, including the phone-size core loop (cut, undo, redo, unfold, card), which opens the app with `?debug` to reach the script handle.
- `npm run test:e2e:papers`: the two browser tests marked `@papers`, which replay every kind of paper there is and so take long: `e2e/engines.spec.ts`, and in `e2e/links.spec.ts` every link sent so far. They guard the file format: a paper, a name or a link that is out must stay what it is.
- `npm run test:e2e:all`: every browser test, as CI runs them, one after the other with one worker: `npm run test:e2e` in Chromium, the tests marked `@every-engine` in WebKit and Firefox, and `npm run test:e2e:papers` in all three engines. **Run it before a release, and after any change to `src/core`, to the code that saves (`src/state`) or to how a link is opened**: `npm run test:e2e` alone leaves the papers out. It stops at the first part that fails, and needs all three browsers (`npx playwright install chromium webkit firefox`). The notes below hold for all three commands.
  - They run in Chromium. `E2E_ENGINES` adds the other engines Playwright has installed: a comma-separated list of `chromium`, `webkit` and `firefox`, or `all` (`E2E_ENGINES=all npm run test:e2e`; `npx playwright install webkit firefox` fetches them).
  - `@every-engine` in a test's title marks the ones that CI runs in WebKit and Firefox too: the core loop, a stroke and its Undo, a sheet started from the menu, the loop by the keys alone, the open flake by keys, a reload, a link and a saved snowflake opened, two tabs, a copy saved and opened, and all of `menu`, `keys`, `fault` and `stored`. `E2E_ENGINES=webkit,firefox npm run test:e2e -- --grep @every-engine` runs them. The others can be run there as well. A new test gets the mark when what it holds could differ between browsers: focus, storage, input, how a page loads. A stroke is drawn with the mouse, which every engine has; only the core loop, in Chromium, moves a finger, through the DevTools protocol.
  - With one worker, as in CI, on an Apple silicon Mac: `npm run test:e2e` takes 7 minutes, the `@every-engine` tests in WebKit and Firefox together 6, the `@papers` tests in all three engines 4, and `npm run test:e2e:all` 17 in all. Without `--workers=1` Playwright runs several tests at once and is quicker. Each is meant to stay near five minutes, so a slow new test goes to the shorter part or makes room for itself.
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
    - `e2e/reveal.spec.ts`: the reveal and its times, the flake turned, zoomed and left alone, the fold back, the quicker second reveal, a click or a key that skips it, the open flake turned and zoomed by keys (and the controls that keep those keys), and the same loop by the keys alone with reduced motion.
    - `e2e/card.spec.ts`: the card at three sizes, the dots of "How it grew", the points dial with "Save this one" and its Undo, and the files. A saved picture is compared with the paper point by point, the drawing as a whole.
    - `e2e/links.spec.ts`: a link made, opened by somebody else and loaded again; links that cannot be read; the slow links in `src/core/codec.slow.fixtures.ts`, during which the page must keep getting turns, and which open as the same paper as in Node or, after the full six seconds, say they were too detailed (after the worker, Chromium is held twice: the time the page itself works, read from a trace, and the whole time until it answers again, against a fixed picture drawn on a blank page just before and just after, since how long the first picture takes grows with whatever else the machine does); and every link in `src/core/codec.fixtures.ts`.
    - `e2e/saved.spec.ts`: a saved snowflake opened, shared, taken up to cut and deleted, on the device in `e2e/stored`.
    - `e2e/copy.spec.ts`: a copy of everything saved, made on one device and opened there and on an empty one; a paper that was put aside, brought back by a copy; a wrong file, a refused copy, and the share sheet.
    - `e2e/tabs.spec.ts`: one paper in two tabs.
  - `e2e/app.ts` holds what these share: opening the page, where a point of the paper is on the screen, and reading the state. Only `reveal.spec.ts` measures motion. There the reveal takes the time it takes, and the flake is turned, thrown and left alone on a clock the test moves, so a busy machine changes nothing. The others ask for reduced motion where they unfold, which opens the flake sooner.
  - `e2e/engines.spec.ts` checks that a paper is the same in the browser as in Node. It bundles `e2e/engines/probe.ts` with the core, runs it in both, and compares one value for each thing an engine's arithmetic could change: every link fixture's paper, id, name, link text, open snowflake, traits and its paper at each other number of points; each starting shape at each order; every stamp at many turns, sizes and stretches; every pattern at many angles and densities; a fill on every starting shape at every order, on both lattices, at fifteen odd amounts; every other decoration style at every place over its range of amounts and depths; ninety papers of many cuts; the same ninety each wearing four decorations one inside the other, replayed whole; and the ninety again wearing two of the other edge treatments, one cut into the other. A new step on the path from a document to its paper gets a case there.
  - `e2e/stored.spec.ts` checks that what an earlier release left on a visitor's device still opens. See "Stored devices" below.
  - `e2e/fault.spec.ts` causes what can keep the page from running (no WebGL, no JavaScript, a script that is missing, unreadable or stops, an error in the interface or in every frame, a lost context) and checks what the page says.
  - `e2e/firstLoad.spec.ts` fails when the JavaScript the page loads before it can start is over its 350 kB gzipped, or when Surprise, the Decorate part, the card's late part, the menu's part for a copy or the loupe is no longer a late chunk of its own: preloaded, imported at once, or moved into the first load. The line and the least size of each late chunk are at the top of the file.
  - `e2e/pages.spec.ts` builds the app for an address with a folder in it and serves it as GitHub Pages does: under that folder alone, with a 404 for whatever is not there. The paper is cut, found after a reload, decorated, unfolded and sent as a link that opens and stays through a reload; the icons and the tags of a pasted link are read back; the web manifest, its icons and its start address are right under the folder, and Chromium's own install check finds nothing missing; and the license texts are there. Only this file would see a wrong address of a file, because `npm run preview` answers a missing file with the page.
- `npm run docs:check`: every installed package has a row in `docs/dependencies.md` (and no row lacks a package), the README holds no development detail, and no comment in `src` carries a tag into a specification (`S` and a number): a comment says in words what it means.
- `npm run format`: format everything with Prettier.

## Screenshots

`node scripts/shots.mjs --out <dir>` starts the dev server on a free port, opens headless Chromium on the GPU and writes one PNG per size into `<dir>` (`desktop.png`, `phone.png`, `landscape.png` by default).

- `--sizes 1280x800,390x844,844x390`: the sizes, `W×H` in CSS pixels. Sizes under 900 px wide are shot at device pixel ratio 2.
- `--url <query>`: appended to the app's URL, such as `?fixture=6`.
- `--do <module>`: a module whose default export `async (page, size) => {}` drives the page before each shot.

The script waits for the stage on `window.__snow` (the script handle, on in the dev server and with `?debug`) and two frames before it shoots.

## Icons and the picture of a link

`node scripts/site-pictures.mjs` draws the pictures in `public/` that the page's head and the web manifest name, in headless Chromium:

- `social-card.jpg` (1200 × 630): what a pasted link shows. The app itself cuts and unfolds the snowflake written at the top of the script and paints its night window behind it, with the app's name and the opening line (`ARRIVAL` in `src/ui/constants.ts`) at the left.
- `favicon-32.png` and `apple-touch-icon.png` (180 × 180): the mark of `favicon.svg`, the second on a full square, whose corners the phone rounds.
- `icon-192.png` and `icon-512.png`: the mark on its tile, for the installed app. `icon-maskable-512.png`: the mark a little smaller on a full square, so that a phone can cut it to its own shape.

Run it again after a change to `favicon.svg`, to the paper's look, to the night window or to the opening line, which the page's title and `og:title` in `index.html` also hold (`scripts/link-preview.test.ts` compares them). The manifest is `public/manifest.webmanifest`; `scripts/manifest.test.ts` holds its colors to `src/design/tokens.ts` and its words to the page's. `--out <dir>` writes somewhere else, for a look first. `--repository <file>` also writes the snowflake alone at 1280 × 640, the size GitHub shows for a repository.

## Pictures of the README

`node scripts/readme-pictures.mjs` draws the three pictures in `docs/images/` by using the app in headless Chromium: the paper with a stroke under way, the same paper unfolded, and that snowflake on a phone. The cuts are at the top of the script. Run it again when one of these views has changed. `node scripts/readme-clip.mjs` films `snowflake.gif` beside them, a sheet cut and unfolded in the running app, and needs a Mac: Swift writes the GIF. `--out <dir>` writes somewhere else, for a look first.

## Fixture

In the dev server, `?fixture=<n>` (n one of 4, 5, 6, 8, 12) opens a sheet folded to n arms with six cuts already made through the core (a rim notch, a round notch on a fold edge, a straight scissors line across a corner, two stamps and a patch of dots), for looking at the stage before cutting by hand. `window.__snow.stage` is set once it shows. With the fixture, the `U` key plays the reveal (the first of the session, then the quicker later one) and, pressed again, folds the flake back.

## Stored devices

Each JSON file in `e2e/stored` is everything one release had stored in a browser after real use: the database with its version, stores and index, the settings in localStorage, and the pictures' bytes as text. `papers` holds a fingerprint of each paper as that release made it. `e2e/stored.spec.ts` puts each file into a new browser profile and opens the page. It checks the paper on the table, each saved snowflake's name, number and place, that opening changes nothing stored (a record without a picture gains one), and that opening, taking up, deleting with Undo and saving a new one work. One test puts a picture in as a Blob, the way versions before the first release stored it, and checks that it is shown and that it comes back from a delete as bytes. A failure there means a release that would lose somebody's snowflakes: mend the app, never the file.

**A file is never made again once its release is public.** A later release adds its own beside it, and the test then runs on all of them. Only while its release is not out yet can a file that proves wrong be deleted and made again, the device and its copy together.

`npm run build`, then `node scripts/stored-device.mjs --out e2e/stored/<release>.json --copy e2e/stored/copy-<release>.json [--shots <dir>]` makes one, and the copy of it. It serves the build and uses it in Chromium with the mouse for about two minutes, and it refuses to write over a file that is there. When the app stores something new, give the script a step that brings it about. What the file holds:

- `settings`: the choices and marks in localStorage, the initials for saved pictures among them (from 1.2.0 on).
- `work`: `current` with undone cuts, `highest` above the number of every snowflake that is left (one was deleted), and `rescue`.
- `flakes`: snowflakes cut by hand, by Surprise, with a pattern and with decorations; an order kept from the dial (`variantOf`); one with `redo`; folded papers with and without undone cuts, and one with `draft`; with a picture and without. Most snowflakes there have none, to keep the file small.

What it does not hold: `rescue-2` and `rescue-3` (the same value under another key), `variantOf: null` (written only when a snowflake has no number, which no release leaves), `snowflake.protectAsked` (Firefox alone keeps it, while its question is unanswered), and anything of a snowflake opened from a link, because none of it is stored (the script opens one and checks that). Two things are arranged, since no visitor can bring them about at will: the saved work of a newer release, which the app then sets aside as `rescue`, and a browser that will not draw a picture.

Each `copy-<release>.json` is the file Save a copy gave on the device of the same release, from 1.2.0 on, the first release that writes one. `src/state/copyFile.test.ts` opens it and compares every snowflake, number, date and paper with that device. People keep such files for years, so the rule is the same: mend the reader, never the file.

## Performance readout

`?perf` (in the dev server and the built app) shows a few small lines under the top row at the right: frames a second over the last second, the average and worst (after ≤) time between frames, the average and worst work of a frame (stepping the animations and the render call), the last frame's draw calls and triangles, the app's version, and, in Chromium, the main thread's long tasks (over 50 ms) in the last second. It reads the stage's frame record (`Stage.stats`) twice a second and does nothing per frame itself. "still" means the stage drew nothing in the last second, as it should when nothing moves.

The budget (60 frames a second on a mid-range phone while cutting and through the reveal, the first load's JavaScript at most 350 KB gzipped) is measured on the production build at phone size with Chromium's CPU throttled four times: build, serve it with `npx vite preview --port 4199 --host 127.0.0.1`, and drive real touch strokes, a stamp drag, the reveal, Present and the fold-back against it, reading frame intervals from an animation-frame loop and long tasks from a `PerformanceObserver`. `npm run build` prints the bundle's gzipped size.

## Publishing

The app is a folder of static files (`dist`), so any static host can serve it. `.github/workflows/deploy.yml` publishes it to GitHub Pages.

**The address.** `SITE_URL` tells the build the full address it is for, ending in a slash: `SITE_URL=https://<account>.github.io/snowflake/ npm run build`. Every file is then asked for under that folder, and the page names its address and its picture for services that preview a link, which need both in full. Without `SITE_URL` the build is for the root of any address, and a pasted link shows the title and the description without a picture. The workflow takes the address from the repository's Pages settings, so a domain of its own needs no change here.

To see a build for a folder, give the build and the server the same address: `export SITE_URL=http://localhost:4199/snowflake/`, then `npm run build` and `npm run preview`. The browser tests run against such a build too: `SITE_URL=http://localhost:4201/snowflake/ E2E_PORT=4201 npm run test:e2e`.

**The libraries' licenses.** The minifier drops every notice from the scripts, and the licenses ask for theirs in each copy. So the build writes `licenses.txt` beside the page (`scripts/licenses.ts`), with the license text of each package that has a module in the scripts. It stops when a package has none. `scripts/licenses.test.ts` compares the file with the packages in the build. The page does not load it.

**What the repository needs, once,** set by the account that owns it. Without the first two nothing is published:

1. Settings, Pages: the source is "GitHub Actions". While Pages is off, the workflow stops before it builds and nothing is published. On a free account Pages needs a public repository.
2. Settings, Environments, `github-pages`: the deployment rule allows tags named `v*`. GitHub makes this environment for the default branch only, and refuses a tag until the rule is there.
3. Settings, General, Social preview, if a link to the repository itself is to show a picture: the 1280 × 640 one above.

**A release** is a tag on `main` such as `v1.0.0`, pushed. Started by hand from the Actions tab, on `main`, the workflow publishes `main` as it is. The workflow's first job fetches `main` and refuses a tag whose commit is not part of it, so a tag set on another branch by mistake publishes nothing: merge the commit into `main` first, then run the workflow again. (GitHub reads the workflow from the tagged commit, so this guards against a slip, not against a branch that changes the workflow.) Then every job of `check.yml` runs on that commit, and the site goes out only if they pass. A push to a branch publishes nothing. Before a release, run `npm run test:e2e:all`.

**What hangs on the address.**

- A link to a snowflake is the page's own address with the snowflake after `#f=`. After a move, links made at the old address open only if the old address sends its visitors on.
- Saved snowflakes belong to the address's host in each browser. They do not come along to another one. Every Pages site of one account has the same host, and so shares its storage: the app's database and the names of its settings start with `snowflake`.
- Every link previews with the same picture. The snowflake is in the part of the address after `#`, which a browser never sends, so no preview service can know which one it is.

**A page left open across a release** still has the old script. Surprise, Decorate, the card's late part, the loupe and the menu's part for a copy are files of their own, fetched soon after the page opens (the last as the menu first opens), and their names change when they do. A page that had not fetched one by then asks for the old name, which is no longer there, and trying again gets the same answer: only a reload helps, and from the second refusal of Surprise, Decorate or Print template on the page says so. Without the card's late part the card also lacks its growth dots, Try a border and the field for initials; without the loupe a finger cuts with no lens; without the menu's part there is no Save a copy and no Open a copy. Pages lets a browser keep a file for ten minutes, so a release can take that long to reach somebody who was just there.

## Hooks and CI

- Husky runs `npm run check` before each commit, and commitlint checks the message against Conventional Commits.
- `.github/workflows/check.yml` runs the check and the browser tests on pushes and pull requests, in four jobs side by side. The last three together are `npm run test:e2e:all`:
  - `check`: `npm run check`.
  - `e2e`: `npm run test:e2e`, in Chromium.
  - `engines`: `E2E_ENGINES=webkit,firefox npm run test:e2e -- --grep @every-engine`.
  - `papers`: `E2E_ENGINES=all npm run test:e2e:papers`, in all three engines.
  - The runner has no graphics card, so scenes are drawn in software and take longer. Firefox makes no WebGL context there without a window, so with `CI` set it opens one, and `engines` and `papers` run under `xvfb-run`, which gives it a virtual screen.
- `.github/workflows/deploy.yml` checks that the commit is on `main`, runs those four jobs and then publishes: see "Publishing" above.

## Docs

- The README is the front page, for visitors only; anything about checks, tests, hooks or layout belongs here.
- `docs/file-format.md`: what a link, a saved snowflake and a copy hold, and what about them can never change.
- `docs/adr/`: decision records.
