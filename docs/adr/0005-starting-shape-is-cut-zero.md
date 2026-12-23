# 5. A starting shape is the document's first cut

- Status: accepted
- Date: 2026-12-21

## Context

A new sheet can start plain, round or pointed. The document is a fold order and a list of cut sources; the share link, the saved work, the shelf, the print template, the warp to other orders and the replay all read exactly that. Much of the interface also asks whether the visitor has done anything to the sheet yet: the first-visit labels and words, the arrival cue, the snowfall of earlier snowflakes, whether replacing the sheet offers Undo, whether an unfolded sheet is kept on the shelf, whether the card offers sharing, the points dial and the twin. All of them used to ask "does the document have a cut".

## Decision

- A starting shape is cut 0 of the document: an ordinary closed scissors outline, made by `shapeSource(n, shape)` for the document's order. The document has no field for it.
- `startingShape(doc)` reads the shape back by comparing cut 0, on the quantising grid, with the outline made for the document's order. An outline for another order, or any other first cut, is a plain sheet with a cut on it.
- "Has the visitor cut this sheet" is one function, `hasUserCuts(history)`: a cut besides the starting shape. `hasWork(history)` adds undone cuts of the visitor's own. Nothing outside `core` counts cuts to answer either question.
- Undo stops at the shape (amended 2026-12-23; it used to take the shape off as the cut it is, and leave the plain sheet). The store's `undo` does nothing when the sheet holds no cut of the visitor's own, and the Undo control counts those cuts only, so it dims at the shape. The shape is still a cut in the document; only the interface's Undo leaves it alone, and `undo` in `core/history.ts` is unchanged. Straight after a sheet was replaced, with nothing cut on the new one, Undo brings the replaced sheet back as before.
- A new sheet keeps the starting shape of the sheet it replaces unless one is chosen: New snowflake on the open flake's card keeps it; the menu's switch stands at it until another shape is picked.
- The warp to another order does not bend a starting shape. It puts the new order's own outline of that shape in its place.

## Why

- With the shape as a cut, everything that reads a document works on a shaped sheet without knowing about shapes: a link made before or after this decision decodes the same way, and a round sheet replays to the identical paper on every device.
- A field would have been a second source of truth beside the cuts (a document saying "round" whose first cut was removed), and a change to the link format.
- Comparing on the quantising grid is exact: the outline is quantised when it is made, and the saved copy and the link store those same integers.
- Undo stops at the shape because the shape was chosen as the sheet, in the menu, and not made on it: a held Undo that ran on past the visitor's cuts changed the sheet they had picked, and nothing but Redo said how to get it back.
- A bent round outline is not a circle on another order (the rim is nearer the centre on one fold edge than the other), and the bent document would no longer read as a round sheet, so the kept flake would count its shape as a cut of the visitor's.

## Consequences

- Work saved before Undo stopped at the shape may hold a sheet whose shape was taken off (no cuts, the shape among the undone ones). It still loads; Redo puts the shape back, and Undo then stops there. Cut instead, it is a plain sheet from then on.
- Changing a shape's outline (the numbers in `SHAPES`) makes round and pointed sheets saved before the change read as plain sheets with one cut: they still replay to the same paper, but count as cut.
- A snowflake's name and number come from its document, so a round sheet and a plain sheet with the same cuts are different snowflakes.
- The print template draws the shape's outline as a cut line, since it is one.
