// Undo and redo on the model's change events (model.js reports every change with the part before
// and after). No DOM and no three.js: the stack is tested in node. A new change empties the redo
// stack; the history is bounded; "New" and loading a file empty it (the parts a file adds right
// after the clear are not steps).
import { isTyping } from './keys.js';
import { colourName, partName } from './palette.js';

export const HISTORY_LIMIT = 200;

/** "undo", "redo" or null for a keydown: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y. */
export function historyAction(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}

const label = (p) => `${partName(p.part)}, ${colourName(p.colour)}`;

function describe(step) {
  if (step.type === 'add') return `placing ${label(step.after)}`;
  if (step.type === 'remove') return `deleting ${label(step.before)}`;
  const { before, after } = step;
  if (before.colour !== after.colour) return `the colour of ${label(after)}`;
  if (before.rotation !== after.rotation) return `turning ${label(after)}`;
  return `moving ${label(after)}`;
}

export function createHistory(model, { limit = HISTORY_LIMIT } = {}) {
  let undos = [];
  let redos = [];
  let applying = false;
  let loading = false;
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) fn(); };

  model.subscribe(({ type, part, before }) => {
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
    undos.push({ type, before: before ?? null, after: type === 'remove' ? null : part });
    if (undos.length > limit) undos.shift();
    redos = [];
    changed();
  });

  function apply(step, reverse) {
    applying = true;
    try {
      const { type, before, after } = step;
      if (type === 'add') {
        if (reverse) model.remove(after.id); else model.add(after);
      } else if (type === 'remove') {
        if (reverse) model.add(before); else model.remove(before.id);
      } else {
        const target = reverse ? before : after;
        model.update(target.id, { part: target.part, colour: target.colour, position: target.position, rotation: target.rotation });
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
