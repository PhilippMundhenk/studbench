// The editor: places, selects, moves, turns and deletes parts in the 3D view. Input is Pointer
// Events (mouse, pen and touch alike, #15) and keys; the rules (snapping, collisions) are in
// snap.js, the parts themselves in model.js. The scene follows the model through its changes.
import { ldrawToThree, threeToLdraw } from './coords.js';
import { isTyping } from './keys.js';
import { Model } from './model.js';
import { colourName, partName } from './palette.js';
import { moveBy, partBox, placement, sizeFromBox } from './snap.js';

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const GHOST_OK = 0x2e7d32;
const GHOST_BAD = 0xc62828;

/**
 * view: the scene from scene.js; getLibrary(): the current part loader or null; ui: the toolbar's
 * elements { part, colour, add, rotate, remove, status, list, count }.
 */
export function createEditor(view, getLibrary, ui) {
  const { THREE, camera, controls, renderer } = view;
  const canvas = renderer.domElement;
  const model = new Model();
  const objects = new Map(); // id → three.js group
  const sizes = new Map(); // part file → { w, d, h }
  const raycaster = new THREE.Raycaster();
  const ghostMaterial = new THREE.MeshStandardMaterial({ color: GHOST_OK, transparent: true, opacity: 0.55, depthWrite: false });
  const selectionBox = new THREE.Box3Helper(new THREE.Box3(), 0x2a6fdb);
  selectionBox.visible = false;
  view.scene.add(selectionBox);

  // mode: idle | placing (a new part follows the pointer) | dragging (a part is moved)
  const state = { mode: 'idle', selected: null, ghost: null, spec: null, rotation: 0, target: null, result: null, moved: false, ghostLoad: null, touchId: null };

  function say(text, kind = 'info') {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  }

  const label = (p) => `${partName(p.part)}, ${colourName(p.colour)}`;

  async function load(part, colour) {
    const library = getLibrary();
    if (!library) throw new Error('There is no parts library yet. Get it from the menu first.');
    const group = await library.loadPart(part, colour);
    if (!sizes.has(part)) {
      const box = new THREE.Box3().setFromObject(group);
      sizes.set(part, sizeFromBox(box));
    }
    return group;
  }

  function place(object, p) {
    object.position.set(p.position.x, p.position.y, p.position.z);
    object.rotation.set(0, (p.rotation * Math.PI) / 2, 0);
  }

  // ---- the scene follows the model ----
  function updateList() {
    const items = model.inventory().map((e) => {
      const li = document.createElement('li');
      li.textContent = `${e.count} × ${partName(e.part)}, ${colourName(e.colour)}`;
      return li;
    });
    ui.list.replaceChildren(...items);
    ui.count.textContent = String(model.size);
  }

  const pending = new Set(); // parts still loading for the scene
  /** Resolves when every added part is drawn (or failed to load). */
  const drawn = () => Promise.allSettled([...pending]);

  /** Loads a part and puts it into the scene; false when it moved away or is gone meanwhile. */
  async function draw(part) {
    const object = await load(part.part, part.colour);
    const now = model.get(part.id); // it may have moved or gone while the part loaded
    if (!now || objects.has(part.id)) return false;
    object.userData.partId = part.id;
    place(object, now);
    objects.set(part.id, object);
    view.model.add(object);
    return true;
  }

  model.subscribe(async (change) => {
    const { type, part } = change;
    if (type === 'add') {
      const drawing = draw(part);
      pending.add(drawing);
      const done = await drawing.finally(() => pending.delete(drawing));
      if (!done) return;
    } else if (type === 'update') {
      const object = objects.get(part.id);
      if (object && (change.before.colour !== part.colour || change.before.part !== part.part)) {
        // another colour (or part): draw it again, unless it changed again meanwhile
        const fresh = await load(part.part, part.colour);
        const now = model.get(part.id);
        const old = objects.get(part.id);
        if (!now || !old || now.colour !== part.colour || now.part !== part.part) return;
        view.model.remove(old);
        fresh.userData.partId = part.id;
        place(fresh, now);
        objects.set(part.id, fresh);
        view.model.add(fresh);
      } else if (object) {
        place(object, part);
      }
    } else {
      // remove one, or clear all
      for (const id of type === 'remove' ? [part.id] : [...objects.keys()]) {
        view.model.remove(objects.get(id));
        objects.delete(id);
        if (state.selected === id) select(null);
      }
    }
    updateList();
    showSelection();
    view.render();
  });

  // ---- geometry helpers ----
  const sizeOf = (part) => sizes.get(part);
  const boxOf = (p) => partBox(sizeOf(p.part), p.position, p.rotation);
  const othersThan = (id) => model.parts.filter((p) => p.id !== id && sizes.has(p.part)).map(boxOf);

  /** The part and point under a pointer: { x, z, surface, id } in LDraw units, or null. */
  function pick(clientX, clientY, ignore = null) {
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
    const targets = [view.scene.getObjectByName('baseplate'), ...[...objects.values()].filter((o) => o.userData.partId !== ignore)];
    const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
    if (!hit) return null;
    let object = hit.object;
    while (object && object.userData.partId === undefined) object = object.parent;
    const id = object ? object.userData.partId : null;
    // a part's top is its position.y, the baseplate's 0; the point under the pointer on that top
    // face, so a stud in the way does not shift it
    const surface = id === null ? 0 : model.get(id).position.y;
    const onTop = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), surface), new THREE.Vector3());
    const point = threeToLdraw(onTop ?? hit.point);
    return { x: point.x, z: point.z, surface, id };
  }

  /** Where a canvas point is for an LDraw point (for tests and touch hints). */
  function screenPoint(ldraw) {
    const p = ldrawToThree(ldraw);
    const v = new THREE.Vector3(p.x, p.y, p.z).project(camera);
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  // ---- ghost: the part being placed or moved, green when it may go there, red when not ----
  function setGhost(object) {
    if (state.ghost) view.model.remove(state.ghost);
    state.ghost = object;
    if (!object) return;
    object.traverse((o) => {
      if (o.isMesh) o.material = ghostMaterial;
      if (o.isLineSegments) o.visible = false;
    });
    object.visible = false;
    view.model.add(object);
  }

  function showGhost(target) {
    state.target = target;
    const { spec, ghost } = state;
    if (!ghost || !target) return;
    const others = othersThan(state.mode === 'dragging' ? state.selected : null);
    const result = placement(target, sizeOf(spec.part), state.rotation, others);
    state.result = result;
    place(ghost, { position: result.position, rotation: state.rotation });
    ghost.visible = true;
    ghostMaterial.color.setHex(result.valid ? GHOST_OK : GHOST_BAD);
    ui.ghost.textContent = result.valid ? 'fits here' : `cannot go here: ${result.reason}`;
    ui.ghost.dataset.state = result.valid ? 'ok' : 'error';
    view.render();
  }

  function endGhost() {
    setGhost(null);
    state.mode = 'idle';
    state.result = null;
    state.target = null;
    ui.ghost.textContent = '';
    controls.enabled = true;
    canvas.classList.remove('placing');
    view.render();
  }

  // ---- selection ----
  function showSelection() {
    const object = objects.get(state.selected);
    selectionBox.visible = !!object;
    if (object) selectionBox.box.setFromObject(object);
  }

  function select(id) {
    state.selected = id;
    ui.rotate.disabled = id === null;
    ui.remove.disabled = id === null;
    showSelection();
    if (id !== null) say(`Selected: ${label(model.get(id))}`);
    view.render();
  }

  // ---- actions (buttons, keys and pointer use the same) ----
  async function startPlacing() {
    const spec = { part: ui.part.value, colour: Number(ui.colour.value) };
    try {
      const object = await load(spec.part, spec.colour);
      select(null);
      state.spec = spec;
      state.rotation = 0;
      state.mode = 'placing';
      canvas.classList.add('placing');
      setGhost(object);
      say(`Placing ${label(spec)}: click a stud, or arrows and Enter. R turns it, Esc stops.`);
      showGhost(state.target ?? { x: 0, z: 0, surface: 0 });
    } catch (err) {
      say(err.message, 'error');
    }
  }

  function commitPlacing() {
    const why = ui.allow?.(state.spec); // "only what we have" (#39)
    if (why) {
      say(why, 'error');
      return;
    }
    if (!state.result?.valid) {
      say(`This ${partName(state.spec.part)} cannot go here: ${state.result.reason}.`, 'error');
      return;
    }
    const added = model.add({ ...state.spec, position: state.result.position, rotation: state.rotation });
    say(`Placed ${label(added)}.`);
    showGhost(state.target); // the next one would overlap: shows red until moved
  }

  function rotate() {
    if (state.mode === 'placing') {
      state.rotation = (state.rotation + 1) % 4;
      showGhost(state.target);
      return;
    }
    const p = model.get(state.selected);
    if (!p || !sizeOf(p.part)) return; // still loading
    const turned = placement({ x: p.position.x, z: p.position.z, surface: p.position.y + sizeOf(p.part).h }, sizeOf(p.part), p.rotation + 1, othersThan(p.id));
    if (!turned.valid) {
      say(`Cannot turn it: ${turned.reason}.`, 'error');
      return;
    }
    model.update(p.id, { position: turned.position, rotation: p.rotation + 1 });
    say(`Turned ${label(p)}.`);
  }

  function remove() {
    const p = model.get(state.selected);
    if (!p) return;
    model.remove(p.id);
    say(`Removed ${label(p)}.`);
  }

  function nudge(dx, dz) {
    if (state.mode === 'placing') {
      const t = state.target;
      showGhost({ ...t, x: t.x + dx * 20, z: t.z + dz * 20 });
      return;
    }
    const p = model.get(state.selected);
    if (!p || !sizeOf(p.part)) return; // still loading
    const moved = moveBy(p.position, dx, dz, sizeOf(p.part), p.rotation, othersThan(p.id));
    if (!moved.valid) {
      say(`Cannot move it: ${moved.reason}.`, 'error');
      return;
    }
    model.update(p.id, { position: moved.position });
  }

  /** Editor keys; returns true when the key was used (else the camera may take it). */
  function handleKey(event) {
    if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return false;
    const active = state.mode === 'placing' || state.selected !== null;
    if (event.key === 'Escape' && active) {
      if (state.mode === 'placing') endGhost();
      select(null);
      say('');
      return true;
    }
    if (!active) return false;
    const arrow = ARROWS[event.key];
    if (arrow && !event.shiftKey) {
      nudge(...arrow);
      return true;
    }
    if (event.key === 'r' || event.key === 'R') {
      rotate();
      return true;
    }
    if (event.key === 'Enter' && state.mode === 'placing') {
      commitPlacing();
      return true;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && state.mode !== 'placing') {
      remove();
      return true;
    }
    return false;
  }

  // ---- pointer: capture phase on the work area, so a press on a part never turns the camera ----
  // Touch: a finger down while placing shows the part a little above the finger (so the finger
  // does not hide it), moving the finger moves it, lifting the finger puts it down. A second
  // finger cancels the gesture and belongs to the camera (pinch zoom, two-finger orbit).
  const fingers = new Set();
  const FINGER_LIFT = 56; // px above a touch point
  const lift = (event) => (event.pointerType === 'touch' ? FINGER_LIFT : 0);

  function abortGesture() {
    state.touchId = null;
    if (state.mode === 'dragging') {
      objects.get(state.selected).visible = true;
      endGhost();
      showSelection();
    }
    controls.enabled = true;
  }

  function onPointerDown(event) {
    if (event.pointerType === 'touch') {
      fingers.add(event.pointerId);
      if (fingers.size > 1) {
        abortGesture();
        return;
      }
    }
    if (event.button !== 0 || event.target !== canvas) return;
    if (state.mode === 'placing') {
      controls.enabled = false;
      const target = pick(event.clientX, event.clientY - lift(event));
      if (target) showGhost(target);
      if (event.pointerType === 'touch') {
        state.touchId = event.pointerId;
        canvas.setPointerCapture?.(event.pointerId);
      } else if (target) {
        commitPlacing();
      }
      return;
    }
    const hit = pick(event.clientX, event.clientY);
    if (hit?.id == null) {
      select(null);
      return;
    }
    // a press on a part selects it and starts a move; the camera stays still
    controls.enabled = false;
    select(hit.id);
    const p = model.get(hit.id);
    state.mode = 'dragging';
    state.spec = p;
    state.rotation = p.rotation;
    state.moved = false;
    state.target = null;
    state.ghostLoad = load(p.part, p.colour);
    canvas.setPointerCapture?.(event.pointerId);
  }

  async function onPointerMove(event) {
    if (state.mode === 'placing') {
      if (event.pointerType === 'touch' && state.touchId !== event.pointerId) return;
      const target = pick(event.clientX, event.clientY - lift(event));
      if (target) showGhost(target);
      return;
    }
    if (state.mode !== 'dragging') return;
    const target = pick(event.clientX, event.clientY, state.selected);
    if (!target) return;
    if (!state.ghost) {
      const ghost = await state.ghostLoad;
      if (state.mode !== 'dragging') return; // released while it loaded
      if (!state.ghost) {
        objects.get(state.selected).visible = false;
        setGhost(ghost);
      }
    }
    state.moved = true;
    showGhost(target);
  }

  function onPointerUp(event) {
    fingers.delete(event.pointerId);
    if (state.touchId === event.pointerId) {
      state.touchId = null;
      if (event.type === 'pointerup' && state.result) commitPlacing();
      controls.enabled = true;
      return;
    }
    if (state.mode === 'dragging') {
      const id = state.selected;
      const result = state.result;
      objects.get(id).visible = true;
      endGhost();
      if (state.moved && result) {
        if (result.valid) model.update(id, { position: result.position });
        else say(`Cannot move it there: ${result.reason}.`, 'error');
      }
      showSelection();
    }
    controls.enabled = true;
  }

  const area = canvas.parentElement;
  area.addEventListener('pointerdown', onPointerDown, { capture: true });
  area.addEventListener('pointermove', (event) => { onPointerMove(event).catch((err) => say(err.message, 'error')); });
  area.addEventListener('pointerup', onPointerUp);
  area.addEventListener('pointercancel', onPointerUp);
  ui.add.addEventListener('click', () => startPlacing());
  ui.rotate.addEventListener('click', () => rotate());
  ui.remove.addEventListener('click', () => remove());
  select(null);
  updateList();

  return { model, state, objects, sizes, drawn, handleKey, screenPoint, select, startPlacing, endGhost };
}
