# Security

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private vulnerability
reporting on this repository ("Security" tab, "Report a vulnerability"). You should get a first
response within a week.

## Deployment notes

- Studbench is a static app: the server only hands out files. Models are kept in the browser and
  saved as files the user downloads; the server stores nothing a visitor sends.
- It has no login. Anyone who can reach the port can use it; keep it on your LAN or put it behind a
  reverse proxy with authentication and TLS.
- `data/config.json` is served to the browser as `config.json`: put no secrets into it.
- The container runs as uid 1000 and works with a read-only root file system (`read_only: true`
  plus a `tmpfs` on `/tmp`).
- The page allows scripts only from its own origin (Content-Security-Policy); three.js is bundled,
  nothing is loaded from a CDN.
