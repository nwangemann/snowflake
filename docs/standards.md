# Standards

- Strict TypeScript with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- Components PascalCase, modules camelCase, named exports.
- `src/core` stays free of React, three and DOM imports.
- The scene renders on demand and allocates nothing per frame: reuse vectors and objects.
- Numbers that size, time, colour or threshold anything live in `src/core/constants.ts`, `src/design/tokens.ts` or `src/scene/layout.ts`.
- Geometry never compares floats with `===`: it uses the tolerances in `src/core/constants.ts`.
- `src/core` measures a length with `hypot` from `src/core/geom/vec.ts`, never `Math.hypot`: browser engines disagree in its last digit, and a square root of a sum of squares is the same in all of them. A test fails on any call.
- Every dependency is listed in `docs/dependencies.md` (`npm run docs:check` enforces this).
- Accessibility: every control works with the keyboard and shows a visible focus ring, and text meets WCAG AA contrast against its background.
- Privacy: no accounts, no server, no analytics; anything kept is kept on the device.
- Conventional Commits. `npm run check` must pass before every commit (pre-commit hook) and in CI.
