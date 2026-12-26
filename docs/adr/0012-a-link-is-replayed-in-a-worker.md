# 12. A link is replayed in a worker

- Status: accepted
- Date: 2026-12-26

## Context

A shared snowflake is replayed from its list of cuts as the page opens. On the page that was done in slices, with a turn for the page between two cuts and an end after 6 s. Neither works inside one cut, and a link can be made on purpose whose last cut alone takes many seconds (the known limit in ADR 0007): on a phone the page stood still for 5 to 25 s. The weight of a link does not show it, and making the engine faster on such papers moved papers that people can make.

Reading a link can be long as well. 399 smooth lines of 3,000 points each fit in one (39,000 characters at most, weight 3,195 of 4,000), and decoding, checking and weighing them on the page held a slowed one for up to 3.9 s, and copying the document to a worker for up to 1.8 s more.

## Decision

- The core has no DOM, so `state/replay.worker.ts` reads the link and replays the document as they are, with the same codec and the same engine. No paper, weight, refusal, link or name depends on where it was done.
- The page sends the text of the link. It hears that the link is refused, and why, or that it is sound; then come the cuts, `OPEN_REPLAY.partCuts` (8) to a message, since the page unpacks a message in one go and a link can hold a million points. A page that is open when a link is put in its address asks only whether the link is sound.
- The paper after every cut comes in one message. One message keeps two equal neighbors the same object, by which the history tells a cut that changed nothing. Copying the papers of the heaviest known links takes 4 to 17 ms.
- The page holds the clock. `OPEN_REPLAY.abandonMs` (6 s) counts from when the worker says that the link is sound, and then the page ends the worker, in the middle of a cut if need be. The link is then too detailed to open, as before. Reading the link has as long again, counted from when the worker says that it runs.
- Where no worker starts (none in the browser, its file is missing after a release, `OPEN_REPLAY.startMs` has passed), the link is read on the page and replayed there in slices, as before. Once a worker has said that it runs, its failure is final: the link may be the cause, and must not get a second try on the page.
- While a link opens, the page shows the folded sheet without its controls (mode `opening`), and no action of the store changes the paper.

- Everything else is still replayed on the page in slices: the visitor's saved work, a saved snowflake that is opened, the picture of a folded paper and the other numbers of points on the dial. These hold only what was cut on this device, since a shared snowflake never becomes the visitor's work, and no cut made by hand is known to take long.

## Consequences

- On a page slowed to a fourth of a laptop's speed, the longest hold while one of the slow links of ADR 0007 opens is 0.7 s, which is the page's own start, against 5 to 25 s.
- With the link of 399 long lines no hold on the slowed page is longer than its own start, 0.7 to 1.2 s on a busy laptop. For that the page also reads a document only once for its id and its name (`core/naming.ts`): it did so six times as the snowflake came, 1.2 s in all.
- More links open: the worker is not slowed by the page, and one that takes less than 6 s is shown.
- The worker is a file of its own, about 139 kB before compression, fetched only when a link is opened. It holds a second copy of the core and the polygon library.
- In a browser where no worker starts, such a link still holds the page.
- A dense paper of one's own takes turns with the page. With the densest ripples, dashes, half-minute scribbles and up to three sets of decorations, the longest hold on a page slowed to a fourth of a laptop's speed was 1.4 s as the page opened, 1.3 s for a saved snowflake and 0.7 s for the dial. All the orders of the dial together took up to 8 s there, in short holds while the open snowflake is on show.

## Rejected

- **A worker for the visitor's own work too.** A worker starts in 10 to 45 ms, so time does not speak against it. But own work may never be given up, so every failure of a worker, a silent one too, would need a way back to the page, to cure holds of about a second.
- **Weighing or thinning what makes such a cut slow.** ADR 0007 has what was tried: it moved papers and refused links that hands can make.
- **Keeping the worker for the next replay.** A visit opens one link.
- **Packing the papers into one array of numbers.** The plain copy is quick enough, and packing would lose what a point carries besides its place.
