# 9. An engine is frozen, and a better one goes beside it

- Status: accepted
- Date: 2026-12-25

## Context

A saved snowflake and a link hold the list of cuts, not the paper. The paper is made again each time by the engine: the code, its numbers and the polygon library. Change any of them and snowflakes people have saved and sent change shape, and nobody can tell why. But an engine that can never change keeps its faults for good.

## Decision

- **A document's `version` is the version of the engine that makes its paper.** `engineFor(version)` in `src/core/engine.ts` is the one place that turns it into code. Replaying a document, making a cut on it and finding the pieces a cut let fall all go through it. There is one engine, version 1.
- **Engine 1 is frozen** from the first public link. A fix that moves a point of any paper is a new version, added beside it.
- **A document keeps its version for good**, also when it is cut further: under a new engine its earlier cuts would move. New sheets start with the newest.
- **A preview uses the engine of the document it will be cut into.** What is shown is what is cut.
- **An unknown version is refused, never guessed at.** A link from a newer release says to reload the page, and stays in the address so that reloading opens it. Saved work from one is left alone, or copied before anything is saved in its place.

## What is frozen

What makes the paper:

- `clipper2-ts` at exactly 3.0.1, and what goes into each of its calls, in what order.
- `paper.ts`: the grid, all the limits at the top of the file (scissors gap, thinnest neck, healing, contact, smallest piece, smallest change, corner limit, nearness to a fold), and every function a cut or a decoration uses.
- `symmetry.ts`: the wedge of each order, its angle, its layer count and the sheet's sides.
- `stamps.ts`: the outlines, how they are fitted to their square, and how they are placed.
- `patterns.ts`: the motif shapes and scales, the lattices, and from `PATTERN` the spacings, the bridge and the fill. Also the test that a hole lies inside its patch (`inPatch`, with the reach of 1.05 radii, 1.5 for ripples) and the round tolerance of 0.0004 for a motif drawn as a line.
- `decor.ts`: the whole `DECOR` table and every row, fill and guard. From `DECOR_STYLE`, only `shelf`: it decides which guards a style gets.
- `geom/vec.ts`: `hypot`.
- The document's rounding (`QUANT` and `quantise`), and what a missing stamp, lattice or patch list means.

What decides whether it opens, and as what:

- `FORMAT_LIMITS` and `SHARE_LIMITS` may be widened, never narrowed. The weights in `WORK`, `PATTERN.wholePatch` and the way a pattern's places and a line's tangle (`tangle.ts`) are counted may make a link lighter, never heavier.
- The plain checks in `document.ts`: an amount and a density from 0 to 1, and at least two points in a scissors path. They may not become stricter.
- The link's bytes and its two prefixes, with the version always the first byte; the `#f=` in the address; and the order of the lists of tools, patch shapes, stamps, motifs, styles, places and lattices. A list grows at its end only.
- The orders a document may have.
- The names of the database, its stores and its keys, the database's version, and the fields of a record. A new field is optional.
- The form of a saved picture: `thumb` is an image file's bytes in a plain `ArrayBuffer`, or null. No type is kept beside it, because every engine reads the type from the bytes; so a later release may store another kind of image there, and an older page shows it if its browser can. A Blob in that field, as versions before the first release stored it, is still read. Bytes, because Safari's private windows refuse to store a Blob, and Safari and Firefox refuse to write one back once the record it was read from is gone.
- The start of the localStorage keys a page leaves its unsaved paper under, and the fields of that note (ADR 0010). A new field is optional.
- The name of the lock that lets one tab save (`PAPER_LOCK` in `state/constants.ts`). An old and a new page open side by side must ask for the same one, or both save and a paper is lost.

What a snowflake is called and shows, whatever its engine:

- The id, number and name: the seeds, the `NAMING` table, the word lists and pools, and the order of the draws (ADR 0008). Also how a leaning is read from the cuts: the order they are looked for in, the earlier in its list winning a tie, and the starting shape not counted as a cut. The version is among the bytes they are read from.
- The outlines of the starting shapes (`SHAPES`), by which a sheet is known as round or pointed.
- The number and order of the card's lines and of the bells.
- The view at another number of points: `warp.ts`, the sheet's rim in `shapes.ts`, and the least stamp and patch sizes in `FORMAT_LIMITS`.

## What may change freely

- How a stroke is smoothed and its ends carried on: the document holds the result.
- What Surprise chooses, what a decoration set holds, and what the tools offer and start with, inside the format's limits.
- How the snowflake is drawn, folded, lit, moved, sounded, saved as a picture and printed.
- Anything that makes the engine faster and leaves every library call's input as it was.
- New stamps, motifs, styles, places and tools. They move no older paper, so they need no new version. An older page refuses a link that uses one.

A link's first byte for each cut has two bits for the tool, and all four codes are taken. Bits 4 to 7 are unused and always 0. A fifth tool takes bit 4 as a third bit of the tool's number, for codes 4 to 7; today's reader refuses a link with that bit set.

## How a version 2 is added

1. Put the changed parts in new files, with their own tables. If the library changes, install the new one under a second name. Do not edit engine 1's files. A changed part takes everything that calls it along: `decor.ts` calls `applyCut` itself to measure a decoration, so a new clean-up in `paper.ts` needs a `decor.ts` of its own, or decorations are measured on a cut that is not the one made.
2. Add 2 to `EngineVersion`, register the engine, and make it the one new sheets start with.
3. Give the document's engine to everything that works on an open one: `ui/tools/scissors.ts`, `ui/tools/stamp.ts`, `ui/tools/pattern.ts`, `ui/tools/decorate.ts`, `ui/tryBorder.ts`, `core/stroke.ts`, and Surprise (`core/surprise.ts` and `core/surprise/`). `removalOf` in `core/document.ts` uses the engine of a new sheet until then. `core/warp.ts` writes version 1 and must write the document's own.
4. Add golden papers for version 2. Version 1's stay as they are, and both run in every browser.
5. Move engine 1 to a part that loads when it is needed. First move out what every page needs: the lists of stamps, motifs, styles, places and lattices that links and names are read by are in engine 1's files. `engineFor` answers at once, so whatever opens a document must have loaded its engine before it asks.
6. Bring back the work that older pages copied aside (the `rescue` keys): a paper of version 2 opened by a page from before it ends there. Free each key once its work is safely back: there are three, and with all of them taken an older page that meets newer work saves nothing and does not say so. A paper of version 1 can be there too: one that made the page fail each time it opened, set aside by its visitor. Bring that back among the saved snowflakes, never straight to the table.

## Consequences

- Today a visitor gets nothing new and waits for nothing: there is one engine, and it does what it did.
- With a second, engine 1 is at most 46 KB more to load, compressed, with its own copy of the library. As a late part it costs new visitors nothing, but opening an older snowflake or link waits for it, and fails without a connection. Names and pictures of saved snowflakes do not need it.
- Two people with different versions of the page can meet. The older page refuses the newer link and leaves newer saved snowflakes out of its list until it is reloaded. It opens newer saved work as an empty sheet and says to reload the page. That work is copied aside when something is cut, three times at most; after that the older page leaves it in place and saves nothing of its own.
- Engine 1's known faults stay in every snowflake made with it.

## Rejected

- **Storing the paper with the cuts.** Links would be many times longer, and an old snowflake still could not be cut further without its engine.
- **Improving the engine for everyone.** Snowflakes already sent would change.
- **Turning old documents into new ones when they open.** The same cuts under another engine are another paper.
- **A version for each part** (clean-up, patterns, decorations). Every mix would have to be tested.
- **Building the second engine's wiring now.** With one engine nothing could test it.
