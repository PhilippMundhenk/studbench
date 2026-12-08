# 0004. Models and profiles are files in the data folder, written through one CGI script with fixed operations and simple locks

Date: 2026-12-08 · Status: accepted (extends [ADR 0002](0002-ldraw-download-cgi.md))

## Context

Until now the container kept no models: they lived in each browser's storage, and a writable endpoint
without a login was ruled out. Philipp asked on #46 for a model folder on the home network, so that every
device sees the same models, and prefers plain files over browser storage. The trust model of a home
network is: whoever can reach the port may use the app (as with the parts library download, ADR 0002).

## Decision

One more CGI script, `api/models`, with seven fixed operations (`profiles` get and put, `list`, `get`,
`put`, `delete`, `lock`, `unlock`); no operation takes a path.

- **Files.** `/data/models/profiles.json` (id, name, kids mode), and per profile
  `/data/models/<profile>/<stem>.mpd` (LDraw text), `<stem>.png` (thumbnail), `<stem>.lock`, and a small
  `index.json` (stem, display name, revision, time, size). The display name can be any text; the
  file name stem is derived by the page (`Red house` becomes `Red-house`) and the server only accepts
  `[A-Za-z0-9][A-Za-z0-9._-]{0,59}`. Profile ids: `[A-Za-z0-9_-]{1,32}`.
- **Safe by construction.** Names are validated before any file is touched, bodies are JSON checked
  with `jq` (types, lengths, no control characters, thumbnail must be a small PNG data URL), writes go
  to a temporary file and are moved into place (atomic), and changes to one profile are serialised by a
  mutex directory (stale after 10 s). Limits: 2 MB per request, 200 models per profile, 20 profiles,
  500 MB in total (`STUDBENCH_MODELS_MAX_MB`). Every POST needs the header `X-Studbench: models`, which
  a cross-site form cannot send (and a cross-site `fetch` with it fails the CORS preflight).
- **Locks.** Opening or keeping a model writes `<stem>.lock` (owner = a random id per browser tab, a
  label, a time). The page renews it every third of the timeout while the model is open and releases it
  on New, on opening something else and when the page closes. Another owner gets `409`; a lock older than
  `STUDBENCH_LOCK_TIMEOUT` (default 120 s) is taken over, so a crashed tablet never blocks a model. The
  server also refuses `put` and `delete` by a non-owner of a live lock. Plain words in the page:
  "Red house is being edited on another device (since 14:05). You are working on a copy".
- **Browser storage stays.** The page reads and writes browser storage as before and a thin layer
  (`shared.js`) sends changes to the server in the background, pulls the server's state at the start,
  when a profile is chosen and on *Refresh*. If the server cannot be reached, changes wait in an
  outbox in the browser and go out later; the page says so. Nothing is lost on conflicts: a version
  that was refused because of a lock is kept as "... (this device)", and a model with the same name in
  both places but different content is kept as "... (from this browser)".
- **Migration.** The first time a browser meets the folder, every model it holds that the folder does
  not have is sent (nothing is deleted or overwritten); profiles are matched by name, ids that clash are
  renumbered together with their models. The model being worked on (the autosave) stays per browser.
- **Optional.** `STUDBENCH_SHARED_MODELS=off` (or `"sharedModels": false` in `/data/config.json`) turns the
  script off (`403`) and the page keeps everything in the browser. Default: on in the container, off for
  a plain static host (no script there; the page notices and stays local).

## Consequences

- Anyone who can reach the port can read, change and delete the shared models, or fill the folder up to
  the limit. There is no login (ADR 0002's reasoning applies, and #49 is the place for accounts).
  Administrators who do not want that turn it off or keep the port on a trusted network.
- Locks are advisory and only cover the time between opening a model and keeping it; there is no live
  co-editing (out of scope, #50). Last keep wins for unlocked models.
- Deleting a profile on one device does not delete its files (nothing is ever removed by accident).
- About 200 lines of shell, covered by the container smoke test (validation, limits, locks, takeover,
  off switch); the page side by unit tests with an in-memory stand-in and Playwright tests with two
  browser contexts.
