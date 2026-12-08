# Contributing

Bug reports, fixes and small focused features are welcome. Work is tracked in
[GitHub issues](https://github.com/PhilippMundhenk/studbench/issues); open one before a larger change.

## Setup and checks

Node 22 or newer. Details in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

    npm ci
    npx playwright install chromium
    npm run serve              # the app on http://127.0.0.1:8080/
    npm run lint
    npm test                   # lint, unit tests, browser tests, coverage gate
    sh tools/container-smoke.sh

Every file in `public/js/` must stay at or above 95 % line coverage (unit and browser tests
together); add tests with the code, not after. Every feature gets a browser test, and axe must stay
clean in light and dark.

## Pull requests

Branch off `main` (`feat/<issue>-<slug>`, `chore/...`, `docs/...`), open a PR; CI runs the lint, the
tests with the coverage gate, the container smoke test and the image build. Images are only
published from `main` (`:edge`) and from tags. Commit subjects reference the issue (`... (#12)`),
bodies say what and why. Add a line to `CHANGELOG.md` under *Unreleased*.

## Releases

Add a `## [X.Y.Z] - date` section to `CHANGELOG.md`, then `git tag vX.Y.Z && git push --tags`. The
release workflow builds the image tags `X.Y.Z`, `X.Y`, `X`, `latest` and a GitHub release with that
section.
