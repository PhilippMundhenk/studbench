// Stud snapping and collisions for bricks and plates, in LDraw units and axes (-Y up). Pure.
// A part's size: { w, d, h } = studs along X, studs along Z, body height in LDU (24 brick, 8 plate).
// Studs sit on a 20 LDU grid; the baseplate's studs are at odd multiples of 10, so a part with an
// odd number of studs along an axis has its centre on a stud, an even one between two studs.
import { BASEPLATE_STUDS, STUD } from './coords.js';
import { t } from './i18n.js';
import { normalizeRotation } from './model.js';

const EPSILON = 0.5;
// the model's baseplate (#96): parts must stay on it; without one they may stand anywhere on the ground
// within GROUND studs of the centre
export const GROUND = 160;
let plate = { width: BASEPLATE_STUDS, depth: BASEPLATE_STUDS, none: false };
/** Sets the baseplate the rules check against: { width, depth, none }. */
export function setPlate(next) {
  plate = { width: next.width, depth: next.depth, none: !!next.none };
}
export const currentPlate = () => ({ ...plate });

/** A part's size from its bounding box in LDraw coordinates (studs on top are above y = 0). */
export function sizeFromBox(box) {
  return {
    w: Math.max(1, Math.round((box.max.x - box.min.x) / STUD)),
    d: Math.max(1, Math.round((box.max.z - box.min.z) / STUD)),
    h: Math.max(1, Math.round(box.max.y)),
  };
}

/** The footprint in studs after a number of quarter turns. */
export function footprint(size, rotation) {
  return normalizeRotation(rotation) % 2 ? { w: size.d, d: size.w } : { w: size.w, d: size.d };
}

function snapAxis(value, studs) {
  const offset = (studs % 2) * (STUD / 2);
  return Math.round((value - offset) / STUD) * STUD + offset + 0; // + 0 turns -0 into 0
}

/** The nearest grid position for the centre of a footprint. */
export function snapCentre(x, z, size, rotation) {
  const f = footprint(size, rotation);
  return { x: snapAxis(x, f.w), z: snapAxis(z, f.d) };
}

/** The box a part fills: { min, max } in LDraw coordinates (body only, without studs). */
export function partBox(size, position, rotation) {
  const f = footprint(size, rotation);
  return {
    min: { x: position.x - (f.w * STUD) / 2, y: position.y, z: position.z - (f.d * STUD) / 2 },
    max: { x: position.x + (f.w * STUD) / 2, y: position.y + size.h, z: position.z + (f.d * STUD) / 2 },
  };
}

/** True when two boxes share volume (touching faces do not count). */
export function overlaps(a, b) {
  return ['x', 'y', 'z'].every((axis) => a.min[axis] < b.max[axis] - EPSILON && b.min[axis] < a.max[axis] - EPSILON);
}

export function insideBaseplate(box) {
  const hx = ((plate.none ? GROUND : plate.width) * STUD) / 2;
  const hz = ((plate.none ? GROUND : plate.depth) * STUD) / 2;
  return box.min.x >= -hx - EPSILON && box.max.x <= hx + EPSILON
    && box.min.z >= -hz - EPSILON && box.max.z <= hz + EPSILON;
}

/**
 * Where a part goes when it is put at (x, z) on a surface at height `surface` (LDraw y of the top
 * face it stands on: 0 for the baseplate, a part's position.y for its top), and whether it may:
 * { position, box, valid, reason }. `others` are the boxes of the parts already there.
 */
export function placement({ x, z, surface = 0 }, size, rotation, others = []) {
  const centre = snapCentre(x, z, size, rotation);
  const position = { x: centre.x, y: surface - size.h, z: centre.z };
  const box = partBox(size, position, rotation);
  let reason = '';
  if (!insideBaseplate(box)) reason = t('snap.outside_baseplate');
  else if (others.some((other) => overlaps(box, other))) reason = t('snap.overlaps');
  return { position, box, valid: reason === '', reason };
}

/** The same part moved by whole studs (dx, dz), with the same checks as placement. */
export function moveBy(position, dx, dz, size, rotation, others = []) {
  return placement({ x: position.x + dx * STUD, z: position.z + dz * STUD, surface: position.y + size.h }, size, rotation, others);
}
