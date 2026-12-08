# Studbench: notes for Claude Code

- Static app in `public/` (ES modules, no build step); three.js r187 vendored in
  `public/vendor/three/` (update only with `sh tools/vendor-three.sh <version>`, keep it equal to
  Studstash's). Never load anything from a CDN.
- The LDraw parts library (CC BY 4.0) is never committed or put into the image. Tests use small
  hand-written `.dat` fixtures.
- Checks: `npm run lint` locally. Do not run the test suites locally: push and let CI run
  `npm test` (unit + Playwright + c8 gate) and `tools/container-smoke.sh`.
- Gate: 95 % lines per file in `public/js/` (unit and browser coverage merged by c8). Every feature
  gets a Playwright test; axe clean in light and dark, desktop and phone.
- `config.json` keys live in `public/js/config.js` (`DEFAULTS`), `docker/config.default.json`,
  `docker/entrypoint.sh` (env mapping) and the README settings table: change all four together.
- Look and words: `docs/BRANDING.md`, `docs/UX.md` (shared with Studstash). Independence disclaimer
  in README, footer and BRANDING.md.
- Separate project from Studstash: exchange only through files; never edit Studstash's repository.
- Work: issue first, label `in progress`, PR "Closes #N", CHANGELOG line, squash-merge when green.
- No private data (names, places, own models or files) in code, fixtures, screenshots or commits.
