# 0003. Large models: parts are drawn as instances per part and colour, the library is cached in IndexedDB, collisions use a spatial hash

Date: 2026-12-08 · Status: accepted

## Context

Until 0.1, every placed part was its own three.js group from LDrawLoader (a mesh, edge lines,
conditional lines), so a model of n parts cost about 3n draw calls per frame. After every change
the parts list, the selection frame and the picture were redrawn, so opening a file of n parts drew
the scene n times. Collisions and snapping compared a part with every other part. Every page load
fetched each used part and primitive from the server again, with several lookups per file
(`parts/`, `p/`, `models/`, lower case). Models from LeoCAD or Studio with thousands of parts were
not usable.

## Decision

- **Instancing per part and colour** (`instances.js`). Every piece of a loaded part becomes one
  `InstancedMesh` (faces) or one `LineSegments` with an `InstancedBufferGeometry` (edge lines,
  conditional lines) shared by all copies of that part in that colour. The line materials are
  copies with `USE_INSTANCING`; the conditional line shader gets `instanceMatrix` in its four
  `modelViewMatrix * vec4(...)` terms. Each placed part keeps a light proxy (an empty group with an
  invisible box of the part's size) that carries its place, turn and visibility for picking, the
  selection frame, the stability frames and framing; the instance takes its matrix from the proxy.
- **One refresh per burst of changes.** The parts list, the selection frame and the picture follow
  the model once per task (`setTimeout` 0), not once per change.
- **Spatial hash** (`spatial.js`). Part boxes are filed in 80 LDU cells on the X-Z plane; placing,
  moving, turning, mirroring, pasting and kids-mode auto-snap compare only with parts in nearby cells.
- **Parts library cache in IndexedDB** (`part-cache.js`). Every file read from the server's library,
  and every place where a file is not, is kept in the database `studbench-parts`, for one library
  version (a hash of `LDConfig.ldr` and its ETag; cyrb53, not SHA-256, since #95: `crypto.subtle`
  is missing over plain http); a new library empties it. A library opened
  from `complete.zip` is already in the browser and is not cached again. Without IndexedDB the
  cache lives in memory only; offline (the version check gets no answer) the kept cache is used as
  it is. The service worker's network-first copy of the parts (#42) is for working offline; this
  cache is read first, so a page opened again does not wait for the network at all.
- **Benchmark in CI** (`npm run bench`, job "Benchmark with a 5,000-part model"): a synthetic model
  of 5,000 bricks and plates in six colours, measured in the page on SwiftShader (software WebGL,
  so absolute times are slow; the comparison is what counts).

## Measurements

The same benchmark before (main with #63 and the benchmark only) and after this change, CI runner,
Chromium with SwiftShader:

| Measure (5,000 parts) | Before | After |
| --- | --- | --- |
| draw the model | 332,666 ms | 187 ms |
| one frame | 18.6 ms | 2.4 ms |
| draw calls per frame | 3,202 | 38 |
| move a part by a key | 23 ms | 0.2 ms |
| ghost follows the pointer | 23.8 ms | 4.5 ms |
| open the page again until drawn | 262,719 ms | 2,304 ms |
| parts library requests then (all) | 24 | 12 |
| of these for the model's parts | (not counted) | 0 |

The remaining requests on a second visit are `LDConfig.ldr` (read and checked for its version) and
the palette's pictures of parts the fixture library does not have. Times vary between CI runs by
up to a factor of two (other runs of the same code: 210 and 354 ms to draw, 3.8 and 4.4 ms per
frame, 0.4 and 0.5 ms per key, 7.2 and 10.7 ms for the ghost, 4.0 s to open again); the draw calls
do not vary.

## Consequences

- Draw calls grow with the kinds of parts and colours in a model, not with its size; a frame of
  5,000 parts costs about what 40 separate parts cost before.
- The scene graph no longer holds the parts' geometry. Code that needs a part's shape uses the
  proxy (bounds, picking) or the library (`loadPart`); picking hits the part's box, which is close
  enough for bricks and plates and ignores stud gaps.
- Hiding a part (while it is dragged) writes a zero matrix for its instance.
- The browser keeps the used library files; for a large model this is a few MB of IndexedDB. A
  library update on the server changes the ETag and empties the cache.
- Picking still tests every proxy's bounding sphere; a model far beyond 5,000 parts may want the
  spatial hash for rays too.
