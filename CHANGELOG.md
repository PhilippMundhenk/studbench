# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed
- Compact toolbar (#92): one row with the *File* and *Tools* menus and the build actions; the toolbar, the parts palette and the footer can be hidden (remembered per profile); full-screen building (button or `F`, with or without the browser's Fullscreen API) with the build buttons floating over the view; the footer's disclaimer and LDraw CC BY credit stay one click away in the About panel (ⓘ)
- Icons for every action (#100): Lucide (ISC) vendored as SVG, with names and tooltips; kids mode shows all its actions as big icons in their own colours, words only as tooltip and accessible name
- Profile in the bar (#104): the profile's picture (and its name outside kids mode) instead of "Building as …"; a tap opens a grid of the profiles' pictures to switch; the first profile is called *Family*

### Added
- Part search in six languages and kids mode's picture palette (#98): word tables (`public/i18n/parts/`, own translations; Hindi and Chinese machine-assisted, see docs/TRANSLATIONS.md) translate the common words of LDraw part names and the colour names; the palette shows the translated short name with the English name below; the search takes words of the interface language with plural endings, without accents or umlauts and Chinese without spaces, English always too; a translation coverage report in CI (not a gate). Kids mode opens with picture tiles of part groups (Favourites = the starter set, Bricks, Plates, Slopes, Wheels, Windows and doors, Figures, Technic …) holding most of the library, sub-groups for large groups, the common parts first, icon breadcrumbs, a magnifier for the search and colour swatches (#109's note); stickers, printed variants, huge plates and other systems are left out unless `kidsAllParts` (`STUDBENCH_KIDS_ALL_PARTS`) is on; grown-ups get the groups in *Category*; touch on phone and tablet
- Studstash by address (#97, ADR 0008): with `studstashUrl` set, *Used vs. owned* and *Only what we have* load the owned parts live from Studstash (refresh button, last loaded time, optional Studstash tag filter, mapped through the id map) and *Send to Studstash* posts the model's parts list as a MOC import (optional integration token, kept only in this browser); errors say in plain words what to change (Studstash unreachable, address not allowed, simple mode, old version); the file import and the CSV download stay as the fallback; the page's Content-Security-Policy names the Studstash origin (container entrypoint and `tools/serve.js`); tests run against a simulated Studstash; the whole integration is off without `studstashUrl` or in the service mode (#111)

### Fixed
- Selecting, deleting and editing parts by touch (#132): placing ends with a big ✓ *Done* button over the view (kids: a hand), a second tap on the active palette tile or `Esc`, one tap places one part; a tap selects, a finger only moves a part that is already selected (after 10 px), any other drag turns the view; a tap just beside a small part still finds it (24 px); a context bar next to the selection with *Turn*, *Delete*, *Copy*, *Paint*, *Select more* and *Done* (kids: icons only, 64 px, the bin red); long-press and *Select more* select several, with a box on empty space; a floating *Undo* after a delete; the selection outline is drawn over the parts and a short vibration confirms taps where the device can (off in the menu); touch-journey tests on phone, tablet and both foldable sizes, grown-up and kids mode
- Short and touch screens put the 3D view first (#131): on tablets, open foldables (889 × 560 in landscape), short screens and in kids mode the bar and the file actions share one row and the build buttons float over the bottom of the view, so the view covers about 60 % of the screen instead of a third to a half; the footer is the ⓘ button on touch and short screens and in kids mode (disclaimer and CC BY credit in About; a profile can still show it); kids mode shows the colours as a rail beside the part cards, so the cards show without scrolling, and the panels' buttons as icons (baseplate sizes as plates drawn to scale, step editing for grown-ups only); the layout guard checks both foldable sizes, that the view covers at least 55 % of every screen and that the first part card is visible; new screenshots of the foldable
- Final UI review for v0.3 (#101): on touch screens the build buttons wrap instead of scrolling out of sight, so *Add part* is always visible, and they sit in the page's flow (tablets: at the bottom; phones: under the file bar) instead of covering the palette; on phones panels are full-width sheets at the bottom of the view and the view's buttons a row, so the parts list stays free, and the footer is one line plus the licence; kids mode shows no model name, parts list, palette heading or count, and a one-line footer; the palette's count, missing pictures and list source are one short line; the profile in the bar is a picture with its name as tooltip; error messages show ⚠ instead of an English "Error:"; over plain http the menu says that offline use and installing need https; touch styles no longer depend on the English toolbar name; the demo library has the palette's list of parts and the missing demo parts, so the screenshots show no failed pictures; new screenshots of the tablet in landscape, the gallery, *Used vs. owned*, the PDF pages, the offline notice, the plain-http note and two error states; a per-screen layout guard (`tests/e2e/screens.spec.js`) checks phone, tablet (portrait and landscape) and desktop, normal and kids mode, axe in light and dark and plain http
- The turntable video test no longer fails now and then on a slow runner: the clip is decoded in a video element that is in the page, each picture is drawn only after the browser presented that frame (a blank draw is asked again), and the turn is compared over five moments (#125)
- Turntable video: the model now turns through the whole clip (fixed-rate capture with a time-based turn, exactly one turn) and the WebM file has its duration, so players show the right length; a CI test decodes the clip and checks its length and that the frames change (#110)
- CI: the browser tests run in 6 shards on their own runners, the V8 coverage and blob reports are merged in the gate job (same 95 % per-file gate), the screenshots run in their own parallel job, and npm and the Playwright browsers are cached (#115); the benchmark moved to its own workflow (main, nightly, by hand, rendering or model changes); pull requests build the image for amd64 only
- The container start no longer logs `unknown config-key: dir-listing.activate`; the smoke test fails on any warning in the start log and checks that directories are not listed (#94)
- The parts library download writes plain-words lines to the container log: start with the source, size, progress every 10 %, check, unpack, the result with library version and part count, or the error and what to do; a start with the library already present reports its version and part count instead of downloading; the smoke test checks the lines (#93)
- No browser dialogs any more (#109): questions use the app's own dialog (✓ / ✗, a picture of the model, a text field for names); kids mode deletes parts without a question (the part puffs away, Undo pulses) and asks only before what cannot be undone, with big ✓ / ✗ and a picture; the browser tests fail on any native dialog
- README: the icon sits centred above the title, no longer crossed by the heading line (#88)
- Over plain http on the home network (not a secure context) the server's parts library now loads: the library version is a cyrb53 hash instead of `crypto.subtle` SHA-256; library errors are shown in the panel with the HTTP status instead of being swallowed; an e2e test runs on an insecure origin and the container smoke test opens the page with the downloaded library and places a part (#95)
- `tools/update-id-map.mjs` no longer pages through all Rebrickable parts via the API: colours come from the CSV download, differing part numbers are looked up only for the needed parts (`--model`, `--parts`), batched with `part_nums=`, one request per second, honouring 429, cached locally; rules in docs/ID-MAPPING.md and docs/SOURCES.md (#85)
- Documentation screenshots: the demo parts' studs are round (#81)
- The autosave publishes its state (`data-autosave` on the page: pending, saved) and the flaky used-owned test waits for it instead of reloading early (#64)
- Palette cards show a neutral placeholder while the picture is drawn (and when a part has none), cards carry `data-preview`, and the screenshot script waits until none is still drawing (#62)

### Added
- The palette says why part pictures are missing (#91): without a parts library a note with a button to load it; a picture that cannot be drawn gets a mark on its card (reason as tooltip and screen-reader text) and a summary line in words; the reason is logged
- The palette lists every part of the loaded LDraw library (#90): an index made by the container when it unpacks the library (or from complete.zip in the browser), kept per library version, with LDraw's categories, full search and cards drawn page by page while scrolling (mouse and touch); the built-in common parts remain the list without a library, labelled; benchmark with 20,000 parts
- Baseplate per model (#96): size (presets or any even width and depth, 8 to 64 studs), colour (swatches, big in kids mode) or none; saved in the file as `0 !STUDBENCH BASEPLATE`, default from config.json (`STUDBENCH_BASEPLATE`, `STUDBENCH_BASEPLATE_COLOUR`); snapping's edge check, framing and shadows follow it; parts off the plate are flagged, never deleted; a real LDraw baseplate can be placed as a part
- Public service mode (#111, ADR 0008, docs/SERVICE.md): `STUDBENCH_MODE=service` and a separate `-service` image (`docker build --target service`) without CGI or write endpoints, GET/HEAD only, no access log, strict CSP header, read-only root file system; models, profiles and kids mode stay in the browser and in saved files (no kids PIN: it would protect nothing in a browser), no Studstash URL, no runtime library download; the library comes from a read-only volume filled by `tools/studbench-ldraw.sh` (host, one-shot container or compose init service; idempotent, atomic switch, polite to LDraw.org); About panel and "what is stored where" texts; `docker-compose.service.yml`; smoke test, script test and e2e tests for service mode
- Interface in six languages like Studstash (#99): English, German, Spanish, French, Hindi and Chinese in per-area files (`public/i18n/<language>/<area>.json`), the browser's language by default, *Language* in the menu per profile, numbers in the language's format; `tools/check-i18n.mjs` (in `npm run lint` and CI) checks that every key is in every language with the same placeholders and links. Part and colour names stay English for now (#98)
- Turntable (#48): Spin turns the view around the model; Save video records one turn (4 or 8 seconds) as a WebM (or MP4) file with the browser's own recorder, no library. Nicer rendering: soft shadows from the sun and environment light from a small procedural room, on by default, one checkbox in the menu switches them off, and very large models (over 3,000 parts) lose the shadows by themselves; screen-space ambient occlusion is not offered (see docs/DESIGN.md)
- Optional PIN for kids mode (#83): `kids.pin` in `/data/config.json` or `STUDBENCH_KIDS_PIN` (wins); asked when leaving kids mode, removing a profile, and from a kids profile when switching to a grown-up profile or adding one; checked by the server (`api/kids-pin`, salted hash only, delay after repeated wrong tries) and enforced for grown-up changes of the shared folder's profile list; the page and the log never see the PIN (ADR 0005)
- Import of models exported from BrickLink Studio or LEGO Digital Designer through their LDraw export (#47): UTF-16 files, direct and custom colours mapped to the nearest LDraw colour, Studio's extra META lines and decimal commas tolerated, unknown parts named in plain words with a note that these programs have parts of their own; Studio's .io and Digital Designer's .lxf are never read or written, the page explains how to export LDraw instead
- Shared model folder (#46): models, thumbnails and profiles are plain files in `/data/models`, written through one validated CGI script (`api/models`, ADR 0004) with atomic writes, size limits and simple locks ("being edited on another device", takeover after a timeout); browser models move in on first use without loss, browser storage stays the offline fallback; `STUDBENCH_SHARED_MODELS=off` turns it off
- Building instructions (#44): steps from the build order (a new step per level, at most six parts), saved as LDraw `0 STEP` and read back (also from other editors' files); a step view that shows the model after each step and lists the step's parts with pictures; split, merge and move steps (undoable); *Save as PDF* makes a booklet in the browser (cover, a page per step, parts list) with the vendored jsPDF (MIT)
- Connection-aware snapping (#45): Technic pins and axles snap into Technic holes (from the LDraw hole primitives and LDCad `SNAP_CYL` data where a part has them, else a documented table of common parts), Technic bricks onto pins, hinge tops onto hinge bases; the palette offers Technic bricks, plates with holes, pins, axles and the 1 x 2 hinge. Stud snapping is unchanged and still uses the spatial hash
- Model gallery: the models kept in this browser as cards with a thumbnail of the view (made when a model is kept); open (after a question), rename, copy and delete (with a question). Thumbnails belong to the profile and go with the model (#43)
- Offline use and installing (#42): a service worker keeps the app shell (network first, so you always get the newest files online) and the parts of the library you used, the page offers a new version with a Reload button, says when it is offline, and the web app manifest makes it installable
- Accessibility pass (#42): a skip link to the 3D view, the view is a focusable, named region that describes its keys, controls announce their shortcuts (`aria-keyshortcuts`), Escape closes the panel that has the focus, a visible focus ring everywhere; axe clean in light and dark
- Kids mode and local profiles: a profile per child (no accounts) keeps its own current model and kept models in this browser; kids mode shows a starter palette (8 parts, 6 colours), snaps a part to the nearest place that fits, uses big buttons, hides the advanced tools and asks before deleting a part, removing a profile or replacing the model with a file (#37)
- Stability check: *Check stability* lists floating parts and joints held by a single stud in plain
  words, frames them in the view (red, amber), selects a part from the list and follows changes (#40)
- Large models: parts drawn as instances per part and colour (one draw for all copies, edges
  included), the parts library kept in the browser (IndexedDB) so a page opened again fetches no
  parts, a spatial hash for collisions and snapping, and a 5,000-part benchmark in CI (ADR 0003) (#41)
- Only what we have: with a Studstash export imported, the palette can be limited to the parts you own, each card says how many are left in the chosen colour, placing stops at zero, and a part with none left in the chosen colour takes the nearest colour you own. Used vs. owned proposes colour substitutes for missing parts and applies them in undoable steps; what has no substitute stays on the exportable missing list (#39)
- The camera frames the model when a model is opened and on Reset view (`Home`); an empty model
  keeps the view of the whole baseplate (#63)
- Groups and submodels, several parts at once: `Shift`+click and `Shift`+drag (box) select several
  parts, a click on a grouped part selects its group; move, turn, mirror (`M`), delete, copy and paste
  (`Ctrl+C`, `Ctrl+V`, next to the originals) act on the selection as one undo step; *Group* /
  *Ungroup* (`Ctrl+G`, `Ctrl+Shift+G`) are saved as LDraw submodels in `.mpd` files and read back (#38)
- Touch controls: a finger places a part (it shows above the finger and is put down when the finger
  lifts), drags a part, pinch zooms, two fingers orbit; on touch screens the build buttons are big
  (at least 52 px) and sit at the bottom of the screen (#15)
- Undo and redo of placing, moving, turning, colour changes and deleting, on the model's change events:
  buttons, `Ctrl+Z`, `Ctrl+Shift+Z` / `Ctrl+Y`, a history of the last 200 steps, emptied by New and by
  loading a file (#12)
- Save the view as a PNG: 1x or 2x, plain or transparent background, without the selection frame (#35)
- Parts palette with search (all words, any order, name or number), category and colour, pictures
  rendered from the parts library and cached, last used parts first; picking a part starts placing
  it. Documentation screenshots now show a demo model built from hand-written demo parts (#9)
- Used vs. owned: import a Studstash parts export (mapped through the id table) and see per part and colour how many the model uses, owns and misses, with a total; the missing list is exported as Rebrickable CSV (#36)
- "Export parts list for Studstash" in the file bar: the model's parts as Rebrickable CSV through the id mapping; parts and colours that cannot be mapped are listed in plain words (#14)
- Save and load models as `.ldr` / `.mpd` (picker, drag and drop, tolerant reading, a report of what was left out), the current model kept across reloads and a list of models kept in the browser (#11)
- LDraw to Rebrickable part and colour id mapping (both ways), shipped colour table and refresh tool (#32)
- Owned-parts reader for Studstash parts exports (Rebrickable CSV, BrickLink XML) with used vs. owned (#13)
- MOC parts list export as Rebrickable CSV for Studstash (#14)
- Repository layout, ESLint, gitleaks, dependabot and the first CI job (#1)
- Static app shell with an empty 3D scene (three.js r187 vendored), light and dark theme,
  `config.json` with defaults, unit and browser tests with 95 % line coverage per file (#2)
- Docker image (Alpine + lighttpd, uid 1000, healthcheck, `config.json` from `STUDBENCH_*`
  variables), container smoke test, release workflow for GHCR with semver tags (#3)
- Studbench's icon (an isometric brick on a plate), favicon, touch and manifest icons, social
  preview, and the branding guide (#4)
- User README with the independence disclaimer, SECURITY, CONTRIBUTING, CLAUDE.md,
  docs/DESIGN.md, docs/UX.md, docs/DEVELOPMENT.md and ADR 0001 (#5)
- Documentation screenshots (light and dark, desktop and phone) made in CI by
  `npm run screenshots` (#6)
- 3D scene with a 32 x 32 stud baseplate (instanced studs, light and dark colours), camera keys
  (arrows turn, Shift+arrows move, + and - zoom, Home resets), a Reset view button, and the LDraw
  coordinate module (#7)
- The LDraw parts library, two ways: a button makes the container download, check and unpack
  it into `/data/ldraw` with progress (two CGI shell scripts, ADR 0002; also
  `STUDBENCH_LDRAW_AUTO_DOWNLOAD`), or the user opens `complete.zip`, kept in the browser;
  LDrawLoader reads parts from either; CC BY 4.0 attribution in the footer (#8)
- Place, select, move (drag or arrows), turn (90°) and delete bricks and plates with stud snapping
  (20 LDU grid, plates 8 LDU), a green/red ghost while placing, no overlapping parts, Pointer
  Events for mouse and touch, a parts list as text, and the in-memory model (`model.js`) (#10)
