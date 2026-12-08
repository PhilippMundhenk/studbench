// "Check stability" (#40): a panel that lists floating parts and weak joints in plain words and
// marks them in the view (red frame: floats, amber frame: weak joint). A list entry selects its
// part. The check runs again after every change while the panel is open. The rules are stability.js.
import { checkStability } from './stability.js';
import { colourName, partName } from './palette.js';

const FLOATS = 0xc62828;
const WEAK = 0xe08a00;

/** The plain-words lines of a check: [{ text, kind, id }]; `get(id)` gives a part. */
export function stabilityLines(result, get) {
  const label = (id) => {
    const p = get(id);
    return `${partName(p.part)}, ${colourName(p.colour)}`;
  };
  const lines = result.floating.map((id) => ({ id, kind: 'floats', text: `${label(id)} floats: no studs hold it to the baseplate or to the parts on it.` }));
  for (const { a, b, falls } of result.weak) {
    const off = falls.length === 1 ? '1 part would come off' : `${falls.length} parts would come off`;
    lines.push({
      id: b,
      kind: 'weak',
      text: a === 0
        ? `${label(b)} stands on the baseplate on a single stud; ${off}.`
        : `${label(b)} holds on to ${label(a)} by a single stud; ${off}.`,
    });
  }
  return lines;
}

export function initStability(app, ui) {
  const { THREE } = app.view;
  const editor = app.editor;
  const marks = [];
  let timer = 0;

  function clearMarks() {
    for (const m of marks.splice(0)) app.view.scene.remove(m);
  }

  function mark(id, colour) {
    const object = editor.objects.get(id);
    if (!object) return;
    const helper = new THREE.Box3Helper(new THREE.Box3().setFromObject(object), colour);
    helper.name = 'stability-mark';
    marks.push(helper);
    app.view.scene.add(helper);
  }

  function run() {
    clearMarks();
    const model = editor.model;
    const result = checkStability(model.parts, (part) => editor.sizes.get(part));
    const lines = stabilityLines(result, (id) => model.get(id));
    for (const id of result.floating) mark(id, FLOATS);
    for (const { a, b } of result.weak) {
      mark(b, WEAK);
      if (a) mark(a, WEAK);
    }
    ui.list.replaceChildren(...lines.map((line) => {
      const li = document.createElement('li');
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'link-button', textContent: line.text });
      button.dataset.kind = line.kind;
      button.addEventListener('click', () => editor.select(line.id));
      li.append(button);
      return li;
    }));
    if (model.size === 0) ui.summary.textContent = 'The model has no parts yet.';
    else if (!lines.length) ui.summary.textContent = 'Everything is held by studs: no floating parts and no weak joints.';
    else ui.summary.textContent = `${result.floating.length} floating part${result.floating.length === 1 ? '' : 's'}, ${result.weak.length} weak joint${result.weak.length === 1 ? '' : 's'}. Red frames float, amber frames hold by a single stud.`;
    ui.summary.dataset.state = lines.length ? 'error' : 'ok';
    app.view.render();
    return result;
  }

  editor.model.subscribe(() => {
    if (ui.panel.hidden) return;
    clearTimeout(timer);
    // after the scene has drawn the change, so new parts are measured
    timer = setTimeout(() => editor.drawn().then(run), 100);
  });

  ui.open.addEventListener('click', async () => {
    ui.panel.hidden = false;
    await editor.drawn();
    run();
    ui.close.focus();
  });
  ui.close.addEventListener('click', () => {
    ui.panel.hidden = true;
    clearMarks();
    app.view.render();
    ui.open.focus();
  });

  return { run, get marks() { return marks.length; } };
}
