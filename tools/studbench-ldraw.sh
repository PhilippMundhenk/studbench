#!/bin/sh
# studbench-ldraw: fetches the LDraw parts library (complete.zip) into a folder, outside the
# Studbench container, for the public service mode (#111, ADR 0006).
#
#   studbench-ldraw.sh [--force] [--source URL] [--max-bytes N] [--min-hours N] TARGET-DIR
#
# Needs only curl or wget, and unzip. TARGET-DIR gets
#   releases/<time>/   the unpacked library (LDConfig.ldr, parts/, p/)
#   current            a link to the release in use (serve or mount TARGET-DIR read-only; the service
#                      reads TARGET-DIR/current)
#   VERSION            what was fetched: date, ETag, Last-Modified, source, library update, part count
# Idempotent and polite to LDraw.org: one request at a time, no download when the library is current
# (ETag or Last-Modified unchanged) and none at all when it was fetched less than --min-hours ago
# (default 24). A new library is unpacked next to the old one and switched in at the end, so a failed
# run never damages the library in use; the previous release is kept.
#
# Exit codes: 0 done or already current; 1 wrong use; 2 the server cannot be reached or refused;
# 3 the file is too large, not a complete ZIP or not the parts library; 4 the folder is not writable
# or the disk is full; 5 curl/wget or unzip is missing.
set -u
PATH=/usr/local/bin:/usr/bin:/bin:$PATH

PROGRAM=studbench-ldraw
UA="$PROGRAM/${STUDBENCH_VERSION:-dev} (+https://github.com/PhilippMundhenk/studbench; one request at a time)"
source=${STUDBENCH_LDRAW_SOURCE:-https://library.ldraw.org/library/updates/complete.zip}
max=${STUDBENCH_LDRAW_MAX_BYTES:-600000000}
min_hours=${STUDBENCH_LDRAW_MIN_HOURS:-24}
force=0
target=

log() { printf '%s: %s\n' "$PROGRAM" "$*"; }
die() { code=$1; shift; printf '%s: ERROR: %s\n' "$PROGRAM" "$*" >&2; exit "$code"; }
usage() {
  echo "usage: $PROGRAM [--force] [--source URL] [--max-bytes N] [--min-hours N] TARGET-DIR" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case $1 in
    --force) force=1 ;;
    --source) [ $# -ge 2 ] || usage; source=$2; shift ;;
    --max-bytes) [ $# -ge 2 ] || usage; max=$2; shift ;;
    --min-hours) [ $# -ge 2 ] || usage; min_hours=$2; shift ;;
    -h|--help) usage ;;
    -*) usage ;;
    *) [ -z "$target" ] || usage; target=$1 ;;
  esac
  shift
done
[ -n "$target" ] || usage
case $max$min_hours in *[!0-9]*) die 1 "--max-bytes and --min-hours must be whole numbers." ;; esac

if command -v curl >/dev/null 2>&1; then fetcher=curl
elif command -v wget >/dev/null 2>&1; then fetcher=wget
else die 5 "neither curl nor wget is installed."; fi
command -v unzip >/dev/null 2>&1 || die 5 "unzip is not installed."

mkdir -p "$target" 2>/dev/null && [ -w "$target" ] || die 4 "$target cannot be written. Check the folder and its owner."
tmp=$target/.tmp.$$
lock=$target/.lock
if ! mkdir "$lock" 2>/dev/null; then
  pid=$(cat "$lock/pid" 2>/dev/null || echo 0)
  if [ "$pid" -gt 0 ] 2>/dev/null && kill -0 "$pid" 2>/dev/null; then
    log "another run is active (pid $pid); nothing to do."
    exit 0
  fi
  rm -rf "$lock"; mkdir "$lock" 2>/dev/null || die 4 "$target cannot be locked."
fi
echo $$ > "$lock/pid"
cleanup() { rm -rf "$tmp" "$lock"; }
trap cleanup EXIT
trap 'exit 130' INT TERM
mkdir -p "$tmp" || die 4 "$target cannot be written."

# the value of a response header (the last one when there were redirects)
header() { awk -v k="$1:" 'tolower($1) == k { $1 = ""; sub(/^ /, ""); v = $0 } END { print v }' "$tmp/headers"; }

fetch_headers() { # url -> $tmp/headers
  if [ "$fetcher" = curl ]; then
    curl -fsSIL --max-time 60 --proto =https,http -A "$UA" -D "$tmp/headers" -o /dev/null "$1" 2>"$tmp/err"
  else
    wget -S --spider -q -T 60 -U "$UA" "$1" 2>"$tmp/headers" && tr -d '\r' < "$tmp/headers" | sed 's/^ *//' > "$tmp/h2" && mv "$tmp/h2" "$tmp/headers"
  fi
}

fetch_file() { # url file
  if [ "$fetcher" = curl ]; then
    curl -fsSL --connect-timeout 30 --retry 2 --max-filesize "$max" --proto =https,http -A "$UA" -o "$2" "$1" 2>"$tmp/err"
  else
    wget -q -T 60 -t 3 -U "$UA" -O "$2" "$1" 2>"$tmp/err"
  fi
}

saved() { sed -n "s/^$1=//p" "$target/VERSION" 2>/dev/null | head -n 1; }

have=0
[ -f "$target/current/LDConfig.ldr" ] && have=1

