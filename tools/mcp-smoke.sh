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
  [ -z "${provider_pid:-}" ] || kill "$provider_pid" 2>/dev/null || true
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

# the AI chat (#148) talks to a stand-in for an OpenAI-compatible endpoint on the host
provider_port=18767
node "$root/tests/smoke/chat-stub.mjs" provider "$provider_port" > "$work/provider.log" 2>&1 &
provider_pid=$!
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$provider_port/health" >/dev/null 2>&1 && break; sleep 0.2; done
key=smoke-$$-key
docker run -d --name "$name" -p 127.0.0.1::8090 --health-interval=1s -e STUDBENCH_MCP_TOKEN="$token" \
  --add-host=host.docker.internal:host-gateway -e STUDBENCH_CHAT_PROVIDER=openai -e STUDBENCH_CHAT_MODEL=stub \
  -e STUDBENCH_CHAT_ENDPOINT="http://host.docker.internal:$provider_port/v1" -e STUDBENCH_CHAT_KEY="$key" \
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

# the AI chat (#148): behind the token; the key never leaves the server except to the provider
code=$(curl -s -o /dev/null -w '%{http_code}' "$url/chat/status")
[ "$code" = 401 ] || fail "/chat/status without a token answered $code"
status=$(curl -fsS -H "Authorization: Bearer $token" "$url/chat/status") || fail "/chat/status"
echo "$status" | grep -q '"ready":true' || fail "the chat is not ready: $status"
echo "$status" | grep -q "$key" && fail "the key is in /chat/status"
curl -fsS -N -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"message":"Build a red brick","profile":"main"}' "$url/chat" > "$work/chat.txt" || fail "/chat"
grep -q '"type":"model","profile":"main","name":"Chat house"' "$work/chat.txt" || fail "the chat did not start the model: $(cat "$work/chat.txt")"
grep -q '"text":"Built a red brick."' "$work/chat.txt" || fail "the chat's answer: $(cat "$work/chat.txt")"
grep -q '3001.dat' "$work/data/models/main/Chat-house.mpd" || fail "the chat did not build"
grep -q "Bearer $key" "$work/provider.log" || fail "the key did not reach the provider"
grep -qi 'rebrickable' "$work/provider.log" && fail "Rebrickable data went to the provider"
docker logs "$name" 2>&1 | grep -q "$key" && fail "the key is in the log"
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
