// The model in memory: a flat list of placed parts. Pure (no three.js, no DOM), so saving (#11),
// undo (#12) and the parts list build on it and it is tested in node.
//
// A placed part: { id, part, colour, position: { x, y, z }, rotation }
//   part      LDraw file name in lower case, e.g. "3001.dat"
//   colour    LDraw colour code (integer), e.g. 4 = Red
//   position  of the part's origin (the top centre of a brick or plate) in LDraw units, LDraw axes
//             (-Y is up; the baseplate's top face is y = 0)
//   rotation  quarter turns around the vertical axis, 0 to 3
//   swing     optional: 45 when the part is turned by another 45 degrees around the vertical axis
//             (a door or window pane swung half open in its frame, #153); absent otherwise
//   tilt      optional: 1 to 5 when the part does not stand upright (#164, ADR 0009): 1 upside down,
//             2 to 5 on its side (its top towards -z, rolled by 0 to 3 quarter turns about its own
//             vertical axis first); with the 4 turns that is all 24 axis-aligned orientations; absent: 0
//   bend      optional: degrees (a step of 7.5, -180 to 180) a hinge part is bent about its own X axis
//             (#165), before the tilt and the turn; absent: 0. `swing` may be any step of 7.5 below 90.
//   bendAxis  optional: 'z' when the bend is about the part's Z axis (a hinge across a plate's end)
//   group     optional: the name of the group (an LDraw submodel in .mpd files) the part belongs to
//   step      optional: the building step (1, 2, ...) the part is added in (#44, LDraw `0 STEP`);
//             parts without one follow in automatic steps (steps.js)
// Every change goes through add, update, remove or clear and is reported to the listeners as
// { type, part, before, batch } with copies, so a listener can redraw or record an undo step.
// Changes made inside batch(fn, label) carry the same `batch` ({ id, label }), so undo takes them
// back as one step (pasting, mirroring or deleting several parts).

const QUARTERS = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [0, 0, 1, 0, 1, 0, -1, 0, 0],
  [-1, 0, 0, 0, 1, 0, 0, 0, -1],
  [0, 0, -1, 0, 1, 0, 1, 0, 0],
];
/** The product of two LDraw matrices (a b c d e f g h i, row by row). */
export function multiplyMatrix(a, b) {
  const out = [];
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] + 0);
  return out;
}
const TIP = [1, 0, 0, 0, 0, -1, 0, 1, 0]; // a quarter turn about X: the top (-y) goes to -z
/** The six tilts (#164): upright, upside down, and on its side (top towards -z) rolled 0 to 3 quarter turns. */
export const TILTS = Object.freeze([
  QUARTERS[0],
  [1, 0, 0, 0, -1, 0, 0, 0, -1],
  ...QUARTERS.map((q) => multiplyMatrix(TIP, q)),
]);

/** Hinge and turntable angles go in steps of this many degrees (#165): 15 and 22.5 are both steps. */
export const ANGLE_STEP = 7.5;
const r6 = (v) => Math.round(v * 1e6) / 1e6 + 0;
const yaw = (degrees) => {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [r6(Math.cos(a)), r6(Math.sin(a))];
  return [c, 0, s, 0, 1, 0, -s, 0, c];
};
/** A turn by `degrees` about the part's own X axis, or its Z axis (`axis` 'z': hinges across a plate's end). */
const roll = (degrees, axis = 'x') => {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [r6(Math.cos(a)), r6(Math.sin(a))];
  return axis === 'z' ? [c, -s, 0, s, c, 0, 0, 0, 1] : [1, 0, 0, 0, c, -s, 0, s, c];
};

/**
 * The LDraw rotation matrix (a b c d e f g h i) of a number of quarter turns around Y, plus `swing`
 * degrees (45: a door half open, #153; any step of ANGLE_STEP: a turntable, #165), of a part tilted by
 * `tilt` first (#164) and before that bent by `bend` degrees about its own X axis, or Z axis with
 * `bendAxis` 'z' (a hinge, #165).
 */
