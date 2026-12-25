// "Build it yourself" (#146): a model with building steps (an official set opened from Studstash, or any
// model with steps) is built by the child, step by step. The model is put aside (files.hold(): the autosave
// keeps it) and the view starts empty; the parts of the next step show as see-through ghosts where they go,
// and the panel shows them as pictures with their count. A tap on a picture takes that part in its colour,
// turned the right way. A part put where a ghost is stays and its ghost goes; anything else (a wrong part,
// colour, place or turn) goes away again with the ✗ sign. When every step is built a big ✓ shows. Closing
// the panel brings the model back as it was. Pictures only in kids mode: the words are tooltips and names.
// The check itself is build-check.js.
import { hasSteps, stepsOf } from './steps.js';
import { progress, toPlace } from './build-check.js';
import { colourName, partName } from './palette.js';
import { rotationMatrix } from './model.js';
import { t } from './i18n.js';

const OPACITY = 0.35;
const seeThrough = (material) => Object.assign(material.clone(), { transparent: true, opacity: OPACITY, depthWrite: false });

/** The model's steps as plain parts (no ids): what the child is to build. */
export const instructionsOf = (parts) => stepsOf(parts).map((step) => step.map((p) => {
  const plain = { ...p };
  delete plain.id;
  return plain;
}));

export function initBuildYourself(app, ui, doc = document) {
  const model = app.editor.model;
  let active = null; // { steps, snapshot, at }
  let own = false; // a change made here, not by the child
  let generation = 0;
  let timer = 0;
  const ghosts = [];

  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };

  /** The button shows for a model with more than one step (and not while building). */
  function offer() {
    ui.open.hidden = Boolean(active) || !(model.size > 1 && hasSteps(model.parts) && stepsOf(model.parts).length > 1);
  }
  const offerSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(offer, 100);
  };

  function clearGhosts() {
    generation += 1;
    for (const g of ghosts.splice(0)) app.view.model.remove(g);
  }

  /** See-through copies of the parts still to place in this step. */
  async function showGhosts(missing) {
    clearGhosts();
    const mine = generation;
    const made = await Promise.all(missing.map((p) => app.library.loadPart(p.part, p.colour).then((object) => {
      object.traverse((o) => {
        if (o.isLineSegments) o.visible = false;
        else if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(seeThrough) : seeThrough(o.material);
      });
      object.name = 'build-ghost';
      object.position.set(p.position.x, p.position.y, p.position.z);
      // the part's whole LDraw matrix (the model group is in LDraw axes), as the editor places it (#164)
      const m = rotationMatrix(p.rotation ?? 0, p.swing ?? 0, p.tilt ?? 0);
      object.setRotationFromMatrix(new app.view.THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1));
      return object;
    }, () => null)));
    if (mine !== generation) return;
    for (const object of made.filter(Boolean)) {
      ghosts.push(object);
      app.view.model.add(object);
    }
    app.view.render();
  }

  /** Takes a part of the step in its colour, turned the way it goes. */
  async function take(item) {
    const select = doc.getElementById('colour-select');
    const value = String(item.colour);
    if (![...select.options].some((o) => o.value === value)) select.add(new Option(colourName(item.colour), value)); // a colour outside the kids' starter colours
    select.value = value;
    app.palette.selection.part = item.part;
    await app.editor.startPlacing();
    app.editor.state.rotation = item.rotation;
    app.editor.state.tilt = item.tilt; // on its side or upside down (#164)
  }

  function showStep(now) {
    const total = active.steps.length;
    ui.progress.max = total;
    ui.progress.value = now.step;
    const label = now.done ? t('build_yourself.all_done') : t('build_yourself.step_of', { n: now.step + 1, total });
    ui.progress.setAttribute('aria-label', label);
    ui.progress.title = label;
    ui.done.hidden = !now.done;
    ui.list.replaceChildren(...toPlace(now.missing).map((item) => {
      const name = t('build_yourself.take', { count: item.count, part: partName(item.part), colour: colourName(item.colour) });
      const li = doc.createElement('li');
      const button = Object.assign(doc.createElement('button'), { type: 'button', className: 'build-item', title: name });
      button.setAttribute('aria-label', name);
      button.dataset.part = item.part;
      button.dataset.colour = String(item.colour);
      const img = Object.assign(doc.createElement('img'), { alt: '', width: 56, height: 56 });
      app.palette?.previewer.preview(item.part, item.colour).then((url) => { if (url) img.src = url; }, () => {});
      const count = Object.assign(doc.createElement('span'), { className: 'build-count', textContent: `×${item.count}` });
      count.setAttribute('aria-hidden', 'true');
      button.append(img, count);
      button.addEventListener('click', () => { take(item).catch((err) => say(err.message, 'error')); });
      li.append(button);
      return li;
    }));
    if (now.step !== active.at || now.done || ui.status.dataset.state === 'error') {
      say(now.done ? t('build_yourself.finished', { name: active.snapshot.name || t('files.untitled_model') }) : label);
      if (now.done) app.editor.donePlacing?.();
    }
    active.at = now.step;
    showGhosts(now.missing);
  }

  /** After every change by the child: a part that does not belong goes away again; the step view follows. */
  function check(change) {
    if (!active) return;
    const now = progress(active.steps, model.parts);
    if (change?.type === 'add' && now.wrong.some((p) => p.id === change.part.id)) {
      own = true;
      model.remove(change.part.id);
      own = false;
      if (app.editor.state.last === change.part.id) app.editor.state.last = null; // nothing to take back
      say(t('build_yourself.not_there'), 'error');
      return;
    }
    showStep(now);
  }

  async function start() {
    if (active || !app.library) return;
    const steps = instructionsOf(model.parts);
    if (steps.length < 2) return;
    if (app.instructions && !doc.getElementById('steps-panel').hidden) app.instructions.close();
    active = { steps, snapshot: app.files.hold(), at: -1 };
    own = true;
    model.clear();
    own = false;
    offer();
    ui.panel.hidden = false;
    ui.panel.scrollTop = 0;
    showStep(progress(steps, []));
    await app.editor.drawn();
    app.view.resetView();
    ui.close.focus({ preventScroll: true });
  }

  /** Ends the building; `restore` puts the model back (closing), else the model was replaced (New, Open). */
  async function stop(restore = true) {
    if (!active) return;
    const { snapshot } = active;
    active = null;
    clearGhosts();
    ui.panel.hidden = true;
    say('');
    own = true;
    try {
      await app.files.release(restore ? snapshot : null);
    } finally {
      own = false;
    }
    offer();
    app.view.render();
  }

  model.subscribe((change) => {
    if (own) return;
    if (active && change.type === 'clear') {
      stop(false); // another model came (New, Open, another profile): it stays
      return;
    }
    if (active) setTimeout(() => check(change), 0); // after the editor has finished placing
    else offerSoon();
  });
  ui.open.addEventListener('click', () => { start().catch((err) => say(err.message, 'error')); });
  ui.close.addEventListener('click', () => {
    stop().then(() => ui.open.focus({ preventScroll: true })).catch((err) => say(err.message, 'error'));
  });
  offer();

  return { start, stop, check, get active() { return Boolean(active); }, get ghosts() { return ghosts.length; } };
}
