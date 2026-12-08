// The model gallery (#43): the models kept in this browser as cards with a thumbnail; open, rename,
// duplicate and delete (with a question). Thumbnails are small PNGs of the view when the model was
// kept, stored next to the models (model-store.js), so they follow the profile.
import { deleteModel, duplicateModel, listModels, loadModel, readThumbs, renameModel, saveThumb } from './model-store.js';
import { t } from './i18n.js';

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
      return t('gallery_panel.no_thumbnail');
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
    const text = t(`gallery_panel.${label.toLowerCase()}`);
    b.querySelector('.label').textContent = text;
    b.title = t('gallery_panel.action_name', { action: text, name });
    b.setAttribute('aria-label', t('gallery_panel.action_name', { action: text, name }));
    b.addEventListener('click', action);
    return b;
  }

  async function open(name) {
    const ldr = loadModel(storage, name);
    if (!ldr) return;
    if (app.editor.model.size > 0 && !(await app.ask({ title: t('gallery_panel.open_title', { name }), text: t('gallery_panel.open_text'), ok: t('gallery_panel.open_ok'), cancel: t('ask.cancel'), icon: 'folder-open', picture: thumbOf(name) }))) return;
    if (await app.files.openKept(name)) {
      say(t('gallery_panel.opened', { name }));
      ui.panel.hidden = true;
      ui.open.focus();
    }
  }

  const thumbOf = (name) => readThumbs(storage)[name] ?? '';

  async function rename(name) {
    const to = await app.ask({ title: t('gallery_panel.rename_title', { name }), label: t('gallery_panel.rename_prompt', { name }), value: name, ok: t('gallery_panel.rename_ok'), cancel: t('ask.cancel'), icon: 'pencil', picture: thumbOf(name) });
    if (to === null) return;
    const err = renameModel(storage, name, to);
    if (!err && ui.name.value.trim() === name) ui.name.value = to.trim();
    say(err || (to.trim() === name ? t('gallery_panel.same_name') : t('gallery_panel.renamed', { name, to: to.trim() })), err ? 'error' : 'info');
    refresh();
  }

  function duplicate(name) {
    const { name: copy, error } = duplicateModel(storage, name);
    say(error || t('gallery_panel.copy_made', { name: copy }), error ? 'error' : 'info');
    refresh();
  }

  async function remove(name) {
    if (!(await app.ask({ title: t('gallery_panel.delete_title', { name }), text: t('files.file_stays'), ok: t('gallery_panel.delete_ok'), cancel: t('ask.cancel'), icon: 'trash-2', picture: thumbOf(name), danger: true }))) return;
    deleteModel(storage, name);
    say(t('gallery_panel.deleted', { name }));
    refresh();
  }

  function card(name, thumbs) {
    const li = document.createElement('li');
    const picture = document.createElement('div');
    picture.className = 'gallery-thumb';
    if (thumbs[name]) {
      const img = document.createElement('img');
      img.src = thumbs[name];
      img.alt = t('gallery_panel.picture_of', { name });
      picture.append(img);
    } else {
      picture.textContent = t('gallery_panel.no_picture');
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
    say(t('gallery_panel.looking'));
    const ok = await app.shared.syncProfile(app.profiles.active.id);
    say(ok ? t('gallery_panel.up_to_date') : t('gallery_panel.unreachable'), ok ? 'info' : 'error');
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
