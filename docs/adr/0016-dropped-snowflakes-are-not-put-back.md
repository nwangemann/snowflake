# 16. Snowflakes that the browser has dropped are not put back

- Status: accepted
- Date: 2026-12-27

## Context

On a device that is full to the last byte Chromium can delete a site's whole IndexedDB database, also when something else was writing. localStorage stays. An open page still has the saved snowflakes in memory, and writing them back works, since the lost database has freed its room. It was built that way and taken out again before a release.

## Decision

An open page puts nothing back. The README and the features say that a full device can lose what is saved, and to keep a copy elsewhere. After a copy that storage refused, the menu says that nothing here has changed only when that was read back; otherwise it says that what was saved may be gone. That reading writes nothing.

## Why

- **An emptied database and a cleared one cannot be told apart reliably.** Marks in localStorage look like the difference, since clearing a site's data usually takes both. But WebKit's clearing by time ("the last hour") judges the two apart: the database goes, older marks stay, and no `storage` event comes. The page then brought back what the visitor had cleared.
- **With two tabs an older record can take the place of a newer one.** A tab that had read a paper folded put it back so, though another had unfolded it since, and the snowflake lost its number.
- **New work was lost that is otherwise kept.** The first new record hides the loss, so new records had to wait until the old ones were back. On a disk with room for the new ones only, both were gone in the end.

Work that a visitor cleared must stay gone, and that weighs more than a loss on a full device that a copy guards against.

## Consequences

- A loss on a full device is final without a copy. Open a copy (ADR 0013) is the way back, and it is the visitor who asks for it.
- Anything that would write from memory into a database found empty meets the same three problems.
