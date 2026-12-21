# 1. Tooling

- Status: accepted
- Date: 2026-12-20

## Context

Snowflake is a browser app for phone and desktop: a 2D cutting surface and a three.js view of the unfolded result. It needs a fast dev server, strict types, a geometry core that can be tested without a browser, and a check that runs before every commit.

## Decision

- Vite 8 with the React TypeScript template, Node 24, npm.
- TypeScript 7 (the native compiler) in strict mode with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- oxlint instead of ESLint, with warnings treated as errors. Prettier for formatting.
- three.js driven imperatively from one stage class, not through React Three Fiber: the scene is small, renders on demand, and nothing per frame passes through React.
- zustand for the one app store.
- Vitest for unit tests of the pure core, Playwright for browser tests against the production build.
- Husky runs `npm run check` before each commit; commitlint enforces Conventional Commits. A GitHub Actions workflow runs the same checks.
- MIT licence.

## Consequences

oxlint has fewer plugins than ESLint; if a rule we need is missing, revisit this record rather than running both. `three` is held to the minor version its published types cover.
