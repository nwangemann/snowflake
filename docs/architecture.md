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

Numbers that size, time, colour or threshold anything live in `src/core/constants.ts`, `src/design/tokens.ts` or `src/scene/layout.ts`, never inline in a component or an algorithm.

## Core modules

- `core/geom`: 2D vectors (`vec.ts`), lines and segments (`line.ts`) and rigid transforms, possibly mirrored (`iso.ts`), over the plain types in `types.ts`.
- `core/constants.ts`: tolerances.

Later modules (`symmetry`, `paper`, `fit`, `stamps`, `patterns`, `history`, `codec`, `naming`) sit beside `geom` in `src/core`.

## Design

- `design/tokens.ts`: the palette (`night`, `paper`).
- `design/contrast.ts`: WCAG 2 relative luminance and contrast ratio, used to keep text readable on every surface.

## Testing

- Unit tests (Vitest) sit beside the modules they cover in `src/core` and `src/design` as `*.test.ts`.
- Browser tests (Playwright) in `e2e/` run against the production build.
