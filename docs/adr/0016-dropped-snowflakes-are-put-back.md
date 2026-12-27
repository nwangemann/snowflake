# 16. Dropped snowflakes are put back

- Status: accepted
- Date: 2026-12-27

## Context

On a device that is full to the last byte Chromium can delete a site's whole IndexedDB database, also when another program or page was the one writing. localStorage stays. An open page has every saved snowflake in memory by then, and one merge of them succeeds, since the lost database has freed its room. But an empty database is also what a visitor leaves who clears the site's data, or deletes in another tab, and that must stay as they left it.

## Decision

The page puts its last whole reading back when all of this holds, and otherwise does nothing:

- It had read a highest number above 0, and storage now has no number and no record. Deleting by hand leaves the number.
- The localStorage marks of a first cut and a first unfold, as they were at that reading, are there still and were not set anew. Clearing the site's data takes them.
- It is so at two looks about a second apart. A read that fails is no answer.

Tabs tell each other what they delete, and deleting and putting back never run at once. A page kept for Back and Forward forgets what it knew, and so does a browser without Web Locks or `BroadcastChannel`. Nothing new is stored.

## Consequences

- Not put back: papers put aside after a failure, folded papers where no snowflake was ever numbered, undone cuts only a later release can read, everything on a device where nothing was ever cut or unfolded (its snowflakes came with a copy), and everything when the page is closed first.
- A device that stays full can lose the database again.
- Only the IndexedDB part of the site's data being deleted, as developer tools can do, looks like a drop, and is undone by an open page.
- A tab that still runs a release from before this one tells nobody what it deletes.
- Every new record costs one short read before it is written.
