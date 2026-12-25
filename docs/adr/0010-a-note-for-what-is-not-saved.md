# 10. What is not saved yet is noted in localStorage

- Status: accepted
- Date: 2026-12-25

## Context

The paper on the table is saved to IndexedDB 300 ms after a change, and at once as the page closes. The second of these never worked: in Chromium, WebKit and Firefox alike, an IndexedDB write begun in `pagehide` does not land. A cut followed at once by a reload, a link, Back or closing the tab was gone, and so was a paper that had just been replaced by a new sheet.

A write to `localStorage` is made before the call returns, and the next page finds it. Two things it cannot do. Chromium closes a page whose thread is busy without telling it, so no write made in `pagehide` is certain. And when the whole browser is ended, Chromium and Firefox lose what `localStorage` was given in the last moments, while an IndexedDB write that has completed is kept.

## Decision

- **A page writes a note of what is not saved** (`src/state/unsaved.ts`): the paper on the table with its undone cuts, and the papers on their way to the saved snowflakes. It does so at every change, and again as it is hidden and as it closes. A note longer than `NOTE_NOW_CHARS` is written only at the last two.
- **IndexedDB is still where everything is kept.** The note goes as soon as the database holds what is in it. As a page is hidden, the save is begun at once as well, for a phone that ends it a moment later.
- **A note says what its paper was cut from.** The next page puts the paper on the table only if the saved work is still that. If something else has been saved since, or another tab was the one that saves, the paper goes among the saved snowflakes, folded. If the saved work holds it already, the note is dropped. So an old note is never laid over newer work.
- **The page that left a note may still be there.** A tab opened within the 300 ms reads the note of the one beside it. So before the paper of a note is saved over work that was read without the lock, that work is put among the saved snowflakes, unless it is there, the paper holds it or the note says that it was deleted. And a note is only taken away while it is still the one that was read.
- **Every page has a key of its own** (`snowflake.unsaved.` and the page's name), so tabs do not write over each other. A note that cannot be read is left where it is.

The start of the key and the fields of a note are frozen in the same way as the database's (ADR 0009): a new field is optional.

## Consequences

- A cut survives an instant reload, link, Back and closing of the tab in all three engines, and a page or app that is ended after it was hidden.
- What can still be lost: the last cut, if the whole browser crashes in the 300 ms before the save with the page never hidden; and the picture, not the paper, of a snowflake brought back by Undo at the moment the page closes.
- Making a cut costs about a hundredth more time. A page that opens reads the note's keys and no more, unless there is one.

## Rejected

- **Saving to IndexedDB with no wait.** It takes some tens of milliseconds, so an instant reload would still beat it, and every step of a held Undo would be a transaction.
- **Keeping the work in localStorage alone.** It holds 5 MB, no pictures, and is lost when the browser is ended.
- **Asking "Leave the page?"** A question at every reload, for a wait of 300 ms.
