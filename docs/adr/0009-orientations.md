# 0009. A part's orientation is a turn about the vertical axis times one of six tilts

Date: 2026-12-25 · Status: accepted

## Context

Parts turned only by quarter turns about the vertical axis (`rotation` 0 to 3), plus `swing` 45 for a
half open door (#153). Side studs, hinges at an angle, clips on bars and ball joints need parts on their
side or upside down (#164, epic #171). LDraw stores any 3 x 3 matrix per part line; files from other
programs often contain such parts, which Studbench left out when opening them.

## Decision

- A placed part keeps `rotation` (quarter turns about Y) and `swing` and gets an optional `tilt`, 0 to 5:
  0 upright, 1 upside down (a half turn about X), 2 to 5 on its side, its top towards -z, rolled 0 to 3
  quarter turns about its own vertical axis first. Its matrix is `R_Y(rotation * 90 + swing) * TILT[tilt]`
  (`model.js` `rotationMatrix`). These are all 24 axis-aligned orientations, each written once: the
  vertical axis fixes "up" and "down", and the four horizontal "ups" are one turn about Y apart, so a
  part on its side needs only the four rolls.
- Reading LDraw: a matrix that is one of the 24 orientations (also half turned by 45 degrees about Y) is
  kept as it is (`turnOf`); others are left out with a reason, as before.
- *Tip over* (the Tools menu, key `T`) turns the part a quarter about the model's X axis, its top to the front;
  four bring it back. Together with *Turn* every orientation is two buttons away. A selected part keeps
  its bottom where it was. Kids mode keeps the one *Turn*.
- Boxes: a tilted part's box is its upright box turned by the tilt (`snap.js` `orientedSize`), then by
  the turn as before, so collisions, snapping to the grid and the baseplate check work unchanged.
- Studs: a part on its side or upside down has no studs on top and no stud holes underneath, so it
  holds nothing by studs and stands on nothing (the stability check counts it only through connections).
  Side studs (#166) will connect such parts.
- Mirroring uses the mirrored matrix `S M S` (S = diag(-1, 1, 1)), which is again one of the
  orientations.
- Angles that are not quarter turns, for hinges and turntables (#165), will be one more optional field:
  an angle in fixed steps about the part's connection axis, applied after the tilt. Until then such
  parts keep their upright pose.

## Addendum 2026-12-25: hinge and turntable angles (#165)

- `swing` may be any step of 7.5 degrees below 90 (15 and 22.5 are both steps), so a part on a
  turntable or a swivel hinge turns about the vertical axis in steps; the door's 45 is one of them.
- `bend` (a step of 7.5, -180 to 180) bends a hinge part about its own X axis, or its Z axis with
  `bendAxis` 'z', before the tilt and the turn: `R_Y(rotation * 90 + swing) * TILT[tilt] * R_bend`.
  The joint's place stays put: the part's position follows from the joint.
- Reading LDraw: after the quarter turns, every step of turn and bend is tried; a matrix that is none
  of them is still left out. A bent part is not tipped over, and it holds nothing by studs.

## Consequences

- Models from other programs with parts on their side open completely.
- Connections (pins, doors, wheels, figures) are found only for upright parts for now; a tilted part
  snaps by its box.
- The MCP server keeps upright parts; it reads and writes `tilt` through the same model files.
