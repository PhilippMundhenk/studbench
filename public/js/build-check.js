// "Build it yourself" (#146), the check: is the model the child built the model of the instructions up to
// a step? Pure, tested in node. A placed part counts for a part of the instructions when it is the same
// part in the same colour, at the same place (within TOLERANCE LDraw units, so a part placed on the grid
// matches a file's own numbers) and turned the same way. Parts that match nothing of the steps up to the
// current one are wrong (a wrong part, colour, place or turn, or a part of a later step).

export const TOLERANCE = 2;

// the turn about the vertical axis, a door half open (#153) and on its side or upside down (#164)
const turn = (p) => `${(((p.rotation ?? 0) % 4) + 4) % 4}/${p.swing ?? 0}/${p.tilt ?? 0}`;

/** True when the placed part `p` is the part `target` of the instructions. */
export function matches(target, p) {
  return target.part === p.part && target.colour === p.colour && turn(target) === turn(p)
    && ['x', 'y', 'z'].every((axis) => Math.abs(target.position[axis] - p.position[axis]) <= TOLERANCE);
}

/**
 * Where the child is: `steps` are the instructions ([[part, ...], ...], steps.js), `parts` what is built.
 * Returns { step, missing, wrong, done } where `step` is the first step not complete (steps.length when
 * all are), `missing` the parts of that step still to place, `wrong` the placed parts that belong to no
 * part of the steps up to `step`, and `done` true when every step is complete and nothing is wrong.
 */
export function progress(steps, parts) {
  // the placed parts per part and colour, so a large set is checked in about one pass
  const left = new Map();
  for (const p of parts) {
    const k = `${p.part} ${p.colour}`;
    if (!left.has(k)) left.set(k, []);
    left.get(k).push(p);
  }
  const take = (target) => {
    const bucket = left.get(`${target.part} ${target.colour}`) ?? [];
    const i = bucket.findIndex((p) => matches(target, p));
    if (i < 0) return false;
    bucket.splice(i, 1);
    return true;
  };
  let step = 0;
  let missing = [];
  for (; step < steps.length; step += 1) {
    missing = steps[step].filter((target) => !take(target));
    if (missing.length) break;
  }
  if (step === steps.length) missing = [];
  const wrong = parts.filter((p) => left.get(`${p.part} ${p.colour}`).includes(p));
  return { step, missing, wrong, done: step === steps.length && wrong.length === 0 };
}

/** The parts still to place counted per part and colour, with the first one's turn: [{ part, colour, count, rotation, tilt }]. */
export function toPlace(missing) {
  const counts = new Map();
  for (const p of missing) {
    const k = `${p.part} ${p.colour}`;
    const entry = counts.get(k) ?? { part: p.part, colour: p.colour, count: 0, rotation: p.rotation ?? 0, tilt: p.tilt ?? 0 };
    entry.count += 1;
    counts.set(k, entry);
  }
  return [...counts.values()];
}
