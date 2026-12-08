// The model in memory: a flat list of placed parts. Pure (no three.js, no DOM), so saving (#11),
// undo (#12) and the parts list build on it and it is tested in node.
//
// A placed part: { id, part, colour, position: { x, y, z }, rotation }
//   part      LDraw file name in lower case, e.g. "3001.dat"
//   colour    LDraw colour code (integer), e.g. 4 = Red
//   position  of the part's origin (the top centre of a brick or plate) in LDraw units, LDraw axes
//             (-Y is up; the baseplate's top face is y = 0)
//   rotation  quarter turns around the vertical axis, 0 to 3
// Every change goes through add, update, remove or clear and is reported to the listeners as
// { type, part, before } with copies, so a listener can redraw or record an undo step.

/** The LDraw rotation matrix (a b c d e f g h i) of a number of quarter turns around Y. */
export function rotationMatrix(turns) {
  return [
    [1, 0, 0, 0, 1, 0, 0, 0, 1],
    [0, 0, 1, 0, 1, 0, -1, 0, 0],
    [-1, 0, 0, 0, 1, 0, 0, 0, -1],
    [0, 0, -1, 0, 1, 0, 1, 0, 0],
  ][normalizeRotation(turns)];
}

export function normalizeRotation(turns) {
  return ((Math.round(turns) % 4) + 4) % 4;
}

const copy = (p) => ({ ...p, position: { ...p.position } });

function checkPart(fields) {
  const { part, colour, position, rotation = 0 } = fields;
  if (typeof part !== 'string' || !/^[\w-]+(\.dat)?$/i.test(part)) throw new TypeError(`not a part name: ${part}`);
  if (!Number.isInteger(colour) || colour < 0) throw new TypeError(`not an LDraw colour code: ${colour}`);
  for (const axis of ['x', 'y', 'z']) {
    if (!Number.isFinite(position?.[axis])) throw new TypeError(`position.${axis} must be a number`);
  }
  const name = part.toLowerCase();
  return {
    part: name.endsWith('.dat') ? name : `${name}.dat`,
    colour,
    position: { x: position.x, y: position.y, z: position.z },
    rotation: normalizeRotation(rotation),
  };
}

export class Model {
  constructor() {
    this._parts = new Map();
    this._nextId = 1;
    this._listeners = new Set();
  }

  /** Calls fn(change) after every change; returns a function that stops it. */
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(type, part, before) {
    for (const fn of this._listeners) fn({ type, part, before });
  }

  get size() {
    return this._parts.size;
  }

  /** Copies of all parts, in the order they were added. */
  get parts() {
    return [...this._parts.values()].map(copy);
  }

  get(id) {
    const p = this._parts.get(id);
    return p ? copy(p) : null;
  }

  /** Adds a part; `id` may be given (undo restores a removed part with its id). */
  add(fields) {
    const id = fields.id ?? this._nextId;
    if (this._parts.has(id)) throw new Error(`part ${id} exists already`);
    const p = { id, ...checkPart(fields) };
    this._parts.set(id, p);
    this._nextId = Math.max(this._nextId, id + 1);
    this._emit('add', copy(p));
    return copy(p);
  }

  /** Changes part, colour, position and/or rotation of a part. */
  update(id, changes) {
    const old = this._parts.get(id);
    if (!old) throw new Error(`no part ${id}`);
    const p = { id, ...checkPart({ ...old, ...changes, position: { ...old.position, ...changes.position } }) };
    this._parts.set(id, p);
    this._emit('update', copy(p), copy(old));
    return copy(p);
  }

  remove(id) {
    const old = this._parts.get(id);
    if (!old) throw new Error(`no part ${id}`);
    this._parts.delete(id);
    this._emit('remove', copy(old), copy(old));
    return copy(old);
  }

  /** Removes every part ("New"); the ids start again at 1. */
  clear() {
    this._parts.clear();
    this._nextId = 1;
    this._emit('clear', null);
  }

  /** Counts per part and colour, for the parts list: [{ part, colour, count }]. */
  inventory() {
    const counts = new Map();
    for (const p of this._parts.values()) {
      const key = `${p.part} ${p.colour}`;
      const entry = counts.get(key) ?? { part: p.part, colour: p.colour, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
    return [...counts.values()];
  }

  toJSON() {
    return { parts: this.parts };
  }

  /** A model from toJSON()'s output; invalid parts throw. */
  static fromJSON(data) {
    const model = new Model();
    for (const p of data?.parts ?? []) model.add(p);
    return model;
  }
}
