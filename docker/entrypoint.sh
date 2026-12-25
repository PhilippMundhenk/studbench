#!/bin/sh
# Start of the Studbench container: writes config.json from the data folder's config.json and the
# STUDBENCH_* environment variables (they win), then runs lighttpd in the foreground.
set -eu

data=${STUDBENCH_DATA:-/data}
defaults=/usr/share/studbench/config.default.json
run=${STUDBENCH_RUN:-/tmp/studbench}
mkdir -p "$run"

# first start: the data folder gets a config.json with every key, and the folder for the parts library
if [ -d "$data" ] && [ -w "$data" ]; then
  mkdir -p "$data/ldraw" "$data/models"
  [ -f "$data/config.json" ] || cp "$defaults" "$data/config.json"
else
  echo "warning: $data is missing or not writable by uid $(id -u); using the defaults" >&2
fi

base=$defaults
if [ -f "$data/config.json" ]; then
  if jq -e 'type == "object"' "$data/config.json" >/dev/null 2>&1; then
    base=$data/config.json
  else
    echo "warning: $data/config.json is not a JSON object; using the defaults" >&2
  fi
fi

# STUDBENCH_MODE=service (#111): the public service; here only the page and the CGI scripts are switched off
# (the -service image does not contain the scripts at all). Anything but "service" is home.
mode=${STUDBENCH_MODE:-$(jq -r '.mode // "home"' "$base")}
[ "$mode" = service ] || mode=home

# the grown-ups' PIN for kids mode (#83): kids.pin in the data folder's config.json, or
# STUDBENCH_KIDS_PIN (wins, empty = none). It is a secret: only a salted hash goes to the CGI
# scripts (kids.env, mode 600) and the config.json the browser gets says "set" or nothing.
if [ -n "${STUDBENCH_KIDS_PIN+x}" ]; then
  pin=$STUDBENCH_KIDS_PIN
else
  pin=$(jq -r 'if (.kids.pin | type) == "string" then .kids.pin else "" end' "$base")
fi
[ "$mode" = home ] || pin=
umask 077
if [ -n "$pin" ]; then
  salt=$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')
  {
    echo "STUDBENCH_KIDS_PIN_SALT='$salt'"
    echo "STUDBENCH_KIDS_PIN_HASH='$(printf '%s' "$salt$pin" | sha256sum | cut -d' ' -f1)'"
  } > "$run/kids.env"
  pinstate="set"
else
  : > "$run/kids.env"
  pinstate=
fi
rm -f "$run/pin-fails"
unset pin salt
umask 022

quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

# the AI chat (#148): the address of the MCP server's chat as this container reaches it (chat.server or
# STUDBENCH_CHAT_SERVER) and the MCP token (mcp.token or STUDBENCH_MCP_TOKEN). Both stay here, for
# api/ai-chat (chat.env, chat-auth mode 600); the page only gets ai.chat true or false.
if [ -n "${STUDBENCH_CHAT_SERVER+x}" ]; then
  chatserver=$STUDBENCH_CHAT_SERVER
else
  chatserver=$(jq -r 'if (.chat.server | type) == "string" then .chat.server else "" end' "$base")
fi
if [ -n "${STUDBENCH_MCP_TOKEN+x}" ]; then
  token=$STUDBENCH_MCP_TOKEN
else
  token=$(jq -r 'if (.mcp.token | type) == "string" then .mcp.token else "" end' "$base")
fi
[ "$mode" = home ] || chatserver=
case $chatserver in
  ''|http://*|https://*) ;;
  *) echo "warning: chat.server must be an http(s) address; the AI chat is off" >&2; chatserver= ;;
esac
if [ -n "$chatserver" ] && [ -z "$token" ]; then
  echo "warning: the AI chat needs the MCP server's token (mcp.token or STUDBENCH_MCP_TOKEN); it is off" >&2
  chatserver=
fi
umask 077
if [ -n "$chatserver" ]; then
  printf 'Authorization: Bearer %s\n' "$token" > "$run/chat-auth"
  echo "STUDBENCH_CHAT_SERVER=$(quote "${chatserver%/}")" > "$run/chat.env"
  chat=true
else
  : > "$run/chat-auth"
  : > "$run/chat.env"
  chat=false
fi
unset token
umask 022

