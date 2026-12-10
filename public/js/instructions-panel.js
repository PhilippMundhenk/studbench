// Building instructions (#44): the step view and the PDF. The panel shows one step at a time: the
// view shows the model as it is after that step (later parts hidden, the step's parts framed) and
// the panel lists the step's parts. Steps come from the build order (steps.js) and are written into
// the model when the panel opens, so they are saved with it as `0 STEP` (ldraw-io.js). Splitting,
// merging and moving steps are undo steps like any other change. "Save as PDF" draws every step
// and makes the booklet with instructions-pdf.js.
import { colourName, partName } from './palette.js';
import { t } from './i18n.js';
import { ldrFileName } from './ldraw-io.js';
import { hasSteps, mergeSteps, moveStep, splitStep, stepChanges, stepIds, stepInventory, stepsOf } from './steps.js';
import { loadJsPdf, makeInstructionsPdf } from './instructions-pdf.js';

const FRAME = 0x1565c0;

const blobUrl = (blob) => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.addEventListener('load', () => done(reader.result));
  reader.addEventListener('error', () => fail(reader.error));
  reader.readAsDataURL(blob);
});

/** The text of a parts list entry: "2 × Brick 2 x 4, Red". */
export const itemText = (item) => t('instructions_panel.item', { count: item.count, part: partName(item.part), colour: colourName(item.colour) });

