# 3. Scene: plain three.js, rendered on demand

- Status: accepted
- Date: 2026-12-20

## Context

The paper is cut in 2D and shown in 3D: the folded stack while cutting, and every layer swinging open in the reveal. Phones are the main target. The sibling projects draw their scenes with React Three Fiber, which redraws every frame and routes the scene through React. Here most of the time nothing moves: the person is looking at a still wedge between cuts. The stack is up to 24 thin layers of the same shape, a paper thickness apart, which is where depth fighting and bad triangles would show first.

## Decision

- The scene is plain three.js, driven imperatively from one `Stage` class that React mounts once and calls methods on. No React Three Fiber, no drei.
- The stage renders on demand: a change calls `invalidate()`, which draws one frame at the next animation frame. Animations keep the loop alive only while they run. Idle, nothing is drawn.
- The WebGL canvas is transparent and sits over a 2D canvas that paints the backdrop, so the backdrop costs nothing per frame and the 3D scene holds only the paper, its shadow and the lights.
- The paper is drawn as two instanced meshes, faces and cut-edge walls, with one instance per layer placed by the core's fold matrices. Geometry is rebuilt only when the paper changes; the fold changes only instance matrices.
- Outlines with holes are triangulated with `earcut` (Mapbox, ISC license, a few kilobytes).
- The camera's near and far planes are set from its height above the paper, so depth precision is spent on the thin stack.

## Why

- Rendering on demand saves a phone's battery and keeps the page cool while the person thinks; a still paper needs no frames.
- One imperative class keeps every per-frame step out of React and lets one timeline drive the camera, the folds and the lights together.
- Instancing draws the whole stack in two draw calls whatever the order, and the fold matrices come straight from the tested core.
- earcut is small, fast, handles holes, and has no dependencies. three.js carries a copy of it internally but exposes it only through `ShapeUtils`, which takes arrays of `Vector2`; calling earcut directly on the paper's flat coordinates avoids building those on every cut.

## Alternatives

- React Three Fiber, as in the sibling projects: familiar, but it draws every frame by default and adds a reconciler for a scene of a few objects.
- One mesh per layer: simpler, but 2n draw calls and 2n copies of the geometry.
- three.js's `ShapeGeometry`: would need the rings converted to `Shape` and `Path` objects on every cut, for the same triangulation underneath.

## Consequences

- Everything that changes what is on screen must call `invalidate()`, or the change shows only at the next frame something else asks for.
- The stage owns its three.js objects and must dispose of them when the app unmounts.
