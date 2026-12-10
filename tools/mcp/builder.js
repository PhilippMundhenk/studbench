// What the MCP tools do (#147), without the protocol: one building session on the shared model
// folder. It uses the app's own modules, so a model built here is the one the browser shows: the
// model (model.js), LDraw files (ldraw-io.js), stud snapping and collisions (snap.js), the stability
// check (stability.js), the baseplate (baseplate.js), the palette's search (palette.js) and the part
// names in six languages (part-names.js, #98).
//
// The file is the truth: before every step the session reads the open model's file again, so a
// change made in a browser is not lost (the part numbers then start again at 1, and the answer says so).
// Every change is written at once, so a browser that has the model open shows it (live-reload.js).
// Errors are BuildError with a text the AI can act on ("cannot go there: overlaps part 7").
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Model, normalizeRotation } from '../../public/js/model.js';
import { parseLdraw, rebase, writeLdr, writeMpd } from '../../public/js/ldraw-io.js';
import { footprint, insideBaseplate, overlaps, partBox, placement, setPlate } from '../../public/js/snap.js';
import { checkStability } from '../../public/js/stability.js';
import { fromConfig, normalize as normalizePlate } from '../../public/js/baseplate.js';
import { COLOURS, searchParts } from '../../public/js/palette.js';
import { localise, usePartWords } from '../../public/js/part-names.js';
import { LANGUAGES } from '../../public/js/i18n.js';
import { BRICK, PLATE, STUD } from '../../public/js/coords.js';
import { sameParts } from '../../public/js/live-reload.js';
import { checkName as checkModelName } from './workspace.js';

export class BuildError extends Error {}

const PART_WORDS = resolve(import.meta.dirname, '../../public/i18n/parts');
const EPS = 0.5;

/** The text of an export or a model: an .mpd when there are groups or the file was one (as the browser keeps it). */
export const modelText = (parts, meta) => (parts.some((p) => p.group) || meta.origin?.mpd ? writeMpd : writeLdr)(parts, meta);

/**
 * Somebody else's model keeps its header, embedded files and licence (#149, files.js): its `origin`,
 * counted as unchanged as it was read. A model made in Studbench or here (no licence or history of its
 * own, no other author) has none and is written as before.
 */
export function originOf(parsed, { name, baseplate, author = '' }) {
  const o = parsed.origin;
  const mine = !o || (o.own && !o.licence && !o.history && ['', 'Unknown', author].includes(parsed.author));
  return mine ? null : rebase(o, parsed.parts, { name, baseplate });
}

