# 4. The points dial shows a view, not the document

- Status: accepted
- Date: 2026-12-21

## Context

The card of an open snowflake offers the same cuts folded to 4, 5, 6, 8 or 12 points. Each order is a different document (`warpDocument`), with its own name and number. The store has one `history`, the paper the visitor is cutting; autosave writes it 300 ms after any change, the shelf keeps it when it is unfolded, and every cutting action edits it. A warp cannot be undone by warping back: stamps shrunk for a narrow wedge stay small, and divided strokes stay divided.

## Decision

- The order on show is held in its own store field, `variant`, beside `history`. It is a replayed history like any other, but nothing that saves, keeps or cuts reads it. It exists only while the visitor's own flake is open, and every action that leaves or replaces that flake clears it in the same update.
- The stage and the card show `variant ?? history`. The card's name, number, link, pictures, drawing and print template follow what is shown.
- Every order is warped from the flake's own document, never from another order.
- One action, Keep this one, makes the order on show the work: `history` takes the variant and the history it replaces is held for Undo, as a replaced sheet is. The kept flake also goes on the shelf, where the first one already is, having been unfolded.
- Undo puts the first paper back as the work. It does not take the kept flake off the shelf.
- An order whose document fails its check or its replay, comes apart more than the flake's own, or leaves next to nothing of the sheet is not offered for that flake.
- A flake opened from the shelf or from a link has no dial. Its card is a fixed, short list of actions, and the visitor's own paper is held aside while it shows.

## Why

- Dialling is looking. If the dialled document were the history, the next autosave would write it over the paper the visitor cut, and dialling back could not restore it.
- With the view outside the history, the rule "what is saved is what was cut" needs no exception: only a press on Keep this one changes the work, and that press can be undone.
- Keeping makes the flake the work, not only a shelf entry, so that what the card shows after the press is what Keep cutting folds up. The paper it replaces is never lost: it was unfolded, so it is on the shelf, and Undo brings it back for as long as the kept one is untouched.
- Leaving the kept flake on the shelf after Undo means no path through the dial deletes anything from the shelf.

## Consequences

- Code that acts on the open flake must choose between `history` (the work) and `variant ?? history` (what is seen). The card and the conductor are the only readers of the second.
- The four other orders are replayed while More is open, which costs a replay each (the same work as opening the flake) in slices that leave the page responsive.
- Dialling from a kept flake starts from the kept document, so going back to the first order by the dial does not give the first flake; Undo does.
