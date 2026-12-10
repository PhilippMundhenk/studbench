// The shared model folder (#46, ADR 0004): models and profiles are plain files in the container's
// data folder, so every device that opens the same address sees the same ones. The browser's
// storage stays the working copy (everything else in the app reads and writes it, synchronously)
// and the offline fallback: this module pushes changes to api/models in the background, pulls the
// server's state at the start, and keeps a lock on the model being edited so two devices do not
// overwrite each other. Nothing here depends on the DOM, so it is tested in node.
import { MAIN, MAX_NAME, profileKey } from './profiles.js';
import { t as tr } from './i18n.js';

const OUTBOX = 'studbench.shared.outbox'; // { profile: { name: 'put' | 'delete' } }, not yet on the server
const SEEN = 'studbench.shared.seen'; // { profile: { name: { stem, rev } } }, what the server had last time
const MODELS = 'studbench.models';
const THUMBS = 'studbench.thumbs';

const json = (storage, key, fallback) => {
  try {
    const v = JSON.parse(storage.getItem(key));
    return v && typeof v === 'object' ? v : fallback;
  } catch {
    return fallback;
  }
};

/** A file name stem for a model name: letters, digits, dot, dash, underscore; not one of `taken`. */
export function stemFor(name, taken = []) {
  const base = String(name).normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '-').replace(/^[^A-Za-z0-9]+|-+$/g, '').slice(0, 50) || 'model';
  const used = new Set(taken.map((s) => s.toLowerCase()));
  let stem = base;
  for (let n = 2; used.has(stem.toLowerCase()); n += 1) stem = `${base}-${n}`;
  return stem;
}

/**
 * Matches this browser's profiles with the shared list. Profiles are matched by name, so "Mia" on
 * two devices is one profile; a local profile whose id is taken by a different name gets a new id.
 * Returns { state, idMap (old id to new id, only the ones that changed), list (what the server
 * should hold) }.
 */
export function mapProfiles(local, server) {
  const list = server.map((p) => ({ ...p }));
  const idMap = {};
  const nextId = () => `p${Math.max(0, ...list.map((p) => Number(p.id.slice(1)) || 0)) + 1}`;
  for (const p of local.list) {
    const same = list.find((s) => s.id === p.id);
    const byName = list.find((s) => s.name.toLowerCase() === p.name.toLowerCase());
    if (p.id === MAIN || (same && same.name.toLowerCase() === p.name.toLowerCase())) {
      if (!same) list.unshift({ id: p.id, name: p.name.slice(0, MAX_NAME), kids: p.kids });
    } else if (byName) {
      idMap[p.id] = byName.id;
    } else if (!same) {
      list.push({ id: p.id, name: p.name.slice(0, MAX_NAME), kids: p.kids });
    } else {
      const id = nextId();
      idMap[p.id] = id;
      list.push({ id, name: p.name.slice(0, MAX_NAME), kids: p.kids });
    }
  }
  const active = idMap[local.active] ?? local.active;
  return { state: { active: list.some((p) => p.id === active) ? active : MAIN, list }, idMap, list };
}

/** Moves the models of profiles to new ids (see mapProfiles); every move is read before any is written. */
export function rekeyProfiles(storage, idMap) {
  const keys = ['studbench.current', MODELS, THUMBS];
  const moves = [];
  for (const [from, to] of Object.entries(idMap)) {
    for (const key of keys) moves.push({ from: profileKey(key, from), to: profileKey(key, to), value: storage.getItem(profileKey(key, from)) });
  }
  for (const m of moves) storage.removeItem(m.from);
  for (const m of moves) if (m.value !== null) storage.setItem(m.to, m.value);
}

