// Live reload of the open model (#147): when the model open in this browser is changed in the shared
// model folder by someone else (above all by an AI through the MCP server, tools/studbench-mcp.js),
// the browser shows the new version by itself, so you watch the AI build. It asks the existing
// api/models list every few seconds (the model's `rev` there counts its saves; no new server part)
// and pulls a newer version with shared.js. A model with changes made here that are not kept yet is
// not replaced: a note says that it changed elsewhere.
//
// Off by default (config.json `ai.liveReload`). All AI features are for grown-ups (Philipp,
// 2026-12-10): in a kids profile nothing is live-loaded unless `ai.kids` allows it; this browser may
// override that setting (profiles panel), and changing it needs the grown-ups' PIN when one is set.
import { loadModel } from './model-store.js';
import { parseLdraw } from './ldraw-io.js';
import { t } from './i18n.js';

export const AI_KIDS_KEY = 'studbench.ai.kids';

/** Whether AI changes show live in kids profiles in this browser: its own choice, else config.json's `ai.kids`. */
export function readAiKids(storage, fallback = false) {
  const value = storage.getItem(AI_KIDS_KEY);
  return value === 'true' ? true : value === 'false' ? false : fallback === true;
}

export function writeAiKids(storage, on) {
  try {
    storage.setItem(AI_KIDS_KEY, String(on));
    return true;
  } catch {
    return false;
  }
}

/** The rule: live reload is on, and the profile is not a kids profile unless kids may have it. */
export const liveAllowed = ({ enabled, kids, aiKids }) => enabled === true && (!kids || aiKids === true);

/** Two lists of placed parts are the same model (ids and order aside). */
export function sameParts(a, b) {
  const key = (p) => [p.part, p.colour, p.position.x, p.position.y, p.position.z, p.rotation, p.swing ?? 0, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x', p.group ?? '', p.step ?? ''].join(' ');
  const ka = a.map(key).sort();
  const kb = b.map(key).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

/**
 * The poller. `shared` (shared.js), `storage` the profile's storage, `profile()` its id, `openName()`
 * the name of the model being edited, `edited(ldr)` true when the editor's model differs from that
 * kept text, `reopen(ldr, name)` shows a new version, `allowed()` the rule above, `notice(text)`.
 */
export function createLiveReload({ shared, storage, profile, openName, edited, reopen, allowed, notice = () => {}, seconds = 3, setTimer = setInterval, clearTimer = clearInterval }) {
  let timer = 0;
  let busy = false;
  let told = '';

  /** One look at the server: 'off', 'none', 'same', 'edited' or 'reloaded'. */
  async function check() {
    if (busy || !allowed() || shared.state !== 'on') return 'off';
    const name = openName();
    if (!name || loadModel(storage, name) === null) return 'none';
    busy = true;
    try {
      const id = profile();
      const entry = (await shared.listing(id)).find((e) => e.name === name);
      if (!entry || entry.rev === shared.seenRev(id, name)) return 'same';
      const before = loadModel(storage, name);
      if (edited(before)) {
        const mark = `${id}/${name}/${entry.rev}`;
        if (told !== mark) notice(t('live_reload.changed_elsewhere', { name }));
        told = mark;
        return 'edited';
      }
      await shared.syncProfile(id);
      const after = loadModel(storage, name);
      if (after === null || after === before) return 'same';
      await reopen(after, name);
      return 'reloaded';
    } catch {
      return 'same'; // not reachable now: the next look tries again
    } finally {
      busy = false;
    }
  }

  return {
    check,
    start() {
      clearTimer(timer);
      timer = setTimer(() => { check(); }, Math.max(1, seconds) * 1000);
    },
    stop() {
      clearTimer(timer);
      timer = 0;
    },
    get running() { return timer !== 0; },
  };
}

/**
 * Wires live reload into the page (main.js): nothing happens unless config.json turns it on. `ui`:
 * { row, box (the "AI changes in kids profiles" checkbox), status, name (the model name field), notice }.
 */
export function initLiveReload(app, ui, storage = globalThis.localStorage) {
  const ai = app.config.ai;
  if (!ai.liveReload) return null;
  const aiKids = () => readAiKids(storage, ai.kids);
  ui.row.hidden = false;
  ui.box.checked = aiKids();
  const say = (el, text, kind = 'info') => {
    el.textContent = text;
    el.dataset.state = kind;
  };
  ui.box.addEventListener('change', async () => {
    const wanted = ui.box.checked;
    ui.box.checked = !wanted; // until the grown-up said yes
    if (!(await app.pin.require(t('live_reload.ai_kids_pin')))) {
      say(ui.status, t('live_reload.ai_kids_kept'));
      return;
    }
    writeAiKids(storage, wanted);
    ui.box.checked = wanted;
    say(ui.status, t(wanted ? 'live_reload.ai_kids_on' : 'live_reload.ai_kids_off'));
  });
  const live = createLiveReload({
    shared: app.shared,
    storage: app.profiles.storage,
    profile: () => app.profiles.active.id,
    openName: () => ui.name.value.trim(),
    edited: (ldr) => !sameParts(app.editor.model.parts, parseLdraw(ldr).parts),
    reopen: (ldr, name) => app.files.openText(ldr, name, { live: true }),
    allowed: () => liveAllowed({ enabled: true, kids: app.profiles.kids, aiKids: aiKids() }),
    notice: (text) => say(ui.notice, text, 'error'),
    seconds: ai.pollSeconds,
  });
  live.start();
  return live;
}
