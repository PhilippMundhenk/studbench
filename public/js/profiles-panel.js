// Profiles and kids mode in the page (#37). Kids mode is a setting of the active profile: the
// starter palette, auto-snap, big buttons, and a question before anything is deleted. It is no
// lock: a grown-up can turn it off in the menu. Models are kept per profile in this browser.
import { MAIN, addProfile, forgetProfileModels, nameProblem, profileStorage, readProfiles, removeProfile, setKids, writeProfiles } from './profiles.js';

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
        ui.badge.textContent = `Building as ${p.name}`;
        ui.badge.hidden = state.active === MAIN && !p.kids;
        document.dispatchEvent(new CustomEvent('studbench-kids'));
      }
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
        if (p.id === MAIN || !(await grownUp(`Removing the profile ${p.name} is for grown-ups. Type the PIN.`)) || !window.confirm(`Remove the profile ${p.name}? Its models in this browser are deleted. Files you saved stay.`)) return;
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
