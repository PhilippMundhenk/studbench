#!/bin/sh
# Downloads the LDraw parts library (complete.zip) into $STUDBENCH_DATA/ldraw, checks it and swaps
# it in. Started in the background by the api/ldraw-download CGI (or at start with
# STUDBENCH_LDRAW_AUTO_DOWNLOAD=true). Writes its state to $work/status.json for api/ldraw-status.
# Only one run at a time (a lock directory); runs as the container's user, never as root.
set -u
PATH=/usr/local/bin:/usr/bin:/bin
# the settings the entrypoint saved (the CGI does not get the container's environment)
[ -f /tmp/studbench/ldraw.env ] && . /tmp/studbench/ldraw.env
data=${STUDBENCH_DATA:-/data}
url=${STUDBENCH_LDRAW_SOURCE:-https://library.ldraw.org/library/updates/complete.zip}
max=${STUDBENCH_LDRAW_MAX_BYTES:-600000000}
work=$data/.ldraw-download
zip=$work/complete.zip.part

# plain-words lines for the container log (docker logs). This script runs detached from the CGI, which
# has no access to the container's output, so the lines go to a file that the entrypoint follows with
# tail (-F) into the container log; with STUDBENCH_LOG_STDOUT (the entrypoint's own call) they go straight out
log() {
  if [ -n "${STUDBENCH_LOG_STDOUT:-}" ]; then
    printf 'ldraw: %s\n' "$*"
  else
    printf 'ldraw: %s\n' "$*" >> "${STUDBENCH_RUN:-/tmp/studbench}/ldraw.log" 2>/dev/null || true
  fi
}

# "version 2023-03, 4321 parts" of the library in $data/ldraw
library_info() {
  v=$(sed -n 's/^0 !LDRAW_ORG Configuration UPDATE \([0-9-]*\).*/\1/p' "$1/LDConfig.ldr" 2>/dev/null | head -n 1)
  n=$(find "$1/parts" -maxdepth 1 -name '*.dat' 2>/dev/null | wc -l)
  printf 'version %s, %s parts' "${v:-not stated}" "$n"
}

# --info: report the library that is already there (used at the container start), then stop
if [ "${1:-}" = --info ]; then
  if [ -f "$data/ldraw/LDConfig.ldr" ]; then
    log "the parts library in $data/ldraw is present ($(library_info "$data/ldraw")); no download needed"
  else
    log "no parts library in $data/ldraw yet; start the download in the app or set STUDBENCH_LDRAW_AUTO_DOWNLOAD=true"
  fi
  exit 0
fi

status() { # state message [total]
  printf '{"state":"%s","message":"%s","total":%s,"time":"%s"}\n' "$1" "$2" "${3:-0}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    > "$work/status.tmp" && mv "$work/status.tmp" "$work/status.json"
}

fail() {
  log "ERROR: $1"
  status error "$1"
  rm -rf "$zip" "$work/new"
  rmdir "$work/lock" 2>/dev/null
  exit 1
}

mkdir -p "$work" || exit 1
mkdir "$work/lock" 2>/dev/null || { log "a download is already running; not starting another"; exit 2; }
status running "Starting"
log "download started: $url"

total=$(curl -fsSIL --max-time 60 --proto =https,http "$url" 2>/dev/null | tr -d '\r' \
  | awk 'tolower($1) == "content-length:" { n = $2 } END { print n + 0 }')
[ "$total" -le "$max" ] 2>/dev/null || fail "The parts library is larger than expected ($total bytes). Download complete.zip yourself and open it in the browser."
status running "Downloading" "$total"
if [ "$total" -gt 0 ]; then log "size: $((total / 1000000)) MB"; else log "size: not stated by the server"; fi

rm -f "$zip"
code=0
curl -fsSL --proto =https,http --connect-timeout 30 --retry 2 --max-filesize "$max" -o "$zip" "$url" &
cpid=$!
# progress: every 10 % when the size is known, else every 30 s
last=-1 tick=0
while kill -0 "$cpid" 2>/dev/null; do
  sleep 1
  tick=$((tick + 1))
  bytes=$(stat -c %s "$zip" 2>/dev/null || echo 0)
  if [ "$total" -gt 0 ]; then
    pct=$((bytes * 100 / total / 10 * 10))
    [ "$pct" -gt "$last" ] && { last=$pct; log "downloading: $pct % ($((bytes / 1000000)) of $((total / 1000000)) MB)"; }
  elif [ $((tick % 30)) -eq 0 ]; then
    log "downloading: $((bytes / 1000000)) MB so far"
  fi
done
wait "$cpid" || code=$?
if [ "$code" = 0 ] && [ "$last" -lt 100 ]; then
  log "downloading: 100 % ($(($(stat -c %s "$zip" 2>/dev/null || echo 0) / 1000000)) MB)"
fi
[ "$code" = 0 ] || fail "The download failed (curl error $code). Check that the server can reach library.ldraw.org, then try again, or open complete.zip in the browser."

log "download finished; checking the archive"
status verifying "Checking" "$total"
unzip -tqq "$zip" >/dev/null 2>&1 || fail "The downloaded file is not a complete ZIP archive. Try again."
names=$(unzip -Z1 "$zip") || fail "The downloaded file could not be read. Try again."
# only plain relative names inside ldraw/ (no absolute paths, no ..)
if printf '%s\n' "$names" | grep -Eq '(^/|(^|/)\.\.(/|$)|\\)'; then
  fail "The downloaded file contains unsafe names and was not unpacked."
fi
printf '%s\n' "$names" | grep -qx 'ldraw/LDConfig.ldr' \
  && printf '%s\n' "$names" | grep -q '^ldraw/parts/[^/]*\.dat$' \
  || fail "The downloaded file is not the LDraw parts library (no ldraw/LDConfig.ldr or parts)."

rm -rf "$work/new"
log "unpacking"
unzip -qq "$zip" 'ldraw/*' -d "$work/new" || fail "The parts library could not be unpacked (is the disk full?)."
# the palette's list of all parts (#90)
studbench-ldraw-index "$work/new/ldraw" >/dev/null || fail "The list of parts could not be written (is the disk full?)."

# swap: the old library stays in place until the new one is complete
mkdir -p "$data/ldraw"
rm -rf "$data/ldraw.old"
mv "$data/ldraw" "$data/ldraw.old" && mv "$work/new/ldraw" "$data/ldraw" \
  || { [ -d "$data/ldraw" ] || mv "$data/ldraw.old" "$data/ldraw"; fail "The parts library could not be moved into place."; }
rm -rf "$data/ldraw.old" "$work/new" "$zip"
log "done: the parts library in $data/ldraw is ready ($(library_info "$data/ldraw"))"
status "done" "The parts library is ready" "$total"
rmdir "$work/lock"
