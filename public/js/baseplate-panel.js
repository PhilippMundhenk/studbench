// The baseplate panel (#96): size (buttons, or width and depth), colour (swatches), no baseplate, or a real
// LDraw baseplate placed as a part. The plate belongs to the model (baseplate.js, saved in its file); the
// view (scene.js), the edge check (snap.js) and framing follow it. Changing it never deletes parts: parts
// that are no longer on the plate are counted and can be selected.
import { COLOURS, STARTER_COLOURS, colourName } from './palette.js';
import { DEFAULT, LDRAW_PLATES, PRESETS, describe, fromConfig, normalize, partsOutside } from './baseplate.js';
import { partBox, setPlate } from './snap.js';

const rgbOf = (code) => `#${(COLOURS.find((c) => c.code === code)?.rgb ?? 0xa0a5a9).toString(16).padStart(6, '0')}`;

export function initBaseplate(app, ui) {
  const editor = app.editor;
  const defaults = fromConfig(app.config ?? {});
  const listeners = new Set();
  let value = { ...DEFAULT };
  let outside = [];
  let timer = 0;
  const kids = () => app.profiles?.kids ?? false;
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };

  function checkOutside() {
    const sizes = editor.sizes;
    outside = partsOutside(editor.model.parts, (p) => (sizes.has(p.part) ? partBox(sizes.get(p.part), p.position, p.rotation) : null), value);
    ui.outside.textContent = outside.length
      ? `${outside.length === 1 ? '1 part is' : `${outside.length} parts are`} not on the baseplate. Nothing was deleted; move ${outside.length === 1 ? 'it' : 'them'} or choose a larger plate.`
      : '';
    ui.outside.hidden = outside.length === 0;
    ui.select.hidden = outside.length === 0;
    return outside;
  }

  function syncUi() {
    ui.now.textContent = `This model: ${describe(value)}${value.none ? '' : `, ${colourName(value.colour)}`}.`;
    ui.width.value = String(value.width);
    ui.depth.value = String(value.depth);
    ui.none.setAttribute('aria-pressed', String(value.none));
    ui.none.textContent = value.none ? 'Show the baseplate' : 'No baseplate';
    for (const b of ui.sizes.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(!value.none && Number(b.dataset.width) === value.width && Number(b.dataset.depth) === value.depth));
    }
    for (const b of ui.colours.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.colour) === value.colour));
      b.hidden = kids() && !STARTER_COLOURS.includes(Number(b.dataset.colour)) && Number(b.dataset.colour) !== value.colour;
    }
  }

  /** Sets the model's baseplate; `emit` false when a file brought it (no autosave of its own). */
  function set(plate, { emit = true } = {}) {
    value = normalize(plate, value);
    setPlate(value);
    app.view.setBaseplate({ width: value.width, depth: value.depth, none: value.none, color: rgbOf(value.colour) });
    syncUi();
    checkOutside();
    if (emit) for (const fn of listeners) fn(value);
    return value;
  }

  // the buttons: sizes, colours
  ui.sizes.replaceChildren(...PRESETS.map(([w, d]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'button plate-size', textContent: `${w} × ${d}` });
    Object.assign(b.dataset, { width: String(w), depth: String(d) });
    b.setAttribute('aria-label', `${w} by ${d} studs`);
    b.addEventListener('click', () => { set({ width: w, depth: d, none: false }); say(`The baseplate is ${w} x ${d} studs.`); });
    return b;
  }));
  ui.colours.replaceChildren(...COLOURS.map((c) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'swatch' });
    b.dataset.colour = String(c.code);
    b.style.backgroundColor = rgbOf(c.code);
    b.setAttribute('aria-label', c.name);
    b.title = c.name;
    b.addEventListener('click', () => { set({ colour: c.code }); say(`The baseplate is ${c.name}.`); });
    return b;
  }));
  const custom = () => {
    set({ width: ui.width.value, depth: ui.depth.value, none: false });
    say(`The baseplate is ${value.width} x ${value.depth} studs.`);
  };
  ui.width.addEventListener('change', custom);
  ui.depth.addEventListener('change', custom);
  ui.none.addEventListener('click', () => {
    set({ none: !value.none });
    say(value.none ? 'No baseplate: the model stands on the ground. Nothing was deleted.' : `The baseplate is back: ${describe(value)}.`);
  });
  ui.parts.replaceChildren(...LDRAW_PLATES.map((p) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'button', textContent: `Place ${p.name} (${p.part.replace('.dat', '')})` });
    b.addEventListener('click', async () => {
      if (!app.library) { say('Get the parts library first (menu).', 'error'); return; }
      try {
        await app.library.loadPart(p.part, value.colour);
      } catch {
        say(`${p.name} is not in your parts library.`, 'error');
        return;
      }
      editor.model.add({ part: p.part, colour: value.colour, position: { x: 0, y: 0, z: 0 } });
      set({ none: true });
      say(`Placed ${p.name} as a part; the generated plate is off. Delete the part like any other.`);
    });
    return b;
  }));
  ui.select.addEventListener('click', () => { if (outside.length) editor.selectIds(outside, outside[0]); });

  editor.model.subscribe(() => {
    if (ui.panel.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(() => editor.drawn().then(checkOutside), 100);
  });
  document.addEventListener('studbench-kids', syncUi);
  ui.open.addEventListener('click', async () => {
    ui.panel.hidden = false;
    say('');
    await editor.drawn();
    checkOutside();
    syncUi();
    ui.close.focus();
  });
  ui.close.addEventListener('click', () => {
    ui.panel.hidden = true;
    ui.open.focus();
  });

  set(defaults, { emit: false });
  return {
    get value() { return { ...value }; },
    defaults,
    set,
    checkOutside,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
