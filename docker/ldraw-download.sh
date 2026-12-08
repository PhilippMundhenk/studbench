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

status() { # state message [total]
  printf '{"state":"%s","message":"%s","total":%s,"time":"%s"}\n' "$1" "$2" "${3:-0}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    > "$work/status.tmp" && mv "$work/status.tmp" "$work/status.json"
}

fail() {
  status error "$1"
  rm -rf "$zip" "$work/new"
  rmdir "$work/lock" 2>/dev/null
  exit 1
}

mkdir -p "$work" || exit 1
mkdir "$work/lock" 2>/dev/null || { echo "a download is already running" >&2; exit 2; }
status running "Starting"

total=$(curl -fsSIL --max-time 60 --proto =https,http "$url" 2>/dev/null | tr -d '\r' \
  | awk 'tolower($1) == "content-length:" { n = $2 } END { print n + 0 }')
[ "$total" -le "$max" ] 2>/dev/null || fail "The parts library is larger than expected ($total bytes). Download complete.zip yourself and open it in the browser."
status running "Downloading" "$total"

rm -f "$zip"
code=0
curl -fsSL --proto =https,http --connect-timeout 30 --retry 2 --max-filesize "$max" -o "$zip" "$url" || code=$?
[ "$code" = 0 ] || fail "The download failed (curl error $code). Check that the server can reach library.ldraw.org, then try again, or open complete.zip in the browser."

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
unzip -qq "$zip" 'ldraw/*' -d "$work/new" || fail "The parts library could not be unpacked (is the disk full?)."
# the palette's list of all parts (#90)
studbench-ldraw-index "$work/new/ldraw" >/dev/null || fail "The list of parts could not be written (is the disk full?)."

# swap: the old library stays in place until the new one is complete
mkdir -p "$data/ldraw"
rm -rf "$data/ldraw.old"
mv "$data/ldraw" "$data/ldraw.old" && mv "$work/new/ldraw" "$data/ldraw" \
  || { [ -d "$data/ldraw" ] || mv "$data/ldraw.old" "$data/ldraw"; fail "The parts library could not be moved into place."; }
rm -rf "$data/ldraw.old" "$work/new" "$zip"
status "done" "The parts library is ready" "$total"
rmdir "$work/lock"
