// The model gallery (#43): the models kept in this browser as cards with a thumbnail; open, rename,
// duplicate and delete (with a question). Thumbnails are small PNGs of the view when the model was
// kept, stored next to the models (model-store.js), so they follow the profile.
import { deleteModel, duplicateModel, listModels, loadModel, readThumbs, renameModel, saveThumb } from './model-store.js';

const THUMB_W = 160;
const THUMB_H = 120;

export function initGallery(app, ui, storage) {
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };

  /** Keeps a thumbnail of the view for a model; a failure only means there is no picture. */
  async function thumb(name) {
    try {
      const ghost = app.editor.state.ghost;
      const { blob } = await app.view.capture({ scale: 1, hide: ghost ? [ghost] : [] });
      const bitmap = await createImageBitmap(blob);
      const canvas = Object.assign(document.createElement('canvas'), { width: THUMB_W, height: THUMB_H });
      const fit = Math.min(THUMB_W / bitmap.width, THUMB_H / bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, (THUMB_W - bitmap.width * fit) / 2, (THUMB_H - bitmap.height * fit) / 2, bitmap.width * fit, bitmap.height * fit);
      bitmap.close();
      return saveThumb(storage, name, canvas.toDataURL('image/png'));
    } catch {
      return 'No thumbnail could be made.';
    }
  }

  // each action with its icon (#100); kids mode shows only the icons and the pictures
  const ICONS = { Open: 'folder-open', Rename: 'pencil', Copy: 'copy', Delete: 'trash-2' };
  function button(label, name, action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'button tool';
    b.dataset.kid = ICONS[label];
    b.innerHTML = '<span class="icon" aria-hidden="true"></span><span class="label"></span>';
    b.querySelector('.icon').dataset.icon = ICONS[label];
    b.querySelector('.label').textContent = label;
    b.title = `${label} ${name}`;
    b.setAttribute('aria-label', `${label} ${name}`);
    b.addEventListener('click', action);
    return b;
  }

  async function open(name) {
    const ldr = loadModel(storage, name);
    if (!ldr) return;
    if (app.editor.model.size > 0 && !(await app.ask({ title: `Open ${name}?`, text: 'The model you are building is replaced. Keep it first if you want it back.', ok: 'Open', icon: 'folder-open', picture: thumbOf(name) }))) return;
    if (await app.files.openKept(name)) {
      say(`Opened ${name}.`);
      ui.panel.hidden = true;
      ui.open.focus();
    }
  }

  const thumbOf = (name) => readThumbs(storage)[name] ?? '';

  async function rename(name) {
    const to = await app.ask({ title: `Rename ${name}`, label: `New name for ${name}`, value: name, ok: 'Rename', icon: 'pencil', picture: thumbOf(name) });
    if (to === null) return;
    const err = renameModel(storage, name, to);
    if (!err && ui.name.value.trim() === name) ui.name.value = to.trim();
    say(err || (to.trim() === name ? 'The name is the same.' : `Renamed ${name} to ${to.trim()}.`), err ? 'error' : 'info');
    refresh();
  }

  function duplicate(name) {
    const { name: copy, error } = duplicateModel(storage, name);
    say(error || `Made a copy: ${copy}.`, error ? 'error' : 'info');
    refresh();
  }

  async function remove(name) {
    if (!(await app.ask({ title: `Delete ${name} from this browser?`, text: 'A file you saved from it stays.', ok: 'Delete', icon: 'trash-2', picture: thumbOf(name), danger: true }))) return;
    deleteModel(storage, name);
    say(`Deleted ${name}.`);
    refresh();
  }

  function card(name, thumbs) {
    const li = document.createElement('li');
    const picture = document.createElement('div');
    picture.className = 'gallery-thumb';
    if (thumbs[name]) {
      const img = document.createElement('img');
      img.src = thumbs[name];
      img.alt = `Picture of ${name}`;
      picture.append(img);
    } else {
      picture.textContent = 'No picture yet';
    }
    const title = document.createElement('span');
    title.className = 'gallery-name';
    title.textContent = name;
    const actions = document.createElement('div');
    actions.className = 'gallery-actions';
    actions.append(
      button('Open', name, () => open(name).catch((err) => say(err.message, 'error'))),
      button('Rename', name, () => rename(name)),
      button('Copy', name, () => duplicate(name)),
      button('Delete', name, () => remove(name)),
    );
    li.append(picture, title, actions);
    return li;
  }

  function refresh() {
    const names = listModels(storage);
    const thumbs = readThumbs(storage);
    ui.list.replaceChildren(...names.map((n) => card(n, thumbs)));
    ui.empty.hidden = names.length > 0;
    app.files.showList(); // the menu's list follows
  }

  ui.open.addEventListener('click', () => {
    ui.panel.hidden = false;
    say('');
    refresh();
    ui.keep.focus();
  });
  ui.refresh.addEventListener('click', async () => {
    say('Looking in the shared folder...');
    const ok = await app.shared.syncProfile(app.profiles.active.id);
    say(ok ? 'Up to date with the shared folder.' : 'The shared folder cannot be reached right now.', ok ? 'info' : 'error');
    refresh();
  });
  ui.close.addEventListener('click', () => {
    ui.panel.hidden = true;
    ui.open.focus();
  });
  ui.keep.addEventListener('click', () => { app.files.keepCurrent(); });
  document.addEventListener('studbench-kids', () => { if (!ui.panel.hidden) refresh(); });

  app.gallery = { thumb, render: () => { if (!ui.panel.hidden) refresh(); } };
}
