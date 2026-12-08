// Nicer rendering (#48): soft shadows from the sun and environment lighting (soft light from all
// sides, from a small procedural "room" turned into an environment map), switched on by default
// and off with one checkbox. Very large models lose the shadows by themselves, because a second
// pass over thousands of parts costs more than a phone can spare; the environment light is cheap
// and stays. Screen-space ambient occlusion is not offered: it needs post-processing passes that
// cost too much on the devices Studbench is meant for.
const KEY = 'studbench.nicer';
export const MAX_SHADOW_PARTS = 3000;

/** What to draw: { shadows, environment, mapSize } for the setting, the number of parts and the device. */
export function qualityFor({ enabled = true, parts = 0, phone = false } = {}) {
  if (!enabled) return { shadows: false, environment: false, mapSize: 0 };
  return { shadows: parts <= MAX_SHADOW_PARTS, environment: true, mapSize: phone ? 512 : 1024 };
}

/** The saved choice; on unless it was switched off. */
export function readNicer(storage) {
  try {
    return storage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeNicer(storage, on) {
  try {
    storage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the choice lasts until the page is closed
  }
}

/** A soft studio environment map: a sky-to-ground gradient and a few bright panels. */
export function createEnvironment(THREE, renderer) {
  const room = new THREE.Scene();
  const sphere = new THREE.SphereGeometry(50, 24, 12);
  const colours = [];
  const top = new THREE.Color(0xdfe9f5);
  const bottom = new THREE.Color(0x77706a);
  const p = sphere.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const t = (p.getY(i) + 50) / 100;
    const c = bottom.clone().lerp(top, t);
    colours.push(c.r, c.g, c.b);
  }
  sphere.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  room.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (x, y, z, w, h, strength) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(strength, strength, strength), side: THREE.DoubleSide }));
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(0, 40, 0, 40, 40, 3); // the ceiling light
  panel(-40, 15, 20, 20, 30, 1.6);
  panel(40, 10, -25, 20, 30, 1.2);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(room, 0.04, 0.1, 100, { size: 64 }).texture;
  generator.dispose();
  return texture;
}
