// Local profiles (#37): one per child, no accounts. A profile owns its current model and its list of
// kept models in this browser; the choice "kids mode" belongs to the profile. The first profile
// ("main") keeps the keys the app always used, so models from before profiles are still there.
// Pure apart from the storage object passed in.
const KEY = 'studbench.profiles';
export const MAIN = 'main';
export const MAX_NAME = 30;
const OWN_KEYS = ['studbench.current', 'studbench.models', 'studbench.thumbs'];

const fresh = () => ({ active: MAIN, list: [{ id: MAIN, name: 'Grown-ups', kids: false }] });

/** { active, list: [{ id, name, kids }] }; damaged data gives the single main profile. */
export function readProfiles(storage) {
  try {
    const data = JSON.parse(storage.getItem(KEY));
    const list = (Array.isArray(data?.list) ? data.list : [])
      .filter((p) => p && typeof p.id === 'string' && /^[\w-]+$/.test(p.id) && typeof p.name === 'string')
      .map((p) => ({ id: p.id, name: p.name.slice(0, MAX_NAME), kids: p.kids === true }));
    if (!list.some((p) => p.id === MAIN)) list.unshift(fresh().list[0]);
    return { active: list.some((p) => p.id === data?.active) ? data.active : MAIN, list };
  } catch {
    return fresh();
  }
}

/** Returns an error text when the browser refuses, else ''. */
export function writeProfiles(storage, state) {
  try {
    storage.setItem(KEY, JSON.stringify(state));
    return '';
  } catch {
    return 'This browser would not keep the profiles (its storage is full or switched off).';
  }
}

/** The error in a new profile's name, or ''. */
export function nameProblem(state, name) {
  const n = name.trim();
  if (n === '') return 'Type a name for the profile first.';
  if (n.length > MAX_NAME) return `Use at most ${MAX_NAME} characters.`;
  if (state.list.some((p) => p.name.toLowerCase() === n.toLowerCase())) return `There is a profile called ${n} already.`;
  return '';
}

/** A new state with a profile added (kids mode on) and made the active one. */
export function addProfile(state, name) {
  const id = `p${Math.max(0, ...state.list.map((p) => Number(p.id.slice(1)) || 0)) + 1}`;
  return { active: id, list: [...state.list, { id, name: name.trim(), kids: true }] };
}

/** A new state without the profile (never the main one); the main profile becomes active if needed. */
export function removeProfile(state, id) {
  if (id === MAIN) return state;
  return { active: state.active === id ? MAIN : state.active, list: state.list.filter((p) => p.id !== id) };
}

export function setKids(state, id, kids) {
  return { ...state, list: state.list.map((p) => (p.id === id ? { ...p, kids } : p)) };
}

export const profileKey = (key, id) => (id === MAIN || !OWN_KEYS.includes(key) ? key : `studbench.profile.${id}.${key.slice('studbench.'.length)}`);

/**
 * A storage object that gives the active profile its own current model and list of kept models;
 * every other key (author, owned parts, theme) is shared. `getId()` says which profile is active.
 */
export function profileStorage(storage, getId) {
  return {
    getItem: (key) => storage.getItem(profileKey(key, getId())),
    setItem: (key, value) => storage.setItem(profileKey(key, getId()), value),
    removeItem: (key) => storage.removeItem(profileKey(key, getId())),
  };
}

/** Deletes the models of a profile (when the profile is removed). */
export function forgetProfileModels(storage, id) {
  for (const key of OWN_KEYS) storage.removeItem(profileKey(key, id));
}
