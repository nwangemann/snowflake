# 14. A copy is merged into what is here, and replaces nothing

- Status: accepted
- Date: 2026-12-27

## Context

A copy of everything saved ([ADR 0013](0013-a-copy-is-one-file.md)) is opened on a new phone, on a second device that has snowflakes of its own, or on the device it was made on, which has gone on since. It may be opened twice, in two tabs, or on a device that is nearly full. Whatever is saved there must be as good afterward as before.

Two devices number their snowflakes apart, so both have a 5th. A paper can be on the table on one side and saved on the other, and one document can have different undone cuts in the two places.

## Decision

- **What is here stays.** Nothing is deleted. A snowflake that is here keeps its cuts, undone cuts, number, date and picture. What is missing is added, with an operation of the database that cannot write over a record.
- **One transaction** holds all of it, the numbers too: either everything is in, or nothing has changed. A thousand snowflakes of 4,000 points (136 MB) go into one in 0.5 s in Chromium, 1.2 in WebKit and 1.5 in Firefox. The writes are made one after another: Firefox, asked for many at once, still carries out some of them after storage has run full and the transaction was undone.
- **A folded paper that was unfolded on the other device becomes that snowflake,** with the date from there and the undone cuts from here, as when it is unfolded here. It is the one change to what a record is.
- **Undone cuts that the record here lacks come in as a paper of their own,** folded, with the next of them made again. The record is not given them, although that would be tidier: what is here stays as it was, and a tab with a release from before this one takes the record of the paper on its table away without looking for undone cuts it does not know.
- **The paper on the copy's table comes in as a folded paper,** never on the table. Where the same paper is on the table here already, it is not saved a second time. A table whose every cut was undone does not count as having it: such a sheet is not put away when another takes its place, so the copy's paper is saved folded, and the table is saved before the merge reads it, so an Undo of a moment ago counts.
- **What is saved after a merge looks again.** A merge puts records on the shelf of papers that are on a table, perhaps in another tab. So whatever puts a paper away, brings one back or takes a record away compares undone cuts as well as the paper, in the transaction that writes. A paper put away over its own record gives it the undone cuts it lacks. Where the two went different ways, the second gets a record of its own. That one is looked for only after every record that goes has gone, so a record about to be deleted never counts as the place where a cut is kept, and one that another tab may still write over loses that mark.
- **A paper that another tab is still cutting** and that the copy has too is no longer that tab's to write over.
- **Numbers.** A snowflake keeps its number unless another here has it; then it gets the next one after the highest given on either device, the oldest first. On an empty device every number is as it was, gaps too. An order kept from the points dial follows the snowflake it is an order of, and names none where that one is not in the copy.
- **A deleted snowflake that is brought back** after a copy opened in another tab gave its number to another gets the next number. The one that has the number keeps it: it may have been seen and shared by then. The number is looked up as the snowflake is written, so the order of the tabs does not matter. In the tab that deleted it, a merge leaves the number free for it.
- **Pictures are drawn afterward in a worker,** one at a time, and one that takes too long is stopped. A copy has no limit of work, so a document can take minutes to replay.

## Consequences

- Opening the same file again changes nothing.
- "Your 5th snowflake" on one device can be the 12th on another.
- Opening an old copy on its own device brings back papers that were deleted or cut further since, as papers beside the newer ones.
- An order kept from the dial names its snowflake by number, so after such a return the orders of the one brought back show the number of the other.
- A record here that is damaged keeps its place, and the same paper from the copy is counted as not brought in.
- A picture drawn from a document is flat, without the shading at the cut edges. Side by side in the menu the two are alike.

## Rejected

- **The newer of two records wins.** The dates are of the first unfolding and say nothing of which has more in it.
- **Numbering everything again by date.** The number is part of a snowflake, and people know theirs.
- **Asking which to keep.** Keeping both costs one press on Delete.
- **Many small transactions.** A copy that stops half way would leave numbers given and orders without their snowflake.
- **Drawing the pictures on the stage.** It would take the paper off the table, and one heavy cut would hold the page.
