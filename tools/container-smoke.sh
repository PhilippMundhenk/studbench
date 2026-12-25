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
  docker rm -f "$name" "$name-ro" "$name-auto" "$name-off" "$name-pin" "$name-nopin" "$name-chat" >/dev/null 2>&1 || true
  [ -z "${www_pid:-}" ] || kill "$www_pid" 2>/dev/null || true
  [ -z "${chat_pid:-}" ] || kill "$chat_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT
fail() {
  echo "FAIL: $*"
  docker logs "$name" 2>&1 | tail -20
  docker logs "$name-auto" 2>&1 | tail -20
  exit 1
}

# the number of parts in the fixture library (the log reports it)
nparts=$(find "$root/tests/fixtures/ldraw/parts" -maxdepth 1 -name '*.dat' | wc -l | tr -d ' ')

# a line in the container log of $1 (the log is followed by tail, so it may take a moment)
log_has() { # container, grep pattern
  for _ in $(seq 1 30); do docker logs "$1" 2>&1 | grep -q "$2" && return 0; sleep 0.2; done
  return 1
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
curl -fsS "$url/" | grep -q "connect-src 'self' blob: http://studstash.example;" || fail "Studstash origin in the page's CSP"
# the address set by the environment cannot be changed in the settings (#185)
curl -fsS "$url/api/studstash-url" | grep -q '"locked":true' || fail "studstash-url: locked by the environment"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'X-Studbench: studstash-url' -d '{"url":"http://x.example/"}' "$url/api/studstash-url")" = 409 ] || fail "studstash-url: the environment's address was changed"
curl -fsSI "$url/" | grep -qi '^x-content-type-options: nosniff' || fail "security headers"
code=$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "$url/../../etc/passwd")
[ "$code" != 200 ] || fail "path traversal answered 200"
docker exec "$name" test -f /data/config.json || fail "first start did not write /data/config.json"
docker exec "$name" test -d /data/ldraw || fail "first start did not create /data/ldraw"
[ "$(docker exec "$name" id -u)" = 1000 ] || fail "not running as uid 1000"
docker exec "$name" grep -q "MIT License" /usr/share/doc/studbench/LICENSE || fail "licence missing"
docker logs "$name" 2>&1 | grep -q "Studbench .* on port 8080" || fail "start message"
if docker logs "$name" 2>&1 | grep -i "warning"; then fail "lighttpd or the entrypoint logged a warning at start"; fi
[ "$(curl -s -o /dev/null -w "%{http_code}" "$url/ldraw/")" != 200 ] || fail "a directory listing is served"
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
docker run -d --name "$name-off" -p 127.0.0.1::8080 -e STUDBENCH_SHARED_MODELS=off \
  -e STUDBENCH_BASEPLATE=none -e STUDBENCH_BASEPLATE_COLOUR=2 -e STUDBENCH_KIDS_ALL_PARTS=true "$image" >/dev/null
off=http://127.0.0.1:$(docker port "$name-off" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$off/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$off/config.json" | grep -q '"sharedModels": *false' || fail "STUDBENCH_SHARED_MODELS=off in config.json"
curl -fsS "$off/config.json" | grep -q '"baseplate": *"none"' || fail "STUDBENCH_BASEPLATE in config.json"
curl -fsS "$off/config.json" | grep -q '"baseplateColour": *2' || fail "STUDBENCH_BASEPLATE_COLOUR in config.json"
curl -fsS "$off/config.json" | grep -q '"kidsAllParts": *true' || fail "STUDBENCH_KIDS_ALL_PARTS in config.json"
[ "$(code_of "$off/api/models?op=list&profile=main")" = 403 ] || fail "the folder is served although it is off"
docker rm -f "$name-off" >/dev/null

