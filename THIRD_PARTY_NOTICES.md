# Third-party notices

Snowflake bundles no third-party assets: no fonts, images, sounds or data. Its open-source dependencies are listed in [docs/dependencies.md](docs/dependencies.md) under their own licenses.

The pictures in `public/` (the icons and the picture a pasted link shows) are the project's own: `scripts/site-pictures.mjs` draws them from the project's mark and from a snowflake cut in the app. So are the pictures of the app in `docs/images/`, which `scripts/readme-pictures.mjs` draws.

The code of these packages is part of the built site:

| Package                           | License                    | From                                                   |
| --------------------------------- | -------------------------- | ------------------------------------------------------ |
| `three`                           | MIT                        | three.js                                               |
| `react`, `react-dom`, `scheduler` | MIT                        | React, by Meta                                         |
| `zustand`                         | MIT                        | Paul Henschel                                          |
| `clipper2-ts`                     | Boost Software License 1.0 | Angus Johnson's Clipper2, ported to TypeScript         |
| `earcut`                          | ISC                        | Mapbox's polygon triangulation                         |
| `vite`, `rolldown`                | MIT                        | The build tools, which add small loading helpers to it |

Their license texts are published with the site, in `licenses.txt` beside the page. `npm run build` writes that file from the packages whose code is in the scripts, so it always matches them.
