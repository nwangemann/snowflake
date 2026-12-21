# Development

Requires Node 24 or newer and npm.

- `npm run dev`: dev server on port 5185.
- `npm run build`, then `npm run preview`: production build served on port 4199.
- `npm run check`: type check, lint (oxlint, warnings fail), format check (Prettier), unit tests (Vitest) and the docs check. Required before every commit.
- `npm test`: unit tests only. `npm run test:watch` runs them on every change.
- `npm run test:e2e`: builds the app, serves it on port 4200 and runs the Playwright browser tests.
- `npm run docs:check`: every installed package has a row in `docs/dependencies.md` (and no row lacks a package), and the README holds no development detail.
- `npm run format`: format everything with Prettier.

## Screenshots

`node scripts/shots.mjs --out <dir>` starts the dev server on a free port, opens headless Chromium on the GPU and writes one PNG per size into `<dir>` (`desktop.png`, `phone.png`, `landscape.png` by default).

- `--sizes 1280x800,390x844,844x390`: the sizes, `W×H` in CSS pixels. Sizes under 900 px wide are shot at device pixel ratio 2.
- `--url <query>`: appended to the app's URL, such as `?fixture=6`.
- `--do <module>`: a module whose default export `async (page, size) => {}` drives the page before each shot.

The script waits for `window.__snow` (the script handle, on in the dev server and with `?debug`) and two frames before it shoots.

## Hooks and CI

- Husky runs `npm run check` before each commit, and commitlint checks the message against Conventional Commits.
- `.github/workflows/check.yml` runs the check and the browser tests on pushes and pull requests.

## Docs

- The README is the front page, for visitors only; anything about checks, tests, hooks or layout belongs here.
- `docs/adr/`: decision records.
