#!/bin/sh
# Smoke test of the -mcp image (#147): start it on a data folder with the demo parts library, check the
# healthcheck, non-root, that /mcp refuses requests without the token, then build, render and export a
# small model through the MCP protocol (tests/smoke/mcp-client.mjs) and check the files it wrote.
#   sh tools/mcp-smoke.sh [image]
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
image=${1:-studbench:smoke-mcp}
[ $# -gt 0 ] || docker build -q --target mcp -t "$image" "$root" >/dev/null
name=studbench-mcp-smoke-$$
work=$(mktemp -d)
token=smoke-$$-token
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$work" 2>/dev/null || docker run --rm -v "$work:/w" --entrypoint sh "$image" -c 'rm -rf /w/*' >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() {
  echo "FAIL: $*"
  docker logs "$name" 2>&1 | tail -30
  exit 1
}

mkdir -p "$work/data/ldraw"
cp -R "$root/tools/demo-library/." "$work/data/ldraw/"
chmod -R a+rwX "$work/data"
sleep 1
touch "$work/started"

docker run -d --name "$name" -p 127.0.0.1::8090 --health-interval=1s -e STUDBENCH_MCP_TOKEN="$token" \
  -v "$work/data:/data" "$image" >/dev/null
port=$(docker port "$name" 8090 | head -n 1 | sed 's/.*://')
url=http://127.0.0.1:$port
for _ in $(seq 1 60); do curl -fsS "$url/health" >/dev/null 2>&1 && break; sleep 0.5; done
curl -fsS "$url/health" | grep -qx ok || fail "/health"

[ "$(docker exec "$name" id -u)" = 1000 ] || fail "not running as uid 1000"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "$url/mcp")
[ "$code" = 401 ] || fail "/mcp without a token answered $code"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer wrong" -H 'Content-Type: application/json' -d '{}' "$url/mcp")
[ "$code" = 401 ] || fail "/mcp with a wrong token answered $code"
docker logs "$name" 2>&1 | grep -q "$token" && fail "the token is in the log"

node "$root/tests/smoke/mcp-client.mjs" "$url/mcp" "$token" "$work/out" || fail "MCP session"

[ -f "$work/data/models/main/Smoke-house.mpd" ] || fail "no model file"
grep -q '3001.dat' "$work/data/models/main/Smoke-house.mpd" || fail "the model has no brick"
grep -q '"rev":' "$work/data/models/main/index.json" || fail "no index"
[ -f "$work/data/models/main/exports/Smoke-house.mpd" ] || fail "no export"
[ -s "$work/out/render.png" ] || fail "no picture"
[ "$(head -c 8 "$work/out/render.png" | od -An -tx1 | tr -d ' \n')" = 89504e470d0a1a0a ] || fail "the picture is not a PNG"
[ "$(find "$work/data" -newer "$work/started" -type f ! -path "$work/data/models/*" | wc -l)" = 0 ] || fail "files written outside the models folder"

for _ in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] && break; sleep 1; done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] || fail "healthcheck"
echo "mcp smoke test passed"