# the grown-ups' PIN for kids mode (#83, ADR 0005): a secret that stays on the server
docker run -d --name "$name-pin" -p 127.0.0.1::8080 -e STUDBENCH_KIDS_PIN=4711 "$image" >/dev/null
kp=http://127.0.0.1:$(docker port "$name-pin" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$kp/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$kp/config.json" | grep -q '"pin": *"set"' || fail "kids.pin is not reported as set"
curl -fsS "$kp/config.json" | grep -q 4711 && fail "the PIN is in config.json"
docker logs "$name-pin" 2>&1 | grep -q 4711 && fail "the PIN is in the log"
kpost() { h=$1; b=$2; p=$3; shift 3; curl -s -o "$work/kbody" -w '%{http_code}' -X POST -H "X-Studbench: $h" -d "$b" "$@" "$kp/api/$p"; }
[ "$(kpost kids-pin '{"pin":"4711"}' kids-pin)" = 200 ] || fail "the right PIN"
[ "$(kpost kids-pin '{"pin":"0000"}' kids-pin)" = 403 ] || fail "a wrong PIN"
grep -q '"error":"pin"' "$work/kbody" || fail "wrong PIN answer"
[ "$(code_of "$kp/api/kids-pin")" = 405 ] || fail "GET kids-pin"
[ "$(code_of -X POST -d '{"pin":"4711"}' "$kp/api/kids-pin")" = 403 ] || fail "kids-pin without the header"
[ "$(kpost kids-pin '{"pin":4711}' kids-pin)" = 400 ] || fail "a PIN that is not text"
# after three wrong tries in a row the answers are delayed; the right PIN clears it
for _ in 1 2 3 4; do kpost kids-pin '{"pin":"0000"}' kids-pin >/dev/null; done
start=$(date +%s)
kpost kids-pin '{"pin":"0000"}' kids-pin >/dev/null
[ $(( $(date +%s) - start )) -ge 1 ] || fail "no delay after repeated wrong PINs"
[ "$(kpost kids-pin '{"pin":"4711"}' kids-pin)" = 200 ] || fail "the right PIN after wrong ones"
# the shared folder's writes: grown-up changes to the profile list need it, adding kids profiles does not
km() { b=$1; shift; kpost models "$b" "models?op=profiles" "$@"; }
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false}]}')" = 200 ] || fail "first profile list"
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false},{"id":"p1","name":"Mia","kids":true}]}')" = 200 ] || fail "adding a kids profile"
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false},{"id":"p1","name":"Mia","kids":false}]}')" = 403 ] || fail "kids mode off without the PIN"
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false}]}')" = 403 ] || fail "removing a profile without the PIN"
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false},{"id":"p1","name":"Mia","kids":true},{"id":"p2","name":"X","kids":false}]}')" = 403 ] || fail "adding a grown-up profile without the PIN"
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false},{"id":"p1","name":"Mia","kids":false}]}' -H 'X-Studbench-Pin: 0000')" = 403 ] || fail "a wrong PIN for the profile list"
[ "$(km '{"profiles":[{"id":"main","name":"Grown-ups","kids":false},{"id":"p1","name":"Mia","kids":false}]}' -H 'X-Studbench-Pin: 4711')" = 200 ] || fail "the right PIN for the profile list"
docker exec "$name-pin" sh -c 'ls -l /tmp/studbench/kids.env' | grep -q '^-rw-------' || fail "kids.env is not private"
docker exec "$name-pin" grep -q 4711 /tmp/studbench/kids.env && fail "the PIN is stored in clear"
# the Studstash address in the settings (#185): needs the PIN, is saved in the data folder and in the page's
# config.json and Content-Security-Policy at once (no restart), validated, and survives a restart
sp=studstash-url
upost() { b=$1; shift; kpost "$sp" "$b" "$sp" "$@"; }
curl -fsS "$kp/api/$sp" | grep -q '"locked":false' || fail "studstash-url: not locked without the environment"
curl -fsS "$kp/api/$sp" | grep -q '"pin":true' || fail "studstash-url: the PIN is not reported"
[ "$(upost '{"url":"http://bench-studstash.example:8081/"}')" = 403 ] || fail "studstash-url: saved without the PIN"
[ "$(upost '{"url":"http://bench-studstash.example:8081/"}' -H 'X-Studbench-Pin: 0000')" = 403 ] || fail "studstash-url: saved with a wrong PIN"
[ "$(upost '{"url":"http://bench-studstash.example:8081/"}' -H 'X-Studbench-Pin: 4711')" = 200 ] || fail "studstash-url: the right PIN"
curl -fsS "$kp/api/$sp" | grep -q '"url":"http://bench-studstash.example:8081/"' || fail "studstash-url: not read back"
curl -fsS "$kp/config.json" | grep -q '"studstashUrl": *"http://bench-studstash.example:8081/"' || fail "studstash-url: not in config.json"
curl -fsS "$kp/" | grep -q "connect-src 'self' blob: http://bench-studstash.example:8081;" || fail "studstash-url: the CSP did not follow"
[ "$(docker exec "$name-pin" jq -r .studstashUrl /data/config.json)" = "http://bench-studstash.example:8081/" ] || fail "studstash-url: not saved in the data folder"
[ "$(docker exec "$name-pin" jq -r .kids.pin /data/config.json)" = "" ] || fail "studstash-url: the data folder's config.json lost a key"
[ "$(docker exec "$name-pin" stat -c %a /data/config.json)" = 600 ] || fail "studstash-url: the data folder's config.json must stay readable only by its owner (it can hold secrets)"
[ "$(upost '{"url":"ftp://x.example/"}' -H 'X-Studbench-Pin: 4711')" = 400 ] || fail "studstash-url: a non-http address"
[ "$(upost '{"url":"http://x y/"}' -H 'X-Studbench-Pin: 4711')" = 400 ] || fail "studstash-url: an address with a space"
[ "$(upost '{"url":5}' -H 'X-Studbench-Pin: 4711')" = 400 ] || fail "studstash-url: a number as address"
[ "$(kpost wrong '{"url":""}' "$sp" -H 'X-Studbench-Pin: 4711')" = 403 ] || fail "studstash-url: without the header"
[ "$(code_of "$kp/api/$sp" -X PUT)" = 405 ] || fail "studstash-url: PUT"
docker restart "$name-pin" >/dev/null
kp=http://127.0.0.1:$(docker port "$name-pin" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$kp/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$kp/" | grep -q "connect-src 'self' blob: http://bench-studstash.example:8081;" || fail "studstash-url: the CSP after a restart"
[ "$(upost '{"url":""}' -H 'X-Studbench-Pin: 4711')" = 200 ] || fail "studstash-url: removing the address"
curl -fsS "$kp/" | grep -q "connect-src 'self' blob: ;" || fail "studstash-url: the CSP still names the old origin"
# kids.pin in the data folder's config.json works too, and the environment wins over it
docker exec "$name-pin" sh -c 'jq ".kids.pin = \"9999\"" /data/config.json > /tmp/c.json && cat /tmp/c.json > /data/config.json'
docker restart "$name-pin" >/dev/null
kp=http://127.0.0.1:$(docker port "$name-pin" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$kp/health" >/dev/null 2>&1 && break; sleep 0.2; done
[ "$(kpost kids-pin '{"pin":"4711"}' kids-pin)" = 200 ] || fail "the environment PIN wins over the data folder's"
[ "$(kpost kids-pin '{"pin":"9999"}' kids-pin)" = 403 ] || fail "the data folder's PIN is used although the environment sets one"
docker rm -f "$name-pin" >/dev/null
docker run -d --name "$name-nopin" -p 127.0.0.1::8080 "$image" >/dev/null
kp=http://127.0.0.1:$(docker port "$name-nopin" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$kp/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$kp/config.json" | grep -q '"pin": *""' || fail "no PIN by default"
[ "$(kpost kids-pin '{"pin":"x"}' kids-pin)" = 200 ] && grep -q '"required":false' "$work/kbody" || fail "no PIN set: nothing is required"
[ "$(kpost studstash-url '{"url":"http://s.example/"}' studstash-url)" = 200 ] || fail "studstash-url: no PIN set, nothing is required"
curl -fsS "$kp/" | grep -q "connect-src 'self' blob: http://s.example;" || fail "studstash-url: the CSP without a PIN"
docker exec "$name-nopin" sh -c 'jq ".kids.pin = \"2468\"" /data/config.json > /tmp/c.json && cat /tmp/c.json > /data/config.json'
docker restart "$name-nopin" >/dev/null
kp=http://127.0.0.1:$(docker port "$name-nopin" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$kp/health" >/dev/null 2>&1 && break; sleep 0.2; done
[ "$(kpost kids-pin '{"pin":"2468"}' kids-pin)" = 200 ] && grep -q '"required":true' "$work/kbody" || fail "kids.pin from the data folder"
curl -fsS "$kp/config.json" | grep -q 2468 && fail "the data folder's PIN is in config.json"
docker rm -f "$name-nopin" >/dev/null

# the AI chat (#148): off without chat.server; with it api/ai-chat passes requests on to the MCP server's
# chat with the token (a stand-in on the host), checks the PIN for settings, and the page sees neither
[ "$(code_of "$url/api/ai-chat?status")" = 404 ] || fail "api/ai-chat answers although the chat is off"
curl -fsS "$url/config.json" | grep -q '"chat": *false' || fail "ai.chat is not false by default"
chat_port=18766
chat_token=chat-smoke-$$-token
node "$root/tests/smoke/chat-stub.mjs" chat-server "$chat_port" "$chat_token" > "$work/chat.log" 2>&1 &
chat_pid=$!
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$chat_port/health" >/dev/null 2>&1 && break; sleep 0.2; done
docker run -d --name "$name-chat" -p 127.0.0.1::8080 --add-host=host.docker.internal:host-gateway \
  -e STUDBENCH_KIDS_PIN=4711 -e STUDBENCH_CHAT_SERVER="http://host.docker.internal:$chat_port/" -e STUDBENCH_MCP_TOKEN="$chat_token" "$image" >/dev/null
kc=http://127.0.0.1:$(docker port "$name-chat" 8080 | head -n 1 | sed 's/.*://')
for _ in $(seq 1 50); do curl -fsS "$kc/health" >/dev/null 2>&1 && break; sleep 0.2; done
curl -fsS "$kc/config.json" | grep -q '"chat": *true' || fail "ai.chat is not true with a chat server"
curl -fsS "$kc/config.json" | grep -q "$chat_token" && fail "the MCP token is in config.json"
docker logs "$name-chat" 2>&1 | grep -q "$chat_token" && fail "the MCP token is in the log"
docker exec "$name-chat" sh -c 'ls -l /tmp/studbench/chat-auth' | grep -q '^-rw-------' || fail "chat-auth is not private"
curl -fsS "$kc/api/ai-chat?status" | grep -q '"ready":true' || fail "api/ai-chat?status"
chat() { q=$1; b=$2; shift 2; curl -s -o "$work/cbody" -w '%{http_code}' -X POST -H 'X-Studbench: ai-chat' -H 'Content-Type: application/json' --data-binary "$b" "$@" "$kc/api/ai-chat?$q"; }
[ "$(chat send '{"message":"hello"}')" = 200 ] || fail "api/ai-chat?send"
grep -q '"text":"echo: hello"' "$work/cbody" && grep -q '"type":"done"' "$work/cbody" || fail "the answer stream: $(cat "$work/cbody")"
[ "$(code_of -X POST -d '{"message":"x"}' "$kc/api/ai-chat?send")" = 403 ] || fail "api/ai-chat without the header"
[ "$(code_of -X POST -d '{}' -H 'X-Studbench: ai-chat' "$kc/api/ai-chat?status")" = 405 ] || fail "POST status"
[ "$(chat settings '{"model":"other"}')" = 403 ] || fail "settings without the PIN"
[ "$(chat settings '{"model":"other"}' -H 'X-Studbench-Pin: 0000')" = 403 ] || fail "settings with a wrong PIN"
[ "$(chat settings '{"model":"other"}' -H 'X-Studbench-Pin: 4711')" = 200 ] && grep -q '"model":"other"' "$work/cbody" || fail "settings with the PIN"
[ "$(chat settings '[1]' -H 'X-Studbench-Pin: 4711')" = 400 ] || fail "settings that are no object"
[ "$(chat 'forget=0123-abcd' '')" = 200 ] || fail "forget a conversation"
[ "$(chat 'forget=../x' '')" = 400 ] || fail "forget with a bad id"
[ "$(chat other '{}')" = 404 ] || fail "an unknown request"
grep -q '"auth":false' "$work/chat.log" && fail "a request reached the chat server without the token"
grep -q '"url":"/chat/settings"' "$work/chat.log" || fail "the settings did not reach the chat server"
grep -c '"url":"/chat/settings"' "$work/chat.log" | grep -qx 1 || fail "settings were passed on without the right PIN"
kill "$chat_pid" 2>/dev/null; chat_pid=
[ "$(chat send '{"message":"hello"}')" = 200 ] && grep -q 'cannot be reached' "$work/cbody" || fail "an unreachable chat server"
[ "$(code_of "$kc/api/ai-chat?status")" = 502 ] || fail "status of an unreachable chat server"
docker rm -f "$name-chat" >/dev/null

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
            data = open(path, 'rb').read()
            if f == 'LDConfig.ldr':
                # LDraw.org's archive states its version in this line and the container reads it; the files in
                # the repository do not carry it, because they are not LDraw.org's (#149)
                data = data.replace(b'\n', b'\n0 !LDRAW_ORG Configuration UPDATE 2099-01\n', 1)
            z.writestr('ldraw/' + os.path.relpath(path, src), data)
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
log_has "$name-auto" 'ldraw: ERROR: The download failed' || fail "log: download error in plain words"
download error "not a complete ZIP"
cp "$work/other.zip" "$work/www/complete.zip"
download error "not the LDraw parts library"
cp "$work/good.zip" "$work/www/complete.zip"
download "done" "ready"
log_has "$name-auto" 'ldraw: download started: http' || fail "log: start line"
log_has "$name-auto" 'ldraw: downloading: 100 %' || fail "log: progress"
log_has "$name-auto" "ldraw: done: .*version 2099-01, $nparts parts" || fail "log: result with version and part count"
curl -fsS "$dl/ldraw/LDConfig.ldr" | grep -q '!COLOUR' || fail "LDConfig.ldr not served after the download"
curl -fsS "$dl/ldraw/parts/3001.dat" | grep -q 'Brick' || fail "parts not served after the download"
curl -fsS "$dl/ldraw/studbench-parts.tsv" | grep -q "^3001.dat	Brick  2 x  4" || fail "the list of parts was not written (#90)"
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
# a start with a library present reports its version and part count instead of downloading
log_has "$name-auto" "ldraw: the parts library in /data/ldraw is present (version 2099-01, $nparts parts)" \
  || fail "log: library present at start"
docker rm -f "$name-auto" >/dev/null

# STUDBENCH_LDRAW_AUTO_DOWNLOAD=true fetches the library at the first start
docker run -d --name "$name-auto" -p 127.0.0.1::8080 --add-host=host.docker.internal:host-gateway \
  -e STUDBENCH_LDRAW_AUTO_DOWNLOAD=true \
  -e STUDBENCH_LDRAW_SOURCE="http://host.docker.internal:$www_port/complete.zip" "$image" >/dev/null
dl=http://127.0.0.1:$(docker port "$name-auto" 8080 | head -n 1 | sed 's/.*://')
ok=
for _ in $(seq 1 100); do curl -fsS "$dl/ldraw/LDConfig.ldr" >/dev/null 2>&1 && { ok=1; break; }; sleep 0.2; done
[ -n "$ok" ] || fail "automatic download at the first start"
sleep 1
log_has "$name-auto" 'downloading the LDraw parts library into /data/ldraw' || fail "log: automatic download announced"
log_has "$name-auto" "ldraw: done: .*$nparts parts" || fail "log: automatic download result"
# the page with the downloaded library, in a real browser over plain http on a non-localhost name (#95):
# the library loads and a part is placed (needs Playwright: SMOKE_BROWSER=1, as in CI)
if [ "${SMOKE_BROWSER:-0}" = 1 ]; then
  STUDBENCH_URL="$dl" npx playwright test -c "$root/playwright.smoke.config.js" || fail "the page did not load the downloaded library"
fi

# a read-only root file system with only /tmp writable, no data volume written
docker run -d --name "$name-ro" --read-only --tmpfs /tmp --health-interval=1s \
  -e STUDBENCH_DATA=/nonexistent "$image" >/dev/null
wait_healthy "$name-ro" || { docker logs "$name-ro"; fail "read-only container not healthy"; }
docker logs "$name-ro" 2>&1 | grep -q "using the defaults" || fail "missing data folder not reported"

size=$(docker image inspect "$image" --format '{{.Size}}')
echo "image size: $((size / 1000000)) MB"
echo "container smoke test passed"