export function rotationMatrix(turns, swing = 0, tilt = 0, bend = 0, bendAxis = 'x') {
  let m = swing ? yaw(normalizeRotation(turns) * 90 + swing) : QUARTERS[normalizeRotation(turns)];
  if (tilt) m = multiplyMatrix(m, TILTS[tilt]);
  if (bend) m = multiplyMatrix(m, roll(bend, bendAxis));
  return tilt || bend ? m.map(r6) : m;
}

export function normalizeRotation(turns) {
  return ((Math.round(turns) % 4) + 4) % 4;
}

const STEPS = 360 / ANGLE_STEP; // 48 steps of a full turn
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
/** An angle in degrees as the nearest step, from -180 (exclusive) to 180. */
const stepAngle = (degrees) => {
  const n = ((Math.round(degrees / ANGLE_STEP) % STEPS) + STEPS) % STEPS;
  return (n > STEPS / 2 ? n - STEPS : n) * ANGLE_STEP + 0;
};

/**
 * A turn around the vertical axis as { rotation, swing } (swing a step of ANGLE_STEP below 90), from
 * degrees; or from an LDraw matrix { rotation, swing, tilt?, bend? }: any of the 24 axis-aligned
 * orientations (#164), turned about the vertical axis and bent about the part's X axis by steps of
 * ANGLE_STEP (#165); `tilt` and `bend` only when not 0. Null when the matrix is none of these.
 */
export function turnOf(value) {
  if (typeof value === 'number') {
    const n = ((Math.round(value / ANGLE_STEP) % STEPS) + STEPS) % STEPS;
    return { rotation: Math.floor(n / (STEPS / 4)), swing: (n % (STEPS / 4)) * ANGLE_STEP };
  }
  // the common ones first: upright or tilted, turned by quarter turns or a door's 45 degrees
  for (let tilt = 0; tilt < TILTS.length; tilt += 1) {
    for (let eighths = 0; eighths < 8; eighths += 1) {
      if (near(rotationMatrix(Math.floor(eighths / 2), (eighths % 2) * 45, tilt), value)) return { rotation: Math.floor(eighths / 2), swing: (eighths % 2) * 45, ...(tilt ? { tilt } : {}) };
    }
  }
  // then every step: the rest R = (Y T)^-1 M must be a turn about X (or Z) by a step
  for (const axis of ['x', 'z']) {
    for (let tilt = 0; tilt < TILTS.length; tilt += 1) {
      for (let n = 0; n < STEPS; n += 1) {
        const base = rotationMatrix(Math.floor(n / (STEPS / 4)), (n % (STEPS / 4)) * ANGLE_STEP, tilt);
        const rest = multiplyMatrix([base[0], base[3], base[6], base[1], base[4], base[7], base[2], base[5], base[8]], value);
        if (Math.abs(rest[axis === 'x' ? 0 : 8] - 1) > 1e-3) continue;
        const bend = stepAngle((Math.atan2(axis === 'x' ? rest[7] : rest[3], axis === 'x' ? rest[4] : rest[0]) * 180) / Math.PI);
        if (!near(roll(bend, axis), rest)) continue;
        return { rotation: Math.floor(n / (STEPS / 4)), swing: (n % (STEPS / 4)) * ANGLE_STEP, ...(tilt ? { tilt } : {}), ...(bend ? { bend } : {}), ...(bend && axis === 'z' ? { bendAxis: 'z' } : {}) };
      }
    }
  }
  return null;
}

/**
 * A part's orientation ({ rotation, swing, tilt }) after a quarter turn about the model's X axis
 * (#164: "Tip over", the top goes to the front); null when the result is not one the model keeps (a
 * door swung half open). A bent hinge part (#165) is not tipped.
 */
export function tipped({ rotation = 0, swing = 0, tilt = 0, bend = 0 }) {
  if (bend) return null;
  const next = turnOf(multiplyMatrix(TIP, rotationMatrix(rotation, swing, tilt)));
  return next && !next.bend ? { rotation: next.rotation, swing: next.swing, tilt: next.tilt ?? 0 } : null;
}