/** Loads a language's word table (#98) for the palette's search; English needs none. */
async function partWords(language) {
  if (!language || language === 'en') return null;
  try {
    return JSON.parse(await readFile(resolve(PART_WORDS, `${language}.json`), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * A session. `workspace` from workspace.js, `library` from library.js, `config` the MCP settings
 * ({ profile, author, baseplate, baseplateColour }).
 */
export function createBuilder({ workspace, library, config = {} }) {
  let profile = config.profile || 'main';
  let open = null; // { name, model, baseplate, text }

  function need() {
    if (!open) throw new BuildError('No model is open. Use new_model or open_model first (list_models shows the models).');
    return open;
  }

  /** Reads the open model's file again; true when it changed outside this session (the ids are new). */
  async function refresh() {
    const current = need();
    const stored = await workspace.read(profile, current.name);
    if (!stored) throw new BuildError(`The model "${current.name}" is no longer in the models folder (removed in Studbench?). Open or start another one.`);
    if (stored.ldr === current.text) return false;
    const parsed = parseLdraw(stored.ldr);
    const before = current.model.parts;
    current.model = Model.fromJSON({ parts: parsed.parts });
    current.baseplate = parsed.baseplate ?? current.baseplate;
    current.origin = originOf(parsed, { name: current.name, baseplate: current.baseplate, author: config.author });
    current.text = stored.ldr;
    return !sameParts(before, current.model.parts);
  }

  async function save() {
    const current = need();
    const text = modelText(current.model.parts, { name: current.name, author: config.author ?? '', baseplate: current.baseplate, origin: current.origin });
    await workspace.write(profile, current.name, text);
    current.text = text;
  }

  /** The size of a part, or an error that says what to do. */
  async function sizeOf(part) {
    const size = await library.sizeOf(part);
    if (!size) throw new BuildError(`The part ${part} is not in the LDraw library. Use search_parts to find a part number.`);
    return size;
  }

  const partFile = (part) => {
    const name = String(part ?? '').trim().toLowerCase();
    if (!/^[\w-]+(\.dat)?$/.test(name)) throw new BuildError(`"${part}" is not a part number. Use a number such as 3001 (search_parts finds them).`);
    return name.endsWith('.dat') ? name : `${name}.dat`;
  };

  /** A colour code from a number or a name ("red", "Light Bluish Grey"). */
  async function colourCode(colour) {
    if (Number.isInteger(colour) && colour >= 0) return colour;
    const text = String(colour ?? '').trim().toLowerCase().replace(/[_\s]+/g, ' ').replace(/gray/g, 'grey');
    if (/^\d+$/.test(text)) return Number(text);
    const all = [...COLOURS.map((c) => ({ code: c.code, name: c.name })), ...(await library.colours())];
    const found = all.find((c) => c.name.toLowerCase().replace(/gray/g, 'grey') === text);
    if (!found) throw new BuildError(`"${colour}" is not a colour Studbench knows. Use a colour code or a name from list_colours.`);
    return found.code;
  }

  /** The boxes of the other parts (id, box), with their sizes. */
  async function others(model, except = null) {
    const list = [];
    for (const p of model.parts) {
      if (p.id === except) continue;
      const size = await library.sizeOf(p.part);
      if (size) list.push({ id: p.id, box: partBox(size, p.position, p.rotation, p.swing ?? 0) });
    }
    return list;
  }

  /** Why a box cannot go where it is ('' when it can). */
  function problem(box, list) {
    setPlate(open.baseplate);
    if (box.max.y > EPS) return 'it would be below the top of the baseplate';
    if (!insideBaseplate(box)) {
      return open.baseplate.none ? 'it is too far from the middle of the ground' : `it is outside the ${open.baseplate.width} x ${open.baseplate.depth} baseplate`;
    }
    const hit = list.filter((o) => overlaps(box, o.box)).map((o) => o.id);
    if (hit.length) return `it overlaps part${hit.length > 1 ? 's' : ''} ${hit.join(', ')}`;
    return '';
  }

  const half = () => ({ x: (open.baseplate.width * STUD) / 2, z: (open.baseplate.depth * STUD) / 2 });
  /** The stud column and row of a box's corner on the baseplate grid. */
  const cell = (box) => ({ column: Math.round((box.min.x + half().x) / STUD), row: Math.round((box.min.z + half().z) / STUD) });

  /** The centre for a footprint whose corner stud (lowest column and row) is at column, row of the plate grid. */
  function centreAt(column, row, size, rotation) {
    const f = footprint(size, rotation);
    return { x: -half().x + column * STUD + (f.w * STUD) / 2, z: -half().z + row * STUD + (f.d * STUD) / 2 };
  }

  /** Where a part goes for the place_part arguments: { position, rotation }. */
  async function target(args, size, rotation, model) {
    const modes = ['position', 'on_baseplate', 'on_top_of'].filter((k) => args[k] !== undefined && args[k] !== null);
    if (modes.length !== 1) throw new BuildError('Give exactly one of position, on_baseplate or on_top_of.');
    if (args.position) {
      const { x, y, z } = args.position;
      if (![x, y, z].every(Number.isFinite)) throw new BuildError('position needs x, y and z in LDraw units (y is negative upwards; a brick on the baseplate has y = -24).');
      return { x, y, z };
    }
    if (args.on_baseplate) {
      const { column = 0, row = 0 } = args.on_baseplate;
      const c = centreAt(column, row, size, rotation);
      return placement({ ...c, surface: 0 }, size, rotation).position;
    }
    const { part: id, column = 0, row = 0 } = args.on_top_of;
    const below = model.get(id);
    if (!below) throw new BuildError(`There is no part ${id}. describe_model lists the parts and their numbers.`);
    const belowSize = await sizeOf(below.part);
    const box = partBox(belowSize, below.position, below.rotation, below.swing ?? 0);
    const base = cell(box);
    const c = centreAt(base.column + column, base.row + row, size, rotation);
    return placement({ ...c, surface: below.position.y }, size, rotation).position;
  }

  /** A part as the tools report it. */
  async function info(p) {
    const size = await library.sizeOf(p.part);
    const box = size ? partBox(size, p.position, p.rotation, p.swing ?? 0) : null;
    const f = size ? footprint(size, p.rotation) : null;
    return {
      id: p.id,
      part: p.part.replace(/\.dat$/, ''),
      name: (await library.index()).find((e) => e.part === p.part)?.name ?? p.part.replace(/\.dat$/, ''),
      colour: p.colour,
      position: p.position,
      rotation: p.rotation,
      ...(p.swing ? { swing: p.swing } : {}),
      ...(f ? { studs: `${f.w} x ${f.d}`, corner: cell(box), height: size.h, top: p.position.y, bottom: p.position.y + size.h } : { note: 'not in the library' }),
      ...(p.group ? { group: p.group } : {}),
    };
  }

  /** Puts a changed part in place after the checks, or explains why it cannot go there. */
  async function settle(id, position, rotation, { force = false } = {}) {
    const current = need();
    const p = current.model.get(id);
    const size = await sizeOf(p.part);
    const box = partBox(size, position, rotation, p.swing ?? 0); // a door keeps its swing (#153)
    const why = problem(box, await others(current.model, id));
    if (why && !force) throw new BuildError(`Cannot go there: ${why}.`);
    current.model.update(id, { position, rotation });
    await save();
    return { part: await info(current.model.get(id)), ...(why ? { warning: `placed anyway: ${why}` } : {}) };
  }

  const renumbered = (changed) => (changed ? { note: 'The model was changed outside this session (for example in Studbench), so the part numbers were read again; use describe_model.' } : {});

  async function floatingNote(id) {
    const { floating } = checkStability(open.model.parts, sizeTable());
    return floating.includes(id) ? { warning: 'This part is not connected to the baseplate (it floats). Put it on top of a part or on the baseplate.' } : {};
  }

  let sizes = new Map();
  const sizeTable = () => (part) => sizes.get(part);
  async function loadSizes() {
    sizes = new Map();
    for (const p of need().model.parts) sizes.set(p.part, await library.sizeOf(p.part));
  }

  return {
    get profile() { return profile; },
    get open() { return open ? { name: open.name, parts: open.model.size } : null; },
    /** The current model's parts and baseplate (render, export). */
    async snapshot() {
      await refresh();
      return { name: open.name, parts: open.model.parts, baseplate: open.baseplate, text: open.text, author: config.author ?? '', origin: open.origin };
    },

    async searchParts({ query = '', language = '', category = '', limit = 20 } = {}) {
      const entries = await library.index();
      if (!entries.length) throw new BuildError('The LDraw parts library is missing or empty. Download it in Studbench first (or point the MCP server at it).');
      const tried = language ? [language] : ['en', ...Object.keys(LANGUAGES).filter((l) => l !== 'en')];
      let found = [];
      let used = tried[0];
      for (const lang of tried) {
        if (!(lang in LANGUAGES)) throw new BuildError(`Unknown language "${lang}". Use one of ${Object.keys(LANGUAGES).join(', ')}.`);
        usePartWords(await partWords(lang));
        try {
          found = searchParts(query, { category, parts: entries }).map((e) => (lang === 'en' ? e : { ...e, localName: localise(e.name).text }));
        } finally {
          usePartWords(null);
        }
        used = lang;
        if (found.length) break;
      }
      const max = Math.max(1, Math.min(100, limit));
      return {
        language: used,
        total: found.length,
        parts: await Promise.all(found.slice(0, max).map(async (e) => {
          const size = await library.sizeOf(e.part);
          return { part: e.part.replace(/\.dat$/, ''), name: e.name, ...(e.localName ? { localName: e.localName } : {}), category: e.category, ...(size ? { studs: `${size.w} x ${size.d}`, height: size.h } : {}) };
        })),
      };
    },

    async listColours({ all = false } = {}) {
      const known = await library.colours();
      const common = COLOURS.map((c) => ({ code: c.code, name: c.name, rgb: known.find((l) => l.code === c.code)?.rgb ?? `#${c.rgb.toString(16).padStart(6, '0').toUpperCase()}`, common: true }));
      if (!all) return { colours: common };
      const rest = known.filter((c) => !COLOURS.some((k) => k.code === c.code) && c.code !== 16 && c.code !== 24).map((c) => ({ ...c, common: false }));
      return { colours: [...common, ...rest] };
    },

    async listModels({ profile: p } = {}) {
      const id = p || profile;
      return { profile: id, profiles: await workspace.profiles(), models: await workspace.list(id), open: open?.name ?? null };
    },

    async newModel({ name, profile: p, baseplate } = {}) {
      const id = p || profile;
      const clean = checkModelName(name);
      const existing = (await workspace.list(id)).find((m) => m.name === clean);
      if (existing) throw new BuildError(`There is a model named "${existing.name}" already. Open it with open_model, or choose another name.`);
      let plate = fromConfig(config);
      if (baseplate === 'none') plate = { ...plate, none: true };
      else if (baseplate && typeof baseplate === 'object') plate = normalizePlate({ ...baseplate, none: false }, plate);
      profile = id;
      open = { name: clean, model: new Model(), baseplate: plate, text: '', origin: null };
      try {
        await save();
      } catch (err) {
        open = null;
        throw err;
      }
      return { name: open.name, profile, baseplate: plate };
    },

    async openModel({ name, profile: p } = {}) {
      const id = p || profile;
      const stored = await workspace.read(id, String(name ?? ''));
      if (!stored) throw new BuildError(`There is no model "${name}" in profile ${id}. list_models shows the models.`);
      const parsed = parseLdraw(stored.ldr);
      profile = id;
      const baseplate = parsed.baseplate ?? fromConfig(config);
      open = { name: stored.name, model: Model.fromJSON({ parts: parsed.parts }), baseplate, text: stored.ldr, origin: originOf(parsed, { name: stored.name, baseplate, author: config.author }) };
      return { name: open.name, profile, parts: open.model.size, baseplate: open.baseplate, ...(parsed.skipped.length ? { skipped: parsed.skipped } : {}) };
    },

    async placePart(args = {}) {
      need();
      const changed = await refresh();
      const part = partFile(args.part);
      const size = await sizeOf(part);
      const colour = await colourCode(args.colour ?? 4);
      const rotation = normalizeRotation(args.rotation ?? 0);
      const position = await target(args, size, rotation, open.model);
      const box = partBox(size, position, rotation);
      const why = problem(box, await others(open.model));
      if (why && !args.force) throw new BuildError(`Cannot go there: ${why}. Try another stud, another level or describe_model to see what is where.`);
      const placed = open.model.add({ part, colour, position, rotation });
      await save();
      await loadSizes();
      return { placed: await info(placed), ...(why ? { warning: `placed anyway: ${why}` } : await floatingNote(placed.id)), ...renumbered(changed) };
    },

    async movePart({ id, dx = 0, dz = 0, dy = 0, position, force = false } = {}) {
      need();
      const changed = await refresh();
      const p = open.model.get(id);
      if (!p) throw new BuildError(`There is no part ${id}. describe_model lists the parts and their numbers.`);
      const size = await sizeOf(p.part);
      let to;
      if (position) {
        to = position;
      } else {
        if (![dx, dz, dy].every(Number.isInteger)) throw new BuildError('dx, dz (studs) and dy (plates, up is positive) must be whole numbers.');
        to = placement({ x: p.position.x + dx * STUD, z: p.position.z + dz * STUD, surface: p.position.y + size.h - dy * PLATE }, size, p.rotation).position;
      }
      const result = await settle(id, to, p.rotation, { force });
      await loadSizes();
      return { moved: result.part, ...(result.warning ? { warning: result.warning } : await floatingNote(id)), ...renumbered(changed) };
    },

    async turnPart({ id, turns = 1, force = false } = {}) {
      need();
      const changed = await refresh();
      const p = open.model.get(id);
      if (!p) throw new BuildError(`There is no part ${id}. describe_model lists the parts and their numbers.`);
      const size = await sizeOf(p.part);
      const rotation = normalizeRotation(p.rotation + turns);
      const to = placement({ x: p.position.x, z: p.position.z, surface: p.position.y + size.h }, size, rotation).position;
      const result = await settle(id, to, rotation, { force });
      return { turned: result.part, ...(result.warning ? { warning: result.warning } : {}), ...renumbered(changed) };
    },

    async removePart({ id } = {}) {
      need();
      const changed = await refresh();
      if (!open.model.get(id)) throw new BuildError(`There is no part ${id}. describe_model lists the parts and their numbers.`);
      const removed = open.model.remove(id);
      await save();
      await loadSizes();
      const { floating } = checkStability(open.model.parts, sizeTable());
      return { removed: { id, part: removed.part.replace(/\.dat$/, '') }, ...(floating.length ? { warning: `Now floating: part${floating.length > 1 ? 's' : ''} ${floating.join(', ')}.` } : {}), ...renumbered(changed) };
    },

    async describeModel() {
      need();
      const changed = await refresh();
      await loadSizes();
      const parts = await Promise.all(open.model.parts.map(info));
      const boxes = open.model.parts.filter((p) => sizes.get(p.part)).map((p) => partBox(sizes.get(p.part), p.position, p.rotation, p.swing ?? 0));
      let bounds = null;
      if (boxes.length) {
        const min = { x: Math.min(...boxes.map((b) => b.min.x)), y: Math.min(...boxes.map((b) => b.min.y)), z: Math.min(...boxes.map((b) => b.min.z)) };
        const max = { x: Math.max(...boxes.map((b) => b.max.x)), y: Math.max(...boxes.map((b) => b.max.y)), z: Math.max(...boxes.map((b) => b.max.z)) };
        bounds = {
          min, max,
          studs: { width: Math.round((max.x - min.x) / STUD), depth: Math.round((max.z - min.z) / STUD) },
          height: { ldu: max.y - min.y, bricks: Math.round(((max.y - min.y) / BRICK) * 100) / 100, plates: Math.round(((max.y - min.y) / PLATE) * 100) / 100 },
          corner: cell({ min }),
        };
      }
      const { floating, weak } = checkStability(open.model.parts, sizeTable());
      return {
        name: open.name,
        profile,
        baseplate: open.baseplate,
        // somebody else's model: who made it and under which licence (#149)
        ...(open.origin ? { author: open.origin.author || null, licence: open.origin.licence || null } : {}),
        count: parts.length,
        parts,
        inventory: open.model.inventory().map((e) => ({ part: e.part.replace(/\.dat$/, ''), colour: e.colour, count: e.count })),
        bounds,
        floating,
        weak: weak.map((w) => ({ below: w.a, above: w.b, falls: w.falls })),
        ...renumbered(changed),
      };
    },
  };
}
