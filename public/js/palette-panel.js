// The parts palette in the page: search, category, colour and a grid of parts with pictures.
// Picking a part starts placing it (editor.js). The choice is app.palette.part / .colour.
// Kids mode (#98) opens with picture tiles of the part groups (part-groups.js), then sub-groups and parts,
// with icon breadcrumbs, a magnifier for the search and colour swatches instead of the list of colours.
// Part names are shown in the interface language where the word table covers it, the English name below.
import { CATEGORIES, COLOURS, PARTS, STARTER_COLOURS, colourName, partName, searchParts } from './palette.js';
import { FAVOURITES, GROUPS, MAX_TILES, groupOf, groupParts } from './part-groups.js';
import { baseOf, catalogue, mediumParts, smallParts, wider } from './kids-catalogue.js';
import { localise } from './part-names.js';
import { leftColours, leftIn, limitToOwned, nearestColour } from './owned-limits.js';
import { createPreviewer } from './preview.js';
import { categoriesOf } from './part-index.js';
import { t } from './i18n.js';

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
  // the warm-up (#154) pauses while the user builds: a part is placed or moved, or a finger or key was busy
  let lastInput = 0;
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) document.addEventListener(type, () => { lastInput = Date.now(); }, { capture: true, passive: true });
  const building = () => (app.editor?.state?.mode ?? 'idle') !== 'idle' || Date.now() - lastInput < 1500;
  // while a finger or button is down the pictures wait (#233): a press-drag is never stuck behind them
  const down = new Set();
  document.addEventListener('pointerdown', (event) => { down.add(event.pointerId); }, { capture: true, passive: true });
  for (const type of ['pointerup', 'pointercancel']) {
    document.addEventListener(type, (event) => {
      down.delete(event.pointerId);
      if (!down.size) previewer.resume();
    }, { capture: true, passive: true });
  }
  const previewer = createPreviewer(app.view.THREE, () => app.library, { busy: building, paused: () => down.size > 0 });
  const selection = { part: '3001.dat' };
  // the highlighted tile means one thing only (#151): this part is being placed right now; the part
  // chosen last (for Add part) is remembered without a highlight
  let placing = null;
  let recent = readRecent(storage);
  let tiles = [];
  let wantStrict = storage.getItem(STRICT_KEY) === '1';
  const owned = () => app.owned?.counts ?? null; // Map "3001|4" -> count, once an export is imported
  const inventory = () => app.editor.model.inventory();
  const strict = () => wantStrict && owned() !== null;

  const kids = () => app.profiles?.kids ?? false; // kids mode (#37): the picture groups (#98)
  const library = () => (kids() ? null : app.partIndex ?? null);
  // kids get the catalogue of their profile (#156): small (hand-picked, the default), medium or all (#98),
  // optionally only what the family owns; "more" widens a search for the moment (`wide`)
  let small = null; // Set of the small catalogue's parts, once public/data/kids-parts.json is read
  let medium = new Set(); // the parts the medium size adds by hand (#184)
  // the common parts come first in a search and an empty list (#216): the kids' catalogue lists (in their
  // order), matched by the part's number without its variant letter (3023b is 3023)
  let commonBases = new Map(); // number -> place in the lists
  const common = (p) => commonBases.get(baseOf(p.part)) ?? -1;
  let wide = null;
  const settings = () => app.profiles?.catalogue?.(app.config) ?? { size: 'all', owned: false };
  const sizeNow = () => {
    const size = wide ?? settings().size;
    return size !== 'all' && !small?.size ? 'all' : size; // without the list (not read yet or broken) everything
  };
  let kidsCache = { key: null, list: [], groups: [] };
  function kidsData() {
    const from = app.partIndex ?? PARTS;
    const allParts = !!app.config?.kidsAllParts;
    const own = settings().owned ? owned() : null;
    const key = [from, allParts, own, small, sizeNow()];
    if (!kidsCache.key || kidsCache.key.some((k, i) => k !== key[i])) {
      const list = catalogue(from, { size: key[4], small: small ?? new Set(), medium, allParts, owned: own });
      kidsCache = { key, list, groups: groupParts(list) };
    }
    return kidsCache;
  }
  const kidsReady = fetch('data/kids-parts.json')
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null)
    .then((json) => {
      medium = mediumParts(json);
      small = smallParts(json);
      commonBases = new Map();
      for (const part of [...small, ...medium]) if (!commonBases.has(baseOf(part))) commonBases.set(baseOf(part), commonBases.size);
      if (!small.size) console.warn('The kids catalogue (data/kids-parts.json) could not be read: kids see every part');
      if (kids() || shown <= PAGE) render(); // grown-ups: the common parts first, unless the list was scrolled on
    });
  const available = () => (kids() ? kidsData().list : library() ?? PARTS);
  const GROUP = 'group:';
  function fillCategories() {
    const keep = els.category.value;
    const list = library() ? categoriesOf(library()) : CATEGORIES;
    const groups = document.createElement('optgroup');
    groups.label = t('palette_panel.groups');
    groups.dataset.kind = 'groups';
    groups.append(...GROUPS.filter((g) => g.id !== 'favourites').map((g) => new Option(`${g.icon} ${t(`group.${g.id}`)}`, GROUP + g.id)));
    const categories = document.createElement('optgroup');
    categories.label = t('palette_panel.ldraw_categories');
    categories.dataset.kind = 'ldraw';
    categories.append(...list.map((c) => new Option(localise(c).text, c)));
    els.category.replaceChildren(new Option(t('palette_panel.all_categories'), ''), groups, categories);
    els.category.value = [...els.category.options].some((o) => o.value === keep) ? keep : '';
  }
  fillCategories();
  function sourceNote() {
    if (!els.source) return;
    let text = '';
    if (kids()) text = '';
    else if (library()) text = '';
    else if (app.indexProgress && app.library && app.partIndex === undefined) {
      text = t('palette_panel.listing', { done: app.indexProgress.done.toLocaleString('en'), total: app.indexProgress.total.toLocaleString('en') });
    } else if (app.library && app.partIndex === null) {
      text = app.indexError
        ? t('palette_panel.index_failed', { error: app.indexError, count: PARTS.length })
        : t('palette_panel.index_pending', { count: PARTS.length });
    } // without a library the note about the pictures says it (#91); one line of words is enough (#101)
    els.source.textContent = text;
    els.source.hidden = !text;
  }
  function fillColours() {
    const keep = els.colour.value || '4';
    const offered = COLOURS.filter((c) => !kids() || STARTER_COLOURS.includes(c.code));
    els.colour.replaceChildren(...offered.map((c) => new Option(colourName(c.code), String(c.code))));
    els.colour.value = [...els.colour.options].some((o) => o.value === keep) ? keep : els.colour.options[0].value;
    // kids mode: a swatch per colour, its name only as tooltip and accessible name
    els.swatches?.replaceChildren(...offered.map((c) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'swatch', title: colourName(c.code) });
      b.dataset.colour = String(c.code);
      b.style.backgroundColor = `#${c.rgb.toString(16).padStart(6, '0')}`;
      b.setAttribute('aria-label', colourName(c.code));
      b.addEventListener('click', () => {
        els.colour.value = String(c.code);
        els.colour.dispatchEvent(new Event('change'));
      });
      return b;
    }));
    markSwatch();
  }
  function markSwatch() {
    for (const b of els.swatches?.children ?? []) b.setAttribute('aria-pressed', String(b.dataset.colour === els.colour.value));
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
    // a few words in the status line; the first reason in full as tooltip, every card has its own (#101)
    els.failed.textContent = t(n === 1 ? 'palette_panel.pictures_missing_one' : 'palette_panel.pictures_missing_other', { count: n });
    els.failed.title = t(n === 1 ? 'palette_panel.picture_failed_one' : 'palette_panel.picture_failed_other', { count: n, name: partName(part), number: part.replace('.dat', ''), reason });
  }
  function markMissing(tile, reason) {
    const why = tile.querySelector('.part-why');
    why.hidden = !reason;
    why.textContent = reason ? '!' : '';
    why.title = reason;
    why.setAttribute('aria-label', reason ? t('palette_panel.no_picture', { reason }) : '');
    if (reason) tile.setAttribute('aria-description', t('palette_panel.no_picture', { reason })); else tile.removeAttribute('aria-description');
  }

  // the pictures of the tiles near the view are asked for (#154); a tile that leaves the view before its
  // picture is drawn withdraws its request, so a fast scroll draws what is on screen now, not what was
  const asked = new WeakMap(); // tile -> AbortController of its request
  const near = new Set(); // tiles near the view
  const scroller = els.grid.closest('.palette-scroll');
  const watcher = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((seen) => {
      for (const e of seen) {
        e.target.dataset.near = String(e.isIntersecting); // seen by the observer: tests wait for it (#208)
        if (e.isIntersecting) { near.add(e.target); fill(e.target); } else { near.delete(e.target); withdraw(e.target); }
      }
    }, { root: scroller, rootMargin: '300px 0px' })
    : null;
  function withdraw(tile) {
    const request = asked.get(tile);
    if (!request) return;
    request.abort();
    asked.delete(tile);
    if (tile.dataset.preview === 'drawing') tile.dataset.preview = 'waiting';
  }
  function watch(list) {
    if (!watcher || !app.library) { list.forEach(fill); return; } // no library: every card says so at once
    for (const tile of list) {
      tile.dataset.preview = 'waiting'; // the silhouette until the tile comes near the view
      delete tile.dataset.near; // until the observer has seen it
      watcher.observe(tile);
    }
  }
  function unwatch() {
    for (const tile of tiles) withdraw(tile);
    near.clear();
    watcher?.disconnect();
  }

  async function fill(tile) {
    const img = tile.querySelector('img');
    const key = `${colour()} ${tile.dataset.part}`;
    if (!app.library) { tile.dataset.preview = 'none'; pictureNote(); return; }
    if (img.dataset.key === key) return;
    asked.get(tile)?.abort(); // a request for another colour
    const request = new AbortController();
    asked.set(tile, request);
    tile.dataset.preview = 'drawing'; // a neutral placeholder shows until the picture is there
    try {
      const url = await previewer.preview(tile.dataset.part, colour(), { signal: request.signal });
      if (asked.get(tile) === request) asked.delete(tile);
      if (key !== `${colour()} ${tile.dataset.part}`) return; // the colour changed meanwhile: a newer fill follows
      img.src = url;
      img.dataset.key = key;
      img.hidden = false;
      tile.dataset.preview = 'ready';
      markMissing(tile, '');
    } catch (err) {
      if (err.name === 'AbortError') return; // the tile left the view: asked again when it comes back
      if (asked.get(tile) === request) asked.delete(tile);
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

  // the pictures of the tiles near the view again (another colour or library); the others follow when seen
  function refreshPictures() {
    for (const t of watcher && app.library ? tiles.filter((x) => near.has(x)) : tiles) fill(t);
  }

  // where kids are in the groups: [] (all groups), [group] (its sub-groups or parts), [group, sub-group]
  let path = [];
  let finding = false; // kids mode: the search field is open (magnifier)
  const groupById = (id) => kidsData().groups.find((g) => g.id === id) ?? null;
  /** In kids mode: the groups or sub-groups to show as picture tiles, or null when parts are shown. */
  function kidsTiles() {
    if (!kids() || (finding && els.search.value.trim())) return null;
    const group = groupById(path[0]);
    if (!group) return kidsData().groups.map((g) => ({ ...g, level: 'group' }));
    if (group.subgroups && !path[1]) return group.subgroups.map((s) => ({ ...s, picture: s.parts[0].part, level: 'sub' }));
    return null;
  }
  // "more" at the end of a kids list (#156): the rest of a long sub-group, or a search in the next size
  let showAll = false;
  let moreAction = null; // 'all' | 'wider' | null
  function kidsParts() {
    if (finding && els.search.value.trim()) {
      moreAction = wider(sizeNow()) ? 'wider' : null;
      return searchParts(els.search.value, { parts: available(), common });
    }
    const group = groupById(path[0]);
    const sub = group?.subgroups?.find((s) => s.id === path[1]);
    const parts = (sub ?? group)?.parts ?? [];
    moreAction = showAll || parts.length <= MAX_TILES ? null : 'all';
    return moreAction ? parts.slice(0, MAX_TILES) : parts;
  }
  function moreTile() {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'group-tile more-tile';
    button.dataset.more = moreAction;
    const label = t('palette_panel.more');
    button.setAttribute('aria-label', label);
    button.title = label;
    const pic = document.createElement('span');
    pic.className = 'group-pic';
    const icon = document.createElement('span');
    icon.className = 'group-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '➕';
    pic.append(icon);
    button.append(pic);
    button.addEventListener('click', () => {
      if (button.dataset.more === 'all') showAll = true;
      else wide = wider(sizeNow());
      render();
    });
    li.append(button);
    return li;
  }
  /** Back to the plain catalogue: a new place in the groups or a new search. */
  function narrow() {
    showAll = false;
    wide = null;
  }

  function candidates() {
    moreAction = null;
    if (kids()) return kidsParts();
    const category = els.category.value;
    if (category.startsWith(GROUP)) {
      const id = category.slice(GROUP.length);
      return searchParts(els.search.value, { recent, common, parts: available().filter((p) => groupOf(p) === id) });
    }
    return searchParts(els.search.value, { category, recent, common, parts: available() });
  }

  function leftText(part) {
    const n = leftIn(owned(), inventory(), part, colour());
    return n > 0 ? t('palette_panel.left', { n }) : t('palette_panel.none_left', { colour: colourName(colour()) });
  }

  function tile(p) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'part-tile';
    button.dataset.part = p.part;
    button.dataset.preview = 'drawing';
    button.setAttribute('aria-pressed', String(p.part === placing));
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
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
    const local = localise(p.name).text; // in the interface language (#98); the English name stays below
    name.textContent = local;
    const english = document.createElement('span');
    english.className = 'part-en';
    english.hidden = local === p.name;
    english.textContent = local === p.name ? '' : p.name;
    if (local !== p.name) button.title = t('palette_panel.english_name', { name: p.name });
    const left = document.createElement('span');
    left.className = 'part-left';
    left.hidden = !strict();
    left.textContent = strict() ? leftText(p.part) : '';
    const number = document.createElement('span');
    number.className = 'part-number';
    number.textContent = p.part.replace('.dat', '');
    button.append(pic, name, english, number, left);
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
    else if (moreAction) els.grid.append(moreTile());
    const fresh = page.map((li) => li.querySelector('.part-tile'));
    tiles.push(...fresh);
    watch(fresh);
  }

  // kids mode: picture tiles of the groups and sub-groups (#98); the picture is a part drawn in the
  // chosen colour, the emoji shows until then (or when the library has no picture of it)
  let groupTiles = [];
  function groupTile(g) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'group-tile';
    button.dataset[g.level === 'group' ? 'group' : 'subgroup'] = g.id;
    button.dataset.picture = g.picture;
    const label = t(`${g.level === 'group' ? 'group' : 'subgroup'}.${g.id}`);
    button.setAttribute('aria-label', label);
    button.title = label;
    const pic = document.createElement('span');
    pic.className = 'group-pic';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.hidden = true;
    const icon = document.createElement('span');
    icon.className = 'group-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = g.icon;
    pic.append(img, icon);
    button.append(pic);
    button.addEventListener('click', () => {
      path = g.level === 'group' ? [g.id] : [path[0], g.id];
      narrow();
      render();
      els.grid.closest('.palette-scroll')?.scrollTo?.({ top: 0 });
    });
    li.append(button);
    return li;
  }
  async function fillGroup(tile) {
    if (!app.library) { tile.dataset.preview = 'none'; return; }
    const img = tile.querySelector('img');
    const key = `${colour()} ${tile.dataset.picture}`;
    if (img.dataset.key === key) return;
    try {
      const url = await previewer.preview(tile.dataset.picture, colour());
      if (key !== `${colour()} ${tile.dataset.picture}`) return;
      img.src = url;
      img.dataset.key = key;
      img.hidden = false;
      tile.dataset.preview = 'ready';
    } catch {
      tile.dataset.preview = 'missing'; // the emoji stays
    }
  }
  function crumbs() {
    if (!els.crumbs) return;
    const group = kids() ? GROUPS.find((g) => g.id === path[0]) : null;
    els.home.disabled = !path.length && !finding;
    els.home.setAttribute('aria-pressed', String(!path.length && !finding));
    els.group.hidden = !group || !path[1];
    if (group) {
      els.group.querySelector('.kids-crumb-icon').textContent = group.icon;
      els.group.setAttribute('aria-label', t(`group.${group.id}`));
      els.group.title = t(`group.${group.id}`);
    }
    els.find.setAttribute('aria-pressed', String(finding));
    els.palette?.toggleAttribute('data-finding', kids() && finding);
  }

  function render() {
    els.strict.checked = strict();
    els.strict.disabled = owned() === null;
    crumbs();
    const pictures = kidsTiles();
    groupTiles = [];
    unwatch();
    if (pictures) {
      found = [];
      shown = 0;
      tiles = [];
      els.grid.replaceChildren(...pictures.map(groupTile));
      groupTiles = [...els.grid.querySelectorAll('.group-tile')];
      groupTiles.forEach(fillGroup);
      els.count.textContent = '';
      els.empty.hidden = true;
      sourceNote();
      return;
    }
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
    els.count.textContent = t(`palette_panel.count${strict() ? '_owned' : ''}_${n === 1 ? 'one' : 'other'}`, { n: n.toLocaleString('en') });
    els.empty.hidden = n > 0;
  }

  /** In the strict mode: why a part may not be placed in a colour (or ''). */
  function allow(spec) {
    if (!strict()) return '';
    if (leftIn(owned(), inventory(), spec.part, spec.colour) > 0) return '';
    return t('palette_panel.not_allowed', { part: partName(spec.part), colour: colourName(spec.colour) });
  }

  // the colour of a part that has none left: the nearest colour of it you own, said in words
  function substituteColour(part) {
    els.note.textContent = '';
    if (!strict() || leftIn(owned(), inventory(), part, colour()) > 0) return;
    const options = leftColours(owned(), inventory(), part).map((c) => c.colour);
    const to = nearestColour(colour(), options);
    if (to === null || !COLOURS.some((c) => c.code === to)) return;
    els.note.textContent = t('palette_panel.substituted', { part: partName(part), from: colourName(colour()), to: colourName(to) });
    els.colour.value = String(to);
    els.colour.dispatchEvent(new Event('change'));
  }

  function pick(part) {
    selection.part = part;
    substituteColour(part);
    recent = [part, ...recent.filter((p) => p !== part)].slice(0, RECENT_MAX);
    try { storage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* private mode */ }
    onPick(part);
  }

  // another profile or kids mode switched: the groups from the start, the starter colours, no search
  document.addEventListener('studbench-kids', () => {
    narrow();
    if (kids()) {
      els.search.value = '';
      els.category.value = '';
    }
    path = [];
    finding = false;
    fillColours();
    fillCategories();
    render();
    warmUp();
  });
  // kids mode's breadcrumbs: all groups, the group of the sub-group shown, and the magnifier
  els.home?.addEventListener('click', () => { path = []; finding = false; els.search.value = ''; narrow(); render(); });
  els.group?.addEventListener('click', () => { path = path.slice(0, 1); narrow(); render(); });
  // another catalogue size or "only what we have" (#156)
  document.addEventListener('studbench-catalogue', () => { narrow(); render(); warmUp(); });
  els.find?.addEventListener('click', () => {
    finding = !finding;
    if (!finding) els.search.value = '';
    render();
    if (finding) els.search.focus();
  });
  els.search.addEventListener('input', render);
  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && tiles[0]) { event.preventDefault(); pick(tiles[0].dataset.part); }
  });
  els.category.addEventListener('change', render);
  els.colour.addEventListener('change', () => { markSwatch(); refreshPictures(); groupTiles.forEach(fillGroup); refreshCounts(); });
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
    for (const t of [...tiles, ...groupTiles]) t.querySelector('img').dataset.key = '';
    const shownTiles = tiles;
    unwatch();
    watch(shownTiles);
    groupTiles.forEach(fillGroup);
    warmUp();
  });
  // the warm-up (#154): the pictures of the kids groups and the most used parts are drawn in the background
  // while the page is idle, so they are there when a child opens a group. config.pictureWarmup: "kids"
  // (default: in kids mode), "always" or "off".
  function warmUp() {
    const setting = app.config?.pictureWarmup ?? 'kids';
    if (!app.library || setting === 'off' || (setting === 'kids' && !kids())) return;
    const { groups } = kidsData();
    const offered = new Set(available().map((e) => e.part));
    const parts = [
      ...groups.map((g) => g.picture),
      ...groups.flatMap((g) => g.subgroups?.map((sub) => sub.parts[0].part) ?? []),
      ...recent,
      ...FAVOURITES.filter((p) => offered.has(p)),
      ...groups.flatMap((g) => (g.subgroups ?? [g]).flatMap((sub) => sub.parts.slice(0, 12).map((e) => e.part))),
    ];
    previewer.warm([...new Set(parts)]);
  }
  // the note's buttons open the parts library's ways in (#91)
  els.getLibrary?.addEventListener('click', () => document.getElementById('library-change').click());
  pictureNote();
  // the library's list of all parts replaces the built-in ones (#90)
  document.addEventListener('studbench-index', () => { fillCategories(); render(); warmUp(); });
  document.addEventListener('studbench-index-progress', sourceNote);
  render();

  /** The part being placed (null: none); the editor tells it each time its mode changes. */
  function showPlacing(part) {
    placing = part;
    for (const t of tiles) t.setAttribute('aria-pressed', String(t.dataset.part === part));
  }

  return { showPlacing, kidsReady, get path() { return [...path]; }, selection, showMore, get shown() { return shown; }, previewer, pick, render, allow, get part() { return selection.part; }, get colour() { return colour(); } };
}
