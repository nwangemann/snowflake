# 6. Surprise composes

- Status: accepted
- Date: 2026-12-22

## Context

Surprise makes one random cut a tap. Its first chooser placed a candidate anywhere on the paper, let any of twelve stamps follow any other, and capped a cut at 12% of the paper that was left. Measured over thirty seeded runs of 24 taps, that left a median of 29.5% of the sheet (22% at worst), took up to 11.5% of the sheet in one tap, let 4.8% fall loose beyond what was drawn, shrank the flake to 0.71 of its size, removed the whole rim on most sheets, and put nine different stamp shapes on a sheet. Twenty taps gave a chewed skeleton, not a snowflake.

A run of taps should read as one design: every tap random, but each one working in the quietest part of the paper, in a way not just used, and none taking a large part away.

## Decision

- **The chooser stays a pure function** of the fold plan, the paper, a random source and the document. It keeps no state between taps. Its answer is an ordinary cut source, committed like any other cut, or the reason there is none.
- **A calm map aims every cut.** About 240 fixed sample points cover the wedge. A point's room is its distance to the nearest outline, scaled down near the last two cuts of any tool. Targets are drawn from the calmest third of the points, weighted by room squared. Each kind of cut is built at a target and sized to the room there: it reaches over at most 0.7 of it and stays the narrowest bridge away from the edges round it.
- **The guards are shares of the starting sheet**, not of the paper left, and a round or pointed sheet is measured against itself. One cut takes 0.4% to 6% of the sheet; at most 1.5% falls loose beyond what was drawn; half the sheet always stays, and under 60% only cuts of at most 2.5% are made; the flake keeps 0.9 of its reach and 35% of its rim; it is never looser than before; and no bridge under 0.02 is left beside the cut. The bridge is measured three ways: the cut against the outline beside it, the shortest stretch of paper crossing a fold line, and the narrowest neck between a cut edge and a fold line, where the paper meets its own mirror image. A paper the visitor has already cut past the reach, the rim or a bridge is only kept from getting worse.
- **A sheet keeps to a palette** of two stamps and one pattern motif. The palette is read from the document on every tap: the first two stamps and the first motif cut on the sheet, whoever cut them, and what the sheet does not have yet is drawn from a seed hashed from its first cut. Nothing about the palette is stored.
- **Novelty is read from the document too.** Each stored cut is read back as one of Surprise's five kinds. The kind of the sheet's last cut is not offered next; a kind's weight is its base weight divided by one plus how many the sheet has; the palette stamp not cut last goes first, at least a quarter larger or smaller than its last use where the room allows.
- **Candidates are scored, not taken first come.** Up to ten candidates are built over up to three targets. Each is cut without the neck and slit clean-up, the guards drop what they refuse, and the rest are scored: 0.4 for how well the cut uses the calmest room, 0.3 for novelty, 0.3 for how evenly the cut edges would then lie over three bands from centre to rim. One of the best three is drawn evenly, then cut in full and judged again before it is returned.
- **Time is the caller's.** Given a clock, the chooser builds no candidate after 24 ms and takes the best it has. Without one it builds all ten, so the same random source always gives the same cut.

## Why

- Reading the palette, the kinds and the last sizes from the document means Undo, Redo, a reload and a share link all agree about a sheet's style with no new field, and a stamp or motif the visitor chose becomes part of the palette without any bookkeeping. The same reasoning made a starting shape the document's first cut.
- Shares of the starting sheet make every guard mean the same thing on the first tap and the twentieth. A cap on the paper left shrinks with the paper, so it never stops.
- The bridge guard runs before a candidate is cut and the size guards before the expensive measures, so a refused candidate costs little: a choice on a paper with twenty cuts takes about 8 ms when it finds a cut and about 1 ms when it finds none.
- Comparing candidates on a quick cut and confirming only the winner in full keeps the guards exact for the cut that is made while paying for one full cut, not ten.
- Drawing evenly from the best three keeps Surprise a surprise: the scorer steers, it does not decide.

## Consequences

- The same seeded runs now leave a median of 75.8% of the sheet after 24 taps (64.1% at worst), take at most 5.8% in one tap, let at most 0.4% fall loose, keep the reach above 0.9 and the rim above 36%, show two stamp shapes and one motif a sheet, never repeat a kind twice running, and have a cut edge in every third of the wedge by the eighth tap.
- Surprise stops by itself. As the calm room shrinks, cuts sized to it fall under the least share and a tap finds nothing; on the seeded runs that first happens between the eleventh and the twentieth tap, with 64% to 80% of the sheet left.
- Because the last cut's kind is never offered, a sheet where only that kind still fits takes no cut until something else is cut or undone.
- The palette cannot tell the visitor's stamps from Surprise's: the first two on the sheet are the palette. A visitor who stamps a third shape after that does not change it.
- A stamp's own shape can still leave thin paper inside its outline (a crescent's horns, a star's notches); the guards judge the paper beside a cut, not the cut's silhouette.
- Changing the order of `STAMP_IDS` or `MOTIFS`, or the palette's seed, changes which stamps a sheet with fewer than two stamps would be given next. Cuts already made are not affected.
