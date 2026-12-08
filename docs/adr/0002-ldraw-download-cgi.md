# 0002. The container downloads the parts library through two CGI shell scripts; the browser can open complete.zip instead

Date: 2026-12-08 · Status: accepted

## Context

The LDraw parts library (CC BY 4.0, about 140 MB as `complete.zip`) is never in the image or the
repository ([ADR 0001](0001-static-app-three-ldraw.md)). library.ldraw.org sends no CORS headers,
so the page cannot fetch it itself. Philipp decided on #8 that both ways are wanted: a button that
makes the container download the library into `/data/ldraw`, with progress and checks, and,
alternatively, opening a `complete.zip` downloaded by hand in the browser.

The image was static (lighttpd serving files). The download needs something on the server that
fetches a fixed URL, checks the archive and unpacks it. Options:

- a start-time switch only (`STUDBENCH_LDRAW_AUTO_DOWNLOAD`): no button, no progress in the app;
- a small web application (Node, Python, PHP): a runtime of 20 to 60 MB and its own update cycle;
- CGI scripts in lighttpd's `mod_cgi`, written in POSIX shell with tools Alpine already has
  (`curl`, `unzip`, `jq`).

## Decision

lighttpd runs two CGI shell scripts and nothing else under `/api/`:

- `POST api/ldraw-download` starts `studbench-ldraw-download` in the background and answers at
  once (`202`, `409` when one is already running). It takes no input: the source URL comes from the
  container's settings (`STUDBENCH_LDRAW_SOURCE`, default `complete.zip` on library.ldraw.org).
  It needs the header `X-Studbench: download`, which a cross-site form cannot send, and can be
  turned off with `STUDBENCH_LDRAW_DOWNLOAD=off`.
- `GET api/ldraw-status` returns the state as JSON (`idle`, `running`, `verifying`, `done`,
  `error`, with bytes, total and a message that says what to do).

The download script runs as uid 1000 like lighttpd, one at a time (a lock directory). It fetches
over HTTPS with `curl` (size limit, retries), checks the archive (`unzip -t`, only relative names
inside `ldraw/`, `LDConfig.ldr` and parts present), unpacks it next to the old library and swaps
the folders, so a failed download never leaves a half library. `STUDBENCH_LDRAW_AUTO_DOWNLOAD=true`
runs the same script at the first start.

In the browser, a `complete.zip` the user opens is checked the same way and kept whole as one Blob
in IndexedDB; a small ZIP reader (`zip.js`, `DecompressionStream`) unpacks single parts on demand.
`library.js` gives LDrawLoader one way to read files from either source; the server's library wins
when both exist. The CC BY 4.0 attribution is in the footer and on the first-run panel.

## Consequences

- The image grows by `curl` and `unzip` (about 1 MB) and keeps no language runtime. The only
  server-side code is about 100 lines of shell, covered by the container smoke test against a
  local stand-in for library.ldraw.org (missing file, cut-off archive, wrong archive, success,
  restart during a download, automatic download).
- Anyone who can reach the port can start a download of the fixed URL; this costs bandwidth and
  disk (up to about 600 MB while swapping), nothing else. Administrators who do not want that set
  `STUDBENCH_LDRAW_DOWNLOAD=off`.
- library.ldraw.org publishes no checksum for `complete.zip`, so verification means TLS, the ZIP's
  own CRCs and the expected content, not a signature.
- Without the container (the dev server, another static host) the button explains that the server
  cannot download, and opening `complete.zip` still works.
