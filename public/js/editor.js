// The editor: places, selects, moves, turns and deletes parts in the 3D view. Input is Pointer
// Events (mouse, pen and touch alike, #15) and keys; the rules (snapping, collisions) are in
// snap.js, the parts themselves in model.js. The scene follows the model through its changes.
// Selection (#38): a click selects a part (and the rest of its group), Shift+click adds or takes
// away, Shift+drag on the plate selects with a box. Moving, turning, mirroring, deleting, copying,
// pasting and grouping act on the whole selection as one undo step (model.batch).
// Touch (#132): placing ends with the Done button; in select mode a tap selects, a finger only moves
// a part that was already selected, long-press or "Select more" select several, and a context bar
// sits next to the selection. The gesture rules and the hit tolerance are in touch.js, the bars in
// context-bar.js; mouse and keys work as before. #136: a tap places at the finger, a dragged part
// keeps its grab offset, and the editor turns, pans and zooms the view for fingers (one finger orbits,
// two pan, pinch, twist). #211: while placing one finger only aims (press to aim, lift to place, also
// from a palette tile); the view turns with two fingers or the view's turn knob.
// #212: handles next to a selection made by touch (handles.js) move it a stud along the plate, a level
// up or down, turn it (the icon says what Turn does and the angle) and tip it; each tap one undo step.
import { ldrawToThree, threeToLdraw } from './coords.js';
import { isTyping } from './keys.js';
import { Model, mirroredTurn, normalizeRotation, rotationMatrix, tipped } from './model.js';
import { COLOURS, STARTER_COLOURS, colourName, partName } from './palette.js';
import { colourOrder, createPaintPicker } from './paint-picker.js';
import { RADIUS as SNAP_RADIUS, nearestPlacement } from './autosnap.js';
import { backed, footprint, groupLanding, insideBaseplate, moveBy, nextTo, ontoPlate, orientedSize, overlaps, partBox, placedStuds, placement, sizeFromBox, standsOn } from './snap.js';
import { onSideStud, partNames, placedSideStuds, sideJoints, studsFromLdraw } from './studs.js';
import { nextAngle } from './hinges.js';
import { barJoints, barPlacement } from './bars.js';
import { STUD } from './coords.js';
import { createInstancer } from './instances.js';
import { SpatialHash } from './spatial.js';
import { SWINGS, connectionPlacement, connectorsOf, hinged, isFigure, isJoint, jointsOf, needsFrame, nextJointStep, nextSwing, placedConnectors } from './connections.js';
import { resolvePart } from './library.js';
import { t } from './i18n.js';
import { LIFT_LDU, TAP_SLOP, swipedAcross, TWIST_START, VIEW_TURN, LONG_PRESS_MS, coverOf, holdTimer, isDoubleTap, nearestWithin, nextUnder, onAny, orbitBy, pressKind, ringPoints, sameSpot, sideTarget, tapAction, travelled, twoFingers } from './touch.js';
import { createContextBar, createDoneButton } from './context-bar.js';
import { SHAPES, TURN_ICONS, createHandles, groundSteps } from './handles.js';
import { roomAhead } from './framing.js';
import { XRAY_MS, angleText, arcPath, coveredStuds, feel } from './snap-feedback.js';

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const GHOST_OK = 0x2e7d32;
const GHOST_BAD = 0xc62828;
const UNDO_SHOWN_MS = 8000; // the floating Undo after a delete by touch
const SELECTION_COLOUR = 0x2a6fdb;
const FLASH_COLOUR = 0xffb300; // the short highlight when a second tap picks the next part (#174)
const FLASH_MS = 600;
const BEHIND_DEPTH = 6; // parts a finger's aim (or a held finger, #241) looks through for the place right behind a wall (#236)
const FINGER_SLACK = 24; // px around the status line where a finger counts as under it (#238)
const PREFER_MAX = 300; // up to this many parts the handles keep clear of the other parts (#212)

/**
 * view: the scene from scene.js; getLibrary(): the current part loader or null; ui: the toolbar's
 * elements { part, colour, add, rotate, remove, status, list, count }.
 */
