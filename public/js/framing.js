// Where the camera goes to show the whole model (#63). Pure: boxes and points are plain objects in
// three.js coordinates (+Y up), so this is tested in node and scene.js only measures the model.

/** True when a box has no volume to show (no parts, or Box3's "empty" infinities). */
export function isEmptyBox(box) {
  return !box || ['x', 'y', 'z'].some((a) => !Number.isFinite(box.min[a]) || !Number.isFinite(box.max[a]) || box.min[a] > box.max[a]);
}

/**
 * The camera for a box: it looks at the box's centre from `direction` (the home view's direction),
 * far enough that the box's bounding sphere fits the narrower of the two fields of view with a
 * margin. `fov` is the vertical field of view in degrees, `aspect` width / height; the distance
 * stays within [minDistance, maxDistance]. Returns { target, position } or null for an empty box.
 */
export function frameBox(box, { fov, aspect, direction, margin = 1.2, minDistance = 0, maxDistance = Infinity }) {
  if (isEmptyBox(box)) return null;
  const centre = {};
  let radius = 0;
  for (const a of ['x', 'y', 'z']) {
    centre[a] = (box.min[a] + box.max[a]) / 2;
    radius += ((box.max[a] - box.min[a]) / 2) ** 2;
  }
  radius = Math.sqrt(radius);
  centre.y = Math.max(0, centre.y); // never look below the ground
  const vertical = (fov * Math.PI) / 180;
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * aspect);
  const half = Math.min(vertical, horizontal) / 2;
  const distance = Math.min(maxDistance, Math.max(minDistance, (radius * margin) / Math.sin(half)));
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const position = {};
  for (const a of ['x', 'y', 'z']) position[a] = centre[a] + (direction[a] / length) * distance;
  return { target: centre, position };
}

export const MIN_STUD_PX = 32; // #136: on a touch screen a stud (a 1 x 1 plate) is at least this big after framing

/**
 * The furthest the camera may be from what it looks at so that `size` LDU there (a stud: 20) are at
 * least `px` px on a view `height` px tall with a vertical field of view of `fov` degrees.
 */
export function closeEnough({ height, fov, size = 20, px = MIN_STUD_PX }) {
  return (size * height) / (2 * px * Math.tan((fov * Math.PI) / 360));
}

export const FOLLOW_EDGE = 0.9; // #219: a part further out than this (in -1..1 of the view) makes the view follow

/**
 * True when one of `points` (projected into the view: x, y in -1..1, z > 1 behind the camera) lies
 * outside `edge` of the view: the model has grown out of it, or a part went down near its edge (#219).
 */
export const outOfView = (points, edge = FOLLOW_EDGE) => points.some((p) => p.z > 1 || Math.abs(p.x) > edge || Math.abs(p.y) > edge);

/**
 * Where the view goes to follow the build (#219), keeping the angle it looks from: { target, distance }.
 * `fit` is frameBox() for the whole model from the current direction; `focus` the middle of the part that
 * went down; `distance` the current distance; `max` the furthest it may go (on a touch screen the #136
 * rule that keeps a stud at 32 px). It never comes closer than it is (the model grows), it goes out as far
 * as the whole model needs and `max` allows; when the model does not fit it heads for the part (the caller moves only as far as needed).
 */
export function followView({ fit, focus, distance, max }) {
  const needed = fit ? Math.hypot(fit.position.x - fit.target.x, fit.position.y - fit.target.y, fit.position.z - fit.target.z) : distance;
  const far = Math.max(max, distance); // a view already further out than `max` (zoomed out by hand) stays
  const fits = needed <= far + 1e-6;
  return { target: fits && fit ? fit.target : focus, distance: Math.max(distance, Math.min(max, needed)) };
}

export const ROOM_UP = 48; // LDU: two bricks above a part that went down stay in view, the next part and its sign (#241)

/**
 * The box the view follows after a part went down (#241), in LDraw axes (-Y up): the part's `box` with room
 * for what comes next, only where the build shows where it goes, so plain building on the plate frames as
 * before: `up` LDU above a part that stands on another (the next brick of a tower and the kids' sign over its
 * ghost) and, when the last two steps went the same way (`before` and `earlier`: the boxes of the two parts
 * placed before it), the part's own size further that way (the next brick of a row).
 */
export function roomAhead(box, before = null, earlier = null, up = ROOM_UP) {
  const out = { min: { ...box.min }, max: { ...box.max } };
  if (box.max.y < -0.5) out.min.y -= up; // it stands on a part, not on the plate
  if (!before || !earlier) return out;
  const mid = (b, a) => (b.min[a] + b.max[a]) / 2;
  const step = (from, to) => {
    const [dx, dz] = [mid(to, 'x') - mid(from, 'x'), mid(to, 'z') - mid(from, 'z')];
    if (Math.max(Math.abs(dx), Math.abs(dz)) < 1) return null;
    return Math.abs(dx) >= Math.abs(dz) ? { a: 'x', sign: Math.sign(dx) } : { a: 'z', sign: Math.sign(dz) };
  };
  const last = step(before, box);
  const prior = step(earlier, before);
  if (!last || !prior || last.a !== prior.a || last.sign !== prior.sign) return out;
  const size = box.max[last.a] - box.min[last.a];
  if (last.sign > 0) out.max[last.a] += size;
  else out.min[last.a] -= size;
  return out;
}
