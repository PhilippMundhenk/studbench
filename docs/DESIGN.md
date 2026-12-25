# Studbench: design

Status date: 2026-12-08. The foundation is in place (app shell, container, CI); the editor features
are tracked in the [epic](https://github.com/PhilippMundhenk/studbench/issues/16).

## Goal

A small, self-hosted, offline editor to build brick models in 3D in the browser, for children and
adults in one household. It should be good at the common case (bricks and plates on studs, colours,
undo, save) and produce standard LDraw files, rather than compete with LeoCAD or Studio on special
parts. It came out of Studstash's proposal
[studstash#43](https://github.com/PhilippMundhenk/studstash/issues/43).

## Architecture

```
 browser                                                    server (container)
 ┌──────────────────────────────────────────────┐          ┌──────────────────────────┐
 │ index.html, css/app.css                      │  static  │ lighttpd, uid 1000       │
 │ js/main.js ── config.js   (config.json)      │◀────────▶│ /srv/studbench = public/ │
 │           ├── theme.js    (light/dark)       │          │ /config.json  (generated)│
 │           ├── keys.js     (camera keys)      │          │ /ldraw/  = /data/ldraw/  │
 │           └── scene.js    (three.js r187,    │          │ /health                  │
 │                            OrbitControls,    │          │                          │
 │                            LDrawLoader)      │          │                          │
 │           coords.js  (LDraw units, axes)     │          │ /api/ldraw-download (CGI)│
 │           library-panel.js ── library.js     │          │ /api/ldraw-status   (CGI)│
 │             (first run)   ├── zip.js         │          │ studbench-ldraw-download │
 │                           └── store.js (IDB) │          │   (curl, unzip; ADR 0002)│
 │           editor.js ── model.js (the model)  │          │                          │
 │           (pointer,  ├── snap.js  (studs,    │          │                          │
 │            keys)     │       collisions)     │          │                          │
 │                      ├── palette.js (search) │
 │                      └── palette-panel.js,   │
 │                          preview.js (pictures)│          │                          │
 │ files.js ── ldraw-io.js, model-store.js      │          │                          │
 │ models: in the browser, saved as .ldr / .mpd │          └──────────────────────────┘
 └──────────────────────────────────────────────┘
```

- **Almost no server code.** Everything happens in the browser; the container serves files, plus
  two CGI shell scripts for the parts library download. This keeps the image small and the attack
  surface small ([ADR 0001](adr/0001-static-app-three-ldraw.md), [ADR 0002](adr/0002-ldraw-download-cgi.md)).
- **A shared model folder, optional.** Models, thumbnails and profiles are plain files under
  `/data/models` (`api/models`, ADR 0004); browser storage is the working copy and the offline
  fallback (`shared.js` syncs them), and a lock marks a model as being edited on another device.
- **Nicer rendering and the turntable.** Soft shadows (one directional light, PCF soft, redrawn only
  when the model changes) and environment light (a procedural room through `PMREMGenerator`), on by
  default, off with one checkbox; shadows drop out above 3,000 parts (`lighting.js`). Screen-space
  ambient occlusion would need post-processing passes and a second copy of the depth of every part,
  which phones cannot spare, so it is not offered. The turntable turns the camera around the model:
  *Spin* for looking, *Save video* records one turn with `MediaRecorder` from the canvas (WebM or MP4,
  whatever the browser has, in real time, `turntable.js`): no encoder library, no extra dependency.
  The canvas is captured at a fixed 30 frames per second while a loop turns the view by the time that
  has passed, so the clip always moves and makes exactly one turn; the WebM then gets the Duration
  MediaRecorder leaves out (`webm-duration.js`, #110).
- **three.js + LDrawLoader**, the same version as Studstash's 3D view, vendored, no CDN, no build
  step: plain ES modules with relative imports (no import map, because the CSP allows no inline
  script).
- **The LDraw parts library on demand.** About 140 MB, CC BY 2.0 and CC BY 4.0 (per part file), never in the image or repository.
  library.ldraw.org sends no CORS headers, so the browser cannot download it itself: the container
  fetches, checks and unpacks it into `/data/ldraw` on request (`api/ldraw-download`, progress from
  `api/ldraw-status`), or the user opens a downloaded `complete.zip`, which is kept whole in
  IndexedDB and read part by part (`zip.js`). `library.js` gives LDrawLoader one reader for both;
  the server's library wins ([ADR 0002](adr/0002-ldraw-download-cgi.md)).
- **Units.** LDraw units (LDU) throughout: stud pitch 20, plate 8, brick 24. LDraw's Y axis points
  down; the scene converts once at the model root (`coords.js`: three's point is (x, −y, −z)).
  The baseplate is 32 × 32 studs with its top face at y = 0; its studs are one instanced mesh.
  *Reset view* and opening a model frame the model's bounding sphere from the home direction
  (`framing.js`, a margin of 20 %, the narrower field of view on phones); an empty model shows the plate.
- **Palette** (#90). The list is the loaded library's index: the container writes
  `ldraw/studbench-parts.tsv` (file, description, `!CATEGORY`, `!LDRAW_ORG` type per file in `parts/`;
  `docker/ldraw-index.sh`) when it unpacks the library, and at start for a library without one; for a
  `complete.zip` in the browser the index is made from the ZIP once. The browser keeps it in IndexedDB per
  library version, `part-index.js` filters (aliases, physical colours, obsolete and moved parts, non-parts)
  and sorts it, and `palette.js` gives every part its name. `palette-panel.js` draws 60 cards at a time and the
  next 60 when a marker after the last card comes within 600 px of the visible list (IntersectionObserver), so
  pictures are drawn ahead. Without a library, or until the index is there, a built-in list of common parts
  is shown and labelled. `npm run bench` measures a synthetic index of 20,000 parts.
- **Part pictures** (#154). `preview.js` draws a part's picture (112 px, twice a tile's picture) with one
  shared renderer and scene, from the part loader's cached geometry. The palette asks only for the tiles
  within 300 px of the visible list (an IntersectionObserver per tile, with an AbortSignal); the newest
  request goes first, and a request whose tile scrolled away before its turn is dropped, so after a fast
  scroll the screen at the end is drawn, not the tiles passed. Until then a tile shows a brick silhouette
  (`data-preview="waiting"`, then `"drawing"`). A part is drawn once in White and tinted for every other
  colour on a 2D canvas (multiply, then the outline again); parts with faces in a fixed colour (prints,
  two-colour parts) and transparent, metallic, glowing or near-black colours (linear luminance below 0.03,
  where the tint would lose the edges) get their own picture. Pictures are PNG data URLs (the instructions
  and jsPDF take them as they are), kept in the IndexedDB database `studbench-pictures` per library version
  (`openPictureCache` in `part-cache.js`; keys `n part` for a neutral picture, `f part` for one with fixed
  colours, `colour part` for an own picture); a new version empties it, and without IndexedDB it lives in
  memory. IndexedDB works over plain http; no Cache Storage or service worker is involved. Up to three
  parts load at once (their files may come over the network), and each picture is drawn in its own task
  (`scheduler.yield` or `setTimeout` 0), so scrolling goes on between pictures. A worker with an
  OffscreenCanvas was left out: LDrawLoader and the library sources would have to move into the worker,
  and a 112 px picture costs a few ms. The warm-up (`pictureWarmup`: `kids` by default, `always`, `off`)
  queues the neutral pictures of the kids groups, their sub-groups' first parts, the recent and favourite
  parts and the first parts of every group; they are drawn one at a time only while nothing else is
  queued and the user is not building (no placing or dragging, no touch, key or wheel for 1.5 s).
  `tests/bench/pictures.bench.js` measures a generated group of 500 parts on a tablet in kids mode.
- **Editing.** `model.js` holds the model as a flat list of placed parts (`id`, `part`, `colour`,
  `position` in LDU on LDraw axes, `rotation` in quarter turns, optional `group` name) and reports every change
  (`add`, `update`, `remove`, `clear`, with the part before and after; changes made in one
  `model.batch()` carry the same batch id, so pasting or moving several parts is one undo step), which the scene, the parts
  list, saving (#11) and undo follow (`history.js` keeps the last 200 steps as before/after copies and
  applies them in reverse). `snap.js` is the rule set: a part's size comes from its
  bounding box (studs along X and Z, body height), centres snap to the 20 LDU stud grid (on a stud
  for odd sizes, between studs for even ones), a part stands on the surface under the pointer
  (baseplate or a part's top), and it may go there only inside the baseplate and without
  overlapping another part's box. `editor.js` turns Pointer Events and keys into these actions and
  shows a ghost, green where the part fits and red where not, with the reason as text.
- **Picking by shape** (#174). `pick()` casts the pointer's ray against the parts' triangles, not
  their boxes (a frame's box covers its door): `SpatialHash.alongRay` walks the grid cells the ray
  crosses (a cell around them for parts that stick out), the proxy box of each of those parts is the
  next filter, and only then the part's meshes (the instancer's template with the proxy's matrix)
  are tried, nearest box first, stopping once no box left can be nearer. A pick looks at a handful
  of parts, also in a 5,000-part model (the benchmark measures it).
- **Touch editing** (#132). `touch.js` (pure) holds the touch rules in one place: the tap slop, the
  long-press time, the hit tolerance (`ringPoints`: rays on rings out to 24 px when the ray misses,
  then `nearestWithin` on the screen boxes for a tiny part), the cycling of a second tap (`sameSpot`,
  `nextUnder`), what a press may do (`pressKind`: drag a selected part, draw a box, or turn the camera),
  what a tap does (`tapAction`) and where the context bar goes (`placeBar`). `context-bar.js` is the
  component for the floating bars inside the view (the context bar and the Done button while
  placing); `editor.js` keeps the mode (`state.mode`, shown as `data-edit-mode` on the view) and
  wires both; `haptics.js` gives the short vibration and its setting.
- **Connections** ([ADR 0006](adr/0006-connections.md)). `connections.js` (pure) gives a part its
  connectors (pin, axle, round or axle hole, hinge; male or female; centre and axis per stud length):
  from the LDraw file and its sub-parts (the hole primitives `connhole.dat`, `beamhole.dat`,
  `peghole.dat`, and LDCad `0 !LDCAD SNAP_CYL` lines) or, when a file has none, from a small table of
  common parts read from their LDraw files. The editor reads them once per part with the shape. While a
  part is placed or moved, the connectors of parts in nearby cells of the spatial hash that lie within
  16 LDU of the pointer's ray are tried first: the part is turned by quarter turns until the axes are
  parallel and moved so the connectors meet; it may overlap only the part it connects to. Otherwise the
  stud rules below apply unchanged.
- **Doors and windows in frames** (#153, ADR 0006). The table `PIVOTS` gives doors, window panes,
  shutters, sashes, glass and garage doors a "pivot" connector on their hinge line and their frames one
  per hinge side, with the direction into the opening and the side the door opens to. A door near a
  frame (within two studs of the hinge line) hangs in it, facing into it; without a frame it is red and
  cannot be placed. *Turn* swings a door in its frame (while placing, and a selected one): closed, 45°,
  90°, closed. A part may now carry `swing: 45` (another 45° about the vertical axis), written as its
  LDraw matrix and read back; hinged parts get their exact box (`sizeFromBox(…, { exact })`), since
  their origin is the hinge and not their middle.
- **Wheels** (#160). Wheel holder pins, notched hubs and axle holes come from the primitives
  (`wpin*`, `wpinhole`/`wpinhol2`, the axle hole surfaces); rims without a hub primitive, tyres and
  train wheels from tables. A tyre goes on a rim listed for it whose radius fits, at the rim's place and
  turn. `jointsOf` lists the parts held together by such connections; the stability check counts them
  like studs (never as a weak joint), and a connected part may overlap the part it connects to and
  what that part hangs on.
- **Baseplate** (#96). Each model has its plate (`baseplate.js`: even width and depth of 8 to 64 studs,
  an LDraw colour, or none), saved as `0 !STUDBENCH BASEPLATE [NONE] w d colour` and read back by
  `ldraw-io.js`; new models take `baseplate` / `baseplateColour` from config.json. `snap.js` checks the
  edge against it (without a plate, anywhere within 160 studs), `scene.js` rebuilds the plate and its
  instanced studs, widens the shadow box, frames an empty model on the plate, and keeps an invisible
  ground plane for the pointer (with a faint grid and the shadow when there is no plate).
  `baseplate-panel.js` is the panel; parts off a smaller plate are counted and can be selected.
- **Stability check.** `stability.js` (pure) builds the stud connections: a part is connected to
  the part under it when its bottom is that part's top and their footprints share studs (to the
  baseplate when its bottom is y = 0). Parts not reached from the baseplate float; a one-stud
  connection is weak when something would float without it (checked by leaving it out).
  `stability-panel.js` lists both in plain words and frames them in the view.
- **Building instructions** ([ADR 0005](adr/0005-steps-and-pdf.md)). A part may carry a step number;
  `steps.js` (pure) makes the steps: numbered parts by number, then the rest in automatic steps from
  the build order (a new step per level, at most six parts), and splits, merges and moves them.
  `instructions-panel.js` writes the steps into the model when it opens (one undo step) and shows one
  step at a time: later parts are hidden through the editor (as a dragged part is), the step's parts
  are framed, the panel lists them. `ldraw-io.js` writes `0 STEP` between steps (an `.mpd` also marks
  each block `0 !STUDBENCH STEP n`, because a group's parts sit in their own file) and reads `0 STEP` and
  `0 ROTSTEP` back. `instructions-pdf.js` lays out the booklet and draws it with jsPDF (MIT, vendored in
  `public/vendor/jspdf/`, loaded only for a PDF); the pictures are the view's capture per step.
- **Large models** ([ADR 0003](adr/0003-instancing-cache-spatial-hash.md)). Parts are drawn by
  `instances.js`: one `InstancedMesh` per piece of a part in a colour, edge and conditional lines as
  instanced `LineSegments`, so the draw calls grow with the kinds of parts, not their number. Each
  placed part has a light proxy (an empty group with an invisible box) for picking, the selection
  frame and bounds. The list, the frame and the picture are refreshed once per burst of changes.
  Collisions and snapping look only at the parts in nearby cells of `spatial.js` (80 LDU). The
  server's library files, and where a file is not, are kept in IndexedDB per library version
  (`part-cache.js`), so a page opened again fetches no parts. `npm run bench` measures a synthetic
  5,000-part model (CI job, numbers in the job summary).
- **Other people's models** (#149). `parseLdraw` returns `origin`: the file as it was read, with the header
  lines of its main file, its embedded `0 FILE` blocks, its author and licence. `files.js` keeps it for a model
  that was opened (not for one made here: our header, this author, no licence or history line) and passes it to
  `writeLdr` / `writeMpd`: an unchanged model is written exactly as it was read (`signature` compares parts,
  groups, steps, baseplate and name), a changed one keeps the header lines and the embedded files and gets one
  dated `0 !HISTORY` line; groups that came from a submodel go back below that submodel's own header. Every
  writer of a model (the page, the MCP server) uses this path. Rules and reasons: [SOURCES.md](SOURCES.md#ldraw).
- **Storage.** Models are LDraw text. `ldraw-io.js` writes `.ldr` (one model) and `.mpd` (the model as the
  main file of a multi-part document) with a title, `0 Name:`, `0 Author:`, the LDraw colour code and the
  rotation matrix per part, and reads files of other editors tolerantly (any line ending, BOM, META lines,
  `0 FILE` blocks whose sub-models are flattened). What cannot be placed (sub-parts, turns other than
  quarter turns around the vertical axis, direct colours, parts missing from the parts library) is listed
  after opening, never dropped silently. Groups are submodels: an `.mpd` writes each group as a `0 FILE`
  with its parts at their place in the model, referenced once from the main file without a move or
  turn; reading makes every submodel the main file refers to a group (nested ones belong to the outer
  group, one used twice becomes two groups). The browser keeps a model with groups as `.mpd` text. `files.js` does New, Open (picker and drag and drop), Save and the
  autosave. The current model and the list "Models in this browser" are LDraw text in the browser's
  `localStorage` (`model-store.js`), not in the container's data folder: ADR 0002 limits the server to
  two scripts with fixed input, and a writable endpoint without a login would let anyone on the network
  fill the data folder; the files on disk are the exchange format. Settings are `config.json` (defaults
  in `config.js`, generated by the container from `/data/config.json` and `STUDBENCH_*`).

- **Offline (#42).** `sw.js` keeps the app shell network first (newest files online, the last visit's
  copy offline) and the page asks it to keep every file it loaded, so no file list is maintained; library
  parts that were drawn are kept the same way. `/api/`, `/config.json` and `/health` are never cached. A new
  worker waits until the page's *Reload* button says so (`pwa.js`).

- **Languages (#99).** `i18n.js` holds the texts of the current language as one flat table from
  `public/i18n/<language>/<area>.json`; English is imported as JSON modules (so the modules that make
  messages work unchanged in node unit tests), another language is fetched once at start and every
  missing text falls back to English. The language is chosen before any text is shown (the profile's
  choice in `studbench.language`, else the browser's); a new choice reloads the page instead of
  re-rendering every module. `tools/check-i18n.mjs` keeps the six languages complete.
- **Page layout (#92, #100, #104).** `menus.js` turns the *File* and *Tools* lists into disclosure
  menus (in kids mode the CSS lays their items out in the bar instead) and passes the focus a panel
  gives back to an action in a closed menu on to the menu's button. `layout.js` hides and shows the
  toolbar, the palette and the footer (the `hidden` attribute plus `data-toolbar`, `data-palette`,
  `data-footer` on `<html>`, kept per profile under `studbench.layout`), opens the About panel and
  switches full screen: `data-fullscreen` hides the bars by CSS, and the Fullscreen API is asked as an
  extra where it exists, so the mode needs no secure context. Icons are Lucide SVGs used as CSS masks
  (`.icon[data-icon]`): no inline SVG, no script, the CSP stays `img-src 'self'`, and a button's
  colour is the icon's colour. Profile pictures (`avatarOf` in `profiles.js`) come from the profile's
  id, so nothing new is stored or synced.

## Data exchange with Studstash

Only through files; neither app calls the other.

| Direction | File | Use |
| --- | --- | --- |
| Studstash → Studbench | the house's parts list (Rebrickable CSV, BrickLink XML) | palette filter "parts I own", used vs. owned (#13) |
| Studbench → Studstash | the model's parts list (Rebrickable CSV) | Studstash's MOC import: "Build" and wanted lists (#14) |
| both | `.ldr` / `.mpd` | Studstash's 3D view and model upload |

Part numbers differ between LDraw, Rebrickable and BrickLink; a mapping table (shipped, refreshed on demand,
see [ID-MAPPING.md](ID-MAPPING.md)) is needed for both directions.

### Model parts (interface of the parts-list modules)

The editor's model module (#10) hands the parts-list modules plain data, so they need no DOM or scene:

```js
// ModelPart: one entry per part and colour (duplicates are summed by the receiver)
{ part: '3001', color: 4, count: 12 }   // part number (Rebrickable/BrickLink), Rebrickable colour id
```

- `public/js/owned-parts.js` (#13): `parseOwnedParts(text)` reads Studstash's Rebrickable CSV or BrickLink
  XML export; `ownedByPart(rows)` gives a `Map` part -> owned count (palette filter, `isOwned`);
  `usedVsOwned(owned, used)` takes `{part, count}` entries and returns `{part, used, owned, missing}`.
- `public/js/moc-export.js` (#14): `mocPartsCsv(parts)` writes `Part,Color,Quantity` (what Studstash's MOC
  import reads), `mocFileName(name)` the download name.
- The model module maps LDraw part ids and LDraw colour codes to these numbers (see the mapping table
  above) before calling; `public/js/id-map.js` does this, see [ID-MAPPING.md](ID-MAPPING.md); unknown ids are reported, not dropped.

## Public service

`mode: "service"` (ADR 0008, [SERVICE.md](SERVICE.md)): everything stays in the visitor's browser and in files they save; the
`-service` image has no CGI and no writable path, the parts library comes from a read-only volume filled by
`tools/studbench-ldraw.sh`. Home mode is unchanged.

## Decisions

See [adr/](adr/README.md).

## Open questions

- Connections need turns about other axes than the vertical one (a pin into a vertical hole of a
  beam lying on its side, a hinge swung open); the model keeps quarter turns about Y for now. The
  stability check counts studs only, so parts held by a pin alone are listed as floating.
- Phone and tablet: touch controls (#15) and whether the palette fits a 390 px screen.

## Build and test

No build step. `npm test` runs ESLint, node:test unit tests and Playwright browser tests; c8 merges
both coverages and gates every file at 95 % lines. CI also builds the image and runs
`tools/container-smoke.sh`. Details: [DEVELOPMENT.md](DEVELOPMENT.md).
