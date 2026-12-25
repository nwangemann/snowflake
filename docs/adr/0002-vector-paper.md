# 2. The paper is a vector polygon in one wedge

- Status: accepted
- Date: 2026-12-20

## Context

A paper snowflake is a sheet folded into a wedge, cut, and unfolded. The app has to show cuts crisply at any zoom, undo them without limit, unfold the result in 3D, export it as a drawing and share it in a link.

## Decision

- The paper is one polygon with holes, in the coordinates of a single wedge of the sheet (the center at the origin, the circumradius 1). The snowflake is that wedge drawn 2n times by the symmetries of a regular n-gon; it is never stored unfolded.
- Every cut is a polygon subtracted from the paper. After a cut, the piece that is largest once unfolded stays and the rest falls. Whether a piece is joined to its mirror images is read from how it touches the wedge's two fold lines, so the unfolded sheet is never built to decide it.
- Polygon booleans and offsets run on an integer grid (10⁶ units to the circumradius) with `clipper2-ts`, a TypeScript port of Clipper2 (Boost Software License).
- The symmetry order n is a parameter everywhere. The fold is a list of accordion folds whose sector counts multiply to 2n.
- Every layer of the folded stack is placed by rigid hinge rotations alone, about fold lines raised to the height of the stack they wrap. No layer is ever mirrored, and no solver is involved.

## Why

- Vector outlines stay sharp in the 3D view and export exactly as SVG; a list of small polygons is a short share link; and the model can be tested exactly.
- Integer booleans do not fail on the hard cases a snowflake produces all the time: cuts along a fold line, cuts through earlier cuts, strokes that cross themselves. Measured on 300 random cuts for each of six symmetry orders: no failures, about 4 ms a cut and 0.25 ms for the quick form used while a stroke is being drawn.
- Clipper2 also offsets polygons, which the clean-up after each cut needs (removing hairline bridges, healing slits) and which the simpler boolean libraries lack.

## Alternatives

- A raster mask with outlines traced from it: simple booleans, but soft edges under zoom and in 3D, large documents, and no exact export.
- Reusing a general origami fold engine: it answers which layer lies over which after any fold. Here the fold is fixed and symmetric, so the answer is known in advance.

## Consequences

- Clean-up limits are part of the model: paper narrower than 0.006 of the sheet's radius is removed, and gaps narrower than 0.003 close.
- A cut that removes a whole fold line leaves the sheet in n or 2n separate pieces. The model reports this rather than preventing it.
