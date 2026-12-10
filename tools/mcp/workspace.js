// The shared model folder (#46, ADR 0004) as the MCP server sees it (#147): the same files the
// container's api/models script reads and writes, so a model built through MCP shows up in every
// browser and the browser that has it open reloads it (live-reload.js). Layout:
//   <models>/<profile>/<stem>.mpd    the model as LDraw text
//   <models>/<profile>/index.json    {"models":[{stem, name, rev, updated, size}]}; rev counts the saves
//   <models>/<profile>/.mutex        held while a profile's files change (the script's mutex)
//   <models>/<profile>/exports/      what the export tool writes
// Writes are atomic (temp file, then rename) and only ever go below the models folder; profile and
// stem names follow the script's rules, so no name can leave it.
import { mkdir, readFile, readdir, rename, rmdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { stemFor } from '../../public/js/shared.js';

export const PROFILE = /^[A-Za-z0-9_-]{1,32}$/;
export const STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;
export const MAX_NAME = 60;
const MAX_MODELS = 200;

export class WorkspaceError extends Error {}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The folder of a profile, checked. */
function profileDir(root, profile) {
  if (typeof profile !== 'string' || !PROFILE.test(profile)) {
    throw new WorkspaceError(`"${profile}" is not a profile name: use 1 to 32 letters, digits, - or _.`);
  }
  return join(root, profile); // the name has no dots or slashes, so it stays inside
}

/** A model name as the browser and the script accept it: 1 to 60 characters, no control characters. */
export function checkName(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw new WorkspaceError('The model needs a name.');
  if (n.length > MAX_NAME) throw new WorkspaceError(`The model name is longer than ${MAX_NAME} characters.`);
  if (/\p{Cc}/u.test(n)) throw new WorkspaceError('The model name contains control characters.');
  return n;
}

async function readJson(file, fallback) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    return data && typeof data === 'object' ? data : fallback;
  } catch {
    return fallback;
  }
}

async function atomicWrite(file, text) {
  const tmp = join(file, '..', `.${file.split(sep).pop()}.mcp-${process.pid}.tmp`);
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/**
 * The models folder at `dir`. `now()` gives seconds (the index's `updated`), `wait` the pause
 * between tries for the mutex (tests make it short).
 */
export function openWorkspace(dir, { now = () => Math.floor(Date.now() / 1000), wait = 100 } = {}) {
  const root = resolve(dir);

  /** Runs fn while holding the profile's mutex, as the script does (a stale one, older than 10 s, is taken over). */
  async function locked(folder, fn) {
    await mkdir(folder, { recursive: true });
    const mutex = join(folder, '.mutex');
    for (let n = 0; ; n += 1) {
      try {
        await mkdir(mutex);
        break;
      } catch {
        if (n >= 60) {
          const age = Date.now() / 1000 - (await stat(mutex).then((s) => s.mtimeMs / 1000, () => Date.now() / 1000));
          if (age > 10) {
            await rmdir(mutex).catch(() => {});
            n = 0;
            continue;
          }
          throw new WorkspaceError('The models folder is busy. Try again in a moment.');
        }
        await sleep(wait);
      }
    }
    try {
      return await fn();
    } finally {
      await rmdir(mutex).catch(() => {});
    }
  }

  const index = async (profile) => {
    const data = await readJson(join(profileDir(root, profile), 'index.json'), { models: [] });
    return Array.isArray(data.models) ? data.models.filter((m) => m && typeof m.name === 'string' && typeof m.stem === 'string' && STEM.test(m.stem)) : [];
  };

  return {
    dir: root,
    /** The profiles: the shared list (profiles.json) where there is one, else the folders. [{ id, name, kids }] */
    async profiles() {
      const data = await readJson(join(root, 'profiles.json'), {});
      if (Array.isArray(data.profiles)) return data.profiles.filter((p) => p && PROFILE.test(p.id)).map((p) => ({ id: p.id, name: String(p.name ?? p.id), kids: p.kids === true }));
      const names = await readdir(root, { withFileTypes: true })
        .then((all) => all.filter((e) => e.isDirectory() && PROFILE.test(e.name)).map((e) => e.name), () => []);
      return names.sort().map((id) => ({ id, name: id, kids: false }));
    },
    /** The models of a profile: [{ name, stem, rev, updated, size }], sorted by name. */
    async list(profile) {
      return (await index(profile)).map(({ name, stem, rev = 0, updated = 0, size = 0 }) => ({ name, stem, rev, updated, size }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    /** { name, stem, rev, ldr } of a model by name (or stem), or null. */
    async read(profile, name) {
      const entry = (await index(profile)).find((m) => m.name === name) ?? (await index(profile)).find((m) => m.stem === name);
      if (!entry) return null;
      try {
        const ldr = await readFile(join(profileDir(root, profile), `${entry.stem}.mpd`), 'utf8');
        return { name: entry.name, stem: entry.stem, rev: entry.rev ?? 0, ldr };
      } catch {
        return null;
      }
    },
    /** Writes a model (new or a new version); gives { name, stem, rev }. */
    async write(profile, name, ldr) {
      const folder = profileDir(root, profile);
      const clean = checkName(name);
      return locked(folder, async () => {
        const data = await readJson(join(folder, 'index.json'), { models: [] });
        const models = Array.isArray(data.models) ? data.models : [];
        const old = models.find((m) => m.name === clean);
        if (!old && models.length >= MAX_MODELS) throw new WorkspaceError(`A profile keeps at most ${MAX_MODELS} models; remove one in Studbench first.`);
        const stem = old?.stem ?? stemFor(clean, models.map((m) => m.stem));
        await atomicWrite(join(folder, `${stem}.mpd`), ldr);
        const rev = (old?.rev ?? 0) + 1;
        const entry = { stem, name: clean, rev, updated: now(), size: Buffer.byteLength(ldr) };
        await atomicWrite(join(folder, 'index.json'), JSON.stringify({ ...data, models: [...models.filter((m) => m.stem !== stem), entry] }));
        return { name: clean, stem, rev };
      });
    },
    /** Writes an export of a model into <profile>/exports/ and gives its path. */
    async writeExport(profile, fileName, data) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(fileName)) throw new WorkspaceError(`"${fileName}" is not a file name for an export.`);
      const folder = join(profileDir(root, profile), 'exports');
      await mkdir(folder, { recursive: true });
      const file = join(folder, fileName);
      await atomicWrite(file, data);
      return file;
    },
  };
}
