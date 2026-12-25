// Auto-snap for kids mode (#37): a part that does not fit where the pointer is goes to the nearest
// place where it does, by whole studs, instead of showing red. Pure.
import { STUD } from './coords.js';
import { overlaps, placement } from './snap.js';

export const RADIUS = 4; // studs

/** placement(), or the nearest valid one (result.snapped is true); the invalid one when nothing near fits. */
export function nearestPlacement(target, size, rotation, others = []) {
  const first = placement(target, size, rotation, others);
  if (first.valid) return first;
  const offsets = [];
  for (let dx = -RADIUS; dx <= RADIUS; dx++) {
    for (let dz = -RADIUS; dz <= RADIUS; dz++) if (dx || dz) offsets.push([dx, dz]);
  }
  offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || a[0] - b[0] || a[1] - b[1]);
  for (const [dx, dz] of offsets) {
    const p = placement({ ...target, x: target.x + dx * STUD, z: target.z + dz * STUD }, size, rotation, others);
    if (p.valid) return { ...p, snapped: true };
  }
  // still nothing: on top of what is in the way
  let surface = target.surface;
  for (let level = 0; level < 3; level++) {
    // on top of something else: its studs are not known here, the box rule applies
    const { box } = placement({ ...target, surface, studs: undefined }, size, rotation, others);
    const blocking = others.filter((o) => overlaps(box, o));
    if (blocking.length === 0) break;
    surface = Math.min(...blocking.map((o) => o.min.y)); // -Y is up: the top of the highest one
    const p = placement({ ...target, surface, studs: undefined }, size, rotation, others);
    if (p.valid) return { ...p, snapped: true };
  }
  return first;
}
