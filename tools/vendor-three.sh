#!/bin/sh
# Vendors three.js into public/vendor/three/ (no CDN, no build step).
#   sh tools/vendor-three.sh 0.187.0
# Copies the core build and the few example modules Studbench uses, and points their
# `from 'three'` imports at the local file, because the page has no import map
# (its Content-Security-Policy allows no inline script).
set -eu
version=${1:?usage: vendor-three.sh <npm version of three>}
root=$(dirname "$0")/..
dest=$root/public/vendor/three
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
npm pack --silent --pack-destination "$work" "three@$version" >/dev/null
tar -xzf "$work"/three-*.tgz -C "$work"
src=$work/package
mkdir -p "$dest"
cp "$src/LICENSE" "$src/build/three.module.js" "$src/build/three.core.js" "$dest/"
for f in loaders/LDrawLoader.js controls/OrbitControls.js materials/LDrawConditionalLineMaterial.js; do
  sed -e "s#from 'three';#from './three.module.js';#" \
      -e "s#from '../materials/LDrawConditionalLineMaterial.js';#from './LDrawConditionalLineMaterial.js';#" \
      "$src/examples/jsm/$f" > "$dest/$(basename "$f")"
done
if grep -l "from 'three'" "$dest"/*.js; then echo "unresolved bare import left" >&2; exit 1; fi
echo "three.js $version vendored into public/vendor/three/"
