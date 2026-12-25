// Undo and redo on the model's change events (model.js reports every change with the part before
// and after). No DOM and no three.js: the stack is tested in node. A new change empties the redo
// stack; the history is bounded; "New" and loading a file empty it (the parts a file adds right
// after the clear are not steps). Changes made in one model.batch() are one step.
import { isTyping } from './keys.js';
import { colourName, partName } from './palette.js';
import { t } from './i18n.js';

export const HISTORY_LIMIT = 200;

/** "undo", "redo" or null for a keydown: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y. */
export function historyAction(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}

const label = (p) => t('history.part_label', { part: partName(p.part), colour: colourName(p.colour) });

function describe(step) {
  if (step.type === 'batch') return step.label || t('history.changes', { count: step.steps.length });
  if (step.type === 'add') return t('history.placing', { what: label(step.after) });
  if (step.type === 'remove') return t('history.deleting', { what: label(step.before) });
  const { before, after } = step;
  if (before.colour !== after.colour) return t('history.colour_of', { what: label(after) });
  if (before.rotation !== after.rotation || (before.swing ?? 0) !== (after.swing ?? 0) || (before.tilt ?? 0) !== (after.tilt ?? 0) || (before.bend ?? 0) !== (after.bend ?? 0)) return t('history.turning', { what: label(after) });
  if ((before.group ?? null) !== (after.group ?? null)) return t('history.group_of', { what: label(after) });
  return t('history.moving', { what: label(after) });
}

export function createHistory(model, { limit = HISTORY_LIMIT } = {}) {
  let undos = [];
  let redos = [];
  let applying = false;
  let loading = false;
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) fn(); };

  model.subscribe(({ type, part, before, batch }) => {
    if (applying) return;
    if (type === 'clear') {
      undos = [];
      redos = [];
      loading = true;
      queueMicrotask(() => { loading = false; });
      changed();
      return;
    }
    if (loading) return;
    const step = { type, before: before ?? null, after: type === 'remove' ? null : part };
    const last = undos[undos.length - 1];
    if (batch && last?.type === 'batch' && last.id === batch.id) {
      last.steps.push(step);
    } else {
      undos.push(batch ? { type: 'batch', id: batch.id, label: batch.label, steps: [step] } : step);
      if (undos.length > limit) undos.shift();
    }
    redos = [];
    changed();
  });

  function applyOne(step, reverse) {
    const { type, before, after } = step;
    if (type === 'add') {
      if (reverse) model.remove(after.id); else model.add(after);
    } else if (type === 'remove') {
      if (reverse) model.add(before); else model.remove(before.id);
    } else {
      const target = reverse ? before : after;
      model.update(target.id, { part: target.part, colour: target.colour, position: target.position, rotation: target.rotation, swing: target.swing ?? 0, tilt: target.tilt ?? 0, bend: target.bend ?? 0, bendAxis: target.bendAxis ?? 'x', group: target.group ?? null, step: target.step ?? null });
    }
  }

  function apply(step, reverse) {
    applying = true;
    try {
      if (step.type === 'batch') {
        const steps = reverse ? [...step.steps].reverse() : step.steps;
        for (const s of steps) applyOne(s, reverse);
      } else {
        applyOne(step, reverse);
      }
    } finally {
      applying = false;
    }
  }

  function move(from, to, reverse) {
    const step = from.pop();
    if (!step) return null;
    apply(step, reverse);
    to.push(step);
    changed();
    return describe(step);
  }

  return {
    /** Undoes the last change; returns what was undone ("placing Brick 2 x 4, Red") or null. */
    undo: () => move(undos, redos, true),
    redo: () => move(redos, undos, false),
    get canUndo() { return undos.length > 0; },
    get canRedo() { return redos.length > 0; },
    get size() { return undos.length; },
    /** Calls fn() after every change of the stacks; returns a function that stops it. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
