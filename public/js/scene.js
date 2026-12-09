// The 3D view: renderer, camera, lights, the baseplate and orbit controls. It renders on demand
// (after a camera move, a resize or a theme change), not in a loop, so an idle page costs nothing.
import * as THREE from '../vendor/three/three.module.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { closeEnough, frameBox } from './framing.js';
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
   * The home view framed on the model (#63); with no parts, the whole baseplate. On a touch screen it
   * comes no further out than a stud of 32 px (#136), so it shows the model's middle, not the whole plate.
   */
  function resetView() {
    const bounds = modelBounds();
    const touch = touchScreen();
    // an empty model: the home view shows the usual 32 x 32 plate; another plate is framed (on a touch screen, any plate)
    if (bounds.isEmpty() && !plate.state.none && (touch || plate.state.width !== 32 || plate.state.depth !== 32)) bounds.setFromObject(plate.plate);
    else if (bounds.isEmpty() && touch) bounds.set(new THREE.Vector3(-80, 0, -80), new THREE.Vector3(80, 0, 80));
    const close = touch ? closeEnough({ height: Math.max(1, canvas.clientHeight), fov: camera.fov }) : Infinity;
    const framed = frameBox(bounds, {
      fov: camera.fov, aspect: camera.aspect, direction: home,
      minDistance: controls.minDistance, maxDistance: Math.max(controls.minDistance, Math.min(controls.maxDistance, close)),
    });
    camera.position.copy(framed ? framed.position : home);
    controls.target.copy(framed ? framed.target : new THREE.Vector3(0, 0, 0));
    controls.update();
  }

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
      controls.pan(action.dx, action.dy);
    } else if (action.type === 'zoom') {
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
