// The 3D view: renderer, camera, lights and orbit controls. It renders on demand (after a
// camera move, a resize or a theme change), not in a loop, so an idle page costs nothing.
import * as THREE from '../vendor/three/three.module.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

/** True when the browser can create a WebGL 2 context. */
export function hasWebGL(doc = document) {
  try {
    return !!doc.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

export function createScene(canvas, { background = '#E8EBF0' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);

  // LDraw units: a stud is 20 LDU apart, a brick 24 LDU high. The camera starts at a
  // three-quarter view of a 32 x 32 stud area.
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
  const home = new THREE.Vector3(500, 450, 700);
  camera.position.copy(home);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(300, 800, 400);
  scene.add(sun);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.minDistance = 40;
  controls.maxDistance = 4000;
  controls.maxPolarAngle = Math.PI / 2 - 0.05; // never below the ground
  controls.target.set(0, 0, 0);
  controls.update();

  let frames = 0;
  function render() {
    renderer.render(scene, camera);
    frames += 1;
  }

  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  }

  function setBackground(color) {
    scene.background = new THREE.Color(color);
    render();
  }

  function resetView() {
    camera.position.copy(home);
    controls.target.set(0, 0, 0);
    controls.update();
  }

  controls.addEventListener('change', render);
  new ResizeObserver(resize).observe(canvas);
  resize();

  return {
    THREE,
    scene,
    camera,
    controls,
    renderer,
    render,
    resize,
    resetView,
    setBackground,
    get frames() { return frames; },
  };
}
