// The 3D view: renderer, camera, lights, the baseplate and orbit controls. It renders on demand
// (after a camera move, a resize or a theme change), not in a loop, so an idle page costs nothing.
import * as THREE from '../vendor/three/three.module.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { frameBox } from './framing.js';
import { BASEPLATE_STUDS, PLATE, STUD_HEIGHT, STUD_RADIUS, studCentres, studsToLdu, ldrawToThree } from './coords.js';

/** True when the browser can create a WebGL 2 context. */
export function hasWebGL(doc = document) {
  try {
    return !!doc.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/**
 * The baseplate: a 32 x 32 stud plate whose top face is the ground (y = 0), with its studs as one
 * instanced mesh so a thousand studs cost one draw call.
 */
export function createBaseplate(color) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const size = studsToLdu(BASEPLATE_STUDS);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(size, PLATE, size), material);
  plate.position.y = -PLATE / 2;
  const centres = studCentres(BASEPLATE_STUDS, BASEPLATE_STUDS);
  const studs = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(STUD_RADIUS, STUD_RADIUS, STUD_HEIGHT, 16), material, centres.length);
  const matrix = new THREE.Matrix4();
  centres.forEach((centre, i) => {
    const p = ldrawToThree(centre);
    studs.setMatrixAt(i, matrix.makeTranslation(p.x, p.y + STUD_HEIGHT / 2, p.z));
  });
  studs.instanceMatrix.needsUpdate = true;
  const group = new THREE.Group();
  group.name = 'baseplate';
  group.add(plate, studs);
  return { group, material, studs };
}

export function createScene(canvas, { background = '#E8EBF0', baseplate = '#A0A5A9' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);

  // LDraw units: a stud is 20 LDU apart, a brick 24 LDU high. The camera starts at a
  // three-quarter view of the 32 x 32 stud baseplate.
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
  const home = new THREE.Vector3(500, 450, 700);
  camera.position.copy(home);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(300, 800, 400);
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
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }; // pinch zooms, two fingers orbit
  controls.target.set(0, 0, 0);
  controls.update();

  let frames = 0;
  function render() {
    renderer.render(scene, camera);
    frames += 1;
  }

  // panning can move the point the camera looks at below the plate; lift camera and target together
  function keepAboveGround() {
    if (controls.target.y < 0) {
      camera.position.y -= controls.target.y;
      controls.target.y = 0;
    }
    render();
  }

  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  }

  const MAX_SIDE = 8192;

  /**
   * The view as a PNG. `scale` 1 is the size of the view on the page, 2 twice that (reduced when
   * the graphics card cannot make it); `transparent` leaves the background out. The selection
   * frame and the placing ghost (anything in `hide`) are not drawn. The view is restored after.
   * @returns {Promise<{blob: Blob, width: number, height: number, scale: number}>}
   */
  async function capture({ scale = 1, transparent = false, hide = [] } = {}) {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const limit = Math.min(MAX_SIDE, renderer.capabilities.maxTextureSize);
    const ratio = Math.min(scale, limit / Math.max(width, height));
    const before = { ratio: renderer.getPixelRatio(), background: scene.background };
    const hidden = [...hide, ...scene.children.filter((o) => o.type === 'Box3Helper')].filter((o) => o.visible);
    for (const o of hidden) o.visible = false;
    try {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      if (transparent) scene.background = null;
      render();
      const blob = await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The browser could not make the picture. Try the 1x size.'))), 'image/png'));
      return { blob, width: canvas.width, height: canvas.height, scale: ratio };
    } finally {
      for (const o of hidden) o.visible = true;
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

  /** The home view framed on the model (#63); with no parts, the whole baseplate. */
  function resetView() {
    const framed = frameBox(modelBounds(), {
      fov: camera.fov, aspect: camera.aspect, direction: home,
      minDistance: controls.minDistance, maxDistance: controls.maxDistance,
    });
    camera.position.copy(framed ? framed.position : home);
    controls.target.copy(framed ? framed.target : new THREE.Vector3(0, 0, 0));
    controls.update();
  }

  /** Applies an action from keys.js: orbit, pan, zoom or reset. */
  function apply(action) {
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
    render,
    resize,
    resetView,
    modelBounds,
    apply,
    capture,
    setColors,
    get frames() { return frames; },
  };
}
