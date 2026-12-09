// The baseplate panel (#96): size (buttons, or width and depth), colour (swatches), no baseplate, or a real
// LDraw baseplate placed as a part. The plate belongs to the model (baseplate.js, saved in its file); the
// view (scene.js), the edge check (snap.js) and framing follow it. Changing it never deletes parts: parts
// that are no longer on the plate are counted and can be selected.
import { COLOURS, STARTER_COLOURS, colourName } from './palette.js';
import { DEFAULT, LDRAW_PLATES, PRESETS, describe, fromConfig, normalize, partsOutside } from './baseplate.js';
import { partBox, setPlate } from './snap.js';
import { t } from './i18n.js';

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
      ? t(outside.length === 1 ? 'baseplate_panel.outside_one' : 'baseplate_panel.outside_other', { count: outside.length })
      : '';
    ui.outside.hidden = outside.length === 0;
    ui.select.hidden = outside.length === 0;
    return outside;
  }

  function syncUi() {
    ui.now.textContent = t(value.none ? 'baseplate_panel.now_none' : 'baseplate_panel.now', { plate: describe(value), colour: colourName(value.colour) });
    ui.width.value = String(value.width);
    ui.depth.value = String(value.depth);
    ui.none.setAttribute('aria-pressed', String(value.none));
    ui.none.querySelector('.label').textContent = t(value.none ? 'baseplate_panel.show' : 'page.no_baseplate');
    ui.none.querySelector('.icon').dataset.icon = value.none ? 'grid-2x2' : 'ban';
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
    // the size in words, and in kids mode a plate drawn to scale instead (#131)
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'button plate-size', title: t('baseplate_panel.size_button', { width: w, depth: d }) });
    const pic = Object.assign(document.createElement('span'), { className: 'plate-pic' });
    Object.assign(pic.style, { width: `${w * 1.25}px`, height: `${d * 1.25}px` });
    pic.setAttribute('aria-hidden', 'true');
    b.append(pic, Object.assign(document.createElement('span'), { className: 'label', textContent: b.title }));
    Object.assign(b.dataset, { width: String(w), depth: String(d) });
    b.addEventListener('click', () => { set({ width: w, depth: d, none: false }); say(t('baseplate_panel.size_set', { width: w, depth: d })); });
    return b;
  }));
  ui.colours.replaceChildren(...COLOURS.map((c) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'swatch' });
    b.dataset.colour = String(c.code);
    b.style.backgroundColor = rgbOf(c.code);
    b.setAttribute('aria-label', colourName(c.code));
    b.title = colourName(c.code);
    b.addEventListener('click', () => { set({ colour: c.code }); say(t('baseplate_panel.colour_set', { name: colourName(c.code) })); });
    return b;
  }));
  const custom = () => {
    set({ width: ui.width.value, depth: ui.depth.value, none: false });
    say(t('baseplate_panel.size_set', { width: value.width, depth: value.depth }));
  };
  ui.width.addEventListener('change', custom);
  ui.depth.addEventListener('change', custom);
  ui.none.addEventListener('click', () => {
    set({ none: !value.none });
    say(value.none ? t('baseplate_panel.none_set') : t('baseplate_panel.back', { plate: describe(value) }));
  });
  ui.parts.replaceChildren(...LDRAW_PLATES.map((p) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'button', textContent: t('baseplate_panel.place', { name: p.name, part: p.part.replace('.dat', '') }) });
    b.addEventListener('click', async () => {
      if (!app.library) { say(t('baseplate_panel.need_library'), 'error'); return; }
      try {
        await app.library.loadPart(p.part, value.colour);
      } catch {
        say(t('baseplate_panel.not_in_library', { name: p.name }), 'error');
        return;
      }
      editor.model.add({ part: p.part, colour: value.colour, position: { x: 0, y: 0, z: 0 } });
      set({ none: true });
      say(t('baseplate_panel.placed', { name: p.name }));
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
