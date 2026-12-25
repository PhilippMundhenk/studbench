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
    this._extent = null; // the cells in use { x0, x1, z0, z1 }, worked out again after a change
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
    this._extent = null;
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
    this._extent = null;
  }

  clear() {
    this._cells.clear();
    this._boxes.clear();
    this._extent = null;
  }

  /** The cells in use, as cell numbers { x0, x1, z0, z1 }, or null when there are none. */
  extent() {
    if (!this._extent && this._cells.size) {
      const e = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      for (const key of this._cells.keys()) {
        const [x, z] = key.split(',').map(Number);
        e.x0 = Math.min(e.x0, x); e.x1 = Math.max(e.x1, x);
        e.z0 = Math.min(e.z0, z); e.z1 = Math.max(e.z1, z);
      }
      this._extent = e;
    }
    return this._extent;
  }

  /**
   * The ids along a ray (#174): the parts filed in the cells the ray crosses on the X-Z plane (and in
   * the `reach` cells around each, for parts that stick out of their footprint), nearest cells first.
   * `origin` and `dir` are LDraw points; only the cells in use are walked, so a pick looks at the few
   * parts on its way, not at every part of the model.
   */
  alongRay(origin, dir, reach = 1) {
    const e = this.extent();
    if (!e) return [];
    const s = this.size;
    const lo = { x: (e.x0 - reach) * s, z: (e.z0 - reach) * s };
    const hi = { x: (e.x1 + 1 + reach) * s, z: (e.z1 + 1 + reach) * s };
    // where the ray is over the cells in use (slabs on X and Z)
    let enter = 0;
    let exit = Infinity;
    for (const axis of ['x', 'z']) {
      if (Math.abs(dir[axis]) < 1e-9) {
        if (origin[axis] < lo[axis] || origin[axis] > hi[axis]) return [];
        continue;
      }
      const a = (lo[axis] - origin[axis]) / dir[axis];
      const b = (hi[axis] - origin[axis]) / dir[axis];
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    if (enter > exit) return [];
    const found = new Set();
    const visit = (cx, cz) => {
      for (let x = cx - reach; x <= cx + reach; x += 1) {
        for (let z = cz - reach; z <= cz + reach; z += 1) for (const id of this._cells.get(`${x},${z}`) ?? []) found.add(id);
      }
    };
    const start = { x: origin.x + dir.x * enter, z: origin.z + dir.z * enter };
    const last = { x: Math.floor(hi.x / s) - 1, z: Math.floor(hi.z / s) - 1 };
    const first = { x: Math.floor(lo.x / s), z: Math.floor(lo.z / s) };
    const cell = { x: Math.min(last.x, Math.max(first.x, Math.floor(start.x / s))), z: Math.min(last.z, Math.max(first.z, Math.floor(start.z / s))) };
    // a grid walk (Amanatides and Woo): from cell to cell along the ray until it leaves the cells in use
    const step = {};
    const next = {};
    const delta = {};
    for (const axis of ['x', 'z']) {
      step[axis] = Math.sign(dir[axis]);
      const edge = (cell[axis] + (step[axis] > 0 ? 1 : 0)) * s;
      next[axis] = step[axis] ? enter + (edge - start[axis]) / dir[axis] : Infinity;
      delta[axis] = step[axis] ? s / Math.abs(dir[axis]) : Infinity;
    }
    for (;;) {
      visit(cell.x, cell.z);
      const axis = next.x < next.z ? 'x' : 'z';
      if (!Number.isFinite(next[axis]) || next[axis] > exit) break;
      cell[axis] += step[axis];
      if (cell[axis] < first[axis] || cell[axis] > last[axis]) break;
      next[axis] += delta[axis];
    }
    return [...found];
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