# defaults, then the data folder's file, then the environment; the MCP server's sections (`mcp` with its
# token, `chat` with the AI provider's key) belong to the -mcp image and never go to the page
jq -s --arg pinstate "$pinstate" --arg mode "$mode" --arg chat "$chat" '.[0] * .[1] + {mode: $mode}
  + (if env | has("STUDBENCH_LDRAW_LIBRARY_URL") then {ldrawLibraryUrl: env.STUDBENCH_LDRAW_LIBRARY_URL} else {} end)
  + (if env | has("STUDBENCH_SHARED_MODELS") then {sharedModels: (env.STUDBENCH_SHARED_MODELS != "off")} else {} end)
  + (if env | has("STUDBENCH_STUDSTASH_URL") then {studstashUrl: env.STUDBENCH_STUDSTASH_URL} else {} end)
  + (if env | has("STUDBENCH_BASEPLATE") then {baseplate: env.STUDBENCH_BASEPLATE} else {} end)
  + (if (env.STUDBENCH_BASEPLATE_COLOUR // "" | test("^[0-9]+$")) then {baseplateColour: (env.STUDBENCH_BASEPLATE_COLOUR | tonumber)} else {} end)
  + (if env | has("STUDBENCH_KIDS_ALL_PARTS") then {kidsAllParts: (env.STUDBENCH_KIDS_ALL_PARTS == "true")} else {} end)
  + (if env | has("STUDBENCH_PICTURE_WARMUP") then {pictureWarmup: env.STUDBENCH_PICTURE_WARMUP} else {} end)
  | .kids = ((.kids | if type == "object" then . else {} end) + {pin: $pinstate})
  | .ai = ((.ai | if type == "object" then . else {} end)
      + (if env | has("STUDBENCH_AI_LIVE_RELOAD") then {liveReload: (env.STUDBENCH_AI_LIVE_RELOAD == "true")} else {} end)
      + (if env | has("STUDBENCH_AI_KIDS") then {kids: (env.STUDBENCH_AI_KIDS == "true")} else {} end)
      + (if (env.STUDBENCH_AI_POLL_SECONDS // "" | test("^[0-9]+$")) then {pollSeconds: (env.STUDBENCH_AI_POLL_SECONDS | tonumber)} else {} end)
      + {chat: ($chat == "true")})
  | del(.mcp, .chat)' \
  "$defaults" "$base" > "$run/config.json"
echo ok > "$run/health"

# Studstash by address (#97): the page's Content-Security-Policy (a <meta> tag in index.html) only
# allows requests to itself, so the origin of studstashUrl is added to connect-src in the copy of
# index.html that lighttpd serves. Only a plain http(s) host[:port] is taken over; with no address
# the copy is identical to the original.
# shellcheck source=docker/studstash-lib.sh
. "${STUDBENCH_STUDSTASH_LIB:-/usr/libexec/studbench/studstash-lib.sh}"
origin=$(studstash_origin "$(jq -r '.studstashUrl | if type == "string" then . else "" end' "$run/config.json")")
[ "$mode" != service ] || origin=   # the service mode has no Studstash connection
studstash_write_index /srv/studbench/index.html "$run/index.html" "$origin"
# the address can be changed in the page's settings (#185, api/studstash-url) unless the environment sets it
if [ -n "${STUDBENCH_STUDSTASH_URL+x}" ]; then echo "STUDBENCH_STUDSTASH_LOCKED=1" > "$run/studstash.env"; else : > "$run/studstash.env"; fi

# the parts library download (ADR 0002): settings for the CGI scripts, which do not get this
# environment, and a clean state after a restart that interrupted a download
{
  echo "STUDBENCH_DATA=$(quote "$data")"
  echo "STUDBENCH_LDRAW_SOURCE=$(quote "${STUDBENCH_LDRAW_SOURCE:-https://library.ldraw.org/library/updates/complete.zip}")"
  if [ "$mode" = service ]; then echo "STUDBENCH_LDRAW_DOWNLOAD='off'"; else echo "STUDBENCH_LDRAW_DOWNLOAD=$(quote "${STUDBENCH_LDRAW_DOWNLOAD:-on}")"; fi
} > "$run/ldraw.env"
# the shared model folder (ADR 0004): settings for the CGI script; off in config.json also turns it off there
shared=${STUDBENCH_SHARED_MODELS:-}
[ "$mode" != service ] || shared=off
[ -n "$shared" ] || { [ "$(jq -r '.sharedModels' "$run/config.json")" = false ] && shared=off || shared=on; }
{
  echo "STUDBENCH_DATA=$(quote "$data")"
  echo "STUDBENCH_SHARED_MODELS=$(quote "$shared")"
  echo "STUDBENCH_LOCK_TIMEOUT=$(quote "${STUDBENCH_LOCK_TIMEOUT:-120}")"
  echo "STUDBENCH_MODELS_MAX_MB=$(quote "${STUDBENCH_MODELS_MAX_MB:-500}")"
} > "$run/models.env"
work=$data/.ldraw-download
if [ -d "$work/lock" ]; then
  rmdir "$work/lock"
  rm -rf "$work/new" "$work/complete.zip.part"
  printf '{"state":"error","message":"%s","total":0}\n' \
    "The last download was interrupted by a restart. Start it again." > "$work/status.json"
fi
# a library without the palette's list of parts (downloaded by an older version, or copied in): make it (#90)
if [ -f "$data/ldraw/LDConfig.ldr" ] && [ ! -f "$data/ldraw/studbench-parts.tsv" ] && [ -w "$data/ldraw" ]; then
  echo "listing the parts of the LDraw library in $data/ldraw in the background"
  setsid studbench-ldraw-index "$data/ldraw" </dev/null >/dev/null 2>&1 &
fi
# the download script's log lines go to a file, followed into this container's log (docker logs)
: > "$run/ldraw.log"
tail -n 0 -F "$run/ldraw.log" &
if [ "${STUDBENCH_LDRAW_AUTO_DOWNLOAD:-false}" = true ] && [ -w "$data" ] && [ ! -f "$data/ldraw/LDConfig.ldr" ]; then
  echo "downloading the LDraw parts library into $data/ldraw in the background (progress follows in this log)"
  setsid studbench-ldraw-download </dev/null >/dev/null 2>&1 &
else
  # say what is there (version and part count), or that nothing is yet
  [ ! -w "$data" ] || STUDBENCH_LOG_STDOUT=1 studbench-ldraw-download --info || true
fi

echo "Studbench ${STUDBENCH_VERSION:-dev} on port ${PORT:-8080}; settings: $(jq -c . "$run/config.json")"
exec lighttpd -D -f /etc/lighttpd/studbench.conf
