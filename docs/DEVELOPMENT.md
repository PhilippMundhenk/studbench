# Development

## Layout

| Path | What |
| --- | --- |
| `public/` | the app as served: `index.html`, `css/`, `js/` (own modules), `vendor/three/`, `icons/` |
| `tests/unit/` | node:test unit tests of the modules that run without a browser |
| `tests/e2e/` | Playwright browser tests; `fixtures.js` collects V8 coverage, runs axe and holds `atLeast` for every target-size check (kids 56 px, touch 48 px, with a 0.5 px tolerance for sub-pixel layout, #176) |
| `tools/serve.js` | static server for development, tests and screenshots (`/health` included) |
| `tools/container-smoke.sh` | builds/starts the image and checks it |
| `tools/studbench-mcp.js`, `tools/mcp/` | the MCP server (#147, [MCP.md](MCP.md)): it imports the app's modules from `public/js/`; `in-page.js` runs inside headless Chromium |
| `tests/mcp/` | the MCP protocol test: the server over stdio with the SDK client, real rendering and PDF (needs Chromium) |
| `tools/mcp-smoke.sh` | builds/starts the `-mcp` image and runs an MCP session over HTTP against it |
| `tools/vendor-three.sh` | vendors a three.js version into `public/vendor/three/` |
| `tools/vendor-jspdf.sh` | vendors a jsPDF version into `public/vendor/jspdf/` |
| `tools/vendor-lucide.sh` | vendors the Lucide icons in its list into `public/vendor/lucide/` |
| `docker/` | lighttpd config, entrypoint, default `config.json` |
| `docs/branding/` | icon source and `render-icons.mjs` |

## Running it

    npm ci
    npm run serve                       # http://127.0.0.1:8080/
    docker build -t studbench . && docker run --rm -p 8080:8080 studbench

## Checks

    npm run lint                        # ESLint and the interface texts (tools/check-i18n.mjs)
    npm run test:unit                   # node:test under c8
    npx playwright install chromium     # once
    npm run test:e2e                    # Playwright, headless Chromium with SwiftShader WebGL
    npm run coverage                    # merges both and applies the gate
    npm run bench                       # benchmarks: 5,000-part model, palette, part pictures (tests/bench; CI job)
    sh tools/container-smoke.sh         # needs Docker; SMOKE_BROWSER=1 also opens the page (Playwright)

`npm test` runs lint, unit, e2e and the gate in that order. The test suites run in CI on every pull
request; locally, lint is usually enough before pushing.

### Coverage

Every file in `public/js/` and the MCP server's (`tools/mcp/`, `tools/studbench-mcp.js`; the protocol test's child process reports through `NODE_V8_COVERAGE`) needs 95 % lines (and 90 % functions, 85 % branches), per file
(`.c8rc.json`). Unit tests write V8 coverage to `coverage/v8` through c8; the browser fixture
(`tests/e2e/fixtures.js`) takes `page.coverage` snapshots before every navigation, maps the served
URLs back to `public/js/...` and writes them to the same folder, so one `c8 report` covers both.
Vendored code is excluded. The report is in the `test-reports` CI artifact (`coverage/js/`).

Measured on 2026-12-08: 100 % lines in all four modules (`config.js`, `main.js`, `scene.js`,
`theme.js`).

### Browser tests

- WebGL runs on SwiftShader (`--use-angle=swiftshader --enable-unsafe-swiftshader`), so tests and
  screenshots are the same on every machine.
- `window.studbench` exposes the scene, camera, renderer and config for assertions; `data-ready` on
  `<html>` says when the app has started.
- Service workers are blocked in the browser tests (`serviceWorkers: 'block'`), because `page.route()` does
  not see requests a worker handles; `tests/e2e/pwa.spec.js` allows them.
- Every page error fails the test (fixture), and `axe(page)` must find nothing.

## The snap test matrix (#201)

Every kind of connection has rows in one table, `tests/unit/snap-matrix.js` (the rows per family are in
`tests/unit/snap-rows/`). The runner checks each row for: fits (exact place and turn), what does not fit,
the snap range, Turn, the stability check, the LDraw round trip and undo/redo, and some rows for several
connections at once. Each family has its test file, `tests/unit/snap-<family>.test.js`, and one mouse and
one touch scenario in `tests/e2e/snap-families.spec.js`. A new family goes into `FAMILIES` in
`connections.js`, gets rows, and `node tools/connections-doc.mjs` writes `docs/CONNECTIONS.md` again;
`tests/unit/snap-coverage.test.js` fails when a family has no rows or the doc is not current.

The weekly job `.github/workflows/library-check.yml` reads the official library (downloaded at most once a
week, cached) with `tools/library-check.mjs` and keeps one issue "Parts without connections" up to date. It
never fails the build.

## CI

- `ci.yml` (pull requests, and called by `release.yml` on main and tags): lint (ESLint, shellcheck),
  browser tests in 6 shards and a gate job (unit tests, merged coverage, 95 % per file), screenshots,
  container build + smoke test + compose check, the service image smoke test (`tools/service-smoke.sh`) and
  `tests/ldraw-script.sh`. The benchmarks (5,000-part model, palette, part pictures) are `bench.yml`: on main,
  nightly, by hand and on pull requests that touch rendering, model or palette code; the numbers are in the job summary.
- `release.yml`: on main the image `:edge`; on `v*` tags `:X.Y.Z`, `:X.Y`, `:X`, `:latest` and a
  GitHub release with the CHANGELOG section. Platforms amd64, arm64, arm/v7.
- `secret-scan.yml`: gitleaks on every PR and weekly over the full history.
- Dependabot: actions, npm, Docker, weekly.

Logs of a failed job: `gh api --allow-escape-sequences repos/PhilippMundhenk/studbench/actions/jobs/<id>/logs`.

## Interface texts

Every text a user sees comes from `public/i18n/<language>/<area>.json` (areas: `core`, `build`,
`files`, `palette`, `tools`; languages: en, de, es, fr, hi, zh). The page marks its texts with
`data-i18n="key"`, `data-i18n-html="key"` (texts with links, keys ending in `_html`) and
`data-i18n-attr="aria-label:key title:key"`; modules call `t('module.key', { name })` from
`js/i18n.js`, only when the text is needed (never at module load). A new text goes into the English
file of its area and into the five others in the same change: `node tools/check-i18n.mjs` (part of
`npm run lint` and CI) fails on a missing, extra or duplicate key, other `{placeholders}` or other
links than in English, and on a key the page or a module uses that English does not have. Keys:
`page.<words>` for the page, `<module>.<name>` for modules, `_one`/`_other` for plurals. Hindi and
Chinese texts were written with machine help and want a review by a native speaker.

Part and colour names (#98) have their own word tables, `public/i18n/parts/<language>.json`, used by
`js/part-names.js` for the palette's names and the search; `check-i18n.mjs` checks them too, and
`node tools/part-names-report.mjs` reports how many part names they translate fully (CI job summary).
How they work and where the words come from: [TRANSLATIONS.md](TRANSLATIONS.md).

## Updating three.js

Keep the version equal to Studstash's 3D view.

    sh tools/vendor-three.sh 0.188.0

Then update the version in `public/vendor/three/README.md` and `docs/DESIGN.md`, and let CI run the
browser tests.

## Updating jsPDF

jsPDF (MIT) makes the instructions PDF (#44). It is loaded only when a PDF is made.

    sh tools/vendor-jspdf.sh 4.2.1

Then update the version in `public/vendor/jspdf/README.md` and let CI run the browser tests.

## Releases

`public/sw.js` has a `VERSION` that must equal `package.json`'s version (a unit test checks it): a release
changes the worker, and browsers then show the "new version" notice.

See [CONTRIBUTING.md](../CONTRIBUTING.md#releases).
