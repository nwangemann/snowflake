# 6. Surprise composes

- Status: accepted
- Date: 2026-12-22

## Context

Surprise makes one random cut a tap. Its first chooser placed a candidate anywhere on the paper, let any of twelve stamps follow any other, and capped a cut at 12% of the paper that was left. Measured over thirty seeded runs of 24 taps, that left a median of 29.5% of the sheet (22% at worst), took up to 11.5% of the sheet in one tap, let 4.8% fall loose beyond what was drawn, shrank the flake to 0.71 of its size, removed the whole rim on most sheets, and put nine different stamp shapes on a sheet. Twenty taps gave a chewed skeleton, not a snowflake.

A run of taps should read as one design: every tap random, but each one working in the quietest part of the paper, in a way not just used, and none taking a large part away.

## Decision

- **The chooser stays a pure function** of the fold plan, the paper, a random source and the document. It keeps no state between taps. Its answer is an ordinary cut source, committed like any other cut, or the reason there is none.
- **A calm map aims every cut.** About 240 fixed sample points cover the wedge. A point's room is its distance to the nearest outline, scaled down near the last two cuts of any tool. Targets are drawn from the calmest third of the points, weighted by room squared. Each kind of cut is built at a target and sized to the room there: it reaches over at most 0.7 of it and stays the narrowest bridge away from the edges round it.
- **The guards are shares of the starting sheet**, not of the paper left, and a round or pointed sheet is measured against itself. One cut takes 0.4% to 6% of the sheet, the most narrowing along the sheet's arc; at most 1.5% falls loose beyond what was drawn; half the sheet always stays, and under 60% only cuts of at most 2.5% are made; the flake keeps 0.9 of its reach and 35% of its rim; it is never looser than before; and no bridge under 0.02 is left beside the cut. The bridge is measured four ways: the cut against the outline beside it, the cut's own holes against each other (a pattern patch is cut no denser than leaves the bridge between its holes), the shortest stretch of paper crossing a fold line, and the narrowest neck between a cut edge and a fold line, where the paper meets its own mirror image. A paper the visitor has already cut past the reach, the rim or a bridge is only kept from getting worse.
- **A sheet keeps to a palette** of two stamps and one pattern motif. The palette is read from the document on every tap: the first two stamps and the first motif cut on the sheet, whoever cut them, and what the sheet does not have yet is drawn from a seed hashed from its first cut. Nothing about the palette is stored.
- **Novelty is read from the document too.** Each stored cut is read back as one of Surprise's six kinds. The kind of the sheet's last cut is not offered next; a kind's weight is its weight at the sheet's stage divided by one plus how many the sheet has; the palette stamp not cut last goes first, at least a quarter larger or smaller than its last use where the room allows.
- **A sheet has an arc.** Its progress, 0 to 1, is the larger of the cuts on it over 9 (the visitor's own included) and the paper taken over 32% of the sheet. Three stages blend into each other over 0.15 of progress: Shape (to 0.4; notches, trims, edge stamps and large stamps; a cut takes 2% to 6%), Detail (to 0.75; smaller stamps, pattern patches and rows; 1% to 3%) and Adorn (small stamps, small patches and rows; 0.4% to 2%). A row is one of the sheet's latest stamps cut again at the same size one step beside itself, round the centre or along its ray. A stage's most is a guard; its least is a preference, so a smaller cut is taken when nothing of the stage's size fits. An adorning cut is cosmetic by rule: the reach and the rim stay as they are and nothing falls but the cut itself.
- **Candidates are scored, not taken first come.** Up to ten candidates are built over up to three targets. Each is cut without the neck and slit clean-up, the guards drop what they refuse, and the rest are scored: 0.4 for how well the cut uses the calmest room, 0.3 for novelty, 0.3 for how evenly the cut edges would then lie over three bands from centre to rim. One of the best three is drawn evenly, then cut in full and judged again before it is returned. When none passes, fresh targets are drawn twice more, and then every kind that fits is tried at the twelve points with the most room; if that finds nothing, the answer is that the sheet is ready.
- **Time is the caller's.** Given a clock, the chooser builds no candidate after 24 ms and takes the best it has. Without one it builds all ten, so the same random source always gives the same cut.

## Why

- Reading the palette, the kinds and the last sizes from the document means Undo, Redo, a reload and a share link all agree about a sheet's style with no new field, and a stamp or motif the visitor chose becomes part of the palette without any bookkeeping. The same reasoning made a starting shape the document's first cut.
- Shares of the starting sheet make every guard mean the same thing on the first tap and the twentieth. A cap on the paper left shrinks with the paper, so it never stops.
- The bridge guard runs before a candidate is cut and the size guards before the expensive measures, so a refused candidate costs little.
- Comparing candidates on a quick cut and confirming only the winner in full keeps the guards exact for the cut that is made while paying for one full cut, not ten.
- Drawing evenly from the best three keeps Surprise a surprise: the scorer steers, it does not decide.
- Progress counts every cut on the sheet, so a sheet the visitor has shaped by hand goes straight to adorning: Surprise finishes their design instead of cutting a second one into it.
- A tap that finds nothing after the sweep is answered as ready, not as bad luck. Cuts sized to the room and held a bridge apart fill a sheet long before the paper floor is near, and a visitor who is told to try again on a full sheet would tap for nothing.

## Consequences

- The same seeded runs now leave a median of 74.3% of the sheet after 24 taps (68.8% at worst), take at most 5.7% in one tap, let at most 0.6% fall loose, keep the whole reach and at least 54% of the rim, show two stamp shapes and one motif a sheet, and never repeat a kind twice running. The first four taps take a median of 2.8% of the sheet each, the next three 1.3%, and the rest 0.6%; from the eighth cut on nothing falls but the cut itself.
- Surprise stops by itself, and says so. As the calm room shrinks, cuts sized to it fall under the least share; on the seeded runs the first tap that cuts nothing comes between the sixteenth and the twenty-fourth, with 69% to 85% of the sheet left. The paper floor of one half is reached only on sheets the visitor has cut down first.
- About one stop in ten is followed by a later tap that does find a cut, since sizes and turns are still drawn at random after the sweep.
- Because the last cut's kind is never offered, a sheet where only that kind still fits is ready until something else is cut or undone.
- Surprise cuts five of the eight motifs. The holes of dashes, chevrons and ripples stand closer than the narrowest bridge at every density, so they are not drawn for a palette, and a sheet whose first pattern is one of them gets no patches from Surprise.
- Pattern patches are sparser than the pattern tool's densest setting and need more room than a stamp, so they are rare: about 3% of cuts.
- The palette cannot tell the visitor's stamps from Surprise's: the first two on the sheet are the palette. A visitor who stamps a third shape after that does not change it.
- A stamp's own shape can still leave thin paper inside its outline (a crescent's horns, a star's notches); the guards judge the paper beside a cut, not the cut's silhouette.
- A choice on a paper with twenty cuts takes about 11 ms when it finds a cut (19 ms at the 99th percentile) and about 2 ms when it finds none (14 ms at worst, the sweep).
- Changing the order of `STAMP_IDS` or `MOTIFS`, or the palette's seed, changes which stamps a sheet with fewer than two stamps would be given next. Cuts already made are not affected.
