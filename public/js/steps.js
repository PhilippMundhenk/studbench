// Building steps (#44). Pure, tested in node. A step is a list of placed parts (model.js) that are
// added together; in LDraw files the steps are separated by `0 STEP` lines (ldraw-io.js).
//
// A part may carry its step number (`step`). Parts without one (a model from a file without steps,
// or parts placed after the steps were made) follow in automatic steps from the build order: the
// order the parts were placed in, a new step whenever a part goes on another level (its y) or the
// step has MAX_PARTS parts. Editing (split, merge, move) works on lists of ids and returns the new
// step number of every part, which the caller writes into the model as one undo step.

export const MAX_PARTS = 6;

/** True when some part has a step number. */
export const hasSteps = (parts) => parts.some((p) => p.step);

/** Automatic steps from the build order: [[part, ...], ...]. */
export function autoSteps(parts, max = MAX_PARTS) {
  const steps = [];
  let current = null;
  for (const p of parts) {
    if (!current || current.length >= max || current[0].position.y !== p.position.y) {
      current = [];
      steps.push(current);
    }
    current.push(p);
  }
  return steps;
}

/**
 * The steps of a model: [[part, ...], ...]. Numbered parts first, by number (gaps do not count),
 * in build order within a step; then the parts without a number in automatic steps.
 */
export function stepsOf(parts) {
  const numbered = new Map();
  for (const p of parts) {
    if (!p.step) continue;
    if (!numbered.has(p.step)) numbered.set(p.step, []);
    numbered.get(p.step).push(p);
  }
  const ordered = [...numbered.keys()].sort((a, b) => a - b).map((n) => numbered.get(n));
  return [...ordered, ...autoSteps(parts.filter((p) => !p.step))];
}

/** The steps as lists of part ids. */
export const stepIds = (steps) => steps.map((step) => step.map((p) => p.id));

/** Step `index` split in two: the parts `ids` go into a new step right after it. */
export function splitStep(steps, index, ids) {
  const take = new Set(ids);
  const keep = steps[index].filter((id) => !take.has(id));
  const moved = steps[index].filter((id) => take.has(id));
  if (!keep.length || !moved.length) return steps;
  return [...steps.slice(0, index), keep, moved, ...steps.slice(index + 1)];
}

/** Step `index` and the step after it as one step. */
export function mergeSteps(steps, index) {
  if (index < 0 || index >= steps.length - 1) return steps;
  return [...steps.slice(0, index), [...steps[index], ...steps[index + 1]], ...steps.slice(index + 2)];
}

/** Step `index` moved by `delta` places (-1 earlier, 1 later). */
export function moveStep(steps, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= steps.length || index < 0 || index >= steps.length) return steps;
  const out = [...steps];
  const [step] = out.splice(index, 1);
  out.splice(to, 0, step);
  return out;
}

/** The changes that give every part its step: [{ id, step }] for the parts whose number differs. */
export function stepChanges(parts, steps) {
  const want = new Map();
  steps.forEach((ids, i) => { for (const id of ids) want.set(id, i + 1); });
  return parts.filter((p) => want.has(p.id) && p.step !== want.get(p.id)).map((p) => ({ id: p.id, step: want.get(p.id) }));
}

/** The parts of a step counted per part and colour, in the order they first appear: [{ part, colour, count }]. */
export function stepInventory(parts) {
  const counts = new Map();
  for (const p of parts) {
    const k = `${p.part} ${p.colour}`;
    const entry = counts.get(k) ?? { part: p.part, colour: p.colour, count: 0 };
    entry.count += 1;
    counts.set(k, entry);
  }
  return [...counts.values()];
}
