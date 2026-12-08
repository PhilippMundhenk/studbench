#!/bin/sh
# Container smoke test: start the image, check the page, the vendored three.js, config.json with an
# environment override, the first-start files in /data, non-root, the healthcheck, the parts
# library download with its errors, a read-only root.
#   sh tools/container-smoke.sh [image]
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
image=${1:-studbench:smoke}
[ $# -gt 0 ] || docker build -q -t "$image" "$root" >/dev/null
name=studbench-smoke-$$
work=$(mktemp -d)
cleanup() {
  docker rm -f "$name" "$name-ro" "$name-auto" >/dev/null 2>&1 || true
  [ -z "${www_pid:-}" ] || kill "$www_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
fail() {
  echo "FAIL: $*"
  docker logs "$name" 2>&1 | tail -20
  docker logs "$name-auto" 2>&1 | tail -20
  exit 1
}

wait_healthy() {
  for _ in $(seq 1 40); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1")" = healthy ] && return 0
    sleep 1
  done
  return 1
}

docker run -d --name "$name" -p 127.0.0.1::8080 --health-interval=1s \
  -e STUDBENCH_STUDSTASH_URL=http://studstash.example/ "$image" >/dev/null
port=$(docker port "$name" 8080 | head -n 1 | sed 's/.*://')
url=http://127.0.0.1:$port
for _ in $(seq 1 50); do curl -fsS "$url/health" >/dev/null 2>&1 && break; sleep 0.2; done

curl -fsS "$url/health" | grep -qx ok || fail "/health"
curl -fsS "$url/" | grep -q '<title>Studbench</title>' || fail "page"
curl -fsSI "$url/vendor/three/three.module.js" | grep -qi '^content-type: text/javascript' || fail "three.js type"
curl -fsS "$url/config.json" | grep -q '"studstashUrl": *"http://studstash.example/"' || fail "env override in config.json"
curl -fsS "$url/config.json" | grep -q '"ldrawLibraryUrl": *"ldraw/"' || fail "default in config.json"
curl -fsSI "$url/" | grep -qi '^x-content-type-options: nosniff' || fail "security headers"
code=$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "$url/../../etc/passwd")
[ "$code" != 200 ] || fail "path traversal answered 200"
docker exec "$name" test -f /data/config.json || fail "first start did not write /data/config.json"
docker exec "$name" test -d /data/ldraw || fail "first start did not create /data/ldraw"
[ "$(docker exec "$name" id -u)" = 1000 ] || fail "not running as uid 1000"
docker exec "$name" grep -q "MIT License" /usr/share/doc/studbench/LICENSE || fail "licence missing"
docker logs "$name" 2>&1 | grep -q "Studbench .* on port 8080" || fail "start message"
wait_healthy "$name" || fail "healthcheck"

# the parts library download (ADR 0002), from a stand-in for library.ldraw.org on the host that
# serves www/complete.zip: missing, cut off, not a library, then the fixture library
mkdir -p "$work/www"
python3 - "$root/tests/fixtures/ldraw" "$work/good.zip" "$work/other.zip" <<'PY'
import os, sys, zipfile
src, good, other = sys.argv[1:]
with zipfile.ZipFile(good, 'w', zipfile.ZIP_DEFLATED) as z:
    for base, _, files in os.walk(src):
        for f in files:
            path = os.path.join(base, f)
            z.write(path, 'ldraw/' + os.path.relpath(path, src))
with zipfile.ZipFile(other, 'w') as z:
    z.writestr('readme.txt', 'not a parts library')
PY
head -c 300 "$work/good.zip" > "$work/cut.zip"
www_port=18765
python3 -m http.server "$www_port" --bind 0.0.0.0 --directory "$work/www" >/dev/null 2>&1 &
www_pid=$!
docker run -d --name "$name-auto" -p 127.0.0.1::8080 --add-host=host.docker.internal:host-gateway \
  -e STUDBENCH_LDRAW_SOURCE="http://host.docker.internal:$www_port/complete.zip" "$image" >/dev/null
dl=http://127.0.0.1:$(docker port "$name-auto" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$dl/health" >/dev/null 2>&1 && break; sleep 0.2; done