if [ "$have" = 1 ] && [ "$force" = 0 ]; then
  if [ -n "$(find "$target/VERSION" -mmin "-$((min_hours * 60))" 2>/dev/null)" ]; then
    log "the parts library is up to date: $(saved library) ($(saved parts) parts), fetched $(saved date); not asking LDraw.org again within $min_hours hours (--force overrides)."
    exit 0
  fi
fi

log "asking $source for the current version"
fetch_headers "$source" || die 2 "$source cannot be reached or refused the request ($(tr -d '\r' < "$tmp/err" 2>/dev/null | head -n 1)). Try again later."
etag=$(header etag)
modified=$(header last-modified)
length=$(header content-length)

if [ "$have" = 1 ] && [ "$force" = 0 ]; then
  if [ -n "$etag" ] && [ "$etag" = "$(saved etag)" ]; then
    log "the parts library is up to date (ETag unchanged): $(saved library) ($(saved parts) parts)."
    exit 0
  fi
  if [ -z "$etag" ] && [ -n "$modified" ] && [ "$modified" = "$(saved last-modified)" ]; then
    log "the parts library is up to date (not modified since $modified): $(saved library) ($(saved parts) parts)."
    exit 0
  fi
  if [ -z "$etag" ] && [ -z "$modified" ] && [ -n "$(find "$target/VERSION" -mmin "-$((7 * 24 * 60))" 2>/dev/null)" ]; then
    log "the server does not say when the library changed; it was fetched less than 7 days ago, so it stays (--force overrides)."
    exit 0
  fi
fi

if [ -n "$length" ] && [ "$length" -gt "$max" ] 2>/dev/null; then
  die 3 "the file is larger than expected ($length bytes, limit $max). Nothing was downloaded."
fi
if [ -n "$length" ]; then log "downloading $((length / 1000000)) MB"; else log "downloading (size not stated)"; fi
zip=$tmp/complete.zip
fetch_file "$source" "$zip" || die 2 "the download failed ($(tr -d '\r' < "$tmp/err" 2>/dev/null | head -n 1)). The library in use was not touched."

log "checking the archive"
unzip -tqq "$zip" >/dev/null 2>&1 || die 3 "the downloaded file is not a complete ZIP archive. The library in use was not touched."
names=$(unzip -Z1 "$zip") || die 3 "the downloaded file could not be read."
if printf '%s\n' "$names" | grep -Eq '(^/|(^|/)\.\.(/|$)|\\)'; then
  die 3 "the downloaded file contains unsafe names and was not unpacked."
fi
printf '%s\n' "$names" | grep -qx 'ldraw/LDConfig.ldr' && printf '%s\n' "$names" | grep -q '^ldraw/parts/[^/]*\.dat$' \
  || die 3 "the downloaded file is not the LDraw parts library (no ldraw/LDConfig.ldr or parts)."

log "unpacking"
unzip -qq "$zip" 'ldraw/*' -d "$tmp/new" || die 4 "the library could not be unpacked (is the disk full?)."
rm -f "$zip"

# the library's licence texts stay with it: whoever hands out the parts hands these out too (#149)
missing=
for f in CAreadme.txt CAlicense.txt CAlicense4.txt; do
  [ -s "$tmp/new/ldraw/$f" ] || missing="$missing $f"
done
[ -z "$missing" ] || die 3 "the downloaded library has no licence texts (missing:$missing). The library in use was not touched."

# the palette's list of parts (studbench-parts.tsv in the library), made by the same script the container uses
indexer=$(command -v studbench-ldraw-index 2>/dev/null || true)
[ -n "$indexer" ] || { here=$(dirname "$0"); [ -f "$here/../docker/ldraw-index.sh" ] && indexer=$here/../docker/ldraw-index.sh; }
if [ -n "$indexer" ]; then
  sh "$indexer" "$tmp/new/ldraw" >/dev/null || die 4 "the list of parts could not be written (is the disk full?)."
else
  log "warning: ldraw-index.sh not found next to this script; the page will have no list of all parts."
fi

id=$(date -u +%Y%m%dT%H%M%SZ)
[ ! -e "$target/releases/$id" ] || id=$id-$$
mkdir -p "$target/releases" && mv "$tmp/new/ldraw" "$target/releases/$id" || die 4 "the library could not be moved into $target/releases."
library=$(sed -n 's/^0 !LDRAW_ORG Configuration UPDATE \([0-9-]*\).*/\1/p' "$target/releases/$id/LDConfig.ldr" | head -n 1)
library=${library:-not stated}
parts=$(find "$target/releases/$id/parts" -maxdepth 1 -name '*.dat' | wc -l | tr -d ' ')

# switch: a new link renamed over the old one (atomic where mv -T exists)
ln -s "releases/$id" "$tmp/current" || die 4 "the link to the new library could not be made."
if ! mv -T "$tmp/current" "$target/current" 2>/dev/null; then
  ln -sfn "releases/$id" "$target/current" || die 4 "the new library could not be switched in."
fi
{
  echo "date=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "release=$id"
  echo "library=$library"
  echo "parts=$parts"
  echo "etag=$etag"
  echo "last-modified=$modified"
  echo "source=$source"
} > "$tmp/VERSION" && mv "$tmp/VERSION" "$target/VERSION"

# keep the previous release, drop older ones
for old in $(ls -1 "$target/releases" | sort -r | tail -n +3); do rm -rf "${target:?}/releases/$old"; done
log "done: the parts library is ready in $target/current (version $library, $parts parts)."
