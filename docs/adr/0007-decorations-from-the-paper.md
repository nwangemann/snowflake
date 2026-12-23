# 7. Decorations are worked out from the paper

- Status: accepted
- Date: 2026-12-23

## Context

A decoration is fine work no one could cut with scissors: a row of small holes set in from the rim, a frame round every window. It has to follow the flake's real outline, meet itself cleanly across every fold, and stay the same decoration when the paper under it is replayed on another device or dialled to another number of points.

The paper is one wedge of the flake. Two of the wedge's sides are fold lines, and a fold line is not an edge of the snowflake: on the open flake there is paper on both sides of it. A decoration measured from the wedge's own outline would run a border up both folds and break at each of them.

## Decision

- **A decoration is worked out from the paper as it is.** What is kept of it is what was asked for, never the holes it made; the holes are a pure function of the fold plan, the paper before it and the numbers in `DECOR` (`src/core/decor.ts`), and are worked out again wherever the paper is rebuilt.
- **True edges are read from what is not paper.** The wedge's surroundings, out past any sheet, less the paper are the voids. A void that reaches past the sheet is the outside, and its edge is the flake's outer outline: the rim. Every other void unfolds into a hole: a window. A void meets only its own mirror images across a fold, so the split made in one wedge holds for the whole flake. A notch cut into the rim belongs to the outside, which an edge-by-edge reading of the paper's outline cannot tell from a window's edge.
- **A contour is the edge of the voids grown by a depth**, with round corners. The voids are laid beside their two mirror images before they are grown, so the grown shape is what it would be on the open flake and the fold lines never appear in its outline: there is no fold edge to take out and no seam to close. The outline is then cut off at the two fold lines as open lines.
- **Near the centre every wedge counts.** A point of a wedge two or more away is no nearer than its distance from the centre times the sine of the wedge angle, so the part of the voids inside depth over that sine (0.27 of the sheet at 12 points for a depth of 0.07) is laid in all the other wedges too. Without it a contour round a hole at the centre would be right at 6 points and wrong at 12.
- **A contour takes no notice of the paper under it.** It is cut off at the fold lines and nowhere else: a rim contour runs on over a window that stands nearer the rim than the depth, and a window's contour runs on past the rim. Every stretch therefore closes inside the wedge or runs from fold to fold, and on the open flake every contour is a closed ring. Whether a place on it has paper to cut is asked of each unit when it is placed.
- **Where a decoration goes** is one of `rim` (the outside's contour), `windows` (the windows') or `all` (both voids grown together, so the two contours merge where they meet).
- **The numbers are file format.** The arc tolerance of the round corners (0.0004), how far the surroundings reach (1.5), the disc that gathers the voids near the centre (24 sides, 5% wider than the reach it needs) and the shortest stretch kept (0.002) all move the contours, and a contour's length decides how many units fit on it. They are fixed for every caller, with no coarser setting for a preview.

## Why

- Storing the request keeps a decoration one small cut, one undo step, and something that can follow the flake to another number of points by being worked out again there. Stored holes would fit one paper only.
- Growing the voids gives the rim and window split, the clean meeting at a fold and the round inner corners from one operation the polygon library already does on the integer grid. Offsetting the paper inward and then removing the parts of the outline that lie on a fold needs a tolerance for "on a fold" and leaves ends to join.
- Leaving a contour whole makes a row's spacing a property of the ring: the count is fitted to one closed length, and a place that has no paper is simply not cut. A contour clipped to the paper would break into pieces whose ends fall off the folds, each needing its own rule for how a row starts and stops.
- A coarser arc was tried as a cheaper setting for previews and changed how many units a row held, so a preview drawn with it would show a different decoration from the one cut.

## Consequences

- On eight papers (six at 6 points, two at 12; made by hand and by Surprise, plain, round and pointed sheets, up to 20 cuts) the contours for each where, at two or three depths each, lie within 0.0005 of the same contours worked out on the whole unfolded flake, every stretch ends on a fold line or closes, and every one closes into a ring on the open flake. A contour turns a corner at a fold only where the flake's own outline has one there.
- Two contours that touch within the grid's rounding may come out as one ring or two. The wedge decides once and all its images agree, which working on the unfolded flake does not guarantee.
- The contours cost two polygon offsets a paper and where: about 0.2 ms for the rim and 2 ms for windows on a 20-cut paper.
- A stretch comes in the polygon library's order and direction, and a closed one starts where the library began it. Anything placed along a contour has to choose its own starting point.
