// A spatial hash for collisions and snapping (#41): part boxes (snap.js partBox, LDraw units) are
// filed under the grid cells of their footprint on the X-Z plane, so the parts near a place are
// found without looking at every part of the model. Pure, tested in node.

export const CELL = 80; // LDU: four studs

const cells = (box, size) => {
  const out = [];
  const x0 = Math.floor(box.min.x / size);
  const x1 = Math.floor((box.max.x - 1e-6) / size);
  const z0 = Math.floor(box.min.z / size);
  const z1 = Math.floor((box.max.z - 1e-6) / size);
  for (let x = x0; x <= x1; x += 1) for (let z = z0; z <= z1; z += 1) out.push(`${x},${z}`);
  return out;
};

export class SpatialHash {
  constructor(size = CELL) {
    this.size = size;
    this._cells = new Map(); // "x,z" -> Set of ids
    this._boxes = new Map(); // id -> { box, keys }
  }

  get count() {
    return this._boxes.size;
  }

  /** Files or re-files a part's box. */
  set(id, box) {
    this.delete(id);
    const keys = cells(box, this.size);
    for (const key of keys) {
      if (!this._cells.has(key)) this._cells.set(key, new Set());
      this._cells.get(key).add(id);
    }
    this._boxes.set(id, { box, keys });
  }

  delete(id) {
    const entry = this._boxes.get(id);
    if (!entry) return;
    for (const key of entry.keys) {
      const set = this._cells.get(key);
      set.delete(id);
      if (!set.size) this._cells.delete(key);
    }
    this._boxes.delete(id);
  }

  clear() {
    this._cells.clear();
    this._boxes.clear();
  }

  box(id) {
    return this._boxes.get(id)?.box ?? null;
  }

  /** The ids whose footprint shares a cell with `box` (all heights), without those in `skip`. */
  near(box, skip = new Set()) {
    const found = new Set();
    for (const key of cells(box, this.size)) {
      for (const id of this._cells.get(key) ?? []) if (!skip.has(id)) found.add(id);
    }
    return [...found];
  }

  /** The boxes of near(). */
  boxesNear(box, skip) {
    return this.near(box, skip).map((id) => this._boxes.get(id).box);
  }
}
