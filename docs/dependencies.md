# Dependencies

| Package                           | Why                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------- |
| `react`                           | Interface                                                                       |
| `react-dom`                       | Renders the interface in the browser                                            |
| `three`                           | 3D rendering (WebGL2) of the unfolded snowflake, driven imperatively            |
| `clipper2-ts`                     | Polygon booleans and offsets on an integer grid: every cut, clean-up and unfold |
| `earcut`                          | Triangulates the cut paper's outlines and holes into the faces the stage draws  |
| `zustand`                         | One store shared by the interface and the scene                                 |
| `@commitlint/cli`                 | Checks commit messages                                                          |
| `@commitlint/config-conventional` | Conventional Commits rules for commitlint                                       |
| `@playwright/test`                | Browser tests (held to 1.65, whose Chromium build is the one installed locally) |
| `@types/node`                     | Node types for config files and scripts                                         |
| `@types/react`                    | React types                                                                     |
| `@types/react-dom`                | React DOM types                                                                 |
| `@types/three`                    | three.js types (`three` is held to the same minor version as its types)         |
| `@vitejs/plugin-react`            | React support in Vite                                                           |
| `acorn`                           | Reads built scripts in tests: the fault page's as ES5, the app's imports        |
| `husky`                           | Runs the check and the commit-message rules as git hooks                        |
| `oxlint`                          | Linter                                                                          |
| `prettier`                        | Formatter                                                                       |
| `typescript`                      | Type checking                                                                   |
| `vite`                            | Dev server and build                                                            |
| `vitest`                          | Unit test runner                                                                |

`clipper2-ts` is held to exactly 3.0.1, without a version range. A paper is what this code and this version of the library make together, point for point, so updating it is a change to the saved format: saved snowflakes and shared links must still replay to the same paper.

The build writes the license text of every package whose code is in the scripts to `licenses.txt`, beside the page (`scripts/licenses.ts`). The list comes from the build itself, so it also has what the packages above bring along (`scheduler`, with `react-dom`) and the build tools' own helpers. A package without a license text stops the build.
