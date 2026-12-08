// Profiles and kids mode in the page (#37). Kids mode is a setting of the active profile: the
// starter palette, auto-snap, big buttons, and a question before anything is deleted. It is no
// lock: a grown-up can turn it off in the menu. Models are kept per profile in this browser.
// The bar shows who is building (#104): the profile's picture, plus its name outside kids mode; a tap
// opens a grid of the profiles' pictures to switch.
import { MAIN, addProfile, avatarOf, forgetProfileModels, nameProblem, profileStorage, readProfiles, removeProfile, setKids, writeProfiles } from './profiles.js';

/** Call before initFiles: `.storage` is the profile-aware storage for the models. */
export function createProfiles(rawStorage) {
  let state = readProfiles(rawStorage);
  const profiles = {
    storage: profileStorage(rawStorage, () => state.active),
    get active() { return state.list.find((p) => p.id === state.active); },
    get kids() { return profiles.active.kids; },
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
        ui.remove.disabled = state.active === MAIN;
        paint(ui.badge.querySelector('.avatar'), p);
        ui.badge.querySelector('.profile-name').textContent = p.name;
        const label = `Profile: ${p.name}${p.kids ? ' (child)' : ''}. Switch profile`;
        ui.badge.setAttribute('aria-label', label);
        ui.badge.title = label;
        if (!ui.panel.hidden) grid();
        document.dispatchEvent(new CustomEvent('studbench-kids'));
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
        if (profiles.kids && !target.kids && !(await grownUp('This profile is for grown-ups. Type the PIN to go there.'))) {
          ui.select.value = state.active;
          say('Staying in kids mode.');
          return;
        }
        await change({ ...state, active: ui.select.value }, `Now building as ${target.name}.`);
      });
      ui.kids.addEventListener('change', async () => {
        if (!ui.kids.checked && !(await grownUp('Type the PIN to leave kids mode.'))) {
          ui.kids.checked = true;
          say('Kids mode stays on.');
          return;
        }
        state = setKids(state, state.active, ui.kids.checked);
        save();
        show();
        say(ui.kids.checked ? 'Kids mode is on.' : 'Kids mode is off.');
      });
      ui.add.addEventListener('click', async () => {
        if (profiles.kids && !(await grownUp('Adding a profile is for grown-ups. Type the PIN.'))) { say('No profile was added.'); return; }
        if (app.shared.state === 'on') state = await app.shared.reconcileProfiles(() => readProfiles(rawStorage), (s) => { writeProfiles(rawStorage, s); });
        const problem = nameProblem(state, ui.name.value);
        if (problem) { say(problem, 'error'); return; }
        const name = ui.name.value.trim();
        ui.name.value = '';
        change(addProfile(state, name), `Added the profile ${name}, in kids mode. Its models are kept apart.`);
      });
      ui.remove.addEventListener('click', async () => {
        const p = profiles.active;
        if (p.id === MAIN || !(await grownUp(`Removing the profile ${p.name} is for grown-ups. Type the PIN.`)) || !(await app.ask({ title: `Remove the profile ${p.name}?`, text: 'Its models in this browser are deleted. Files you saved stay.', ok: 'Remove', icon: avatarOf(p).icon, danger: true }))) return;
        app.files.saveCurrent();
        forgetProfileModels(rawStorage, p.id);
        state = removeProfile(state, p.id);
        save();
        show();
        app.files.reload().then(() => say(`Removed the profile ${p.name}.`));
      });
      show();
    },
  };
  return profiles;
}
