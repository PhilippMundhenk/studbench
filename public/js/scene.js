// The 3D view: renderer, camera, lights, the baseplate and orbit controls. It renders on demand
// (after a camera move, a resize or a theme change), not in a loop, so an idle page costs nothing.
import * as THREE from '../vendor/three/three.module.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { FOLLOW_EDGE, closeEnough, followView, frameBox, outOfView } from './framing.js';
import { t } from './i18n.js';
import { createEnvironment } from './lighting.js';
import { recordTurn } from './turntable.js';
import { BASEPLATE_STUDS, PLATE, STUD_HEIGHT, STUD_RADIUS, studCentres, studsToLdu, ldrawToThree } from './coords.js';

/** True when the browser can create a WebGL 2 context. */
export function hasWebGL(doc = document) {
  try {
    return !!doc.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

const GROUND_SIZE = 8000; // LDU: the ground without a baseplate (#96) reaches well past any model

/** The plate and its studs (one instanced mesh, so a thousand studs cost one draw call), width x depth studs. */
function plateMeshes(width, depth, material) {
  const plate = new THREE.Mesh(new THREE.BoxGeometry(studsToLdu(width), PLATE, studsToLdu(depth)), material);
  plate.position.y = -PLATE / 2;
  plate.name = 'plate';
  const centres = studCentres(width, depth);
  const studs = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(STUD_RADIUS, STUD_RADIUS, STUD_HEIGHT, 16), material, centres.length);
  const matrix = new THREE.Matrix4();
  centres.forEach((centre, i) => {
    const p = ldrawToThree(centre);
    studs.setMatrixAt(i, matrix.makeTranslation(p.x, p.y + STUD_HEIGHT / 2, p.z));
  });
  studs.instanceMatrix.needsUpdate = true;
  for (const m of [plate, studs]) m.receiveShadow = true;
  return [plate, studs];
}

/**
 * The baseplate: a plate of width x depth studs (32 x 32 at first) whose top face is the ground (y = 0),
 * and the ground itself: an invisible plane that the pointer finds everywhere, with a faint grid and the
 * model's shadow when there is no plate (#96). set({ width, depth, color, none }) changes it.
 */
export function createBaseplate(color) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const group = new THREE.Group();
  group.name = 'baseplate';
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE), new THREE.ShadowMaterial({ opacity: 0.18 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = 'ground';
  const grid = new THREE.GridHelper(GROUND_SIZE / 4, GROUND_SIZE / 80, 0x888888, 0x888888);
  grid.material.transparent = true;
  grid.material.opacity = 0.25;
  grid.name = 'ground-grid';
  let meshes = plateMeshes(BASEPLATE_STUDS, BASEPLATE_STUDS, material);
  group.add(ground, grid, ...meshes);
  const state = { width: BASEPLATE_STUDS, depth: BASEPLATE_STUDS, none: false };
  function set({ width = state.width, depth = state.depth, color: c, none = false } = {}) {
    if (c !== undefined) material.color = new THREE.Color(c);
    if (width !== state.width || depth !== state.depth) {
      for (const m of meshes) {
        group.remove(m);
        m.geometry.dispose();
      }
      meshes = plateMeshes(width, depth, material);
      group.add(...meshes);
    }
    Object.assign(state, { width, depth, none });
    for (const m of meshes) m.visible = !none;
    ground.material.visible = none;
    grid.visible = none;
  }
  set({ none: false });
  return { group, material, get studs() { return meshes[1]; }, get plate() { return meshes[0]; }, set, state };
}

export function createScene(canvas, { background = '#E8EBF0', baseplate = '#A0A5A9' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // shadows are drawn only when the model changes (autoUpdate off): turning the camera needs no new shadow map
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);

  // LDraw units: a stud is 20 LDU apart, a brick 24 LDU high. The camera starts at a
  // three-quarter view of the 32 x 32 stud baseplate.
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
  const home = new THREE.Vector3(500, 450, 700);
  camera.position.copy(home);

  const hemisphere = new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2.2);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(300, 800, 400);
  // the shadow box covers the baseplate (640 LDU) and the height a model can reach
  Object.assign(sun.shadow.camera, { left: -480, right: 480, top: 480, bottom: -480, near: 200, far: 2200 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 1.5;
  sun.shadow.radius = 3;
  scene.add(sun);

  const plate = createBaseplate(baseplate);
  scene.add(plate.group);

  // the model goes under this root, turned so LDraw's -Y up becomes three's +Y up
  const model = new THREE.Group();
  model.name = 'model';
  model.rotation.x = Math.PI;
  scene.add(model);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.minDistance = 40;
  controls.maxDistance = 4000;
  controls.maxPolarAngle = Math.PI / 2 - 0.05; // never below the ground
  controls.maxTargetRadius = 1200; // panning cannot lose the baseplate
  // fingers are the editor's (#136, touch.js): it turns, pans and zooms the view itself, so a finger
  // that places or moves a part never also turns the camera
  controls.touches = { ONE: null, TWO: null };
  controls.target.set(0, 0, 0);
  controls.update();

  let frames = 0;
  let shadowsStale = true;
  /** Draws the view as it is; the shadows are not redrawn (nothing in the model changed). */
  function draw() {
    if (shadowsStale && sun.castShadow) {
      renderer.shadowMap.needsUpdate = true;
      shadowsStale = false;
    }
    renderer.render(scene, camera);
    frames += 1;
  }
  /** Draws after something in the model, the light or the colours changed: the shadows are redrawn too. */
  function render() {
    shadowsStale = true;
    draw();
  }

  // nicer rendering (#48): { shadows, environment, mapSize } from lighting.js
  let quality = { shadows: false, environment: false, mapSize: 0 };
  let environment = null;
  function setQuality(next) {
    if (next.shadows === quality.shadows && next.environment === quality.environment && next.mapSize === quality.mapSize) return;
    if (next.environment && !environment) environment = createEnvironment(THREE, renderer);
    scene.environment = next.environment ? environment : null;
    scene.environmentIntensity = 0.8;
    hemisphere.intensity = next.environment ? 0.9 : 2.2;
    sun.intensity = next.environment ? 2.2 : 2.5;
    if (next.mapSize && sun.shadow.mapSize.x !== next.mapSize) {
      sun.shadow.mapSize.set(next.mapSize, next.mapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    sun.castShadow = next.shadows;
    quality = { ...next };
    render();
  }

  // panning can move the point the camera looks at below the plate; lift camera and target together
  function keepAboveGround() {
    if (controls.target.y < 0) {
      camera.position.y -= controls.target.y;
      controls.target.y = 0;
    }
    draw();
  }

  // until the user first touches the view, the camera keeps the model framed as the page settles (#136)
  let settled = false;
  const settle = () => { settled = true; };
  canvas.addEventListener('pointerdown', settle);
  canvas.addEventListener('wheel', settle, { passive: true });

  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!settled) resetView();
    draw();
  }

  const MAX_SIDE = 8192;

  /**
   * The view as a PNG. `scale` 1 is the size of the view on the page, 2 twice that (reduced when
   * the graphics card cannot make it); `transparent` leaves the background out. The selection
   * frame and the placing ghost (anything in `hide`) are not drawn. The view is restored after.
   * @returns {Promise<{blob: Blob, width: number, height: number, scale: number}>}
   */
  /** Hides the selection frame and `hide` (the ghost); returns the function that shows them again. */
  function hideForPicture(hide) {
    const hidden = [...hide, ...scene.children.filter((o) => o.type === 'Box3Helper')].filter((o) => o.visible);
    for (const o of hidden) o.visible = false;
    return () => { for (const o of hidden) o.visible = true; };
  }

  async function capture({ scale = 1, transparent = false, hide = [] } = {}) {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const limit = Math.min(MAX_SIDE, renderer.capabilities.maxTextureSize);
    const ratio = Math.min(scale, limit / Math.max(width, height));
    const before = { ratio: renderer.getPixelRatio(), background: scene.background };
    const show = hideForPicture(hide);
    try {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      if (transparent) scene.background = null;
      render();
      const blob = await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error(t('scene.picture_failed')))), 'image/png'));
      return { blob, width: canvas.width, height: canvas.height, scale: ratio };
    } finally {
      show();
      scene.background = before.background;
      renderer.setPixelRatio(before.ratio);
      renderer.setSize(width, height, false);
      render();
    }
  }

  function setColors(colors) {
    if (colors.background) scene.background = new THREE.Color(colors.background);
    if (colors.baseplate) plate.material.color = new THREE.Color(colors.baseplate);
    render();
  }

  /** The box of the placed parts (objects with a part id, not the ghost), in three.js coordinates. */
  function modelBounds() {
    const box = new THREE.Box3();
    for (const object of model.children) {
      if (object.visible && object.userData.partId !== undefined) box.expandByObject(object);
    }
    return box;
  }

  /** Changes the baseplate (#96): { width, depth, color, none }; the shadows follow its size. */
  function setBaseplate(next) {
    plate.set(next);
    const half = Math.max(480, (Math.max(plate.state.width, plate.state.depth) * 20) / 2 + 160);
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
    sun.shadow.camera.updateProjectionMatrix();
    render();
  }

  /** True on a touch screen: framing then keeps small parts big enough for a finger (#136). */
  const touchScreen = () => navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches;

  /**
   * The px at the bottom of the view that a floating bar covers (the build bar on touch screens and in
   * the compact page, #237); 0 where the build bar is not over the view's lower half.
   */
  const SHORT_VIEW = 500; // px: a view lower than this has no room round the model for the build bar (#237)

  /** The px at the top of the view that the parts list and the status line take (#237). */
  function coveredAbove() {
    const v = canvas.getBoundingClientRect();
    const tops = [...document.querySelectorAll('.parts-list, .edit-status > span')].map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 2 && r.height > 2 && r.right > v.left && r.left < v.right).map((r) => r.bottom - v.top);
    return Math.max(0, ...tops);
  }

  function coveredBelow() {
    const bar = document.getElementById('build-bar');
    if (!bar?.getClientRects().length || !canvas.clientHeight) return 0;
    const v = canvas.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    const bottom = Math.min(v.bottom, innerHeight);
    if (b.right <= v.left || b.left >= v.right || b.top >= bottom || b.top < v.top + (bottom - v.top) / 2) return 0;
    return bottom - b.top;
  }

  /**
   * The home view framed on the model (#63); with no parts, the whole baseplate. On a touch screen it
   * comes no further out than a stud of 32 px (#136), so it shows the model's middle, not the whole plate.
   */
  function resetView() {
    const bounds = modelBounds();
    const parts = !bounds.isEmpty(); // a model, not the empty plate (that one may reach under the build bar)
    const touch = touchScreen();
    // an empty model: the home view shows the usual 32 x 32 plate; another plate is framed (on a touch screen, any plate)
    if (bounds.isEmpty() && !plate.state.none && (touch || plate.state.width !== 32 || plate.state.depth !== 32)) bounds.setFromObject(plate.plate);
    else if (bounds.isEmpty() && touch) bounds.set(new THREE.Vector3(-80, 0, -80), new THREE.Vector3(80, 0, 80));
    const close = touch ? closeEnough({ height: Math.max(1, canvas.clientHeight), fov: camera.fov }) : Infinity;
    const framed = frameBox(bounds, {
      fov: camera.fov, aspect: camera.aspect, direction: home,
      minDistance: controls.minDistance, maxDistance: Math.max(controls.minDistance, Math.min(controls.maxDistance, close)),
    });
    stopFollow();
    camera.position.copy(framed ? framed.position : home);
    controls.target.copy(framed ? framed.target : new THREE.Vector3(0, 0, 0));
    controls.update();
    // a model that would start under the floating build bar moves up just clear of it (#237), not into the
    // parts list and the status line at the top
    const below = coveredBelow();
    const h = canvas.clientHeight;
    let up = 0;
    if (below > 0 && parts && h < SHORT_VIEW && canvas.clientWidth > h) { // a short, wide view (a phone held sideways): elsewhere there is room round the model
      camera.updateMatrixWorld();
      const ys = [];
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) ys.push(((1 - new THREE.Vector3(x, y, z).project(camera).y) / 2) * h);
      up = Math.max(0, Math.min(Math.max(...ys) - (h - below - 8), Math.min(...ys) - coveredAbove() - 8));
    }
    if (up > 0) {
      const perPx = (2 * camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / h;
      const shift = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).multiplyScalar(-up * perPx);
      camera.position.add(shift);
      controls.target.add(shift);
      controls.update();
    }
    setFollow(true); // Reset view (and a model opened) follows the build again (#219)
  }

  // ---- the view follows the build (#219) ----
  // After a part went down or was moved, the camera glides (keeping its angle) so the model and that part
  // stay in view: only when something is near the edge, zooming out as the model grows (on a touch screen
  // no further than a stud of 32 px; then it moves just far enough to show the part). A manual pan, zoom or twist pauses it
  // until Reset view or a new model; turning the view round (one finger, the knob, a left-drag) does not.
  const FOLLOW_MS = 350;
  let following = true;
  let glide = 0; // the animation frame of a glide, 0 when none
  const announceFollow = () => document.dispatchEvent(new CustomEvent('studbench-follow', { detail: { on: following } }));
  function setFollow(on) {
    if (on === following) return;
    following = on;
    if (!on) stopFollow();
    announceFollow();
  }
  function stopFollow() {
    if (glide) cancelAnimationFrame(glide);
    glide = 0;
  }

  /** The corners of a box (three.js) projected into the view. */
  const corners = (box) => {
    const out = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z).project(camera));
    return out;
  };

  /**
   * The model does not fit (#219): of the targets on the way from `from` to `to` (the part's middle), the
   * first from which the part is well inside the view, so the rest of the model moves out as little as
   * possible.
   */
  const probe = new THREE.PerspectiveCamera();
  function nearestShowing(from, to, unit, distance, focus) {
    probe.copy(camera);
    for (let k = 0; k <= 10; k += 1) {
      const target = from.clone().lerp(to, k / 10);
      probe.position.copy(target).addScaledVector(unit, distance);
      probe.lookAt(target);
      probe.updateMatrixWorld(true);
      const inside = [];
      for (const x of [focus.min.x, focus.max.x]) for (const y of [focus.min.y, focus.max.y]) for (const z of [focus.min.z, focus.max.z]) inside.push(new THREE.Vector3(x, y, z).project(probe));
      if (!outOfView(inside, FOLLOW_EDGE * 0.85)) return target;
    }
    return to;
  }

  /** Follows the build after a placement or a move ended; `focus` is the box (three.js) of the part. */
  function follow(focus) {
    if (!following || !focus || focus.isEmpty()) return false;
    const bounds = modelBounds().union(focus); // the part just put down may not be drawn yet
    if (!outOfView(corners(bounds))) return false;
    const direction = camera.position.clone().sub(controls.target);
    const distance = direction.length();
    const max = Math.max(controls.minDistance, Math.min(controls.maxDistance, touchScreen() ? closeEnough({ height: Math.max(1, canvas.clientHeight), fov: camera.fov }) : Infinity));
    const fit = frameBox(bounds, { fov: camera.fov, aspect: camera.aspect, direction, margin: 1.15, minDistance: controls.minDistance, maxDistance: Infinity });
    const centre = focus.getCenter(new THREE.Vector3());
    const goal = followView({ fit, focus: { x: centre.x, y: Math.max(0, centre.y), z: centre.z }, distance, max });
    const from = { target: controls.target.clone(), distance };
    const to = { target: new THREE.Vector3(goal.target.x, goal.target.y, goal.target.z), distance: goal.distance };
    const unit = direction.normalize();
    if (goal.target !== fit?.target) to.target = nearestShowing(from.target, to.target, unit, to.distance, focus);
    const start = performance.now();
    stopFollow();
    const step = (now) => {
      const k = Math.min(1, (now - start) / FOLLOW_MS);
      const e = 1 - (1 - k) ** 3; // eases out: no jump
      controls.target.lerpVectors(from.target, to.target, e);
      camera.position.copy(controls.target).addScaledVector(unit, from.distance + (to.distance - from.distance) * e);
      controls.update();
      glide = k < 1 ? requestAnimationFrame(step) : 0;
      if (!glide) document.dispatchEvent(new CustomEvent('studbench-followed'));
    };
    glide = requestAnimationFrame(step);
    return true;
  }

  // a pan or a zoom by mouse, wheel or keys pauses following; a turn round does not
  let before = null;
  controls.addEventListener('start', () => {
    stopFollow();
    before = { target: controls.target.clone(), distance: camera.position.distanceTo(controls.target) };
  });
  controls.addEventListener('end', () => {
    if (before && (before.target.distanceTo(controls.target) > 0.5 || Math.abs(before.distance - camera.position.distanceTo(controls.target)) > 0.5)) setFollow(false);
    before = null;
  });

  /**
   * A double-tap on a part (#136): the camera looks at `box` (three.js) from where it looks now, close
   * enough that the part fills about a third of the view, and always at least 40 % closer than before.
   */
  function zoomTo(box) {
    const direction = camera.position.clone().sub(controls.target);
    const framed = frameBox(box, {
      fov: camera.fov, aspect: camera.aspect, direction, margin: 1.5,
      minDistance: controls.minDistance, maxDistance: Math.max(controls.minDistance, direction.length() * 0.6),
    });
    if (!framed) return;
    setFollow(false); // a zoom to a part is a choice of view (#219)
    camera.position.copy(framed.position);
    controls.target.copy(framed.target);
    controls.update();
  }

  // the turntable (#48): Spin turns the view slowly until the user touches it; recordTurn films one turn
  let spinning = 0;
  const announceSpin = () => document.dispatchEvent(new CustomEvent('studbench-spin'));
  function setSpin(on) {
    if (on === (spinning !== 0)) return;
    if (on) {
      controls.autoRotate = true;
      controls.autoRotateSpeed = 6; // 10 seconds per turn
      let last = performance.now();
      const tick = (now) => {
        controls.update((now - last) / 1000);
        last = now;
        spinning = requestAnimationFrame(tick);
      };
      spinning = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(spinning);
      spinning = 0;
      controls.autoRotate = false;
    }
    announceSpin();
  }
  controls.addEventListener('start', () => setSpin(false));

  /** One turn of the view around the model as a video Blob (see turntable.js). The view is restored after. */
  async function recordTurnOfView({ seconds, type, hide = [], onProgress }) {
    setSpin(false);
    const position = camera.position.clone();
    const target = controls.target.clone();
    const show = hideForPicture(hide);
    try {
      return await recordTurn({
        canvas,
        seconds,
        type,
        onProgress,
        rotate: (angle) => {
          controls.rotateLeft(angle);
          controls.update();
        },
      });
    } finally {
      show();
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
      render();
    }
  }

  /** Applies an action from keys.js: orbit, pan, zoom or reset. */
  function apply(action) {
    settle();
    if (action.type === 'orbit') {
      controls.rotateLeft(action.left);
      controls.rotateUp(action.up);
    } else if (action.type === 'pan') {
      setFollow(false); // #219
      controls.pan(action.dx, action.dy);
    } else if (action.type === 'zoom') {
      setFollow(false);
      controls.dollyIn(1 / action.factor); // three scales the distance by the value given
    } else {
      resetView();
    }
  }

  controls.addEventListener('change', keepAboveGround);
  new ResizeObserver(resize).observe(canvas);
  resize();

  return {
    THREE,
    scene,
    camera,
    controls,
    renderer,
    model,
    baseplate: plate,
    setBaseplate,
    render,
    resize,
    resetView,
    zoomTo,
    follow,
    pauseFollow: () => setFollow(false),
    stopFollow,
    get following() { return following; },
    get gliding() { return glide !== 0; },
    modelBounds,
    apply,
    capture,
    setColors,
    setQuality,
    setSpin,
    recordTurn: recordTurnOfView,
    get spinning() { return spinning !== 0; },
    get quality() { return { ...quality }; },
    get frames() { return frames; },
  };
}
