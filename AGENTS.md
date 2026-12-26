Snowflake is a browser app for phone and desktop: you cut a folded paper wedge with scissors, stamps and patterns, then unfold it into a paper snowflake that is yours alone, and turn it in the light. The paper is an exact vector polygon; the snowflake is that wedge repeated by the symmetries of a hexagon. Warm, dark winter-night look. Built with Vite, React 19, TypeScript 7 and three.js, driven imperatively. `docs/architecture.md` describes the layers; read it before any core or scene work.

## Library APIs

three.js and zustand change quickly. Do not code from memory: read the installed package's types in `node_modules` first, then the docs for the installed version.

## Rules

- Use npm. Node 24+.
- Layers:
  - `src/core` is pure TypeScript: no React, three or DOM imports, so it runs in the browser, in a worker and in Node, and is unit-tested. Modules: `geom`, `constants`, `symmetry`, `paper`, `fit`, `stroke`, `stamps`, `patterns`, `decor`, `decorSets`, `shapes`, `tangle`, `document`, `engine`, `history`, `warp`, `calm`, `surprise`, `formatLimits`, `codec`, `traits`, `names`, `naming`, `drawing`.
  - `src/scene` is imperative three.js: one `Stage` class, rendered on demand. Nothing per frame goes through React, and the render loop allocates nothing.
  - `src/ui` is React DOM controls and an SVG overlay.
  - `src/state` is one zustand store.
  - `src/design` holds the tokens.
- A number that sizes, times, colors or thresholds anything belongs in a named table in `src/core` beside the algorithm it tunes, `src/design/tokens.ts` or `src/scene/layout.ts`, never inline in a component or an algorithm.
- Geometry never compares floats with `===`: use the tolerances in `src/core/constants.ts`.
- No React Three Fiber or drei. No new runtime dependency without an ADR.
- No accounts, no server, no analytics, no cookies; anything kept stays on the device.
- Every dependency goes in `docs/dependencies.md`, every data source in `docs/data-sources.md`, every bundled asset in `THIRD_PARTY_NOTICES.md`.
- `README.md` is the front page, for visitors and users only: what the project is, what it does, how to use and run it, privacy and credits, known limits in a user's words, docs links, license. Checks, tests, CI, release steps, upkeep scripts, debug flags, repository layout, and anything about agents, plans or how something was verified go in `docs/development.md`, never in the README. `docs:check` enforces it: fix the README, do not loosen the check.

## Public text

- Nothing that waits on the maintainer is ever committed: no "waiting on the person", "held for the person", "to confirm", "nobody has heard it", open questions, pending decisions or review points in code comments, docs, ADRs, the changelog or test names. Such notes stay in the maintainer's local process notes, or are reworded as a plain fact (a known limit in a user's words in the README, a design fact in an ADR).
- Committed files never mention the local process-notes folder, plan step numbers or phases, or who or what verified something.

## Browser support

Baseline Widely available features without fallbacks; newer features only with feature detection.
