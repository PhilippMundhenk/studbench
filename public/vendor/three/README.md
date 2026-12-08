# three.js (vendored)

[three.js](https://threejs.org/) r187 (npm package `three` 0.187.0, MIT, see `LICENSE`), the same
version as Studstash's 3D view. It draws the scene and loads LDraw parts, and is served from here,
never from a CDN, so Studbench works offline.

Files:

- `three.module.js`, `three.core.js` from `build/`, unchanged;
- `LDrawLoader.js` (`examples/jsm/loaders/`), `OrbitControls.js` (`examples/jsm/controls/`) and
  `LDrawConditionalLineMaterial.js` (`examples/jsm/materials/`). The only change: their
  `from 'three';` import reads `from './three.module.js';`, because the page has no import map
  (its Content-Security-Policy allows no inline script).

Update with `sh tools/vendor-three.sh <version>` (see `docs/DEVELOPMENT.md`).
