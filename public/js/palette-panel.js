// The parts palette in the page: search, category, colour and a grid of parts with pictures.
// Picking a part starts placing it (editor.js). The choice is app.palette.part / .colour.
import { CATEGORIES, COLOURS, PARTS, STARTER_COLOURS, STARTER_PARTS, colourName, partName, searchParts } from './palette.js';
import { leftColours, leftIn, limitToOwned, nearestColour } from './owned-limits.js';
import { createPreviewer } from './preview.js';
import { categoriesOf } from './part-index.js';

const RECENT_KEY = 'studbench.recent';
const RECENT_MAX = 8;
const STRICT_KEY = 'studbench.strict';
const PAGE = 60; // cards drawn at a time; more follow while the list is scrolled (#90)

function readRecent(storage) {
  try {
    const list = JSON.parse(storage.getItem(RECENT_KEY));
    return Array.isArray(list) ? list.filter((p) => typeof p === 'string' && /^[\w-]+\.dat$/.test(p)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/**
 * els: { search, category, colour, grid, count, empty, strict, note, source }; onPick(part) starts placing.
 * The list is the loaded library's index (app.partIndex, #90), or the built-in parts until it is there.
 */
export function createPalette(app, els, onPick, storage = localStorage) {
  const previewer = createPreviewer(app.view.THREE, () => app.library);
  const selection = { part: '3001.dat' };
  let recent = readRecent(storage);
  let tiles = [];
  let wantStrict = storage.getItem(STRICT_KEY) === '1';
  const owned = () => app.owned?.counts ?? null; // Map "3001|4" -> count, once an export is imported
  const inventory = () => app.editor.model.inventory();
  const strict = () => wantStrict && owned() !== null;

  const kids = () => app.profiles?.kids ?? false; // the starter palette (#37)
  const library = () => (kids() ? null : app.partIndex ?? null);
  const available = () => (kids() ? PARTS.filter((p) => STARTER_PARTS.includes(p.part)) : library() ?? PARTS);
  function fillCategories() {
    const keep = els.category.value;
    const list = library() ? categoriesOf(library()) : CATEGORIES;
    els.category.replaceChildren(new Option('All categories', ''), ...list.map((c) => new Option(c, c)));
    els.category.value = list.includes(keep) ? keep : '';
  }
  fillCategories();
  function sourceNote() {
    if (!els.source) return;
    let text = '';
    if (kids()) text = '';
    else if (library()) text = '';
    else if (app.indexProgress && app.library && app.partIndex === undefined) {
      text = `Listing the parts of the library: ${app.indexProgress.done.toLocaleString('en')} of ${app.indexProgress.total.toLocaleString('en')}…`;
    } else if (app.library && app.partIndex === null) {
      text = app.indexError
        ? `The library's list of parts could not be read (${app.indexError}); showing ${PARTS.length} common parts.`
        : `The server has not listed its parts yet; it does at its next start. Showing ${PARTS.length} common parts.`;
    } else if (!app.library) text = `${PARTS.length} common parts built in. With the parts library, all its parts are listed here.`;
    els.source.textContent = text;
    els.source.hidden = !text;
  }
  function fillColours() {
    const keep = els.colour.value || '4';
    els.colour.replaceChildren(...COLOURS.filter((c) => !kids() || STARTER_COLOURS.includes(c.code)).map((c) => new Option(c.name, String(c.code))));
    els.colour.value = [...els.colour.options].some((o) => o.value === keep) ? keep : els.colour.options[0].value;
  }
  fillColours();

  const colour = () => Number(els.colour.value);

  // why pictures are missing, said once above the cards (#91): no library, or the parts that failed
  const failed = new Map(); // part -> reason
  function pictureNote() {
    if (els.pictures) els.pictures.hidden = !!app.library;
    if (!els.failed) return;
    const n = failed.size;
    els.failed.hidden = n === 0 || !app.library;
    if (!n) return;
    const [part, reason] = [...failed][0];
    els.failed.textContent = `${n === 1 ? '1 picture' : `${n} pictures`} could not be drawn: ${partName(part)} (${part.replace('.dat', '')}): ${reason}${n > 1 ? ' (and others; each card says why)' : ''}`;
  }
  function markMissing(tile, reason) {
    const why = tile.querySelector('.part-why');
    why.hidden = !reason;
    why.textContent = reason ? '!' : '';
    why.title = reason;
    why.setAttribute('aria-label', reason ? `No picture: ${reason}` : '');
    if (reason) tile.setAttribute('aria-description', `No picture: ${reason}`); else tile.removeAttribute('aria-description');
  }

  async function fill(tile) {
    const img = tile.querySelector('img');
    const key = `${colour()} ${tile.dataset.part}`;
    if (!app.library) { tile.dataset.preview = 'none'; pictureNote(); return; }
    if (img.dataset.key === key) return;
    tile.dataset.preview = 'drawing'; // a neutral placeholder shows until the picture is there
    try {
      const url = await previewer.preview(tile.dataset.part, colour());
      if (key !== `${colour()} ${tile.dataset.part}`) return; // the colour changed meanwhile: a newer fill follows
      img.src = url;
      img.dataset.key = key;
      img.hidden = false;
      tile.dataset.preview = 'ready';
      markMissing(tile, '');
    } catch (err) {
      if (key !== `${colour()} ${tile.dataset.part}` || !tile.isConnected) return; // another list is shown by now
      img.dataset.error = err.message;
      img.hidden = true; // the part is not in this library: the name and number still work
      tile.dataset.preview = 'missing';
      markMissing(tile, err.message);
      if (!failed.has(tile.dataset.part)) console.warn(`No picture for ${tile.dataset.part}: ${err.message}`);
      failed.set(tile.dataset.part, err.message);
      pictureNote();
    }
  }

  // pictures are drawn one after the other (and cached), in the order of the list
  function refreshPictures(list = tiles) {
    for (const t of list) fill(t);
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
    const why = document.createElement('span'); // shown when the picture cannot be drawn (#91)
    why.className = 'part-why';
    why.setAttribute('role', 'img');
    why.hidden = true;
    pic.append(img, why);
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

  // the cards are drawn a page at a time: a marker after the last card asks for the next page when it
  // comes near the view (scrolling with a finger or the wheel alike), so pictures are drawn ahead
  let found = [];
  let shown = 0;
  const more = document.createElement('li');
  more.className = 'part-more';
  more.setAttribute('aria-hidden', 'true');
  const observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) showMore(); }, { root: els.grid.closest('.palette-scroll'), rootMargin: '600px' })
    : null;
  function showMore() {
    if (shown >= found.length) return;
    const page = found.slice(shown, shown + PAGE).map(tile);
    shown += page.length;
    more.remove();
    els.grid.append(...page);
    if (shown < found.length) els.grid.append(more);
    const fresh = page.map((li) => li.querySelector('.part-tile'));
    tiles.push(...fresh);
    refreshPictures(fresh);
  }

  function render() {
    els.strict.checked = strict();
    els.strict.disabled = owned() === null;
    found = candidates();
    if (strict()) found = limitToOwned(found, owned(), inventory());
    failed.clear(); // the summary speaks of the cards in this list only (#91)
    pictureNote();
    shown = 0;
    tiles = [];
    els.grid.replaceChildren();
    showMore();
    observer?.observe(more);
    sourceNote();
    const n = found.length;
    els.count.textContent = `${n === 1 ? '1 part' : `${n.toLocaleString('en')} parts`}${strict() ? ' you own' : ''}`;
    els.empty.hidden = n > 0;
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
    fillCategories();
    render();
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
    const before = found.map((p) => p.part).join();
    const now = limitToOwned(candidates(), owned(), inventory()).map((p) => p.part).join();
    if (before !== now) { render(); return; }
    for (const t of tiles) t.querySelector('.part-left').textContent = leftText(t.dataset.part);
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(() => (strict() ? refreshCounts() : render()), 100); };
  app.editor.model.subscribe(later);
  document.addEventListener('studbench-owned', render);
  document.addEventListener('studbench-library', () => {
    previewer.reset();
    failed.clear();
    pictureNote();
    for (const t of tiles) t.querySelector('img').dataset.key = '';
    refreshPictures();
  });
  // the note's buttons open the parts library's ways in (#91)
  els.getLibrary?.addEventListener('click', () => document.getElementById('library-change').click());
  pictureNote();
  // the library's list of all parts replaces the built-in ones (#90)
  document.addEventListener('studbench-index', () => { fillCategories(); render(); });
  document.addEventListener('studbench-index-progress', sourceNote);
  render();

  return { selection, showMore, get shown() { return shown; }, previewer, pick, render, allow, get part() { return selection.part; }, get colour() { return colour(); } };
}
