#!/bin/sh
# Test of tools/studbench-ldraw.sh against a stand-in for library.ldraw.org on this machine:
# success, already current, a newer library, forced refresh, cut-off ZIP, wrong ZIP, no network.
#   sh tests/ldraw-script.sh
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
script=$root/tools/studbench-ldraw.sh
work=$(mktemp -d)
www_pid=
cleanup() { [ -z "$www_pid" ] || kill "$www_pid" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT
fail() { echo "FAIL: $*"; [ ! -f "$work/out" ] || cat "$work/out"; exit 1; }

mkdir -p "$work/www" "$work/lib"
python3 - "$root/tests/fixtures/ldraw" "$work/good.zip" "$work/other.zip" "$work/bare.zip" <<'PY'
import os, sys, zipfile
src, good, other, bare = sys.argv[1:]
with zipfile.ZipFile(good, 'w', zipfile.ZIP_DEFLATED) as z, zipfile.ZipFile(bare, 'w', zipfile.ZIP_DEFLATED) as b:
    for base, _, files in os.walk(src):
        for f in files:
            path = os.path.join(base, f)
            z.write(path, 'ldraw/' + os.path.relpath(path, src))
            if not f.startswith('CAlicense'):  # a library without its licence texts
                b.write(path, 'ldraw/' + os.path.relpath(path, src))
with zipfile.ZipFile(other, 'w') as z:
    z.writestr('readme.txt', 'not a parts library')
PY
head -c 300 "$work/good.zip" > "$work/cut.zip"
port=18766
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$work/www" >/dev/null 2>&1 &
www_pid=$!
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$port/" >/dev/null 2>&1 && break; sleep 0.2; done
src=http://127.0.0.1:$port/complete.zip
lib=$work/lib
nparts=$(find "$root/tests/fixtures/ldraw/parts" -maxdepth 1 -name '*.dat' | wc -l | tr -d ' ')

run() { # expected exit code, then the arguments
  want=$1; shift
  code=0
  sh "$script" --source "$src" "$@" "$lib" > "$work/out" 2>&1 || code=$?
  [ "$code" = "$want" ] || fail "expected exit $want, got $code for: $*"
}
says() { grep -q "$1" "$work/out" || fail "expected '$1' in the output"; }
releases() { find "$lib/releases" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' '; }

# no file on the stand-in: the server answers 404
run 2; says "cannot be reached or refused"
[ ! -e "$lib/current" ] || fail "a library appeared after a failed run"

# a cut-off ZIP and a ZIP that is not the library
cp "$work/cut.zip" "$work/www/complete.zip"
run 3; says "not a complete ZIP"
cp "$work/other.zip" "$work/www/complete.zip"
run 3; says "not the LDraw parts library"
cp "$work/bare.zip" "$work/www/complete.zip"
run 3; says "no licence texts (missing: CAlicense.txt CAlicense4.txt)"
[ ! -e "$lib/current" ] || fail "a library appeared after a bad archive"
[ ! -d "$lib/.lock" ] || fail "lock left behind"
find "$lib" -maxdepth 1 -name '.tmp.*' | grep -q . && fail "temporary folder left behind"

# success
cp "$work/good.zip" "$work/www/complete.zip"
run 0; says "done: the parts library is ready"; says "$nparts parts"
[ -f "$lib/current/LDConfig.ldr" ] || fail "no current/LDConfig.ldr"
[ -f "$lib/current/parts/3001.dat" ] || fail "no parts"
[ -s "$lib/current/studbench-parts.tsv" ] || fail "no list of parts for the palette"
for f in CAreadme.txt CAlicense.txt CAlicense4.txt; do
  [ -s "$lib/current/$f" ] || fail "the licence text $f was not kept with the library (#149)"
done
grep -q "^parts=$nparts$" "$lib/VERSION" || fail "VERSION without the part count"
grep -q '^library=' "$lib/VERSION" || fail "VERSION without the library line"
grep -q '^source=' "$lib/VERSION" || fail "VERSION without the source"
[ "$(releases)" = 1 ] || fail "one release expected"

# already current: nothing is downloaded (no request for the file after the first one's HEAD)
run 0; says "up to date"
[ "$(releases)" = 1 ] || fail "a second release although current"
run 0 --min-hours 0; says "up to date"
[ "$(releases)" = 1 ] || fail "a second release although the server's file is unchanged"

# a bad file after a good one leaves the good library in place
sleep 1
cp "$work/other.zip" "$work/www/complete.zip"
run 3 --force; says "not the LDraw parts library"
[ -f "$lib/current/parts/3001.dat" ] || fail "the library in use was damaged"

# a newer library (a different Last-Modified) is fetched; the previous release is kept
sleep 1
cp "$work/good.zip" "$work/www/complete.zip"
run 0 --min-hours 0; says "done: the parts library is ready"
[ "$(releases)" = 2 ] || fail "two releases expected (new and previous)"
# --force fetches again; older releases are removed
run 0 --force; says "done"
[ "$(releases)" = 2 ] || fail "only the new and the previous release stay"

# the server goes away: the library stays, the error says why
kill "$www_pid"; www_pid=
sleep 1
run 2 --force; says "cannot be reached"
[ -f "$lib/current/parts/3001.dat" ] || fail "the library in use was damaged by a network error"

# wrong use
code=0; sh "$script" > "$work/out" 2>&1 || code=$?
[ "$code" = 1 ] || fail "usage error expected exit 1, got $code"
echo "studbench-ldraw.sh test passed"
