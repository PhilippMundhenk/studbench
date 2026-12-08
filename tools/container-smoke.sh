#!/bin/sh
# Container smoke test: start the image, check the page, the vendored three.js, config.json with an
# environment override, the first-start files in /data, non-root, the healthcheck, a read-only root.
#   sh tools/container-smoke.sh [image]
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
image=${1:-studbench:smoke}
[ $# -gt 0 ] || docker build -q -t "$image" "$root" >/dev/null
name=studbench-smoke-$$
cleanup() { docker rm -f "$name" "$name-ro" >/dev/null 2>&1 || true; }
trap cleanup EXIT
fail() { echo "FAIL: $*"; docker logs "$name" 2>&1 | tail -20; exit 1; }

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

# a read-only root file system with only /tmp writable, no data volume written
docker run -d --name "$name-ro" --read-only --tmpfs /tmp --health-interval=1s \
  -e STUDBENCH_DATA=/nonexistent "$image" >/dev/null
wait_healthy "$name-ro" || { docker logs "$name-ro"; fail "read-only container not healthy"; }
docker logs "$name-ro" 2>&1 | grep -q "using the defaults" || fail "missing data folder not reported"

size=$(docker image inspect "$image" --format '{{.Size}}')
echo "image size: $((size / 1000000)) MB"
echo "container smoke test passed"
