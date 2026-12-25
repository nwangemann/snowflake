# 8. Names lean toward the cuts

- Status: accepted
- Date: 2026-12-24

## Context

A flake's name is read from its document, so the same flake has the same name on every device and in every link. Drawn from two lists by a hash alone, it was pleasant and had nothing to do with the flake: a sheet of hearts and a sheet of stars were named alike. A name that describes the flake ("Heart Beads") would be a label, not a name, and two flakes made the same way would share it.

## Decision

- **A name may hint, and never says.** Each kind of thing a flake is made with has a small pool of words that belong near it (`src/core/names.ts`): hearts lean toward "Tender" and "Locket". No pool holds the word for its own kind.
- **Chance decides how much.** One name in four takes nothing from a pool, six in ten take one word, the rest take two. What a person chose (a stamp, a motif, a decoration, scissors alone) weighs three times what the sheet or the count gave.
- **Only the list of cuts is read.** Leanings are whole-number facts of the document: which stamp was used most, how many cuts, how many points. The paper is never asked. What a cut leaves is geometry, and a value beside a threshold could fall either way on another device, which would give one link two names.
- **The name has its own hash.** Each choice is drawn in a fixed order from a third hash, stirred once more for each draw. The id, the number, the card's line and the bell come from the first two and do not move when the names do.
- **The two words never share a root.** When both begin with the same four letters ("Candlelit Candle"), the next noun in the list is taken.
- **The stored name is not trusted.** A saved flake's name is worked out from its document when it is read, so the shelf and the card always agree.

## Consequences

- The word lists, the pools, the `NAMING` table and the order of the draws are a file format from the first publication. Adding, moving or respelling a word renames flakes people have saved and shared.
- A new stamp, motif or decoration gets its pool in the change that adds it, or never. Rays have none: a flake with rays is named by the rest of what it is made of.
- The card's lines and the bells are picked by a remainder of the list's length, so those two lists keep their length and order as well.
- The longest name the lists can make sets the room a name needs on the card, on the shelf and in the saved pictures.
