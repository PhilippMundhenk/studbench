#!/bin/sh
# Vendors jsPDF (MIT) into public/vendor/jspdf/ for the PDF of the building instructions (#44).
#   sh tools/vendor-jspdf.sh 4.2.1
# Copies the UMD build (it bundles its dependencies and sets globalThis.jspdf, so it loads with a
# plain import and no import map) and the licence.
set -eu
version=${1:?usage: vendor-jspdf.sh <npm version of jspdf>}
root=$(dirname "$0")/..
dest=$root/public/vendor/jspdf
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
npm pack --silent --pack-destination "$work" "jspdf@$version" >/dev/null
tar -xzf "$work"/jspdf-*.tgz -C "$work"
mkdir -p "$dest"
cp "$work/package/LICENSE" "$work/package/dist/jspdf.umd.min.js" "$dest/"
echo "jsPDF $version vendored into public/vendor/jspdf/"