/** A part's orientation mirrored left to right (x -> -x), as the same part: S M S with S = diag(-1, 1, 1). */
export function mirroredTurn({ rotation = 0, swing = 0, tilt = 0, bend = 0, bendAxis = 'x' }) {
  const m = rotationMatrix(rotation, swing, tilt, bend, bendAxis);
  const next = turnOf([m[0], -m[1], -m[2], -m[3], m[4], m[5], -m[6], m[7], m[8]]);
  return next && { rotation: next.rotation, swing: next.swing, tilt: next.tilt ?? 0, ...(next.bend ? { bend: next.bend, bendAxis: next.bendAxis ?? 'x' } : {}) };
}

const copy = (p) => ({ ...p, position: { ...p.position } });

function checkPart(fields) {
  const { part, colour, position, rotation = 0, swing = 0, tilt = 0, bend = 0, bendAxis = 'x', group = null, step = null } = fields;
  if (typeof part !== 'string' || !/^[\w-]+(\.dat)?$/i.test(part)) throw new TypeError(`not a part name: ${part}`);
  if (!Number.isInteger(colour) || colour < 0) throw new TypeError(`not an LDraw colour code: ${colour}`);
  for (const axis of ['x', 'y', 'z']) {
    if (!Number.isFinite(position?.[axis])) throw new TypeError(`position.${axis} must be a number`);
  }
  if (group !== null && (typeof group !== 'string' || !group.trim())) throw new TypeError(`not a group name: ${group}`);
  if (step !== null && (!Number.isInteger(step) || step < 1)) throw new TypeError(`not a step number: ${step}`);
  const inSteps = (n) => Number.isFinite(n) && Math.abs(n / ANGLE_STEP - Math.round(n / ANGLE_STEP)) < 1e-9;
  if (!inSteps(swing) || swing < 0 || swing >= 90) throw new TypeError(`not a swing: ${swing}`);
  if (!inSteps(bend) || bend <= -180 || bend > 180) throw new TypeError(`not a bend: ${bend}`);
  if (bendAxis !== 'x' && bendAxis !== 'z') throw new TypeError(`not a bend axis: ${bendAxis}`);
  if (!Number.isInteger(tilt) || tilt < 0 || tilt >= TILTS.length) throw new TypeError(`not a tilt: ${tilt}`);
  const name = part.toLowerCase();
  return {
    part: name.endsWith('.dat') ? name : `${name}.dat`,
    colour,
    position: { x: position.x, y: position.y, z: position.z },
    rotation: normalizeRotation(rotation),
    ...(swing ? { swing } : {}),
    ...(tilt ? { tilt } : {}),
    ...(bend ? { bend } : {}),
    ...(bend && bendAxis === 'z' ? { bendAxis } : {}),
    ...(group === null ? {} : { group: group.trim() }),
    ...(step === null ? {} : { step }),
  };
}

export class Model {
  constructor() {
    this._parts = new Map();
    this._nextId = 1;
    this._listeners = new Set();
    this._batch = null;
    this._batches = 0;
  }

  /**
   * Runs fn() so that its changes are one step for undo; `label` says what it was ("pasting
   * 3 parts"). Nested batches join the outer one. Returns what fn returns.
   */
  batch(fn, label = '') {
    if (this._batch) return fn();
    this._batches += 1;
    this._batch = { id: this._batches, label };
    try {
      return fn();
    } finally {
      this._batch = null;
    }
  }

  /** The names of the groups in use, sorted. */
  get groups() {
    return [...new Set([...this._parts.values()].map((p) => p.group).filter(Boolean))].sort();
  }

  /** The ids of the parts in a group. */
  groupIds(group) {
    return [...this._parts.values()].filter((p) => group && p.group === group).map((p) => p.id);
  }

  /** A group name that is not in use yet: "Group 1", "Group 2", ... or "<base> 2". */
  freeGroupName(base = 'Group') {
    const used = new Set(this.groups);
    if (base !== 'Group' && !used.has(base)) return base;
    for (let n = base === 'Group' ? 1 : 2; ; n += 1) {
      if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
    }
  }

  /** Calls fn(change) after every change; returns a function that stops it. */
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(type, part, before) {
    const batch = this._batch ? { ...this._batch } : undefined;
    for (const fn of this._listeners) fn({ type, part, before, batch });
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

  /** Changes part, colour, position, rotation, swing (0: none), tilt (0: upright), bend (0: none), group and/or step (null: none) of a part. */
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
      const key = `${p.part} ${p.colour}`; // groups do not matter for counting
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
