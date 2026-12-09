# 0008. A public service mode: a second image without CGI, everything in the browser, the library from a read-only volume

Date: 2026-12-08 · Status: accepted (limits [ADR 0002](0002-ldraw-download-cgi.md), [ADR 0004](0004-shared-model-folder.md) and [ADR 0005](0005-kids-pin.md) to the home mode)

## Context

Philipp considers running Studbench as a public service (#111). The home image trusts the network: anyone
who reaches the port may write the shared folder or start a library download. On the internet that is not
acceptable, and nothing about visitors should be stored. Options: a flag in the home image that turns the
scripts off; or an image that does not contain them.

## Decision

* `mode` in `config.json` (`home` default, `service`; `STUDBENCH_MODE`). In service mode the page forces
  `sharedModels` off, drops `studstashUrl` and the kids PIN, makes no request to `/api/`, hides the download
  button and shows the service texts (`data-only` attributes, `mode.js`).
* A second image target, `docker build --target service`, published with the suffix `-service`: lighttpd
  without `mod_cgi`, no scripts, GET/HEAD/OPTIONS only, no access log, a strict Content-Security-Policy
  header, and an entrypoint that writes only `config.json` and a health file into `/tmp`. It runs with
  `--read-only`, a tmpfs for `/tmp`, no capabilities. Defence in depth: the image physically cannot write,
  whatever the flag says. The home image honours `STUDBENCH_MODE=service` too (scripts refuse), but is not
  the recommended public image.
* The parts library is not downloaded by the running service. `tools/studbench-ldraw.sh` (also in the image as
  `studbench-ldraw`) fills a folder outside it, as a host script, a one-shot container or a compose init
  service; the service mounts the result read-only and serves `/ldraw/` from `current/`. The folder holds
  `releases/<time>/` and a `current` link, so a refresh switches atomically and a failed run keeps the library
  in use. The script is idempotent and polite to LDraw.org (ETag or Last-Modified, at most one fetch per day,
  one request at a time, a project User-Agent). Visitors may still open `complete.zip` themselves.
* **Kids PIN: none in service mode.** A PIN checked in the browser is bypassed by anyone who opens the developer tools or
  clears site data, and it would need `crypto.subtle`, which does not exist on plain http. A false lock is worse than
  none, so kids mode there is a profile and a simplified surface, and the About panel says so. A PIN needs a server
  (home mode).
* No user API keys are stored on the server; the page's Content-Security-Policy (`connect-src 'self'`) keeps it from
  contacting Rebrickable or anyone else, and the part-number table ships with the app (ID-MAPPING.md).
* The UI says what is stored where (About panel, gallery hint, library panel) and the privacy facts: no accounts,
  cookies, analytics or uploads; the server does not log what people build.

## Consequences

* Two images to publish and test (a second smoke test, a second tag set); the sources are the same.
* Visitors lose cross-device sync and the PIN; they keep file import/export and browser storage. Browser storage
  can be cleared by the browser, hence the "save as file" wording.
* The operator must run the library step once (and now and then). Without it the page offers `complete.zip` only.
* The service image includes `curl` and `unzip` for the one-shot script; neither is reachable from the web.
