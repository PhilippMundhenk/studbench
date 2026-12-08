// LDraw units and the coordinate system. LDraw's Y axis points down (-Y is up) and the model is
// right-handed with Z towards the viewer; three.js has +Y up. The scene turns the model root by
// 180° around X, so a point (x, y, z) in LDraw is (x, -y, -z) in three.js. Pure functions only.

/** Distance between two studs, in LDraw units (LDU). */
export const STUD = 20;
/** Height of a plate without studs. */
export const PLATE = 8;
/** Height of a brick without studs (three plates). */
export const BRICK = 24;
/** Height of a stud above the top face. */
export const STUD_HEIGHT = 4;
/** Radius of a stud. */
export const STUD_RADIUS = 6;
/** Size of the baseplate in studs (square). */
export const BASEPLATE_STUDS = 32;

/** LDraw point to three.js point. */
export function ldrawToThree({ x, y, z }) {
  return { x, y: -y || 0, z: -z || 0 };
}

/** three.js point to LDraw point (the same turn; it is its own inverse). */
export function threeToLdraw({ x, y, z }) {
  return ldrawToThree({ x, y, z });
}

/** Studs to LDU. */
export function studsToLdu(studs) {
  return studs * STUD;
}

/**
 * Centres of the studs of a plate that is `width` x `depth` studs, centred on the origin, in LDraw
 * coordinates on the plane y = 0 (the plate's top face). Row by row along X, then along Z.
 */
export function studCentres(width, depth) {
  const centres = [];
  for (let row = 0; row < depth; row += 1) {
    for (let col = 0; col < width; col += 1) {
      centres.push({
        x: (col - (width - 1) / 2) * STUD,
        y: 0,
        z: (row - (depth - 1) / 2) * STUD,
      });
    }
  }
  return centres;
}
