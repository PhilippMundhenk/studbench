// Snap and target feedback while aiming (#214): which studs a part will cover, the haptic ticks as the
// landing changes, and the arc that shows a hinge's, door's or turntable's angle. Pure; the editor draws
// them (glowing discs on the covered studs, a ring at a connection point, see-through parts in front of a
// hidden landing, the angle sign next to the part).
import { holeColumns } from './snap.js';

export const TICK = 8; // ms: a new stud under the part
export const DOUBLE_TICK = [8, 60, 8]; // it connects (a pin, a hinge, a door in its frame)
export const BUZZ = 40; // it cannot go there
export const XRAY_MS = 1500; // a finger held still this long sees through the part under it (a quick look at the aim does not)

/**
 * The studs a part standing at `position` (turned `rotation`) covers, in model coordinates: its stud
 * holes that sit on a stud of what is below. `below` is { ground } (the baseplate: every hole is on a
 * stud) or { studs: [{ x, z }] } (the studs of the parts right under it).
 */
export function coveredStuds(position, size, rotation, below) {
  const c = holeColumns(size, rotation);
  const out = [];
  for (const hx of c.x) {
    for (const hz of c.z) {
      const at = { x: Math.round((position.x + hx) * 1000) / 1000 + 0, z: Math.round((position.z + hz) * 1000) / 1000 + 0 };
      if (below.ground || below.studs?.some((s) => Math.abs(s.x - at.x) < 0.5 && Math.abs(s.z - at.z) < 0.5)) out.push(at);
    }
  }
  return out;
}

/** A landing as a key: the same key is the same place, turn and verdict. */
export const landingKey = (r) => (r ? `${r.position.x} ${r.position.y} ${r.position.z} ${r.rotation ?? ''} ${r.swing ?? ''} ${r.valid}` : '');

/**
 * What a finger feels when the landing changes from `before` to `now` (results, or null): a tick on a new
 * place, a double tick when it connects, a buzz when it turns red; nothing when it stayed the same (or
 * stays red).
 */
export function feel(before, now) {
  if (!now || landingKey(before) === landingKey(now)) return null;
  if (!now.valid) return before && !before.valid ? null : BUZZ;
  return now.connected ? DOUBLE_TICK : TICK;
}

/**
 * The arc of an angle sign, an SVG path in a 40 × 40 box: from straight up (0°) round by `degrees`
 * (a swivel all the way round, a hinge or a door ±90°). A full turn is a circle.
 */
export function arcPath(degrees, r = 15) {
  const a = Math.max(-359.9, Math.min(359.9, degrees));
  const end = (a * Math.PI) / 180;
  const x = 20 + r * Math.sin(end);
  const y = 20 - r * Math.cos(end);
  const large = Math.abs(a) > 180 ? 1 : 0;
  const sweep = a >= 0 ? 1 : 0;
  const round = (n) => Math.round(n * 100) / 100;
  return `M20 20 L20 ${20 - r} A${r} ${r} 0 ${large} ${sweep} ${round(x)} ${round(y)} Z`;
}

/** An angle as people say it: one decimal at most, never -0. */
export const angleText = (degrees) => `${Math.round(degrees * 10) / 10 + 0}°`;