download() { # expected final state, a text the status must contain
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -d '' -H 'X-Studbench: download' "$dl/api/ldraw-download")
  [ "$code" = 202 ] || fail "download start answered $code"
  for _ in $(seq 1 100); do
    s=$(curl -fsS "$dl/api/ldraw-status")
    case $s in *'"state":"done"'*|*'"state":"error"'*) break ;; esac
    sleep 0.2
  done
  echo "$s" | grep -q "\"state\":\"$1\"" || fail "download: expected $1, got $s"
  echo "$s" | grep -q "$2" || fail "download: expected '$2' in $s"
}

curl -fsS "$dl/api/ldraw-status" | grep -q '"state":"idle"' || fail "status before any download"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$dl/api/ldraw-download")" = 405 ] || fail "GET must not start a download"
code=$(curl -s -o "$work/body" -w '%{http_code}' -X POST -d '' "$dl/api/ldraw-download")
[ "$code" = 403 ] || fail "POST without the header answered $code: $(cat "$work/body")"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$dl/api/other")" = 404 ] || fail "only the two API scripts exist"
download error "download failed"
cp "$work/cut.zip" "$work/www/complete.zip"
download error "not a complete ZIP"
cp "$work/other.zip" "$work/www/complete.zip"
download error "not the LDraw parts library"
cp "$work/good.zip" "$work/www/complete.zip"
download "done" "ready"
curl -fsS "$dl/ldraw/LDConfig.ldr" | grep -q '!COLOUR' || fail "LDConfig.ldr not served after the download"
curl -fsS "$dl/ldraw/parts/3001.dat" | grep -q 'Brick' || fail "parts not served after the download"
[ "$(docker exec "$name-auto" stat -c %u /data/ldraw/parts/3001.dat)" = 1000 ] || fail "library not owned by uid 1000"
docker exec "$name-auto" test ! -e /data/.ldraw-download/lock || fail "lock left behind"
docker exec "$name-auto" test ! -e /data/.ldraw-download/complete.zip.part || fail "zip left behind"
code=$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "$dl/ldraw/../.ldraw-download/status.json")
[ "$code" != 200 ] || fail "the download folder is served"
docker exec "$name-auto" mkdir /data/.ldraw-download/lock
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -d '' -H 'X-Studbench: download' "$dl/api/ldraw-download")" = 409 ] \
  || fail "a second download while one runs"
# a restart clears an interrupted download
docker restart "$name-auto" >/dev/null
dl=http://127.0.0.1:$(docker port "$name-auto" 8080 | head -n 1 | sed 's/.*://') # a new port after a restart
for _ in $(seq 1 50); do curl -fsS "$dl/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$dl/api/ldraw-status" | grep -q 'interrupted' || fail "interrupted download not reported after a restart"
docker rm -f "$name-auto" >/dev/null

# STUDBENCH_LDRAW_AUTO_DOWNLOAD=true fetches the library at the first start
docker run -d --name "$name-auto" -p 127.0.0.1::8080 --add-host=host.docker.internal:host-gateway \
  -e STUDBENCH_LDRAW_AUTO_DOWNLOAD=true \
  -e STUDBENCH_LDRAW_SOURCE="http://host.docker.internal:$www_port/complete.zip" "$image" >/dev/null
dl=http://127.0.0.1:$(docker port "$name-auto" 8080 | head -n 1 | sed 's/.*://')
ok=
for _ in $(seq 1 100); do curl -fsS "$dl/ldraw/LDConfig.ldr" >/dev/null 2>&1 && { ok=1; break; }; sleep 0.2; done
[ -n "$ok" ] || fail "automatic download at the first start"

# a read-only root file system with only /tmp writable, no data volume written
docker run -d --name "$name-ro" --read-only --tmpfs /tmp --health-interval=1s \
  -e STUDBENCH_DATA=/nonexistent "$image" >/dev/null
wait_healthy "$name-ro" || { docker logs "$name-ro"; fail "read-only container not healthy"; }
docker logs "$name-ro" 2>&1 | grep -q "using the defaults" || fail "missing data folder not reported"

size=$(docker image inspect "$image" --format '{{.Size}}')
echo "image size: $((size / 1000000)) MB"
echo "container smoke test passed"
