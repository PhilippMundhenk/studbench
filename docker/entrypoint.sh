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
  mkdir -p "$data/ldraw"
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

# defaults, then the data folder's file, then the environment
jq -s '.[0] * .[1]
  + (if env | has("STUDBENCH_LDRAW_LIBRARY_URL") then {ldrawLibraryUrl: env.STUDBENCH_LDRAW_LIBRARY_URL} else {} end)
  + (if env | has("STUDBENCH_STUDSTASH_URL") then {studstashUrl: env.STUDBENCH_STUDSTASH_URL} else {} end)' \
  "$defaults" "$base" > "$run/config.json"
echo ok > "$run/health"

echo "Studbench ${STUDBENCH_VERSION:-dev} on port ${PORT:-8080}; settings: $(jq -c . "$run/config.json")"
exec lighttpd -D -f /etc/lighttpd/studbench.conf
