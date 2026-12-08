// The parts and colours offered for building: common bricks and plates (the MVP's snapping
// handles these) and the common LDraw colours, by name.

export const PARTS = Object.freeze([
  { part: '3005.dat', name: 'Brick 1 x 1' },
  { part: '3004.dat', name: 'Brick 1 x 2' },
  { part: '3622.dat', name: 'Brick 1 x 3' },
  { part: '3010.dat', name: 'Brick 1 x 4' },
  { part: '3003.dat', name: 'Brick 2 x 2' },
  { part: '3002.dat', name: 'Brick 2 x 3' },
  { part: '3001.dat', name: 'Brick 2 x 4' },
  { part: '3024.dat', name: 'Plate 1 x 1' },
  { part: '3023.dat', name: 'Plate 1 x 2' },
  { part: '3623.dat', name: 'Plate 1 x 3' },
  { part: '3710.dat', name: 'Plate 1 x 4' },
  { part: '3022.dat', name: 'Plate 2 x 2' },
  { part: '3021.dat', name: 'Plate 2 x 3' },
  { part: '3020.dat', name: 'Plate 2 x 4' },
  { part: '3795.dat', name: 'Plate 2 x 6' },
  { part: '3034.dat', name: 'Plate 2 x 8' },
]);

export const COLOURS = Object.freeze([
  { code: 4, name: 'Red' },
  { code: 1, name: 'Blue' },
  { code: 14, name: 'Yellow' },
  { code: 2, name: 'Green' },
  { code: 15, name: 'White' },
  { code: 0, name: 'Black' },
  { code: 71, name: 'Light Bluish Grey' },
  { code: 72, name: 'Dark Bluish Grey' },
  { code: 70, name: 'Reddish Brown' },
  { code: 19, name: 'Tan' },
  { code: 25, name: 'Orange' },
  { code: 27, name: 'Lime' },
]);

/** "Brick 2 x 4" for a known part, else the file name without .dat. */
export function partName(part) {
  return PARTS.find((p) => p.part === part)?.name ?? part.replace(/\.dat$/, '');
}

/** "Red" for a known colour, else "Colour 123". */
export function colourName(code) {
  return COLOURS.find((c) => c.code === code)?.name ?? `Colour ${code}`;
}