export function initInstructions(app, ui) {
  const { THREE } = app.view;
  const editor = app.editor;
  const model = editor.model;
  const marks = [];
  let index = 0;
  let timer = 0;
  let busy = false;

  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };
  const steps = () => stepsOf(model.parts);
  const picture = (item) => app.palette?.previewer.preview(item.part, item.colour).catch(() => null) ?? Promise.resolve(null);

  /** Writes step numbers into the model (one undo step) so that they match `ids`. */
  function apply(ids, label) {
    const changes = stepChanges(model.parts, ids);
    if (changes.length) model.batch(() => { for (const c of changes) model.update(c.id, { step: c.step }); }, label);
  }

  function clearMarks() {
    for (const m of marks.splice(0)) app.view.scene.remove(m);
  }

  /** Shows the parts up to step `upTo` (all when it is -1); returns the steps. */
  function showUpTo(all, upTo) {
    const shown = new Set(all.slice(0, upTo < 0 ? all.length : upTo + 1).flat().map((p) => p.id));
    for (const id of editor.objects.keys()) editor.show(id, shown.has(id));
  }

  function render() {
    const all = steps();
    index = Math.max(0, Math.min(index, all.length - 1));
    const step = all[index] ?? [];
    showUpTo(all, index);
    clearMarks();
    const box = new THREE.Box3();
    for (const p of step) {
      const object = editor.objects.get(p.id);
      if (object) box.expandByObject(object);
    }
    if (!box.isEmpty()) {
      const frame = new THREE.Box3Helper(box, FRAME);
      frame.name = 'step-mark';
      marks.push(frame);
      app.view.scene.add(frame);
    }
    app.view.render();
    ui.label.textContent = all.length ? t('instructions_panel.step_of', { n: index + 1, total: all.length }) : t('instructions_panel.no_parts');
    ui.prev.disabled = index === 0;
    ui.next.disabled = index >= all.length - 1;
    ui.merge.disabled = index >= all.length - 1;
    ui.earlier.disabled = index === 0;
    ui.later.disabled = index >= all.length - 1;
    const chosen = step.filter((p) => editor.state.selection.has(p.id)).length;
    ui.split.disabled = chosen === 0 || chosen === step.length;
    ui.auto.disabled = all.length === 0;
    ui.pdf.disabled = all.length === 0 || busy;
    ui.list.replaceChildren(...stepInventory(step).map((item) => {
      const li = document.createElement('li');
      const img = Object.assign(document.createElement('img'), { alt: '', width: 40, height: 40 });
      picture(item).then((url) => { if (url) img.src = url; });
      li.append(img, Object.assign(document.createElement('span'), { textContent: itemText(item) }));
      return li;
    }));
    return all;
  }

  /** Changes the steps (split, merge, move, automatic) and shows step `to`. */
  function edit(ids, label, to, text) {
    apply(ids, label);
    index = to;
    render();
    say(text);
  }

  const current = () => stepIds(steps());
  const go = (delta) => {
    index += delta;
    render();
  };
  ui.prev.addEventListener('click', () => go(-1));
  ui.next.addEventListener('click', () => go(1));
  ui.split.addEventListener('click', () => {
    const ids = current();
    const take = ids[index].filter((id) => editor.state.selection.has(id));
    edit(splitStep(ids, index, take), t('instructions_panel.label_split'), index + 1, t('instructions_panel.split_done', { n: index + 2 }));
  });
  ui.merge.addEventListener('click', () => edit(mergeSteps(current(), index), t('instructions_panel.label_merge'), index, t('instructions_panel.merge_done', { a: index + 1, b: index + 2 })));
  ui.earlier.addEventListener('click', () => edit(moveStep(current(), index, -1), t('instructions_panel.label_move'), index - 1, t('instructions_panel.moved', { n: index })));
  ui.later.addEventListener('click', () => edit(moveStep(current(), index, 1), t('instructions_panel.label_move'), index + 1, t('instructions_panel.moved', { n: index + 2 })));
  ui.auto.addEventListener('click', () => {
    const plain = model.parts.map((p) => ({ ...p, step: undefined }));
    edit(stepIds(stepsOf(plain)), t('instructions_panel.label_auto'), 0, t('instructions_panel.auto_done'));
  });

  // while the panel is open the view follows the model; a new part shows its step
  model.subscribe((change) => {
    if (ui.panel.hidden || busy) return;
    clearTimeout(timer);
    timer = setTimeout(() => editor.drawn().then(() => {
      if (ui.panel.hidden) return; // closed meanwhile
      if (change.type === 'add') index = steps().findIndex((s) => s.some((p) => p.id === change.part.id));
      render();
    }), 50);
  });
  // a part clicked in the view may be split off
  const refreshSoon = () => setTimeout(() => { if (!ui.panel.hidden && !busy) render(); }, 0);
  app.view.renderer.domElement.parentElement.addEventListener('pointerup', refreshSoon);
  document.addEventListener('keyup', refreshSoon);

  ui.open.addEventListener('click', async () => {
    ui.panel.hidden = false;
    await editor.drawn();
    const fresh = !hasSteps(model.parts);
    apply(current(), t('instructions_panel.label_auto'));
    index = 0;
    const all = render();
    say(fresh && all.length ? t(all.length === 1 ? 'instructions_panel.made_one' : 'instructions_panel.made_other', { count: all.length }) : '');
    ui.close.focus({ preventScroll: true }); // the panel shows its start (a sheet on a phone, #137), not its end
    ui.panel.scrollTop = 0;
  });
  function close() {
    ui.panel.hidden = true;
    clearTimeout(timer);
    clearMarks();
    for (const id of editor.objects.keys()) editor.show(id, true);
    app.view.render();
  }
  ui.close.addEventListener('click', () => {
    close();
    ui.open.focus();
  });

  /** The booklet: pictures of every step from the home view, then the PDF. */
  async function savePdf() {
    busy = true;
    ui.pdf.disabled = true;
    const camera = app.view.camera.position.clone();
    const target = app.view.controls.target.clone();
    const ghost = editor.state.ghost;
    try {
      const all = steps();
      say(t('instructions_panel.making_pdf'));
      const JsPdf = await loadJsPdf();
      clearMarks();
      showUpTo(all, -1);
      app.view.resetView();
      const shot = async () => {
        const { blob, width, height } = await app.view.capture({ transparent: true, hide: ghost ? [ghost] : [] });
        return { url: await blobUrl(blob), width, height };
      };
      const withPictures = (items) => Promise.all(items.map(async (item) => {
        const url = await picture(item);
        return { picture: url ? { url, width: 1, height: 1 } : null, count: item.count, name: `${partName(item.part)}, ${colourName(item.colour)}` };
      }));
      const cover = await shot();
      const pages = [];
      for (let i = 0; i < all.length; i += 1) {
        say(t('instructions_panel.making_pdf_step', { n: i + 1, total: all.length }));
        showUpTo(all, i);
        pages.push({ picture: await shot(), items: await withPictures(stepInventory(all[i])) });
      }
      const origin = app.files.origin; // somebody else's model: their name and licence go on the cover (#149)
      const doc = makeInstructionsPdf(JsPdf, {
        title: ui.name.value.trim(),
        author: origin ? origin.author : ui.author.value.trim(),
        licence: origin?.licence ?? '',
        modified: origin?.modified ?? false,
        cover,
        steps: pages,
        parts: await withPictures(model.inventory()),
      });
      const fileName = ldrFileName(ui.name.value, 'pdf');
      app.files.download(doc.output('blob'), fileName, 'application/pdf');
      say(t(all.length === 1 ? 'instructions_panel.saved_one' : 'instructions_panel.saved_other', { file: fileName, count: all.length, pages: doc.getNumberOfPages() }));
    } catch (err) {
      say(err.message, 'error');
    } finally {
      busy = false;
      app.view.camera.position.copy(camera);
      app.view.controls.target.copy(target);
      app.view.controls.update();
      render();
    }
  }
  ui.pdf.addEventListener('click', () => { savePdf(); });

  return { render, close, savePdf, get index() { return index; }, get marks() { return marks.length; } };
}
