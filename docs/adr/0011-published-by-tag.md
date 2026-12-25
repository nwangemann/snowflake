# 11. A release is a tag, published to GitHub Pages under the address it is built for

- Status: accepted
- Date: 2026-12-25

## Context

The app is static files and needs a host that serves them over HTTPS. A project's site on GitHub Pages lives in a folder of the account's address, so a file asked for by an absolute path is not found there. A service that previews a pasted link needs the picture's full address, written in the page.

What a visitor has is tied to the address: links hold it, and a browser keeps saved snowflakes for one host.

## Decision

- One variable, `SITE_URL`, holds the full address a build is for. The folder every file is asked for under is its path, and the preview's address and picture come from it, so the two cannot disagree. Without it, a build is for the root of any address and names no picture.
- The workflow reads the address from the repository's Pages settings. No address is written in the code.
- A version tag publishes, or a run started by hand on `main`. A push to `main` does not, and a tag on a commit that is not on `main` is refused. All of `check.yml` runs first, on the same commit.
- A test serves such a build from a folder, with a 404 for anything missing.
- No web manifest and no service worker: the site is a page, not an installed app.

## Consequences

- Work on `main` can go on without reaching visitors, and what they have is always a named version.
- Each release changes the names of the late files, so a page left open across one must be loaded again to get a part it had not fetched.
- All shared snowflakes preview alike, because the snowflake is in the part of the link that is never sent.

## Rejected

- **Relative paths (`base: './'`).** They need no address, but the picture's full address would still have to be given, and a link is made from the base, which then would not be a path.
- **Publishing every push to `main`.** An unfinished change would reach people whose links and saved snowflakes depend on it.
- **A picture for each shared snowflake.** It needs a server that sees which one it is.
