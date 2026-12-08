# 0005. Connections (pins, axles, holes, hinges) come from LDraw data where present, else from a curated table; stud snapping stays as it is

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