export function createShared({ pinHeader = () => '', fetchFn = globalThis.fetch.bind(globalThis), raw, session, label = '', onStatus = () => {}, onNotice = () => {}, setTimer = setInterval, clearTimer = clearInterval } = {}) {
  let state = 'off'; // off: no shared folder here; on; offline: configured but not reachable
  let timeout = 120;
  const owner = (() => {
    let id = session.getItem('studbench.shared.owner');
    if (!id) {
      id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '');
      session.setItem('studbench.shared.owner', id);
    }
    return id;
  })();
  let held = null; // { profile, name, stem }
  let beat = 0;
  let flushing = null;

  const setState = (next) => {
    state = next;
    onStatus(next === 'on' ? tr('shared.on')
      : next === 'offline' ? tr('shared.offline')
        : '');
  };

  async function call(op, { profile, stem, body, keepalive = false } = {}) {
    const q = new URLSearchParams({ op });
    if (profile) q.set('profile', profile);
    if (stem) q.set('stem', stem);
    const post = body !== undefined;
    const res = await fetchFn(`api/models?${q}`, {
      method: post ? 'POST' : 'GET',
      headers: post ? { 'X-Studbench': 'models', 'Content-Type': 'application/json', ...(pinHeader() ? { 'X-Studbench-Pin': pinHeader() } : {}) } : {},
      body: post ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      keepalive,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      // not JSON: the page is served without the container's script
    }
    return { status: res.status, ok: res.ok, data };
  }

  // ---- bookkeeping in the browser ----
  const outbox = () => json(raw, OUTBOX, {});
  const seenAll = () => json(raw, SEEN, {});
  const put = (key, value) => { try { raw.setItem(key, JSON.stringify(value)); } catch { /* full: the next start repeats it */ } };
  const queue = (profile, name, op) => {
    const all = outbox();
    all[profile] = { ...all[profile], [name]: op };
    put(OUTBOX, all);
  };
  const unqueue = (profile, name) => {
    const all = outbox();
    if (all[profile]) delete all[profile][name];
    put(OUTBOX, all);
  };
  const seenOf = (profile) => seenAll()[profile] ?? {};
  const setSeen = (profile, name, entry) => {
    const all = seenAll();
    all[profile] = { ...all[profile] };
    if (entry) all[profile][name] = entry;
    else delete all[profile][name];
    put(SEEN, all);
  };
  const models = (profile) => json(raw, profileKey(MODELS, profile), {});
  const thumbs = (profile) => json(raw, profileKey(THUMBS, profile), {});

  // ---- profiles ----
  async function reconcileProfiles(readState, writeState) {
    if (state === 'off' && !(await start())) return readState();
    let res;
    try {
      res = await call('profiles');
    } catch {
      setState('offline');
      return readState();
    }
    const local = readState();
    const server = Array.isArray(res.data?.profiles) ? res.data.profiles : [];
    const { state: merged, idMap, list } = mapProfiles(local, server);
    rekeyProfiles(raw, idMap);
    writeState(merged);
    if (JSON.stringify(list) !== JSON.stringify(server)) await pushProfiles(list);
    return merged;
  }

  async function pushProfiles(list) {
    try {
      const res = await call('profiles', { body: { profiles: list.map(({ id, name, kids }) => ({ id, name, kids })) } });
      if (res.status === 403 && res.data?.error === 'pin') onNotice(tr('shared.profiles_pin'));
      else if (!res.ok) onNotice(tr('shared.profiles_failed'));
    } catch {
      setState('offline');
    }
  }

  // ---- models ----
  async function listOf(profile) {
    const res = await call('list', { profile });
    if (!res.ok || !Array.isArray(res.data?.models)) throw new Error('list');
    timeout = res.data.timeout || timeout;
    return res.data.models;
  }

  async function pushOne(profile, name, op) {
    const seen = seenOf(profile)[name];
    if (op === 'delete') {
      if (!seen) return true;
      const res = await call('delete', { profile, stem: seen.stem, body: { owner } });
      if (res.status === 409) onNotice(tr('shared.not_removed', { name }));
      else if (!res.ok) return false;
      if (res.ok) setSeen(profile, name, null);
      return true;
    }
    const ldr = models(profile)[name];
    if (typeof ldr !== 'string') return true; // gone again before it was sent
    const thumb = thumbs(profile)[name] ?? null;
    let stem = seen?.stem ?? stemFor(name, Object.values(seenOf(profile)).map((s) => s.stem));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await call('put', { profile, stem, body: { name, ldr, thumb, owner } });
      if (res.ok) {
        setSeen(profile, name, { stem, rev: res.data.rev });
        return true;
      }
      if (res.status === 409 && res.data?.error === 'locked') {
        // keep this version as a model of its own; the other device keeps the original
        const copy = freeCopyName(profile, name);
        const m = models(profile);
        m[copy] = ldr;
        delete m[name];
        put(profileKey(MODELS, profile), m);
        if (thumb) put(profileKey(THUMBS, profile), { ...thumbs(profile), [copy]: thumb });
        queue(profile, copy, 'put');
        onNotice(tr('shared.kept_as', { name, copy }));
        return true;
      }
      if (res.status === 409 && res.data?.error === 'taken') {
        stem = stemFor(name, [stem, ...(await listOf(profile)).map((e) => e.stem)]);
        continue;
      }
      if (res.status >= 500 || res.status === 0) return false;
      onNotice(res.data?.message ?? tr('shared.not_accepted'));
      return true; // refused for good: do not send it again
    }
    return false;
  }

  function freeCopyName(profile, name) {
    const names = new Set([...Object.keys(models(profile)), ...Object.keys(seenOf(profile))]);
    let copy = `${name} (this device)`;
    for (let n = 2; names.has(copy); n += 1) copy = `${name} (this device ${n})`;
    return copy;
  }

  async function sendAll() {
    try {
      for (let round = 0; round < 3 && Object.values(outbox()).some((ops) => Object.keys(ops).length); round += 1) {
        for (const [profile, ops] of Object.entries(outbox())) {
          for (const [name, op] of Object.entries(ops)) {
            if (await pushOne(profile, name, op)) unqueue(profile, name);
            else { setState('offline'); return false; }
          }
        }
      }
      if (state === 'offline') setState('on');
      return true;
    } catch {
      setState('offline');
      return false;
    }
  }

  /** Sends everything waiting (one run at a time); models that cannot be sent now stay queued. Resolves to true when none is left. */
  async function flush() {
    while (flushing) await flushing;
    flushing = sendAll();
    try {
      return await flushing;
    } finally {
      flushing = null;
    }
  }

  /**
   * Brings a profile's models in line with the shared folder: models the server has and this browser
   * has not (or an older version) come in; models this browser has and never sent go out; models
   * removed on another device are removed here. Nothing is overwritten without a copy.
   */
  async function syncProfile(profile) {
    if (state === 'off') return false;
    try {
      await flush();
      const entries = await listOf(profile);
      const m = models(profile);
      const t = thumbs(profile);
      const seen = { ...seenOf(profile) };
      const waiting = outbox()[profile] ?? {};
      const onServer = new Set(entries.map((e) => e.name));
      for (const e of entries) {
        if (seen[e.name]?.rev === e.rev && m[e.name] !== undefined) continue;
        if (waiting[e.name] === 'put') continue; // our newer version goes out with the next flush
        const res = await call('get', { profile, stem: e.stem });
        if (!res.ok) continue;
        if (m[e.name] !== undefined && !seen[e.name] && m[e.name] !== res.data.ldr) {
          // the same name on this browser and on the server, not the same model: keep both
          const copy = `${e.name} (from this browser)`;
          m[copy] = m[e.name];
          if (t[e.name]) t[copy] = t[e.name];
          queue(profile, copy, 'put');
        }
        m[e.name] = res.data.ldr;
        if (res.data.thumb) t[e.name] = res.data.thumb;
        else delete t[e.name];
        seen[e.name] = { stem: e.stem, rev: e.rev };
      }
      for (const name of Object.keys(m)) {
        if (onServer.has(name) || waiting[name] === 'put') continue;
        if (seen[name]) { // it was on the server once: removed on another device
          delete m[name];
          delete t[name];
          delete seen[name];
        } else if (!outbox()[profile]?.[name]) {
          queue(profile, name, 'put'); // first use of the shared folder: this model moves in
        }
      }
      for (const name of Object.keys(seen)) if (!onServer.has(name)) delete seen[name];
      put(profileKey(MODELS, profile), m);
      put(profileKey(THUMBS, profile), t);
      const all = seenAll();
      all[profile] = seen;
      put(SEEN, all);
      setState('on');
      await flush();
      return true;
    } catch {
      setState('offline');
      return false;
    }
  }

  /** Asks the server whether there is a shared folder; false when this is a plain static host. */
  async function start() {
    try {
      const res = await call('profiles');
      if (!res.ok || !res.data || !('profiles' in res.data)) { state = 'off'; return false; }
      setState('on');
      return true;
    } catch {
      setState('offline');
      return true;
    }
  }

  // ---- locks ----
  async function lockOnce(profile, name) {
    const stem = seenOf(profile)[name]?.stem ?? stemFor(name, Object.values(seenOf(profile)).map((s) => s.stem));
    const res = await call('lock', { profile, stem, body: { owner, label } });
    if (res.status === 409) return { refused: true, since: res.data?.since, label: res.data?.label ?? '' };
    if (!res.ok) throw new Error('lock');
    if (res.data.timeout) timeout = res.data.timeout;
    return { stem };
  }

  /** Marks a model as being edited here. { refused, since } when another device has it. */
  async function lock(profile, name) {
    if (held && (held.profile !== profile || held.name !== name)) await unlock();
    if (state !== 'on') return { refused: false };
    try {
      const r = await lockOnce(profile, name);
      if (r.refused) return r;
      held = { profile, name, stem: r.stem };
      clearTimer(beat);
      beat = setTimer(() => { lockOnce(profile, name).catch(() => {}); }, Math.max(5, timeout / 3) * 1000);
      return { refused: false };
    } catch {
      return { refused: false }; // not reachable: no lock, the save is sent later
    }
  }

  async function unlock({ keepalive = false } = {}) {
    clearTimer(beat);
    const was = held;
    held = null;
    if (!was) return;
    try {
      await call('unlock', { profile: was.profile, stem: was.stem, body: { owner }, keepalive });
    } catch {
      // the lock runs out by itself
    }
  }

  return {
    get state() { return state; },
    get owner() { return owner; },
    start,
    reconcileProfiles,
    pushProfiles,
    syncProfile,
    flush,
    lock,
    unlock,
    /** The server's list of a profile's models ([{ stem, name, rev }]); throws when it cannot be read (live-reload.js, #147). */
    listing: (profile) => listOf(profile),
    /** The version of a model this browser has from the server (its rev), or null. */
    seenRev: (profile, name) => seenOf(profile)[name]?.rev ?? null,
    /** A storage object like `inner` that also queues what changes in the model list and thumbnails. */
    wrap(inner, getProfile) {
      return {
        getItem: (key) => inner.getItem(key),
        removeItem: (key) => inner.removeItem(key),
        setItem(key, value) {
          const before = key === MODELS || key === THUMBS ? json(inner, key, {}) : null;
          inner.setItem(key, value);
          if (before === null || state === 'off') return;
          const profile = getProfile();
          const after = json(inner, key, {});
          const m = key === MODELS ? after : json(inner, MODELS, {});
          for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (before[name] === after[name]) continue;
            if (key === MODELS && !(name in after)) queue(profile, name, 'delete');
            else if (name in m) queue(profile, name, 'put');
          }
          flush();
        },
      };
    },
  };
}
