# File format

A snowflake is kept and sent as the list of cuts that make it, never as its shape. The paper is made again from the cuts each time, by the same steps on every device. So two things must stay as they are for good: how the cuts are written down, and the code that turns them into paper. This page says what is written, what is frozen and how it can still grow. The reasons and the full list of what an engine is made of are in [ADR 0009](adr/0009-an-engine-is-frozen.md).

All of it is frozen from the first public release on. The weights of decorations on finely cut outlines are settled before the first public link, because a weight can be eased afterward but never raised, and an engine cannot move a paper.

## The document

`FlakeDocument` in `src/core/document.ts` is what is saved and what a link carries:

| Field     | What it holds                                                                           |
| --------- | --------------------------------------------------------------------------------------- |
| `version` | The engine that makes the paper. There is one, 1.                                       |
| `n`       | The number of points: 3, 4, 5, 6, 8 or 12. A new sheet is offered at any of them but 3. |
| `cuts`    | The cuts in order, each as what was asked for.                                          |

A cut is one of four kinds:

- **Scissors:** the points of the fitted line, whether it is a closed loop, and which piece stays (`keep`). A round or pointed sheet starts with such a cut.
- **Stamp:** the shape, where it lies, its size, stretch and turn, and `keep`.
- **Pattern:** the motif, its density and angle, and the round and square patches it fills.
- **Decoration:** the style, where it goes, amount and depth; for a field of dots the lattice it stands on, for a row of a stamp which stamp; and the patches it is kept to, if any. The holes are worked out from the paper at every replay and never stored.

Every number is a whole number of steps: 1/16384 of the sheet's radius for lengths, 1/4096 of a turn for angles, 1/256 for amounts, stretch and density (`QUANT`). Rounding happens as a cut is made, before its hole is worked out, so the paper on the screen and the paper from the link are the same.

A document from outside goes through `validateDocument`, which checks every field and refuses the whole document if one is wrong.

## A link

A link is the page's address, `#f=` and a text. The text is a letter and then base64url: `z` when the bytes are deflated, `r` when they are plain. The bytes are the version, the number of points and the number of cuts, then each cut: a header byte (two bits for the kind, one for `keep`, one for a closed loop, four unused and always 0) and its fields. The header of `src/core/codec.ts` gives every field in order.

The version is always the first byte, so any release can tell a link from a newer one from a damaged one. A link of a known version that sets an unused header bit, or uses a kind, stamp, motif, style, place, lattice or patch shape past the end of the reader's lists, is taken for a newer one too.

A link holds at most 400 cuts, 4000 points in a stroke, 64 patches in a pattern, 24 decorations and 4000 units of work, counted before anything is replayed (`SHARE_LIMITS`, `WORK`). Saved snowflakes have no such limits.

A unit of work is about a millisecond on a laptop: 3 for a scissors or stamp cut, 100 for a decoration, 200 for a row of a stamp, and for a pattern a share for every place its patches cover. A decoration weighs the same on any paper, though it takes longer on one with many windows, and far longer on one with thousands of fine teeth: a link made on purpose from such cuts and an Echo weighs 113 to 316 and takes seconds to replay. A link is read and replayed in a worker, so the page goes on answering, and one whose replay takes longer than six seconds is given up (ADR 0012). A scissors line that is tangled weighs more. The sheet is laid out in square cells 96 steps wide, and two sums are taken over them (`src/core/tangle.ts`): the square of the crossings in a cell, counted twice for an open line, and the square of the stretches of the line in it. A third sum is, for every stretch, the line's points at heights between its ends, in 4,096 bands of the line's height; it is taken in seven directions, the sheet's own and its mirror image's at each number of points, and the greatest counts. What a sum has past its free part (64, 10,000 and 130,000) is divided by 40, 1000 and 50, and counts more the longer it is, twice at 500, 5000 and 4000 (`WORK.tangle`). A line with a few loops weighs 3, one that scribbles over the whole paper for half a minute about 700, and one that does so for a minute is too much for a link.

## On the device

- **IndexedDB, database `snowflake`, version 1.** The store `work` holds the paper on the table with its undone cuts (`current`), the highest number given to a snowflake (`highest`), and work that was put aside (`rescue`, `rescue-2`, `rescue-3`). The store `flakes` holds one record for each saved snowflake or folded paper: its document, name, number, date, picture and a few optional marks (`ShelfFlake` in `src/state/db.ts`).
- **A picture is stored as bytes:** an image file's bytes in a plain `ArrayBuffer`, or null, with no type beside it. Browsers read the type from the bytes. A Blob in that field, from before the first release, is still read.
- **localStorage:** a note of what is not saved yet, under a key that starts with `snowflake.unsaved.` ([ADR 0010](adr/0010-a-note-for-what-is-not-saved.md)), and a few choices such as sound and the initials for saved pictures.

The names of the database, its stores, keys and fields are frozen, and so is the name of the lock that lets one tab save. A new field is optional, so that a record without it still means what it did.

## A copy

A copy is one JSON file with everything a device has saved, so that it can be kept and opened on another. `src/state/copyFile.ts` writes and reads its text, for Save a copy and Open a copy in the menu. People keep such files, so the form is frozen from the first release that writes one ([ADR 0013](adr/0013-a-copy-is-one-file.md)).

| Field     | What it holds                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| `kind`    | `snowflake-copy`. Anything else is not a copy.                                                                  |
| `version` | The version of this form, 1. It is a number of its own, not the engine's or the database's.                     |
| `savedAt` | When the copy was made, in milliseconds since 1970.                                                             |
| `highest` | The highest number given to a snowflake on the device; 0 when none was.                                         |
| `flakes`  | The saved snowflakes and folded papers.                                                                         |
| `table`   | The paper on the table: its document (`doc`) and its undone cuts (`redo`). Left out when there is none.         |
| `aside`   | Work that was put aside, each like `table`.                                                                     |
| `unread`  | What the page that wrote the copy could not read: `from` (`flakes`, `table` or `aside`) and the stored `value`. |

