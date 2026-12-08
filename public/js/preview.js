// Picture previews of parts, drawn from the parts library with a small second renderer and kept
// as data URLs, so every part and colour is rendered once per library.
const SIZE = 112;

export function createPreviewer(THREE, getLibrary) {
  let renderer = null;
  let cache = new Map(); // "colour part" → Promise<data URL>
  let queue = Promise.resolve();
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(300, 800, 400);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 5000);

  function draw(group) {
    renderer ??= new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
    const root = new THREE.Group();
    root.rotation.x = Math.PI; // LDraw's -Y is up
    root.add(group);
    scene.add(root);
    const box = new THREE.Box3().setFromObject(root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const distance = (sphere.radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.05;
    camera.position.copy(sphere.center).add(new THREE.Vector3(0.75, 0.6, 0.9).normalize().multiplyScalar(distance));
    camera.lookAt(sphere.center);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    scene.remove(root);
    return url;
  }

  return {
    /** A data URL of the part in the colour; rejects when the part cannot be loaded. */
    preview(part, colour) {
      const key = `${colour} ${part}`;
      if (!cache.has(key)) {
        const library = getLibrary();
        const job = queue.then(async () => draw(await library.loadPart(part, colour)));
        queue = job.catch(() => {});
        cache.set(key, job);
        job.catch(() => cache.delete(key));
      }
      return cache.get(key);
    },
    /** Forget everything (a different parts library). */
    reset() {
      cache = new Map();
    },
    get size() { return cache.size; },
  };
}
