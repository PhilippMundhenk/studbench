// The parts palette in the page: search, category, colour and a grid of parts with pictures.
// Picking a part starts placing it (editor.js). The choice is app.palette.part / .colour.
import { CATEGORIES, COLOURS, PARTS, searchParts } from './palette.js';
import { createPreviewer } from './preview.js';

const RECENT_KEY = 'studbench.recent';
const RECENT_MAX = 8;

function readRecent(storage) {
  try {
    const list = JSON.parse(storage.getItem(RECENT_KEY));
    return Array.isArray(list) ? list.filter((p) => PARTS.some((x) => x.part === p)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** els: { search, category, colour, grid, count, empty }; onPick(part) starts placing. */
export function createPalette(app, els, onPick, storage = localStorage) {
  const previewer = createPreviewer(app.view.THREE, () => app.library);
  const selection = { part: '3001.dat' };
  let recent = readRecent(storage);
  let tiles = [];

  els.category.replaceChildren(new Option('All categories', ''), ...CATEGORIES.map((c) => new Option(c, c)));
  els.colour.replaceChildren(...COLOURS.map((c) => new Option(c.name, String(c.code))));
  els.colour.value = '4';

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
    const number = document.createElement('span');
    number.className = 'part-number';
    number.textContent = p.part.replace('.dat', '');
    button.append(pic, name, number);
    button.addEventListener('click', () => pick(p.part));
    li.append(button);
    return li;
  }

  function render() {
    const found = searchParts(els.search.value, { category: els.category.value, recent });
    const items = found.map(tile);
    els.grid.replaceChildren(...items);
    tiles = [...els.grid.querySelectorAll('.part-tile')];
    refreshPictures();
    els.count.textContent = found.length === 1 ? '1 part' : `${found.length} parts`;
    els.empty.hidden = found.length > 0;
  }

  function pick(part) {
    selection.part = part;
    recent = [part, ...recent.filter((p) => p !== part)].slice(0, RECENT_MAX);
    try { storage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* private mode */ }
    for (const t of tiles) t.setAttribute('aria-pressed', String(t.dataset.part === part));
    onPick(part);
  }

  els.search.addEventListener('input', render);
  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && tiles[0]) { event.preventDefault(); pick(tiles[0].dataset.part); }
  });
  els.category.addEventListener('change', render);
  els.colour.addEventListener('change', refreshPictures);
  document.addEventListener('studbench-library', () => { previewer.reset(); for (const t of tiles) t.querySelector('img').dataset.key = ''; refreshPictures(); });
  render();

  return { selection, previewer, pick, render, get part() { return selection.part; }, get colour() { return colour(); } };
}
