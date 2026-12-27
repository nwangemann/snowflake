# 15. The page can be installed, with a manifest and no service worker

- Status: accepted
- Date: 2026-12-27

## Context

An icon on a home screen kept the address it was made from. Made while a shared snowflake was on show, it held that link and would have opened that snowflake at every start, so a page that ran from an icon passed over a link whenever there was saved work. That also hid the snowflake of a link somebody opened in such a window on purpose.

## Decision

- `public/manifest.webmanifest` gives the name, the colors of the night ground, `display: standalone`, icons at 192 and 512 pixels and a maskable one.
- Its `start_url` is `./`, the page without a link, so the icon opens the visitor's own paper. Every address in it is relative to the file, so it is right under any folder and needs no `SITE_URL`.
- There is no `id`: it would be read from the root of the host, not from the folder, and without one the start address is the app's identity.
- How the page was opened no longer decides anything: a link in the address shows its snowflake, in a tab and in the installed app.
- No service worker. The app needs the network to open, and says so.

## Consequences

- The start address is the installed app's identity: changing it makes a second app of it.
- An icon made before there was a manifest, with a shared snowflake on show, opens that snowflake again. Make your own leads to the visitor's paper, and an icon added anew cures it.
- iOS keeps what an app on the home screen stores apart from Safari. A copy of everything saved (ADR 0013) carries it over.

## Rejected

- **Keeping the old rule beside the manifest.** The installed app would go on ignoring links opened in it.
- **A service worker for offline use.** It keeps an old release running until it is replaced, which needs care of its own where links and saved work depend on the version.
- **Making the manifest in the build.** The file is the same for every address; a test holds its colors to the design tokens.
