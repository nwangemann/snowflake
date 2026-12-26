# 12. A link is replayed in a worker

- Status: accepted
- Date: 2026-12-26

## Context

A shared snowflake is replayed from its list of cuts as the page opens. On the page that was done in slices, with a turn for the page between two cuts and an end after 6 s. Neither works inside one cut, and a link can be made on purpose whose last cut alone takes many seconds (the known limit in ADR 0007): on a phone the page stood still for 5 to 25 s. The weight of a link does not show it, and making the engine faster on such papers moved papers that people can make.

## Decision

- The core has no DOM, so `state/replay.worker.ts` replays the document as it is, with the same engine. No paper, weight, link or name depends on where it was replayed.
- The page sends the document and gets the paper after every cut in one message. One message keeps two equal neighbors the same object, by which the history tells a cut that changed nothing. Copying the papers of the heaviest known links takes 4 to 17 ms.
- The page holds the clock. `OPEN_REPLAY.abandonMs` (6 s) counts from when the worker says that it runs, and then the page ends the worker, in the middle of a cut if need be. The link is then too detailed to open, as before.
- Where no worker starts (none in the browser, its file is missing after a release, `OPEN_REPLAY.startMs` has passed), the link is replayed on the page in slices, as before. Once a worker has said that it runs, its failure is final: the document may be the cause, and must not get a second try on the page.
- While a link opens, the page shows the folded sheet without its controls (mode `opening`), and no action of the store changes the paper.

## Consequences

- On a page slowed to a fourth of a laptop's speed, the longest hold while one of the slow links of ADR 0007 opens is 0.7 s, which is the page's own start, against 5 to 25 s.
- More links open: the worker is not slowed by the page, and one that takes less than 6 s is shown.
- The worker is a file of its own, about 129 kB before compression, fetched only when a link is opened. It holds a second copy of the core and the polygon library.
- In a browser where no worker starts, such a link still holds the page.

## Rejected

- **Weighing or thinning what makes such a cut slow.** ADR 0007 has what was tried: it moved papers and refused links that hands can make.
- **Keeping the worker for the next replay.** A visit opens one link.
- **Packing the papers into one array of numbers.** The plain copy is quick enough, and packing would lose what a point carries besides its place.