export function createEditor(view, getLibrary, ui) {
  const { THREE, camera, controls, renderer } = view;
  const canvas = renderer.domElement;
  const model = new Model();
  // id → proxy: an empty group with an invisible box, for picking, frames and bounds; the part
  // itself is drawn by the instancer, one draw per part and colour for all copies (#41)
  const objects = new Map();
  const instancer = createInstancer(THREE, view.model);
  const templates = new Map(); // "part colour" → loaded part (the copy the instances draw)
  const proxyGeometry = new Map(); // part file → box geometry
  const proxyMaterial = new THREE.MeshBasicMaterial();
  const hash = new SpatialHash(); // part boxes for collisions and snapping
  const sizes = new Map(); // part file → { w, d, h, studs? }
  const boxes = new Map(); // part file → its bounding box, for an exact size once its connectors are read (#162)
  const studs = new Map(); // part file → the studs on its top from its file (#161), once read
  const sideStuds = new Map(); // part file → its side studs (#166)
  const connectors = new Map(); // part file → its pin, axle, hole and hinge connectors (#45), once read
  const raycaster = new THREE.Raycaster();
  // picking by the part's shape (#174): its triangles, not its box (a frame's box covers its door)
  const shapes = new Map(); // id → the loaded part the instances draw for it
  const shapeMeshes = new WeakMap(); // loaded part → its meshes [{ geometry, local }]
  const probe = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const localRay = new THREE.Ray();
  const inverse = new THREE.Matrix4();
  const boxPoint = new THREE.Vector3();
  const holder = new THREE.Box3();
  const ghostMaterial = new THREE.MeshStandardMaterial({ color: GHOST_OK, transparent: true, opacity: 0.55, depthWrite: false });
  const selectionBox = new THREE.Box3Helper(new THREE.Box3(), SELECTION_COLOUR);
  selectionBox.visible = false;
  // a clear outline (#132): drawn over the parts, never hidden behind them
  selectionBox.material.depthTest = false;
  selectionBox.renderOrder = 999;
  view.scene.add(selectionBox);
  // #213: where a dragged part lands: a shadow on its footprint and a stem up to the part floating above it
  const landing = new THREE.Group();
  landing.name = 'landing';
  landing.visible = false;
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: GHOST_OK, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial);
  const stemMaterial = new THREE.LineBasicMaterial({ color: GHOST_OK, depthTest: false });
  const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), stemMaterial);
  stem.renderOrder = 998;
  landing.add(shadow, stem);
  view.scene.add(landing);
  // #214: the studs the part will cover glow, a ring marks the connection point, parts in front of a
  // hidden landing are drawn see-through (all in the model's LDraw axes)
  const GLOWS = 64;
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide });
  const glows = new THREE.InstancedMesh(new THREE.CircleGeometry(5, 20).rotateX(Math.PI / 2), glowMaterial, GLOWS);
  glows.name = 'glowing studs';
  glows.count = 0;
  glows.renderOrder = 997;
  glows.frustumCulled = false;
  glows.visible = false;
  view.model.add(glows);
  const ring = new THREE.Mesh(new THREE.RingGeometry(9, 13, 32), new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }));
  ring.name = 'connection ring';
  ring.renderOrder = 997;
  ring.visible = false;
  view.model.add(ring);
  const seeThroughMaterial = new THREE.MeshStandardMaterial({ color: 0x90a4ae, transparent: true, opacity: 0.22, depthWrite: false });
  const seen = new Map(); // id → its see-through copy (or the promise of it)
  const glowMatrix = new THREE.Matrix4();

  // mode: idle | placing (a new part follows the pointer) | dragging (a part is moved); the view's
  // data-edit-mode shows it. selected: the part clicked last (the one a drag moves); selection:
  // every selected id. Touch (#132): press is the finger down in select mode, more is "Select
  // more", via is how the selection was made last ('touch' shows the context bar).
  const state = { trail: [], feel: false, felt: null, seeThrough: new Set(), lifted: false, dragFrom: null, mode: 'idle', selected: null, selection: new Set(), clipboard: [], box: null, ghost: null, mates: [], matesLoad: null, spec: null, rotation: 0, swing: 0, tilt: 0, angle: 0, target: null, result: null, moved: false, ghostLoad: null, grab: null, press: null, more: false, via: null, undoAt: null, last: null, lastVia: null, flashes: 0, finger: null };
  const buzz = () => ui.haptic?.();

  function say(text, kind = 'info') {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  }

  const label = (p) => t('editor.part_label', { part: partName(p.part), colour: colourName(p.colour) });

  /**
   * Reads a part's connectors from its file and sub-parts (connections.js) and its studs (studs.js, #161,
   * also from the parts it is drawn with); none when they cannot be read.
   */
  async function readConnectors(library, part) {
    connectors.set(part, []);
    try {
      const text = await resolvePart(library.source, part);
      const files = new Map();
      let next = partNames(text);
      for (let depth = 0; next.length && depth < 4; depth += 1) {
        const found = [];
        for (const name of next.filter((n) => !files.has(n))) {
          // a sub-part is needed; a part it refers to that is not there leaves only its studs out
          files.set(name, name.startsWith('s/') ? await resolvePart(library.source, name) : await resolvePart(library.source, name).catch(() => ''));
          found.push(...partNames(files.get(name)));
        }
        next = found;
      }
      const subparts = new Map([...files].filter(([name]) => name.startsWith('s/')));
      connectors.set(part, connectorsOf(part, text, subparts));
      // the studs on its top: a part whose file was read and has none takes nothing on top (a tile)
      const found = studsFromLdraw(text, files);
      studs.set(part, found.top);
      sideStuds.set(part, found.side);
      if (sizes.has(part)) sizes.set(part, { ...sizes.get(part), studs: studs.get(part) });
    } catch {
      connectors.set(part, connectorsOf(part, '', new Map()));
    }
    // a Minifig part's origin is a joint, not its middle (#162): its box is measured exactly
    if (isFigure(connectors.get(part)) && boxes.has(part) && sizes.get(part)?.hx === undefined) {
      sizes.set(part, { ...sizeFromBox(boxes.get(part), { exact: true }), ...(studs.has(part) ? { studs: studs.get(part) } : {}) });
      for (const p of model.parts) if (p.part === part && objects.has(p.id)) hash.set(p.id, boxOf(p));
    }
  }

  /**
   * A place where the moving part connects by a pin, axle or hinge to a part near the pointer
   * (#45), with the same checks as placement(), or null when there is none.
   */
  function connectionResult(target, part, skip) {
    const own = connectors.get(part);
    if (!own?.length || !target.ray) return null;
    const near = new Set(hash.near(around(target.x, target.z, { w: 4, d: 4 }), skip));
    if (target.id !== null && !skip.has(target.id)) near.add(target.id);
    // a door or pane: a frame whose opening the ray passes through counts too, also when the floor it
    // finds behind the opening is far from it (#214)
    if (needsFrame(own)) for (const id of framesAlong(target.ray, skip)) near.add(id);
    const targets = [...near].filter((id) => objects.get(id)?.visible).map((id) => model.get(id)).filter(Boolean)
      .map((p) => ({ id: p.id, connectors: placedConnectors(connectors.get(p.part) ?? [], p) }))
      .filter((t) => t.connectors.length);
    const found = targets.length ? connectionPlacement({ own, rotation: state.rotation, step: state.swing, angle: state.angle, targets, ray: target.ray })
      ?? barPlacement({ own, targets, ray: target.ray, roll: state.rotation, angle: state.angle }) : null; // a bar in a clip (#167)
    if (!found) return null;
    const swing = found.swing ?? 0;
    const box = partBox(orientedSize(sizeOf(part), found.tilt ?? 0, found.bend ?? 0, found.bendAxis ?? 'x'), found.position, found.rotation, swing);
    // it may overlap the part it connects to and what that part hangs on (a tyre the wheel holder, #160);
    // a Minifig part the whole figure (a tool in a hand reaches past the legs, #162)
    const holding = found.connector.kind === 'fig' || found.connector.hand ? figureOf(found.target, joints([...near])) // a bar in a hand too (#220)
      : joints([...near]).flatMap((j) => (j.a === found.target ? [j.b] : j.b === found.target ? [j.a] : []));
    let reason = '';
    if (!insideBaseplate(box)) reason = t('snap.outside_baseplate');
    else if (othersThan(new Set([...skip, found.target, ...holding]), box).some((other) => overlaps(box, other))) reason = t('snap.overlaps');
    // a door in its frame (#153): Turn swings it open instead of turning it
    const swings = !!found.connector.open && own.some((c) => c.swings);
    // a hinge or turntable (#165): Turn steps its angle
    const onPole = found.connector.kind === 'bar' && !found.tilt && Math.abs(found.connector.axis.y) > 0.99; // a flag turns round its pole (#167)
    const joint = isJoint(found.connector) ? { kind: found.connector.kind, step: found.connector.step ?? 15 } : onPole ? { kind: 'swivel', step: 22.5 } : null;
    return { position: found.position, rotation: found.rotation, swing, tilt: found.tilt ?? 0, bend: found.bend ?? 0, bendAxis: found.bendAxis ?? 'x', swings, joint, box, valid: !reason, reason, connected: found.target, at: found.connector.at ?? null };
  }

  /** The frames (parts with a hinge side for a door or pane) whose box a ray (LDraw) passes through (#214). */
  function framesAlong(ray, skip) {
    const three = { origin: ldrawToThree(ray.origin), dir: ldrawToThree(ray.dir) };
    raycaster.ray.origin.set(three.origin.x, three.origin.y, three.origin.z);
    raycaster.ray.direction.set(three.dir.x, three.dir.y, three.dir.z).normalize();
    return hash.alongRay(ray.origin, ray.dir).filter((id) => {
      const p = model.get(id);
      if (!p || skip.has(id) || !objects.get(id)?.visible) return false;
      if (!(connectors.get(p.part) ?? []).some((c) => c.kind === 'pivot' && c.gender === 'F')) return false;
      return boxDistance(objects.get(id)) !== null;
    });
  }

  /** The parts joined to `id` through `links` ([{ a, b }]), one after the other: a whole figure (#162). */
  function figureOf(id, links) {
    const seen = new Set([id]);
    const todo = [id];
    while (todo.length) {
      const now = todo.pop();
      for (const { a, b } of links) {
        const other = a === now ? b : b === now ? a : null;
        if (other !== null && !seen.has(other)) { seen.add(other); todo.push(other); }
      }
    }
    return [...seen];
  }

  /**
   * The LDraw colours a placed part is drawn in, sorted: its own and the fixed colours of its file (a
   * torso with arms keeps its yellow hands when it is painted, #184). For the tests and the MCP tools.
   */
  async function coloursOf(id) {
    const p = model.get(id);
    if (!p) return [];
    const codes = new Set();
    (await template(p.part, p.colour)).traverse((o) => {
      if (o.isMesh) for (const m of [o.material].flat()) if (m?.userData?.code !== undefined) codes.add(String(m.userData.code));
    });
    return [...codes].sort((a, b) => Number(a) - Number(b));
  }

  /** Parts held to each other by pins, hubs, tyre seats or frames (#160): [{ a, b }] of `ids` or of all. */
  function joints(ids = null) {
    const list = (ids ? ids.map((id) => model.get(id)) : model.parts).filter((p) => p && connectors.get(p.part)?.length)
      .map((p) => ({ id: p.id, connectors: placedConnectors(connectors.get(p.part), p) }));
    // and parts on side studs (#166)
    const parts = (ids ? ids.map((id) => model.get(id)) : model.parts).filter(Boolean);
    const all = [...jointsOf(list), ...barJoints(list), ...sideJoints(parts, (part) => sideStuds.get(part), sizeOf)];
    return [...new Map(all.map((j) => [`${j.a} ${j.b}`, j])).values()]; // a bar in a clip is found by both (#167)
  }

  /**
   * A place on a side stud of the part under the pointer (#166): the part on its side, a stud hole on
   * the stud nearest the pointer's ray, Turn rolling it; with the same checks as placement(), or null.
   */
  function sideStudResult(target, part, skip) {
    if (target.id === null || skip.has(target.id) || !target.ray || !sizeOf(part)) return null;
    const below = model.get(target.id);
    const studsThere = placedSideStuds(sideStuds.get(below?.part), below ?? {});
    if (!studsThere.length) return null;
    const { origin, dir } = target.ray;
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const nearOnRay = (s) => {
      const t = ((s.x - origin.x) * dir.x + (s.y - origin.y) * dir.y + (s.z - origin.z) * dir.z) / len;
      return { x: origin.x + (dir.x / len) * t, y: origin.y + (dir.y / len) * t, z: origin.z + (dir.z / len) * t };
    };
    const away = (s) => { const q = nearOnRay(s); return Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z); };
    const stud = studsThere.reduce((a, b) => (away(b) < away(a) ? b : a));
    if (away(stud) > 16) return null;
    const on = onSideStud(stud, sizeOf(part), state.rotation, nearOnRay(stud));
    const box = partBox(sizeAs(part, on.tilt), on.position, on.rotation);
    let reason = '';
    if (!insideBaseplate(box)) reason = t('snap.outside_baseplate');
    else if (othersThan(new Set([...skip, target.id]), box).some((other) => overlaps(box, other))) reason = t('snap.overlaps');
    return { position: on.position, rotation: on.rotation, tilt: on.tilt, box, valid: !reason, reason, connected: target.id, side: true, at: stud };
  }

  const pending = new Set(); // parts (and their connectors) still loading for the scene
  /**
   * Resolves when every part of the model is drawn (or failed to load), also those added while it
   * waits: the signal the panels and the tests wait for instead of a fixed time (#140).
   */
  async function drawn() {
    while (pending.size) await Promise.allSettled([...pending]);
  }
  /** Counts a load in drawn() until it settles; gives the same promise back. */
  const track = (promise) => {
    pending.add(promise);
    const gone = () => pending.delete(promise);
    promise.then(gone, gone);
    return promise;
  };

  async function load(part, colour) {
    const library = getLibrary();
    if (!library) throw new Error(t('editor.no_library'));
    const group = await library.loadPart(part, colour);
    if (!connectors.has(part)) track(readConnectors(library, part));
    if (!sizes.has(part)) {
      const box = new THREE.Box3().setFromObject(group);
      boxes.set(part, box);
      // a door's origin is its hinge (#153), a Minifig part's a joint (#162); the studs on its top (#161)
      sizes.set(part, { ...sizeFromBox(box, { exact: hinged(part) || isFigure(connectors.get(part) ?? []) }), ...(studs.has(part) ? { studs: studs.get(part) } : {}) });
    }
    return group;
  }

  function place(object, p) {
    object.position.set(p.position.x, p.position.y, p.position.z);
    if (p.tilt || p.bend) {
      // on its side or upside down (#164), a hinge bent (#165): the whole LDraw matrix (the model group is in LDraw axes)
      const m = rotationMatrix(p.rotation, p.swing ?? 0, p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x');
      object.setRotationFromMatrix(new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1));
    } else object.rotation.set(0, ((p.rotation * 90 + (p.swing ?? 0)) * Math.PI) / 180, 0);
    // pick() casts its ray against the world matrices, and a render (a task later) is what would
    // update them: a click or tap that comes before it would find the part where it was
    object.updateMatrixWorld(true);
    if (object.userData.partId !== undefined) instancer.update(object.userData.partId);
  }

  /** Shows or hides a placed part (it is hidden while it is dragged). */
  function show(id, on) {
    const object = objects.get(id);
    if (!object) return;
    object.visible = on;
    instancer.update(id);
  }

  /** The part in a colour as drawn by the instances, loaded once. */
  function template(part, colour) {
    const key = `${part} ${colour}`;
    if (!templates.has(key)) {
      const promise = load(part, colour);
      templates.set(key, promise);
      promise.catch(() => templates.delete(key));
    }
    return templates.get(key);
  }

  /** A placed part: the proxy for picking and bounds, and its copy in the instances. */
  async function drawPart(p) {
    const shape = await template(p.part, p.colour);
    if (!proxyGeometry.has(p.part)) {
      const box = new THREE.Box3().setFromObject(shape);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      proxyGeometry.set(p.part, new THREE.BoxGeometry(size.x, size.y, size.z).translate(centre.x, centre.y, centre.z));
    }
    const proxy = new THREE.Group();
    const box = new THREE.Mesh(proxyGeometry.get(p.part), proxyMaterial);
    box.visible = false;
    proxy.add(box);
    return { proxy, shape };
  }

  function putInScene(id, now, { proxy, shape }) {
    proxy.userData.partId = id;
    objects.set(id, proxy);
    shapes.set(id, shape);
    view.model.add(proxy);
    instancer.add(id, `${now.part} ${now.colour}`, shape, proxy);
    place(proxy, now);
    hash.set(id, boxOf(now));
  }

  function takeOut(id) {
    view.model.remove(objects.get(id));
    objects.delete(id);
    shapes.delete(id);
    instancer.remove(id);
    hash.delete(id);
  }

  // the list, the selection frame and the picture follow once per burst of changes (a file of
  // thousands of parts is one update, not thousands)
  let refreshing = 0;
  function refresh() {
    if (refreshing) return;
    refreshing = setTimeout(() => {
      refreshing = 0;
      updateList();
      showSelection();
      view.render();
    }, 0);
  }

  // ---- the scene follows the model ----
  function updateList() {
    const items = model.inventory().map((e) => {
      const li = document.createElement('li');
      li.textContent = t('editor.inventory_line', { count: e.count, part: partName(e.part), colour: colourName(e.colour) });
      return li;
    });
    ui.list.replaceChildren(...items);
    ui.count.textContent = String(model.size);
  }


  /** Loads a part and puts it into the scene; false when it moved away or is gone meanwhile. */
  async function draw(part) {
    const drawing = await drawPart(part);
    const now = model.get(part.id); // it may have moved or gone while the part loaded
    if (!now || objects.has(part.id)) return false;
    putInScene(part.id, now, drawing);
    return true;
  }

  let changes = 0; // counts the model's changes: a handle's step did something when it went up (#212)
  model.subscribe(async (change) => {
    const { type, part } = change;
    changes += 1;
    if (type !== 'update' && state.mode === 'placing') syncButtons(); // Delete takes back the part placed last (#151)
    if (type === 'add') {
      const done = await track(draw(part));
      if (!done) return;
    } else if (type === 'update') {
      const object = objects.get(part.id);
      if (object && (change.before.colour !== part.colour || change.before.part !== part.part)) {
        // another colour (or part): draw it again, unless it changed again meanwhile
        const fresh = await track(drawPart(part));
        const now = model.get(part.id);
        const old = objects.get(part.id);
        if (!now || !old || now.colour !== part.colour || now.part !== part.part) return;
        const visible = old.visible;
        takeOut(part.id);
        putInScene(part.id, now, fresh);
        if (!visible) show(part.id, false);
      } else if (object) {
        place(object, part);
        if (sizes.has(part.part)) hash.set(part.id, boxOf(part));
      }
    } else {
      // remove one, or clear all
      for (const id of type === 'remove' ? [part.id] : [...objects.keys()]) {
        takeOut(id);
        if (state.selection.has(id)) {
          state.selection.delete(id);
          if (state.selected === id) state.selected = state.selection.size ? [...state.selection][0] : null;
          syncButtons();
        }
      }
    }
    refresh();
  });

  // ---- geometry helpers ----
  const sizeOf = (part) => sizes.get(part);
  const boxOf = (p) => partBox(orientedSize(sizeOf(p.part), p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x'), p.position, p.rotation, p.swing ?? 0);
  /** A part's size as it lies now: on its side or upside down its box is another (#164). */
  const sizeAs = (part, tilt) => orientedSize(sizeOf(part), tilt ?? 0);
  /**
   * Boxes of the parts that are not `id` (one id, or a Set of ids) near `area` (a box, or a point
   * { x, z } with the part's size): only those can collide, found through the spatial hash.
   */
  const othersThan = (id, area) => {
    const skip = id instanceof Set ? id : new Set([id]);
    return hash.boxesNear(area, skip);
  };
  /** The area a part of `size` may cover around (x, z) in any turn, as a box for othersThan. */
  const around = (x, z, size) => {
    const r = (Math.max(size.w, size.d) * STUD) / 2 + STUD;
    return { min: { x: x - r, y: 0, z: z - r }, max: { x: x + r, y: 0, z: z + r } };
  };
  const selectedParts = () => [...state.selection].map((id) => model.get(id)).filter(Boolean);
  const many = (n) => t(n === 1 ? 'editor.part_one' : 'editor.part_other', { count: n });

  /** Why parts may not stand where they are given ('' when they may); `skip` are ids to ignore. */
  function problemOf(parts, skip) {
    const boxes = parts.map(boxOf);
    const others = boxes.flatMap((b) => othersThan(skip, b));
    if (!boxes.every(insideBaseplate)) return t('snap.outside_baseplate');
    if (boxes.some((b, i) => others.some((o) => overlaps(b, o)) || boxes.some((c, j) => j !== i && overlaps(b, c)))) return t('snap.overlaps');
    return '';
  }

  /**
   * The selected parts `moved` sideways or turned (same order), landed as one group (#210): the moving
   * parts are not ground for each other; with `drop` (a drag) the group lands on the highest surface
   * under it, else it settles at its height. { parts, valid, reason }.
   */
  function landGroup(moved, drop) {
    const boxes = moved.map(boxOf);
    const area = { min: { x: Math.min(...boxes.map((b) => b.min.x)), y: 0, z: Math.min(...boxes.map((b) => b.min.z)) }, max: { x: Math.max(...boxes.map((b) => b.max.x)), y: 0, z: Math.max(...boxes.map((b) => b.max.z)) } };
    const others = hash.near(area, state.selection).map((id) => model.get(id)).filter(Boolean).map((p) => {
      const studsOnTop = sizeAs(p.part, p.tilt)?.studs;
      return { ...boxOf(p), bare: Array.isArray(studsOnTop) && !studsOnTop.length }; // a tile takes nothing
    });
    const land = groupLanding(boxes, others, { drop });
    return { parts: moved.map((q) => ({ ...q, position: { ...q.position, y: q.position.y + land.dy } })), valid: land.valid, reason: land.reason };
  }

  /** Moves or turns the selected parts to `moved` as one landed group (#210), as one step; false when they may not go. */
  function moveGroup(moved, what) {
    const landed = landGroup(moved, false);
    if (!landed.valid) {
      say(t(`editor.cannot_${what}_them`, { reason: landed.reason }), 'error');
      return false;
    }
    return applySelection(landed.parts, what);
  }

  /** Changes the selected parts to `moved` (same order) as one step, if they fit there. */
  function applySelection(moved, what) {
    const reason = problemOf(moved, state.selection);
    if (reason) {
      say(t(`editor.cannot_${what}_them`, { reason }), 'error');
      return false;
    }
    model.batch(() => {
      for (const p of moved) model.update(p.id, { position: p.position, rotation: p.rotation });
    }, t(what === 'move' ? 'editor.batch_moving' : what === 'turn' ? 'editor.batch_turning' : 'editor.batch_mirroring', { parts: many(moved.length) }));
    return true;
  }

  /** Points the ray from the camera through a point of the view (client px). */
  function aim(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
  }

  /** A loaded part's meshes with their place inside it (as the instances draw them), worked out once. */
  function meshesOf(shape) {
    if (!shapeMeshes.has(shape)) {
      shape.updateMatrixWorld(true);
      const root = shape.matrixWorld.clone().invert();
      const list = [];
      shape.traverse((o) => { if (o.isMesh) list.push({ geometry: o.geometry, local: root.clone().multiply(o.matrixWorld) }); });
      shapeMeshes.set(shape, list);
    }
    return shapeMeshes.get(shape);
  }

  /** How far along the ray it meets a placed part's box (its proxy), or null when it misses it. */
  function boxDistance(proxy) {
    const { geometry } = proxy.children[0];
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    localRay.copy(raycaster.ray).applyMatrix4(inverse.copy(proxy.matrixWorld).invert());
    if (!localRay.intersectBox(geometry.boundingBox, boxPoint)) return null;
    return boxPoint.applyMatrix4(proxy.matrixWorld).distanceTo(raycaster.ray.origin);
  }

  /** The nearest place where the ray meets part `id`'s triangles: { id, distance, point, normal } (three.js), or null. */
  function shapeHit(id) {
    const proxy = objects.get(id);
    let best = null;
    for (const { geometry, local } of meshesOf(shapes.get(id))) {
      probe.geometry = geometry;
      probe.matrixWorld.multiplyMatrices(proxy.matrixWorld, local);
      const hits = [];
      probe.raycast(raycaster, hits);
      for (const h of hits) {
        if (best && h.distance >= best.distance) continue;
        best = { id, distance: h.distance, point: h.point, normal: h.face ? h.face.normal.clone().transformDirection(probe.matrixWorld) : null };
      }
    }
    return best;
  }

  /**
   * The parts the ray meets (#174), nearest first: [{ id, distance, point, normal }]. Fast with
   * thousands of parts: only the parts the spatial hash finds along the ray are looked at, only those
   * whose box the ray meets are tried against their triangles, nearest box first, and it stops once
   * no box left is nearer than the nearest hit. With `all` it tries every one and adds the parts
   * whose box only is hit at the end (the frame around a door): the parts under the finger.
   */
  function partsAlong(ignore = null, all = false) {
    const skip = ignore instanceof Set ? ignore : new Set(ignore === null ? [] : [ignore]); // a moved group skips all of its parts (#210)
    const ray = { origin: threeToLdraw(raycaster.ray.origin), dir: threeToLdraw(raycaster.ray.direction) };
    const boxes = [];
    for (const id of hash.alongRay(ray.origin, ray.dir)) {
      const proxy = objects.get(id);
      if (!proxy?.visible || skip.has(id) || !shapes.has(id)) continue;
      const distance = boxDistance(proxy);
      if (distance !== null) boxes.push({ id, distance });
    }
    boxes.sort((a, b) => a.distance - b.distance);
    const hits = [];
    const missed = [];
    for (const box of boxes) {
      if (!all && hits.length && box.distance > hits[0].distance) break;
      const hit = shapeHit(box.id);
      if (hit) {
        hits.push(hit);
        hits.sort((a, b) => a.distance - b.distance);
      } else missed.push(box);
    }
    return all ? [...hits, ...missed] : hits;
  }

  /** True when a placed part's box (its proxy, a little bigger) holds a point (three.js). */
  function boxHolds(proxy, point) {
    const { geometry } = proxy.children[0];
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    boxPoint.copy(point).applyMatrix4(inverse.copy(proxy.matrixWorld).invert());
    return holder.copy(geometry.boundingBox).expandByScalar(0.5).containsPoint(boxPoint);
  }

  /**
   * The ids of the parts at a finger's spot (#174): the part whose surface is nearest, then the parts
   * along the ray whose box holds that point (the frame around a door, the tyre around a rim), not
   * the parts merely behind it (a second tap on a brick of a wall keeps that brick).
   */
  function underFinger(clientX, clientY) {
    aim(clientX, clientY);
    const [first, ...rest] = partsAlong(null, true);
    if (!first?.point) return [];
    return [first.id, ...rest.filter((h) => boxHolds(objects.get(h.id), first.point)).map((h) => h.id)];
  }

  /**
   * The surface the ray (already aimed) meets first, not counting `ignore`: { x, z, surface, id, ray, studs }
   * in LDraw units, or null. With `sides` (a finger placing, #136) a hit on the side face of a part gives
   * the place right next to that face (`side`).
   */
  function surfaceAt(ignore, sides) {
    const plate = raycaster.intersectObject(view.scene.getObjectByName('baseplate'), true).find((h) => h.object.isMesh);
    let hit = partsAlong(ignore)[0] ?? null;
    if (plate && (!hit || plate.distance < hit.distance)) hit = { id: null, point: plate.point, normal: null };
    if (!hit) return null;
    const id = hit.id;
    // a part's top is its position.y, the baseplate's 0; the point under the pointer on that top
    // face, so a stud in the way does not shift it
    const surface = id === null ? 0 : model.get(id).position.y;
    const ray = { origin: threeToLdraw(raycaster.ray.origin), dir: threeToLdraw(raycaster.ray.direction) };
    if (sides && id !== null && hit.normal) {
      const at = threeToLdraw(hit.point);
      const normal = threeToLdraw(hit.normal);
      const tapped = model.get(id);
      const side = at.y > surface + 1 && sideTarget({ point: at, normal, bottom: surface + sizeOf(tapped.part).h }, footprint(sizeAs(state.spec.part, state.tilt), state.rotation));
      if (side) return { ...side, id, ray, side: { point: at, normal } };
    }
    const onTop = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), surface), new THREE.Vector3());
    const point = threeToLdraw(onTop ?? hit.point);
    // on a part whose studs are known (#161) the part goes on its studs, and not on a tile
    if (id !== null) return { x: point.x, z: point.z, surface, id, ray, studs: placedStuds(sizeOf(model.get(id).part), model.get(id)) };
    // the ground reaches far beyond the plate (#151): there the part shows at the plate's edge, red
    const on = ontoPlate(point.x, point.z);
    return { x: on.x, z: on.z, surface, id, ray, ...(on.off ? { off: true } : {}) };
  }

  /**
   * The part and point under a pointer: { x, z, surface, id } in LDraw units, or null. With `sides`
   * (a finger placing, #136) a hit on the side face of a part gives the place right next to that face.
   * #236: when that place would float or not fit (the finger on the front of a wall, over the stud
   * inside it), the part goes where the finger points behind that part, when that is right behind it
   * (`behind`), else on its top; only when neither fits the floating place stays, red (`floats`).
   */
  function pick(clientX, clientY, ignore = null, { sides = false } = {}) {
    aim(clientX, clientY);
    const first = surfaceAt(ignore, sides);
    if (!sides || !first || first.off || fitsAt(first)) return first;
    const wall = first.id == null ? null : boxOf(model.get(first.id));
    if (wall) {
      // the gap inside a wall right behind the part comes first (#236)
      const skip = new Set(ignore instanceof Set ? ignore : ignore === null ? [] : [ignore]);
      let next = first;
      for (let i = 0; i < BEHIND_DEPTH && next?.id != null; i += 1) {
        skip.add(next.id);
        aim(clientX, clientY);
        next = surfaceAt(skip, true);
        if (next && !next.off && fitsAt(next, wall)) return { ...next, behind: true };
      }
    }
    const up = onTheWay(first); // #239: over the gap between two holders, on their common top
    if (up) return up;
    if (!first.side) return first;
    // on the top of the part, over its middle as far as the finger allows
    const below = model.get(first.id);
    const { normal, point } = first.side;
    const foot = footprint(sizeAs(state.spec.part, state.tilt), state.rotation);
    const over = sideTarget({ point, normal: { x: -normal.x, y: 0, z: -normal.z }, bottom: below.position.y }, foot);
    // kept over the part's top where it is wide enough (no overhang the finger did not ask for)
    const keep = (v, lo, hi) => (hi >= lo ? Math.min(hi, Math.max(lo, v)) : (lo + hi) / 2);
    const x = keep(over.x, wall.min.x + (foot.w * STUD) / 2, wall.max.x - (foot.w * STUD) / 2);
    const z = keep(over.z, wall.min.z + (foot.d * STUD) / 2, wall.max.z - (foot.d * STUD) / 2);
    const top = { x, z, surface: below.position.y, id: first.id, ray: first.ray, studs: placedStuds(sizeOf(below.part), below) };
    if (fitsAt(top)) return top;
    return standsOn(placementOf(first).box, othersNear(first)) ? first : { ...first, floats: true };
  }

  /**
   * Where the finger points on the top of the parts in the way (#239): a place that overlaps parts (the
   * plate pressed over the gap between two wheel holders, where the ray meets the plate below) goes up onto
   * the highest of them, at the point where the finger's ray meets that top, on their studs. Null when that
   * does not fit there either or does not stand on them.
   */
  function onTheWay(target) {
    const size = sizeAs(state.spec.part, state.tilt);
    const others = othersNear(target);
    const { box } = placement({ ...target, studs: undefined }, size, state.rotation, others);
    const way = others.filter((o) => overlaps(box, o));
    const { origin, dir } = target.ray;
    if (!way.length || !dir.y) return null;
    const surface = Math.min(...way.map((o) => o.min.y)); // -Y is up: the top of the highest one
    const k = (surface - origin.y) / dir.y;
    const at = { x: origin.x + dir.x * k, z: origin.z + dir.z * k };
    const tops = hash.near(around(at.x, at.z, size), new Set()).map((id) => model.get(id)).filter((q) => q && Math.abs(q.position.y - surface) < 0.5);
    const studs = tops.map((q) => placedStuds(sizeOf(q.part), q));
    const next = { ...at, surface, id: tops[0]?.id ?? null, ray: target.ray, ...(studs.length && studs.every(Array.isArray) ? { studs: studs.flat() } : {}) };
    return fitsAt(next) ? next : null;
  }

  /** The boxes of the parts that could touch the part being placed at `target`. */
  const othersNear = (target) => othersThan(null, around(target.x, target.z, sizeAs(state.spec.part, state.tilt)));

  /** Where the part being placed goes for `target` as a grown-up's aim shows it (no kids' nearest place). */
  const placementOf = (target) => resultFor(target, false);

  /**
   * True when the part being placed fits at `target` as it is (#236): the place is free, and it connects
   * or stands on the ground or on parts. With `wall` (the box of the part the finger is on) only a place
   * right behind it that something closes off behind (the gap inside a wall, not the ground behind a tower).
   */
  function fitsAt(target, wall = null) {
    const result = placementOf(target);
    if (!result.valid) return false;
    const others = othersNear(target);
    if (wall && !(nextTo(result.box, wall) && backed(result.box, target.ray.dir, others))) return false;
    return !!result.connected || standsOn(result.box, others);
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
    for (const mate of state.mates) view.model.remove(mate.object);
    state.mates = [];
    state.ghost = object;
    if (!object) return;
    asGhost(object);
    view.model.add(object);
  }

  function asGhost(object) {
    object.traverse((o) => {
      if (o.isMesh) o.material = ghostMaterial;
      if (o.isLineSegments) o.visible = false;
    });
    object.visible = false;
  }

  /** The ghosts of the other parts of a moved group (#210): [{ id, object }], shown with the dragged one's. */
  function setMates(list) {
    state.mates = list;
    for (const mate of list) {
      asGhost(mate.object);
      view.model.add(mate.object);
    }
  }

  /** Shows or hides every selected part (they are ghosts while they are dragged). */
  function showMoving(on) {
    for (const id of state.selection) show(id, on);
  }

  /**
   * Where a dragged group goes (#210): sideways as the dragged part's place under the pointer says (on
   * its grid), then down onto the highest surface under any of its parts, keeping its shape.
   */
  function groupResult(target) {
    const p = model.get(state.selected);
    const size = sizeAs(p.part, p.tilt);
    const at = placement(target, size, p.rotation, []).position;
    const [dx, dz] = [at.x - p.position.x, at.z - p.position.z];
    const landed = landGroup(selectedParts().map((q) => ({ ...q, position: { ...q.position, x: q.position.x + dx, z: q.position.z + dz } })), true);
    const own = landed.parts.find((q) => q.id === p.id);
    return { position: own.position, rotation: p.rotation, swing: p.swing ?? 0, tilt: p.tilt ?? 0, bend: p.bend ?? 0, bendAxis: p.bendAxis ?? 'x', valid: landed.valid, reason: landed.reason, group: landed.parts };
  }

  /**
   * Where the part being placed or dragged goes for `target`, and whether it may: connections first, a
   * group as one (#210), else on the studs; with `snapping` (kids mode, #37) the nearest place that fits.
   */
  function resultFor(target, snapping) {
    const { spec } = state;
    const area = around(target.x, target.z, sizeAs(spec.part, state.tilt));
    if (snapping) for (const a of ['x', 'z']) { area.min[a] -= SNAP_RADIUS * STUD; area.max[a] += SNAP_RADIUS * STUD; }
    const others = othersThan(state.mode === 'dragging' ? state.selection : null, area);
    const skip = state.mode === 'dragging' ? state.selection : new Set();
    const group = state.mode === 'dragging' && skip.size > 1;
    // a tilted part (#164) goes by its box; connections are made upright; a group lands as one (#210)
    let result = group ? groupResult(target) : ((state.mode === 'placing' || skip.size === 1) && !state.tilt ? connectionResult(target, spec.part, skip) ?? sideStudResult(target, spec.part, skip) : null)
      ?? (snapping ? nearestPlacement : placement)(target, sizeAs(spec.part, state.tilt), state.rotation, others);
    // a door, pane or glass hangs in a frame: without one it would float or tilt, so it may not go (#153)
    if (!group && !result.connected && needsFrame(connectors.get(spec.part) ?? [])) result = { ...result, valid: false, reason: t('snap.needs_frame') };
    if (target.off) result = { ...result, valid: false, reason: t('snap.outside_baseplate') }; // beyond the plate (#151)
    if (target.floats && !result.connected) result = { ...result, valid: false, reason: t('snap.floats') }; // nothing holds it there (#236)
    return result;
  }

  function showGhost(target) {
    state.target = target;
    const { ghost } = state;
    if (!ghost || !target) return;
    const group = state.mode === 'dragging' && state.selection.size > 1;
    const result = resultFor(target, !!ui.autoSnap?.()); // kids mode: the nearest place that fits (#37)
    state.result = result;
    place(ghost, { position: result.position, rotation: result.rotation ?? state.rotation, swing: result.swing ?? 0, tilt: result.tilt ?? state.tilt, bend: result.bend ?? 0, bendAxis: result.bendAxis ?? 'x' });
    ghost.visible = true;
    for (const mate of state.mates) {
      const q = result.group?.find((r) => r.id === mate.id);
      if (q) place(mate.object, q);
      mate.object.visible = !!q;
    }
    ghostMaterial.color.setHex(result.valid ? GHOST_OK : GHOST_BAD);
    if (state.lifted) liftGhost(result.valid);
    else landing.visible = false;
    const behind = showTargets(target, result, group);
    const fits = t(result.connected ? 'editor.connects_here' : behind ? 'editor.fits_behind' : 'editor.fits_here');
    ui.ghost.textContent = result.valid ? fits : t('editor.cannot_go_here', { reason: result.reason });
    ui.ghost.dataset.state = result.valid ? 'ok' : 'error';
    view.render();
    signGhost();
    if (state.mode === 'placing') syncTurn();
  }

  /**
   * The feedback for a landing (#214): the studs it covers glow, a ring marks the point it connects at,
   * parts between the camera and a hidden landing turn see-through, and a finger feels a tick for a new
   * place, a double tick when it connects and a buzz when it turns red. True when the landing is behind
   * other parts (then it does not say "fits here" alone).
   */
  function showTargets(target, result, group) {
    const size = sizeAs(state.spec.part, state.tilt);
    let covered = [];
    if (result.valid && !group && !result.connected && !state.tilt && size && result.box) {
      const surface = result.position.y + size.h;
      const below = Math.abs(surface) < 0.5 ? { ground: true } : { studs: hash.near(result.box, state.mode === 'dragging' ? state.selection : new Set()).map((id) => model.get(id))
        .filter((q) => q && Math.abs(q.position.y - surface) < 0.5).flatMap((q) => placedStuds(sizeOf(q.part), q) ?? []) };
      covered = coveredStuds(result.position, size, result.rotation ?? state.rotation, below).slice(0, GLOWS);
    }
    covered.forEach((c, i) => glows.setMatrixAt(i, glowMatrix.makeTranslation(c.x, result.position.y + size.h - 4.5, c.z)));
    glows.count = covered.length;
    glows.instanceMatrix.needsUpdate = true;
    glows.visible = covered.length > 0;
    ring.visible = !!(result.valid && result.at);
    if (ring.visible) {
      ring.position.set(result.at.x, result.at.y, result.at.z);
      ring.updateMatrixWorld(true);
      ring.lookAt(camera.position);
    }
    if (state.feel) {
      const pattern = feel(state.felt, result);
      if (pattern) ui.haptic?.(pattern);
      state.felt = result;
    }
    const hidden = result.valid ? occluders(result) : [];
    seeThrough(new Set([...hidden, ...(state.press?.xray ?? [])]));
    return hidden.length > 0;
  }

  /** The parts between the camera and the middle of a landing's top (#214), not the moving ones. */
  function occluders(result) {
    const to = ldrawToThree(result.position);
    const point = new THREE.Vector3(to.x, to.y, to.z);
    const distance = point.distanceTo(camera.position);
    raycaster.ray.origin.copy(camera.position);
    raycaster.ray.direction.copy(point).sub(camera.position).normalize();
    const skip = new Set([...(state.mode === 'dragging' ? state.selection : []), ...(result.connected ? [result.connected] : [])]);
    return partsAlong(skip, true).filter((h) => h.point && h.distance < distance - 2).map((h) => h.id);
  }

  /** Draws exactly the parts `ids` see-through (#214): each by a pale copy, the part itself is still picked. */
  function seeThrough(ids) {
    for (const id of [...state.seeThrough]) {
      if (ids.has(id)) continue;
      state.seeThrough.delete(id);
      const copy = seen.get(id);
      seen.delete(id);
      if (copy?.isObject3D) view.model.remove(copy);
      const proxy = objects.get(id);
      if (proxy) {
        proxy.userData.seeThrough = false;
        instancer.update(id);
      }
    }
    for (const id of ids) {
      if (state.seeThrough.has(id) || !objects.has(id)) continue;
      const p = model.get(id);
      state.seeThrough.add(id);
      objects.get(id).userData.seeThrough = true;
      instancer.update(id);
      const loading = template(p.part, p.colour).then((shape) => {
        if (seen.get(id) !== loading) return; // no longer see-through
        const copy = shape.clone();
        copy.traverse((o) => {
          if (o.isMesh) o.material = seeThroughMaterial;
          if (o.isLineSegments) o.visible = false;
        });
        copy.name = 'see-through';
        place(copy, model.get(id) ?? p);
        seen.set(id, copy);
        view.model.add(copy);
        view.render();
      }, () => {});
      seen.set(id, loading);
    }
  }

  /** Takes every sign of a landing away (#214): glowing studs, the ring, the see-through parts. */
  function hideTargets() {
    glows.visible = false;
    ring.visible = false;
    seeThrough(new Set());
  }

  /**
   * A dragged part floats above where it lands (#213): the ghost (and a moved group's other ghosts) go
   * LIFT_LDU up, a shadow covers the footprint they land on and a stem joins it to them, so neither the
   * finger nor the part hides the landing spot. Green or red as the ghost.
   */
  function liftGhost(valid) {
    const shown = [state.ghost, ...state.mates.filter((m) => m.object.visible).map((m) => m.object)];
    const box = new THREE.Box3();
    for (const o of shown) box.expandByObject(o);
    for (const o of shown) {
      o.position.y -= LIFT_LDU; // the model's group is in LDraw axes: -y is up
      o.updateMatrixWorld(true);
    }
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    shadow.scale.set(Math.max(1, box.max.x - box.min.x), 1, Math.max(1, box.max.z - box.min.z));
    shadow.position.set(cx, box.min.y + 0.3, cz);
    stem.position.set(cx, box.min.y, cz);
    stem.scale.set(1, LIFT_LDU, 1);
    for (const m of [shadowMaterial, stemMaterial]) m.color.setHex(valid ? GHOST_OK : GHOST_BAD);
    landing.visible = true;
  }

  /**
   * Tells the view's sign where the ghost is (#151): a `ghostmove` event on the view with the top
   * middle of the ghost on the screen, in the view's coordinates, and whether it fits; null without one.
   */
  function signGhost() {
    const r = ghostRect();
    const area = canvas.parentElement.getBoundingClientRect();
    const detail = r && { x: (r.left + r.right) / 2 - area.left, y: r.top - area.top, ok: !!state.result?.valid };
    canvas.parentElement.dispatchEvent(new CustomEvent('ghostmove', { detail }));
  }

  function endGhost() {
    state.lifted = false;
    state.feel = false;
    landing.visible = false;
    hideTargets();
    setGhost(null);
    state.mode = 'idle';
    state.result = null;
    state.target = null;
    ui.ghost.textContent = '';
    controls.enabled = true;
    canvas.classList.remove('placing');
    syncMode();
    view.render();
    signGhost();
  }

  /**
   * Hides the ghost of the part being placed until a finger aims again (#211): after a part went down
   * by touch (so no ghost sits inside the new part), when the finger slides off the view or a second
   * finger comes. Placing goes on; the next press shows it at the finger.
   */
  function hideGhost() {
    landing.visible = false;
    hideTargets();
    if (!state.ghost?.visible) return;
    state.ghost.visible = false;
    ui.ghost.textContent = '';
    view.render();
    signGhost();
  }

  // ---- selection ----
  function showSelection() {
    const shown = [...state.selection].map((id) => objects.get(id)).filter((o) => o?.visible);
    selectionBox.visible = shown.length > 0;
    selectionBox.box.makeEmpty();
    for (const object of shown) selectionBox.box.expandByObject(object);
    updateBar();
  }

  function syncButtons() {
    const none = state.selection.size === 0;
    const placing = state.mode === 'placing';
    for (const name of ['copy', 'mirror', 'group', 'paint', 'paintMenu']) if (ui[name]) ui[name].disabled = none;
    // while placing (#151) Turn turns the ghost and Delete takes back the part placed last
    if (ui.rotate) ui.rotate.disabled = none && !placing;
    if (ui.tip) ui.tip.disabled = (none || state.selection.size > 1) && !placing;
    if (ui.remove) ui.remove.disabled = placing ? !model.get(state.last) : none;
    if (ui.ungroup) ui.ungroup.disabled = !selectedParts().some((p) => p.group);
    if (ui.paste) ui.paste.disabled = state.clipboard.length === 0;
    syncTurn();
  }

  function describeSelection() {
    const parts = selectedParts();
    if (!parts.length) return;
    const groups = [...new Set(parts.map((p) => p.group).filter(Boolean))];
    const what = parts.length === 1 ? label(parts[0]) : many(parts.length);
    say(groups.length ? t('editor.selected_group', { what, groups: groups.join(', ') }) : t('editor.selected', { what }));
  }

  /** The ids a click on a part selects: the part, or its whole group. */
  function withGroup(id) {
    const group = model.get(id)?.group;
    return group ? model.groupIds(group) : [id];
  }

  /** Selects exactly `ids` (the part clicked last first); [] or null selects nothing. */
  function selectIds(ids, primary = ids?.[0] ?? null) {
    state.selection = new Set(ids ?? []);
    state.selected = state.selection.size ? primary : null;
    syncButtons();
    showSelection();
    describeSelection();
    view.render();
  }

  function select(id) {
    selectIds(id === null ? [] : withGroup(id), id);
  }

  /** Shift+click: adds the part (and its group) to the selection, or takes it away. */
  function toggle(id) {
    const ids = withGroup(id);
    const next = new Set(state.selection);
    const remove = ids.every((i) => next.has(i));
    for (const i of ids) if (remove) next.delete(i); else next.add(i);
    selectIds([...next], remove ? [...next][0] : id);
    if (!next.size) say('');
  }

  function selectAll() {
    selectIds(model.parts.map((p) => p.id));
  }

  // ---- actions (buttons, keys and pointer use the same) ----
  let starting = Promise.resolve();
  /** Starts placing the palette's part; `placingReady()` waits until its ghost is there (a drag from a tile, #211). */
  function startPlacing() {
    starting = beginPlacing();
    return starting;
  }

  async function beginPlacing() {
    const spec = { part: ui.part.value, colour: Number(ui.colour.value) };
    try {
      const object = await track(load(spec.part, spec.colour)); // drawn() waits for it (#140)
      if (state.mode !== 'placing') state.last = null; // another part or colour while placing keeps it
      select(null);
      state.spec = spec;
      state.rotation = 0;
      state.swing = 0;
      state.tilt = 0;
      state.angle = 0;
      state.mode = 'placing';
      state.undoAt = null;
      canvas.classList.add('placing');
      syncMode();
      setGhost(object);
      say(t(matchMedia('(pointer: coarse)').matches ? 'editor.placing_touch' : 'editor.placing', { what: label(spec) })); // touch words on touch (#215)
      showGhost(state.target ?? { x: 0, z: 0, surface: 0 });
    } catch (err) {
      say(err.message, 'error');
    }
  }

  function commitPlacing(via = 'pointer') {
    const why = ui.allow?.(state.spec); // "only what we have" (#39)
    if (why) {
      say(why, 'error');
      return;
    }
    if (!state.result?.valid) {
      say(t('editor.this_cannot_go_here', { part: partName(state.spec.part), reason: state.result.reason }), 'error');
      return;
    }
    const r = state.result;
    const [before, earlier] = state.trail.map((id) => model.get(id)).map((q) => (q && sizeOf(q.part) ? boxAt(q) : null));
    const added = model.add({ ...state.spec, position: r.position, rotation: r.rotation ?? state.rotation, swing: r.swing ?? 0, tilt: r.tilt ?? state.tilt, bend: r.bend ?? 0, bendAxis: r.bendAxis ?? 'x' });
    state.last = added.id;
    // the view follows the build (#219), with room for the next part above and ahead (#241)
    if (sizeOf(added.part)) followTo(roomAhead(r.box ?? boxAt(added), before, earlier));
    state.trail = [added.id, state.trail[0]]; // the parts placed last, newest first (#241)
    state.lastVia = via;
    syncButtons();
    say(t('editor.placed', { what: label(added) }));
    showGhost(state.target); // the next one would overlap: shows red until moved
  }

  /** A selected part on a hinge or turntable turns or bends one step about it (#165). */
  function stepJoint(p) {
    const own = connectors.get(p.part) ?? [];
    if (!own.some(isJoint)) return false;
    const targets = hash.near(around(p.position.x, p.position.z, { w: 4, d: 4 }), new Set([p.id])).map((id) => model.get(id)).filter(Boolean)
      .map((q) => ({ id: q.id, connectors: placedConnectors(connectors.get(q.part) ?? [], q) }));
    const next = nextJointStep({ own, p, targets });
    if (!next) return false;
    const box = partBox(orientedSize(sizeOf(p.part), p.tilt ?? 0, next.bend, next.bendAxis), next.position, next.rotation, next.swing);
    if (othersThan(new Set([p.id, next.target]), box).some((other) => overlaps(box, other))) say(t('editor.cannot_turn_it', { reason: t('snap.overlaps') }), 'error');
    else {
      model.update(p.id, { position: next.position, rotation: next.rotation, swing: next.swing, bend: next.bend, bendAxis: next.bendAxis });
      say(t('editor.turned', { what: label(p) }));
      showAngle(next.angle);
    }
    return true;
  }

  /** A selected door in its frame swings one step: closed, 45, 90 degrees open, closed (#153). */
  function swingDoor(p) {
    const own = connectors.get(p.part) ?? [];
    if (!own.some((c) => c.swings)) return false;
    const targets = hash.near(around(p.position.x, p.position.z, { w: 4, d: 4 }), new Set([p.id])).map((id) => model.get(id)).filter(Boolean)
      .map((q) => ({ id: q.id, connectors: placedConnectors(connectors.get(q.part) ?? [], q) }));
    const next = nextSwing({ own, p, targets });
    if (!next) return false;
    const box = partBox(sizeOf(p.part), next.position, next.rotation, next.swing);
    if (othersThan(new Set([p.id, next.target]), box).some((other) => overlaps(box, other))) say(t('editor.cannot_turn_it', { reason: t('snap.overlaps') }), 'error');
    else {
      model.update(p.id, { position: next.position, rotation: next.rotation, swing: next.swing });
      say(t('editor.turned', { what: label(p) }));
      showAngle(next.step * 45);
    }
    return true;
  }

  function rotate() {
    if (state.mode === 'placing') {
      if (state.result?.swings) state.swing = (state.swing + 1) % 3; // the door swings open in its frame (#153)
      else if (state.result?.joint) state.angle = nextAngle(state.result.joint.kind, state.angle, state.result.joint.step); // a hinge or turntable (#165)
      else state.rotation = (state.rotation + 1) % 4;
      showGhost(state.target);
      // a door or a joint shows the angle it is at now (#214)
      if (state.result?.swings) showAngle(state.swing * 45);
      else if (state.result?.joint) showAngle(state.angle);
      return;
    }
    if (state.selection.size > 1) {
      // around the selection's centre, on a whole stud so every part stays on the grid
      const parts = selectedParts();
      if (parts.some((q) => !sizeOf(q.part))) return; // still loading
      const c = centreOf(parts, STUD);
      const turned = parts.map((q) => ({ ...q, rotation: q.rotation + 1, position: { x: c.x + (q.position.z - c.z), y: q.position.y, z: c.z - (q.position.x - c.x) } }));
      if (moveGroup(turned, 'turn')) say(t('editor.turned', { what: many(parts.length) }));
      return;
    }
    const p = model.get(state.selected);
    if (!p || !sizeOf(p.part)) return; // still loading
    if (swingDoor(p)) return;
    if (stepJoint(p)) return;
    const size = sizeAs(p.part, p.tilt);
    const turned = placement({ x: p.position.x, z: p.position.z, surface: p.position.y + size.h }, size, p.rotation + 1, othersThan(p.id, around(p.position.x, p.position.z, size)));
    if (!turned.valid) {
      say(t('editor.cannot_turn_it', { reason: turned.reason }), 'error');
      return;
    }
    model.update(p.id, { position: turned.position, rotation: p.rotation + 1 });
    say(t('editor.turned', { what: label(p) }));
  }

  /** The middle of the parts' positions, rounded to `step` LDU. */
  function centreOf(parts, step) {
    const xs = parts.map((p) => p.position.x);
    const zs = parts.map((p) => p.position.z);
    const mid = (v) => Math.round((Math.min(...v) + Math.max(...v)) / 2 / step) * step + 0;
    return { x: mid(xs), z: mid(zs) };
  }

  function remove() {
    if (state.mode === 'placing') {
      takeBack();
      return;
    }
    const parts = selectedParts();
    if (!parts.length) return;
    ui.onDelete?.(parts); // no question: Undo brings them back (#109)
    model.batch(() => { for (const p of parts) model.remove(p.id); }, t('editor.batch_deleting', { what: parts.length === 1 ? label(parts[0]) : many(parts.length) }));
    say(t('editor.removed', { what: parts.length === 1 ? label(parts[0]) : many(parts.length) }));
  }

  /** While placing (#151): Delete takes back the part placed last, as Undo would. */
  function takeBack() {
    const p = model.get(state.last);
    if (!p) return;
    ui.onDelete?.([p]);
    model.batch(() => model.remove(p.id), t('editor.batch_deleting', { what: label(p) }));
    state.last = null;
    syncButtons();
    say(t('editor.removed', { what: label(p) }));
    showGhost(state.target);
  }

  /**
   * Tips a part over (#164): a quarter turn about the model's X axis, its top to the front; four make
   * it upright again. While placing it tips the part being placed; a selected part keeps its bottom
   * where it was. Kids mode keeps the one Turn.
   */
  function tip() {
    if (state.mode === 'placing') {
      const next = tipped({ rotation: state.rotation, tilt: state.tilt });
      state.rotation = next.rotation;
      state.tilt = next.tilt;
      showGhost(state.target);
      say(t('editor.tipped', { what: label(state.spec) }));
      return;
    }
    const p = state.selection.size === 1 ? model.get(state.selected) : null;
    if (!p || !sizeOf(p.part)) return;
    const next = tipped(p);
    if (!next) {
      say(t('editor.cannot_tip'), 'error');
      return;
    }
    const size = sizeAs(p.part, next.tilt);
    const bottom = p.position.y + sizeAs(p.part, p.tilt).h;
    const tippedOver = placement({ x: p.position.x, z: p.position.z, surface: bottom }, size, next.rotation, othersThan(p.id, around(p.position.x, p.position.z, size)));
    if (!tippedOver.valid) {
      say(t('editor.cannot_turn_it', { reason: tippedOver.reason }), 'error');
      return;
    }
    model.update(p.id, { position: tippedOver.position, rotation: next.rotation, swing: next.swing, tilt: next.tilt });
    say(t('editor.tipped', { what: label(p) }));
  }

  /** Mirrors the selection left to right (along X) around its middle; left and right versions of a part are not swapped. */
  function mirror() {
    const parts = selectedParts();
    if (!parts.length) return;
    const c = centreOf(parts, STUD / 2);
    const mirrored = parts.map((q) => ({ ...q, ...mirroredTurn(q), position: { ...q.position, x: 2 * c.x - q.position.x } }));
    if (applySelection(mirrored, 'mirror')) say(t('editor.mirrored', { what: parts.length === 1 ? label(parts[0]) : many(parts.length) }));
  }

  function copySelection() {
    const parts = selectedParts();
    if (!parts.length) return;
    state.clipboard = parts;
    syncButtons();
    say(t('editor.copied', { parts: many(parts.length) }));
  }

  /** Pastes the copied parts at the nearest free place (whole studs to the side, same height) and selects them. */
  function paste() {
    const parts = state.clipboard.filter((p) => sizes.has(p.part));
    if (!parts.length) return;
    const offsets = [];
    for (let dx = -31; dx <= 31; dx += 1) for (let dz = -31; dz <= 31; dz += 1) if (dx || dz) offsets.push([dx, dz]);
    offsets.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]) || b[0] - a[0] || b[1] - a[1]);
    const none = new Set();
    for (const [dx, dz] of offsets) {
      const moved = parts.map((p) => ({ ...p, position: { ...p.position, x: p.position.x + dx * STUD, z: p.position.z + dz * STUD } }));
      if (problemOf(moved, none)) continue;
      const names = new Map();
      const added = model.batch(() => moved.map((p) => {
        if (p.group && !names.has(p.group)) names.set(p.group, model.freeGroupName(p.group));
        return model.add({ part: p.part, colour: p.colour, position: p.position, rotation: p.rotation, group: p.group ? names.get(p.group) : null });
      }), t('editor.batch_pasting', { parts: many(moved.length) }));
      selectIds(added.map((p) => p.id));
      say(t('editor.pasted', { parts: many(added.length) }));
      return;
    }
    say(t('editor.no_free_place', { parts: many(parts.length) }), 'error');
  }

  /** Makes the selection one group (an LDraw submodel in .mpd files). */
  function group() {
    const parts = selectedParts();
    if (!parts.length) return;
    const name = model.freeGroupName();
    model.batch(() => { for (const p of parts) model.update(p.id, { group: name }); }, t('editor.batch_grouping', { parts: many(parts.length) }));
    syncButtons();
    say(t('editor.grouped', { parts: many(parts.length), name }));
  }

  function ungroup() {
    const parts = selectedParts().filter((p) => p.group);
    if (!parts.length) return;
    model.batch(() => { for (const p of parts) model.update(p.id, { group: null }); }, t('editor.batch_ungrouping', { parts: many(parts.length) }));
    syncButtons();
    say(t('editor.ungrouped', { parts: many(parts.length) }));
  }

  function nudge(dx, dz) {
    if (state.mode === 'placing') {
      const t = state.target;
      showGhost({ ...t, x: t.x + dx * 20, z: t.z + dz * 20 });
      return;
    }
    if (state.selection.size > 1) {
      const parts = selectedParts();
      if (parts.some((q) => !sizeOf(q.part))) return; // still loading
      return moveGroup(parts.map((q) => ({ ...q, position: { ...q.position, x: q.position.x + dx * STUD, z: q.position.z + dz * STUD } })), 'move');
    }
    const p = model.get(state.selected);
    if (!p || !sizeOf(p.part)) return false; // still loading
    const size = sizeAs(p.part, p.tilt);
    const moved = moveBy(p.position, dx, dz, size, p.rotation, othersThan(p.id, around(p.position.x + dx * STUD, p.position.z + dz * STUD, size)));
    if (!moved.valid) {
      say(t('editor.cannot_move_it', { reason: moved.reason }), 'error');
      return false;
    }
    model.update(p.id, { position: moved.position });
    return true;
  }

  // ---- the handles on the selection (#212) ----
  /**
   * Which way the ground arrows move as the view looks now (handles.js groundSteps): from the screen
   * directions of one stud along X and Z at the selection's foot.
   */
  function axisSteps() {
    const parts = selectedParts();
    const c = centreOf(parts, 1);
    const y = Math.max(...parts.map((q) => q.position.y + (sizeAs(q.part, q.tilt)?.h ?? 0)));
    const o = screenPoint({ x: c.x, y, z: c.z });
    const x = screenPoint({ x: c.x + STUD, y, z: c.z });
    const z = screenPoint({ x: c.x, y, z: c.z + STUD });
    return groundSteps({ x: x.x - o.x, y: x.y - o.y }, { x: z.x - o.x, y: z.y - o.y });
  }

  /** One stud along the plate in a screen direction ('left', 'right', 'away', 'toward'), as the arrow keys do. */
  function stepGround(dir) {
    const [dx, dz] = axisSteps()[dir].step;
    return nudge(dx, dz);
  }

  /** One level is the part's own height (a plate 8 LDU, a brick 24), in whole plates. */
  const levelOf = (p) => Math.max(8, Math.round((sizeAs(p.part, p.tilt)?.h ?? 24) / 8) * 8);

  /**
   * The selection one level up (`dir` -1) or down (+1), as one step. Down lands on what is below it
   * (#210's landing, the selection is no ground for itself) and is refused when it stands on something;
   * up is refused when it would go into another part. True when it moved.
   */
  function lift(dir) {
    const parts = selectedParts();
    if (!parts.length || parts.some((q) => !sizeOf(q.part))) return false; // still loading
    const level = levelOf(model.get(state.selected) ?? parts[0]);
    const many1 = parts.length === 1;
    const refuse = (reason) => {
      say(t(many1 ? 'editor.cannot_move_it' : 'editor.cannot_move_them', { reason }), 'error');
      return false;
    };
    let dy = dir * level;
    if (dir > 0) {
      const landing = landGroup(parts, false);
      const room = landing.parts[0].position.y - parts[0].position.y;
      if (room < 0.5) return refuse(t('handles.stands_on_something'));
      if (room <= level) {
        if (!landing.valid) return refuse(landing.reason);
        dy = room;
      }
    }
    const moved = parts.map((q) => ({ ...q, position: { ...q.position, y: q.position.y + dy } }));
    const reason = problemOf(moved, state.selection);
    if (reason) return refuse(reason);
    model.batch(() => { for (const q of moved) model.update(q.id, { position: q.position }); }, t('editor.batch_moving', { parts: many(moved.length) }));
    say(t(dir < 0 ? 'handles.moved_up' : 'handles.moved_down', { parts: many(moved.length) }));
    return true;
  }

  /**
   * What Turn does now and the angle it is at (#212): 'turn' (a quarter about the up axis), 'bend' (a
   * hinge), 'swing' (a door in its frame), 'swivel' (a turntable, swivel hinge or ball) or 'roll' (on a
   * side stud, while placing); { kind, angle } with angle in degrees, or null when there is none to show
   * (several parts).
   */
  let turnCache = null;
  function turnInfo() {
    const quarter = (rotation, swing = 0) => (normalizeRotation(rotation) * 90 + swing) % 360;
    if (state.mode === 'placing') {
      const r = state.result ?? {};
      if (r.swings) return { kind: 'swing', angle: state.swing * 45 };
      if (r.joint) return { kind: r.joint.kind === 'hinge' ? 'bend' : 'swivel', angle: state.angle };
      return { kind: r.side ? 'roll' : 'turn', angle: quarter(state.rotation) };
    }
    if (state.selection.size !== 1) return { kind: 'turn', angle: null };
    const p = model.get(state.selected);
    if (!p) return { kind: 'turn', angle: null };
    const key = `${p.id} ${changes}`;
    if (turnCache?.key === key) return turnCache.info;
    const own = connectors.get(p.part) ?? [];
    let info = { kind: 'turn', angle: quarter(p.rotation, p.swing ?? 0) };
    if (own.some((c) => c.swings || isJoint(c))) {
      const targets = hash.near(around(p.position.x, p.position.z, { w: 4, d: 4 }), new Set([p.id])).map((id) => model.get(id)).filter(Boolean)
        .map((q) => ({ id: q.id, connectors: placedConnectors(connectors.get(q.part) ?? [], q) }));
      const door = own.some((c) => c.swings) && nextSwing({ own, p, targets });
      const joint = !door && nextJointStep({ own, p, targets });
      if (door) info = { kind: 'swing', angle: ((door.step + SWINGS - 1) % SWINGS) * 45 };
      else if (joint) info = joint.bend !== (p.bend ?? 0) ? { kind: 'bend', angle: p.bend ?? 0 } : { kind: 'swivel', angle: info.angle };
    }
    turnCache = { key, info };
    return info;
  }

  /** The build bar's Turn shows what it does (#212): its icon and data-turn follow turnInfo(). */
  function syncTurn() {
    if (!ui.rotate) return;
    const { kind } = state.mode === 'placing' || state.selection.size ? turnInfo() : { kind: 'turn' };
    ui.rotate.dataset.turn = kind;
    const icon = ui.rotate.querySelector('.icon');
    if (icon) icon.dataset.icon = TURN_ICONS[kind];
  }

  /** A handle was tapped (or is held): does its step; a tick when it did something. */
  function handleStep(id) {
    const before = changes;
    if (id === 'up' || id === 'down') lift(id === 'up' ? -1 : 1);
    else if (id === 'turn') rotate();
    else if (id === 'tip') tip();
    else stepGround(id);
    const did = changes !== before;
    if (did) buzz();
    return did;
  }

  /** Editor keys; returns true when the key was used (else the camera may take it). */
  function handleKey(event) {
    if (event.altKey || isTyping(event.target)) return false;
    if (event.ctrlKey || event.metaKey) {
      if (state.mode !== 'idle') return false;
      const key = event.key.toLowerCase();
      const action = { a: selectAll, c: copySelection, v: paste, g: event.shiftKey ? ungroup : group }[key];
      if (!action || (event.shiftKey && key !== 'g')) return false;
      action();
      return true;
    }
    const active = state.mode === 'placing' || state.selected !== null;
    if (event.key === 'Escape' && active) {
      if (state.mode === 'placing') {
        donePlacing();
        return true;
      }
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
    if ((event.key === 't' || event.key === 'T') && !ui.autoSnap?.() && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      tip();
      return;
    }
    if (event.key === 'r' || event.key === 'R') {
      rotate();
      return true;
    }
    if (event.key === 'Enter' && state.mode === 'placing') {
      commitPlacing();
      return true;
    }
    if ((event.key === 'p' || event.key === 'P') && state.mode === 'idle' && state.selection.size) {
      openPaint(); // the colour picker for the keyboard (#178)
      return true;
    }
    if ((event.key === 'm' || event.key === 'M') && state.mode === 'idle') {
      mirror();
      return true;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      remove();
      return true;
    }
    return false;
  }

  // ---- pointer: capture phase on the work area, so a press on a part never turns the camera ----
  // Touch (#136): while placing, a tap puts the part where the finger is; a finger that starts on the
  // ghost drags it (it rises above the finger as it goes) and lifting puts it down; any other drag
  // turns the view and places nothing. A second finger cancels the gesture: two fingers pan, pinch
  // zooms, a twist turns the view (the editor moves the camera for fingers, not OrbitControls).
  const fingers = new Map(); // pointerId → { x, y }: the fingers on the work area
  let pair = null; // two fingers on the view: { ids, last: [a, b], twist }
  let spent = false; // after a two-finger gesture the last finger does nothing until all are up
  let lastTap = null; // { id, x, y, t } for the double-tap
  let lastSpot = null; // { x, y, selected } the tap before, for a second tap on the same spot (#174)
  let flashTimer = 0;

  function abortGesture() {
    if (state.mode === 'placing' && state.press) hideGhost(); // a second finger takes the aim back (#211)
    endPress();
    if (state.box) {
      state.box = null;
      boxElement.hidden = true;
    }
    if (state.mode === 'dragging') {
      showMoving(true);
      endGhost();
      showSelection();
    }
    controls.enabled = true;
  }

  /**
   * True when the pointer is on a sign or status line over the view (#151). They let the pointer
   * through (so they never block the view's gestures), but a tap on them must not place or move a part.
   */
  function onSign(event) {
    // a finger reaches the view through the status line (#238): it is one short line there, and what lies
    // under it is a place the user may aim at
    const which = event.pointerType === 'touch' ? '.ghost-badge, .angle-sign' : '.edit-status span, .ghost-badge, .angle-sign';
    const signs = [...canvas.parentElement.querySelectorAll(which)]
      .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 2 && r.height > 2);
    return onAny({ x: event.clientX, y: event.clientY }, signs);
  }

  function onPointerDown(event) {
    downs.add(event.pointerId);
    if (event.target === canvas) view.stopFollow?.(); // a finger on the view stops a glide (#219)
    if (event.pointerType === 'touch') {
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (fingers.size > 1) {
        abortGesture();
        spent = true;
        if (!pair) pair = { ids: [...fingers.keys()].slice(0, 2), last: [...fingers.values()].slice(0, 2), twist: 0 };
        return;
      }
      spent = false;
      pair = null;
      if (event.target === canvas) view.setSpin?.(false); // a finger on the view stops the turntable
    }
    if (event.button !== 0 || event.target !== canvas || onSign(event)) return;
    if (event.pointerType === 'touch') {
      if (state.mode === 'placing') placeDown(event);
      else touchDown(event);
      return;
    }
    if (state.mode === 'placing') {
      controls.enabled = false;
      const target = pick(event.clientX, event.clientY);
      if (target) {
        showGhost(target);
        commitPlacing();
      }
      return;
    }
    state.via = 'pointer';
    const hit = pick(event.clientX, event.clientY);
    if (event.shiftKey) {
      // Shift+click on a part adds it to the selection; Shift+drag elsewhere selects with a box
      controls.enabled = false;
      if (hit?.id != null) {
        toggle(hit.id);
      } else {
        state.box = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
        drawBox(event);
        canvas.setPointerCapture?.(event.pointerId);
      }
      return;
    }
    if (hit?.id == null) {
      select(null);
      return;
    }
    // a press on a part selects it and starts a move; the camera stays still
    controls.enabled = false;
    if (state.selection.has(hit.id)) selectIds([...state.selection], hit.id); else select(hit.id);
    startDrag(hit.id, null, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture?.(event.pointerId);
  }

  /**
   * A move of the selection begins, with part `id` under the pointer. A finger (`press`) keeps its
   * grab offset: the part follows the finger from where it took it and does not jump to it (#136).
   */
  function startDrag(id, press = null, from = press) {
    const p = model.get(id);
    state.grab = null;
    state.dragFrom = from && { x: from.x, y: from.y }; // dragged back here, the move is off (#213)
    state.feel = !!press; // a finger feels the landing change (#214)
    state.felt = null;
    if (press) {
      const base = screenPoint({ x: p.position.x, y: p.position.y + sizeOf(p.part).h, z: p.position.z });
      state.grab = { x: base.x - press.x, y: base.y - press.y };
    }
    state.mode = 'dragging';
    state.spec = p;
    state.rotation = p.rotation;
    state.tilt = p.tilt ?? 0;
    state.swing = 0;
    state.moved = false;
    state.target = null;
    state.ghostLoad = track(load(p.part, p.colour));
    // the other parts of a moved group are ghosts too (#210)
    const mates = selectedParts().filter((q) => q.id !== id);
    state.matesLoad = mates.length ? track(Promise.all(mates.map(async (q) => ({ id: q.id, object: await load(q.part, q.colour) })))) : null;
    syncMode();
  }

  // ---- touch in select mode (#132) ----
  /** A box (THREE.Box3, world) on the screen, in client px, or null when it is behind the camera. */
  function screenRect(box) {
    if (box.isEmpty()) return null;
    const rect = canvas.getBoundingClientRect();
    const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const v = new THREE.Vector3(x, y, z).project(camera);
      if (v.z > 1) return null;
      const sx = rect.left + ((v.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - v.y) / 2) * rect.height;
      r.left = Math.min(r.left, sx); r.right = Math.max(r.right, sx);
      r.top = Math.min(r.top, sy); r.bottom = Math.max(r.bottom, sy);
    }
    return r;
  }

  /**
   * The part under a finger: the one whose surface the ray hits; else, within the tolerance
   * (touch.js), the part whose surface is nearest to the finger (rays on rings around it, #174); else
   * the nearest part's box on the screen (a tiny part between those rays); else null.
   */
  function pickPart(clientX, clientY) {
    const hit = pick(clientX, clientY);
    if (hit?.id != null) return hit.id;
    for (const p of ringPoints({ x: clientX, y: clientY })) {
      aim(p.x, p.y);
      const near = partsAlong()[0];
      if (near) return near.id;
    }
    const candidates = [...objects.values()].filter((o) => o.visible).map((o) => ({ id: o.userData.partId, rect: screenRect(new THREE.Box3().setFromObject(o)) })).filter((c) => c.rect);
    return nearestWithin({ x: clientX, y: clientY }, candidates);
  }

  function touchDown(event) {
    endPress();
    const id = pickPart(event.clientX, event.clientY);
    const kind = pressKind({ hit: id !== null, selected: id !== null && state.selection.has(id), more: state.more });
    state.press = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp, id, kind, moved: false, long: false, timer: null };
    // a selected part or a box: the finger belongs to the editor; anything else turns the camera
    if (kind !== 'camera') {
      controls.enabled = false;
      canvas.setPointerCapture?.(event.pointerId);
    }
    if (id !== null) state.press.timer = holdTimer(longPress);
  }

  /** Remembers the finger that selected (view coordinates): the handles keep clear of it (#212). */
  function fingerAt(press) {
    const area = canvas.parentElement.getBoundingClientRect();
    state.finger = { x: press.x - area.left, y: press.y - area.top };
  }

  /** A finger held still on a part adds it to the selection and turns on "Select more". */
  function longPress() {
    const press = state.press;
    press.long = true;
    press.before = { ids: [...state.selection], selected: state.selected, more: state.more, via: state.via };
    fingerAt(press);
    controls.enabled = false;
    const ids = withGroup(press.id);
    selectIds([...new Set([...state.selection, ...ids])], state.selected ?? press.id);
    setMore(true, 'touch');
    buzz();
  }

  /**
   * True, and the long press taken back, when `event` (a move past the slop, or the lift) happened within
   * the long-press time by its own time stamp (#233): on a busy page the browser can hand out the press's
   * moves only after the timer ran, so the timer saw a still finger that was not still.
   */
  function notLong(press, event) {
    if (!press?.long || !press.before || !(event.timeStamp - press.t < LONG_PRESS_MS)) return false;
    press.long = false;
    selectIds(press.before.ids, press.before.selected);
    setMore(press.before.more, press.before.via);
    return true;
  }

  /** Ends the finger's press; returns it when it was `event`'s, else null. */
  function endPress(event) {
    const press = state.press;
    if (!press || (event && press.pointerId !== event.pointerId)) return null;
    press.timer?.();
    state.press = null;
    return press;
  }

  // ---- touch while placing (#136, #211): press to aim, lift to place ----
  /** The ghost's rect on the screen, or null. */
  const ghostRect = () => (state.ghost?.visible ? screenRect(new THREE.Box3().setFromObject(state.ghost)) : null);

  /** True when a point (client px) is on the 3D view itself, not on the palette, a bar or a button over it. */
  function overView(point) {
    const top = document.elementFromPoint(point.x, point.y);
    return top === canvas;
  }

  /**
   * A finger comes down while placing (#211): the ghost shows at once where the finger is (on a top it
   * stands there, at a side face it goes next to it), the camera stays still. It follows the finger;
   * lifting puts the part down there.
   */
  function placeDown(event) {
    endPress();
    controls.enabled = false;
    const point = { x: event.clientX, y: event.clientY };
    state.press = { pointerId: event.pointerId, ...point, t: event.timeStamp, movedAt: event.timeStamp, id: null, kind: 'aim', moved: false, long: false, timer: null, target: null, xray: new Set(), rest: point };
    canvas.setPointerCapture?.(event.pointerId);
    state.feel = true; // a finger feels the landing change (#214)
    state.felt = null;
    aimAt(state.press, point);
    state.press.timer = holdTimer(() => xray(state.press), XRAY_MS);
  }

  /**
   * A finger held still while placing sees through the part under it (#214): that part turns see-through
   * and the aim goes to what is behind it (the stud inside a wall), with a tick; held on, the next one.
   * Lifting puts the part where the ghost then shows; moving on brings the parts back.
   */
  function xray(press) {
    if (!press || state.press !== press) return;
    const green = !!state.result?.valid && !!press.target && !press.target.off;
    if (green) {
      // a green aim is only given up for a place that fits right behind the part seen through (the gap
      // inside a wall, #236), never for the ground behind a tower or a red place (#241): the lift must not
      // refuse, or put the part elsewhere than, the place the finger was shown
      const seen = new Set(press.xray);
      for (let i = 0; i < BEHIND_DEPTH; i += 1) {
        aim(press.rest.x, press.rest.y);
        const first = partsAlong(seen)[0];
        if (!first) return;
        seen.add(first.id);
        const behind = pick(press.rest.x, press.rest.y, seen, { sides: true });
        if (behind && !behind.off && fitsAt(behind, boxOf(model.get(first.id)))) {
          for (const id of seen) press.xray.add(id);
          break;
        }
      }
      if (seen.size !== press.xray.size) return; // nothing fits behind: the green aim stays
    } else {
      aim(press.rest.x, press.rest.y);
      const first = partsAlong(press.xray)[0];
      if (!first) return;
      press.xray.add(first.id);
    }
    aimAt(press, press.rest);
    buzz();
    press.timer = holdTimer(() => xray(press), XRAY_MS); // held on: the next part (a wall two bricks high)
  }



  /** Aims the part being placed at a point (client px): the ghost there, or none off the view (#211). */
  function aimAt(press, point) {
    state.lifted = !!press.moved; // a finger that moves lifts the part (#213); a press shows it where it goes
    press.target = overView(point) ? pick(point.x, point.y, press.xray?.size ? press.xray : null, { sides: true }) : null;
    if (press.target) showGhost(press.target);
    else hideGhost();
  }

  /** The finger lifts while placing: the part goes where the ghost shows, and the ghost hides till the next press. */
  function placeByTap(press) {
    if (!press.target) return;
    if (press.target.off) {
      // beyond the plate's edge (#151): nothing goes down there; the ghost waits red at the edge
      showGhost(press.target);
      say(t('editor.this_cannot_go_here', { part: partName(state.spec.part), reason: t('snap.outside_baseplate') }), 'error');
      return;
    }
    state.lifted = false;
    showGhost(press.target);
    const before = model.size;
    commitPlacing('touch');
    if (model.size > before) {
      buzz();
      hideGhost(); // no ghost left inside the new part (#211)
    }
  }

  /**
   * A quick one-finger swipe across the view while placing (#240), the old way to turn the view: nothing
   * goes down (it would land far from where the finger started), and the turn knob pulses to show how the
   * view turns now.
   */
  function swiped() {
    hideGhost();
    say(t('editor.swipe_places_nothing'));
    if (knob) {
      knob.classList.remove('pulse');
      void knob.offsetWidth; // the pulse starts again
      knob.classList.add('pulse');
    }
  }

  /** A drag from a palette tile (#211): aims at a point of the window, or hides the ghost off the view. */
  function aimFrom(x, y) {
    if (state.mode !== 'placing') return;
    aimAt({ moved: true }, { x, y }); // lifted while it is dragged (#213)
  }

  /** A drag from a palette tile lifts (#211): the part goes down where it was aimed, when that is on the view. */
  function dropAt(x, y) {
    if (state.mode !== 'placing') return;
    const press = {};
    aimAt(press, { x, y });
    placeByTap(press);
  }

  // ---- the camera by touch (#136): one finger orbits, two pan, pinch zooms, a twist turns ----
  function orbit(from, to) {
    const turn = orbitBy(to.x - from.x, to.y - from.y, Math.max(1, canvas.clientHeight));
    controls.rotateLeft(turn.left);
    controls.rotateUp(turn.up);
  }

  function pairMove() {
    const now = pair.ids.map((id) => fingers.get(id));
    if (now.some((p) => !p)) return;
    const { pan, scale, twist } = twoFingers(pair.last, now);
    pair.last = now;
    pair.twist += twist;
    controls.pan(pan.x, pan.y);
    controls.dollyOut(scale);
    if (Math.abs(pair.twist) > TWIST_START) controls.rotateLeft(-twist);
    if (Math.hypot(pan.x, pan.y) > 0.5 || Math.abs(scale - 1) > 0.002 || Math.abs(pair.twist) > TWIST_START) view.pauseFollow?.(); // a manual move (#219)
  }

  // ---- the view follows the build (#219): after a part went down or was moved, once no finger or
  // button is down any more ----
  const downs = new Set(); // pointers down on the work area
  let pendingFollow = null;
  /** Follows the build to show `box` (LDraw), now or when the last pointer is up. */
  function followTo(box) {
    const a = ldrawToThree(box.min);
    const b = ldrawToThree(box.max);
    pendingFollow = new THREE.Box3(new THREE.Vector3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)), new THREE.Vector3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)));
    if (!downs.size) runFollow();
  }
  function runFollow() {
    if (!pendingFollow) return;
    const box = pendingFollow;
    pendingFollow = null;
    view.follow?.(box);
  }
  /** The box (LDraw) a part fills at its place. */
  const boxAt = (p) => partBox(orientedSize(sizeOf(p.part), p.tilt ?? 0, p.bend ?? 0, p.bendAxis ?? 'x'), p.position, p.rotation ?? 0, p.swing ?? 0);

  // the view's turn knob (#211): a finger dragged on it turns the view (round and up and down) as one
  // finger on the view does when not placing; a tap (or Enter) turns it by VIEW_TURN. While placing it is
  // the one-finger way to turn the view, apart from the finger that aims.
  const knob = document.getElementById('turn-view');
  let turning = null; // { pointerId, x, y, last }
  knob?.addEventListener('pointerdown', (event) => {
    turning = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, last: null };
    knob.setPointerCapture?.(event.pointerId);
    view.setSpin?.(false);
  });
  knob?.addEventListener('pointermove', (event) => {
    if (turning?.pointerId !== event.pointerId) return;
    const point = { x: event.clientX, y: event.clientY };
    if (!turning.last) {
      if (!travelled(turning, point)) return;
      turning.last = { x: turning.x, y: turning.y };
    }
    orbit(turning.last, point);
    turning.last = point;
  });
  // a tap (no drag) turns a step; the click that may follow a touch is not a second step
  knob?.addEventListener('pointerup', (event) => {
    if (turning?.pointerId === event.pointerId && !turning.last) controls.rotateLeft(VIEW_TURN);
    turning = null;
  });
  knob?.addEventListener('pointercancel', () => { turning = null; });
  knob?.addEventListener('click', (event) => {
    if (event.detail === 0) controls.rotateLeft(VIEW_TURN); // Enter or Space
  });

  /** A finger moved: past the tap slop it drags a part or a box, aims the part being placed, or turns the view; true when nothing else should handle it. */
  function touchMove(event) {
    if (event.pointerType !== 'touch') return false;
    if (!fingers.has(event.pointerId)) return true;
    const point = { x: event.clientX, y: event.clientY };
    fingers.set(event.pointerId, point);
    if (pair) {
      pairMove();
      return true;
    }
    const press = state.press;
    if (spent || !press || press.pointerId !== event.pointerId) return true;
    if (!press.moved) {
      if (!travelled(press, point)) return true; // within the slop: still a tap, nothing moves
      press.moved = true;
      notLong(press, event); // it moved before the long-press time (#233): a drag after all
      lastSpot = null; // the view or a part moves: the next tap is not on the same spot any more (#174)
      // the view turns from where the finger left the slop, so only the travel beyond it counts
      const k = TAP_SLOP / Math.hypot(point.x - press.x, point.y - press.y);
      press.last = { x: press.x + (point.x - press.x) * k, y: press.y + (point.y - press.y) * k };
      press.timer?.();
      if (press.kind === 'part' && !press.long) {
        selectIds([...state.selection], press.id);
        startDrag(press.id, press);
      } else if (press.kind === 'box') {
        state.box = { x: press.x, y: press.y, pointerId: press.pointerId };
      }
    }
    if (press.kind === 'aim') {
      if (Math.hypot(point.x - (press.at?.x ?? press.x), point.y - (press.at?.y ?? press.y)) > 2) press.movedAt = event.timeStamp; // still moving (#240)
      press.at = point;
      if (travelled(press.rest, point)) {
        // the finger moved on: what it saw through comes back, and holding still again sees through (#214)
        press.rest = point;
        press.xray.clear();
        press.timer?.();
        press.timer = holdTimer(() => xray(press), XRAY_MS);
      }
      aimAt(press, point); // the ghost follows the finger; off the view (the palette, a bar) it goes (#211)
      return true;
    }
    if (press.kind === 'camera' && !press.long) {
      orbit(press.last, point);
      press.last = point;
      return true;
    }
    return state.mode !== 'dragging' && !state.box;
  }

  function tap(press) {
    fingerAt(press);
    const now = { id: press.id, x: press.x, y: press.y, t: performance.now() };
    const double = isDoubleTap(lastTap, now);
    lastTap = double ? null : now;
    const spot = lastSpot;
    if (double || !cycle(press, spot)) tapSelect(press, double);
    lastSpot = { x: press.x, y: press.y, selected: state.selected };
  }

  /**
   * A second tap on the same spot picks the next part under the finger (#174): frame, door, frame
   * again; the selection outline lights up for a moment. False when there is no other part there.
   */
  function cycle(press, spot) {
    if (state.more || press.id === null || state.selected === null || !sameSpot(spot, press) || spot.selected !== state.selected) return false;
    const next = nextUnder(underFinger(press.x, press.y), state.selected);
    if (next === null) return false;
    state.via = 'touch';
    select(next);
    flash();
    buzz();
    return true;
  }

  /** Lights up the selection outline for a moment (#174). */
  function flash() {
    state.flashes += 1;
    selectionBox.material.color.setHex(FLASH_COLOUR);
    view.render();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      selectionBox.material.color.setHex(SELECTION_COLOUR);
      view.render();
    }, FLASH_MS);
  }

  function tapSelect(press, double) {
    const any = state.selection.size > 0;
    const action = tapAction({ hit: press.id !== null, selected: state.selection.has(press.id), more: state.more, any });
    if (action === 'none') return;
    state.via = 'touch';
    if (action === 'clear') {
      select(null);
      say('');
      return;
    }
    if (action === 'toggle') toggle(press.id);
    else if (action === 'keep') selectIds([...state.selection], press.id);
    else select(press.id);
    // a double-tap on a part zooms to it
    if (double && action === 'keep') view.zoomTo?.(new THREE.Box3().setFromObject(objects.get(press.id)));
    buzz();
  }

  // ---- the floating bars (#132) ----
  function setMore(on, via = state.via) {
    state.more = on;
    state.via = via;
    bar.pressed('more', on);
    updateBar();
  }

  /** Paints the selected parts in the chosen colour, as one step. */
  function paint(colour = Number(ui.colour.value)) {
    const parts = selectedParts().filter((p) => p.colour !== colour);
    if (!parts.length) return;
    const why = parts.map((p) => ui.allow?.({ part: p.part, colour })).find(Boolean);
    if (why) {
      say(why, 'error');
      return;
    }
    const what = parts.length === 1 ? label(parts[0]) : many(parts.length);
    model.batch(() => { for (const p of parts) model.update(p.id, { colour }); }, t('editor.batch_painting', { what }));
    say(t('editor.painted', { what, colour: colourName(colour) }));
  }

  /** Puts a copy of the selection next to it and selects the copy. */
  function duplicate() {
    copySelection();
    paste();
  }

  function deleteByTouch() {
    state.undoAt = anchor();
    remove();
    buzz();
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { state.undoAt = null; updateBar(); }, UNDO_SHOWN_MS);
    updateBar();
    const undo = bar.buttons.get('undo'); // kids mode's pulsing Undo, now where the finger is
    undo.classList.remove('pulse');
    void undo.offsetWidth;
    undo.classList.add('pulse');
  }

  /**
   * Stops placing (the Done button, the palette's active tile, Escape). The part placed last is
   * selected (#151), so Turn, Delete and Paint act on it at once; by touch with its context bar.
   */
  function donePlacing() {
    endPlacing(state.last, state.lastVia);
  }

  function endPlacing(id, via) {
    if (state.mode !== 'placing') return;
    endGhost();
    state.last = null;
    if (id == null || !model.get(id)) {
      select(null);
      say('');
      return;
    }
    state.via = via;
    select(id);
    updateBar();
  }

  function doneSelecting() {
    setMore(false);
    select(null);
    say('');
  }

  let undoTimer = 0;
  /** The selection's box on the screen, in the view's coordinates, or null. */
  function anchor() {
    if (!selectionBox.visible) return null;
    const area = canvas.parentElement.getBoundingClientRect();
    const r = screenRect(selectionBox.box);
    return r && { left: r.left - area.left, top: r.top - area.top, right: r.right - area.left, bottom: r.bottom - area.top };
  }

  /**
   * Where a finger takes the visible parts (but those in `skip`): 24 px around the middle of each one's
   * top and of its box, in the view's coordinates (#212: the handles rather not cover them).
   */
  function partSpots(skip) {
    const area = canvas.parentElement.getBoundingClientRect();
    const spot = (s) => ({ left: s.x - area.left - 12, top: s.y - area.top - 12, right: s.x - area.left + 12, bottom: s.y - area.top + 12 });
    return model.parts.filter((p) => !skip.has(p.id) && objects.get(p.id)?.visible).flatMap((p) => {
      const h = sizeAs(p.part, p.tilt)?.h ?? 0;
      return [spot(screenPoint(p.position)), spot(screenPoint({ ...p.position, y: p.position.y + h / 2 }))];
    });
  }

  /**
   * Where a finger takes each visible part (but those in `skip`), part by part (#237): 24 px round the
   * middle of its top, of its box and of its outline on the screen. A part with all three covered by
   * the handles or a bar cannot be tapped (touch.js coverOf).
   */
  function tapSpots(skip) {
    const area = canvas.parentElement.getBoundingClientRect();
    const spot = (x, y) => ({ left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 });
    return model.parts.filter((p) => !skip.has(p.id) && objects.get(p.id)?.visible).map((p) => {
      const h = sizeAs(p.part, p.tilt)?.h ?? 0;
      const top = screenPoint(p.position);
      const mid = screenPoint({ ...p.position, y: p.position.y + h / 2 });
      const r = screenRect(new THREE.Box3().setFromObject(objects.get(p.id)));
      // and, for a part big on the screen, the middles of its outline's four quarters: a finger takes it
      // anywhere it shows
      const quarters = r ? [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]
        .map(([fx, fy]) => spot(r.left + (r.right - r.left) * fx - area.left, r.top + (r.bottom - r.top) * fy - area.top)) : [];
      return [spot(top.x - area.left, top.y - area.top), spot(mid.x - area.left, mid.y - area.top), ...quarters];
    });
  }

  /** The visible parts on the screen (but those in `skip`), in the view's coordinates. */
  function partRects(skip = null) {
    const area = canvas.parentElement.getBoundingClientRect();
    return [...objects.values()].filter((o) => o.visible && !skip?.has(o.userData.partId)).map((o) => screenRect(new THREE.Box3().setFromObject(o))).filter(Boolean)
      .map((r) => ({ left: r.left - area.left, top: r.top - area.top, right: r.right - area.left, bottom: r.bottom - area.top }));
  }

  /** The part of the view that is on the screen, in the view's coordinates. */
  function viewBounds() {
    const a = canvas.parentElement.getBoundingClientRect();
    const r = canvas.getBoundingClientRect();
    return { left: Math.max(r.left, 0) - a.left, top: Math.max(r.top, 0) - a.top, right: Math.min(r.right, innerWidth) - a.left, bottom: Math.min(r.bottom, innerHeight) - a.top };
  }

  const BAR_IDS = ['paint', 'copy', 'undo', 'remove', 'more', 'done']; // the context bar beside the handles (#215)
  const MOVE_IDS = ['left', 'away', 'toward', 'right', 'up', 'down']; // the handles' moves, in the bar when they have no room (#237)

  /**
   * The context bar and the handles next to the selection `at` (#212): the bar takes its place first
   * (as before), the handles find theirs around it; other arrangements where that is not as it should
   * be (#237), the bar with the moves when the handles have no room.
   */
  function placeBoth(at) {
    // clear of the other parts where there is room, else of their middles (not for big models: too many boxes)
    const few = model.size <= PREFER_MAX;
    const prefer = few ? [partRects(state.selection), partSpots(state.selection)] : [];
    const spots = few ? tapSpots(state.selection) : []; // every other part keeps a place to tap it (#237)
    const showHandles = (only = null) => handles.show({ anchor: at, bounds: viewBounds(), steps: axisSteps(), turn: turnInfo(), tip: state.selection.size === 1, finger: state.finger, prefer, spots, only });
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    // the handles shown already stay where they are when the bar finds a place clear of them, so a
    // step does not send them away from under the next tap
    // the selection's middle, where a finger takes it and the eye finds it: the bar keeps clear of it at any cost
    const middle = { left: (at.left + at.right) / 2 - 16, top: (at.top + at.bottom) / 2 - 16, right: (at.left + at.right) / 2 + 16, bottom: (at.top + at.bottom) / 2 + 16 };
    const fixed = () => viewButtons().map((el) => el && el.getClientRects().length && rectIn(el)).filter((r) => r && r.right > r.left);
    /**
     * How good the bar and the handles are where they are now, as a cost (lower first, all 0: as it
     * should be): no bar at all, the bar over the handles or another bar (never, #215), the bar over the
     * selection's middle, then over the selection at all (#237), any other part left without a place to
     * tap (#237), the four arrows and ↑ / ↓ not all in reach (on the handles or in the bar), how many
     * parts are left without a place to tap, and the handles missing (the moves on the handles beat the
     * moves in the bar when all else is equal).
     */
    const cost = () => {
      const pad = handles.rect();
      const placed = rectIn(bar.element);
      const keys = [...handles.buttons.values()].map(rectIn).filter((r) => r && r.right > r.left);
      const blocked = coverOf([placed, ...keys].filter(Boolean), spots).blocked;
      const moves = !!pad || (!!placed && MOVE_IDS.every((id) => bar.buttons.get(id).getClientRects().length > 0));
      return [placed ? 0 : 1, placed && [...(pad ? [pad] : []), ...fixed()].some((r) => overlaps(placed, r)) ? 1 : 0,
        placed && overlaps(placed, middle) ? 1 : 0, placed && overlaps(placed, at) ? 1 : 0, blocked ? 1 : 0, moves ? 0 : 1, blocked, pad ? 0 : 1];
    };
    const better = (a, b) => { const k = a.findIndex((v, i) => v !== b[i]); return k >= 0 && a[k] < b[k]; };
    // the handles shown already stay where they are when the bar finds a place clear of them, so a
    // step does not send them away from under the next tap
    const shown = handles.rect(); // where the handles are now (a later way may hide them)
    const keep = () => {
      bar.show(BAR_IDS, at, { clear: [shown], spots });
      showHandles();
    };
    // the bar where it goes by itself, the handles around it
    const barFirst = () => {
      handles.hide();
      bar.show(BAR_IDS, at, { spots });
      showHandles();
    };
    // a small view: the handles first, the bar around them; each shape of the pad in turn, as the one
    // that suits the pad best may leave the bar no room (a phone held sideways)
    const handlesFirst = (only) => () => {
      handles.hide();
      bar.element.hidden = true;
      if (!showHandles(only)) return;
      bar.show(BAR_IDS, at, { clear: [handles.rect()], spots });
    };
    // no handles: the bar has the arrows and ↑ / ↓ first (in two rows, else one), so moving never needs a
    // drag (#237); Turn, Tip and the rest follow, what does not fit behind "…"
    const extra = ui.autoSnap?.() ? [] : ['mirror', 'group', 'ungroup'];
    const movesBar = (lines) => () => {
      handles.hide();
      bar.show([...MOVE_IDS, 'rotate', 'tip', 'paint', 'copy', 'undo', 'remove', 'more', ...extra, 'done'], at, { spots, lines });
      const steps = axisSteps();
      for (const dir of ['left', 'right', 'away', 'toward']) bar.buttons.get(dir).querySelector('.icon').style.transform = `rotate(${steps[dir].angle}deg)`;
    };
    // the first way that is as it should be, else the best of them
    let best = null;
    const ways = [...(shown ? [keep] : []), barFirst, handlesFirst(null), ...(spots.length ? SHAPES.map(handlesFirst) : []), movesBar(2), movesBar(1)];
    for (const way of ways) {
      way();
      const c = cost();
      if (c.every((v) => !v)) return;
      if (!best || better(c, best.c)) best = { way, c };
    }
    if (best.way !== ways.at(-1)) best.way();
  }

  /** Shows or hides the context bar and the handles. */
  function updateBar() {
    camera.updateMatrixWorld(); // the view may have moved since it was drawn last
    if (state.selection.size && state.via === 'touch' && state.mode === 'idle') {
      state.undoAt = null;
      const at = anchor();
      if (at) {
        // Turn and Tip (and for grown-ups Mirror, Group, Ungroup, in their "…") are on the handles next to
        // the selection (#212); where they have no room (a phone held sideways, a part seen close up) the
        // view does not jump: the bar has them all, as without handles (#215)
        // (where they have no room, the bar has the moves, Turn and Tip instead, #237)
        placeBoth(at);
        return;
      }
    }
    handles.hide();
    if (state.undoAt && !state.selection.size && state.mode === 'idle') {
      bar.show(['undo'], state.undoAt, { clear: partRects() }); // next to where the parts were, over no other part
      return;
    }
    if (!state.selection.size && state.more) {
      state.more = false;
      bar.pressed('more', false);
    }
    bar.hide();
  }

  /** The mode shows on the view (data-edit-mode) and in the Done button. */
  function syncMode() {
    canvas.parentElement.dataset.editMode = state.mode;
    done.hidden = state.mode !== 'placing';
    if (state.mode !== 'idle') bar.hide();
    syncButtons();
    ui.onMode?.(state.mode, state.mode === 'placing' ? state.spec.part : null); // the palette's tile (#151)
  }

  // ---- the angle sign (#214): Turn on a door, hinge or turntable shows the angle it is at ----
  const angleSign = document.createElement('div');
  angleSign.className = 'angle-sign';
  angleSign.setAttribute('role', 'img');
  angleSign.hidden = true;
  const ns = 'http://www.w3.org/2000/svg';
  const arcSvg = document.createElementNS(ns, 'svg');
  arcSvg.setAttribute('viewBox', '0 0 40 40');
  arcSvg.setAttribute('aria-hidden', 'true');
  const dial = document.createElementNS(ns, 'circle');
  for (const [k, v] of [['cx', 20], ['cy', 20], ['r', 15], ['class', 'angle-dial']]) dial.setAttribute(k, v);
  const arc = document.createElementNS(ns, 'path');
  arc.setAttribute('class', 'angle-arc');
  arcSvg.append(dial, arc);
  const angleWords = document.createElement('span');
  angleWords.className = 'angle-text';
  angleSign.append(arcSvg, angleWords);
  canvas.parentElement.append(angleSign);
  let angleTimer = 0;
  const ANGLE_SHOWN_MS = 2500;

  /** Shows `degrees` next to the part being placed or the selection for a moment (kids: the arc only). */
  function showAngle(degrees) {
    const area = canvas.parentElement.getBoundingClientRect();
    const r = ghostRect() ?? (selectionBox.visible ? screenRect(selectionBox.box) : null);
    const text = angleText(degrees);
    arc.setAttribute('d', arcPath(degrees));
    angleWords.textContent = text;
    angleSign.setAttribute('aria-label', t('touch.angle', { angle: text }));
    angleSign.dataset.angle = String(Math.round(degrees * 10) / 10 + 0);
    // beside the selection, on the side the handles leave free (#212)
    const pad = handles.rect();
    const right = r ? r.right - area.left + 8 : area.width / 2;
    const x = r && pad && pad.left < right + 90 && pad.right > right ? r.left - area.left - 98 : right;
    const y = r ? r.top - area.top : area.height / 2;
    Object.assign(angleSign.style, { left: `${Math.min(Math.max(0, x), area.width - 90)}px`, top: `${Math.min(Math.max(0, y), area.height - 48)}px` });
    angleSign.hidden = false;
    clearTimeout(angleTimer);
    angleTimer = setTimeout(() => { angleSign.hidden = true; }, ANGLE_SHOWN_MS);
  }

  // ---- box selection ----
  const boxElement = document.createElement('div');
  boxElement.className = 'select-box';
  boxElement.hidden = true;
  canvas.parentElement.append(boxElement);

  function boxRect(event) {
    const { x, y } = state.box;
    return { left: Math.min(x, event.clientX), top: Math.min(y, event.clientY), right: Math.max(x, event.clientX), bottom: Math.max(y, event.clientY) };
  }

  function drawBox(event) {
    const r = boxRect(event);
    const area = canvas.parentElement.getBoundingClientRect();
    Object.assign(boxElement.style, { left: `${r.left - area.left}px`, top: `${r.top - area.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
    boxElement.hidden = false;
  }

  /** Adds the parts whose middle is inside the box to the selection. */
  function endBox(event) {
    const r = boxRect(event);
    state.box = null;
    boxElement.hidden = true;
    const inside = model.parts.filter((p) => {
      const h = sizes.get(p.part)?.h ?? 0;
      const s = screenPoint({ x: p.position.x, y: p.position.y + h / 2, z: p.position.z });
      return s.x >= r.left && s.x <= r.right && s.y >= r.top && s.y <= r.bottom;
    }).map((p) => p.id);
    const ids = new Set([...state.selection, ...inside]);
    selectIds([...ids], state.selected ?? inside[0]);
    if (!ids.size) say(t('editor.no_parts_in_box'));
  }

  async function onPointerMove(event) {
    if (touchMove(event)) return;
    if (state.box) {
      drawBox(event);
      return;
    }
    if (state.mode === 'placing') {
      const target = pick(event.clientX, event.clientY);
      if (target) showGhost(target);
      return;
    }
    if (state.mode !== 'dragging') return;
    const grab = (event.pointerType === 'touch' && state.grab) || { x: 0, y: 0 };
    const point = { x: event.clientX, y: event.clientY };
    if (state.dragFrom && !travelled(state.dragFrom, point)) {
      // dragged back to where it started (#213): the move is off, the parts show where they are
      if (state.ghost) {
        showMoving(true);
        state.ghost.visible = false;
        for (const mate of state.mates) mate.object.visible = false;
        landing.visible = false;
        state.moved = false;
        showSelection();
        view.render();
        signGhost();
      }
      return;
    }
    // the whole selection is skipped: a group's parts are never ground for each other (#210)
    const target = pick(point.x + grab.x, point.y + grab.y, new Set(state.selection));
    if (!target) return;
    if (!state.ghost) {
      const [ghost, mates] = await Promise.all([state.ghostLoad, state.matesLoad]);
      if (state.mode !== 'dragging') return; // released while it loaded
      if (!state.ghost) {
        showMoving(false);
        setGhost(ghost);
        setMates(mates ?? []);
      }
    }
    if (!state.moved) {
      showMoving(false);
      selectionBox.visible = false; // no empty outline at the old place while it is dragged (#213)
    }
    state.moved = true;
    state.lifted = true;
    showGhost(target);
  }

  function onPointerUp(event) {
    fingers.delete(event.pointerId);
    downs.delete(event.pointerId);
    if (!downs.size) queueMicrotask(runFollow); // after this lift has placed or moved (#219)
    if (fingers.size < 2) pair = null;
    if (!fingers.size) spent = false;
    const press = endPress(event);
    if (press && state.mode === 'placing') {
      if (event.type === 'pointerup' && press.t !== undefined && swipedAcross({ far: Math.hypot(event.clientX - press.x, event.clientY - press.y), ms: event.timeStamp - press.t, rest: event.timeStamp - press.movedAt })) swiped();
      else if (event.type === 'pointerup') placeByTap(press);
      else hideGhost();
      controls.enabled = true;
      return;
    }
    if (press && !press.moved && event.type === 'pointerup') notLong(press, event); // lifted in time: a tap after all (#233)
    if (press && !press.moved && !press.long && event.type === 'pointerup') {
      tap(press);
      controls.enabled = true;
      return;
    }
    if (state.box && state.box.pointerId === event.pointerId) {
      endBox(event);
      controls.enabled = true;
      return;
    }
    if (state.mode === 'dragging') {
      const id = state.selected;
      const result = state.result;
      showMoving(true);
      endGhost();
      if (state.moved && result) {
        if (!result.valid) {
          say(t(result.group ? 'editor.cannot_move_them' : 'editor.cannot_move_it_there', { reason: result.reason }), 'error');
        } else if (result.group) {
          // the group lands as one, as its ghosts showed (#210): one step to undo
          if (applySelection(result.group, 'move')) {
            say(t('editor.moved', { parts: many(result.group.length) }));
            followTo(boxAt(result.group.find((q) => q.id === id) ?? result.group[0]));
          }
        } else {
          model.update(id, { position: result.position, ...(result.rotation === undefined ? {} : { rotation: result.rotation, swing: result.swing ?? 0 }), ...(result.tilt === undefined ? {} : { tilt: result.tilt }) });
          if (model.get(id)) followTo(boxAt(model.get(id)));
        }
      }
      showSelection();
    }
    controls.enabled = true;
  }

  const area = canvas.parentElement;
  // a finger under the status line (#238): the line fades, so the part under it shows while the finger aims
  const statusLine = ui.status?.parentElement;
  const under = (event) => {
    if (!statusLine || event.pointerType !== 'touch') return;
    const r = statusLine.getBoundingClientRect();
    const on = event.clientX >= r.left - FINGER_SLACK && event.clientX <= r.right + FINGER_SLACK && event.clientY >= r.top - FINGER_SLACK && event.clientY <= r.bottom + FINGER_SLACK;
    if (on) statusLine.dataset.under = 'true';
    else delete statusLine.dataset.under;
  };
  const clearUnder = () => { if (statusLine) delete statusLine.dataset.under; };
  area.addEventListener('pointerdown', under, { capture: true });
  area.addEventListener('pointermove', under);
  for (const type of ['pointerup', 'pointercancel']) area.addEventListener(type, clearUnder);
  area.addEventListener('pointerdown', onPointerDown, { capture: true });
  area.addEventListener('pointermove', (event) => { onPointerMove(event).catch((err) => say(err.message, 'error')); });
  area.addEventListener('pointerup', onPointerUp);
  area.addEventListener('pointercancel', onPointerUp);
  // a tap on the view must not also "click" (#132): the browser's compatibility click after touchend
  // would land on a bar button that just appeared under the finger (the context bar of the part the
  // tap selected) and copy or delete by accident; the editor works on Pointer Events alone
  canvas.addEventListener('touchend', (event) => { if (event.cancelable) event.preventDefault(); }, { passive: false });
  ui.add.addEventListener('click', () => startPlacing());
  ui.rotate.addEventListener('click', () => rotate());
  ui.tip?.addEventListener('click', () => tip());
  ui.remove.addEventListener('click', () => remove());
  const buttons = { copy: copySelection, paste, mirror, group, ungroup };
  for (const [name, fn] of Object.entries(buttons)) ui[name]?.addEventListener('click', () => fn());
  // Paint for mouse and keyboard (#178): the build bar's button and the Tools menu open the same picker
  for (const name of ['paint', 'paintMenu']) ui[name]?.addEventListener('click', () => openPaint(ui[name]));

  /** What floats over the view and stays where it is: the bars and buttons the context bar and the handles keep clear of. */
  const viewButtons = () => [area.querySelector('.parts-list'), area.querySelector('.view-tools'), done, document.getElementById('build-bar'), ui.status?.parentElement];
  const kidsIcon = (icon) => ({ icon, kid: icon });
  const bar = createContextBar(area, [
    ...['left', 'away', 'toward', 'right'].map((id) => ({ id, ...kidsIcon('arrow-big-right'), label: t(`handles.${id}`), title: t(`handles.${id}_title`), run: () => handleStep(id) })),
    { id: 'up', ...kidsIcon('chevrons-up'), label: t('handles.up'), title: t('handles.up_title'), run: () => handleStep('up') },
    { id: 'down', ...kidsIcon('chevrons-down'), label: t('handles.down'), title: t('handles.down_title'), run: () => handleStep('down') },
    { id: 'rotate', ...kidsIcon('rotate-cw'), label: t('touch.turn'), title: t('touch.turn_title'), run: rotate },
    { id: 'tip', ...kidsIcon('rotate-cw-square'), label: t('touch.tip'), title: t('touch.tip_title'), run: () => tip() },
    { id: 'paint', ...kidsIcon('palette'), label: t('touch.paint'), title: t('touch.paint_title'), run: () => openPaint() },
    { id: 'copy', ...kidsIcon('copy'), label: t('touch.copy'), title: t('touch.copy_title'), run: duplicate },
    { id: 'undo', ...kidsIcon('undo-2'), label: t('touch.undo'), title: t('touch.undo_title'), run: () => { state.undoAt = null; updateBar(); ui.undo?.(); } },
    { id: 'remove', ...kidsIcon('trash-2'), label: t('touch.delete'), title: t('touch.delete_title'), run: deleteByTouch },
    { id: 'more', ...kidsIcon('square-plus'), label: t('touch.more'), title: t('touch.more_title'), toggle: true, run: () => setMore(!state.more) },
    { id: 'extra', icon: 'ellipsis', label: t('touch.extra'), title: t('touch.extra_title'), toggle: true, run: () => bar.toggleMore() },
    { id: 'mirror', icon: 'flip-horizontal-2', label: t('touch.mirror'), title: t('touch.mirror_title'), run: () => mirror() },
    { id: 'group', icon: 'group', label: t('touch.group'), title: t('touch.group_title'), run: () => group() },
    { id: 'ungroup', icon: 'ungroup', label: t('touch.ungroup'), title: t('touch.ungroup_title'), run: () => ungroup() },
    { id: 'done', ...kidsIcon('check'), label: t('touch.done'), title: t('touch.done_select_title'), run: doneSelecting },
  ], { label: t('touch.bar'), // never over the view's other bars (#215), nor the handles round the selection (#212)
    rank: [...MOVE_IDS, 'remove', 'done', 'rotate', 'paint', 'copy', 'more', 'undo', 'tip', 'mirror', 'group', 'ungroup'], // what stays in one row
    avoid: viewButtons }); // the handles' place is passed in `clear` (placeBoth), so a try that moved them does not count (#237)
  // the handles on the selection (#212), next to it and clear of the bar and the view's buttons
  const handleLabels = Object.fromEntries(['left', 'right', 'away', 'toward', 'up', 'down', 'tip', 'more', 'turn_turn', 'turn_bend', 'turn_swing', 'turn_swivel', 'turn_roll']
    .map((id) => [id, { label: t(`handles.${id}`), title: t(`handles.${id}_title`) }]));
  handleLabels.turn = handleLabels.turn_turn;
  const handles = createHandles(area, {
    label: t('handles.bar'),
    labels: handleLabels,
    run: handleStep,
    avoid: () => [...viewButtons(), bar.element],
    menu: [
      { id: 'mirror', icon: 'flip-horizontal-2', label: t('handles.mirror'), run: mirror },
      { id: 'group', icon: 'group', label: t('handles.group'), run: group },
      { id: 'ungroup', icon: 'ungroup', label: t('handles.ungroup'), run: ungroup },
    ],
  });
  // Paint (#152): a tap opens the colour picker at the bar; a swatch paints the selection at once
  const picker = createPaintPicker(area, {
    label: t('touch.paint'),
    more: t('touch.more_colours'),
    kids: () => !!ui.autoSnap?.(),
    colours: () => {
      const named = (c) => ({ ...c, name: colourName(c.code) });
      if (ui.autoSnap?.()) return STARTER_COLOURS.map((code) => COLOURS.find((c) => c.code === code)).filter(Boolean).map(named);
      const used = new Map();
      for (const p of model.parts) used.set(p.colour, (used.get(p.colour) ?? 0) + 1);
      return colourOrder(COLOURS, used).map(named);
    },
    current: () => {
      const colours = new Set(selectedParts().map((p) => p.colour));
      return colours.size === 1 ? [...colours][0] : null;
    },
    onPick: (code) => paint(code),
    back: { opened: (close) => ui.back?.()?.opened(close), closed: (close) => ui.back?.()?.closed(close) }, // main makes Back later
    owner: () => opener,
    returnFocus: () => (opener?.isConnected && opener.offsetParent ? opener : canvas),
    avoid: () => [anchor(), rectIn(bar.element), handles.rect()].filter(Boolean),
  });
  /** An element's rect in the view's coordinates, or null when it is not shown. */
  function rectIn(el) {
    if (el.hidden) return null;
    const a = canvas.parentElement.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { left: r.left - a.left, top: r.top - a.top, right: r.right - a.left, bottom: r.bottom - a.top };
  }
  let opener = null; // the Paint button that opened the picker (a second click on it closes it)
  /**
   * Opens the colour picker or closes it: at the context bar's Paint (touch, #152), or, from the build
   * bar, the Tools menu or the P key (#178), at the selection in the view.
   */
  function openPaint(from = null) {
    if (picker.isOpen) {
      picker.close();
      return;
    }
    if (!state.selection.size) return;
    const own = bar.buttons.get('paint');
    opener = from ?? own;
    const at = from === null && !bar.element.hidden ? rectIn(own) : anchor();
    picker.open(at ?? { left: 0, top: 0, right: canvas.clientWidth, bottom: 0 });
  }
  const hideBar = bar.hide;
  bar.hide = () => { // the picker and the handles belong to the bar
    picker.close();
    handles.hide();
    hideBar();
  };
  const done = createDoneButton(area, { id: 'done-placing', icon: 'check', kidsIcon: 'pointer', kid: 'check', label: t('touch.done'), title: t('touch.done_title'), run: donePlacing });
  controls.addEventListener('change', () => {
    picker.close(); // the view moved away from where the picker was opened
    state.finger = null; // the finger that selected is no longer where the parts are (#212)
    if (!bar.element.hidden) updateBar();
    if (state.ghost?.visible) signGhost(); // the sign follows the ghost when the view turns
  });
  // the status line changed (it says what is selected right after the bar is shown): the bar keeps clear of it (#215)
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (!bar.element.hidden) updateBar(); }).observe(ui.status.parentElement, { childList: true, characterData: true, subtree: true });
  // the view grows or shrinks (the parts sheet on a phone, #137): the bar finds its place again
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (!bar.element.hidden) updateBar(); }).observe(canvas);
  syncMode();
  select(null);
  updateList();

  return { picker, model, state, objects, sizes, connectors, joints, coloursOf, instancer, hash, drawn, show, handleKey, screenPoint, select, selectIds, toggle, selectAll, copy: copySelection, paste, mirror, group, ungroup, startPlacing, placingReady: () => starting, aimFrom, dropAt, hideGhost, endGhost, donePlacing, paint, pickPart, bar, tip, handles, turnInfo };
}
