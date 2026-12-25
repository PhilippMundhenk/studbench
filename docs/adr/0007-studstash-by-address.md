# 0007. Studstash by address

Date: 2026-12-08 · Status: accepted

## Context

Studstash and Studbench exchanged files only. #97 lets Studbench read the owned parts from Studstash and send a
model's parts list as a MOC, by address (Studstash ADR 0008 adds the endpoints, with CORS for exact origins and
a token for the import). Studbench is a static page; a public service mode (#111) must be able to switch the
integration off completely.

## Decision

- The browser talks to Studstash directly with `fetch` (no proxy, so the container stays static and stateless):
  `GET parts-export.php?format=json[&tag=]` and `POST parts-api.php?action=moc_import` (multipart, header
  `X-Studstash-Token`). The pure part is `public/js/studstash-client.js` (tested in node with a fake fetch); the
  page part is `studstash-live.js`.
- The owned parts go through the same path as the file import (`used-owned.js` `set`, the id map), so *Only what we have*
  follows without more code. They are kept in the browser like an imported file.
- The page's Content-Security-Policy is a `<meta>` tag and cannot be relaxed later, so the origin of `studstashUrl` is added
  to `connect-src` where the page is served: the container entrypoint writes a copy of `index.html` that lighttpd
  serves, `tools/serve.js` does the same for development and tests. Only a plain `http(s)://host[:port]` is taken over.
- Editing the address in the page (#185): `api/studstash-url` (same pattern as `api/models` and `api/kids-pin`) writes `studstashUrl`
  into the data folder's `config.json`, into the page's `config.json` and regenerates the served `index.html`, so the policy
  follows after a reload without a restart. The PIN (`kids.pin`) guards it; the environment variable locks it.
- The integration token is a secret of the person, not of the server: it is typed into the panel and kept in this browser's
  storage, never in `config.json` (which every page can read).
- Errors are `StudstashError`s with a kind and a message in plain words that says what to change.
- One switch: `studstashEnabled(config)` is false without `studstashUrl` or when `mode` is `service` (#111). Then
  `main.js` calls `initStudstashLive`, which returns at once: the box and the button stay hidden, nothing is requested.

## Consequences

- A page on `https` cannot call a Studstash on `http` (mixed content); the message says so.
- On a plain static host the CSP origin has to be added by hand (README).
- The tests run against `tests/helpers/studstash-sim.js`, which behaves like Studstash (CORS, preflight, token, refusals).
