# Run as a public service

Studbench can run as a public website that keeps nothing about its visitors: no accounts, no files
on the server, no logs of what people build. This is the *service mode* ([ADR 0008](adr/0008-public-service-mode.md)).
The household setup (a shared model folder, the app's download button, a kids PIN, the Studstash link)
is the *home mode* and stays the default.

## What is stored where

| What | Home mode | Service mode |
| --- | --- | --- |
| Models, thumbnails, profiles | this browser, plus the shared folder `/data/models` | this browser only (IndexedDB and local storage) and files the person saves |
| Kids mode | a profile, optional PIN checked by the server | a profile; **no PIN** (a PIN in the browser would protect nothing) |
| Parts library | `/data/ldraw`, downloaded by the app, or `complete.zip` opened in the browser | a read-only volume the operator filled, or `complete.zip` opened in the browser |
| Studstash | optional link | none (no URL integration; parts lists are exchanged as files) |
| Server side | two or three CGI scripts, writes `/data` | static files only: no CGI, no `/api/`, GET and HEAD only, nothing written at run time |

The page says this in the About panel (the ⓘ button or the menu) and in the gallery ("Your models stay in this
browser. Save them as files to keep them"). Clearing the browser's site data deletes the models kept
there; saved files are the backup.

## The two images

* `ghcr.io/philippmundhenk/studbench:X.Y.Z` (home) and
* `ghcr.io/philippmundhenk/studbench:X.Y.Z-service` (also `:X.Y-service`, `:X-service`, `:latest-service`, `:edge-service`):
  built from the same sources, `docker build --target service .`. It has no CGI module and no scripts under
  `/api/`, so it *cannot* write, whatever is configured. It sets `STUDBENCH_MODE=service`, which the page
  reads from `config.json` (`"mode": "service"`).

`STUDBENCH_MODE=service` on the home image also works for the page, and refuses the scripts, but only the
`-service` image is physically stateless; use it for a public deployment.

## Start it

1. Fill the parts library once (the operator step, below).
2. Run the container read-only with the library mounted read-only. Ready-made: [`docker-compose.service.yml`](../docker-compose.service.yml).

```yaml
services:
  ldraw:                      # runs once and exits
    image: ghcr.io/philippmundhenk/studbench:latest-service
    command: ["studbench-ldraw", "/data/ldraw"]
    volumes: [ "ldraw:/data/ldraw" ]
    restart: "no"
  studbench:
    image: ghcr.io/philippmundhenk/studbench:latest-service
    depends_on:
      ldraw: { condition: service_completed_successfully }
    ports: [ "127.0.0.1:8080:8080" ]
    read_only: true
    tmpfs: [ /tmp ]
    cap_drop: [ ALL ]
    security_opt: [ "no-new-privileges:true" ]
    volumes: [ "ldraw:/data/ldraw:ro" ]
volumes:
  ldraw:
```

The container runs as uid 1000, needs no writable volume and only a tmpfs for lighttpd's pid file and
`config.json`. The only setting is `PORT` (and `STUDBENCH_LDRAW_LIBRARY_URL` if the library is served from
elsewhere).

## The parts library: `tools/studbench-ldraw.sh`

The service never downloads the library by itself. The script `tools/studbench-ldraw.sh TARGET-DIR`
(POSIX shell; needs `curl` or `wget`, and `unzip`) runs *outside* the service and is also installed in the
service image as `studbench-ldraw`. Three ways to use it:

1. **On the host** before `docker compose up` (and from cron for a monthly refresh):
   `sh tools/studbench-ldraw.sh /srv/studbench/ldraw`, then mount that folder read-only at `/data/ldraw`.
2. **As a one-shot container:**
   `docker run --rm -v ldraw:/data/ldraw ghcr.io/philippmundhenk/studbench:latest-service studbench-ldraw /data/ldraw`
3. **As a compose init service** (above): runs once, exits, and the service then mounts the same volume read-only.

What it does: it asks for the current version (ETag or Last-Modified), downloads `complete.zip` only when
it changed, checks the archive (size limit, complete ZIP, no unsafe names, really the parts library),
unpacks it into `TARGET-DIR/releases/<time>/` and switches `TARGET-DIR/current` to it. A failed run never
damages the library in use; the previous release is kept. `TARGET-DIR/VERSION` records date, ETag, library
update and part count. Options: `--force`, `--source URL`, `--max-bytes N`, `--min-hours N`. Exit codes:
0 done or current, 1 wrong use, 2 network, 3 bad or oversized file, 4 folder or disk, 5 tool missing.

Polite to LDraw.org: one request at a time, a User-Agent that names the project, no request at all within
24 hours of the last download (`--min-hours`), no download when nothing changed. Run it at most daily; monthly is plenty.
The library's parts are under CC BY 2.0 and CC BY 4.0 (per file), which allow handing it out as long as creators
and licences stay with the files. So the library is served exactly as unpacked; `studbench-ldraw` refuses an
archive without `CAreadme.txt`, `CAlicense.txt` and `CAlicense4.txt` (exit code 3) and the three texts are served
next to the parts (`ldraw/CAreadme.txt` and so on). About links them in service mode, the credit stays in the page
footer and About, and `tools/service-smoke.sh` checks that the texts are served and linked
([SOURCES.md](SOURCES.md#ldraw)).

## Privacy, logs and headers

* lighttpd has no access log. The error log goes to `docker logs` and holds no model or user data.
* No cookies, no analytics, no third-party requests: the Content-Security-Policy is `default-src 'self'`
  (no inline scripts, no `unsafe-inline`), sent as a header and in the page.
* Other headers: `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `frame-ancestors 'none'`, a restrictive `Permissions-Policy`.
* Any request other than GET, HEAD or OPTIONS answers 403; `/api/` does not exist (404).
* The page makes no request to the server's `/api/` in service mode; Rebrickable lookups stay off
  (the page may not connect anywhere else, and the part-number table ships with the app).
* A link `?open=<address>` (#146) opens a model only from the service's own address (which is https behind
  the proxy). Other addresses, also https ones, are refused with a plain-words note: the page promises not to
  connect anywhere else and its Content-Security-Policy (`connect-src 'self'`) would block them anyway; a
  Studstash at home is usually on plain http, which an https page may not load (mixed content). Save the model
  as a file and open it instead.

## Reverse proxy and HTTPS

Publish the port on localhost only and let a reverse proxy terminate TLS (installing the app and the
offline mode need HTTPS; everything else also works on plain http). Caddy:

```
studbench.example.org {
    reverse_proxy 127.0.0.1:8080
    log { output discard }
}
```

nginx: `proxy_pass http://127.0.0.1:8080;` with `access_log off;` for that server. Rate limiting is
the proxy's job; the files are static and cacheable (the library is large: let the proxy or a CDN cache `/ldraw/`).

## Tests

`tools/service-smoke.sh` (CI) starts the image with a read-only root, a read-only library volume and no
capabilities, fills the volume with the one-shot script from a stand-in for LDraw.org, and asserts: no
`/api/`, write methods refused, no CGI in the image, nothing writable, the headers, and no request data in
the log. `tests/ldraw-script.sh` runs the script against the stand-in: success, already current, a newer
library, a forced refresh, a cut-off and a wrong ZIP, no network. `tests/e2e/service.spec.js` drives the app
in service mode.
