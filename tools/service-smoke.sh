#!/bin/sh
# Smoke test of the public service image (ADR 0006): read-only root file system and library volume,
# no write endpoint, no CGI, strict headers, no request data in the log, and the one-shot
# studbench-ldraw filling the library volume from a stand-in for library.ldraw.org.
#   sh tools/service-smoke.sh [image]
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
image=${1:-studbench:service-smoke}
[ $# -gt 0 ] || docker build -q --target service -t "$image" "$root" >/dev/null
name=studbench-service-smoke-$$
work=$(mktemp -d)
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  [ -z "${www_pid:-}" ] || kill "$www_pid" 2>/dev/null || true
  # the library files belong to uid 1000 (the one-shot container wrote them): remove them as that user
  docker run --rm --user 1000 -v "$work/lib:/lib" --entrypoint sh "$image" -c 'rm -rf /lib/* /lib/.[!.]*' >/dev/null 2>&1 || true
  rm -rf "$work" 2>/dev/null || true
}
trap cleanup EXIT
fail() {
  echo "FAIL: $*"
  docker logs "$name" 2>&1 | tail -20
  exit 1
}
code_of() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

# the stand-in for library.ldraw.org (the fixture library as complete.zip)
mkdir -p "$work/www" "$work/lib"
python3 - "$root/tests/fixtures/ldraw" "$work/www/complete.zip" <<'PY'
import os, sys, zipfile
src, out = sys.argv[1:]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for base, _, files in os.walk(src):
        for f in files:
            path = os.path.join(base, f)
            z.write(path, 'ldraw/' + os.path.relpath(path, src))
PY
www_port=18767
python3 -m http.server "$www_port" --bind 0.0.0.0 --directory "$work/www" >/dev/null 2>&1 &
www_pid=$!
sleep 1
chmod 777 "$work/lib"

# the operator step: a one-shot container fills the library volume (uid 1000, only this folder writable)
docker run --rm --add-host=host.docker.internal:host-gateway -v "$work/lib:/data/ldraw" \
  -e STUDBENCH_LDRAW_SOURCE="http://host.docker.internal:$www_port/complete.zip" \
  "$image" studbench-ldraw /data/ldraw > "$work/oneshot.log" 2>&1 || { cat "$work/oneshot.log"; fail "one-shot studbench-ldraw"; }
grep -q 'done: the parts library is ready' "$work/oneshot.log" || fail "one-shot did not report the result"
docker run --rm --add-host=host.docker.internal:host-gateway -v "$work/lib:/data/ldraw" \
  -e STUDBENCH_LDRAW_SOURCE="http://host.docker.internal:$www_port/complete.zip" \
  "$image" studbench-ldraw /data/ldraw 2>&1 | grep -q 'up to date' || fail "second one-shot run is not a no-op"

# the service: read-only root, read-only library volume, no capabilities, only /tmp writable
docker run -d --name "$name" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -v "$work/lib:/data/ldraw:ro" -p 127.0.0.1::8080 --health-interval=1s "$image" >/dev/null
port=$(docker port "$name" 8080 | head -n 1 | sed 's/.*://')
url=http://127.0.0.1:$port
for _ in $(seq 1 50); do curl -fsS "$url/health" >/dev/null 2>&1 && break; sleep 0.2; done
for _ in $(seq 1 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] && break; sleep 1; done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] || fail "healthcheck"

curl -fsS "$url/" | grep -q '<title>Studbench</title>' || fail "page"
curl -fsS "$url/config.json" | grep -q '"mode": *"service"' || fail "config.json says service"
curl -fsS "$url/config.json" | grep -qi 'studstash\|pin\|shared' && fail "config.json carries more than the mode and the library URL"
curl -fsS "$url/ldraw/LDConfig.ldr" | grep -q '!COLOUR' || fail "library not served from the read-only volume"
curl -fsS "$url/ldraw/parts/3001.dat" | grep -q 'Brick' || fail "parts not served"
curl -fsS "$url/ldraw/studbench-parts.tsv" | grep -q '^3001.dat' || fail "palette list not served"
# whoever hands out the library hands out its licence texts, and About links them (#149)
for f in CAreadme.txt CAlicense.txt CAlicense4.txt; do
  [ "$(code_of "$url/ldraw/$f")" = 200 ] || fail "the licence text $f is not served with the library"
  curl -fsS "$url/ldraw/$f" | grep -q . || fail "the licence text $f is served empty"
  curl -fsS "$url/" | grep -q "href=\"ldraw/$f\"" || fail "About does not link ldraw/$f"
done
[ "$(docker exec "$name" id -u)" = 1000 ] || fail "not running as uid 1000"
docker logs "$name" 2>&1 | grep -q 'public service' || fail "start message"
if docker logs "$name" 2>&1 | grep -i 'warning'; then fail "warning in the start log"; fi

# no write endpoint, no CGI
[ "$(code_of "$url/api/models?op=list&profile=main")" = 404 ] || fail "api/models exists"
[ "$(code_of "$url/api/ldraw-download")" = 404 ] || fail "api/ldraw-download exists"
[ "$(code_of "$url/api/ldraw-status")" = 404 ] || fail "api/ldraw-status exists"
[ "$(code_of "$url/api/kids-pin")" = 404 ] || fail "api/kids-pin exists"
for method in POST PUT DELETE PATCH; do
  c=$(code_of -X "$method" -H 'X-Studbench: models' -d '{}' "$url/api/models?op=put&profile=main&stem=a")
  [ "$c" = 403 ] || [ "$c" = 404 ] || [ "$c" = 405 ] || fail "$method answered $c"
  c=$(code_of -X "$method" -d '{}' "$url/ldraw/parts/evil.dat")
  [ "$c" = 403 ] || [ "$c" = 405 ] || fail "$method on the library answered $c"
done
docker exec "$name" test ! -e /usr/libexec/studbench || fail "CGI scripts are in the service image"
docker exec "$name" sh -c 'lighttpd -f /etc/lighttpd/studbench.conf -p' 2>&1 | grep -qi 'mod_cgi' && fail "mod_cgi is configured"

# the file systems cannot be written
docker exec "$name" sh -c 'touch /srv/studbench/x' 2>/dev/null && fail "the root file system is writable"
docker exec "$name" sh -c 'touch /data/ldraw/x' 2>/dev/null && fail "the library volume is writable"
docker exec "$name" sh -c 'touch /data/x' 2>/dev/null && fail "/data is writable"

# headers: a strict CSP without unsafe-inline, no framing, nothing cached about people
headers=$(curl -fsSI "$url/")
echo "$headers" | grep -qi "^content-security-policy: default-src 'self'; script-src 'self'; style-src 'self'" || fail "Content-Security-Policy"
echo "$headers" | grep -qi "unsafe-inline" && fail "unsafe-inline in the CSP"
echo "$headers" | grep -qi "frame-ancestors 'none'" || fail "frame-ancestors"
echo "$headers" | grep -qi '^x-content-type-options: nosniff' || fail "nosniff"
echo "$headers" | grep -qi '^referrer-policy: no-referrer' || fail "referrer policy"
code=$(code_of --path-as-is "$url/../../etc/passwd")
[ "$code" != 200 ] || fail "path traversal answered 200"

# nothing about visitors in the log: a distinctive query string and path must not appear
curl -s -o /dev/null "$url/?secret-model-name=Red-house-1234" || true
curl -s -o /dev/null "$url/ldraw/parts/secret-part-9876.dat?user=anna" || true
sleep 1
docker logs "$name" 2>&1 | grep -q 'secret-\|Red-house-1234\|anna' && fail "request data in the container log"

echo "service smoke test passed"
