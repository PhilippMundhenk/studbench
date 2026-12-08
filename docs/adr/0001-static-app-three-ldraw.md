# 0001. Studbench is a static app with three.js and LDrawLoader; the LDraw library comes on demand

Date: 2026-12-08 · Status: accepted

## Context

Studstash's proposal ([studstash#43](https://github.com/PhilippMundhenk/studstash/issues/43)) asks
for a 3D brick editor that is self-hosted, works offline, has no accounts, and talks to Studstash
only through files. Studstash already shows LDraw models with three.js r187 and LDrawLoader (MIT).
An editor is a large client-side program (3D, input, undo); a server adds little except files.
The LDraw parts library (CC BY 4.0, about 140 MB as `complete.zip`) is needed to draw any part, but
shipping it would make the image huge and tie releases to library updates. library.ldraw.org sends
no CORS headers, so a browser cannot download it directly.

## Decision

Studbench is a static web app: plain ES modules in `public/`, no build step, served by lighttpd in a
small Alpine container that runs as uid 1000. Rendering and loading use three.js and its
LDrawLoader, vendored at the same version as Studstash and never loaded from a CDN. Models are
LDraw files (`.ldr`, `.mpd`) and settings plain JSON (`config.json` with environment overrides).
The LDraw parts library is downloaded on demand by the user into the data volume (`/data/ldraw`,
served at `ldraw/`), either by the container on request or by opening a downloaded `complete.zip`
in the browser; it is never part of the image or the repository, and its licence is credited in
the app.

## Consequences

- The image is a few MB, has no server code to attack, and works on amd64, arm64 and arm/v7
  without compiling anything.
- Everything is testable in a browser with Playwright; coverage of the app's modules comes from
  V8 in the browser plus node:test for pure modules.
- Files written by LeoCAD, Studio or LDView open in Studbench and the other way round.
- Server-side features (shared models between devices, a library download button) need a small
  helper later; the ADR for the library download (#8) decides its form.
- Without the library the app can only show an empty scene; the first-run screen must explain the
  download clearly.
- three.js updates are manual (`tools/vendor-three.sh`) and kept in step with Studstash.
