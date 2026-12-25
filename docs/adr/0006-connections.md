# 0006. Connections (pins, axles, holes, hinges) come from LDraw data where present, else from a curated table; stud snapping stays as it is

Date: 2026-12-08 · Status: accepted

## Context

Studs are found from a part's bounding box (snap.js). Technic pins, axles and holes and hinges need to
know where on a part a connection is and in which direction it runs (#45). The official LDraw library
has no connection data as such; LDCad adds it in a separate "shadow" library (`0 !LDCAD SNAP_*` lines),
which most libraries do not contain. Technic holes, though, are built from a few primitives.

## Decision

- Connectors are read from the part's LDraw file and its sub-parts: `connhole.dat` and `beamhole.dat`
  (a hole through 20 LDU, centred on the primitive, along its Y axis), `peghole.dat` (one end of a
  hole; two ends on a line are one hole) and `0 !LDCAD SNAP_CYL` lines where a file has them.
- A part whose file gives none uses a small table in `connections.js`: Technic pins 3673 and 2780,
  axles 2 to 8, Technic plates 2 x 4 and 2 x 8 with holes, hinge brick 1 x 2 base 3937 and top 3938.
  The numbers were read from these parts' files in the LDraw parts library (CC BY 4.0); the file says
  how. Male connectors in the primitives (`connect.dat`, `confric*.dat`, `axleend*.dat`) are not used:
  their direction differs between primitives and a wrong guess would put pins in back to front.
- Snapping tries connections first, only against parts in nearby cells of the spatial hash and only
  for connectors close to the pointer's ray; then the stud rules apply unchanged. A connected part may
  overlap the part it connects to.

## Consequences

- Parts the table does not know and whose files have no hole primitives snap by studs only.
- Turns stay quarter turns about the vertical axis: a connection is made only when such a turn lines
  the axes up (horizontal holes with horizontal pins, vertical with vertical).
- Bricks and plates cost nothing extra: they have no connectors, so the connection search is skipped.

## Addendum 2026-12-10: doors and windows in frames (#153)

- Doors, window panes, shutters, sashes, glass and garage doors hang in frames through "pivot"
  connectors from a table (`PIVOTS`), one per hinge line: the part's hinge line and the frame's pair of
  pin holes, with the direction into the frame's opening and the side the door opens to. The official
  files have no hole primitives for most of these; the numbers were read from the part files (CC BY,
  listed in docs/SOURCES.md). A door only fits facing into its frame, so the hinge side nearer the
  pointer decides the turn.
- A part may carry `swing: 45`: another 45° about the vertical axis, so a door can stand half open.
  It is written as the part's LDraw matrix and read back from it; other matrices are still reported.
  *Turn* swings a door in its frame (closed, 45°, 90°, closed) instead of turning it.
- A part that needs a frame (`needsFrame`) cannot be placed without one: it would float or tilt.
- Hinged parts get their exact box: their origin is the hinge, not their middle.
- Turning about a horizontal axis (a sash tilting, a garage door swinging up) is not modelled: those
  sit closed in their frame. Roller doors have no pins and are not in the table.

## Addendum 2026-12-10: wheels (#160)

- Wheel holder pins (`wpin*.dat`, from the base to the tip along -Y of the primitive), notched wheel
  hubs (`wpinhole.dat`, `wpinhol2.dat`) and the axle hole surfaces (`axlehole.dat`, `axlehol4..7.dat`,
  `axl2hole.dat`, `axl3hole.dat`, `axl4hole.dat`) are read from the files. The edge, perimeter and
  tooth-edge primitives axles are drawn with (`axlehol2/3/8/9`) are not holes and are left out, so
  axles get no holes.
- Rims without a hub primitive, the tyre-on-rim pairs with their radii, and train wheels on bogies come
  from tables (sources in docs/SOURCES.md). Tyres and train wheels have a direction (`toward`): they go
  on facing the same way as their rim or seat, not just with the axes in line.
- Parts held by these connections count as held in the stability check (`jointsOf`), never as weak.
- Not done: the kids' palette pairing a wheel with its tyre in one step; rims on wheel pins pick the
  side by the user's turn, not by the rim's shape.

## Addendum 2026-12-25: male pins, axles and gears from primitives (#168)

- The male primitives turned out to share one direction rule after all (read from the primitives
  themselves in the library's `p/` folder): every `connect*.dat` and `confric*.dat` is 20 LDU of pin from
  its collar along its own -Y; `axleend20.dat` is 20 LDU of axle the same way; the end faces of an axle
  (`axleend.dat`, `axleend2.dat`) point into it, so two that face each other on one line bound an axle.
  These are read now; the curated pins and axles stay for parts whose files use none of them (axles with
  a stop 87083 and the towball axle 2736 have one end face only and are in the table).
- Gears are read from their teeth (`toothN.dat`, one per tooth of an N-tooth gear): the middle of the
  teeth and the axis they turn about. Gears do not hold each other; `meshes()` finds the ones that mesh
  (parallel axes in one plane, (teeth1 + teeth2) / 32 studs apart).
