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
  docker rm -f "$name" "$name-ro" "$name-auto" "$name-off" >/dev/null 2>&1 || true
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

# the shared model folder (ADR 0004): config, files in /data/models, locks, limits, validation
m=$url/api/models
mpost() { curl -s -X POST -H 'X-Studbench: models' -H 'Content-Type: application/json' -d "$2" "$m?$1"; }
code_of() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
curl -fsS "$url/config.json" | grep -q '"sharedModels": *true' || fail "sharedModels default in config.json"
docker exec "$name" test -d /data/models || fail "first start did not create /data/models"
curl -fsS "$m?op=profiles" | grep -q '"profiles":null' || fail "no profiles yet"
mpost "op=profiles" '{"profiles":[{"id":"main","name":"Grown-ups","kids":false}]}' | grep -q '"ok":true' || fail "profiles put"
mpost "op=put&profile=main&stem=Red-house" '{"name":"Red house","ldr":"0 Red house\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n","thumb":"data:image/png;base64,iVBORw0KGgo=","owner":"device-aaaa-1"}' \
  | grep -q '"rev":1' || fail "put a model"
docker exec "$name" test -f /data/models/main/Red-house.mpd || fail "model file not written"
docker exec "$name" test -f /data/models/main/Red-house.png || fail "thumbnail file not written"
curl -fsS "$m?op=list&profile=main" | grep -q '"name":"Red house"' || fail "list"
curl -fsS "$m?op=get&profile=main&stem=Red-house" | grep -q '3001.dat' || fail "get"
mpost "op=lock&profile=main&stem=Red-house" '{"owner":"device-aaaa-1","label":"phone"}' | grep -q '"ok":true' || fail "lock"
mpost "op=lock&profile=main&stem=Red-house" '{"owner":"device-bbbb-2","label":"tablet"}' | grep -q '"error":"locked"' || fail "lock held by another device"
mpost "op=put&profile=main&stem=Red-house" '{"name":"Red house","ldr":"0 other\n","owner":"device-bbbb-2"}' | grep -q '"error":"locked"' || fail "put on a locked model"
mpost "op=unlock&profile=main&stem=Red-house" '{"owner":"device-bbbb-2"}' >/dev/null
mpost "op=lock&profile=main&stem=Red-house" '{"owner":"device-bbbb-2","label":"tablet"}' | grep -q '"error":"locked"' || fail "unlock by a stranger released the lock"
mpost "op=unlock&profile=main&stem=Red-house" '{"owner":"device-aaaa-1"}' >/dev/null
mpost "op=lock&profile=main&stem=Red-house" '{"owner":"device-bbbb-2","label":"tablet"}' | grep -q '"ok":true' || fail "lock after unlock"
# a lock older than the timeout is taken over
docker exec "$name" sh -c 'echo "{\"owner\":\"device-aaaa-1\",\"label\":\"\",\"time\":1}" > /data/models/main/Red-house.lock'
mpost "op=lock&profile=main&stem=Red-house" '{"owner":"device-cccc-3","label":"laptop"}' | grep -q '"ok":true' || fail "takeover of an old lock"
# validation: names, sizes, method, header
[ "$(code_of -X POST -H 'X-Studbench: models' -d '{}' "$m?op=put&profile=main&stem=..%2Fx")" = 400 ] || fail "path in the model name"
[ "$(code_of -X POST -H 'X-Studbench: models' -d '{}' "$m?op=put&profile=../x&stem=a")" = 400 ] || fail "path in the profile"
[ "$(code_of -X POST -d '{}' "$m?op=put&profile=main&stem=a")" = 403 ] || fail "POST without the header"
[ "$(code_of "$m?op=put&profile=main&stem=a")" = 405 ] || fail "GET must not write"
[ "$(code_of -X POST -H 'X-Studbench: models' -d '{"name":"a","ldr":"x","owner":"short"}' "$m?op=put&profile=main&stem=a")" = 400 ] || fail "bad owner"
[ "$(code_of -X POST -H 'X-Studbench: models' -d '{"name":"a","ldr":"x","thumb":"data:text/html;base64,AAAA","owner":"device-aaaa-1"}' "$m?op=put&profile=main&stem=a")" = 400 ] || fail "bad thumbnail"
head -c 2100000 /dev/zero | tr '\0' 'a' > "$work/big"
[ "$(code_of -X POST -H 'X-Studbench: models' --data-binary @"$work/big" "$m?op=put&profile=main&stem=a")" = 413 ] || fail "too large body"
[ "$(code_of "$m?op=nothing")" = 400 ] || fail "unknown operation"
mpost "op=delete&profile=main&stem=Red-house" '{"owner":"device-cccc-3"}' | grep -q '"ok":true' || fail "delete"
docker exec "$name" test ! -e /data/models/main/Red-house.mpd || fail "model file left after delete"
curl -fsS "$m?op=list&profile=main" | grep -q '"models":\[\]' || fail "index after delete"
docker exec "$name" sh -c 'ls /data/models/main | grep -q tmp' && fail "temporary file left behind"
[ "$(docker exec "$name" stat -c %u /data/models/main/index.json)" = 1000 ] || fail "models not owned by uid 1000"
docker run -d --name "$name-off" -p 127.0.0.1::8080 -e STUDBENCH_SHARED_MODELS=off "$image" >/dev/null
off=http://127.0.0.1:$(docker port "$name-off" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$off/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$off/config.json" | grep -q '"sharedModels": *false' || fail "STUDBENCH_SHARED_MODELS=off in config.json"
[ "$(code_of "$off/api/models?op=list&profile=main")" = 403 ] || fail "the folder is served although it is off"
docker rm -f "$name-off" >/dev/null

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