A record of `flakes` has its document (`doc`) and, where the saved one has them, `createdAt`, `folded`, `redo`, `ordinal` and `variantOf`, with the meaning they have in `ShelfFlake`. `doc` and `redo` are written as they are saved, in paper units, not packed as in a link.

- **Not in the file:** pictures, ids, names and catalog numbers. All are made again from the document. Nor is the mark of a paper that is still being cut in another tab: it goes in as a folded paper.
- **Whatever can be saved, a copy can hold,** up to the size of the whole file (below). The limits of a link do not apply.
- **Reading trusts nothing.** Every document goes through `validateDocument`. A record that cannot be read is passed over and counted, and the rest come in. Where an `ordinal`, a `variantOf` or a date could do harm, it is dropped and the snowflake kept: a number above 1,000,000,000, or a date past the last one a computer can hold, for which `savedAt` stands in.
- **Undone cuts that cannot all be read:** the paper comes in with those that would be redone before the first unreadable one. It is counted among the records that could not be read, and the reader's answer names it (`partial`), so that it is known to lack some before it is stored. Only `flakes` are read so; `table` and `aside` are read whole or not at all.
- **A document that is in the file twice** comes in once, as a snowflake if it was unfolded in either place, with the longer list of undone cuts where one list is the end of the other. Where the two lists differ, the second paper comes in as well, as a folded paper with the next of its undone cuts made again: one document has one place on the shelf, and no cut is dropped.
- **Work put aside** comes in as a folded paper with the date `savedAt`. The shelf has no place for a sheet without a cut of one's own, so where every cut was undone the first of them is made again, and the others can be redone. A sheet on which no cut was ever made does not come in.
- **`unread` is tried again** by the page that opens the file, since a later release may know what an earlier one did not. What still cannot be read is counted and goes no further. Its picture is left out, and what JSON has no form for is lost.
- **A file is refused whole** when it is damaged or no copy, when its `version` is a later one (the reader says so, and does not call it broken), or when it is past `COPY_LIMITS`: 200 MB or 50,000 records. No file is written past them either. An ordinary snowflake takes 0.3 to 2 kB. A file that the browser could not give is told apart from a damaged one, since it may be a good copy.

What becomes of it on a device that has snowflakes of its own is in [ADR 0014](adr/0014-a-copy-is-merged-and-replaces-nothing.md).

A new field is optional, and a page that does not know it passes over it. `version` goes up only when an older page would read the file wrongly. `COPY_LIMITS` can be raised, never lowered.

## Lists that only grow

A link stores a choice as its place in a list, and a saved document by its name there. A new entry goes at the end, and none is ever moved, renamed or taken out.

| List                     | File                   | What it holds                           |
| ------------------------ | ---------------------- | --------------------------------------- |
| `CODEC.tools`, `.shapes` | `src/core/codec.ts`    | The kinds of cut, the shapes of a patch |
| `STAMP_IDS`              | `src/core/stamps.ts`   | The stamps                              |
| `MOTIFS`                 | `src/core/patterns.ts` | The motifs of a pattern                 |
| `DECOR_STYLES`           | `src/core/decor.ts`    | The styles of a decoration              |
| `DECOR_PLACES`           | `src/core/decor.ts`    | Where a decoration goes                 |
| `DECOR_LATTICES`         | `src/core/decor.ts`    | The lattices a field of dots stands on  |

A new entry moves no older paper and needs no new version. A page from before it refuses a link that uses it.

The two bits for the kind of cut are full. A fifth kind takes one of the unused bits, which today's reader refuses.

## Lists that do not change at all

A name is drawn from word lists by a fixed sum over the document, so one word more would rename snowflakes that people have saved and sent. Closed for good:

- the word lists and pools in `src/core/names.ts`, the `NAMING` table and the order of the draws in `src/core/naming.ts`;
- the number and order of the card's lines and of the bells.

The wording of a card's line can change, since the snowflake stores only which line is its own.

## Limits that only widen

`FORMAT_LIMITS` (sizes, stretches and depths) and `SHARE_LIMITS` can be raised, never lowered, and a weight in `WORK` can be lowered, never raised. The other way would refuse snowflakes that are out. What the tools offer is a table of its own and can change freely inside these limits.

## The engine rule

The engine is the code, its numbers and the exact version of `clipper2-ts`. `engineFor(version)` in `src/core/engine.ts` is the one place that turns a document's version into code.

- **An engine never changes what it makes.** A fix that would move one point of one paper is a new version beside it, not an edit.
- **A document keeps its version for good,** also when it is cut further. New sheets start with the newest.
- **An unknown version is refused, never guessed at.** A link from a newer release asks for a reload and stays in the address; for saved work the page says the same, and the work is left alone or copied aside.
- Anything that makes the engine faster and leaves the input of every library call as it was is free to change.

## What holds it in place

- `src/core/document.golden.test.ts`: papers, ids, names and link texts as they were first made.
- `src/core/codec.fixtures.ts`: links as they were sent. `npm run test:e2e:papers` opens them and compares papers in three browser engines with Node.
- `e2e/stored`: everything a release leaves on a device, opened again by `e2e/stored.spec.ts`; and the copies of everything saved that releases wrote, opened again by `src/state/copyFile.test.ts`.

A failure in one of these means snowflakes that people have would change or be lost. The code is mended, never the expected value.
