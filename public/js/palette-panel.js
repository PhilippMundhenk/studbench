// The parts palette in the page: search, category, colour and a grid of parts with pictures.
// Picking a part starts placing it (editor.js). The choice is app.palette.part / .colour.
import { CATEGORIES, COLOURS, PARTS, STARTER_COLOURS, STARTER_PARTS, colourName, partName, searchParts } from './palette.js';
import { leftColours, leftIn, limitToOwned, nearestColour } from './owned-limits.js';
import { createPreviewer } from './preview.js';

const RECENT_KEY = 'studbench.recent';
const RECENT_MAX = 8;
const STRICT_KEY = 'studbench.strict';

function readRecent(storage) {
  try {
    const list = JSON.parse(storage.getItem(RECENT_KEY));
    return Array.isArray(list) ? list.filter((p) => PARTS.some((x) => x.part === p)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** els: { search, category, colour, grid, count, empty, strict, note }; onPick(part) starts placing. */
export function createPalette(app, els, onPick, storage = localStorage) {
  const previewer = createPreviewer(app.view.THREE, () => app.library);
  const selection = { part: '3001.dat' };
  let recent = readRecent(storage);
  let tiles = [];
  let wantStrict = storage.getItem(STRICT_KEY) === '1';
  const owned = () => app.owned?.counts ?? null; // Map "3001|4" -> count, once an export is imported
  const inventory = () => app.editor.model.inventory();
  const strict = () => wantStrict && owned() !== null;

  els.category.replaceChildren(new Option('All categories', ''), ...CATEGORIES.map((c) => new Option(c, c)));
  const kids = () => app.profiles?.kids ?? false; // the starter palette (#37)
  const available = () => (kids() ? PARTS.filter((p) => STARTER_PARTS.includes(p.part)) : PARTS);
  function fillColours() {
    const keep = els.colour.value || '4';
    els.colour.replaceChildren(...COLOURS.filter((c) => !kids() || STARTER_COLOURS.includes(c.code)).map((c) => new Option(c.name, String(c.code))));
    els.colour.value = [...els.colour.options].some((o) => o.value === keep) ? keep : els.colour.options[0].value;
  }
  fillColours();

  const colour = () => Number(els.colour.value);

  async function fill(tile) {
    const img = tile.querySelector('img');
    const key = `${colour()} ${tile.dataset.part}`;
    if (!app.library) { tile.dataset.preview = 'none'; return; }
    if (img.dataset.key === key) return;
    tile.dataset.preview = 'drawing'; // a neutral placeholder shows until the picture is there
    try {
      const url = await previewer.preview(tile.dataset.part, colour());
      if (key !== `${colour()} ${tile.dataset.part}`) return; // the colour changed meanwhile: a newer fill follows
      img.src = url;
      img.dataset.key = key;
      img.hidden = false;
      tile.dataset.preview = 'ready';
    } catch (err) {
      if (key !== `${colour()} ${tile.dataset.part}`) return;
      img.dataset.error = err.message;
      img.hidden = true; // the part is not in this library: the name and number still work
      tile.dataset.preview = 'missing';
    }
  }

  // pictures are drawn one after the other (and cached), in the order of the list
  function refreshPictures() {
    for (const t of tiles) fill(t);
  }

  const candidates = () => searchParts(els.search.value, { category: els.category.value, recent, parts: available() });

  function leftText(part) {
    const n = leftIn(owned(), inventory(), part, colour());
    return n > 0 ? `${n} left` : `none left in ${colourName(colour())}`;
  }

  function tile(p) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'part-tile';
    button.dataset.part = p.part;
    button.dataset.preview = 'drawing';
    button.setAttribute('aria-pressed', String(p.part === selection.part));
    const img = document.createElement('img');
    img.alt = '';
    img.width = 56;
    img.height = 56;
    img.hidden = true;
    const pic = document.createElement('span');
    pic.className = 'part-pic';
    pic.append(img);
    const name = document.createElement('span');
    name.className = 'part-name';
    name.textContent = p.name;
    const left = document.createElement('span');
    left.className = 'part-left';
    left.hidden = !strict();
    left.textContent = strict() ? leftText(p.part) : '';
    const number = document.createElement('span');
    number.className = 'part-number';
    number.textContent = p.part.replace('.dat', '');
    button.append(pic, name, number, left);
    button.addEventListener('click', () => pick(p.part));
    li.append(button);
    return li;
  }

  function render() {
    els.strict.checked = strict();
    els.strict.disabled = owned() === null;
    let found = candidates();
    if (strict()) found = limitToOwned(found, owned(), inventory());
    const items = found.map(tile);
    els.grid.replaceChildren(...items);
    tiles = [...els.grid.querySelectorAll('.part-tile')];
    refreshPictures();
    els.count.textContent = `${found.length === 1 ? '1 part' : `${found.length} parts`}${strict() ? ' you own' : ''}`;
    els.empty.hidden = found.length > 0;
  }

  /** In the strict mode: why a part may not be placed in a colour (or ''). */
  function allow(spec) {
    if (!strict()) return '';
    if (leftIn(owned(), inventory(), spec.part, spec.colour) > 0) return '';
    return `You own no more ${partName(spec.part)} in ${colourName(spec.colour)}. Choose another colour or turn off "Only what we have".`;
  }

  // the colour of a part that has none left: the nearest colour of it you own, said in words
  function substituteColour(part) {
    els.note.textContent = '';
    if (!strict() || leftIn(owned(), inventory(), part, colour()) > 0) return;
    const options = leftColours(owned(), inventory(), part).map((c) => c.colour);
    const to = nearestColour(colour(), options);
    if (to === null || !COLOURS.some((c) => c.code === to)) return;
    els.note.textContent = `No ${partName(part)} left in ${colourName(colour())}: using ${colourName(to)}, the nearest colour you own.`;
    els.colour.value = String(to);
    els.colour.dispatchEvent(new Event('change'));
  }

  function pick(part) {
    selection.part = part;
    substituteColour(part);
    recent = [part, ...recent.filter((p) => p !== part)].slice(0, RECENT_MAX);
    try { storage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* private mode */ }
    for (const t of tiles) t.setAttribute('aria-pressed', String(t.dataset.part === part));
    onPick(part);
  }

  // another profile or kids mode switched: the starter parts and colours, no search or category
  document.addEventListener('studbench-kids', () => {
    if (kids()) {
      els.search.value = '';
      els.category.value = '';
      if (!STARTER_PARTS.includes(selection.part)) selection.part = '3001.dat';
    }
    fillColours();
    render();
    refreshPictures();
  });
  els.search.addEventListener('input', render);
  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && tiles[0]) { event.preventDefault(); pick(tiles[0].dataset.part); }
  });
  els.category.addEventListener('change', render);
  els.colour.addEventListener('change', () => { refreshPictures(); refreshCounts(); });
  els.strict.addEventListener('change', () => {
    wantStrict = els.strict.checked;
    try { storage.setItem(STRICT_KEY, wantStrict ? '1' : '0'); } catch { /* private mode */ }
    els.note.textContent = '';
    render();
  });
  // the counts follow the model and the imported export; the list is drawn again when parts run out
  let timer = 0;
  function refreshCounts() {
    if (!strict()) return;
    const shown = tiles.map((t) => t.dataset.part).join();
    const now = limitToOwned(candidates(), owned(), inventory()).map((p) => p.part).join();
    if (shown !== now) { render(); return; }
    for (const t of tiles) t.querySelector('.part-left').textContent = leftText(t.dataset.part);
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(() => (strict() ? refreshCounts() : render()), 100); };
  app.editor.model.subscribe(later);
  document.addEventListener('studbench-owned', render);
  document.addEventListener('studbench-library', () => { previewer.reset(); for (const t of tiles) t.querySelector('img').dataset.key = ''; refreshPictures(); });
  render();

  return { selection, previewer, pick, render, allow, get part() { return selection.part; }, get colour() { return colour(); } };
}
