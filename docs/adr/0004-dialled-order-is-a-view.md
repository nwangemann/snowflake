# 4. The points dial shows a view, not the document

- Status: accepted
- Date: 2026-12-21

## Context

The card of an open snowflake offers the same cuts folded to 4, 5, 6, 8 or 12 points. Each order is a different document (`warpDocument`), with its own name and number. The store has one `history`, the paper the visitor is cutting; autosave writes it 300 ms after any change, the shelf keeps it when it is unfolded, and every cutting action edits it. A warp cannot be undone by warping back: stamps shrunk for a narrow wedge stay small, and divided strokes stay divided.

## Decision

- The order on show is held in its own store field, `variant`, beside `history`. It is a replayed history like any other, but nothing that saves, keeps or cuts reads it. It exists only while the visitor's own flake is open, and every action that leaves or replaces that flake clears it in the same update.
- The stage and the card show `variant ?? history`. The card's name, number, link, pictures, drawing and print template follow what is shown.
- Every order is warped from the flake's own document, never from another order.
- Save this one puts the order on show on the shelf, with its picture, as a flake of its own. It does not replace the work: `history` and the saved copy stay as they were, and the order stays on show.
- A kept order is added to the shelf and takes no entry's place (`keepBeside`). The shelf's carry-on rule, by which a flake unfolded again with more cuts takes the place of its own earlier entry, applies only to the paper being cut: a kept order is not entered in the session's list of flakes, so the same order kept again after another cut is a second flake beside the first.
- A kept order is cut the way any shelf flake is: opened from the shelf, then Keep cutting, which offers the displaced paper back.
- An order whose document fails its check or its replay, comes apart more than the flake's own, or leaves next to nothing of the sheet is not offered for that flake.
- A flake opened from the shelf or from a link has no dial. Its card is a fixed, short list of actions, and the visitor's own paper is held aside while it shows.

## Why

- Dialling is looking. If the dialled document were the history, the next autosave would write it over the paper the visitor cut, and dialling back could not restore it.
- With the view outside the history, the rule "what is saved is what was cut" needs no exception: nothing the dial does changes the work.
- Keeping adds to the shelf and replaces nothing, so it needs no Undo and cannot lose a paper. The one way a flake becomes the work stays the shelf's Keep cutting, which already offers the displaced paper back.
- No path through the dial deletes anything from the shelf.

## Consequences

- Code that acts on the open flake must choose between `history` (the work) and `variant ?? history` (what is seen). The card and the conductor are the only readers of the second.
- The four other orders are replayed while the card's group, Play with it, is open, which costs a replay each (the same work as opening the flake) in slices that leave the page responsive.
- After Save this one the card still shows the kept order, but Keep cutting folds up the paper as it was cut, not the kept order. (Amended below: the kept order is now the paper.)

## Amendment, 2026-12-23: a view until it is kept

The last consequence above was a fault in use: after Save this one the card showed one snowflake and Keep cutting folded another. The decision is amended in one point.

- Save this one still adds the order on show to the shelf beside the others (`keepBeside`), and then makes it the paper (`keepAsPaper`): `variant` becomes `history`, and `variant` and `orders` are cleared. Keep cutting folds the flake that is shown, and the dial goes on from the kept order, every other order being warped from it.
- The paper it takes the place of is offered back as after a new sheet: by the message in the cutting view ("Now cutting the 8-point one.") for eight seconds, and by Undo until the new paper is cut. That paper was unfolded, so it is on the shelf already; nothing is put away folded, and bringing it back puts nothing away either, because the kept order is saved too.
- The order becomes the paper whatever storage answers: it is in the work, which autosave writes. "Saved." is said only when storage has answered that it is on the shelf.
- A kept order still has no number of its own and shows that of the flake it was dialed from, whether or not storage took the save.

Everything else stands. Dialing is still looking: nothing reaches `history` until Save this one is pressed, and that press is the one deliberate act that says "this one". It is a second way for a flake to become the work, beside the shelf's Keep cutting, and it is undoable in the same way. No path through the dial deletes anything from the shelf.
