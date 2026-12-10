// Profiles and kids mode in the page (#37). Kids mode is a setting of the active profile: the
// starter palette, auto-snap, big buttons; deleting needs no question (Undo, #109). It is no
// lock: a grown-up can turn it off in the menu. Models are kept per profile in this browser.
// The bar shows who is building (#104): the profile's picture, plus its name outside kids mode; a tap
// opens a grid of the profiles' pictures to switch.
import { MAIN, addProfile, avatarOf, forgetProfileModels, nameProblem, profileStorage, readProfiles, removeProfile, setKids, writeProfiles } from './profiles.js';
import { DEFAULT_SIZE, readKidsSettings, writeKidsSettings } from './kids-catalogue.js';
import { t } from './i18n.js';

/** Call before initFiles: `.storage` is the profile-aware storage for the models. */
export function createProfiles(rawStorage) {
  let state = readProfiles(rawStorage);
  const profiles = {
    storage: profileStorage(rawStorage, () => state.active),
    get active() { return state.list.find((p) => p.id === state.active); },
    get kids() { return profiles.active.kids; },
    /** The kids catalogue of the active profile (#156): { size: 'small' | 'medium' | 'all', owned }. */
    catalogue(config = null) { return readKidsSettings(rawStorage, state.active, config?.kidsAllParts ? 'all' : DEFAULT_SIZE); },
    /** Wires the menu; call after initFiles. */
    init(app, ui) {
      const root = document.documentElement;
      const say = (text, kind = 'info') => {
        ui.status.textContent = text;
        ui.status.dataset.state = kind;
      };
      const save = () => {
        const err = writeProfiles(rawStorage, state);
        if (err) say(err, 'error');
        else if (app.shared.state !== 'off') app.shared.pushProfiles(state.list);
      };
      function show() {
        const p = profiles.active;
        root.dataset.kids = String(p.kids);
        ui.select.replaceChildren(...state.list.map((x) => new Option(x.name, x.id)));
        ui.select.value = state.active;
        ui.kids.checked = p.kids;
        showCatalogue();
        ui.remove.disabled = state.active === MAIN;
        paint(ui.badge.querySelector('.avatar'), p);
        ui.badge.querySelector('.profile-name').textContent = p.name;
        const label = t('profiles_panel.label', { name: p.name, kids: p.kids ? t('profiles_panel.label_kids') : '' });
        ui.badge.setAttribute('aria-label', label);
        ui.badge.title = label;
        if (!ui.panel.hidden) grid();
        document.dispatchEvent(new CustomEvent('studbench-kids'));
      }
      // the kids catalogue of the active profile (#156): its size and "only what we have", changed behind the PIN
      function showCatalogue() {
        if (!ui.catalogue) return;
        const settings = profiles.catalogue(app.config);
        ui.catalogueRow.hidden = !profiles.active.kids;
        ui.catalogue.value = settings.size;
        ui.ownedRow.hidden = !(app.config?.studstashUrl || app.owned?.counts);
        ui.owned.checked = settings.owned;
      }
      async function changeCatalogue() {
        const before = profiles.catalogue(app.config);
        if (!(await app.pin.require(t('profiles_panel.catalogue_pin')))) {
          ui.catalogue.value = before.size;
          ui.owned.checked = before.owned;
          say(t('profiles_panel.catalogue_kept'));
          return;
        }
        if (!writeKidsSettings(rawStorage, state.active, { size: ui.catalogue.value, owned: ui.owned.checked })) say(t('profiles.storage_refused'), 'error');
        else say(t('profiles_panel.catalogue_changed'));
        document.dispatchEvent(new CustomEvent('studbench-catalogue'));
      }
      /** Gives an avatar element the profile's icon and colour. */
      function paint(el, profile) {
        const { icon, colour } = avatarOf(profile);
        el.dataset.colour = String(colour);
        el.querySelector('.icon').dataset.icon = icon;
      }
      function grid() {
        ui.grid.replaceChildren(...state.list.map((x) => {
          const li = document.createElement('li');
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'avatar-choice';
          b.dataset.profile = x.id;
          b.setAttribute('aria-pressed', String(x.id === state.active));
          b.setAttribute('aria-label', x.name);
          b.title = x.name;
          b.innerHTML = '<span class="avatar"><span class="icon" aria-hidden="true"></span></span><span class="label"></span>';
          paint(b.querySelector('.avatar'), x);
          b.querySelector('.label').textContent = x.name;
          b.addEventListener('click', () => {
            ui.panel.hidden = true;
            ui.badge.focus();
            if (x.id === state.active) return;
            ui.select.value = x.id;
            ui.select.dispatchEvent(new Event('change'));
          });
          li.append(b);
          return li;
        }));
      }
      ui.badge.addEventListener('click', () => {
        ui.panel.hidden = !ui.panel.hidden;
        if (ui.panel.hidden) return;
        grid();
        ui.grid.querySelector('[aria-pressed="true"]').focus();
      });
      ui.close.addEventListener('click', () => {
        ui.panel.hidden = true;
        ui.badge.focus();
      });
      async function change(next, message) {
        app.files.saveCurrent(); // the model of the profile that is left
        state = next;
        save();
        show();
        await app.shared.syncProfile(state.active);
        await app.files.reload();
        say(message);
      }
      // with a PIN set (#83) leaving kids mode and other grown-up actions ask for it first
      const grownUp = (reason) => app.pin.require(reason);
      ui.select.addEventListener('change', async () => {
        const target = state.list.find((p) => p.id === ui.select.value);
        if (profiles.kids && !target.kids && !(await grownUp(t('profiles_panel.grownups_switch')))) {
          ui.select.value = state.active;
          say(t('profiles_panel.staying_kids'));
          return;
        }
        await change({ ...state, active: ui.select.value }, t('profiles_panel.now_building', { name: target.name }));
      });
      ui.kids.addEventListener('change', async () => {
        if (!ui.kids.checked && !(await grownUp(t('profiles_panel.leave_kids_pin')))) {
          ui.kids.checked = true;
          say(t('profiles_panel.kids_stays_on'));
          return;
        }
        state = setKids(state, state.active, ui.kids.checked);
        save();
        show();
        say(ui.kids.checked ? t('profiles_panel.kids_on') : t('profiles_panel.kids_off'));
      });
      ui.catalogue?.addEventListener('change', changeCatalogue);
      ui.owned?.addEventListener('change', changeCatalogue);
      document.addEventListener('studbench-owned', showCatalogue);
      ui.add.addEventListener('click', async () => {
        if (profiles.kids && !(await grownUp(t('profiles_panel.add_pin')))) { say(t('profiles_panel.none_added')); return; }
        if (app.shared.state === 'on') state = await app.shared.reconcileProfiles(() => readProfiles(rawStorage), (s) => { writeProfiles(rawStorage, s); });
        const problem = nameProblem(state, ui.name.value);
        if (problem) { say(problem, 'error'); return; }
        const name = ui.name.value.trim();
        ui.name.value = '';
        change(addProfile(state, name), t('profiles_panel.added', { name }));
      });
      ui.remove.addEventListener('click', async () => {
        const p = profiles.active;
        if (p.id === MAIN || !(await grownUp(t('profiles_panel.remove_pin', { name: p.name }))) || !(await app.ask({ title: t('profiles_panel.remove_title', { name: p.name }), text: t('profiles_panel.remove_text'), ok: t('profiles_panel.remove_ok'), cancel: t('ask.cancel'), icon: avatarOf(p).icon, danger: true }))) return;
        app.files.saveCurrent();
        forgetProfileModels(rawStorage, p.id);
        state = removeProfile(state, p.id);
        save();
        show();
        app.files.reload().then(() => say(t('profiles_panel.removed', { name: p.name })));
      });
      show();
    },
  };
  return profiles;
}
