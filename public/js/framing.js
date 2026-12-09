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
