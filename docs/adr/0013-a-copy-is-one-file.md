# 13. A copy of everything saved is one JSON file

- Status: accepted
- Date: 2026-12-27

## Context

What a visitor makes is kept in one browser on one device. Clearing the browser loses it, and a new phone starts empty. There is no server and no account, so the only way to keep or move it is a file the visitor holds.

Such a file is a format for good. It lies in somebody's folder for years and is then opened by whatever release is out, with nobody to ask where it came from. It also comes from outside: it can be cut short, edited or not a copy at all.

Some of what is saved cannot be reached in the app. Work that could not be read or shown was put aside in the database (`rescue`, `rescue-2`, `rescue-3`), and only a file can take it off the device.

## Decision

- **One JSON file**, with a kind and a version of its own. `state/copyFile.ts` turns what the database holds into text and back, as pure functions. [File format](../file-format.md) has every field.
- **It holds all of it:** the snowflakes and folded papers, the paper on the table, the work put aside and the highest number given. The highest number is there because a deleted snowflake's number is never given again.
- **Documents are written as they are saved**, and read through the check that saved work goes through. A link's limits are not applied: a snowflake too large for a link must come back all the same.
- **Only what cannot be worked out is stored.** Pictures, ids, names and catalog numbers come from the document.
- **What cannot be read is carried as it is stored**, in a list of its own. The page that opens the file tries it again, so a paper of a later release reaches a later release even by way of an older page. What it cannot read either is counted and never stored.
- **One bad record costs nothing but itself.** It is passed over and counted.
- **No cut goes without a word.** A paper whose undone cuts cannot all be read comes in with those that can still be redone, and is counted and named as incomplete. Undone cuts that the shelf has no place for, because their paper is an empty sheet or is there already with others, come in as that paper with the next of them made again: undoing it gives the paper as it was.
- **A file the browser cannot read is not called damaged.** Somebody told so might delete their only copy. The file is read in parts of 32 MB, because WebKit refuses to read one held in memory in one go from somewhat over 100 MB.
- **A later version of the file is refused as later**, not as broken. Newer documents inside a file of this version need no new version: they are records that cannot be read here.
- **Numbers that could harm the shelf are bounded** on reading. The next number is the highest plus one, so one absurd number would leave none to give.
- **The size is bounded** at 200 MB and 50,000 records, for writing and reading alike. A thousand snowflakes of 4,000 points each make 138 MB, and a laptop reads them in one and a half to two and a half seconds.

## Consequences

- A copy of ordinary snowflakes is small: about 1 kB for each. Reading takes about half a millisecond for each in Chromium, however small it is, mostly for its name: 10,000 of them hold the page for some 4.5 seconds.
- Somebody who opens a copy sees squares without pictures until these are drawn again.
- Work that was put aside because it made the page fail comes back as a folded paper, never to the table. Its picture is drawn in a worker, which can fail without the page; taking it up may fail again.
- Work put aside can come back with one cut more made than it had, and that cut undoes.
- An incomplete paper that is stored stays incomplete, but when a later release opens the same file, its missing undone cuts come in as a paper of their own (ADR 0014).
- A document in a copy can take long to replay, since no weight is refused. A copy is a file somebody chose to open, not a link they were sent, and refusing by weight would refuse people's own work.
- Every later release reads version 1 of the file, and the limits can only be raised.
- Settings are not in the copy. They are few, and belong to the device.

## Rejected

- **Pictures in the file.** They are nearly all of what a device holds, some 30 times the cuts, and can be drawn again.
- **Documents packed as links.** The file would be smaller, but only a link's limits are proven for that form, and a person could no longer look into the file.
- **A dump of the database.** Its form would tie the file to the database's, and anything stored by mistake would travel.
- **Leaving out what cannot be read.** The visitor would believe that everything is in the file.
- **A folded paper without cuts on the shelf,** for work with every cut undone. It would have the id of an empty sheet, and the next empty sheet on the table would take it away.
- **Compressing it.** An ordinary copy is small already, and a plain file can still be read by hand if everything else fails.
